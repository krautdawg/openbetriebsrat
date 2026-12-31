-- Settings, term, mandates, chair, absences, accounts of people. Rights follow from dated facts: role_grant becomes a view (in 1002).
create extension if not exists btree_gist;

-- Composite keys, so that a foreign key also proves "same organisation".
alter table person add constraint person_org_key unique (id, organization_id);
alter table app_user add constraint app_user_org_key unique (id, organization_id);
alter table file add constraint file_org_key unique (id, organization_id);

create function br_today(org uuid) returns date language sql stable as $$
  select (now() at time zone time_zone)::date from organization where id = org;
$$;

create function br_next_number(org uuid, what text, y integer) returns integer language sql as $$
  insert into number_sequence (organization_id, kind, year, next_value) values (org, what, y, 2)
  on conflict (organization_id, kind, year) do update set next_value = number_sequence.next_value + 1
  returning next_value - 1;
$$;

create table council_settings (                            -- no row = set-up not finished
  organization_id uuid primary key references organization(id),
  employer_name text not null check (length(employer_name) between 1 and 200),
  establishment text not null check (length(establishment) between 1 and 200),   -- Betrieb
  land text not null check (land in ('BW','BY','BE','BB','HB','HH','HE','MV','NI','NW','RP','SL','SN','ST','SH','TH')),
  local_holidays text[] not null default '{}' check (local_holidays <@ array['corpus_christi', 'assumption', 'augsburg']),  -- holidays of parts of a state
  over_twenty boolean not null,                            -- company with more than twenty voters: § 99 applies
  hosting_shape text not null check (hosting_shape in ('employer', 'council', 'host')),
  office_closes_at time not null default '17:00',          -- the council's own value: a later receipt gets a note, never another date
  invite_days smallint check (invite_days between 0 and 30),   -- from the rules of procedure; null = none agreed
  rules_adopted_on date,
  video_clause_on date,                                    -- § 30 (2) no. 1: day of the resolution on the clause
  factor_for_cases boolean not null default false,
  agents_enabled_at timestamptz,                           -- null = no agent token and no API key gets in
  agents_enabled_by uuid references app_user(id),
  agents_resolution_on date,
  updated_at timestamptz not null default now(),
  constraint video_needs_rules check (video_clause_on is null or rules_adopted_on is not null),
  constraint agents_complete check (num_nonnulls(agents_enabled_at, agents_enabled_by, agents_resolution_on) in (0, 3))
);
create trigger zz_bump_updated_at before update on council_settings for each row execute function ov_bump_updated_at();

create table person_account (                              -- which sign-in belongs to which person
  person_id uuid primary key,
  user_id uuid not null unique,
  organization_id uuid not null,
  created_at timestamptz not null default now(),
  foreign key (person_id, organization_id) references person (id, organization_id),
  foreign key (user_id, organization_id) references app_user (id, organization_id) on delete cascade
);

create table council_term (                                -- one elected council; its regular end locks nobody out
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  seats smallint not null check (seats between 3 and 99 and seats % 2 = 1),      -- § 9
  reduced_to smallint,                                     -- fewer members and nobody left to move up; set by the chair with a reason
  reduced_reason text check (length(reduced_reason) between 3 and 300),
  election text not null check (election in ('lists', 'persons')),
  minority_gender text check (minority_gender in ('f', 'm')),                    -- § 15 (2)
  minority_min smallint check (minority_min between 0 and 99),
  starts_on date not null,
  regular_end_on date not null,
  ended_on date,                                           -- last day, written when the next term is activated
  active boolean not null default false,                   -- false = being prepared, gives no rights
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id),
  constraint term_dates check (regular_end_on > starts_on and (ended_on is null or ended_on >= starts_on)),
  constraint term_minority check (num_nonnulls(minority_gender, minority_min) in (0, 2)),
  constraint term_reduced check (num_nonnulls(reduced_to, reduced_reason) in (0, 2) and (reduced_to is null or reduced_to between 1 and seats - 1)),
  constraint term_one_active exclude using gist (organization_id with =, daterange(starts_on, ended_on, '[]') with &&) where (active)
);
create trigger zz_bump_updated_at before update on council_term for each row execute function ov_bump_updated_at();

create table mandate (                                     -- why somebody belongs to the council's work; ended, never deleted
  id uuid primary key default uuidv7(),
  organization_id uuid not null,
  term_id uuid not null,
  person_id uuid not null,
  kind text not null check (kind in ('member', 'substitute', 'sbv', 'jav', 'office')),
  list_label text check (length(list_label) between 1 and 80),
  list_place smallint check (list_place between 1 and 500),
  votes integer check (votes >= 0),                        -- election of persons
  gender text check (gender in ('f', 'm', 'x')),           -- only for § 15 (2)
  starts_on date not null,
  ends_on date,
  end_reason text check (length(end_reason) between 3 and 300),
  allowed_on date,                                         -- office staff: day of the council's resolution
  cases_allowed_on date,                                   -- office staff: day of the resolution that opens personnel cases
  import_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (term_id, organization_id) references council_term (id, organization_id),
  foreign key (person_id, organization_id) references person (id, organization_id),
  unique (id, organization_id),
  constraint mandate_dates check (ends_on is null or ends_on >= starts_on),
  constraint mandate_office check (case when kind = 'office' then allowed_on is not null else num_nonnulls(allowed_on, cases_allowed_on) = 0 end),
  constraint mandate_once exclude using gist (term_id with =, person_id with =, (kind in ('sbv', 'jav')) with =, daterange(starts_on, ends_on, '[]') with &&),
  constraint mandate_place exclude using gist (term_id with =, list_label with =, list_place with =, daterange(starts_on, ends_on, '[]') with &&) where (kind in ('member', 'substitute'))
);
create index mandate_person_idx on mandate (person_id);
create trigger zz_bump_updated_at before update on mandate for each row execute function ov_bump_updated_at();
create trigger mandate_person_not_archived before insert on mandate for each row execute function ov_person_not_archived('person_id');

create function br_mandate_seats() returns trigger language plpgsql as $$
declare t council_term; n integer;
begin
  if new.kind <> 'member' then return new; end if;
  select * into t from council_term where id = new.term_id for no key update;     -- two entries at once wait for each other; plain `for update` would deadlock with their foreign keys
  select max(c) into n from (
    select count(*) as c from mandate d join mandate m on m.term_id = d.term_id and m.kind = 'member' and d.starts_on <@ daterange(m.starts_on, m.ends_on, '[]')
    where d.term_id = new.term_id and d.kind = 'member' group by d.id) x;
  if n > t.seats then
    raise exception 'more members than seats' using errcode = 'check_violation', constraint = 'mandate_seats';
  end if;
  return new;
end $$;
create trigger mandate_seats after insert or update on mandate for each row execute function br_mandate_seats();

create table council_office (                              -- chair and deputy, § 26; may change during a term
  id uuid primary key default uuidv7(),
  organization_id uuid not null,
  mandate_id uuid not null,
  office text not null check (office in ('chair', 'deputy')),
  starts_on date not null,
  ends_on date,
  created_at timestamptz not null default now(),
  foreign key (mandate_id, organization_id) references mandate (id, organization_id),
  constraint office_dates check (ends_on is null or ends_on >= starts_on),
  constraint office_one_holder exclude using gist (organization_id with =, office with =, daterange(starts_on, ends_on, '[]') with &&),
  constraint office_one_per_person exclude using gist (mandate_id with =, daterange(starts_on, ends_on, '[]') with &&)
);

create table absence (                                     -- known in advance; a rough kind only, never an illness
  id uuid primary key default uuidv7(),
  organization_id uuid not null,
  mandate_id uuid not null,
  starts_on date not null,
  ends_on date not null,
  reason text not null check (reason in ('leave', 'other')),
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  foreign key (mandate_id, organization_id) references mandate (id, organization_id),
  constraint absence_dates check (ends_on >= starts_on),
  constraint absence_overlap exclude using gist (mandate_id with =, daterange(starts_on, ends_on, '[]') with &&)
);

-- What the quorum of § 33 (2) is counted against.
create function br_base(term uuid) returns integer language sql stable as $$
  select coalesce(reduced_to, seats)::integer from council_term where id = term;
$$;

create or replace function ov_seed_builtin_roles(org uuid) returns void language sql as $$
  insert into role (organization_id, builtin_key, name, permissions, restricted_fields) values
  (org, 'admin', 'Vorsitz',
    '{"council":"write","meetings":"write","cases":"write","persons":"write","communication":"write","documents":"write","settings":"write","audit":"read","exports":"write","api":"write"}', '{}'),
  (org, 'member', 'Mitglied',
    '{"council":"read","meetings":"write","cases":"write","persons":"read","communication":"none","documents":"write","settings":"read","audit":"read","exports":"none","api":"none"}', '{}'),
  (org, 'office', 'Büro',
    '{"council":"read","meetings":"write","cases":"none","persons":"none","communication":"none","documents":"write","settings":"none","audit":"none","exports":"none","api":"none"}', '{}'),
  (org, 'office_cases', 'Büro mit Personalfällen',
    '{"council":"read","meetings":"write","cases":"write","persons":"none","communication":"none","documents":"write","settings":"none","audit":"none","exports":"none","api":"none"}', '{}'),
  (org, 'stand_in', 'Ersatz im Einsatz',
    '{"council":"none","meetings":"none","cases":"none","persons":"none","communication":"none","documents":"none","settings":"none","audit":"none","exports":"none","api":"none"}', '{}'),
  (org, 'guest', 'SBV und JAV',
    '{"council":"none","meetings":"none","cases":"none","persons":"none","communication":"none","documents":"none","settings":"none","audit":"none","exports":"none","api":"none"}', '{}')
  on conflict (organization_id, builtin_key) do nothing;
$$;

-- A new app: an organisation can exist only on a developer's machine, and it is set up again.
do $$ begin
  if exists (select from organization) then raise exception 'openbetriebsrat starts on an empty database'; end if;
end $$;

alter table mail_template drop constraint mail_template_key_check;
alter table mail_template add constraint mail_template_key_check check (key in ('invitation', 'password_reset', 'meeting_invitation', 'meeting_cancelled', 'meeting_reply_no', 'case_new', 'case_due'));
alter table file drop constraint file_purpose_check;
alter table file add constraint file_purpose_check check (purpose in ('document', 'export', 'signature', 'record'));   -- record = served only by the routes of its case or meeting
