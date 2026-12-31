import { Problem } from '../http/problem.ts';

/**
 * Refusals of the constraints and triggers in the migrations 1000 to 1004 as problem documents; the error handler asks
 * here for every named constraint. Routes check first and explain better, this is the net below. Type = constraint with
 * hyphens. The foreign keys and resolution_stays, import_state, attachment_owner, case_no_key and resolution_no_key are
 * not here: they guard against programming errors.
 */
type Refusal = readonly [status: number, title: string, detail?: string];
const DATES = 'Die Tage passen nicht zusammen.';
const COVERED = 'Für diese Tage gibt es schon einen anderen Eintrag.';
const INCOMPLETE = 'Diese Angaben passen nicht zusammen.';
const INVITED = 'Die Einladung ist schon verschickt.';
const DRAFT = 'Das ist noch der Entwurf eines Agenten.';
const DRAFT_HOW = 'Übernimm ihn zuerst.';
export const REFUSALS = {
  // Council
  mandate_seats: [409, 'An einem dieser Tage sind alle Sitze besetzt.', 'Beende zuerst ein anderes Mandat.'],
  mandate_once: [409, COVERED, 'Diese Person hat in dieser Zeit schon ein Mandat.'],
  mandate_place: [409, COVERED, 'Diesen Listenplatz hat in dieser Zeit schon jemand.'],
  office_one_holder: [409, COVERED, 'Dieses Amt hat in dieser Zeit schon jemand.'],
  office_one_per_person: [409, COVERED, 'Diese Person hat in dieser Zeit schon ein Amt.'],
  absence_overlap: [409, COVERED, 'Für diese Person ist in dieser Zeit schon eine Abwesenheit eingetragen.'],
  term_one_active: [409, COVERED, 'In dieser Zeit läuft schon eine Amtszeit.'],
  term_dates: [422, DATES, 'Die Amtszeit endet nach ihrem Beginn.'],
  mandate_dates: [422, DATES, 'Das Mandat endet frühestens an dem Tag, an dem es beginnt.'],
  office_dates: [422, DATES, 'Das Amt endet frühestens an dem Tag, an dem es beginnt.'],
  absence_dates: [422, DATES, 'Die Abwesenheit endet frühestens an dem Tag, an dem sie beginnt.'],
  term_minority: [422, INCOMPLETE, 'Zum Geschlecht in der Minderheit gehört die Zahl der Mindestsitze.'],
  term_reduced: [422, INCOMPLETE, 'Eine kleinere Zahl von Mitgliedern braucht einen Grund und liegt unter der Zahl der Sitze.'],
  mandate_office: [422, INCOMPLETE, 'Nur das Büro braucht den Tag des Beschlusses, und das Büro braucht ihn immer.'],
  video_needs_rules: [422, 'Die Regel zu Videositzungen steht in der Geschäftsordnung.', 'Trag zuerst ein, wann Ihr die Geschäftsordnung beschlossen habt.'],
  agents_complete: [422, INCOMPLETE],
  // Cases
  case_receipt: [422, 'Die Angaben zum Eingang passen nicht zusammen.', 'Uhrzeit, Kenntnis des Vorsitzes und nachgereichte Unterlagen brauchen den Tag des Eingangs und liegen nicht davor.'],
  case_only_99: [422, 'Eine vorläufige Maßnahme gibt es nur bei § 99 BetrVG.'],
  case_extension: [422, 'Zur Verlängerung gehören der neue letzte Tag, der Tag der Absprache und ihr Nachweis.', 'Eine andere Anfrage hat keine Frist, die sich verlängern lässt.'],
  case_due: [422, 'Einen eigenen letzten Tag gibt es nur bei anderen Anfragen.', 'Trag dazu ein, wer ihn gesetzt hat.'],
  case_answered: [409, 'Auf diese Art von Anfrage gibt es schon eine Antwort.', 'Erklär sie zuerst für ungültig.'],
  delivery_missing: [409, 'Es ist noch keine Antwort angekommen.', 'Als beantwortet schließt Du den Vorgang erst, wenn jede Frist eine zugestellte Antwort hat.'],
  case_closed: [409, 'Der Vorgang ist abgeschlossen.', 'Der Vorsitz kann ihn mit einem Grund wieder öffnen.'],
  case_erased: [409, 'Die Angaben zu diesem Vorgang sind gelöscht.', 'Nummer und Tage bleiben, wie sie sind.'],
  // Replies
  reply_kind: [422, 'Diese Antwort gibt es bei dieser Art von Anfrage nicht.'],
  reply_resolution: [409, 'Zu dieser Antwort fehlt ein Beschluss.'],
  reply_resolution_fits: [409, 'Dieser Beschluss passt nicht zu dieser Anfrage.', 'Es braucht einen gefassten Beschluss zu genau diesem Vorgang.'],
  reply_grounds: [422, 'Die Gründe passen nicht zu dieser Antwort.', 'Widerspruch und Verweigerung nennen mindestens einen Grund aus dem Gesetz, andere Antworten keinen.'],
  reply_reasons: [422, 'Die Begründung fehlt.'],
  reply_covers: [422, 'Auf welche der beiden Fristen antwortet dieser Brief?', 'Ein Widerspruch betrifft nur die Wochenfrist.'],
  reply_delivery: [422, 'Zur Zustellung gehören Tag, Person und Nachweis.', 'Bei „anderer Nachweis“ auch eine Notiz.'],
  delivery_future: [422, 'Der Tag der Zustellung liegt in der Zukunft.'],
  delivery_before_receipt: [422, 'Die Zustellung liegt vor dem Eingang der Anfrage.'],
  reply_delivered: [409, 'Eine zugestellte Antwort bleibt, wie sie ist.', 'Du kannst sie mit einem Grund für ungültig erklären.'],
  reply_voided: [422, INCOMPLETE],
  reply_addressee: [422, INCOMPLETE],
  resolution_replaced: [409, 'Nach der Aussetzung habt Ihr neu abgestimmt.', 'Nur aus dem neuen Beschluss entsteht noch ein Brief.'],
  resolution_rests: [409, 'Dieser Beschluss ist ausgesetzt.'],
  resolution_used: [409, 'An dieser Abstimmung hängt schon ein Brief.', 'Erklär den Brief zuerst für ungültig.'],
  // Meetings
  agenda_frozen: [409, INVITED, 'Ergänze einen Punkt als Nachtrag, oder sag die Sitzung ab und kopiere sie.'],
  meeting_invited: [409, INVITED, 'Tag, Uhrzeit und Ort bleiben. Sag die Sitzung ab und kopiere sie.'],
  participant_invited: [409, INVITED, 'Wer eingeladen ist, bleibt in der Liste.'],
  meeting_over: [409, 'Diese Sitzung ist abgesagt oder schon eröffnet.'],
  participant_one_stand_in: [409, 'Hier ist schon jemand als Ersatz geladen.'],
  participant_once: [409, 'Diese Person steht schon in der Liste.'],
  participant_mandate: [409, 'Diese Person hat am Tag der Sitzung kein passendes Mandat.'],
  participant_who: [422, INCOMPLETE],
  participant_reply: [422, INCOMPLETE],
  participant_present: [422, 'Wer da war, war im Raum oder zugeschaltet.', 'Trag eines von beiden ein.'],
  participant_confirmed: [422, 'Eine Bestätigung in Textform gibt nur ab, wer zugeschaltet war.'],
  meeting_remote: [422, 'Zur Teilnahme per Video gehört ein letzter Tag für den Widerspruch.', 'Er liegt nicht nach der Sitzung.'],
  meeting_cancelled: [422, 'Zur Absage gehört ein Grund.'],
  agenda_admitted: [422, INCOMPLETE, 'Nur ein Punkt, der nicht in der Einladung stand, wird in der Sitzung zugelassen.'],
  agenda_jav: [422, 'Stimmt die JAV mit, reicht die einfache Mehrheit.'],
  agenda_position: [422, INCOMPLETE],
  meeting_draft: [409, DRAFT, DRAFT_HOW],
  agenda_draft: [409, DRAFT, DRAFT_HOW],
  // Session and minutes
  vote_not_open: [409, 'Die Sitzung ist noch nicht eröffnet.', 'Eröffne sie an ihrem Tag, dann könnt Ihr abstimmen.'],
  item_not_announced: [409, 'Dieser Punkt stand nicht rechtzeitig in der Einladung.', 'Alle, die bei der Abstimmung da sind, müssen vorher zugestimmt haben, ihn zu behandeln.'],
  item_dropped: [409, 'Dieser Punkt ist von der Tagesordnung genommen.'],
  item_voted: [409, 'Über diesen Punkt habt Ihr schon abgestimmt.'],
  jav_no_vote: [409, 'Bei diesem Punkt stimmt die JAV nicht mit.'],
  jav_not_listed: [409, 'Es sind mehr Mitglieder der JAV angegeben, als bei diesem Punkt da sind.', 'Trag zuerst alle Mitglieder der JAV mit Namen ein: auf der Seite der Sitzung als Gast, danach in der Anwesenheit.'],
  voter_affected: [409, 'Dieser Vorgang betrifft ein Mitglied, das hier mit abstimmen würde.', 'Trag die Person bei diesem Punkt als selbst betroffen ein. Nur wenn der Vorgang sie nicht selbst zum Gegenstand hat, könnt Ihr aufschreiben, warum sie mitstimmt.'],
  voter_own_case: [409, 'Dieser Vorgang betrifft selbst ein Mitglied, das hier mit abstimmen würde.', 'Es berät und stimmt dabei nicht mit; an dieser Stelle kommt das Ersatzmitglied (§ 25 Abs. 1 BetrVG).'],
  confirms_nothing: [409, 'Neu abgestimmt wird nur über einen ausgesetzten Beschluss.'],
  no_quorum: [409, 'Weniger als die Hälfte hat mitgemacht. So kommt kein Beschluss zustande.', 'Sind Mitglieder verhindert und ist kein Ersatzmitglied mehr da, lasst prüfen, ob der Rest des Betriebsrats handeln kann.'],
  votes_exceed_present: [409, 'Es sind mehr Stimmen als Anwesende bei diesem Punkt.'],
  too_many_voters: [409, 'Es sind mehr Stimmberechtigte als Sitze eingetragen.', 'Prüf, für wen der Ersatz da ist.'],
  resolution_suspended: [409, 'Aussetzen lässt sich nur ein gefasster Beschluss.', 'Das geht einmal, für eine Woche.'],
  suspension_day: [409, 'Aussetzen geht nur in der Woche nach der Abstimmung.'],
  resolution_confirms_once: [409, 'Über diesen Beschluss habt Ihr schon neu abgestimmt.'],
  resolution_jav: [422, 'Es sind mehr Stimmen der JAV als anwesende Mitglieder der JAV.'],
  record_signed: [409, 'Die Niederschrift ist unterschrieben.', 'Ergänze eine Einwendung oder einen Nachtrag.'],
  minutes_signed: [409, 'Die Niederschrift unterschreiben zwei verschiedene Personen, und zwar auf dem Ausdruck.', 'Druck sie zuerst aus und trag dann Tag, beide Personen und den Ort des Originals ein.'],
  minutes_day: [409, 'Unterschrieben wird frühestens am Tag der Sitzung und spätestens heute.'],
  minutes_times: [422, INCOMPLETE],
  confirmation_fixed: [409, 'Eine Bestätigung in Textform bleibt, wie sie ist.'],
  attachment_guests: [409, 'Eine Datei mit einem Geheimnis des Arbeitgebers geht nicht an Gäste.'],
} as const satisfies Record<string, Refusal>;
export type RefusalKey = keyof typeof REFUSALS;

/** A route throws the same problem itself where it can name more: `refusal('mandate_seats', 'Alle sieben Sitze …')`. */
export function refusal(key: RefusalKey, detail?: string, extra?: Record<string, unknown>) {
  const [status, title, standard] = REFUSALS[key] as Refusal;
  return new Problem(status, key.replaceAll('_', '-'), title, detail ?? standard, extra);
}

/** The problem for a named constraint, or null when it is none of ours. */
export const refusalOf = (constraint: string | undefined): Problem | null => (constraint && Object.hasOwn(REFUSALS, constraint) ? refusal(constraint as RefusalKey) : null);
