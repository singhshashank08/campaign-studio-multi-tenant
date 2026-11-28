begin;
-- Apply on a fresh project before creating users or campaigns.
do $$begin
 if exists(select 1 from public.campaigns) or exists(select 1 from public.campaign_templates)
    or exists(select 1 from public.import_batches) or exists(select 1 from public.activity) then
   raise exception 'Workspace migration requires a fresh Campaign Studio project';
 end if;
end$$;
alter table public.profiles add column super_admin boolean not null default false;
revoke update on public.profiles from authenticated;
revoke update(name,role) on public.profiles from authenticated;
drop policy profiles_admin on public.profiles;
drop policy profiles_read on public.profiles;

create table public.tenants(id uuid primary key default gen_random_uuid(), name text not null unique check(length(trim(name)) between 1 and 80));
create table public.workspaces(
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants,
 name text not null check(length(trim(name)) between 1 and 80),
 country text not null check(country in ('JM','TT','BB','PA')),
 unique(tenant_id,country)
);
create table public.workspace_members(
 workspace_id uuid references public.workspaces on delete cascade,
 user_id uuid references public.profiles on delete cascade,
 role text not null check(role in ('viewer','editor','admin')),
 primary key(workspace_id,user_id)
);
create function public.is_super_admin() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select super_admin from public.profiles where id=auth.uid()),false)
$$;
create function public.workspace_role(scope uuid) returns text language sql stable security definer set search_path='' as $$
 select case when public.is_super_admin() then 'admin' else
   (select role from public.workspace_members where workspace_id=scope and user_id=auth.uid()) end
 from public.workspaces where id=scope
$$;
create function public.can_edit_workspace(scope uuid) returns boolean language sql stable set search_path='' as $$
 select coalesce(public.workspace_role(scope) in ('admin','editor'),false)
$$;
create function public.share_workspace(other uuid) returns boolean language sql stable security definer set search_path='' as $$
 select other=auth.uid() or public.is_super_admin() or exists(
   select 1 from public.workspace_members m where m.user_id=other and public.workspace_role(m.workspace_id) is not null)
$$;
create function public.can_read_tenant(scope uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.is_super_admin() or exists(select 1 from public.workspaces where tenant_id=scope and public.workspace_role(id) is not null)
$$;
revoke all on function public.is_super_admin(),public.workspace_role(uuid),public.can_edit_workspace(uuid),public.share_workspace(uuid),public.can_read_tenant(uuid) from public;
grant execute on function public.is_super_admin(),public.workspace_role(uuid),public.can_edit_workspace(uuid),public.share_workspace(uuid),public.can_read_tenant(uuid) to authenticated;

alter table public.tenants enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
revoke all on public.tenants,public.workspaces,public.workspace_members from anon,authenticated;
grant select on public.tenants,public.workspaces,public.workspace_members to authenticated;
grant insert on public.tenants,public.workspaces to authenticated;
create policy tenants_read on public.tenants for select to authenticated using(public.can_read_tenant(id));
create policy tenants_create on public.tenants for insert to authenticated with check(public.is_super_admin());
create policy markets_read on public.workspaces for select to authenticated using(public.workspace_role(id) is not null);
create policy markets_create on public.workspaces for insert to authenticated with check(public.is_super_admin());
create policy members_read on public.workspace_members for select to authenticated using(user_id=auth.uid() or public.workspace_role(workspace_id)='admin');
create policy profiles_read on public.profiles for select to authenticated using(public.share_workspace(id));

-- Country admins may grant viewer/editor access. Only the super admin can appoint country admins.
create function public.set_workspace_access(scope uuid,email_address text,access_role text)
returns void language plpgsql security definer set search_path='' as $$
declare person_id uuid; old_role text;
begin
 if coalesce(public.workspace_role(scope),'')<>'admin' then raise exception 'Workspace admin required' using errcode='42501'; end if;
 if coalesce(access_role,'') not in ('viewer','editor','admin','none') then raise exception 'Invalid access role'; end if;
 select id into person_id from auth.users where lower(email)=lower(trim(email_address));
 if person_id is null then raise exception 'Create this account in Supabase Authentication first'; end if;
 select role into old_role from public.workspace_members where workspace_id=scope and user_id=person_id;
 if not public.is_super_admin() and (access_role='admin' or old_role='admin') then
   raise exception 'Only super admins can change admin access' using errcode='42501';
 end if;
 if access_role='none' then delete from public.workspace_members where workspace_id=scope and user_id=person_id;
 else insert into public.workspace_members(workspace_id,user_id,role) values(scope,person_id,access_role)
  on conflict(workspace_id,user_id) do update set role=excluded.role;
 end if;
 insert into public.activity(workspace_id,who,what) values(scope,auth.uid(),'Updated workspace access · '||access_role);
end$$;
revoke all on function public.set_workspace_access(uuid,text,text) from public;
grant execute on function public.set_workspace_access(uuid,text,text) to authenticated;

alter table public.campaigns add column workspace_id uuid not null references public.workspaces;
alter table public.import_batches add column workspace_id uuid not null references public.workspaces;
alter table public.activity add column workspace_id uuid not null references public.workspaces;
alter table public.campaign_templates add column workspace_id uuid not null references public.workspaces;
alter table public.campaign_seed drop constraint campaign_seed_pkey;
alter table public.campaign_seed add column workspace_id uuid primary key references public.workspaces;
alter table public.campaign_receipts add column workspace_id uuid not null references public.workspaces;
create index campaigns_workspace_date on public.campaigns(workspace_id,date);
create index activity_workspace_time on public.activity(workspace_id,id desc);
alter table public.import_batches add constraint batches_workspace_key unique(id,workspace_id);
alter table public.campaigns add constraint campaign_batch_workspace foreign key(import_batch_id,workspace_id)
 references public.import_batches(id,workspace_id) on delete cascade;
alter table public.campaigns drop constraint campaigns_import_batch_id_fkey;

drop policy campaigns_team on public.campaigns;
create policy campaigns_read on public.campaigns for select to authenticated using(public.workspace_role(workspace_id) is not null);
create policy campaigns_write on public.campaigns for all to authenticated using(public.can_edit_workspace(workspace_id)) with check(public.can_edit_workspace(workspace_id));
drop policy batches_read on public.import_batches;
drop policy batches_insert on public.import_batches;
drop policy batches_delete on public.import_batches;
create policy batches_read on public.import_batches for select to authenticated using(public.workspace_role(workspace_id) is not null);
create policy batches_insert on public.import_batches for insert to authenticated with check(public.can_edit_workspace(workspace_id) and created_by=auth.uid());
create policy batches_delete on public.import_batches for delete to authenticated using(public.workspace_role(workspace_id)='admin');
drop policy activity_read on public.activity;
create policy activity_read on public.activity for select to authenticated using(public.workspace_role(workspace_id) is not null);
drop policy receipts_read on public.campaign_receipts;
drop policy receipts_insert on public.campaign_receipts;
create policy receipts_read on public.campaign_receipts for select to authenticated using(who=auth.uid() and public.can_edit_workspace(workspace_id));
create policy receipts_insert on public.campaign_receipts for insert to authenticated with check(who=auth.uid() and public.can_edit_workspace(workspace_id));
drop policy seed_admin on public.campaign_seed;
create policy seed_admin on public.campaign_seed for all to authenticated using(public.workspace_role(workspace_id)='admin') with check(public.workspace_role(workspace_id)='admin');
drop policy team_reads_templates on public.campaign_templates;
drop policy team_creates_templates on public.campaign_templates;
create policy templates_read on public.campaign_templates for select to authenticated using(public.workspace_role(workspace_id) is not null);
create policy templates_create on public.campaign_templates for insert to authenticated with check(public.can_edit_workspace(workspace_id) and created_by=auth.uid());
drop policy team_reads_operations on public.campaign_operations;
create policy operations_read on public.campaign_operations for select to authenticated using(exists(
 select 1 from public.campaigns c where c.id=campaign_id and public.workspace_role(c.workspace_id) is not null));
create function public.lock_campaign_workspace() returns trigger language plpgsql set search_path='' as $$
begin
 if new.workspace_id is distinct from old.workspace_id then raise exception 'Duplicate into another workspace instead'; end if;
 return new;
end$$;
create trigger lock_campaign_workspace before update on public.campaigns for each row execute function public.lock_campaign_workspace();

drop policy flow_presence_read on realtime.messages;
drop policy flow_presence_track on realtime.messages;
create function public.check_presence_topic(topic text) returns boolean language sql stable set search_path='' as $$
 select case when topic ~ '^studio:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
   public.workspace_role(nullif(substring(topic from 8),'')::uuid) is not null else false end
$$;
revoke all on function public.check_presence_topic(text) from public;
grant execute on function public.check_presence_topic(text) to authenticated;
create policy studio_presence_read on realtime.messages for select to authenticated using(extension='presence' and public.check_presence_topic(realtime.topic()));
create policy studio_presence_track on realtime.messages for insert to authenticated with check(extension='presence' and public.check_presence_topic(realtime.topic()));
-- Scope all live updates to private workspace channels. Broadcast sends no row data.
alter publication supabase_realtime drop table public.campaigns,public.import_batches,public.activity,public.profiles,public.campaign_operations,public.campaign_templates;
create policy studio_broadcast_read on realtime.messages for select to authenticated using(extension='broadcast' and public.check_presence_topic(realtime.topic()));

create or replace function public.log_campaign_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare label text;
begin
  if tg_table_name='import_batches' then
    if tg_op='DELETE' then
      insert into public.activity(workspace_id,who,what) values(old.workspace_id,auth.uid(),'Undid import · '||old.filename);
    else
      insert into public.activity(workspace_id,who,what) values(new.workspace_id,auth.uid(),'Imported '||new.row_count||' campaigns · '||new.filename);
    end if;
    return null;
  end if;
  if tg_op='DELETE' then
    insert into public.activity(workspace_id,who,what,campaign_id) values(old.workspace_id,auth.uid(),'Deleted · '||coalesce(nullif(old.header,''),old.name),old.id);
    return null;
  end if;
  label := case when tg_op='INSERT' then 'Created'
    when new.completed is distinct from old.completed then case when new.completed then 'Completed' else 'Reopened' end
    when new.date is distinct from old.date or new.kpi is distinct from old.kpi then 'Rescheduled'
    when new.sort_order is distinct from old.sort_order then 'Reordered'
    else 'Edited' end;
  insert into public.activity(workspace_id,who,what,campaign_id) values(new.workspace_id,auth.uid(),label||' · '||coalesce(nullif(new.header,''),new.name),new.id);
  return null;
end $$;

create or replace function public.apply_campaign_operation(op_id uuid, payload jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  scope uuid := (payload->>'workspace_id')::uuid;
  item jsonb;
  incoming public.campaigns;
  current_row public.campaigns;
  batch public.import_batches;
  is_seed boolean := coalesce((payload->>'seed')::boolean,false);
begin
  if not public.can_edit_workspace(scope) then raise exception 'Team access required' using errcode='42501'; end if;
  insert into public.campaign_receipts(id,workspace_id) values(op_id,scope) on conflict do nothing;
  if not found then
    if exists(select 1 from public.campaign_receipts where id=op_id and workspace_id=scope) then return; end if;
    raise exception 'Operation ID already used';
  end if;
  if is_seed then
    if public.workspace_role(scope) is distinct from 'admin' then raise exception 'Admin required' using errcode='42501'; end if;
    lock table public.campaigns in share row exclusive mode;
    if exists(select 1 from public.campaigns where workspace_id=scope) or exists(select 1 from public.campaign_seed where workspace_id=scope) then
      raise exception 'Sample plan can only be seeded once into an empty calendar';
    end if;
    insert into public.campaign_seed(workspace_id) values(scope);
  end if;
  if payload ? 'batch' then
    batch := jsonb_populate_record(null::public.import_batches,payload->'batch');
    insert into public.import_batches(id,filename,date,row_count,workspace_id) values
      (batch.id,batch.filename,batch.date,jsonb_array_length(payload->'changes'),scope);
  end if;
  if payload ? 'delete_batch' then
    if public.workspace_role(scope) is distinct from 'admin' then raise exception 'Admin required' using errcode='42501'; end if;
    delete from public.import_batches where workspace_id=scope and id=(payload->>'delete_batch')::uuid;
  end if;
  for item in select value from jsonb_array_elements(coalesce(payload->'changes','[]'::jsonb))
    order by value->>'id'
  loop
    if item->>'action'='delete' then
      delete from public.campaigns where workspace_id=scope and id=(item->>'id')::uuid;
    elsif item->>'action'='insert' then
      incoming := jsonb_populate_record(null::public.campaigns,item->'values');
      insert into public.campaigns(workspace_id,id,date,kpi,format,app,audience,name,status,header,body,cta,creative,image_data,owner,notes,completed,sort_order,import_batch_id)
      values (scope,(item->>'id')::uuid,incoming.date,incoming.kpi,incoming.format,incoming.app,
        coalesce(incoming.audience,''),coalesce(incoming.name,''),coalesce(incoming.status,'Planned'),
        coalesce(incoming.header,''),coalesce(incoming.body,''),coalesce(incoming.cta,''),
        coalesce(incoming.creative,''),coalesce(incoming.image_data,''),coalesce(incoming.owner,''),
        coalesce(incoming.notes,''),coalesce(incoming.completed,false),coalesce(incoming.sort_order,0),
        coalesce(batch.id,incoming.import_batch_id));
    elsif item->>'action'='update' then
      select * into current_row from public.campaigns where workspace_id=scope and id=(item->>'id')::uuid for update;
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

create or replace function public.save_campaign_operations(target uuid, changes jsonb, comment_text text default '')
returns void language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  campaign_record public.campaigns;
  current_details jsonb;
  event_log jsonb := '[]';
  new_stage text;
begin
  if actor is null or not exists(select 1 from public.campaigns c where c.id=target and public.can_edit_workspace(c.workspace_id)) then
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
    if public.workspace_role(campaign_record.workspace_id)<>'admin' and coalesce(changes->>'reviewer',current_details->>'reviewer','')<>actor::text then
      raise exception 'Only the assigned reviewer or an admin can approve' using errcode='42501';
    end if;
    -- An editor cannot assign themselves and approve in the same request.
    if public.workspace_role(campaign_record.workspace_id)<>'admin' and coalesce(current_details->>'reviewer','')<>actor::text then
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
  insert into public.activity(workspace_id,who,what,campaign_id) values(campaign_record.workspace_id,actor,
   'Updated campaign operations · '||coalesce(nullif(campaign_record.name,''),campaign_record.header),target);
end $$;

drop function if exists public.seed_flow_jamaica_plan();

-- The campaign plan is stored in this admin-only database function, outside public web assets.
create or replace function public.seed_flow_jamaica_plan(scope uuid)
returns void language plpgsql security definer set search_path='' as $fn$
declare
  sample jsonb := $plan$[{"id":"c1","date":"2026-11-24","kpi":"mau","format":"push","app":"new","audience":"Unlinked accounts / account link failures","name":"Link Account","status":"Planned","header":"All Your Flow Services, One Place!","body":"Link your account to manage your mobile and broadband services effortlessly.","cta":"Link Now","creative":"","owner":"","notes":"Goal: Activation"},{"id":"c2","date":"2026-11-25","kpi":"mau","format":"push","app":"new","audience":"Unlinked accounts / account link failures","name":"Link Account","status":"Planned","header":"Your Flow Account Needs One More Step!","body":"Link your account to unlock a simpler way to manage your Flow services.","cta":"Link Now","creative":"","owner":"","notes":"Goal: Activation"},{"id":"c3","date":"2026-11-23","kpi":"mtu","format":"push","app":"new","audience":"Prepaid users","name":"Prepaid Task Based","status":"Planned","header":"Running Low?","body":"Top up in just a few taps.","cta":"Top Up","creative":"","owner":"","notes":"Goal: Transactional"},{"id":"c4","date":"2026-11-24","kpi":"mtu","format":"push","app":"new","audience":"Prepaid users","name":"Prepaid Task Based","status":"Planned","header":"Stay Connected, Anytime!","body":"Top up your prepaid plan in a few taps and enjoy uninterrupted connectivity.","cta":"Top Up","creative":"","owner":"","notes":"Goal: Transactional"},{"id":"c5","date":"2026-11-26","kpi":"mtu","format":"takeover","app":"new","audience":"Prepaid users","name":"Prepaid Task Based","status":"Planned","header":"Your Next Top-Up Is Just a Tap Away!","body":"Recharge your prepaid number in MyFlow+ and stay connected without the hassle.","cta":"Top Up","creative":"","owner":"","notes":"Goal: Transactional"},{"id":"c6","date":"2026-11-30","kpi":"mtu","format":"push","app":"new","audience":"Prepaid users","name":"Prepaid Task Based","status":"Planned","header":"Keep Your Connection Going!","body":"Running low on credit? Recharge your prepaid number in MyFlow+ in just a few taps.","cta":"Top Up","creative":"","owner":"","notes":"Goal: Transactional"},{"id":"c7","date":"2026-11-23","kpi":"mtu","format":"push","app":"new","audience":"Postpaid users","name":"Postpaid Task Based","status":"Planned","header":"Bill Due?","body":"Pay quickly with MyFlow+.","cta":"Pay Bill","creative":"","owner":"","notes":"Goal: Transactional"},{"id":"c8","date":"2026-11-24","kpi":"mtu","format":"push","app":"new","audience":"Postpaid users","name":"Postpaid Task Based","status":"Planned","header":"Your Bill, One Easy Step Away!","body":"Pay your postpaid bill through MyFlow+ and keep your connection running smoothly.","cta":"Pay Bill","creative":"","owner":"","notes":"Goal: Transactional"},{"id":"c9","date":"2026-11-26","kpi":"mtu","format":"takeover","app":"new","audience":"Postpaid users","name":"Postpaid Task Based","status":"Planned","header":"Take Charge of Your Postpaid Bill!","body":"View your bill, check your balance and make payments conveniently with MyFlow+.","cta":"Pay Bill","creative":"","owner":"","notes":"Goal: Transactional"},{"id":"c10","date":"2026-11-30","kpi":"mtu","format":"push","app":"new","audience":"Postpaid users","name":"Postpaid Task Based","status":"Planned","header":"Stay Ahead of Your Bill!","body":"Check your outstanding balance and pay your postpaid bill with ease through MyFlow+.","cta":"Pay Bill","creative":"","owner":"","notes":"Goal: Transactional"},{"id":"c11","date":"2026-11-23","kpi":"fmc","format":"takeover","app":"new","audience":"Fixed / Broadband users (Fixed → FMC)","name":"Fixed Task Based (Buy Mobile Line)","status":"Planned","header":"Add a Flow Line!","body":"Connect home & mobile.","cta":"Add Line","creative":"","owner":"","notes":"Goal: Sales Conversion and Transactional"},{"id":"c12","date":"2026-11-24","kpi":"fmc","format":"takeover","app":"new","audience":"Fixed / Broadband users (Fixed → FMC)","name":"Fixed Task Based (Buy Mobile Line)","status":"Planned","header":"Make More of Your Home Connection!","body":"Explore Flow mobile plans and bring your home and mobile connectivity together.","cta":"Add Line","creative":"","owner":"","notes":"Goal: Sales Conversion and Transactional"},{"id":"c13","date":"2026-11-26","kpi":"fmc","format":"push","app":"new","audience":"Fixed / Broadband users (Fixed → FMC)","name":"Fixed Task Based (Buy Mobile Line)","status":"Planned","header":"Better Connections Start Here!","body":"Explore Flow mobile plans and discover an easier way to bring your connections together.","cta":"Add Line","creative":"","owner":"","notes":"Goal: Sales Conversion and Transactional"},{"id":"c14","date":"2026-11-30","kpi":"fmc","format":"takeover","app":"new","audience":"Fixed / Broadband users (Fixed → FMC)","name":"Fixed Task Based (Buy Mobile Line)","status":"Planned","header":"Bring More to Your Connectivity!","body":"Already enjoying Flow broadband? Add a mobile connection and manage more with MyFlow+.","cta":"Add Line","creative":"","owner":"","notes":"Goal: Sales Conversion and Transactional"},{"id":"c15","date":"2026-11-23","kpi":"fmc","format":"takeover","app":"new","audience":"FMC users","name":"FMC Task Based (Add a New Mobile Line)","status":"Planned","header":"Add Another Line!","body":"Connect everyone with Flow.","cta":"Add Line","creative":"","owner":"","notes":"Goal: Sales Conversion and Transactional"},{"id":"c16","date":"2026-11-24","kpi":"fmc","format":"push","app":"new","audience":"FMC users","name":"FMC Task Based (Add a New Mobile Line)","status":"Planned","header":"One More Line, More to Share!","body":"Add a mobile line to your existing broadband connection and enjoy more ways to stay connected.","cta":"Add Line","creative":"","owner":"","notes":"Goal: Sales Conversion and Transactional"},{"id":"c17","date":"2026-11-26","kpi":"fmc","format":"push","app":"new","audience":"FMC users","name":"FMC Task Based (Add a New Mobile Line)","status":"Planned","header":"More Lines. More Possibilities!","body":"Add a mobile line to your existing broadband service and enjoy more ways to stay connected.","cta":"Add Line","creative":"","owner":"","notes":"Goal: Sales Conversion and Transactional"},{"id":"c18","date":"2026-11-30","kpi":"fmc","format":"takeover","app":"new","audience":"FMC users","name":"FMC Task Based (Add a New Mobile Line)","status":"Planned","header":"Your Household, More Connected!","body":"Add another mobile line to your existing broadband connection and enjoy more together.","cta":"Add Line","creative":"","owner":"","notes":"Goal: Sales Conversion and Transactional"},{"id":"c19","date":"2026-11-20","kpi":"feat","format":"push","app":"new","audience":"Prepaid users","name":"Prepaid Feature Adoption","status":"Planned","header":"Weekend = 12GB!","body":"Get 12GB for $440.","cta":"Top Up","creative":"","owner":"","notes":"Goal: App Adoption"},{"id":"c20","date":"2026-11-27","kpi":"feat","format":"push","app":"new","audience":"Prepaid users","name":"Prepaid Feature Adoption","status":"Planned","header":"Black Friday, Made Easier!","body":"Recharge your prepaid number, anytime, without stepping out of the app.","cta":"Top Up","creative":"","owner":"","notes":"Goal: App Adoption"},{"id":"c21","date":"2026-11-20","kpi":"feat","format":"push","app":"new","audience":"Postpaid users","name":"Postpaid Feature Adoption","status":"Planned","header":"Need a Hand?","body":"Chat with us anytime.","cta":"Chat Now","creative":"","owner":"","notes":"Goal: App Adoption"},{"id":"c22","date":"2026-11-27","kpi":"feat","format":"push","app":"new","audience":"Postpaid users","name":"Postpaid Feature Adoption","status":"Planned","header":"Make Bill Payments a Breeze!","body":"Skip the extra steps. View and pay your postpaid bill conveniently through MyFlow+.","cta":"Pay Bill","creative":"","owner":"","notes":"Goal: App Adoption"},{"id":"c23","date":"2026-11-20","kpi":"feat","format":"push","app":"new","audience":"Fixed / Broadband users","name":"Fixed Feature Adoption","status":"Planned","header":"WiFi Worries?","body":"We're just a chat away.","cta":"Chat Now","creative":"","owner":"","notes":"Goal: App Adoption"},{"id":"c24","date":"2026-11-27","kpi":"feat","format":"push","app":"new","audience":"Fixed / Broadband users","name":"Fixed Feature Adoption","status":"Planned","header":"How Fast Is Your Connection?","body":"Put your internet to the test with the Network Speed Test feature on MyFlow+.","cta":"Test Speed","creative":"","owner":"","notes":"Goal: App Adoption"},{"id":"c25","date":"2026-11-20","kpi":"feat","format":"push","app":"new","audience":"FMC users","name":"FMC Feature Adoption","status":"Planned","header":"All Bills, One App!","body":"Manage home & mobile payments.","cta":"Pay Bills","creative":"","owner":"","notes":"Goal: App Adoption"},{"id":"c26","date":"2026-11-27","kpi":"feat","format":"push","app":"new","audience":"FMC users","name":"FMC Feature Adoption","status":"Planned","header":"Need a Flow Store Nearby?","body":"Find nearby Flow stores through MyFlow+ whenever you need in-person assistance.","cta":"Chat Now","creative":"","owner":"","notes":"Goal: App Adoption"},{"id":"c27","date":"2026-11-25","kpi":"fmc","format":"push","app":"new","audience":"Drop-offs: Offer, Plan, SIM, Details, Order","name":"Other – Funnel drop-offs (1st touch)","status":"Planned","header":"Found Your Perfect Offer?","body":"Take the next step and explore a plan that keeps you connected.","cta":"Continue","creative":"","owner":"","notes":"Goal: Sales Conversion and Transactional"},{"id":"c28","date":"2026-11-25","kpi":"fmc","format":"push","app":"new","audience":"Drop-offs: Offer, Plan, SIM, Details, Order","name":"Other – Funnel drop-offs (1st touch)","status":"Planned","header":"Your Plan, Your Connection!","body":"You've selected your plan. Complete the next step and get your SIM.","cta":"Choose SIM","creative":"","owner":"","notes":"Goal: Sales Conversion and Transactional"},{"id":"c29","date":"2026-11-25","kpi":"fmc","format":"push","app":"new","audience":"Drop-offs: Offer, Plan, SIM, Details, Order","name":"Other – Funnel drop-offs (1st touch)","status":"Planned","header":"Don't Stop Now!","body":"Your SIM selection is ready. Add your details to move ahead with your order.","cta":"Add Info","creative":"","owner":"","notes":"Goal: Sales Conversion and Transactional"},{"id":"c30","date":"2026-11-25","kpi":"fmc","format":"push","app":"new","audience":"Drop-offs: Offer, Plan, SIM, Details, Order","name":"Other – Funnel drop-offs (1st touch)","status":"Planned","header":"You're Almost There!","body":"Complete your pending order steps and get closer to activating your new connection.","cta":"Resume","creative":"","owner":"","notes":"Goal: Sales Conversion and Transactional"},{"id":"c31","date":"2026-11-20","kpi":"fmc","format":"takeover","app":"new","audience":"Funnel drop-offs, repeat retarget / takeover","name":"Other – Funnel retargeting (2nd touch)","status":"Planned","header":"Your Plan Awaits!","body":"Choose your SIM to continue.","cta":"Choose SIM","creative":"","owner":"","notes":"Goal: Sales Conversion and Transactional"},{"id":"c32","date":"2026-11-20","kpi":"fmc","format":"takeover","app":"new","audience":"Funnel drop-offs, repeat retarget / takeover","name":"Other – Funnel retargeting (2nd touch)","status":"Planned","header":"Don't Stop Now!","body":"Complete your mobile order.","cta":"Resume","creative":"","owner":"","notes":"Goal: Sales Conversion and Transactional"},{"id":"c33","date":"2026-11-27","kpi":"fmc","format":"takeover","app":"new","audience":"Funnel drop-offs, repeat retarget / takeover","name":"Other – Funnel retargeting (2nd touch)","status":"Planned","header":"Black Friday Is Your Sign to Connect!","body":"Don't leave your Flow purchase unfinished. Return to MyFlow+ and complete your order today.","cta":"Choose SIM","creative":"","owner":"","notes":"Goal: Sales Conversion and Transactional"},{"id":"c34","date":"2026-11-27","kpi":"fmc","format":"takeover","app":"new","audience":"Funnel drop-offs, repeat retarget / takeover","name":"Other – Funnel retargeting (2nd touch)","status":"Planned","header":"Don't Miss Your Chance to Get Connected!","body":"Your selected Flow plan is waiting. Take the next step and complete your purchase.","cta":"Resume","creative":"","owner":"","notes":"Goal: Sales Conversion and Transactional"},{"id":"c35","date":"2026-11-25","kpi":"fmc","format":"push","app":"new","audience":"Eligible FMC/eSIM offer viewers who did not pick a plan","name":"App Exclusive – Offer → Plan","status":"Proposed","header":"Still Thinking? $2,400 Is Yours!","body":"Your app-only plan is waiting: 20GB data, 25GB social & 40GB YouTube. $ 2,400/mo + GCT.","cta":"View My Deal","creative":"","owner":"","notes":"Proposal; eligibility and purchaser suppression required. Goal: Sales Conversion and Transactional"},{"id":"c36","date":"2026-11-27","kpi":"fmc","format":"push","app":"new","audience":"Eligible unconverted FMC/eSIM prospects","name":"App Exclusive – Black Friday Push","status":"Proposed","header":"Black Friday. Your $ 2,400 Deal!","body":"You left your Flow deal behind! Get 20GB data, unlimited social & YouTube. Only on MyFlow+.","cta":"Claim My Deal","creative":"","owner":"","notes":"Proposal; eligibility and purchaser suppression required. Goal: Sales Conversion and Transactional"},{"id":"c37","date":"2026-11-27","kpi":"fmc","format":"takeover","app":"new","audience":"Unconverted prospects revisiting app","name":"App Exclusive – Black Friday Takeover","status":"Proposed","header":"Your Black Friday Deal Is Still Here!","body":"Don't leave 20GB data, unlimited social & YouTube behind. Your $ 2,400 app-only deal awaits.","cta":"Resume Offer","creative":"","owner":"","notes":"Proposal; eligibility and purchaser suppression required. Goal: Sales Conversion and Transactional"},{"id":"c38","date":"2026-11-30","kpi":"fmc","format":"push","app":"new","audience":"Eligible unconverted drop-offs; suppress purchasers","name":"App Exclusive – Follow-up","status":"Proposed","header":"Your $ 2,400 Flow Deal Awaits!","body":"Your app-only deal is still calling: 20GB data, unlimited social & YouTube. Ready to finish?","cta":"Complete Deal","creative":"","owner":"","notes":"Proposal; eligibility and purchaser suppression required. Goal: Sales Conversion and Transactional"},{"id":"c39","date":"2026-11-25","kpi":"fmc","format":"push","app":"new","audience":"Eligible offer viewers who abandoned FMC/eSIM before plan selection","name":"App Exclusive – Thanksgiving Eve Push","status":"Proposed","header":"Your Thanksgiving Deal: $ 2,400!","body":"20GB + unlimited social + YouTube. Your app-only offer awaits.","cta":"View Deal","creative":"","owner":"","notes":"Proposal; eligibility and purchaser suppression required. Goal: Sales Conversion / Win-back"},{"id":"c40","date":"2026-11-26","kpi":"fmc","format":"push","app":"new","audience":"Eligible app-exclusive FMC/eSIM order-processing drop-offs","name":"App Exclusive – Thanksgiving Push","status":"Proposed","header":"Your $ 2,400 Thanksgiving Treat!","body":"Your app-only offer awaits. Finish your order today!","cta":"Finish Order","creative":"","owner":"","notes":"Proposal; eligibility and purchaser suppression required. Goal: Sales Conversion / Win-back"}]$plan$::jsonb;
  changes jsonb;
begin
  if public.workspace_role(scope) is distinct from 'admin' or not exists(select 1 from public.workspaces where id=scope and country='JM') then
    raise exception 'An admin must load the original Jamaica plan' using errcode='42501';
  end if;
  select jsonb_agg(
    jsonb_build_object('id',gen_random_uuid(),'action','insert','values',campaign.value || jsonb_build_object('sort_order',campaign.position*1024))
    order by campaign.position
  ) into changes
  from jsonb_array_elements(sample) with ordinality as campaign(value,position);
  perform public.apply_campaign_operation(gen_random_uuid(),jsonb_build_object('workspace_id',scope,'seed',true,'changes',changes));
end $fn$;
revoke all on function public.seed_flow_jamaica_plan(uuid) from public;
grant execute on function public.seed_flow_jamaica_plan(uuid) to authenticated;



alter table public.campaigns add constraint campaign_workspace_key unique(id,workspace_id);
create table public.report_snapshots(
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces,
 campaign_id uuid not null,
 period text not null check(period='cumulative' or period ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
 channel text not null check(channel in ('push','inapp')),
 metrics jsonb not null check(jsonb_typeof(metrics)='object'),
 imported_at timestamptz not null default now(),
 imported_by uuid default auth.uid(),
 unique(campaign_id,period),
 foreign key(campaign_id,workspace_id) references public.campaigns(id,workspace_id) on delete cascade
);
alter table public.report_snapshots enable row level security;
revoke all on public.report_snapshots from anon,authenticated;
grant select on public.report_snapshots to authenticated;
create policy snapshots_read on public.report_snapshots for select to authenticated using(public.workspace_role(workspace_id) is not null);


create function public.import_campaign_results(scope uuid, entries jsonb, filename text)
returns integer language plpgsql security definer set search_path='' as $$
declare item jsonb; cid uuid; p text; channel_kind text; metrics jsonb; total integer := 0;
begin
 if not public.can_edit_workspace(scope) then raise exception 'Workspace editor required' using errcode='42501'; end if;
 if jsonb_typeof(entries) is distinct from 'array' or jsonb_array_length(entries)>500
 then raise exception 'Upload at most 500 matched rows per import'; end if;
 for item in select value from jsonb_array_elements(entries) order by value->>'campaign_id',value->>'period' loop
   cid := (item->>'campaign_id')::uuid;
   p := item->>'period';
   metrics := item->'metrics';
   select case when format='push' then 'push' else 'inapp' end into channel_kind
    from public.campaigns where id=cid and workspace_id=scope for share;
   if not found then raise exception 'One of the campaigns is outside this workspace'; end if;
   if p<>'cumulative' and p<>((p::date)::text) then raise exception 'Invalid reporting date'; end if;
   if jsonb_typeof(metrics) is distinct from 'object' or metrics='{}' then raise exception 'Provide report counts'; end if;
   if exists(select 1 from jsonb_each(metrics) m where m.key not in
      ('recipients','sent','delivered','viewed','clicked','queued','failed','dismissed','converted','revenue_minor')
      or jsonb_typeof(m.value)<>'number' or m.value::text !~ '^[0-9]{1,15}$')
   then raise exception 'Report metrics must be non-negative whole counts'; end if;
   insert into public.report_snapshots(workspace_id,campaign_id,period,channel,metrics,imported_by)
   values(scope,cid,p,channel_kind,metrics,auth.uid())
   on conflict(campaign_id,period) do update set channel=excluded.channel,metrics=excluded.metrics,imported_at=now(),imported_by=excluded.imported_by;
   total:=total+1;
 end loop;
 insert into public.activity(workspace_id,who,what)
 values(scope,auth.uid(),'Imported CPaaS results · '||total||' rows · '||left(coalesce(filename,''),140));
 return total;
end$$;
revoke all on function public.import_campaign_results(uuid,jsonb,text) from public;
grant execute on function public.import_campaign_results(uuid,jsonb,text) to authenticated;

create function public.duplicate_campaign_to_workspace(source_id uuid,target uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare src public.campaigns; new_id uuid:=gen_random_uuid();
begin
 if not public.can_edit_workspace(target) then raise exception 'Target workspace editor required' using errcode='42501'; end if;
 select * into src from public.campaigns where id=source_id;
 if not found then raise exception 'Campaign unavailable' using errcode='42501'; end if;
 if not exists(select 1 from public.workspaces a join public.workspaces b on a.tenant_id=b.tenant_id
   where a.id=src.workspace_id and b.id=target) then
   raise exception 'Rollouts must stay within one tenant' using errcode='42501';
 end if;
 insert into public.campaigns(id,workspace_id,date,kpi,format,app,name,header,body,cta,creative,image_data,notes)
 values(new_id,target,src.date,src.kpi,src.format,src.app,src.name,src.header,src.body,src.cta,src.creative,src.image_data,src.notes);
 return new_id;
end$$;
revoke all on function public.duplicate_campaign_to_workspace(uuid,uuid) from public;
grant execute on function public.duplicate_campaign_to_workspace(uuid,uuid) to authenticated;

create function public.log_workspace_export(scope uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if public.workspace_role(scope) is null then raise exception 'Workspace access required' using errcode='42501'; end if;
 insert into public.activity(workspace_id,who,what) values(scope,auth.uid(),'Exported campaign CSV');
end$$;
revoke all on function public.log_workspace_export(uuid) from public;
grant execute on function public.log_workspace_export(uuid) to authenticated;

create table public.workspace_assets(
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces,
 name text not null check(length(trim(name)) between 1 and 120),
 image_data text not null check(length(image_data)<=2800000 and image_data ~ '^data:image/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$'),
 uploaded_by uuid default auth.uid(),
 created_at timestamptz not null default now()
);
alter table public.workspace_assets enable row level security;
revoke all on public.workspace_assets from anon,authenticated;
grant select,insert,delete on public.workspace_assets to authenticated;
create policy asset_read on public.workspace_assets for select to authenticated using(public.workspace_role(workspace_id) is not null);
create policy asset_create on public.workspace_assets for insert to authenticated with check(public.can_edit_workspace(workspace_id) and uploaded_by=auth.uid());
create policy asset_delete on public.workspace_assets for delete to authenticated using(public.workspace_role(workspace_id)='admin' or (public.can_edit_workspace(workspace_id) and uploaded_by=auth.uid()));

create function public.log_asset_change() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then insert into public.activity(workspace_id,who,what) values(new.workspace_id,auth.uid(),'Added creative · '||new.name);
 else insert into public.activity(workspace_id,who,what) values(old.workspace_id,auth.uid(),'Removed creative · '||old.name);
 end if;
 return null;
end$$;
revoke all on function public.log_asset_change() from public;
create trigger log_asset_change after insert or delete on public.workspace_assets for each row execute function public.log_asset_change();
create function public.notify_workspace_change() returns trigger language plpgsql security definer set search_path='' as $$
declare scope uuid;
begin
 if tg_op='DELETE' then scope:=old.workspace_id; else scope:=new.workspace_id; end if;
 perform realtime.send('{}'::jsonb,'changed','studio:'||scope::text,true);
 return null;
end$$;
revoke all on function public.notify_workspace_change() from public;
create trigger notify_activity after insert on public.activity for each row execute function public.notify_workspace_change();
create trigger notify_template after insert on public.campaign_templates for each row execute function public.notify_workspace_change();
commit;
