begin;

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null,
  role text not null default 'editor' check (role in ('admin','editor'))
);

create function public.create_campaign_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id,name) values
    (new.id, coalesce(nullif(new.raw_user_meta_data->>'name',''),split_part(new.email,'@',1),'Team member'));
  return new;
end $$;
revoke all on function public.create_campaign_profile() from public;
create trigger campaign_profile after insert on auth.users
for each row execute function public.create_campaign_profile();

create function public.campaign_role() returns text
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid()
$$;
revoke all on function public.campaign_role() from public;
grant execute on function public.campaign_role() to authenticated;

create table public.import_batches (
  id uuid primary key,
  filename text not null,
  date date,
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  row_count integer not null check (row_count > 0)
);

create table public.campaigns (
  id uuid primary key,
  date date not null,
  kpi text not null check (kpi in ('switch','mau','mtu','feat','fmc')),
  format text not null check (format in ('push','takeover','carousel')),
  app text not null check (app in ('old','new')),
  audience text not null default '',
  name text not null default '',
  status text not null default 'Planned' check (status in
    ('Proposed','Planned','Copy ready','Approved','Scheduled','Live','Paused','Done')),
  header text not null default '',
  body text not null default '',
  cta text not null default '',
  creative text not null default '',
  image_data text not null default '',
  owner text not null default '',
  notes text not null default '',
  completed boolean not null default false,
  previous_status text,
  completed_by uuid references public.profiles on delete set null,
  completed_at timestamptz,
  sort_order integer not null default 0,
  import_batch_id uuid references public.import_batches on delete cascade,
  created_by uuid references public.profiles on delete set null,
  updated_by uuid references public.profiles on delete set null,
  updated_at timestamptz not null default now()
);
create index campaigns_day_order on public.campaigns(date,sort_order);
create index campaigns_batch on public.campaigns(import_batch_id);

create table public.activity (
  id bigint generated always as identity primary key,
  who uuid,
  what text not null,
  campaign_id uuid,
  time timestamptz not null default now()
);
create table public.campaign_receipts (
  id uuid primary key,
  who uuid not null default auth.uid(),
  time timestamptz not null default now()
);
create table public.campaign_seed (
  singleton boolean primary key default true check (singleton)
);

alter table public.profiles enable row level security;
alter table public.campaigns enable row level security;
alter table public.import_batches enable row level security;
alter table public.activity enable row level security;
alter table public.campaign_receipts enable row level security;
alter table public.campaign_seed enable row level security;

revoke all on public.profiles,public.campaigns,public.import_batches,public.activity,
  public.campaign_receipts,public.campaign_seed from anon,authenticated;
grant select on public.profiles,public.activity,public.campaigns,public.import_batches to authenticated;
grant update(name,role) on public.profiles to authenticated;
grant insert,update,delete on public.campaigns to authenticated;
grant insert,delete on public.import_batches to authenticated;
grant select,insert on public.campaign_receipts to authenticated;
grant select,insert on public.campaign_seed to authenticated;

create policy profiles_read on public.profiles for select to authenticated using (public.campaign_role() is not null);
create policy profiles_admin on public.profiles for update to authenticated using (public.campaign_role()='admin') with check (public.campaign_role()='admin');
create policy campaigns_team on public.campaigns for all to authenticated using (public.campaign_role() is not null) with check (public.campaign_role() is not null);
create policy batches_read on public.import_batches for select to authenticated using (public.campaign_role() is not null);
create policy batches_insert on public.import_batches for insert to authenticated with check (public.campaign_role() is not null and created_by=auth.uid());
create policy batches_delete on public.import_batches for delete to authenticated using (public.campaign_role()='admin');
create policy activity_read on public.activity for select to authenticated using (public.campaign_role() is not null);
create policy receipts_read on public.campaign_receipts for select to authenticated using (who=auth.uid() and public.campaign_role() is not null);
create policy receipts_insert on public.campaign_receipts for insert to authenticated with check (who=auth.uid() and public.campaign_role() is not null);
create policy seed_admin on public.campaign_seed for all to authenticated using (public.campaign_role()='admin') with check (public.campaign_role()='admin');

create function public.stamp_campaign() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op='INSERT' then
    new.created_by := auth.uid();
    new.previous_status := null;
    new.completed_by := null;
    new.completed_at := null;
    if new.completed or new.status='Done' then
      new.previous_status := case when new.status='Done' then 'Planned' else new.status end;
      new.completed := true;
      new.completed_by := auth.uid();
      new.completed_at := now();
    end if;
  else
    new.created_by := old.created_by;
    if new.import_batch_id is distinct from old.import_batch_id then
      raise exception 'Import batch cannot be reassigned';
    end if;
    new.previous_status := old.previous_status;
    new.completed_by := old.completed_by;
    new.completed_at := old.completed_at;
    if old.completed and not new.completed then
      new.status := coalesce(old.previous_status,'Planned');
      new.completed_by := null;
      new.completed_at := null;
      new.previous_status := null;
    elsif not old.completed and (new.completed or new.status='Done') then
      new.previous_status := old.status;
      new.completed := true;
      new.completed_by := auth.uid();
      new.completed_at := now();
    end if;
  end if;
  if new.completed then new.status := 'Done'; end if;
  new.updated_by := auth.uid();
  new.updated_at := clock_timestamp();
  return new;
end $$;
create trigger stamp_campaign before insert or update on public.campaigns
for each row execute function public.stamp_campaign();

create function public.log_campaign_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare label text;
begin
  if tg_table_name='import_batches' then
    if tg_op='DELETE' then
      insert into public.activity(who,what) values(auth.uid(),'Undid import · '||old.filename);
    else
      insert into public.activity(who,what) values(auth.uid(),'Imported '||new.row_count||' campaigns · '||new.filename);
    end if;
    return null;
  end if;
  if tg_op='DELETE' then
    insert into public.activity(who,what,campaign_id) values(auth.uid(),'Deleted · '||coalesce(nullif(old.header,''),old.name),old.id);
    return null;
  end if;
  label := case when tg_op='INSERT' then 'Created'
    when new.completed is distinct from old.completed then case when new.completed then 'Completed' else 'Reopened' end
    when new.date is distinct from old.date or new.kpi is distinct from old.kpi then 'Rescheduled'
    when new.sort_order is distinct from old.sort_order then 'Reordered'
    else 'Edited' end;
  insert into public.activity(who,what,campaign_id) values(auth.uid(),label||' · '||coalesce(nullif(new.header,''),new.name),new.id);
  return null;
end $$;
revoke all on function public.log_campaign_change() from public;
create trigger campaign_activity after insert or update or delete on public.campaigns
for each row execute function public.log_campaign_change();
create trigger batch_activity after insert or delete on public.import_batches
for each row execute function public.log_campaign_change();

-- One transaction per save, reorder, import, or undo. A retry uses the same receipt.
create function public.apply_campaign_operation(op_id uuid, payload jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  item jsonb;
  incoming public.campaigns;
  current_row public.campaigns;
  batch public.import_batches;
  is_seed boolean := coalesce((payload->>'seed')::boolean,false);
begin
  if public.campaign_role() is null then raise exception 'Team access required' using errcode='42501'; end if;
  insert into public.campaign_receipts(id) values(op_id) on conflict do nothing;
  if not found then
    if exists(select 1 from public.campaign_receipts where id=op_id) then return; end if;
    raise exception 'Operation ID already used';
  end if;
  if is_seed then
    if public.campaign_role() <> 'admin' then raise exception 'Admin required' using errcode='42501'; end if;
    lock table public.campaigns in share row exclusive mode;
    if exists(select 1 from public.campaigns) or exists(select 1 from public.campaign_seed) then
      raise exception 'Sample plan can only be seeded once into an empty calendar';
    end if;
    insert into public.campaign_seed default values;
  end if;
  if payload ? 'batch' then
    batch := jsonb_populate_record(null::public.import_batches,payload->'batch');
    insert into public.import_batches(id,filename,date,row_count) values
      (batch.id,batch.filename,batch.date,jsonb_array_length(payload->'changes'));
  end if;
  if payload ? 'delete_batch' then
    if public.campaign_role() <> 'admin' then raise exception 'Admin required' using errcode='42501'; end if;
    delete from public.import_batches where id=(payload->>'delete_batch')::uuid;
  end if;
  for item in select value from jsonb_array_elements(coalesce(payload->'changes','[]'::jsonb))
    order by value->>'id'
  loop
    if item->>'action'='delete' then
      delete from public.campaigns where id=(item->>'id')::uuid;
    elsif item->>'action'='insert' then
      incoming := jsonb_populate_record(null::public.campaigns,item->'values');
      insert into public.campaigns(id,date,kpi,format,app,audience,name,status,header,body,cta,creative,image_data,owner,notes,completed,sort_order,import_batch_id)
      values ((item->>'id')::uuid,incoming.date,incoming.kpi,incoming.format,incoming.app,
        coalesce(incoming.audience,''),coalesce(incoming.name,''),coalesce(incoming.status,'Planned'),
        coalesce(incoming.header,''),coalesce(incoming.body,''),coalesce(incoming.cta,''),
        coalesce(incoming.creative,''),coalesce(incoming.image_data,''),coalesce(incoming.owner,''),
        coalesce(incoming.notes,''),coalesce(incoming.completed,false),coalesce(incoming.sort_order,0),
        coalesce(batch.id,incoming.import_batch_id));
    elsif item->>'action'='update' then
      select * into current_row from public.campaigns where id=(item->>'id')::uuid for update;
      if not found then raise exception 'Campaign was deleted by a teammate'; end if;
      incoming := jsonb_populate_record(current_row,item->'values');
      update public.campaigns set date=incoming.date,kpi=incoming.kpi,format=incoming.format,
        app=incoming.app,audience=incoming.audience,name=incoming.name,status=incoming.status,
        header=incoming.header,body=incoming.body,cta=incoming.cta,creative=incoming.creative,
        image_data=incoming.image_data,owner=incoming.owner,notes=incoming.notes,
        completed=incoming.completed,sort_order=incoming.sort_order where id=current_row.id;
    else
      raise exception 'Unknown campaign operation';
    end if;
  end loop;
end $$;
revoke all on function public.apply_campaign_operation(uuid,jsonb) from public;
grant execute on function public.apply_campaign_operation(uuid,jsonb) to authenticated;

alter publication supabase_realtime add table public.campaigns,public.import_batches,public.activity,public.profiles;
create policy flow_presence_read on realtime.messages for select to authenticated using
  (realtime.topic()='flow-jamaica-team' and extension='presence' and public.campaign_role() is not null);
create policy flow_presence_track on realtime.messages for insert to authenticated with check
  (realtime.topic()='flow-jamaica-team' and extension='presence' and public.campaign_role() is not null);

commit;
