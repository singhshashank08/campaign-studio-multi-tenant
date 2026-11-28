begin;

create table if not exists public.campaign_operations (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  details jsonb not null default '{}' check (jsonb_typeof(details)='object'),
  review_log jsonb not null default '[]',
  updated_at timestamptz not null default now()
);
create table if not exists public.campaign_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 120),
  campaign jsonb not null,
  details jsonb not null,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.campaign_operations enable row level security;
alter table public.campaign_templates enable row level security;
revoke all on public.campaign_operations, public.campaign_templates from anon, authenticated;
grant select on public.campaign_operations,public.campaign_templates to authenticated;
grant insert on public.campaign_templates to authenticated;
drop policy if exists team_reads_operations on public.campaign_operations;
create policy team_reads_operations on public.campaign_operations for select to authenticated using (public.campaign_role() is not null);
drop policy if exists team_reads_templates on public.campaign_templates;
create policy team_reads_templates on public.campaign_templates for select to authenticated using (public.campaign_role() is not null);
drop policy if exists team_creates_templates on public.campaign_templates;
create policy team_creates_templates on public.campaign_templates for insert to authenticated with check (public.campaign_role() is not null and created_by=auth.uid());

-- Store an approval snapshot from the database and append comments atomically.
create or replace function public.save_campaign_operations(target uuid, changes jsonb, comment_text text default '')
returns void language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  campaign_record public.campaigns;
  current_details jsonb;
  event_log jsonb := '[]';
  new_stage text;
begin
  if actor is null or public.campaign_role() is null then
    raise exception 'Team access required' using errcode='42501';
  end if;
  if jsonb_typeof(changes) is distinct from 'object' then raise exception 'Invalid campaign update'; end if;
  select * into strict campaign_record from public.campaigns where id=target for share;
  insert into public.campaign_operations(campaign_id) values(target) on conflict do nothing;
  select details into current_details from public.campaign_operations where campaign_id=target for update;
  new_stage := changes->>'stage';
  if new_stage is not null and new_stage not in ('Draft','In review','Approved','Scheduled','Live','Reported') then
    raise exception 'Unknown workflow stage';
  end if;
  changes := changes - 'approval';
  if new_stage='Approved' then
    if public.campaign_role()<>'admin' and coalesce(changes->>'reviewer',current_details->>'reviewer','')<>actor::text then
      raise exception 'Only the assigned reviewer or an admin can approve' using errcode='42501';
    end if;
    -- An editor cannot assign themselves and approve in the same request.
    if public.campaign_role()<>'admin' and coalesce(current_details->>'reviewer','')<>actor::text then
      raise exception 'Save the reviewer assignment before approving' using errcode='42501';
    end if;
    changes := changes || jsonb_build_object('approval',jsonb_build_object(
      'by',actor,'at',now(),'copy',to_jsonb(campaign_record)-'image_data'-'updated_at'-'updated_by'-'completed_at'-'completed_by'));
  end if;
  if new_stage='Approved' and coalesce(current_details->>'stage','Draft')='Approved' then
    event_log := event_log || jsonb_build_array(jsonb_build_object('by',actor,'at',now(),'text','Campaign copy re-approved'));
  elsif new_stage is not null and new_stage<>coalesce(current_details->>'stage','Draft') then
    event_log := event_log || jsonb_build_array(jsonb_build_object('by',actor,'at',now(),'text','Workflow moved to '||new_stage));
  end if;
  if nullif(trim(comment_text),'') is not null then
    event_log := event_log || jsonb_build_array(jsonb_build_object('by',actor,'at',now(),'text',left(trim(comment_text),2000)));
  end if;
  update public.campaign_operations set details=details||changes,review_log=review_log||event_log,updated_at=now() where campaign_id=target;
end $$;
revoke all on function public.save_campaign_operations(uuid,jsonb,text) from public;
grant execute on function public.save_campaign_operations(uuid,jsonb,text) to authenticated;

-- Create the campaign and its template defaults in the same transaction and receipt.
create or replace function public.apply_template_campaign_operation(op_id uuid,payload jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare entry jsonb := payload->'changes'->0;
begin
  if public.campaign_role() is null then raise exception 'Team access required' using errcode='42501'; end if;
  if exists(select 1 from public.campaign_receipts where id=op_id) then return; end if;
  if jsonb_array_length(payload->'changes')<>1 or entry->>'action'<>'insert' or not(payload?'template_details') then
    raise exception 'Invalid template campaign operation';
  end if;
  perform public.apply_campaign_operation(op_id,payload);
  perform public.save_campaign_operations((entry->>'id')::uuid,payload->'template_details','');
end $$;
revoke all on function public.apply_template_campaign_operation(uuid,jsonb) from public;
grant execute on function public.apply_template_campaign_operation(uuid,jsonb) to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='campaign_operations') then
    alter publication supabase_realtime add table public.campaign_operations;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='campaign_templates') then
    alter publication supabase_realtime add table public.campaign_templates;
  end if;
end $$;
commit;
