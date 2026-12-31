#!/usr/bin/env bash
# Races of the worked example with several connections. Needs a throw-away database with the chassis migrations and 1000 to 1002; it leaves its rows there.
U=${1:?URL of a throw-away database}
q(){ psql $U -q -At -v ON_ERROR_STOP=1 "$@"; }
O="'00000000-0000-0000-0000-0000000000f1'"
q <<S
insert into organization (id,name) values ($O,'Race'); select ov_seed_builtin_roles($O);
insert into council_term (id,organization_id,seats,election,starts_on,regular_end_on,active) values ($O,$O,3,'persons',current_date-100,current_date+900,true);
insert into person (id,organization_id,last_name) select ('00000000-0000-0000-0000-0000000001f'||g)::uuid,$O,'P'||g from generate_series(1,5) g;
insert into mandate (id,organization_id,term_id,person_id,kind,starts_on) select ('00000000-0000-0000-0000-0000000001f'||g)::uuid,$O,$O,('00000000-0000-0000-0000-0000000001f'||g)::uuid,'member',current_date-100 from generate_series(1,2) g;
S
echo "two people into the last seat"; for g in 3 4; do q -c "begin; insert into mandate (organization_id,term_id,person_id,kind,starts_on) values ($O,$O,'00000000-0000-0000-0000-0000000001f$g','member',current_date); select pg_sleep(0.5); commit" 2>&1 | grep -o 'more members.*' & done; wait; q -c "select count(*) from mandate where organization_id=$O and kind='member'"
q <<S
insert into meeting (id,organization_id,term_id,held_on,starts_at,place) values ($O,$O,$O,current_date,'10:00','x');
insert into agenda_item (id,organization_id,meeting_id,position,title,goal,announced_at) values ($O,$O,$O,1,'xx','resolution',now());
insert into participant (organization_id,meeting_id,role,mandate_id,present,mode) select $O,$O,'member',id,true,'room' from mandate where organization_id=$O;
insert into minutes (meeting_id,organization_id,print_hash) values ($O,$O,repeat('a',64));
S
echo "sign while a vote is being recorded"
q -c "begin; insert into resolution (organization_id,meeting_id,item_id,resolution_year,resolution_no,wording_encrypted,votes_yes,votes_no,votes_abstained) values ($O,$O,$O,2027,1,'x',2,1,0); select pg_sleep(1); commit" >/dev/null &
sleep 0.3; time q -c "update minutes set signed_on=current_date, signer_chair='00000000-0000-0000-0000-0000000001f1', signer_second='00000000-0000-0000-0000-0000000001f2', original_place='xx' where meeting_id=$O"; wait
q -c "insert into resolution (organization_id,meeting_id,item_id,resolution_year,resolution_no,wording_encrypted,votes_yes,votes_no,votes_abstained) values ($O,$O,$O,2027,2,'x',2,1,0)" 2>&1 | head -1
echo "two answers for numbers at once"; for g in 1 2 3; do q -c "select br_next_number($O,'case',2027)" & done; wait
