# Design: openbetriebsrat-core

## Context

The app is a clone of the suite chassis (`ddf2f41`): accounts, roles, persons, mail, audit, GDPR, jobs, demo, MCP and landing page exist. This change adds the office work of a works council: requests of the employer with their deadlines, meetings, resolutions, minutes.

Sources, in this order: `research/openbetriebsrat/legal.md` (wins on law and wording), `product.md`, `competition/feature-matrix.md`. Looks come from `DESIGN.md` and `docs/design/`; about data, rules, groups and navigation this file wins.

Users: chair and deputy (volunteers, often alone with the paperwork), members who read before a meeting, a council secretary, substitutes who appear twice a year. Nobody is technical.

Terms: *council* = Gremium; *term* = Amtszeit; *mandate* = why somebody belongs to the council's work; *case* = Anfrage des Arbeitgebers; *reply* = Antwort; *delivery* = Zugang; *item* = Tagesordnungspunkt; *stand-in* = Ersatzmitglied im Einsatz; *minutes* = Niederschrift; *signature note* = the entry that the paper has been signed.

## Goals / Non-Goals

**Goals**

- Every open case shows its last day with the calculation, or what is missing and the day to act by as a precaution. No case is ever shown as done without a recorded delivery.
- A letter to the employer cannot exist without an adopted resolution on exactly this case.
- The result of a vote is computed from attendance and numbers by the database, never typed.
- Rights follow from dated facts and end without anybody doing anything. Every regular member reads everything (§ 34 (3) BetrVG); the employer gets no account.
- Five lanes can build at the same time without touching the same file.

**Non-Goals:** everything under "Nicht in dieser Änderung" in the proposal. The app never says that a deadline is met, a meeting properly convened, a resolution valid or a reason sufficient.

## Decisions

- **D1 Organisation = one works council of one establishment** with at least three seats. One-person councils have no meetings and no § 99 vote, and would need a second set of screens.
- **D2 The law report wins over the product sheet when a fact is missing.** `product.md` wants "the earlier day", `legal.md` no end date at all. The app does both without mixing them: `endsOn` stays empty and the missing fact is named; beside it stands `actBy`, "vorsorglich handeln bis", from the earliest day the period can have started.
- **D3 Dates are calculated on every read, never stored.** A corrected receipt or state changes them at once. Closing a case freezes the calculation as JSON, so an old case still shows what people saw.
- **D4 Weekend and holiday shift the last day (§ 193 BGB), but the target day does not use the shift.** That § 193 applies here is the common view, not something `legal.md` found in a decision. Reminders and "last useful meeting day" therefore count to the last working day not after the plain end.
- **D5 `role_grant` becomes a view**: office → Vorsitz, mandate → Mitglied, Büro, SBV/JAV, invitation as stand-in → until the end of that meeting day. No job removes rights, no screen grants them, own roles are gone.
- **D6 Members cannot be locked out of a case.** `product.md` wanted restricted cases for conflicts of interest; § 34 (3) forbids it. Instead every look at a case is logged and shown to the council. The affected member does not vote; whether they may read is open question 9.
- **D7 The agenda freezes with the invitation, and so do day, time and place.** Another day means cancel and copy. A later item needs the recorded unanimous vote of those present.
- **D8 Substitutes only in the simple case** (section 3.3). Everything else is "von Hand entscheiden" with the known facts and a reason.
- **D9 Votes are numbers, not names.** § 34 asks for the majority. The one exception is the absence list per item, because it decides who counts.
- **D10 Minutes are paper.** The app prints, and records that two people signed and where the original is. From then on the database refuses every change; objections and addenda are added. A click is never called a signature.
- **D11 Free text about people is encrypted in the column** (`DATA_KEY`), files on disk too. This protects backups and disks, not against whoever runs the server, and the app says so. Price: no full-text search in wording and reasons.
- **D12 The employee concerned is a chassis `person`** and stands nowhere else, so that access requests and erasure have one place. Lists show initials, the name appears inside the case.
- **D13 Agents are off, and on they get dates and neutral titles** (section 5). Level 2 of `legal.md` 6.10 waits.
- **D14 The second factor is optional and recommended;** the council can require it for personnel cases with one switch. `legal.md` recommends requiring it: open question 5.
- **D15 The chassis tasks stay** as "Aufgaben" for everything without a statutory period. They never show a legal deadline, so there are not two lists of deadlines.
- **D16 No recording, no transcription, no meeting summary,** not even as an extension point (§ 30 (2) sentence 2 BetrVG).

## 1. Database schema

These three files are the tested wording (section 8); L0 copies them unchanged. `ov_*` functions and `ov.scrub` come from the chassis. `br_today(org)` is the only source of "today" in SQL, and `orgToday` in `src/server/tenant.ts` calls it, so a test moves the day by replacing this one function in its own database.

### 1.1 `migrations/1000_br_council.sql`

```sql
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
```

### 1.2 `migrations/1001_br_meetings.sql`

```sql
create table council_case (                                -- a request of the employer; every date shown to people is calculated, never stored
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  case_year smallint not null,
  case_no integer not null,
  kind text not null check (kind in ('hiring', 'grading', 'regrading', 'transfer',                         -- § 99
    'dismissal_ordinary', 'dismissal_extraordinary', 'dismissal_both', 'dismissal_unknown',                -- § 102
    'protected_person',                                                                                    -- § 103
    'other')),
  person_id uuid,                                          -- the employee concerned; stored nowhere else
  affected_mandate_id uuid,                                -- the employee is a council member: does not vote on the item
  department text check (length(department) <= 120),
  effective_on date,                                       -- planned day of the measure
  received_on date,
  received_at time,
  received_by text check (received_by in ('chair', 'deputy', 'other')),
  chair_prevented boolean,                                 -- only for the deputy, § 26 (2)
  reached_chair_on date,                                   -- another receiver, or the deputy although the chair was there
  documents text not null default 'unknown' check (documents in ('complete', 'incomplete', 'unknown')),
  documents_note_encrypted text,
  completed_on date,                                       -- the missing papers arrived
  provisional_on date,                                     -- § 100: the employer reported a provisional measure
  extended_to date,                                        -- § 99 only: agreed with the employer
  extended_on date,                                        -- day of that agreement: it only helps while the period still runs
  extension_note text check (length(extension_note) between 3 and 300),
  due_on date,                                             -- kind other: date set by the sender
  due_set_by text check (length(due_set_by) between 2 and 120),
  responsible_mandate_id uuid,
  note_encrypted text,
  closed_on date,
  closed_as text check (closed_as in ('answered', 'no_statement', 'withdrawn', 'passed')),
  closed_reason text check (length(closed_reason) between 3 and 500),
  calculation jsonb,                                       -- the calculation as it stood when the case was closed
  dismissed_on date,                                       -- the employee received the dismissal; starts the seven months of the deletion proposal
  hold_reason text check (length(hold_reason) between 3 and 300),                 -- a court case is running
  review_on date,                                          -- kept at the last review: propose again then
  erased_at timestamptz,
  import_id uuid,
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (person_id, organization_id) references person (id, organization_id),
  foreign key (affected_mandate_id, organization_id) references mandate (id, organization_id),
  foreign key (responsible_mandate_id, organization_id) references mandate (id, organization_id),
  unique (id, organization_id),
  constraint case_no_key unique (organization_id, case_year, case_no),
  constraint case_receipt check (
    (received_on is not null or num_nonnulls(received_at, reached_chair_on, completed_on) = 0)
    and (chair_prevented is null or received_by is not distinct from 'deputy')
    and (reached_chair_on is null or reached_chair_on >= received_on                     -- § 26 (2): with the chair prevented the deputy's day counts
      and coalesce(received_by = 'other' or received_by = 'deputy' and chair_prevented is not true, false))
    and (completed_on is null or completed_on >= received_on and documents = 'complete')),
  constraint case_only_99 check (kind in ('hiring', 'grading', 'regrading', 'transfer') or num_nonnulls(provisional_on, extended_to) = 0),
  constraint case_extension check (num_nonnulls(extended_to, extended_on, extension_note) in (0, 3) and (extended_to is null or extended_on <= extended_to)),
  constraint case_due check ((kind = 'other' or num_nonnulls(due_on, due_set_by) = 0) and num_nonnulls(due_on, due_set_by) in (0, 2)),
  constraint case_closed check (num_nonnulls(closed_on, closed_as, calculation) in (0, 3) and (closed_as is null or closed_as = 'answered' or closed_reason is not null)),
  constraint case_erased check (erased_at is null or closed_on is not null and hold_reason is null
    and num_nonnulls(person_id, note_encrypted, documents_note_encrypted, department, affected_mandate_id) = 0
    and coalesce(closed_reason, 'entfernt') = 'entfernt' and coalesce(extension_note, 'entfernt') = 'entfernt' and coalesce(due_set_by, 'entfernt') = 'entfernt')
);
create index council_case_open_idx on council_case (organization_id) where closed_on is null;
create index council_case_person_idx on council_case (person_id);
create trigger zz_bump_updated_at before update on council_case for each row execute function ov_bump_updated_at();
create trigger council_case_person_not_archived before insert on council_case for each row execute function ov_person_not_archived('person_id');

create table meeting (
  id uuid primary key default uuidv7(),
  organization_id uuid not null,
  term_id uuid not null,
  kind text not null default 'regular' check (kind in ('regular', 'extra')),
  held_on date not null,
  starts_at time not null,
  place text not null check (length(place) between 1 and 200),
  remote_allowed boolean not null default false,           -- § 30 (2)
  remote_until date,                                       -- last day to object
  remote_objections smallint not null default 0 check (remote_objections between 0 and 99),
  employer_told_on date,                                   -- § 30 (1) sentence 3
  invited_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text check (length(cancel_reason) between 3 and 300),
  via_agent boolean not null default false,
  adopted_at timestamptz,                                  -- draft of an agent taken over by a person
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (term_id, organization_id) references council_term (id, organization_id),
  unique (id, organization_id),
  constraint meeting_remote check (remote_allowed = (remote_until is not null) and (remote_until is null or remote_until <= held_on) and (remote_allowed or remote_objections = 0)),
  constraint meeting_cancelled check ((cancelled_at is null) = (cancel_reason is null)),
  constraint meeting_draft check (not via_agent or adopted_at is not null or invited_at is null)
);
create index meeting_day_idx on meeting (organization_id, held_on);
create trigger zz_bump_updated_at before update on meeting for each row execute function ov_bump_updated_at();

create table agenda_item (
  id uuid primary key default uuidv7(),
  organization_id uuid not null,
  meeting_id uuid not null,
  position smallint not null check (position between 1 and 200),
  title text not null check (length(title) between 2 and 200),                    -- neutral: goes into mails
  goal text not null check (goal in ('information', 'discussion', 'resolution')),
  majority text not null default 'simple' check (majority in ('simple', 'all_members', 'three_quarters')),
  case_id uuid,
  proposal_encrypted text,                                 -- proposed wording, only inside the app
  jav_votes boolean not null default false,                -- § 33 (3), § 67 (2)
  announced_at timestamptz,                                -- was in an invitation that went out
  admit_yes smallint,                                      -- not announced: votes to deal with it, and who was present then
  admit_present smallint,
  dropped_at timestamptz,
  result_encrypted text,                                   -- text for the minutes
  via_agent boolean not null default false,
  adopted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (meeting_id, organization_id) references meeting (id, organization_id) on delete cascade,
  foreign key (case_id, organization_id) references council_case (id, organization_id),
  unique (id, organization_id),
  unique (id, meeting_id),
  constraint agenda_position unique (meeting_id, position) deferrable initially deferred,
  constraint agenda_admitted check (num_nonnulls(admit_yes, admit_present) in (0, 2) and (admit_yes is null or announced_at is null and admit_yes between 0 and admit_present)),
  constraint agenda_draft check (not via_agent or adopted_at is not null or announced_at is null),
  constraint agenda_jav check (not jav_votes or majority = 'simple')
);
create index agenda_item_case_idx on agenda_item (case_id);
create trigger zz_bump_updated_at before update on agenda_item for each row execute function ov_bump_updated_at();

create table participant (                                 -- one person at one meeting: invited, answered, present
  id uuid primary key default uuidv7(),
  organization_id uuid not null,
  meeting_id uuid not null,
  role text not null check (role in ('member', 'stand_in', 'guest')),
  mandate_id uuid,
  guest_name text check (length(guest_name) between 2 and 160),
  guest_kind text check (guest_kind in ('sbv', 'jav', 'union', 'employer', 'expert', 'other')),
  stands_for uuid,                                         -- the member who cannot attend
  only_item_id uuid,                                       -- stands in for this item only (the member is affected by it)
  rule text check (rule in ('next_on_list', 'by_votes', 'by_hand')),
  rule_note text check (length(rule_note) between 3 and 500),   -- why this person
  decided_by uuid references app_user(id),
  invited_at timestamptz,
  channel text check (channel in ('email', 'by_hand')),
  mail_failed boolean not null default false,
  opened_at timestamptz,                                   -- opened the meeting while signed in
  reply text check (reply in ('yes', 'no')),
  reply_reason text check (reply_reason in ('leave', 'other', 'not_prevented')),  -- not_prevented = could come but does not: no substitute
  replied_at timestamptz,
  present boolean,                                         -- null = not recorded yet
  mode text check (mode in ('room', 'remote')),
  confirmation text check (length(confirmation) between 10 and 500),              -- § 34 (1) sentence 4, in text form
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (meeting_id, organization_id) references meeting (id, organization_id) on delete cascade,
  foreign key (mandate_id, organization_id) references mandate (id, organization_id),
  foreign key (only_item_id, meeting_id) references agenda_item (id, meeting_id),
  unique (id, meeting_id),
  foreign key (stands_for, meeting_id) references participant (id, meeting_id),
  constraint participant_once unique nulls not distinct (meeting_id, mandate_id, only_item_id, guest_name),
  constraint participant_who check (case role
    when 'guest' then guest_kind is not null and (mandate_id is null) = (guest_name is not null) and num_nonnulls(stands_for, only_item_id, rule) = 0
    when 'member' then mandate_id is not null and num_nonnulls(guest_name, guest_kind, stands_for, only_item_id, rule) = 0
    else num_nonnulls(mandate_id, stands_for, rule, rule_note) = 4 and num_nonnulls(guest_name, guest_kind) = 0 end),
  constraint participant_invited check ((invited_at is null) = (channel is null)),
  constraint participant_reply check ((reply is null) = (replied_at is null) and (reply_reason is not null) = (reply is not distinct from 'no')),
  constraint participant_present check ((mode is not null) = (present is not distinct from true)),
  constraint participant_confirmed check (num_nonnulls(confirmation, confirmed_at) in (0, 2) and (confirmed_at is null or mode is not distinct from 'remote'))
);
-- One stand-in per member and item, unless that one declined too.
create unique index participant_one_stand_in on participant (stands_for, only_item_id) nulls not distinct where role = 'stand_in' and reply is distinct from 'no';
create index participant_mandate_idx on participant (mandate_id);
create trigger zz_bump_updated_at before update on participant for each row execute function ov_bump_updated_at();

create table item_absence (                                -- present at the meeting, but not for this item
  item_id uuid not null,
  participant_id uuid not null,
  meeting_id uuid not null,
  organization_id uuid not null,
  reason text not null check (reason in ('late', 'left', 'affected')),
  primary key (item_id, participant_id),
  foreign key (item_id, meeting_id) references agenda_item (id, meeting_id) on delete cascade,
  foreign key (participant_id, meeting_id) references participant (id, meeting_id) on delete cascade,
  foreign key (meeting_id, organization_id) references meeting (id, organization_id)
);

-- Who can vote on an item: present for it, and a stand-in only while the member is not there.
create function br_there(p participant, item uuid) returns boolean language sql stable as $$
  select coalesce(p.present, false) and (p.only_item_id is null or p.only_item_id = item)
    and not exists (select from item_absence a where a.participant_id = p.id and a.item_id = item);
$$;
create view item_voter as
  select distinct on (i.id, p.mandate_id) i.id as item_id, i.organization_id, p.id as participant_id, p.mandate_id, p.mode   -- one person, one vote
  from agenda_item i join participant p on p.meeting_id = i.meeting_id and p.role in ('member', 'stand_in')
  where br_there(p, i.id) and not exists (select from participant m where m.id = p.stands_for and br_there(m, i.id))
  order by i.id, p.mandate_id, p.id;

create table resolution (
  id uuid primary key default uuidv7(),
  organization_id uuid not null,
  meeting_id uuid not null,
  item_id uuid not null,
  resolution_year smallint not null,
  resolution_no integer not null,
  wording_encrypted text not null,
  votes_yes smallint not null check (votes_yes >= 0),
  votes_no smallint not null check (votes_no >= 0),
  votes_abstained smallint not null check (votes_abstained >= 0),
  jav_present smallint not null default 0 check (jav_present >= 0),
  jav_yes smallint not null default 0 check (jav_yes >= 0),
  jav_no smallint not null default 0 check (jav_no >= 0),
  jav_abstained smallint not null default 0 check (jav_abstained >= 0),
  -- written by the database, never by a person
  present smallint not null default 0,
  base smallint not null default 0,
  majority text not null default 'simple',
  adopted boolean not null default false,
  confirms_id uuid,                                        -- voted again after a suspension
  suspended_by text check (suspended_by in ('sbv', 'jav')),
  suspended_on date,                                       -- § 35: one week from the vote
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (item_id, meeting_id) references agenda_item (id, meeting_id),
  foreign key (meeting_id, organization_id) references meeting (id, organization_id),
  unique (id, organization_id),
  foreign key (confirms_id, organization_id) references resolution (id, organization_id),
  constraint resolution_no_key unique (organization_id, resolution_year, resolution_no),
  constraint resolution_confirms_once unique (confirms_id),
  constraint resolution_suspended check (num_nonnulls(suspended_by, suspended_on) in (0, 2) and (suspended_by is null or adopted and confirms_id is null)),
  constraint resolution_jav check (jav_yes + jav_no + jav_abstained <= jav_present)
);
create index resolution_item_idx on resolution (item_id);
create trigger zz_bump_updated_at before update on resolution for each row execute function ov_bump_updated_at();

create table minutes (                                     -- begins when somebody opens the session
  meeting_id uuid primary key,
  organization_id uuid not null,
  begun_at time,
  ended_at time,
  leader_mandate_id uuid,                                  -- who led the meeting; signs in the chair's place
  writer_mandate_id uuid,
  general_encrypted text,
  print_no smallint not null default 0,
  print_hash text check (print_hash ~ '^[0-9a-f]{64}$'),   -- content of the last print; signing needs the same content
  printed_at timestamptz,
  signed_on date,                                          -- a note that the paper is signed; the app signs nothing
  signer_chair uuid,
  signer_second uuid,
  original_place text check (length(original_place) between 2 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (meeting_id, organization_id) references meeting (id, organization_id),
  foreign key (leader_mandate_id, organization_id) references mandate (id, organization_id),
  foreign key (writer_mandate_id, organization_id) references mandate (id, organization_id),
  foreign key (signer_chair, organization_id) references mandate (id, organization_id),
  foreign key (signer_second, organization_id) references mandate (id, organization_id),
  constraint minutes_signed check (num_nonnulls(signed_on, signer_chair, signer_second, original_place) in (0, 4)
    and (signed_on is null or print_hash is not null and signer_chair <> signer_second)),
  constraint minutes_times check (ended_at is null or begun_at is not null)
);
create trigger zz_bump_updated_at before update on minutes for each row execute function ov_bump_updated_at();

create table minutes_note (                                -- objection (§ 34 (2)) or addendum: added, never worked in
  id uuid primary key default uuidv7(),
  organization_id uuid not null,
  meeting_id uuid not null references minutes (meeting_id),
  kind text not null check (kind in ('objection', 'addendum')),
  raised_by text not null check (length(raised_by) between 2 and 160),
  raised_on date not null,
  text_encrypted text not null,
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  foreign key (meeting_id, organization_id) references meeting (id, organization_id)
);
create trigger minutes_note_append_only before update or delete on minutes_note for each row execute function ov_reject_change();

-- ---------- What may still change ----------

create function br_refuse(what text) returns void language plpgsql as $$
begin raise exception '%', what using errcode = 'check_violation', constraint = what; end $$;

-- Holds the meeting still while its record changes; signing takes the same row for update.
create function br_record_open(m uuid) returns void language plpgsql as $$
begin
  perform from meeting where id = m for share;
  if exists (select from minutes where meeting_id = m and signed_on is not null) then perform br_refuse('record_signed'); end if;
end $$;

create function br_minutes_guard() returns trigger language plpgsql as $$
begin
  if tg_op <> 'INSERT' and old.signed_on is not null then perform br_refuse('record_signed'); end if;
  if tg_op = 'UPDATE' and new.signed_on is not null then
    perform from meeting where id = new.meeting_id for update;
    if new.signed_on < (select held_on from meeting where id = new.meeting_id) or new.signed_on > br_today(new.organization_id) then perform br_refuse('minutes_day'); end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger minutes_guard before update or delete on minutes for each row execute function br_minutes_guard();

create function br_meeting_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.invited_at is not null then perform br_refuse('meeting_invited'); end if;
    return old;
  end if;
  if old.cancelled_at is not null then perform br_refuse('meeting_over'); end if;
  if new.cancelled_at is not null and exists (select from minutes where meeting_id = new.id) then perform br_refuse('meeting_over'); end if;
  -- A new day or place needs a new invitation: the route clears nothing, it cancels and copies.
  if old.invited_at is not null and (new.held_on, new.starts_at, new.place, new.invited_at) is distinct from (old.held_on, old.starts_at, old.place, old.invited_at) then
    perform br_refuse('meeting_invited');
  end if;
  return new;
end $$;
create trigger meeting_guard before update or delete on meeting for each row execute function br_meeting_guard();

create function br_agenda_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and current_setting('ov.scrub', true) = 'on' and new.proposal_encrypted is null
    and (to_jsonb(new) - 'proposal_encrypted' - 'updated_at') = (to_jsonb(old) - 'proposal_encrypted' - 'updated_at') then return new; end if;   -- the draft is not part of the minutes
  perform br_record_open(case when tg_op = 'DELETE' then old.meeting_id else new.meeting_id end);
  if tg_op = 'INSERT' then return new; end if;
  if old.announced_at is not null and (tg_op = 'DELETE'
    or (new.meeting_id, new.position, new.title, new.goal, new.majority, new.case_id, new.jav_votes, new.announced_at)
       is distinct from (old.meeting_id, old.position, old.title, old.goal, old.majority, old.case_id, old.jav_votes, old.announced_at)) then
    perform br_refuse('agenda_frozen');
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if (new.dropped_at, new.majority, new.jav_votes, new.admit_yes, new.admit_present) is distinct from (old.dropped_at, old.majority, old.jav_votes, old.admit_yes, old.admit_present)
    and exists (select from resolution where item_id = new.id) then perform br_refuse('item_voted'); end if;
  return new;
end $$;
create trigger agenda_guard before insert or update or delete on agenda_item for each row execute function br_agenda_guard();

create function br_participant_guard() returns trigger language plpgsql as $$
declare d mandate; m meeting;
begin
  if tg_op = 'UPDATE' and old.confirmed_at is not null and (new.confirmation, new.confirmed_at, new.mode) is distinct from (old.confirmation, old.confirmed_at, old.mode) then
    perform br_refuse('confirmation_fixed');
  end if;
  if tg_op = 'DELETE' and old.invited_at is not null then perform br_refuse('participant_invited'); end if;
  perform br_record_open(case when tg_op = 'DELETE' then old.meeting_id else new.meeting_id end);
  -- Who sits here follows from the mandate on the day of the meeting: nobody else gets a vote.
  if tg_op <> 'DELETE' and new.mandate_id is not null and (tg_op = 'INSERT' or new.present) then
    select * into d from mandate where id = new.mandate_id;
    select * into m from meeting where id = new.meeting_id;
    if d.term_id <> m.term_id or not m.held_on <@ daterange(d.starts_on, d.ends_on, '[]')
      or not (case new.role when 'member' then d.kind = 'member' when 'stand_in' then d.kind = 'substitute' else d.kind in ('sbv', 'jav', 'office') end) then
      perform br_refuse('participant_mandate');
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger participant_guard before insert or delete or update of role, mandate_id, stands_for, only_item_id, present, mode, confirmation, confirmed_at on participant for each row execute function br_participant_guard();

create function br_item_absence_guard() returns trigger language plpgsql as $$
begin
  perform br_record_open(case when tg_op = 'DELETE' then old.meeting_id else new.meeting_id end);
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger item_absence_guard before insert or update or delete on item_absence for each row execute function br_item_absence_guard();

-- The result of a vote is computed here and nowhere else (§ 33).
create function br_resolution_compute() returns trigger language plpgsql as $$
declare i agenda_item; m meeting; took integer; yes integer; there integer;
begin
  if tg_op = 'DELETE' then perform br_refuse('resolution_stays'); end if;
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'suspended_by' - 'suspended_on' - 'updated_at') = (to_jsonb(old) - 'suspended_by' - 'suspended_on' - 'updated_at')
    and (new.suspended_by, new.suspended_on) is distinct from (old.suspended_by, old.suspended_on) then
    if new.suspended_on is not null then                   -- § 35 (1): within the week the resolution would rest
      select * into m from meeting where id = new.meeting_id;
      if new.suspended_on < m.held_on or new.suspended_on > m.held_on + 7 then perform br_refuse('suspension_day'); end if;
    end if;
    return new;                                            -- possible after signing too
  end if;
  perform br_record_open(new.meeting_id);
  select * into i from agenda_item where id = new.item_id for share;
  select * into m from meeting where id = new.meeting_id;
  if m.cancelled_at is not null then perform br_refuse('meeting_over'); end if;
  if m.held_on > br_today(new.organization_id) or not exists (select from minutes where meeting_id = m.id) then perform br_refuse('vote_not_open'); end if;
  if i.dropped_at is not null then perform br_refuse('item_dropped'); end if;
  if i.via_agent and i.adopted_at is null then perform br_refuse('item_not_announced'); end if;
  new.base := br_base(m.term_id);
  select count(*) into there from item_voter where item_id = i.id;
  if i.announced_at is null and not coalesce(i.admit_yes = i.admit_present and 2 * i.admit_present >= new.base and i.admit_present >= there, false) then perform br_refuse('item_not_announced'); end if;
  if new.confirms_id is not null and not exists (select from resolution r where r.id = new.confirms_id and r.suspended_on is not null) then perform br_refuse('confirms_nothing'); end if;
  if not i.jav_votes and new.jav_present > 0 then perform br_refuse('jav_no_vote'); end if;
  took := new.votes_yes + new.votes_no + new.votes_abstained;
  if there > (select seats from council_term where id = m.term_id) then perform br_refuse('too_many_voters'); end if;
  if took > there then perform br_refuse('votes_exceed_present'); end if;
  if 2 * took < new.base then perform br_refuse('no_quorum'); end if;
  new.present := there;
  new.majority := i.majority;
  yes := new.votes_yes + new.jav_yes;
  new.adopted := case i.majority
    when 'simple' then 2 * yes > there + new.jav_present   -- of those present: an abstention works like a no, a tie rejects
    when 'all_members' then 2 * yes > new.base
    else 4 * yes >= 3 * new.base end;
  return new;
end $$;
create trigger resolution_compute before insert or update or delete on resolution for each row execute function br_resolution_compute();

-- Attendance corrected after a vote: every vote of the meeting is computed again; what no longer carries refuses the correction.
create function br_recount() returns trigger language plpgsql as $$
begin
  update resolution set present = 0 where meeting_id = case when tg_op = 'DELETE' then old.meeting_id else new.meeting_id end;
  return null;
end $$;
create trigger participant_recount after delete or update of present, mode, only_item_id, stands_for on participant for each row execute function br_recount();
create trigger participant_recount_new after insert on participant for each row when (new.present) execute function br_recount();
create trigger item_absence_recount after insert or update or delete on item_absence for each row execute function br_recount();

-- ---------- Answer to the employer ----------

create table case_reply (
  id uuid primary key default uuidv7(),
  organization_id uuid not null,
  case_id uuid not null,
  kind text not null check (kind in ('refuse', 'consent', 'concerns', 'objection', 'statement', 'no_statement', 'dispute_urgency', 'ask_documents')),
  covers text not null default 'all' check (covers in ('all', 'week', 'three_days')),   -- dismissal_both: which of the two periods this letter answers
  addressed_to text check (length(addressed_to) between 2 and 200),                    -- statement only: an authority; null = the employer
  resolution_id uuid,
  grounds smallint[] not null default '{}' check (grounds <@ array[1,2,3,4,5,6]::smallint[]),   -- numbers of § 99 (2) or § 102 (3)
  reasons_encrypted text,
  written_on date not null,
  delivered_on date,
  delivered_at time,
  delivered_to text check (length(delivered_to) between 2 and 160),
  proof text check (proof in ('receipt_signed', 'email_answer', 'witness', 'other')),
  proof_note text check (length(proof_note) between 3 and 300),
  voided_at timestamptz,
  voided_reason text check (length(voided_reason) between 3 and 300),
  erased_at timestamptz,                                   -- reasons deleted with the case
  import_id uuid,                                          -- taken over from a list: no resolution of this app behind it
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (case_id, organization_id) references council_case (id, organization_id),
  foreign key (resolution_id, organization_id) references resolution (id, organization_id),
  unique (id, organization_id),
  constraint reply_resolution check (kind = 'ask_documents' or resolution_id is not null or import_id is not null),
  constraint reply_addressee check (addressed_to is null or kind = 'statement'),
  constraint reply_reasons check (kind not in ('refuse', 'concerns', 'objection', 'statement') or import_id is not null or reasons_encrypted is not null or voided_at is not null or erased_at is not null),
  constraint reply_delivery check (num_nonnulls(delivered_on, delivered_to, proof, proof_note) in (0, 4) and (delivered_at is null or delivered_on is not null) and (delivered_on is null or delivered_on >= written_on)),
  constraint reply_voided check (num_nonnulls(voided_at, voided_reason) in (0, 2))
);
create index case_reply_case_idx on case_reply (case_id);
create trigger zz_bump_updated_at before update on case_reply for each row execute function ov_bump_updated_at();

create function br_reply_guard() returns trigger language plpgsql as $$
declare c council_case; r resolution;
begin
  if tg_op = 'UPDATE' and current_setting('ov.scrub', true) = 'on' then return new; end if;
  if tg_op = 'UPDATE' and (old.voided_at is not null or old.delivered_on is not null and
    (to_jsonb(new) - 'voided_at' - 'voided_reason' - 'updated_at') is distinct from (to_jsonb(old) - 'voided_at' - 'voided_reason' - 'updated_at')) then
    perform br_refuse('reply_delivered');
  end if;
  select * into c from council_case where id = new.case_id for share;
  if c.closed_on is not null and (new.import_id is null or tg_op = 'UPDATE') then perform br_refuse('case_closed'); end if;
  if new.delivered_on > br_today(new.organization_id) then perform br_refuse('delivery_future'); end if;
  if new.delivered_on < c.received_on then perform br_refuse('delivery_before_receipt'); end if;
  if not (case
    when c.kind in ('hiring', 'grading', 'regrading', 'transfer') then new.kind not in ('concerns', 'objection', 'statement') and (new.kind <> 'dispute_urgency' or c.provisional_on is not null)
    when c.kind in ('dismissal_ordinary', 'dismissal_both') then new.kind not in ('refuse', 'dispute_urgency', 'statement') and not (6 = any(new.grounds))
    when c.kind = 'dismissal_extraordinary' then new.kind not in ('refuse', 'dispute_urgency', 'objection', 'statement')
    when c.kind = 'dismissal_unknown' then new.kind = 'ask_documents' or new.kind = 'concerns'
    when c.kind = 'protected_person' then new.kind in ('refuse', 'consent', 'no_statement', 'ask_documents')
    else new.kind not in ('dispute_urgency', 'objection', 'concerns') end) then perform br_refuse('reply_kind'); end if;
  -- The numbered grounds exist for a refusal under § 99 and an objection under § 102 only; under § 103 there are none to name.
  if new.import_id is null and (cardinality(new.grounds) > 0) <> (new.kind = 'objection' or new.kind = 'refuse' and c.kind in ('hiring', 'grading', 'regrading', 'transfer')) then perform br_refuse('reply_grounds'); end if;
  if new.covers <> 'all' and c.kind <> 'dismissal_both' or c.kind = 'dismissal_both' and new.kind = 'objection' and new.covers <> 'week' then perform br_refuse('reply_covers'); end if;
  if new.resolution_id is not null and (tg_op = 'INSERT' or new.resolution_id is distinct from old.resolution_id) then
    select * into r from resolution where id = new.resolution_id for share;
    if not r.adopted or not exists (select from agenda_item i where i.id = r.item_id and i.case_id = new.case_id) then perform br_refuse('reply_resolution_fits'); end if;
    if exists (select from resolution x where x.confirms_id = r.id) then perform br_refuse('resolution_replaced'); end if;   -- after a suspension the second vote counts
  end if;
  return new;
end $$;
create trigger reply_guard before insert or update on case_reply for each row execute function br_reply_guard();

-- A vote that already carries a letter cannot turn into a rejection behind it.
create function br_resolution_used() returns trigger language plpgsql as $$
begin
  if old.adopted and not new.adopted and exists (select from case_reply where resolution_id = new.id and voided_at is null) then perform br_refuse('resolution_used'); end if;
  return null;
end $$;
create trigger resolution_used after update on resolution for each row execute function br_resolution_used();

-- Letters that arrived hold the facts of the case in place, and "answered" needs one for every period.
create function br_case_guard() returns trigger language plpgsql as $$
begin
  if exists (select from case_reply where case_id = new.id and voided_at is null and delivered_on < new.received_on) then perform br_refuse('delivery_before_receipt'); end if;
  if new.kind <> old.kind and old.kind <> 'dismissal_unknown' and exists (select from case_reply where case_id = new.id and voided_at is null and kind <> 'ask_documents') then perform br_refuse('case_answered'); end if;
  if new.closed_as = 'answered' and old.closed_as is null and (select count(distinct x) from case_reply y, unnest(case y.covers when 'all' then array['week', 'three_days'] else array[y.covers] end) x
    where y.case_id = new.id and y.voided_at is null and y.delivered_on is not null and y.kind not in ('ask_documents', 'dispute_urgency')) < 2 then perform br_refuse('delivery_missing'); end if;
  return new;
end $$;
create trigger case_guard before update of received_on, kind, closed_as on council_case for each row execute function br_case_guard();
```

### 1.3 `migrations/1002_br_records.sql`

```sql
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
```

### 1.4 `migrations/1003_br_review.sql`

Corrections after the review; the file itself is the reference, 1000 to 1002 stay as shipped.

- `agenda_item.announced_late`: announced with a supplement after the notice period, or on the day itself. It needs the unanimous vote of those present like an item nobody announced. `admit_*` is allowed for any supplement, for the case that somebody doubts it came in good time.
- View `br_affected`: the member a case names as affected, or who is its person. Opening the session and adding an item write `item_absence` rows for them; `br_resolution_compute` refuses a vote with such a person among the voters (`voter_affected`) unless `agenda_item.affected_note_encrypted` says why. The note is printed.
- `jav_not_listed`: no more JAV votes than JAV members present for the item.
- `participant.gone`: left after an item, so absent for one that is added later.
- `erasure_log` also holds cases (`case_id`, `files_only`), so that running exports notice them and a restored backup repeats them.

### 1.5 `migrations/1004_br_legal_review.sql`

Corrections after the legal review of 29 December 2026; the file itself is the reference, 1000 to 1003 stay as shipped. Existing rows are never guessed at: a new fact is empty until somebody enters it.

- Kind `dismissal_run_out`: extraordinary dismissal with a run-out period of an employee who cannot be dismissed with notice. One week, answers of the ordinary dismissal (`reply_kind`).
- `council_case.receiver_entitled`: could the member who took the request receive post for the council? Only for `other`, or `deputy` beside an available chair; with `true` there is no `reached_chair_on` (`case_receipt`).
- `case_only_99` concerns the provisional measure only; an extension exists for every kind but `other` (`case_extension`).
- `voter_own_case`: the person of a case never votes on it, whatever the note says. Checked at the vote, and when a case gets another person or an item another case. The note of `voter_affected` stays for a member named by hand.
- `resolution.rest_agreed`: the body that asked for the suspension agreed to an earlier second vote.

### 1.6 Named rules and their problems

`src/server/br/refusals.ts` maps each constraint to a problem type (underscore becomes hyphen) with German and English text.

| Constraint | HTTP | What the person reads |
|---|---|---|
| `mandate_seats` | 409 | All seats are taken on one of these days; end a mandate first |
| `mandate_once`, `mandate_place`, `office_one_holder`, `office_one_per_person`, `absence_overlap`, `term_one_active` | 409 | Another entry covers these days |
| `term_dates`, `mandate_dates`, `office_dates`, `absence_dates`, `term_minority`, `term_reduced`, `mandate_office` | 422 | Field errors |
| `video_needs_rules` | 422 | The clause needs rules of procedure with their day |
| `case_receipt`, `case_only_99`, `case_extension`, `case_due` | 422 | Field errors; a provisional measure only for § 99, an extension with the day it was agreed and its proof, never for `other` |
| `case_answered` | 409 | An answer to this kind of request exists; mark it as invalid first |
| `delivery_missing` | 409 | Close as answered only when an answer has arrived, for both periods if there are two |
| `case_closed` | 409 | The case is closed; reopen it with a reason |
| `reply_kind` | 422 | This answer does not exist for this kind of request |
| `reply_resolution`, `reply_resolution_fits` | 409 | An adopted resolution on this very case is missing |
| `reply_grounds`, `reply_reasons` | 422 | Ground or reasons are missing; or a ground where the statute knows none |
| `reply_covers` | 422 | Which of the two periods does this letter answer? An objection answers the week only |
| `resolution_replaced` | 409 | After the suspension the council voted again; only that vote carries a letter |
| `reply_delivery`, `delivery_future`, `delivery_before_receipt` | 422 | Day, person, proof and note belong together; the day lies between receipt and today |
| `reply_delivered` | 409 | A delivered answer stays; mark it as invalid with a reason |
| `resolution_used` | 409 | A letter hangs on this vote; mark the letter as invalid first |
| `agenda_frozen`, `meeting_invited`, `participant_invited` | 409 | The invitation is out; add a supplement, or cancel and copy |
| `meeting_over` | 409 | Cancelled, or already opened |
| `participant_one_stand_in`, `participant_once` | 409 | Somebody already stands in |
| `participant_mandate` | 409 | This person has no such mandate on the day of the meeting |
| `meeting_remote`, `agenda_admitted`, `agenda_jav`, `participant_present`, `participant_confirmed` | 422 | Field errors |
| `meeting_draft`, `agenda_draft` | 409 | Draft of an agent; somebody has to adopt it first |
| `vote_not_open` | 409 | Open the session on its day first |
| `item_not_announced` | 409 | Not in the invitation in good time: everybody present for the vote must have agreed to deal with it |
| `voter_affected` | 409 | The case concerns a member who would vote; mark them or write down why they may |
| `voter_own_case` | 409 | The case is about a member who would vote: never, the substitute comes |
| `jav_not_listed` | 409 | More JAV members than are there; enter them by name first |
| `item_dropped`, `item_voted`, `jav_no_vote`, `confirms_nothing` | 409 | Said in one sentence each |
| `no_quorum` | 409 | Fewer than half took part: no resolution comes about |
| `votes_exceed_present`, `too_many_voters` | 409 | More votes than people present for this item; more people than seats |
| `resolution_suspended`, `suspension_day`, `resolution_confirms_once` | 409 | Only an adopted resolution, within one week of the vote, once |
| `record_signed` | 409 | The minutes are signed; add an objection or an addendum |
| `minutes_signed`, `minutes_day`, `confirmation_fixed` | 409 | Two different people, after a print, on a day from the meeting to today |
| `case_erased`, `attachment_guests` | 409 | Said in one sentence each |

`participant_who`, `participant_reply`, `reply_voided`, `reply_addressee`, `minutes_times`, `resolution_jav`, `agents_complete`, `agenda_position` are field errors (422) without a text of their own. `resolution_stays`, `import_state`, `attachment_owner`, `case_no_key`, `resolution_no_key` and the foreign keys guard against programming errors and end as 500.

**Rules the database does not hold,** so routes and their tests must: at least one person with an active account is chair or deputy on every day from today on (`last-admin`, checked when an office or mandate ends, an account is locked and a term is activated; the regular end of a term locks nobody out); both signers are members who were present, and the first one is `leader_mandate_id` (prefilled: the chair, else the deputy); the print is current (`print-outdated`); video only with `video_clause_on` and fewer than a quarter of the seats objecting (`4 * remote_objections < seats`, `too-many-objections`); an employer-secret file is never handed out with `for_guests`; a stand-in replaces somebody who answered with a real reason, not `not_prevented`; a closed case accepts only `dismissedOn` and `holdReason`; a letter from a resolution that is resting shows both days, the end of the rest and the last day of the case (§ 178 (4) sentence 3 SGB IX does not extend the period), and does not decide for the council.

### 1.6 Data protection wiring

- **Art. 15 export** (`ART15_TABLES`): `council_case, case_reply, mandate, council_office, absence, participant, person_account`, for the person concerned. `resolution` and `agenda_item` are found through the case. The package is made by the chair and goes to the person or through the data protection officer; the page says why not through HR.
- **Anonymise is blocked** (`anonymiseBlockers`) for a mandate in the active term and an open or held case. Otherwise the name goes; ended mandates keep place and dates, signed minutes stay as they are and the page says so (paper cannot be changed by the app either).
- **Audit:** opening a case, its files or letters writes `case.viewed`, a name search `case.searched` without the term. Diffs name changed fields; names, reasons, wording and notes are never in them. New entity types go into `AUDIT_MODULES`. No webhook topic carries the new events.
- **Request log:** the chassis logs whole URLs. L0 cuts the query from `reqSerializer`; name search is a POST. `errorForLog` (from openfriedhof) keeps the refused row of Postgres out of the log.
- **Files:** `putBlob`/`getBlob` encrypt as in openbetreuung (`src/server/files/store.ts` there). Files with purpose `record` are served only by the routes of their case or meeting, never by `/documents`.
- **Full export:** chair with fresh confirmation, complete and decrypted; it is also the handover package for the next council. The manifest says what it contains.

## 2. API

All paths under `/api/v1`. Right = module and level. **own** = the signed-in person is invited to this meeting (stand-in, SBV, JAV). Marks: **P** person at the keyboard (no agent, no API key), **S** fresh confirmation, **H** bytes, never a tool, **A** open to agents once switched on (section 5), **I** idempotency key.
Everything without **A** is closed to agents. A write and its audit event share one transaction. PATCH and PUT take `If-Match`. Lists page by cursor, 50 rows, at most 200. Before the council is set up everything except sign-in, setup and settings answers 409 `council-not-set-up`.

**Settings** (`src/server/routes/br/settings.ts`, L0)

| Method and path | operationId | Right | Marks | Request → response |
|---|---|---|---|---|
| GET `/council/me` | `getCouncilMe` | signed in | P | → own mandate, office, meetings invited to, or "kein laufendes Mandat" |
| GET `/council/settings` | `getCouncilSettings` | council:read | P | → settings, hosting sentence, `setUp` |
| POST `/council/setup` | `postCouncilSetup` | council:write | P | `employerName, establishment, land, localHolidays, overTwenty, hostingShape, office, term{seats, election, minorityGender, minorityMin, startsOn, regularEndOn}` → settings; once |
| PATCH `/council/settings` | `patchCouncilSettings` | council:write | P | the same without `office` and `term`, plus `officeClosesAt, inviteDays, rulesAdoptedOn, videoClauseOn`; a new state answers with the number of open cases whose last day changes |
| PUT `/council/factor` | `putCouncilFactor` | council:write | P S | `required` → settings; 409 `own-factor-first` |
| PUT `/council/agents` | `putCouncilAgents` | council:write | P S | `enabled, resolutionOn, understood: true` → settings; 409 `own-factor-first` |

**Cases, deadlines, replies** (`src/server/routes/br/{cases,replies,deadlines}.ts`, l1)

| Method and path | operationId | Right | Marks | Request → response |
|---|---|---|---|---|
| GET `/deadline-calculation` | `getDeadlineCalculation` | council:read | A | facts of section 3.1 as query, no name, nothing stored → periods with missing facts and steps of the calculation |
| GET `/statute-references` | `getStatuteReferences` | council:read | A | → periods the app knows, with paragraph, URL and reading date |
| GET `/cases` | `getCases` | cases:read | P | `group, kind, open, cursor` → number, kind, receipt, initials, periods, state, group, next step, meeting |
| POST `/cases/search` | `postCasesSearch` | cases:read | P | `name` → the same rows |
| POST `/cases` | `postCases` | cases:write | P I | `kind, person{id or lastName, firstName}, department, effectiveOn, receivedOn, receivedAt, receivedBy, chairPrevented, reachedChairOn, documents, documentsNote, dueOn, dueSetBy, affectedMandateId, responsibleMandateId, note` → case; everything but `kind` may be missing |
| GET `/cases/:id` | `getCasesId` | cases:read | P | → case with name, periods and steps, replies, items, resolutions, files, last readers |
| PATCH `/cases/:id` | `patchCasesId` | cases:write | P | the same fields, `completedOn, provisionalOn, extendedTo, extendedOn, extensionNote, dismissedOn, holdReason` → case |
| POST `/cases/:id/agenda` | `postCasesIdAgenda` | cases:write | P I | `meetingId` or `meeting{heldOn, startsAt, place}` → item with a neutral title; calls `addCaseToMeeting` (l3) |
| POST `/cases/:id/close` | `postCasesIdClose` | cases:write | P | `as, reason` → case with frozen calculation; `answered` only with delivery (409 `delivery-missing`) |
| POST `/cases/:id/reopen` | `postCasesIdReopen` | council:write | P | `reason` → case |
| POST, GET, DELETE `/cases/:id/files[/:fileId]` | `…CasesIdFiles…` | cases:write, cases:read | P H | `kind` request or extension, `employerSecret`; deleting only while open |
| POST `/cases/:id/replies` | `postCasesIdReplies` | cases:write | P I | `kind, covers, resolutionId, grounds, reasons, addressedTo, writtenOn` → reply |
| PATCH `/replies/:id` | `patchRepliesId` | cases:write | P | before delivery only |
| GET `/replies/:id/letter.pdf` | `getRepliesIdLetterPdf` | cases:read | P H | → letter for paper and signature |
| PUT `/replies/:id/delivery` | `putRepliesIdDelivery` | cases:write | P | `deliveredOn, deliveredAt, deliveredTo, proof, proofNote` → reply |
| POST, GET `/replies/:id/files[/:fileId]` | `…RepliesIdFiles…` | cases:write, cases:read | P H | proof of delivery |
| POST `/replies/:id/void` | `postRepliesIdVoid` | cases:write | P | `reason` → reply |

**Council** (`src/server/routes/br/{council,accounts,absences}.ts`, l2)

| Method and path | operationId | Right | Marks | Request → response |
|---|---|---|---|---|
| GET `/council` | `getCouncil` | council:read | P | → active and prepared term, mandates with office and account state, running and coming offices, free seats, minority count, hints |
| POST `/council-terms` | `postCouncilTerms` | council:write | P I | next term, prepared, gives no rights |
| PATCH `/council-terms/:id` | `patchCouncilTermsId` | council:write | P | `seats, reducedTo, reducedReason, election, minorityGender, minorityMin, regularEndOn` |
| POST `/council-terms/:id/activate` | `postCouncilTermsIdActivate` | council:write | P S | `from, chairMandateId?, deputyMandateId?` → both terms; the two offices of the new council begin with it; the old one ends the day before; 409 `last-admin` without a chair or deputy with account |
| POST `/mandates` | `postMandates` | council:write | P I | `termId, person, kind, listLabel, listPlace, votes, gender, startsOn, allowedOn, casesAllowedOn` |
| PATCH `/mandates/:id` | `patchMandatesId` | council:write | P | place, votes, gender, `allowedOn, casesAllowedOn` |
| POST `/mandates/:id/end` | `postMandatesIdEnd` | council:write | P S | `lastDay, reason` → mandate; answers with the proposal who moves up |
| POST `/mandates/:id/move-up` | `postMandatesIdMoveUp` | council:write | P S | `from, reason` → substitute ended the day before, member from that day |
| POST `/council-offices` | `postCouncilOffices` | council:write | P S | `mandateId, office, startsOn` → offices; the former holder ends the day before |
| POST `/mandates/:id/account` | `postMandatesIdAccount` | council:write | P S | `email, lang` → invitation, link shown once |
| GET `/absences` | `getAbsences` | council:read | P | → absences from today on |
| POST `/absences`, DELETE `/absences/:id` | `postAbsences`, `deleteAbsencesId` | own mandate, council:write | P | `mandateId, startsOn, endsOn, reason` |

**Meetings** (`src/server/routes/br/{meetings,agenda,invitations}.ts`, l3)

| Method and path | operationId | Right | Marks | Request → response |
|---|---|---|---|---|
| GET `/meetings` | `getMeetings` | meetings:read, own | A | `from, to, cursor` → day, time, place, kind, state |
| POST `/meetings` | `postMeetings` | meetings:write | A I | `kind, heldOn, startsAt, place, remoteAllowed, remoteUntil`; from an agent a draft |
| GET `/meetings/:id` | `getMeetingsId` | meetings:read, own | A | → meeting, items with neutral titles, participants; for agents without participants, proposals and papers |
| PATCH `/meetings/:id` | `patchMeetingsId` | meetings:write | P | before the invitation everything, afterwards `employerToldOn, remoteObjections` |
| DELETE `/meetings/:id` | `deleteMeetingsId` | meetings:write | P | only before the invitation, 204 |
| POST `/meetings/:id/adopt`, `/agenda-items/:id/adopt` | `postMeetingsIdAdopt`, `postAgendaItemsIdAdopt` | meetings:write | P | draft of an agent → own |
| POST `/meetings/:id/items` | `postMeetingsIdItems` | meetings:write | A I | `title, goal, majority, proposal, javVotes`; agents only `title, goal` |
| PATCH, DELETE `/agenda-items/:id` | `patchAgendaItemsId`, `deleteAgendaItemsId` | meetings:write | P | title and goal only before it is announced |
| PUT `/meetings/:id/order` | `putMeetingsIdOrder` | meetings:write | P | `itemIds[]` |
| GET `/agenda-items/:id` | `getAgendaItemsId` | meetings:read, own | P | → proposal, papers and, with cases:read or as stand-in for this item, the case; guests get papers marked `forGuests` |
| POST, GET `/agenda-items/:id/files[/:fileId]` | `…AgendaItemsIdFiles…` | meetings:write; meetings:read, own | P H | papers, `forGuests, employerSecret` |
| POST `/meetings/:id/guests`, DELETE `/participants/:id` | `postMeetingsIdGuests`, `deleteParticipantsId` | meetings:write | P | `mandateId` or `name, kind` |
| GET `/meetings/:id/checks` | `getMeetingsIdChecks` | meetings:read | P | → check list of section 3.4 |
| POST `/meetings/:id/invitation` | `postMeetingsIdInvitation` | council:write | P I | `byHand[]` → everybody and every item not yet in an invitation; a second call is the supplement |
| GET `/meetings/:id/invitation.pdf` | `getMeetingsIdInvitationPdf` | meetings:read | P H | for people without e-mail |
| PUT `/meetings/:id/reply` | `putMeetingsIdReply` | meetings:read, own | P | `reply, reason` for oneself |
| PUT `/participants/:id/reply` | `putParticipantsIdReply` | council:write | P | the same, told by phone |
| GET, POST `/participants/:id/stand-in` | `getParticipantsIdStandIn`, `postParticipantsIdStandIn` | meetings:read; council:write | P | proposal with reasons → `mandateId, itemId, note` |
| POST `/meetings/:id/cancel` | `postMeetingsIdCancel` | council:write | P I | `reason, copyTo{heldOn, startsAt, place}` → mail to everybody, items without a vote go along |

**Session** (`src/server/routes/br/{sessions,resolutions,minutes}.ts`, l4)

| Method and path | operationId | Right | Marks | Request → response |
|---|---|---|---|---|
| POST `/meetings/:id/session` | `postMeetingsIdSession` | meetings:write | P | `begunAt` → minutes, from the meeting day on |
| PUT `/meetings/:id/attendance` | `putMeetingsIdAttendance` | meetings:write | P | `[{participantId, present, mode}]` → attendance, voters per item, quorum |
| PUT `/agenda-items/:id/absences` | `putAgendaItemsIdAbsences` | meetings:write | P | `[{participantId, reason}]` |
| PUT `/agenda-items/:id/admission` | `putAgendaItemsIdAdmission` | meetings:write | P | `yes, present` |
| PUT `/agenda-items/:id/result` | `putAgendaItemsIdResult` | meetings:write | P | `text, dropped` |
| POST `/agenda-items/:id/resolutions` | `postAgendaItemsIdResolutions` | meetings:write | P I | `wording, yes, no, abstained, jav{present, yes, no, abstained}, confirmsId, bodyAgrees` → resolution with number and computed result |
| PATCH `/resolutions/:id` | `patchResolutionsId` | meetings:write | P | correction before the signature |
| PUT `/resolutions/:id/suspension` | `putResolutionsIdSuspension` | council:write | P | `by, on` → resolution with the day it rests until and the deadline that keeps running |
| GET `/resolutions` | `getResolutions` | meetings:read | P | `year, topic, cursor` → own and taken-over resolutions |
| GET, PATCH `/meetings/:id/minutes` | `getMeetingsIdMinutes`, `patchMeetingsIdMinutes` | meetings:read; meetings:write | P | `begunAt, endedAt, leaderMandateId, writerMandateId, general`; with what § 34 (1) still misses |
| PUT `/meetings/:id/confirmation` | `putMeetingsIdConfirmation` | own seat, remote | P | `text` → fixed confirmation in text form |
| POST `/meetings/:id/minutes/print` | `postMeetingsIdMinutesPrint` | meetings:write | P H | → PDF; counts the print and keeps its fingerprint |
| GET `/meetings/:id/minutes/excerpt.pdf` | `getMeetingsIdMinutesExcerptPdf` | meetings:write | P H | `itemIds[]` → the part for employer or union who attended |
| PUT `/meetings/:id/minutes/signature` | `putMeetingsIdMinutesSignature` | council:write | P | `signedOn, chairId, secondId, originalPlace` → locked; 409 `print-outdated` |
| POST, GET `/meetings/:id/minutes/files[/:fileId]` | `…MeetingsIdMinutesFiles…` | meetings:write, meetings:read | P H | the scan |
| POST `/meetings/:id/minutes/notes` | `postMeetingsIdMinutesNotes` | meetings:write | P | `kind, raisedBy, raisedOn, text` |

**Import, retention, data protection paper** (`src/server/routes/br/{imports,retention,concept}.ts`, l5)

| Method and path | operationId | Right | Marks | Request → response |
|---|---|---|---|---|
| GET, POST `/imports` | `getImports`, `postImports` | council:write | P H for the upload | `layout` → preview with columns, questions and dropped columns |
| GET, PATCH `/imports/:id` | `getImportsId`, `patchImportsId` | council:write | P | `mapping, decisions` → preview again |
| POST `/imports/:id/commit`, `/undo` | `postImportsIdCommit`, `postImportsIdUndo` | council:write | P S | → counts; 409 `import-in-use` once something hangs on a row |
| GET `/retention` | `getRetention` | cases:read | P | → proposals with reason and day |
| POST `/cases/:id/keep` | `postCasesIdKeep` | cases:write | P | `reason` → proposed again in six months |
| POST `/cases/:id/erase` | `postCasesIdErase` | council:write | P S | → number, kind and days stay |
| GET `/council/concept.pdf` | `getCouncilConceptPdf` | council:read | P H | the council's protection concept from its settings |
| GET `/council/register-text` | `getCouncilRegisterText` | council:read | P | text for the employer's register, German |

`GET /tasks` and `POST /tasks` of the chassis stay **A**; an agent sees title and day only and writes drafts for itself.

## 3. Rules and engines

### 3.1 Deadlines (`src/shared/br/{holidays,deadline}.ts`, L0; pure)

`worked-example.ts` in this folder was the reference for the first build; since the legal review (1.5) `src/shared/br/deadline.ts` is, with the review's examples in `tests/br/deadline.test.ts`: `periodsOf(facts, place)`, `answeredOn(period, replies)`, `stateOf(period, today, replies)`, `groupOf(periods, today, replies, provisionalOn)`. L0 moves it to `src/shared/br` and adds `steps[]`, the calculation in words, and `wordOf(period, …)`, the word and its level after `DESIGN.md` "The answer word". List, case, paper, mail and agent all read these functions.

| Kind | Period | Source |
|---|---|---|
| `hiring, grading, regrading, transfer` | one week | § 99 (3) BetrVG |
| `dismissal_ordinary` | one week | § 102 (2) sentence 1 |
| `dismissal_extraordinary` | at once, three days at most | § 102 (2) sentence 3 |
| `dismissal_run_out` | one week, with the objection | § 102 (2) sentence 1 by analogy (BAG 2 AZR 242/05, secondary source) |
| `dismissal_both` | both periods in one case | as above |
| `dismissal_unknown` | kind missing; act by three days | as above |
| `protected_person` | no statutory period; act by three days | § 103; case law not re-read (`legal.md` 3.2) |
| provisional measure | "Dringlichkeit sofort bestreiten", no number of days | § 100 (2) |
| `other` | the day the sender set, never moved | – |

- The day of receipt does not count; a week ends on the same weekday; Saturday, Sunday and holiday move to the next working day (§§ 187, 188, 193 BGB).
- **Missing facts:** receipt, receiver, whether another member could receive for the council, day it reached the chair, whether the chair was prevented, completeness, kind. With one missing there is no `endsOn`. `documents: unknown` counts as missing. 
- **Papers completed later, § 99 only,** start the period on that day only if a letter asking for them (`ask_documents`) had arrived before them and within the first count. Otherwise "Unklar: nicht belegt, dass Ihr die Unterlagen rechtzeitig angefordert habt", because the first receipt may count (BAG 7 ABR 39/11, paragraphs 34 and 35). `actBy` counts from the first receipt either way; case, list and mail show it beside the last day, and the reminders go by it until it has passed.
- **Papers completed later, § 102,** never move the last day: the week of the hearing runs from the first receipt, and asking does not stop it (BAG 2 AZR 736/13, headnote 5, https://haufe.de/id/entscheidung/bag-urteil-vom-23102014-2-azr-73613-HI7682216.html).
- **Deputy:** with the chair prevented the day of the deputy counts and no later one (§ 26 (2) sentence 2). Not known whether the chair was prevented → missing.
- **Another member** (`other`, or the deputy beside an available chair): entitled to receive → the first receipt counts; not entitled → the day it reached the chair; not known → missing, `actBy` from the first receipt.
- **Extension:** every kind with a period; with `dismissal_both` it moves the week only. It counts only if it was agreed before the period ended (BAG 7 ABR 39/11, paragraphs 41 and 42), and then moves the last day, `actBy` and the target day. Agreed later, or the day of the agreement unknown → no last day.
- **What answers a period:** a delivered refusal, consent, concern, objection, statement or "keine Stellungnahme". A letter asking for papers or disputing the urgency answers nothing; the week keeps running. With `dismissal_both` each letter says which period it answers (`covers`); an objection answers the week only, because § 102 (3) concerns the ordinary dismissal.
- **Arrived in time** (`answered`, with the tick) needs a last day. Without one the state is `answered_unclear`: "Am … angekommen. Der letzte Tag stand nicht fest." On the last day without a time, or after closing time, `officeHours` adds that it counts only during usual office hours.
- **No statement while the period runs** needs an adopted resolution on the case that no second vote has replaced.
- **Provisional measure (§ 100):** the case stands under Heute with "Dringlichkeit sofort bestreiten" until that letter has arrived, the council has consented or the case is closed. Refusing the consent does not replace it. Mails go out on the day it is entered and every working day after it. Closing the case as answered while it is open needs a reason.
- **Suspension (§ 35):** while a resolution rests, its letter can be neither printed nor delivered, unless the period ends within the rest; then the council decides (open question 9). The second vote comes after the week, or earlier if the period ends within it or the body that asked for it agrees. A resolution whose answer has arrived cannot be suspended. After the second vote a letter from the first one is outdated.
- Receipt after `office_closes_at` adds the note "kann als am nächsten Tag zugegangen gelten, verlass Dich nicht darauf". Another date is never shown for it.
- **Texts of the states:** "Unklar: Eingang fehlt" / "Unklar: Unterlagen unvollständig. Vorsorglich handeln bis …" / "Letzter Tag nach Euren Angaben: …" / "Heute ist der letzte Tag" / "Abgelaufen am …" / "Antwort zugegangen am …, letzter Tag war …" / "Antwort zugegangen am …, nach dem letzten Tag …". A moved date always shows the plain one: "ohne Feiertagsregel Fr 26.03.". Colour never carries the state alone.
- **List:** Klären (no receipt, expired, delivery missing, day to act by gone), Heute (target day reached, urgency not disputed), Läuft (by target day), Beantwortet. The most urgent open period places the case.
- **Kleinbetrieb:** with `over_twenty = false` a § 99 case is accepted with the hint that § 99 only applies above twenty voters. No block: the number may be disputed.
- **Holidays** are the table in `worked-example.ts`. All sixteen acts were read on 28 December 2026 and agree with it (list below). Municipal holidays are three boxes (Fronleichnam in parts of Sachsen and Thüringen, Mariä Himmelfahrt in parts of Bayern, Augsburg); not ticked means the earlier day. Several states may declare a single holiday by ordinance, so the table is checked every December for the coming year; `reading date` is shown with the calculation.

| State | Act read |
|---|---|
| BW | https://www.landesrecht-bw.de/perma?j=FeiertG_BW_!_1 |
| BY | https://www.gesetze-bayern.de/Content/Document/BayFTG-1 |
| BE | https://gesetze.berlin.de/bsbe/document/jlr-NNLBE000049DFNN00000000009 (17 June 2028 once, a Saturday) |
| BB | https://bravors.brandenburg.de/gesetze/ftg_2015 |
| HB | https://www.transparenz.bremen.de/metainformationen/gesetz-ueber-die-sonn-gedenk-und-feiertage-vom-12-november-1954-296390 |
| HH | https://www.landesrecht-hamburg.de/bsha/document/jlr-NNLHH00006CB9NN00000000002 |
| HE | https://www.rv.hessenrecht.hessen.de/bshe/document/jlr-NNLHE000051B5NN00000000002 |
| MV | https://www.landesrecht-mv.de/bsmv/document/jlr-NNLMV00007A2FNN00000000003 |
| NI | https://voris.wolterskluwer-online.de/browse/document/f74bc6e7-6ded-3c2c-9afb-b34620456e56 (§ 2 NFeiertagsG, opened by L0) |
| NW | https://recht.nrw.de/lrgv/gesetz/01012000-bekanntmachung-der-neufassung-des-gesetzes-ueber-die-sonn-und-feiertage/ |
| RP | https://www.landesrecht.rlp.de/bsrp/document/jlr-NNLRP00006125NN00000000004 |
| SL | https://recht.saarland.de/bssl/document/jlr-NNLSL0000A2D6NN00000000007 |
| SN | https://www.revosax.sachsen.de/vorschrift/3997 |
| ST | https://www.landesrecht.sachsen-anhalt.de/bsst/document/jlr-NNLST0000411CNN00000000003 |
| SH | https://www.gesetze-rechtsprechung.sh.juris.de/bssh/document/jlr-NNLSH00003261NN00000000005 |
| TH | https://landesrecht.thueringen.de/bsth/document/jlr-NNLTH00003E03NN00000000006 |

### 3.2 Votes (`src/shared/br/votes.ts`, L0; mirror of `br_resolution_compute`)

`base` = seats, or `reduced_to` with a reason. Quorum: `2 * (yes + no + abstained) >= base`. Simple: `2 * yes > present`, JAV added to both sides where it votes. All members: `2 * yes > base`. Three quarters: `4 * yes >= 3 * base`. The screen shows the result while typing from the mirror; stored is what the database computed. A test runs all combinations up to nine seats through both.
Presets for "Mehrheit aller Mitglieder": Geschäftsordnung, Übertragung von Aufgaben, Rücktritt, Beauftragung des Gesamtbetriebsrats. Late items need a recorded unanimous vote of those present with a quorum (BAG 1 ABR 2/13 (B)); whoever is there for the vote must have been asked, so a member who joins later is asked again.

### 3.3 Stand-ins (`src/server/br/standIn.ts`, l2; the rule itself pure in `src/shared/br/standIn.ts`)

Input: the member, the day, list or votes, places, gender, absences, who already stands in or declined.

1. No substitute for somebody who answered "komme nicht, könnte aber".
2. Lists: next substitute on the same list by place. Persons: next by votes. Whoever is absent, declined or already stands in is skipped and named in the explanation.
3. The members present on paper after the exchange must still hold the minority minimum of § 15 (2).
4. **By hand** when the list is used up, votes are equal, a place, a gender or the minimum is missing, or step 3 fails. The app lists the facts and asks for name and reason. It does not go on to another list by itself.

The same function proposes who moves up for good. A member affected by an item gets a stand-in for this item only.

### 3.4 Check list of a meeting (`src/server/br/checks.ts`, l3)

Invited all members; stand-in for every reported absence or a reason why not; SBV and JAV invited where they exist; employer told the time (§ 30 (1)); own notice period of the rules of procedure kept; every item for resolution with a proposal; a case whose target day lies **before** the meeting ("Sitzung liegt nach dem letzten sinnvollen Tag"); a case affecting a member without a stand-in for the item; video without clause; without a notice period of its own a meeting at most one day after the invitation (the statute names no number, so the app asks); a supplement after the notice period; a member whose mandate ends before the day; a meeting after the last day of its term; a day after 31 May of the election year without a new council (§ 21 ends the office then, § 22 keeps it going only in other cases; access stays, the page says so). Closing line: "Alle erfassten Angaben sind vollständig" or the list of gaps. Never "wirksam" or "ordnungsgemäß geladen". Sending stays possible with gaps, after naming them.

### 3.5 Letters, minutes, mail

- **Letter** (l1): sender council, recipient employer, subject with number and kind, name of the employee, the sentence of the decision, grounds in the words of the statute, reasons, day, line for the signature. No product name. "Unterlagen nachfordern" is the letter for incomplete papers. A `statement` may go to an authority (`addressed_to`); then the page reminds that the employer gets a copy (§ 17 (3) sentence 8 KSchG).
- **Minutes** (l4): council, day, times, place, who led; attendance list with a line for each participant to sign by hand; per item title, result, wording, numbers, majority needed, result; suspended ones marked; confirmations of remote members as annex; papers of an item named as numbered annexes, so that names and reasons need not stand in the wording; two signature lines; "Ausdruck Nr. n" and short fingerprint in the footer. `print_hash` is SHA-256 over the content without the print number.
- **Mail** (`meeting_invitation, meeting_cancelled, meeting_reply_no, case_new, case_due`; brand frame, HTML and text, both languages): number, kind of paragraph, day, link. Never a name of an employee, a department, a reason or a file. Titles come from the agenda and are neutral; the field says so while typing.

### 3.6 Reminders (`src/server/br/reminders.ts`, l1, hourly)

To chair, deputy and the member in charge: `new` at entry; `soon` two working days before the target day; `target`; `last_day`; `passed` once without a delivery. Between 7:00 and 19:00 in the time zone of the council. `reminder_sent` makes a repeated run harmless; a changed date is a new `period` and reminds again. Without a receipt day: once `new`, then every Monday.

### 3.7 Retention (`src/server/br/retention.ts`, l5)

| Record | Proposed | Source |
|---|---|---|
| Dismissal cases | seven months after `dismissed_on`; without this day the page asks for it six months after closing | `legal.md` 6.6 |
| Other cases | six months after closing | `legal.md` 6.6 |
| Files of a hiring | when the case is closed | `legal.md` 6.6 |
| Minutes, resolutions, attendance | never automatically; review when a new term is activated | `legal.md` 6.6 |

Nothing is deleted without a click. `hold_reason` (court case) blocks. "Behalten" needs a reason and asks again after six months. Erasing a case empties person, texts, reasons and files, the draft wording on the agenda too, and writes "entfernt" over the free texts that must not be empty (reason for closing, note on the extension, who set the date, name and note of the proof); number, kind and days stay, so the numbering has no hole. `calculation` holds days and rule keys only, never text. A person without any other record is anonymised with it.

## 4. Import (l5)

Reader from openbetreuung (`src/server/betreuung/import/{sheet,text,table}.ts`), without its bank parts: XLSX and CSV, UTF-8 and Windows-1252, semicolon in quotes, line breaks in a cell. Three layouts:

| Layout | Creates | Asks |
|---|---|---|
| `council` | persons, mandates of the active term | list or votes, gender minimum, who is chair and deputy |
| `cases` | cases with receipt, answers marked "übernommen" | what "Kündigung" without kind means (stays unknown), who received it, what the answer was |
| `resolutions` | `old_resolution` | which column is the wording |

- Preview with every row, unknown columns dropped before anything is stored. The deadline is calculated again; a date in the file is shown beside it.
- No receipt → "unklar", row imported. "BRV" → chair, "PersA" and everything else in "zuständig" is not a receiver: the question comes once per file. Votes as "einstimmig" stay text.
- Own numbers continue after the highest taken-over number of the year (`2027/015` → `2027/016`).
- `undo` removes the whole run while nothing hangs on it. The calendar file (`.ics`) of the samples is not read in version 1.

## 5. Agents (MCP)

- **Switch:** `agents_enabled_at`, off for every new council, on in the demo. Off: 403 `agents-disabled`. The chair switches it on with an own second factor, a fresh confirmation and the day of the council's resolution, after the sentence that the provider of the connected agent receives what the agent reads.
- **Allow list** (`AGENT_OPERATIONS` in `policy.ts`): `getAuthMe`, `getDeadlineCalculation`, `getStatuteReferences`, `getMeetings`, `getMeetingsId`, `postMeetings`, `postMeetingsIdItems`, `getTasks`, `postTasks`. API keys of the organisation follow the same list.
- **Never:** a case, a name other than the own, wording, votes, minutes, files, the audit log; inviting, cancelling, attendance, results, receipt, delivery, signature notes, deleting, exporting, rights, switches.
- Writes are drafts (`via_agent`) until a person adopts them; the database refuses to invite with one.
- Titles are typed by people and may contain a name in spite of the hint. The notice at the switch says so. Text from items is passed as untrusted data.
- `agents.mcp.productGuide` says what an agent cannot see and that it must not call a deadline met or a resolution valid.

Plugin `plugins/openbetriebsrat/` (L6) with two skills: `frist-rechnen` (facts → calculation, asks for missing ones) and `sitzung-vorbereiten` (draft meeting with neutral titles).

## 6. Start, demo, language, navigation

- **Setup:** the chassis step (council name, own name, e-mail, password) creates account, person, a provisional term with three seats and the office of chair in one transaction (`createCouncil`), because rights come from there; `seedAccounts.ts` and the operator route use the same function. Then `/council/setup`, one question per screen: Vorsitz or Stellvertretung; employer and establishment; state and local holidays; more than twenty voters; seats, election, minority minimum, term; who runs the server (three shapes with their honest sentence). Then: members by hand or file, second account for the deputy, second factor.
- **Navigation:** Übersicht, Anfragen, Sitzungen, Beschlüsse, Gremium, Aufgaben, Unterlagen, at the foot Einstellungen. Phone bar: Übersicht, Anfragen, Sitzungen, Mehr. Personen and Kommunikation leave the navigation. Stand-ins and guests see only their meetings.
- **Overview:** the three groups Klären, Heute, Läuft with the next step per case, then the next meeting with its gaps, then retention proposals and setup steps.
- **The next step** of a case is one button: Eingang ergänzen → auf die Tagesordnung → Beschluss erfassen → Antwort schreiben → Zugang eintragen.
- **Demo:** invented council of seven in North Rhine-Westphalia with the cases of section 8 relative to today (F4 and F9 only on days where they fall on today; otherwise others take their place), one meeting tomorrow with an absence, one signed and one open set of minutes. Three public accounts: Vorsitz, Mitglied, Ersatz. No mail leaves the demo.
- **Languages:** German ("Du" to one person, "Ihr" to the council) and English complete; letters and minutes German only. Glossary: Betriebsrat = works council, Vorsitz = chair, Ersatzmitglied = substitute, Niederschrift = minutes, Zugang = receipt. The English pages say that they describe German law. No German literal in JSX.
- **Never used** in app, landing page and mail: `legal.md` 7, in particular rechtssicher, gerichtsfest, BetrVG-konform, DSGVO-konform, Frist gewahrt, Frist sicher, digitale Unterschrift, Umlaufbeschluss, Beschluss per Klick, "die erste", Ende-zu-Ende. L6 tests both catalogs for this list.
- Hosted price only behind `HOSTED_SIGNUP_URL`. `assertCanAdd(…, 'case')` is called for every new case, so the hosted fork can keep personnel cases closed until the employer has accepted contract and AVV.

## 7. Lanes

L0 runs alone first, l1 to l5 in parallel, each in its own worktree with its own databases, L6 alone at the end.

| Lane | Owns (nobody else edits these) | Web routes under /app |
|---|---|---|
| **l1 Cases** | `src/server/routes/br/{cases,replies,deadlines}.ts`, `src/server/br/{cases,reminders}.ts`, `src/server/pdf/br/letter.ts`, `src/shared/br/cases.ts`, `src/web/pages/br/cases/**`, `src/web/lang/catalog/br/cases.ts`, `src/server/lang/catalog/br/cases.ts`, `tests/br/cases/**`, `e2e/30-cases.spec.ts` | `/anfragen/:id?` |
| **l2 Council** | `src/server/routes/br/{council,accounts,absences}.ts`, `src/server/br/standIn.ts`, `src/shared/br/{council,standIn}.ts`, `src/web/pages/br/council/**`, `src/web/lang/catalog/br/council.ts`, `src/server/lang/catalog/br/council.ts`, `tests/br/council/**`, `e2e/31-council.spec.ts` | `/gremium`, `/gremium/amtszeit` |
| **l3 Meetings** | `src/server/routes/br/{meetings,agenda,invitations}.ts`, `src/server/br/{meetings,checks}.ts`, `src/server/pdf/br/invitation.ts`, `src/shared/br/meetings.ts`, `src/web/pages/br/meetings/**`, `src/web/lang/catalog/br/meetings.ts`, `src/server/lang/catalog/br/meetings.ts`, `tests/br/meetings/**`, `e2e/32-meetings.spec.ts` | `/sitzungen/:id?` |
| **l4 Session** | `src/server/routes/br/{sessions,resolutions,minutes}.ts`, `src/server/br/minutes.ts`, `src/server/pdf/br/minutes.ts`, `src/shared/br/session.ts`, `src/web/pages/br/session/**`, `src/web/lang/catalog/br/session.ts`, `src/server/lang/catalog/br/session.ts`, `tests/br/session/**`, `e2e/33-session.spec.ts` | `/sitzungen/:id/protokoll`, `/beschluesse` |
| **l5 Import, retention** | `src/server/routes/br/{imports,retention,concept}.ts`, `src/server/br/import/**`, `src/server/br/retention.ts`, `src/server/pdf/br/concept.ts`, `src/shared/br/{imports,retention}.ts`, `src/web/pages/br/{import,retention}/**`, `src/web/lang/catalog/br/import.ts`, `src/server/lang/catalog/br/import.ts`, `tests/br/import/**`, `tests/br/samples/**`, `e2e/34-import-retention.spec.ts` | `/einlesen/:id?`, `/einstellungen/loeschen` |

**L0 Foundation** owns everything else during its run, chassis files included: the migrations, `src/server/{db,policy,app,index,tenant,seedAccounts}.ts`, `src/server/{auth,http,files,gdpr,exports,mail,agents,jobs}/**`, `src/server/routes/*.ts`, `src/server/routes/br/{index,settings}.ts`, `src/server/br/{council,gate,access,people,refusals,gdpr}.ts`, `src/shared/*.ts`, `src/shared/br/{deadline,holidays,votes,common,settings}.ts`,
`src/server/pdf/table.ts`, `src/web/{App,main}.tsx`, `src/web/lib/**`, `src/web/components/**`, `src/web/pages/*.tsx`, `src/web/pages/settings/**`, `src/web/pages/br/shared/**`, `src/web/{styles,public}/**`, catalogs outside the lane files, `package.json`, CI and Playwright configuration, every chassis test that roles, gate or navigation break, `tests/helpers.ts`, `tests/br/*.ts` without `acceptance.test.ts`.

L0 creates **every file and one `index.tsx` per web folder of the table** as a stub: routes answer 501 `not-built` with their final schemas, functions have their final signatures, pages show their title. A lane fills its own files and registers nothing.
Copied, never edited there: `files/store.ts` and the import reader from openbetreuung; `errorForLog`, `acceptRawBytes`, `laneTexts`, `pdf/table.ts` from openfriedhof; `auth/invite.ts` and the closed-by-default gate from openganztag (`src/server/ganztag/gate.ts`). `src/server/demo/**` belongs to L6, but L0 moves its seed to `createCouncil` so that the suite stays green. Tenant purge and full export work by `organization_id` on base tables; every table here has it, and the view `role_grant` is skipped by both. `userWithRole` in `tests/helpers.ts` makes a person, an account and a mandate instead of a grant.

**L6 Integration** owns `src/landing/**`, `plugins/**`, `.claude-plugin/**`, `src/server/demo/**`, `README.md`, `docs/**` without `docs/design/**`, `server.json`, `glama.json`, `src/server/lang/catalog/agents.ts`, `e2e/{20-a11y,60-demo-start,61-landing-lang,80-landing}.spec.ts`, `tests/{demo,landing,plugin,launchKit}.test.ts`, `tests/br/acceptance.test.ts`, `e2e/39-chain.spec.ts`, and applies the `HANDOFF-<lane>.md` files.

**Read-only for l1 to l5:** all files of L0 and L6 and the chassis. A needed change goes to `HANDOFF-<lane>.md`.

**Calls between lanes** only through signatures fixed by L0. Built by L0: `periodsOf`, `answeredOn`, `stateOf`, `groupOf`, `wordOf`, `resultOf`, `createCouncil`, `findOrCreatePerson`, `assertChairLeft`, `caseView` (opens a case and logs it). Typed and empty until built: `addCaseToMeeting` (l3), `proposeStandIn` (l2), `runCaseReminders` (l1), `retentionProposals` (l5). Parts of other lanes appear as components with props fixed by L0:
the item page (l3) shows `CaseFacts` (l1); the meeting page (l3) shows `SessionLink` (l4); the case page (l1) shows `ResolutionLine` (l4); the overview (L0) shows `CaseGroups` (l1), `NextMeeting` (l3) and `RetentionLine` (l5). Lane tests write rows through `tests/br/fixtures.ts`, never through routes of another lane.

Ports: `E2E_PORT` 3490 for the app, 3491 to 3495 for l1 to l5. Databases `openbetriebsrat_test`, `_e2e`, `_<lane>_test`, `_<lane>_e2e`.

## 8. Tests

**Worked example, by hand.** The invented council and cases of `research/openbetriebsrat/import-samples/`: seven seats, North Rhine-Westphalia, lists A (Otto, Lena, Hanno, Paul; substitutes Emil, Frieda), B (Käthe, Axel), C (Bodo; substitute Gerd), at least two women. Otto is chair, Käthe deputy. Today is Monday 22 March 2027; Good Friday is 26 March, Easter Monday 29 March.

1. **Ten requests**

| Case | Received | Plain end | Last day | Act by | Target | Shown in |
|---|---|---|---|---|---|---|
| F1 hiring | Mon 15.03. | Mon 22.03. | Mon 22.03. | 22.03. | 22.03. | Heute |
| F2 transfer | Fri 19.03. | Fri 26.03. | Tue 30.03. | 30.03. | Thu 25.03. | Läuft |
| F3 ordinary dismissal | Thu 18.03., 19:40 | Thu 25.03. | Thu 25.03. | 25.03. | 25.03. | Läuft, note on the hour |
| F4 extraordinary dismissal | Thu 18.03. | Sun 21.03. | Mon 22.03. | 22.03. | Fri 19.03. | Heute |
| F5 hiring, papers missing | Tue 16.03. | – | – | Tue 23.03. | 23.03. | Läuft, "Unterlagen unvollständig" |
| F6 regrading | unknown | – | – | – | – | Klären, first |
| F7 hiring | Wed 10.03. | Wed 17.03. | Wed 17.03. | 17.03. | 17.03. | Beantwortet, delivered 16.03. |
| F8 grading | Tue 09.03. | Tue 16.03. | Tue 16.03. | 16.03. | 16.03. | Klären, expired |
| F9 dismissal, kind unknown | Wed 17.03. | – | – | Mon 22.03. | Fri 19.03. | Heute |
| F10 transfer | Wed 10.03. | Wed 17.03. | Wed 17.03. | 17.03. | 17.03. | Klären, delivery missing |

   Order of the list: F6, F8, F10 · F4, F9, F1 · F5, F3, F2 · F7. Receipt on Thursday 20 May 2027: 28 May in North Rhine-Westphalia (Corpus Christi on the 27th), 27 May in Berlin and in Saxony without the box. The three examples of `legal.md` 3.1: 19 January, 30 March, 18 January 2027.
2. **Majorities, seven seats:** 7 present, 4:3:0 adopted; 3:3:1 rejected; 3:0:4 rejected. 4 present, 3:1:0 adopted; 2:1:1 rejected; three votes → no quorum. 5 present, 3:1:0 adopted; 6 present, 3:1:0 rejected. All members: 4 yes adopted, 3 rejected. Three quarters: 6 yes adopted, 5 rejected. JAV with three: 3:3:1 plus 3:0 = 6 of 10 adopted; plus 1:2 = 4 of 10 rejected.
3. **The council:** an eighth member, a second chair, a second active term and one list place given twice are refused. Substitutes have no rights.
4. **Meeting on 22 March, 13:00.** Hanno is on leave → Emil (A5). Paul is affected by item 3 → Frieda for this item, because Emil already stands in. After the invitation title, day and participants stay. Lena absent instead → by hand (Emil would leave one woman). Axel absent → by hand (list B is used up).
5. **Votes:** seven voters on every item. Numbers go on after 2027/015: 2027/016 F1 refused 5:1:1 adopted; 2027/017 3:3:1 rejected; 2027/018 4:3:0 adopted; 2027/019 4:2:1 adopted. Axel leaves; "Sommerfest" was not announced: with 5 of 6 for dealing with it no vote, with 6 of 6 a vote; 3:2:1 of six → 2027/020 rejected.
6. **Answer to F1:** without resolution, from a rejected one, from that of another case or without a ground: refused. Delivered on 22 March, 15:40, copy with initials → only now "Antwort zugegangen am 22.03., letzter Tag war 22.03.".
7. **Minutes:** no signature note without a print or with one person twice. Afterwards text, votes and attendance are fixed; Bodo's objection is added.
8. **Suspension** of 2027/016 by the SBV on 23 March: rests until 29 March, the period beside it is unchanged. On 30 March the request is too late.
9. **Rights:** Emil and Frieda have access until the end of 22 March. If Emil declines, his access ends and Gerd can be invited. Bodo leaves on 31 March, Gerd moves up on 1 April: nobody ran anything at midnight.
10. **Retention:** F1 closed on 22 March 2027 → proposed on 22 September 2027. A dismissal received by the employee on 31 March 2027 → 31 October 2027. Kept with a reason on 1 November → again on 1 May 2028.
11. **Other answers:** a refusal under § 103 without a ground of § 99; a statement on collective redundancies to the Agentur für Arbeit; ordinary and extraordinary dismissal in one request, closed only when both periods have their letter; after a suspension the second vote (2:5) rejects the refusal of F1, and no new letter can come from the old resolution.

**Two official forms rebuilt by hand.** The app fills in neither; the question was whether the council's part has a place in the data.

| Form and field | Where it comes from |
|---|---|
| BA-KSchG 1 (12/2025), 11 to 13: council, chair, telephone | organisation, `council_office`; telephone from the person |
| 34 statement attached | case `other`, set by the employer, `due_on` two weeks after the information (§ 17 (3) sentence 3 KSchG, typed by the council); resolution → reply `statement` → letter |
| 35 informed in writing | `received_on` and the file `request` |
| 36, 38, 39 | the employer's business |
| 37 state of the consultation | meetings and resolutions of the case; no text of its own |
| further statement of the council to the agency | second reply with `addressed_to` |
| KUG 101 (03/2026), 38: council exists | as above |
| 39 works agreement of … | the resolution has its day; the agreement itself is a file, there is no register of works agreements |
| 51 signature, "wenn den Angaben zugestimmt wird" | reply `consent` after a resolution; signed on the form by hand |
| 51 otherwise a separate statement | reply `statement` to the agency |

   Found missing and added: the kind `statement`, `addressed_to`, and a refusal without a ground of § 99. The minutes of `prototypes/niederschrift-beispiel.pdf` were held against § 34 in the same way; missing was who led the meeting.

**What was run for this design:** the three migrations after those of the chassis on PostgreSQL 18.6, then `worked-example.sql`: 96 checks pass, 61 of them refusals. It covers lines 2 to 9 and 11 without the proposals for Lena and Axel. `worked-example.ts` (Node 24) passes for line 1 and the rules of 3.1 with 26 requests, two periods in one case, a provisional measure and every day of receipt of three years in five states. `worked-example-races.sh` with several connections: two people for the last seat → one; a signature waits for a running vote and the next vote is refused; three numbers at once are 1, 2, 3. Line 10 and the proposals for Lena and Axel were only calculated.
L0 turns the first two into `tests/br/foundation.test.ts` and `deadline.test.ts` and adds the named rules they do not provoke yet.

- **Deadlines:** property test over random receipts and states: `endsOn` is a working day, never before the plain end; no `endsOn` while something is missing; `targetOn` between receipt and plain end. Turn of the year, leap day, both clock changes.
- **Dangerous paths:** receipt corrected after the invitation; attendance corrected after a vote; delivery entered by two people at once; minutes changed between print and signature note; the last chair ends the own mandate or is locked; a new term without a chair with account.
- **Rights:** the attack suite walks every route as chair, member, office, office with cases, stand-in before, on and after the day, SBV, former member, foreign organisation, agent with the switch off and on. No answer to office, guest or agent contains the name of an employee. A regular member can open every case, meeting and file.
- **Import:** the three samples against `erwartung-fristen.csv` (F3 and F5 as in line 1, where the wording differs); the same file twice; undo; undo after a resolution.
- **Papers and mail:** text of each PDF checked, no product name in the letter; no name of the fixtures in a mail, subject, log line or URL; a stored file on disk does not contain its plain text.
- **UI:** one e2e per lane at 390 and 1280 px, axe on every page in both themes. `e2e/39-chain.spec.ts` is the acceptance of `product.md` 7: import, name today's cases, F1 to an extra meeting, 5:1:1, print, letter, delivery; F1 is done only at the last step.

## Risks / Trade-offs

- **A wrong date costs a right.** The calculation is visible, missing facts block the date, the earlier day leads the reminders, holidays carry a source, and a missing fact never hides behind a later one. The app cannot know whether the entered receipt is true.
- **Two dates in one row** ("unklar" and "vorsorglich bis") can confuse. Texts say what to do first, then why. To be tested with real chairs.
- **Whoever runs the server can read.** Encryption with `DATA_KEY` does not change that. The app says so at setup, in the settings and in the concept paper. A key held only by the council is open question 6.
- **Members can read cases about colleagues and about each other.** That is the law, and the reading log is the only brake.
- **Large councils and several lists** do much by hand: committees are missing, stand-ins across lists too.
- **Signed minutes keep names** in the wording of a resolution after the case is erased. The form proposes wording with the number instead of the name.
- **Chassis tests break in L0,** because grants are gone. Accepted: a hidden second way to a right would undo § 34 (3).
- **One e-mail address = one account per installation;** same limit as in the sister apps.
- **Priorities are not confirmed by users.** No council was interviewed.

## Migration Plan

New app, no data: `1000` refuses a database that already holds an organisation. Rollback = restore the backup.

## Open Questions

Where Tim has not decided, the design takes the first option.

1. **Name** OpenBetriebsrat: keep? DPMA and EUIPO were not searched.
2. **Scope:** Germany and the BetrVG only?
3. **Size:** three seats and more. One-person councils are left out; from nine seats the Betriebsausschuss (§ 27) is missing and the app says so. Fine to start?
4. **Reach:** substitutes across lists by hand, no video workflow beyond recording it?
5. **Second factor for personnel cases:** switch, off after installation. Mandatory, at least in the hosted edition, as `legal.md` 6.10 suggests for agents?
6. **Protection from the operator:** honest notice, or later a passphrase only members know (costs search and reminders)?
7. **Hosted edition:** price, contract accepted by the employer through a separate link, waiver of claims against members, 90 days of access after cancellation, data protection officer before the first paying customer?
8. **Agents:** level 1 only, personnel cases never?
9. **For Jürgen:** § 193 BGB for the council's periods; three days in § 103; base of the quorum for a reduced council (§ 22); whether an affected member may read the own case; which papers the SBV gets; extension under § 102; whether a scan is enough as keepsake of the minutes; whether a council should send a letter from a resolution that is resting (§ 35) when the week ends first.
10. **Interviews** with three to five chairs, and contact with the author of br-sitzungsmanager, before launch?
