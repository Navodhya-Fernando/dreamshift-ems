-- Row Level Security: the database-level backstop to the service's own checks (ADR-003).
-- The service runs every request as `itsm_app` (non-owner, so RLS applies) with SET LOCAL
-- settings app.user_id / app.is_staff / app.head_of / app.is_system.
set search_path = itsm, public;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'itsm_app') then
    create role itsm_app nologin;
  end if;
end $$;

create or replace function itsm.uid() returns text language sql stable as
  $$ select coalesce(current_setting('app.user_id', true), '') $$;
create or replace function itsm.is_staff() returns boolean language sql stable as
  $$ select coalesce(current_setting('app.is_staff', true), 'off') = 'on' $$;
create or replace function itsm.is_system() returns boolean language sql stable as
  $$ select coalesce(current_setting('app.is_system', true), 'off') = 'on' $$;
create or replace function itsm.head_of() returns uuid[] language sql stable as
  $$ select coalesce(string_to_array(nullif(current_setting('app.head_of', true), ''), ',')::uuid[], '{}') $$;

grant usage on schema itsm to itsm_app;
grant select, insert, update on all tables in schema itsm to itsm_app;
grant delete on itsm.ticket_links, itsm.role_assignments to itsm_app;
grant usage, select on all sequences in schema itsm to itsm_app;
grant execute on all functions in schema itsm to itsm_app;

-- Tickets
alter table tickets enable row level security;
alter table tickets force row level security;
create policy tickets_read on tickets for select using (
  is_system() or is_staff() or requester_id = uid() or department_id = any(head_of()));
create policy tickets_create on tickets for insert with check (
  is_system() or is_staff() or requester_id = uid());
create policy tickets_update on tickets for update using (
  is_system() or is_staff() or requester_id = uid());

-- Comments: internal notes are staff-only at the database level too.
alter table ticket_comments enable row level security;
alter table ticket_comments force row level security;
create policy comments_read on ticket_comments for select using (
  (visibility = 'public' or is_staff() or is_system())
  and exists (select 1 from tickets t where t.id = ticket_id));
create policy comments_create on ticket_comments for insert with check (
  (is_system() or author_id = uid())
  and (visibility = 'public' or is_staff() or is_system())
  and exists (select 1 from tickets t where t.id = ticket_id));

-- Audit: staff see everything; requesters see the employee-facing actions on their tickets.
alter table ticket_audit enable row level security;
alter table ticket_audit force row level security;
create policy audit_read on ticket_audit for select using (
  is_system() or is_staff()
  or (action in ('created','status_changed','assigned','deadline_committed','commented')
      and exists (select 1 from tickets t where t.id = ticket_id)));
create policy audit_create on ticket_audit for insert with check (is_system() or actor_id = uid());

alter table ticket_links enable row level security;
alter table ticket_links force row level security;
create policy links_read on ticket_links for select using (
  exists (select 1 from tickets t where t.id = from_ticket_id));
create policy links_write on ticket_links for all using (is_system() or is_staff())
  with check (is_system() or is_staff());

alter table idempotency_keys enable row level security;
alter table idempotency_keys force row level security;
create policy idem_own on idempotency_keys for all using (person_id = uid() or is_system())
  with check (person_id = uid() or is_system());

-- Outbox: the app role cannot write it directly. Events are enqueued through a SECURITY DEFINER
-- function (owned by the schema owner, which is not subject to RLS because it is not FORCEd here),
-- so ON CONFLICT dedupe works without granting employees read access to other people's events.
alter table outbox_events enable row level security;
revoke insert, update on outbox_events from itsm_app;
create policy outbox_read on outbox_events for select using (is_system() or is_staff());

create or replace function itsm.enqueue_event(
  p_event_type text, p_event_version int, p_actor_id text, p_entity_type text, p_entity_id text,
  p_payload jsonb, p_correlation_id uuid, p_idempotency_key text
) returns void language sql security definer set search_path = itsm, pg_temp as $$
  insert into itsm.outbox_events (event_type, event_version, actor_id, entity_type, entity_id, payload,
                                  correlation_id, idempotency_key)
  values (p_event_type, p_event_version, p_actor_id, p_entity_type, p_entity_id, p_payload,
          p_correlation_id, p_idempotency_key)
  on conflict (idempotency_key) do nothing
$$;
revoke all on function itsm.enqueue_event(text, int, text, text, text, jsonb, uuid, text) from public;
grant execute on function itsm.enqueue_event(text, int, text, text, text, jsonb, uuid, text) to itsm_app;

-- People: everyone may read the directory; a person may upsert only their own row.
alter table people enable row level security;
alter table people force row level security;
create policy people_read on people for select using (true);
create policy people_self_insert on people for insert with check (id = uid() or is_system() or is_staff());
create policy people_self_update on people for update using (id = uid() or is_system() or is_staff());

-- Configuration tables: readable by all, writable by staff/system (the service also checks the
-- specific admin role before writing).
do $$
declare t text;
begin
  foreach t in array array['departments','role_assignments','engineer_profiles','service_categories',
                           'request_types','routing_rules'] loop
    execute format('alter table itsm.%I enable row level security', t);
    execute format('alter table itsm.%I force row level security', t);
    execute format('create policy %I on itsm.%I for select using (true)', t || '_read', t);
    execute format('create policy %I on itsm.%I for insert with check (itsm.is_system() or itsm.is_staff())', t || '_insert', t);
    execute format('create policy %I on itsm.%I for update using (itsm.is_system() or itsm.is_staff())', t || '_update', t);
  end loop;
end $$;

create policy role_assignments_delete on itsm.role_assignments for delete using (itsm.is_system() or itsm.is_staff());
