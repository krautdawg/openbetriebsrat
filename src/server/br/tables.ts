import type { ColumnType, Generated } from 'kysely';
import type { AbsenceReason, AttachmentKind, CaseKind, ClosedAs, Covers, DocumentsState, Election, Gender, Goal, GuestKind, HostingShape, ImportLayout, ImportStatus, ItemAbsenceReason, Land, Majority, MandateKind, MeetingKind, MinutesNoteKind, Office, ParticipantRole, Proof, Receiver, ReplyKind, ReplyReason, StandInRule } from '../../shared/br/common.ts';

// Tables of the migrations 1000 to 1002. Opt<…> and Generated<…> mark columns that may be left out on insert; jsonb goes in as a string.
type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;
type Opt<T> = Generated<T | null>;
type Json<T> = ColumnType<T, string | undefined, string>;

export interface CouncilSettingsTable {
  organization_id: string;
  employer_name: string;
  establishment: string;
  land: Land;
  local_holidays: Generated<string[]>;
  over_twenty: boolean;
  hosting_shape: HostingShape;
  office_closes_at: Generated<string>;
  invite_days: Opt<number>;
  rules_adopted_on: Opt<string>;
  video_clause_on: Opt<string>;
  factor_for_cases: Generated<boolean>;
  agents_enabled_at: Opt<Date>;
  agents_enabled_by: Opt<string>;
  agents_resolution_on: Opt<string>;
  updated_at: Timestamp;
}

export interface PersonAccountTable {
  person_id: string;
  user_id: string;
  organization_id: string;
  created_at: Timestamp;
}

export interface CouncilTermTable {
  id: Generated<string>;
  organization_id: string;
  seats: number;
  reduced_to: Opt<number>;
  reduced_reason: Opt<string>;
  election: Election;
  minority_gender: Opt<'f' | 'm'>;
  minority_min: Opt<number>;
  starts_on: string;
  regular_end_on: string;
  ended_on: Opt<string>;
  active: Generated<boolean>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface MandateTable {
  id: Generated<string>;
  organization_id: string;
  term_id: string;
  person_id: string;
  kind: MandateKind;
  list_label: Opt<string>;
  list_place: Opt<number>;
  votes: Opt<number>;
  gender: Opt<Gender>;
  starts_on: string;
  ends_on: Opt<string>;
  end_reason: Opt<string>;
  allowed_on: Opt<string>;
  cases_allowed_on: Opt<string>;
  import_id: Opt<string>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface CouncilOfficeTable {
  id: Generated<string>;
  organization_id: string;
  mandate_id: string;
  office: Office;
  starts_on: string;
  ends_on: Opt<string>;
  created_at: Timestamp;
}

export interface AbsenceTable {
  id: Generated<string>;
  organization_id: string;
  mandate_id: string;
  starts_on: string;
  ends_on: string;
  reason: AbsenceReason;
  created_by: Opt<string>;
  created_at: Timestamp;
}

export interface CouncilCaseTable {
  id: Generated<string>;
  organization_id: string;
  case_year: number;
  case_no: number;
  kind: CaseKind;
  person_id: Opt<string>;
  affected_mandate_id: Opt<string>;
  department: Opt<string>;
  effective_on: Opt<string>;
  received_on: Opt<string>;
  received_at: Opt<string>;
  received_by: Opt<Receiver>;
  chair_prevented: Opt<boolean>;
  receiver_entitled: Opt<boolean>;
  reached_chair_on: Opt<string>;
  documents: Generated<DocumentsState>;
  documents_note_encrypted: Opt<string>;
  completed_on: Opt<string>;
  provisional_on: Opt<string>;
  extended_to: Opt<string>;
  extended_on: Opt<string>;
  extension_note: Opt<string>;
  due_on: Opt<string>;
  due_set_by: Opt<string>;
  responsible_mandate_id: Opt<string>;
  note_encrypted: Opt<string>;
  closed_on: Opt<string>;
  closed_as: Opt<ClosedAs>;
  closed_reason: Opt<string>;
  calculation: ColumnType<unknown, string | null | undefined, string | null>;
  dismissed_on: Opt<string>;
  hold_reason: Opt<string>;
  review_on: Opt<string>;
  erased_at: Opt<Date>;
  import_id: Opt<string>;
  created_by: Opt<string>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface MeetingTable {
  id: Generated<string>;
  organization_id: string;
  term_id: string;
  kind: Generated<MeetingKind>;
  held_on: string;
  starts_at: string;
  place: string;
  remote_allowed: Generated<boolean>;
  remote_until: Opt<string>;
  remote_objections: Generated<number>;
  employer_told_on: Opt<string>;
  invited_at: Opt<Date>;
  cancelled_at: Opt<Date>;
  cancel_reason: Opt<string>;
  via_agent: Generated<boolean>;
  adopted_at: Opt<Date>;
  created_by: Opt<string>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface AgendaItemTable {
  id: Generated<string>;
  organization_id: string;
  meeting_id: string;
  position: number;
  title: string;
  goal: Goal;
  majority: Generated<Majority>;
  case_id: Opt<string>;
  proposal_encrypted: Opt<string>;
  jav_votes: Generated<boolean>;
  announced_at: Opt<Date>;
  announced_late: Generated<boolean>;
  affected_note_encrypted: Opt<string>;
  admit_yes: Opt<number>;
  admit_present: Opt<number>;
  dropped_at: Opt<Date>;
  result_encrypted: Opt<string>;
  via_agent: Generated<boolean>;
  adopted_at: Opt<Date>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface ParticipantTable {
  id: Generated<string>;
  organization_id: string;
  meeting_id: string;
  role: ParticipantRole;
  mandate_id: Opt<string>;
  guest_name: Opt<string>;
  guest_kind: Opt<GuestKind>;
  stands_for: Opt<string>;
  only_item_id: Opt<string>;
  rule: Opt<StandInRule>;
  rule_note: Opt<string>;
  decided_by: Opt<string>;
  invited_at: Opt<Date>;
  channel: Opt<'email' | 'by_hand'>;
  mail_failed: Generated<boolean>;
  opened_at: Opt<Date>;
  reply: Opt<'yes' | 'no'>;
  reply_reason: Opt<ReplyReason>;
  replied_at: Opt<Date>;
  present: Opt<boolean>;
  gone: Generated<boolean>;
  mode: Opt<'room' | 'remote'>;
  confirmation: Opt<string>;
  confirmed_at: Opt<Date>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface ItemAbsenceTable {
  item_id: string;
  participant_id: string;
  meeting_id: string;
  organization_id: string;
  reason: ItemAbsenceReason;
}

export interface ResolutionTable {
  id: Generated<string>;
  organization_id: string;
  meeting_id: string;
  item_id: string;
  resolution_year: number;
  resolution_no: number;
  wording_encrypted: string;
  votes_yes: number;
  votes_no: number;
  votes_abstained: number;
  jav_present: Generated<number>;
  jav_yes: Generated<number>;
  jav_no: Generated<number>;
  jav_abstained: Generated<number>;
  present: Generated<number>;
  base: Generated<number>;
  majority: Generated<Majority>;
  adopted: Generated<boolean>;
  confirms_id: Opt<string>;
  rest_agreed: Generated<boolean>;
  suspended_by: Opt<'sbv' | 'jav'>;
  suspended_on: Opt<string>;
  created_by: Opt<string>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface MinutesTable {
  meeting_id: string;
  organization_id: string;
  begun_at: Opt<string>;
  ended_at: Opt<string>;
  leader_mandate_id: Opt<string>;
  writer_mandate_id: Opt<string>;
  general_encrypted: Opt<string>;
  print_no: Generated<number>;
  print_hash: Opt<string>;
  printed_at: Opt<Date>;
  signed_on: Opt<string>;
  signer_chair: Opt<string>;
  signer_second: Opt<string>;
  original_place: Opt<string>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface MinutesNoteTable {
  id: Generated<string>;
  organization_id: string;
  meeting_id: string;
  kind: MinutesNoteKind;
  raised_by: string;
  raised_on: string;
  text_encrypted: string;
  created_by: Opt<string>;
  created_at: Timestamp;
}

export interface CaseReplyTable {
  id: Generated<string>;
  organization_id: string;
  case_id: string;
  kind: ReplyKind;
  covers: Generated<Covers>;
  addressed_to: Opt<string>;
  resolution_id: Opt<string>;
  grounds: Generated<number[]>;
  reasons_encrypted: Opt<string>;
  written_on: string;
  delivered_on: Opt<string>;
  delivered_at: Opt<string>;
  delivered_to: Opt<string>;
  proof: Opt<Proof>;
  proof_note: Opt<string>;
  voided_at: Opt<Date>;
  voided_reason: Opt<string>;
  erased_at: Opt<Date>;
  import_id: Opt<string>;
  created_by: Opt<string>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface AttachmentTable {
  file_id: string;
  organization_id: string;
  case_id: Opt<string>;
  reply_id: Opt<string>;
  item_id: Opt<string>;
  meeting_id: Opt<string>;
  kind: AttachmentKind;
  employer_secret: Generated<boolean>;
  for_guests: Generated<boolean>;
  created_at: Timestamp;
}

export interface ReminderSentTable {
  organization_id: string;
  user_id: string;
  case_id: string;
  stage: 'new' | 'soon' | 'target' | 'last_day' | 'passed';
  period: string;
  sent_at: Timestamp;
}

export interface ImportRunTable {
  id: Generated<string>;
  organization_id: string;
  layout: ImportLayout;
  file_name: string;
  status: Generated<ImportStatus>;
  rows_encrypted: Opt<string>;
  mapping: Json<Record<string, unknown>>;
  counts: Json<Record<string, unknown>>;
  person_ids: Generated<string[]>;
  created_by: Opt<string>;
  created_at: Timestamp;
  committed_at: Opt<Date>;
  updated_at: Timestamp;
}

export interface OldResolutionTable {
  id: Generated<string>;
  organization_id: string;
  import_id: string;
  number: Opt<string>;
  held_on: Opt<string>;
  topic: Opt<string>;
  wording_encrypted: string;
  votes_text: Opt<string>;
  result_text: Opt<string>;
  created_at: Timestamp;
}

/** View of the people who can vote on an item. */
export interface ItemVoterView {
  item_id: string;
  organization_id: string;
  participant_id: string;
  mandate_id: string;
  mode: 'room' | 'remote' | null;
}

export interface BrTables {
  council_settings: CouncilSettingsTable;
  person_account: PersonAccountTable;
  council_term: CouncilTermTable;
  mandate: MandateTable;
  council_office: CouncilOfficeTable;
  absence: AbsenceTable;
  council_case: CouncilCaseTable;
  meeting: MeetingTable;
  agenda_item: AgendaItemTable;
  participant: ParticipantTable;
  item_absence: ItemAbsenceTable;
  resolution: ResolutionTable;
  minutes: MinutesTable;
  minutes_note: MinutesNoteTable;
  case_reply: CaseReplyTable;
  attachment: AttachmentTable;
  reminder_sent: ReminderSentTable;
  import_run: ImportRunTable;
  old_resolution: OldResolutionTable;
  item_voter: ItemVoterView;
}
