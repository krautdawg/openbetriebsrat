-- The legal review of 29 December 2026 (openspec/changes/openbetriebsrat-core/design.md, 1.5). Works on a database with cases and votes: what older
-- rows do not say stays open and is asked for, nothing is guessed.

-- F6: an extraordinary dismissal with a run-out period has the week and the objection of an ordinary one.
alter table council_case
  drop constraint council_case_kind_check,
  add constraint council_case_kind_check check (kind in ('hiring', 'grading', 'regrading', 'transfer',
    'dismissal_ordinary', 'dismissal_extraordinary', 'dismissal_run_out', 'dismissal_both', 'dismissal_unknown', 'protected_person', 'other')),
  -- F4: another member, or the deputy beside the chair: could they take the request for the council? null = not known.
  add column receiver_entitled boolean,
  drop constraint case_receipt,
  add constraint case_receipt check (
    (received_on is not null or num_nonnulls(received_at, reached_chair_on, completed_on) = 0)
    and (chair_prevented is null or received_by is not distinct from 'deputy')
    and (receiver_entitled is null or coalesce(received_by = 'other' or received_by = 'deputy' and chair_prevented is false, false))
    and (reached_chair_on is null or reached_chair_on >= received_on                     -- § 26 (2): with the chair prevented the deputy's day counts, as does that of an entitled receiver
      and coalesce(received_by = 'other' or received_by = 'deputy' and chair_prevented is not true, false) and receiver_entitled is not true)
    and (completed_on is null or completed_on >= received_on and documents = 'complete')),
  -- F7: only the provisional measure belongs to §§ 99 and 100. The employer can extend every period; "other" has none.
  drop constraint case_only_99,
  add constraint case_only_99 check (kind in ('hiring', 'grading', 'regrading', 'transfer') or provisional_on is null),
  drop constraint case_extension,
  add constraint case_extension check (num_nonnulls(extended_to, extended_on, extension_note) in (0, 3) and (extended_to is null or extended_on <= extended_to and kind <> 'other'));

-- F2: the body that asked for the suspension agreed to vote again before the week was over.
alter table resolution
  add column rest_agreed boolean not null default false,
  add check (confirms_id is not null or not rest_agreed);

-- F3: whom a case names, and whether it is about them (`own_case`).
create or replace view br_affected as
  select i.id as item_id, i.meeting_id, p.id as participant_id, coalesce(d.person_id = c.person_id, false) as own_case
  from agenda_item i join council_case c on c.id = i.case_id
    join participant p on p.meeting_id = i.meeting_id and p.role in ('member', 'stand_in')
    join mandate d on d.id = p.mandate_id
  where d.id = c.affected_mandate_id or d.person_id = c.person_id;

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
  -- The person the case is about never votes on it. Held until the vote is stored: nobody becomes that person meanwhile.
  perform from council_case where id = i.case_id for share;
  if exists (select from br_affected b join item_voter v on v.item_id = b.item_id and v.participant_id = b.participant_id where b.item_id = i.id and b.own_case) then perform br_refuse('voter_own_case'); end if;
  -- Nor does a member the council named itself, unless it has written down why they may.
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

-- The other way round: nobody becomes the person of a case they have voted on.
create function br_own_case_guard() returns trigger language plpgsql as $$
begin
  if exists (select from br_affected b join item_voter v on v.item_id = b.item_id and v.participant_id = b.participant_id
      join resolution r on r.item_id = b.item_id join agenda_item i on i.id = b.item_id
    where b.own_case and new.id = case tg_table_name when 'council_case' then i.case_id else i.id end) then perform br_refuse('voter_own_case'); end if;
  return null;
end $$;
create trigger case_own_vote after update of person_id on council_case for each row when (new.person_id is distinct from old.person_id) execute function br_own_case_guard();
create trigger item_own_vote after update of case_id on agenda_item for each row when (new.case_id is distinct from old.case_id) execute function br_own_case_guard();

-- F6: the answers of an ordinary dismissal.
create or replace function br_reply_guard() returns trigger language plpgsql as $$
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
    when c.kind in ('dismissal_ordinary', 'dismissal_run_out', 'dismissal_both') then new.kind not in ('refuse', 'dispute_urgency', 'statement') and not (6 = any(new.grounds))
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
