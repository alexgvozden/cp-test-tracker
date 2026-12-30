-- Quillmark initial schema

create table studios (
  id serial primary key,
  name text not null,
  currency text not null default 'GBP' check (currency in ('GBP', 'EUR', 'USD')),
  week_start int not null default 1 check (week_start in (0, 1)),
  timezone text not null default 'Europe/London',
  created_at timestamptz not null default now()
);

create table users (
  id serial primary key,
  studio_id int not null references studios(id) on delete cascade,
  name text not null,
  email text not null unique,
  password_hash text not null,
  role text not null check (role in ('owner', 'member')),
  hourly_rate_cents int not null default 0 check (hourly_rate_cents >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index users_studio on users(studio_id);

create table sessions (
  token_hash text primary key,
  user_id int not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table clients (
  id serial primary key,
  studio_id int not null references studios(id) on delete cascade,
  name text not null,
  contact_name text not null default '',
  email text not null default '',
  phone text not null default '',
  address text not null default '',
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create index clients_studio on clients(studio_id);

create table projects (
  id serial primary key,
  studio_id int not null references studios(id) on delete cascade,
  client_id int not null references clients(id),
  name text not null,
  code text not null default '',
  budget_hours int not null default 0 check (budget_hours >= 0),
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now()
);
create index projects_studio on projects(studio_id);
create index projects_client on projects(client_id);

create table project_members (
  project_id int not null references projects(id) on delete cascade,
  user_id int not null references users(id) on delete cascade,
  primary key (project_id, user_id)
);

create table invoices (
  id bigserial primary key,
  studio_id int not null references studios(id) on delete cascade,
  client_id int not null references clients(id),
  number text not null,
  period_month date not null,
  issued_on date not null,
  due_on date not null,
  status text not null default 'sent' check (status in ('sent', 'late', 'paid')),
  currency text not null,
  total_cents bigint not null check (total_cents >= 0),
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique (studio_id, number)
);
create index invoices_studio_client on invoices(studio_id, client_id);
create index invoices_status_due on invoices(status, due_on);

create table entries (
  id bigserial primary key,
  studio_id int not null references studios(id) on delete cascade,
  user_id int not null references users(id),
  project_id int not null references projects(id),
  started_at timestamptz not null,
  ended_at timestamptz,
  minutes int check (minutes is null or minutes >= 1),
  note text not null default '',
  rate_cents int not null check (rate_cents >= 0),
  invoice_id bigint references invoices(id),
  created_at timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at),
  check ((ended_at is null) = (minutes is null))
);

-- A person can have at most one running timer.
create unique index entries_one_running on entries(user_id) where ended_at is null;
create index entries_studio_started on entries(studio_id, started_at);
create index entries_user_started on entries(user_id, started_at desc);
create index entries_project_started on entries(project_id, started_at desc);
create index entries_unbilled on entries(studio_id, project_id, started_at) where invoice_id is null;
create index entries_invoice on entries(invoice_id) where invoice_id is not null;

create table invoice_items (
  id bigserial primary key,
  invoice_id bigint not null references invoices(id) on delete cascade,
  entry_id bigint not null unique references entries(id),
  project_name text not null,
  user_name text not null,
  work_date date not null,
  minutes int not null,
  rate_cents int not null,
  amount_cents bigint not null
);
create index invoice_items_invoice on invoice_items(invoice_id);

create table mails (
  id bigserial primary key,
  studio_id int not null references studios(id) on delete cascade,
  kind text not null,
  week_start date,
  to_email text not null,
  subject text not null,
  body text not null,
  created_at timestamptz not null default now(),
  unique (studio_id, kind, week_start)
);

-- An entry that sits on an invoice can never be changed or removed.
create function forbid_invoiced_entry_change() returns trigger as $$
begin
  if old.invoice_id is not null then
    raise exception 'entry is on an invoice and cannot be changed' using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$ language plpgsql;

create trigger entries_invoiced_guard
  before update or delete on entries
  for each row execute function forbid_invoiced_entry_change();
