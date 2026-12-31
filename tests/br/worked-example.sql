-- Worked example of design.md section 8, for a database that holds the chassis migrations and 1000 to 1002.
-- psql -v ON_ERROR_STOP=1 -f worked-example.sql ; every line is a check, the last one prints how many passed. All people are invented.
begin;
create or replace function br_today(org uuid) returns date language sql stable as $$ select current_setting('br.today')::date $$;
create temp table passed (what text);
create function pg_temp.ok(what text, good boolean) returns void language plpgsql as $$
begin if good is not true then raise exception 'FAILED: %', what; end if; insert into passed values (what); end $$;
create function pg_temp.refused(what text, rule text, stmt text) returns void language plpgsql as $$
declare c text;
begin
  begin execute stmt; exception when others then get stacked diagnostics c = constraint_name; if c = '' then c := sqlerrm; end if; end;
  if c is null then raise exception 'NOT REFUSED: %', what; end if;
  if c not like rule then raise exception 'FAILED: % (got %, wanted %)', what, c, rule; end if;
  insert into passed values (what);
end $$;
select set_config('br.today', '2027-03-19', true);

insert into organization (id, name) values ('00000000-0000-0000-0000-000000000001', 'Betriebsrat Beispielwerk'), ('00000000-0000-0000-0000-000000000002', 'Anderer Betriebsrat');
select ov_seed_builtin_roles(id) from organization;
create function pg_temp.org() returns uuid language sql as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
insert into council_settings (organization_id, employer_name, establishment, land, over_twenty, hosting_shape, invite_days, rules_adopted_on)
  values (pg_temp.org(), 'Beispielwerk GmbH', 'Werk Nord', 'NW', true, 'council', 3, '2026-05-04');
insert into council_term (id, organization_id, seats, election, minority_gender, minority_min, starts_on, regular_end_on, active)
  values ('00000000-0000-0000-0000-0000000000a1', pg_temp.org(), 7, 'lists', 'f', 2, '2026-05-01', '2030-05-31', true);
create temp table who (name text primary key, list text, place int, gender text, kind text, pid uuid default uuidv7(), mid uuid default uuidv7(), uid uuid default uuidv7());
insert into who (name, list, place, gender, kind) values ('Otto','A',1,'m','member'), ('Lena','A',2,'f','member'), ('Hanno','A',3,'m','member'), ('Paul','A',4,'m','member'),
  ('Emil','A',5,'m','substitute'), ('Frieda','A',6,'f','substitute'), ('Kaethe','B',1,'f','member'), ('Axel','B',2,'m','member'), ('Bodo','C',1,'m','member'), ('Gerd','C',2,'m','substitute'), ('Sina',null,null,null,'sbv');
insert into person (id, organization_id, last_name) select pid, pg_temp.org(), name from who;
insert into app_user (id, organization_id, email, name) select uid, pg_temp.org(), lower(name) || '@example.org', name from who;
insert into person_account (person_id, user_id, organization_id) select pid, uid, pg_temp.org() from who;
insert into mandate (id, organization_id, term_id, person_id, kind, list_label, list_place, gender, starts_on) select mid, pg_temp.org(), '00000000-0000-0000-0000-0000000000a1', pid, kind, list, place, gender, '2026-05-01' from who;
insert into council_office (organization_id, mandate_id, office, starts_on) select pg_temp.org(), mid, case name when 'Otto' then 'chair' else 'deputy' end, '2026-05-01' from who where name in ('Otto', 'Kaethe');
create function pg_temp.m(n text) returns uuid language sql as $$ select mid from who where name = n $$;
create function pg_temp.rights(n text) returns text language sql as $$ select coalesce(string_agg(r.builtin_key, ',' order by r.builtin_key), '') from role_grant g join role r on r.id = g.role_id join who w on w.uid = g.user_id where w.name = n $$;

-- 3. The council
select pg_temp.ok('seven members', (select count(*) = 7 from mandate where kind = 'member'));
select pg_temp.refused('an eighth member', 'mandate_seats', $$update mandate set kind = 'member' where id = pg_temp.m('Gerd')$$);
select pg_temp.refused('second chair', 'office_one_holder', $$insert into council_office (organization_id, mandate_id, office, starts_on) values (pg_temp.org(), pg_temp.m('Lena'), 'chair', '2027-01-01')$$);
select pg_temp.refused('two active terms', 'term_one_active', $$insert into council_term (organization_id, seats, election, starts_on, regular_end_on, active) values (pg_temp.org(), 7, 'persons', '2027-01-01', '2030-05-31', true)$$);
select pg_temp.refused('one place on a list twice', 'mandate_place', $$insert into mandate (organization_id, term_id, person_id, kind, list_label, list_place, starts_on) values (pg_temp.org(), '00000000-0000-0000-0000-0000000000a1', (select pid from who where name = 'Sina'), 'substitute', 'A', 5, '2027-01-01')$$);
select pg_temp.refused('video clause without rules of procedure', 'video_needs_rules', $$update council_settings set video_clause_on = '2026-06-01', rules_adopted_on = null$$);
select pg_temp.ok('rights of chair, member, SBV', pg_temp.rights('Otto') = 'admin,member' and pg_temp.rights('Lena') = 'member' and pg_temp.rights('Sina') = 'guest');
select pg_temp.ok('a substitute has no rights', pg_temp.rights('Emil') = '');

-- 1. Requests of the employer: only facts, no calculated date in the table
insert into number_sequence (organization_id, kind, year, next_value) values (pg_temp.org(), 'resolution', 2027, 16);   -- 2027/013 to 015 come from the list
create temp table c (f text primary key, id uuid default uuidv7());
insert into c (f) values ('F1'), ('F4'), ('F9'), ('P');
insert into council_case (id, organization_id, case_year, case_no, kind, received_on, received_at, received_by, documents)
  select id, pg_temp.org(), 2027, br_next_number(pg_temp.org(), 'case', 2027), case f when 'F4' then 'dismissal_extraordinary' when 'F9' then 'dismissal_unknown' when 'P' then 'transfer' else 'hiring' end,
    case f when 'F1' then date '2027-03-15' when 'F9' then '2027-03-17' else '2027-03-18' end, '10:15', 'chair', 'complete' from c order by f;
update council_case set affected_mandate_id = pg_temp.m('Paul') where id = (select id from c where f = 'P');
create function pg_temp.c(x text) returns uuid language sql as $$ select id from c where f = x $$;
select pg_temp.ok('four numbers in a row', (select array_agg(case_no order by case_no) = array[1,2,3,4] from council_case));
select pg_temp.refused('provisional measure for a dismissal', 'case_only_99', $$update council_case set provisional_on = '2027-03-19' where id = pg_temp.c('F4')$$);
select pg_temp.refused('extension without the day it was agreed', 'case_extension', $$update council_case set extended_to = '2027-03-30', extension_note = 'telefonisch' where id = pg_temp.c('F1')$$);
select pg_temp.refused('chair prevented, deputy received, and yet a later day for the chair', 'case_receipt', $$update council_case set received_by = 'deputy', chair_prevented = true, reached_chair_on = '2027-03-19' where id = pg_temp.c('F1')$$);
select pg_temp.refused('day for the chair without a receiver', 'case_receipt', $$update council_case set received_by = null, reached_chair_on = '2027-03-19' where id = pg_temp.c('F1')$$);
select pg_temp.refused('time without a day of receipt', 'case_receipt', $$update council_case set received_on = null where id = pg_temp.c('F1')$$);
select pg_temp.refused('closed without a calculation', 'case_closed', $$update council_case set closed_on = '2027-03-19', closed_as = 'passed' where id = pg_temp.c('F1')$$);

-- 4. Extra meeting on Monday 22 March, invitation on Friday 19 March
insert into meeting (id, organization_id, term_id, kind, held_on, starts_at, place) values ('00000000-0000-0000-0000-0000000000b1', pg_temp.org(), '00000000-0000-0000-0000-0000000000a1', 'extra', '2027-03-22', '13:00', 'BR-Büro');
create temp table i (n int primary key, id uuid default uuidv7());
insert into i (n) values (1), (2), (3), (4);
create function pg_temp.i(x int) returns uuid language sql as $$ select id from i where n = x $$;
insert into agenda_item (id, organization_id, meeting_id, position, title, goal, case_id)
  select i.id, pg_temp.org(), '00000000-0000-0000-0000-0000000000b1', n, 'Personelle Maßnahme 2027-00' || n, 'resolution', pg_temp.c(case n when 1 then 'F1' when 2 then 'F4' else 'P' end) from i where n < 4;
insert into participant (organization_id, meeting_id, role, mandate_id, invited_at, channel) select pg_temp.org(), '00000000-0000-0000-0000-0000000000b1', 'member', mid, now(), 'email' from who where kind = 'member';
insert into participant (organization_id, meeting_id, role, mandate_id, guest_kind, invited_at, channel) values (pg_temp.org(), '00000000-0000-0000-0000-0000000000b1', 'guest', pg_temp.m('Sina'), 'sbv', now(), 'email');
create function pg_temp.p(n text) returns uuid language sql as $$ select p.id from participant p where p.mandate_id = pg_temp.m(n) and p.meeting_id = '00000000-0000-0000-0000-0000000000b1' $$;
update participant set reply = 'no', reply_reason = 'leave', replied_at = now() where id = pg_temp.p('Hanno');
insert into participant (organization_id, meeting_id, role, mandate_id, stands_for, rule, rule_note, invited_at, channel)
  values (pg_temp.org(), '00000000-0000-0000-0000-0000000000b1', 'stand_in', pg_temp.m('Emil'), pg_temp.p('Hanno'), 'next_on_list', 'Liste A, Platz 5', now(), 'email');
insert into participant (organization_id, meeting_id, role, mandate_id, stands_for, only_item_id, rule, rule_note, invited_at, channel)
  values (pg_temp.org(), '00000000-0000-0000-0000-0000000000b1', 'stand_in', pg_temp.m('Frieda'), pg_temp.p('Paul'), pg_temp.i(3), 'next_on_list', 'Liste A, Platz 6, Platz 5 vertritt schon', now(), 'email');
select pg_temp.refused('second stand-in for the same member', 'participant_one_stand_in', $$insert into participant (organization_id, meeting_id, role, mandate_id, stands_for, rule, rule_note) values (pg_temp.org(), '00000000-0000-0000-0000-0000000000b1', 'stand_in', pg_temp.m('Gerd'), pg_temp.p('Hanno'), 'by_hand', 'Versehen')$$);
select pg_temp.refused('SBV as stand-in with a vote', 'participant_mandate', $$insert into participant (organization_id, meeting_id, role, mandate_id, stands_for, rule, rule_note) values (pg_temp.org(), '00000000-0000-0000-0000-0000000000b1', 'stand_in', pg_temp.m('Sina'), pg_temp.p('Axel'), 'by_hand', 'Versehen')$$);
select pg_temp.refused('substitute entered as a member', 'participant_mandate', $$insert into participant (organization_id, meeting_id, role, mandate_id) values (pg_temp.org(), '00000000-0000-0000-0000-0000000000b1', 'member', pg_temp.m('Gerd'))$$);
update agenda_item set announced_at = now(), proposal_encrypted = 'v1:x';
update meeting set invited_at = now();
select pg_temp.refused('other title after the invitation', 'agenda_frozen', $$update agenda_item set title = 'Einstellung Erna Beispiel' where id = pg_temp.i(1)$$);
select pg_temp.refused('item deleted after the invitation', 'agenda_frozen', $$delete from agenda_item where id = pg_temp.i(1)$$);
select pg_temp.refused('other day after the invitation', 'meeting_invited', $$update meeting set held_on = '2027-03-23'$$);
select pg_temp.refused('invited person removed', 'participant_invited', $$delete from participant where id = pg_temp.p('Lena')$$);
select pg_temp.ok('Emil has access before the meeting', pg_temp.rights('Emil') = 'stand_in' and pg_temp.rights('Gerd') = '');
savepoint declined;
update participant set reply = 'no', reply_reason = 'other', replied_at = now() where id = pg_temp.p('Emil');
insert into participant (organization_id, meeting_id, role, mandate_id, stands_for, rule, rule_note, invited_at, channel) values (pg_temp.org(), '00000000-0000-0000-0000-0000000000b1', 'stand_in', pg_temp.m('Gerd'), pg_temp.p('Hanno'), 'by_hand', 'Emil hat abgesagt', now(), 'by_hand');
do $$ begin if pg_temp.rights('Emil') <> '' or pg_temp.rights('Gerd') <> 'stand_in' then raise exception 'FAILED: access moves on with the stand-in'; end if; end $$;
rollback to declined;
insert into passed values ('Emil declines: his access ends, Gerd can be invited instead');

-- 5. The session
create function pg_temp.vote(item int, y int, n int, a int, extra text default '') returns void language plpgsql as $$
begin insert into resolution (organization_id, meeting_id, item_id, resolution_year, resolution_no, wording_encrypted, votes_yes, votes_no, votes_abstained)
  select pg_temp.org(), meeting_id, id, 2027, br_next_number(pg_temp.org(), 'resolution', 2027), 'v1:x', y, n, a from agenda_item where id = pg_temp.i(item); end $$;
select pg_temp.refused('vote before the day', 'vote_not_open', 'select pg_temp.vote(1, 5, 1, 1)');
select set_config('br.today', '2027-03-22', true);
select pg_temp.refused('vote before the session is opened', 'vote_not_open', 'select pg_temp.vote(1, 5, 1, 1)');
insert into minutes (meeting_id, organization_id, begun_at) values ('00000000-0000-0000-0000-0000000000b1', pg_temp.org(), '13:00');
select pg_temp.refused('nobody is present yet', 'votes_exceed_present', 'select pg_temp.vote(1, 5, 1, 1)');
update participant set present = true, mode = 'room' where mandate_id <> pg_temp.m('Hanno');
update participant set present = false where id = pg_temp.p('Hanno');
insert into item_absence (item_id, participant_id, meeting_id, organization_id, reason) values (pg_temp.i(3), pg_temp.p('Paul'), '00000000-0000-0000-0000-0000000000b1', pg_temp.org(), 'affected');
select pg_temp.ok('seven voters on every item, Frieda only on item 3', (select array_agg(n order by item) = array[7,7,7] from (select i.n as item, count(*)::int as n from item_voter v join i on i.id = v.item_id group by i.n) x)
  and (select array_agg(i.n) = array[3] from item_voter v join i on i.id = v.item_id where v.mandate_id = pg_temp.m('Frieda')) and not exists (select from item_voter where item_id = pg_temp.i(3) and mandate_id = pg_temp.m('Paul')));
savepoint twice;
insert into participant (organization_id, meeting_id, role, mandate_id, stands_for, only_item_id, rule, rule_note, present, mode) values (pg_temp.org(), '00000000-0000-0000-0000-0000000000b1', 'stand_in', pg_temp.m('Emil'), pg_temp.p('Lena'), pg_temp.i(2), 'by_hand', 'Versehen', true, 'room');
insert into item_absence values (pg_temp.i(2), pg_temp.p('Lena'), '00000000-0000-0000-0000-0000000000b1', pg_temp.org(), 'affected');
do $$ begin if (select count(*) from item_voter where item_id = pg_temp.i(2)) <> 6 then raise exception 'FAILED: one person, one vote'; end if; end $$;
rollback to twice;
insert into passed values ('Emil for Hanno and for Lena: still one vote');
select pg_temp.vote(1, 5, 1, 1);
select pg_temp.vote(2, 3, 3, 1);
select pg_temp.vote(2, 4, 3, 0);
select pg_temp.vote(3, 4, 2, 1);
create function pg_temp.r(no int) returns resolution language sql as $$ select r from resolution r where resolution_no = no $$;
select pg_temp.ok('2027/016: 5 to 1 to 1 adopted', (pg_temp.r(16)).adopted and (pg_temp.r(16)).present = 7);
select pg_temp.ok('2027/017: tie of 3 to 3 rejected', not (pg_temp.r(17)).adopted);
select pg_temp.ok('2027/018: 4 to 3 adopted', (pg_temp.r(18)).adopted);
select pg_temp.ok('2027/019: 4 to 2 to 1 adopted', (pg_temp.r(19)).adopted);
select pg_temp.refused('eight votes of seven', 'votes_exceed_present', 'select pg_temp.vote(1, 5, 2, 1)');
select pg_temp.refused('result set by hand', 'NONE', $q$do $x$ begin update resolution set adopted = true where resolution_no = 17; if not (select adopted from resolution where resolution_no = 17) then raise exception 'NONE'; end if; end $x$$q$);
select pg_temp.refused('Lena came late for item 1, but seven voted', 'votes_exceed_present', $$insert into item_absence values (pg_temp.i(1), pg_temp.p('Lena'), '00000000-0000-0000-0000-0000000000b1', pg_temp.org(), 'late')$$);
select pg_temp.refused('resolution deleted', 'resolution_stays', 'delete from resolution where resolution_no = 17');
-- Axel leaves; item 4 was not announced
insert into agenda_item (id, organization_id, meeting_id, position, title, goal) values (pg_temp.i(4), pg_temp.org(), '00000000-0000-0000-0000-0000000000b1', 4, 'Sommerfest', 'resolution');
insert into item_absence values (pg_temp.i(4), pg_temp.p('Axel'), '00000000-0000-0000-0000-0000000000b1', pg_temp.org(), 'left');
select pg_temp.refused('late item without a vote to deal with it', 'item_not_announced', 'select pg_temp.vote(4, 6, 0, 0)');
update agenda_item set admit_yes = 5, admit_present = 6 where id = pg_temp.i(4);
select pg_temp.refused('late item, one against dealing with it', 'item_not_announced', 'select pg_temp.vote(4, 6, 0, 0)');
update agenda_item set admit_yes = 5, admit_present = 5 where id = pg_temp.i(4);
select pg_temp.refused('late item, 5 of 5 asked although six are there', 'item_not_announced', 'select pg_temp.vote(4, 6, 0, 0)');
update agenda_item set admit_yes = 6, admit_present = 6 where id = pg_temp.i(4);
select pg_temp.vote(4, 3, 2, 1);
select pg_temp.ok('2027/020: 3 of 6 present rejected', not (pg_temp.r(20)).adopted and (pg_temp.r(20)).present = 6);
select pg_temp.refused('admission changed after the vote', 'item_voted', $$update agenda_item set admit_yes = 5 where id = pg_temp.i(4)$$);

-- 6. Answer to the employer
create function pg_temp.answer(f text, k text, no int, g smallint[] default '{}') returns void language sql as $$
  insert into case_reply (organization_id, case_id, kind, resolution_id, grounds, reasons_encrypted, written_on) values (pg_temp.org(), pg_temp.c(f), k, (select id from resolution where resolution_no = no), g, 'v1:x', '2027-03-22') $$;
select pg_temp.refused('answer without a resolution', 'reply_resolution', $$select pg_temp.answer('F1', 'refuse', 999, '{3}')$$);
select pg_temp.refused('answer from a rejected motion', 'reply_resolution_fits', $$select pg_temp.answer('F4', 'concerns', 17)$$);
select pg_temp.refused('answer from the resolution of another case', 'reply_resolution_fits', $$select pg_temp.answer('F1', 'refuse', 18, '{3}')$$);
select pg_temp.refused('refusal without a ground', 'reply_grounds', $$select pg_temp.answer('F1', 'refuse', 16)$$);
select pg_temp.refused('objection to an extraordinary dismissal', 'reply_kind', $$select pg_temp.answer('F4', 'objection', 18, '{1}')$$);
select pg_temp.answer('F1', 'refuse', 16, '{3}');
savepoint papers;
insert into case_reply (organization_id, case_id, kind, written_on, delivered_on, delivered_to, proof, proof_note) values (pg_temp.org(), pg_temp.c('F1'), 'ask_documents', '2027-03-18', '2027-03-18', 'Personalabteilung', 'receipt_signed', 'Kopie mit Kürzel');
do $$ declare c text; begin begin update council_case set closed_on = '2027-03-22', closed_as = 'answered', calculation = '{}' where id = pg_temp.c('F1'); exception when check_violation then get stacked diagnostics c = constraint_name; end;
  if c is distinct from 'delivery_missing' then raise exception 'FAILED: letter asking for papers closes the case (%)', c; end if; end $$;
rollback to papers;
insert into passed values ('a delivered letter asking for papers answers nothing');
select pg_temp.refused('delivery without proof', 'reply_delivery', $$update case_reply set delivered_on = '2027-03-22', delivered_to = 'Personalabteilung'$$);
select pg_temp.refused('delivery tomorrow', 'delivery_future', $$update case_reply set delivered_on = '2027-03-23', delivered_to = 'Personalabteilung', proof = 'receipt_signed', proof_note = 'Kopie mit Kürzel'$$);
update case_reply set delivered_on = '2027-03-22', delivered_at = '15:40', delivered_to = 'Personalabteilung', proof = 'receipt_signed', proof_note = 'Kopie mit Kürzel';
select pg_temp.refused('delivery changed later', 'reply_delivered', $$update case_reply set delivered_on = '2027-03-21'$$);
select pg_temp.refused('receipt moved behind the delivery', 'delivery_before_receipt', $$update council_case set received_on = '2027-03-23' where id = pg_temp.c('F1')$$);
select pg_temp.refused('other kind of request behind the letter', 'case_answered', $$update council_case set kind = 'transfer' where id = pg_temp.c('F1')$$);
select pg_temp.refused('vote corrected to a rejection behind the letter', 'resolution_used', $$update resolution set votes_yes = 3, votes_no = 3 where resolution_no = 16$$);

-- 7. Minutes
select pg_temp.refused('signed without a print', 'minutes_signed', $$update minutes set signed_on = '2027-03-22', signer_chair = pg_temp.m('Otto'), signer_second = pg_temp.m('Lena'), original_place = 'Ordner 2027'$$);
update minutes set print_no = 1, print_hash = repeat('a', 64), printed_at = now();
select pg_temp.refused('one person signs twice', 'minutes_signed', $$update minutes set signed_on = '2027-03-22', signer_chair = pg_temp.m('Otto'), signer_second = pg_temp.m('Otto'), original_place = 'Ordner 2027'$$);
update minutes set signed_on = '2027-03-22', signer_chair = pg_temp.m('Otto'), signer_second = pg_temp.m('Lena'), original_place = 'Ordner 2027';
select pg_temp.refused('minutes changed after signing', 'record_signed', $$update minutes set general_encrypted = 'v1:y'$$);
select pg_temp.refused('vote changed after signing', 'record_signed', $$update resolution set votes_yes = 6, votes_no = 0 where resolution_no = 16$$);
select pg_temp.refused('attendance changed after signing', 'record_signed', $$update participant set present = false, mode = null where id = pg_temp.p('Bodo')$$);
select pg_temp.refused('text of an item changed after signing', 'record_signed', $$update agenda_item set result_encrypted = 'v1:y' where id = pg_temp.i(1)$$);
select set_config('ov.scrub', 'on', true);
update agenda_item set proposal_encrypted = null where id = pg_temp.i(1);
select pg_temp.refused('erasure touches only the draft wording', 'record_signed', $$update agenda_item set result_encrypted = 'v1:y', proposal_encrypted = null where id = pg_temp.i(1)$$);
select set_config('ov.scrub', '', true);
insert into minutes_note (organization_id, meeting_id, kind, raised_by, raised_on, text_encrypted) values (pg_temp.org(), '00000000-0000-0000-0000-0000000000b1', 'objection', 'Bodo', '2027-03-22', 'v1:x');
select pg_temp.refused('objection deleted', '%append-only%', 'delete from minutes_note');

-- 8. Suspension
select set_config('br.today', '2027-03-30', true);
select pg_temp.refused('request eight days after the vote', 'suspension_day', $$update resolution set suspended_by = 'sbv', suspended_on = '2027-03-30' where resolution_no = 16$$);
select pg_temp.refused('a rejected motion cannot rest', 'resolution_suspended', $$update resolution set suspended_by = 'sbv', suspended_on = '2027-03-23' where resolution_no = 17$$);
update resolution set suspended_by = 'sbv', suspended_on = '2027-03-23' where resolution_no = 16;
select pg_temp.ok('suspended after signing, the votes stay', (pg_temp.r(16)).suspended_on = '2027-03-23' and (pg_temp.r(16)).adopted);

-- 9. Rights end by themselves
select pg_temp.ok('Emil has no access the day after', pg_temp.rights('Emil') = '' and pg_temp.rights('Frieda') = '');
update mandate set ends_on = '2027-03-31', end_reason = 'Ausgeschieden' where id = pg_temp.m('Bodo');
update mandate set ends_on = '2027-03-31', end_reason = 'Rückt nach' where id = pg_temp.m('Gerd');
insert into mandate (organization_id, term_id, person_id, kind, list_label, list_place, gender, starts_on) select pg_temp.org(), '00000000-0000-0000-0000-0000000000a1', pid, 'member', list, place, gender, '2027-04-01' from who where name = 'Gerd';
select pg_temp.ok('31 March: Bodo is a member, Gerd not yet', (select set_config('br.today', '2027-03-31', true)) is not null);
select pg_temp.ok('31 March rights', pg_temp.rights('Bodo') = 'member' and pg_temp.rights('Gerd') = '');
select set_config('br.today', '2027-04-01', true);
select pg_temp.ok('1 April rights', pg_temp.rights('Bodo') = '' and pg_temp.rights('Gerd') = 'member');
select pg_temp.refused('a right given by hand', '%', $$insert into role_grant (organization_id, user_id, role_id) select pg_temp.org(), uid, (select id from role where builtin_key = 'admin' limit 1) from who where name = 'Emil'$$);

-- 2. Majorities (seven seats), one meeting per row
create function pg_temp.outcome(here int, maj text, y int, n int, a int, jp int default 0, jy int default 0, jn int default 0) returns text language plpgsql as $$
declare g uuid := uuidv7(); it uuid := uuidv7(); res boolean; c text;
begin
  insert into meeting (id, organization_id, term_id, held_on, starts_at, place) values (g, pg_temp.org(), '00000000-0000-0000-0000-0000000000a1', '2027-03-30', '10:00', 'BR-Büro');
  insert into agenda_item (id, organization_id, meeting_id, position, title, goal, majority, jav_votes, announced_at) values (it, pg_temp.org(), g, 1, 'Probe', 'resolution', maj, jp > 0, now());
  insert into participant (organization_id, meeting_id, role, mandate_id, present, mode) select pg_temp.org(), g, 'member', mid, true, 'room' from (select mid from who where kind = 'member' order by name limit here) x;
  insert into participant (organization_id, meeting_id, role, guest_kind, guest_name, present, mode) select pg_temp.org(), g, 'guest', 'jav', 'JAV ' || x, true, 'room' from generate_series(1, jp) x;
  insert into minutes (meeting_id, organization_id) values (g, pg_temp.org());
  begin
    insert into resolution (organization_id, meeting_id, item_id, resolution_year, resolution_no, wording_encrypted, votes_yes, votes_no, votes_abstained, jav_present, jav_yes, jav_no)
      values (pg_temp.org(), g, it, 2027, br_next_number(pg_temp.org(), 'resolution', 2027), 'v1:x', y, n, a, jp, jy, jn) returning adopted into res;
  exception when check_violation then get stacked diagnostics c = constraint_name; return c; end;
  return case when res then 'adopted' else 'rejected' end;
end $$;
select pg_temp.ok(format('%s present, %s, %s:%s:%s, JAV %s of %s = %s', h, maj, y, n, a, jy, jp, want), pg_temp.outcome(h, maj, y, n, a, jp, jy, jn) = want) from (values
  (7, 'simple', 4, 3, 0, 0, 0, 0, 'adopted'), (7, 'simple', 3, 3, 1, 0, 0, 0, 'rejected'), (7, 'simple', 3, 0, 4, 0, 0, 0, 'rejected'),
  (4, 'simple', 3, 1, 0, 0, 0, 0, 'adopted'), (4, 'simple', 2, 1, 1, 0, 0, 0, 'rejected'), (4, 'simple', 3, 0, 0, 0, 0, 0, 'no_quorum'), (3, 'simple', 3, 0, 0, 0, 0, 0, 'no_quorum'),
  (5, 'simple', 3, 1, 0, 0, 0, 0, 'adopted'), (6, 'simple', 3, 1, 0, 0, 0, 0, 'rejected'),
  (4, 'all_members', 4, 0, 0, 0, 0, 0, 'adopted'), (4, 'all_members', 3, 0, 1, 0, 0, 0, 'rejected'),
  (7, 'three_quarters', 6, 1, 0, 0, 0, 0, 'adopted'), (7, 'three_quarters', 5, 2, 0, 0, 0, 0, 'rejected'),
  (7, 'simple', 3, 3, 1, 3, 3, 0, 'adopted'), (7, 'simple', 3, 3, 1, 3, 1, 2, 'rejected')) t(h, maj, y, n, a, jp, jy, jn, want);

-- 11. Answers of the other kinds, one meeting on 30 March: dismissal of a council member, statement for an authority, dismissal of both kinds; second vote on F1
insert into c (f) values ('Q1'), ('Q2'), ('Q3');
insert into council_case (id, organization_id, case_year, case_no, kind, received_on, received_by, documents, due_on, due_set_by)
  select id, pg_temp.org(), 2027, br_next_number(pg_temp.org(), 'case', 2027), case f when 'Q1' then 'protected_person' when 'Q2' then 'other' else 'dismissal_both' end, '2027-03-29', 'chair', 'complete',
    case f when 'Q2' then date '2027-04-12' end, case f when 'Q2' then 'Agentur für Arbeit' end from c where f like 'Q_' order by f;
insert into meeting (id, organization_id, term_id, held_on, starts_at, place) values ('00000000-0000-0000-0000-0000000000b3', pg_temp.org(), '00000000-0000-0000-0000-0000000000a1', '2027-03-30', '14:00', 'BR-Büro');
insert into i (n) values (11), (12), (13), (14);
insert into agenda_item (id, organization_id, meeting_id, position, title, goal, case_id, announced_at) select id, pg_temp.org(), '00000000-0000-0000-0000-0000000000b3', n, 'Punkt ' || n, 'resolution', pg_temp.c(case n when 14 then 'F1' else 'Q' || n - 10 end), now() from i where n > 10;
insert into participant (organization_id, meeting_id, role, mandate_id, present, mode) select pg_temp.org(), '00000000-0000-0000-0000-0000000000b3', 'member', mid, true, 'room' from who where kind = 'member';
insert into minutes (meeting_id, organization_id) values ('00000000-0000-0000-0000-0000000000b3', pg_temp.org());
create function pg_temp.vote2(item int, no int, old uuid default null) returns void language sql as $$
  insert into resolution (organization_id, meeting_id, item_id, resolution_year, resolution_no, wording_encrypted, votes_yes, votes_no, votes_abstained, confirms_id)
  select pg_temp.org(), meeting_id, id, 2027, no, 'v1:x', case when old is null then 7 else 2 end, case when old is null then 0 else 5 end, 0, old from agenda_item where id = pg_temp.i(item) $$;
select pg_temp.vote2(11, 911), pg_temp.vote2(12, 912), pg_temp.vote2(13, 913), pg_temp.vote2(14, 914, (pg_temp.r(16)).id);
select pg_temp.refused('new letter from the resolution the second vote rejected', 'resolution_replaced', $$select pg_temp.answer('F1', 'refuse', 16, '{3}')$$);
select pg_temp.answer('Q1', 'refuse', 911);
select pg_temp.refused('ground of § 99 on a refusal under § 103', 'reply_grounds', $$select pg_temp.answer('Q1', 'refuse', 911, '{3}')$$);
select pg_temp.answer('Q2', 'statement', 912);
update case_reply set addressed_to = 'Agentur für Arbeit' where kind = 'statement';
select pg_temp.refused('refusal addressed to an authority', 'reply_addressee', $$update case_reply set addressed_to = 'Agentur für Arbeit' where kind = 'refuse' and delivered_on is null$$);
select pg_temp.refused('objection against both dismissals at once', 'reply_covers', $$select pg_temp.answer('Q3', 'objection', 913, '{3}')$$);
insert into case_reply (organization_id, case_id, kind, covers, resolution_id, reasons_encrypted, written_on, delivered_on, delivered_to, proof, proof_note)
  values (pg_temp.org(), pg_temp.c('Q3'), 'concerns', 'three_days', (pg_temp.r(913)).id, 'v1:x', '2027-03-30', '2027-03-30', 'Personalabteilung', 'receipt_signed', 'Kopie mit Kürzel');
select pg_temp.refused('one of two periods answered', 'delivery_missing', $$update council_case set closed_on = '2027-04-01', closed_as = 'answered', calculation = '{}' where id = pg_temp.c('Q3')$$);
insert into case_reply (organization_id, case_id, kind, covers, grounds, resolution_id, reasons_encrypted, written_on, delivered_on, delivered_to, proof, proof_note)
  values (pg_temp.org(), pg_temp.c('Q3'), 'objection', 'week', '{3}', (pg_temp.r(913)).id, 'v1:x', '2027-03-30', '2027-04-01', 'Personalabteilung', 'receipt_signed', 'Kopie mit Kürzel');
update council_case set closed_on = '2027-04-01', closed_as = 'answered', calculation = '{}' where id = pg_temp.c('Q3');
select pg_temp.ok('both periods answered: closed', (select closed_as = 'answered' from council_case where id = pg_temp.c('Q3')));

-- 10. Erasure and foreign organisations
update council_case set closed_on = '2027-03-22', closed_as = 'answered', calculation = '{}' where id = pg_temp.c('F1');
select pg_temp.refused('new answer to a closed case', 'case_closed', $$select pg_temp.answer('F1', 'consent', 16)$$);
select pg_temp.refused('erased although a department is left', 'case_erased', $$update council_case set erased_at = now(), department = 'Lager' where id = pg_temp.c('F1')$$);
update council_case set closed_on = '2027-03-23', closed_as = 'passed', closed_reason = 'Frau Beispiel war schon da', calculation = '{}' where id = pg_temp.c('F4');
select pg_temp.refused('erased although the reason for closing still names somebody', 'case_erased', $$update council_case set erased_at = now() where id = pg_temp.c('F4')$$);
update council_case set erased_at = now(), closed_reason = 'entfernt' where id = pg_temp.c('F4');
insert into meeting (id, organization_id, term_id, held_on, starts_at, place) values ('00000000-0000-0000-0000-0000000000b2', pg_temp.org(), '00000000-0000-0000-0000-0000000000a1', '2027-04-06', '10:00', 'BR-Büro');
insert into council_case (id, organization_id, case_year, case_no, kind) values ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000002', 2027, 1, 'hiring');
select pg_temp.refused('case of another council on the agenda', '%case_id%', $$insert into agenda_item (organization_id, meeting_id, position, title, goal, case_id) values (pg_temp.org(), '00000000-0000-0000-0000-0000000000b2', 1, 'Fremd', 'resolution', '00000000-0000-0000-0000-0000000000c2')$$);
select pg_temp.refused('member of another council invited', '%_fkey', $$insert into participant (organization_id, meeting_id, role, mandate_id) values ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000b2', 'member', pg_temp.m('Otto'))$$);
select count(*) || ' checks passed' as result from passed;
rollback;
