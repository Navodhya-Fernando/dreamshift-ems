-- ITSM core schema. Additive only: creates the `itsm` schema and its own objects, nothing else.

create schema if not exists itsm;
set search_path = itsm, public;

-- People are mirrored from EMS token claims. EMS remains the source of truth for identity.
create table people (
  id              text primary key,               -- EMS user id
  email           text not null,
  name            text not null,
  ems_role        text not null default 'EMPLOYEE',
  active          boolean not null default true,
  department_id   uuid,
  last_seen_at    timestamptz not null default now(),
  created_at      timestamptz not null default now()
);
create unique index people_email_key on people (lower(email));

create table departments (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique,
  name            text not null,
  head_person_id  text references people(id),
  created_at      timestamptz not null default now()
);
alter table people add constraint people_department_fk foreign key (department_id) references departments(id);

-- ITSM roles on top of the EMS role. Employee is implicit for every active person.
create table role_assignments (
  person_id   text not null references people(id),
  role        text not null check (role in ('department_head','engineer','technology_admin','knowledge_admin','system_admin')),
  granted_by  text references people(id),
  granted_at  timestamptz not null default now(),
  primary key (person_id, role)
);

create table engineer_profiles (
  person_id                text primary key references people(id),
  title                    text not null,
  expertise                text[] not null default '{}',
  weekly_capacity_minutes  int not null default 0 check (weekly_capacity_minutes >= 0),
  reserved_incident_pct    int not null default 10 check (reserved_incident_pct between 0 and 100),
  active                   boolean not null default true
);

-- Service catalogue -------------------------------------------------------------------------
create table service_categories (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique,
  name         text not null,
  description  text not null default '',
  sort_order   int not null default 0,
  active       boolean not null default true
);

create table request_types (
  id                 uuid primary key default gen_random_uuid(),
  category_id        uuid not null references service_categories(id),
  code               text not null unique,
  name               text not null,
  description        text not null default '',
  kind               text not null default 'request' check (kind in ('request','incident','change')),
  form_schema        jsonb not null default '[]'::jsonb,
  default_priority   text not null default 'P3' check (default_priority in ('P1','P2','P3','P4')),
  requires_approval  boolean not null default false,
  active             boolean not null default true,
  sort_order         int not null default 0
);

create table routing_rules (
  id                 uuid primary key default gen_random_uuid(),
  category_id        uuid references service_categories(id),
  request_type_id    uuid references request_types(id),
  system_ref         text,
  primary_person_id  text not null references people(id),
  backup_person_id   text references people(id),
  precedence         int not null default 100,
  active             boolean not null default true
);

-- Tickets -------------------------------------------------------------------------------------
create sequence ticket_number_seq start 1001;

create table tickets (
  id                        uuid primary key default gen_random_uuid(),
  reference                 text not null unique,
  kind                      text not null default 'request' check (kind in ('request','incident','change')),
  requester_id              text not null references people(id),
  department_id             uuid references departments(id),
  category_id               uuid not null references service_categories(id),
  request_type_id           uuid not null references request_types(id),
  title                     text not null check (length(title) between 3 and 200),
  description               text not null default '',
  form_data                 jsonb not null default '{}'::jsonb,
  business_impact           text not null default '',
  business_justification    text not null default '',
  requested_deadline        date,
  committed_deadline        timestamptz,
  priority                  text not null default 'P3' check (priority in ('P1','P2','P3','P4')),
  status                    text not null default 'submitted' check (status in (
                              'submitted','triage','accepted','scheduled','in_progress','testing',
                              'awaiting_confirmation','closed','waiting_for_info','blocked','on_hold',
                              'rejected','cancelled','reopened')),
  assignee_id               text references people(id),
  suggested_assignee_id     text references people(id),
  estimated_effort_minutes  int check (estimated_effort_minutes >= 0),
  actual_effort_minutes     int not null default 0 check (actual_effort_minutes >= 0),
  related_systems           text[] not null default '{}',
  approval_required         boolean not null default false,
  approval_status           text not null default 'not_required' check (approval_status in ('not_required','pending','approved','declined')),
  resolution                text,
  parent_id                 uuid references tickets(id),
  duplicate_of_id           uuid references tickets(id),
  source                    text not null default 'portal' check (source in ('portal','message','assistant','integration','engineer')),
  source_ref                text,
  version                   int not null default 1,
  first_response_at         timestamptz,
  closed_at                 timestamptz,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  check (duplicate_of_id is null or duplicate_of_id <> id),
  check (parent_id is null or parent_id <> id)
);
-- One ticket per external source item (e.g. one EMS conversation, one failing workflow run).
create unique index tickets_source_ref_key on tickets (source, source_ref) where source_ref is not null;
create index tickets_requester_idx on tickets (requester_id, created_at desc);
create index tickets_assignee_status_idx on tickets (assignee_id, status);
create index tickets_status_idx on tickets (status, created_at desc);
create index tickets_department_idx on tickets (department_id);
create index tickets_parent_idx on tickets (parent_id);

create table ticket_links (
  from_ticket_id  uuid not null references tickets(id),
  to_ticket_id    uuid not null references tickets(id),
  kind            text not null check (kind in ('related','blocks','depends_on')),
  created_by      text references people(id),
  created_at      timestamptz not null default now(),
  primary key (from_ticket_id, to_ticket_id, kind),
  check (from_ticket_id <> to_ticket_id)
);

create table ticket_comments (
  id          uuid primary key default gen_random_uuid(),
  ticket_id   uuid not null references tickets(id),
  author_id   text references people(id),
  visibility  text not null check (visibility in ('public','internal')),
  body        text not null check (length(body) between 1 and 20000),
  source      text not null default 'itsm' check (source in ('itsm','ems','assistant','system')),
  created_at  timestamptz not null default now()
);
create index ticket_comments_ticket_idx on ticket_comments (ticket_id, created_at);

create table ticket_audit (
  id          bigint generated always as identity primary key,
  ticket_id   uuid not null references tickets(id),
  actor_id    text references people(id),
  action      text not null,
  before      jsonb,
  after       jsonb,
  reason      text,
  created_at  timestamptz not null default now()
);
create index ticket_audit_ticket_idx on ticket_audit (ticket_id, id);

-- Idempotent ticket creation from clients that retry.
create table idempotency_keys (
  key          text not null,
  person_id    text not null references people(id),
  ticket_id    uuid not null references tickets(id),
  created_at   timestamptz not null default now(),
  primary key (person_id, key)
);

-- Transactional outbox (ADR-006) ------------------------------------------------------------
create table outbox_events (
  id               uuid primary key default gen_random_uuid(),
  event_type       text not null,
  event_version    int not null default 1,
  source           text not null default 'itsm',
  actor_id         text,
  entity_type      text not null,
  entity_id        text not null,
  payload          jsonb not null,
  correlation_id   uuid not null default gen_random_uuid(),
  idempotency_key  text not null unique,
  status           text not null default 'pending' check (status in ('pending','processing','delivered','failed')),
  attempts         int not null default 0,
  next_attempt_at  timestamptz not null default now(),
  last_error       text,
  created_at       timestamptz not null default now(),
  delivered_at     timestamptz
);
create index outbox_pending_idx on outbox_events (next_attempt_at) where status = 'pending';
