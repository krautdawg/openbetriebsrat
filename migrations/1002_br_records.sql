create table attachment (                                  -- a stored file and the one record it belongs to
  file_id uuid primary key,
  organization_id uuid not null,
  case_id uuid,
  reply_id uuid,
  item_id uuid,
  meeting_id uuid,
  kind text not null check (kind in ('request', 'proof', 'extension', 'paper', 'signed_minutes')),
  employer_secret boolean not null default false,          -- § 79 (1): expressly marked as secret by the employer
  for_guests boolean not null default false,               -- shown to SBV and JAV
  created_at timestamptz not null default now(),
  foreign key (file_id, organization_id) references file (id, organization_id) on delete cascade,
  foreign key (case_id, organization_id) references council_case (id, organization_id),
  foreign key (reply_id, organization_id) references case_reply (id, organization_id),
  foreign key (item_id, organization_id) references agenda_item (id, organization_id),
  foreign key (meeting_id, organization_id) references meeting (id, organization_id),
  constraint attachment_owner check (case kind
    when 'request' then case_id is not null when 'extension' then case_id is not null
    when 'proof' then reply_id is not null when 'paper' then item_id is not null else meeting_id is not null end
    and num_nonnulls(case_id, reply_id, item_id, meeting_id) = 1),
  constraint attachment_guests check (not for_guests or kind = 'paper')
);
create index attachment_case_idx on attachment (case_id);
create index attachment_reply_idx on attachment (reply_id);
create index attachment_item_idx on attachment (item_id);
create index attachment_meeting_idx on attachment (meeting_id);

create table reminder_sent (                               -- one mail per person, case and stage, also after a restart
  organization_id uuid not null references organization(id),
  user_id uuid not null references app_user(id) on delete cascade,
  case_id uuid not null references council_case(id) on delete cascade,
  stage text not null check (stage in ('new', 'soon', 'target', 'last_day', 'passed')),
  period text not null,                                    -- which period of the case and its day, so a changed fact reminds again
  sent_at timestamptz not null default now(),
  primary key (user_id, case_id, stage, period)
);

create table import_run (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  layout text not null check (layout in ('council', 'cases', 'resolutions')),
  file_name text not null check (length(file_name) between 1 and 255),
  status text not null default 'preview' check (status in ('preview', 'committed', 'undone')),
  rows_encrypted text,                                     -- the file and its preview; gone with the commit, else after 24 hours
  mapping jsonb not null default '{}',
  counts jsonb not null default '{}',
  person_ids uuid[] not null default '{}',                 -- people this run created
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  committed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (id, organization_id),
  constraint import_state check ((status = 'preview') = (rows_encrypted is not null) and (status = 'preview') = (committed_at is null))
);
create trigger zz_bump_updated_at before update on import_run for each row execute function ov_bump_updated_at();
alter table mandate add constraint mandate_import_fkey foreign key (import_id, organization_id) references import_run (id, organization_id);
alter table council_case add constraint council_case_import_fkey foreign key (import_id, organization_id) references import_run (id, organization_id);
alter table case_reply add constraint case_reply_import_fkey foreign key (import_id, organization_id) references import_run (id, organization_id);

create table old_resolution (                              -- taken over from a list: shown and searched, never counted as checked
  id uuid primary key default uuidv7(),
  organization_id uuid not null,
  import_id uuid not null,
  number text check (length(number) <= 40),
  held_on date,
  topic text check (length(topic) <= 300),
  wording_encrypted text not null,
  votes_text text check (length(votes_text) <= 120),       -- as written in the list
  result_text text check (length(result_text) <= 120),
  created_at timestamptz not null default now(),
  foreign key (import_id, organization_id) references import_run (id, organization_id)
);
create index old_resolution_org_idx on old_resolution (organization_id, held_on);

-- Rights are a consequence, not an entry: nothing can be granted by hand.
drop table role_grant;
create view role_grant as
  with d as not materialized (select id as organization_id, br_today(id) as today from organization),
  serving as not materialized (
    select m.*, a.user_id, d.today from mandate m
      join council_term t on t.id = m.term_id and t.active
      join person_account a on a.person_id = m.person_id
      join d on d.organization_id = m.organization_id
    where d.today <@ daterange(m.starts_on, m.ends_on, '[]') and d.today <@ daterange(t.starts_on, t.ended_on, '[]')),
  facts as not materialized (
    select o.id, s.organization_id, s.user_id, 'admin' as builtin_key, o.created_at from council_office o join serving s on s.id = o.mandate_id and s.kind = 'member'
      where s.today <@ daterange(o.starts_on, o.ends_on, '[]')
    union all
    select id, organization_id, user_id, case when kind = 'member' then 'member' when kind = 'office' and cases_allowed_on <= today then 'office_cases' when kind = 'office' then 'office' else 'guest' end, created_at
      from serving where kind <> 'substitute' and (kind <> 'office' or allowed_on <= today)
    union all
    select p.id, s.organization_id, s.user_id, 'stand_in', p.created_at from participant p join serving s on s.id = p.mandate_id join meeting g on g.id = p.meeting_id
      where p.role = 'stand_in' and p.invited_at is not null and p.reply is distinct from 'no' and g.cancelled_at is null and g.held_on >= s.today)
  select distinct on (f.user_id, f.builtin_key) f.id, f.organization_id, f.user_id, r.id as role_id, f.created_at
  from facts f join role r on r.organization_id = f.organization_id and r.builtin_key = f.builtin_key
  order by f.user_id, f.builtin_key, f.id;
