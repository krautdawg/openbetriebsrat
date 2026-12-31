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
