-- Corrections from the review of the first version: late supplements, people affected by a case, JAV votes, somebody who
-- left before an item was added, and erased cases that a restored backup must not bring back.

alter table agenda_item
  add column announced_late boolean not null default false,                       -- supplement after the notice period: needs the vote of all present like an item nobody announced
  add column affected_note_encrypted text,                                        -- why somebody the case names takes part all the same
  add constraint agenda_late check (not announced_late or announced_at is not null),
  drop constraint agenda_admitted,
  -- Also for a supplement that went out in time by the rules, if somebody there doubts it.
  add constraint agenda_admitted check (num_nonnulls(admit_yes, admit_present) in (0, 2) and (admit_yes is null or admit_yes between 0 and admit_present));

alter table participant add column gone boolean not null default false;           -- left after an item, so not there for one added later either

-- Whom the case of an item is about: the member it names as affected, or the member who is the person of the case.
create view br_affected as
  select i.id as item_id, i.meeting_id, p.id as participant_id
  from agenda_item i join council_case c on c.id = i.case_id
    join participant p on p.meeting_id = i.meeting_id and p.role in ('member', 'stand_in')
    join mandate d on d.id = p.mandate_id
  where d.id = c.affected_mandate_id or d.person_id = c.person_id;

create or replace function br_agenda_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and current_setting('ov.scrub', true) = 'on' and new.proposal_encrypted is null
    and (to_jsonb(new) - 'proposal_encrypted' - 'updated_at') = (to_jsonb(old) - 'proposal_encrypted' - 'updated_at') then return new; end if;   -- the draft is not part of the minutes
  perform br_record_open(case when tg_op = 'DELETE' then old.meeting_id else new.meeting_id end);
  if tg_op = 'INSERT' then return new; end if;
  if old.announced_at is not null and (tg_op = 'DELETE'
    or (new.meeting_id, new.position, new.title, new.goal, new.majority, new.case_id, new.jav_votes, new.announced_at, new.announced_late)
       is distinct from (old.meeting_id, old.position, old.title, old.goal, old.majority, old.case_id, old.jav_votes, old.announced_at, old.announced_late)) then
    perform br_refuse('agenda_frozen');
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if (new.dropped_at, new.majority, new.jav_votes, new.admit_yes, new.admit_present) is distinct from (old.dropped_at, old.majority, old.jav_votes, old.admit_yes, old.admit_present)
    and exists (select from resolution where item_id = new.id) then perform br_refuse('item_voted'); end if;
  return new;
end $$;

create or replace function br_resolution_compute() returns trigger language plpgsql as $$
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
  if (i.announced_at is null or i.announced_late or i.admit_present is not null) and not coalesce(i.admit_yes = i.admit_present and 2 * i.admit_present >= new.base and i.admit_present >= there, false) then perform br_refuse('item_not_announced'); end if;
  if new.confirms_id is not null and not exists (select from resolution r where r.id = new.confirms_id and r.suspended_on is not null) then perform br_refuse('confirms_nothing'); end if;
  if not i.jav_votes and new.jav_present > 0 then perform br_refuse('jav_no_vote'); end if;
  if new.jav_present > (select count(*) from participant p where p.meeting_id = m.id and p.guest_kind = 'jav' and br_there(p, i.id)) then perform br_refuse('jav_not_listed'); end if;
  -- Nobody votes on their own case, unless the council has written down why this person may.
  if i.affected_note_encrypted is null and exists (select from br_affected b join item_voter v on v.item_id = b.item_id and v.participant_id = b.participant_id where b.item_id = i.id) then perform br_refuse('voter_affected'); end if;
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

-- Erased cases are repeated after a restore like anonymised people. `files_only`: just the papers of an applicant.
alter table erasure_log
  alter column person_id drop not null,
  add column case_id uuid,
  add column files_only boolean not null default false,
  add constraint erasure_log_what check (num_nonnulls(person_id, case_id) = 1 and (case_id is not null or not files_only));
