import type { CaseKind, Gender, ImportLayout, MandateKind, Receiver, ReplyKind } from '../../../shared/br/common.ts';
import { KINDS_99 } from '../../../shared/br/common.ts';

/** Fields of each layout with the names their columns carry in the lists of works councils, compared without case, spaces and dots. */
export const LAYOUTS = {
  council: {
    name: ['name', 'nachname', 'familienname', 'mitglied', 'vorundnachname'],
    first_name: ['vorname'],
    kind: ['status', 'funktion', 'mandat', 'art', 'rolle'],
    list_label: ['liste', 'vorschlagsliste', 'wahlvorschlag', 'listenname'],
    list_place: ['platz', 'listenplatz', 'reihenfolge'],
    votes: ['stimmen', 'stimmenzahl', 'stimmzahl'],
    gender: ['geschlecht', 'mw', 'mwd', 'geschl'],
    email: ['email', 'mail', 'emailadresse', 'mailadresse'],
  },
  cases: {
    received_on: ['eingang', 'eingangsdatum', 'eingegangen', 'eingegangenam', 'eingangam', 'erhaltenam'],
    received_at: ['uhrzeit', 'zeit', 'eingangszeit', 'eingangumuhr'],
    kind: ['vorgang', 'art', 'maßnahme', 'massnahme', 'vorgangsart', 'artdermaßnahme', 'anfrage', 'antrag'],
    paragraph: ['§', 'paragraf', 'paragraph', 'rechtsgrundlage', '§betrvg'],
    name: ['name', 'mitarbeiter', 'mitarbeiterin', 'beschäftigte', 'beschäftigter', 'person', 'nachname', 'betroffene', 'arbeitnehmer'],
    first_name: ['vorname'],
    department: ['abteilung', 'bereich', 'team', 'kostenstelle'],
    effective_on: ['geplantzum', 'wirksamzum', 'zum', 'datumdermaßnahme'],
    documents: ['unterlagenkomplett', 'unterlagen', 'unterlagenvollständig', 'vollständig'],
    receiver: ['zuständig', 'empfänger', 'angenommenvon', 'entgegengenommenvon', 'eingangbei'],
    due: ['frist', 'fristende', 'fristbis', 'fristablauf', 'ablauf', 'fristläuftabam'],
    written_on: ['antwortam', 'beantwortetam', 'antwort', 'antwortvom'],
    delivered_on: ['antwortzugegangenam', 'zugangderantwort', 'zugestelltam', 'antwortzugestelltam', 'zugegangenam'],
    note: ['bemerkung', 'bemerkungen', 'notiz', 'hinweis', 'kommentar', 'anmerkung'],
    number: ['nr', 'lfdnr', 'laufendenummer', 'nummer', 'vorgangsnr', 'aktenzeichen'],
  },
  resolutions: {
    number: ['beschlnr', 'beschlussnr', 'beschlussnummer', 'nr', 'nummer', 'lfdnr'],
    held_on: ['sitzung', 'sitzungam', 'sitzungvom', 'datum', 'sitzungsdatum', 'sitzungstag', 'beschlussvom'],
    topic: ['thema', 'betreff', 'gegenstand', 'titel'],
    wording: ['wortlaut', 'beschlusstext', 'beschluss', 'beschlusswortlaut', 'text', 'beschlussfassung'],
    yes: ['ja', 'jastimmen', 'dafür'],
    no: ['nein', 'neinstimmen', 'dagegen'],
    abstained: ['enth', 'enthaltung', 'enthaltungen', 'enthalten'],
    votes: ['stimmen', 'abstimmung', 'stimmenverhältnis', 'abstimmungsergebnis'],
    result: ['ergebnis', 'resultat', 'beschlossen'],
  },
} as const satisfies Record<ImportLayout, Record<string, readonly string[]>>;
type Fields = { [L in ImportLayout]: keyof (typeof LAYOUTS)[L] };
export type Field = Fields[ImportLayout];
export const REQUIRED: Record<ImportLayout, readonly Field[]> = { council: ['name'], cases: [], resolutions: ['wording'] };
export const fieldsOf = (layout: ImportLayout) => Object.keys(LAYOUTS[layout]) as Field[];

/** "Beschl.-Nr." → "beschlnr" */
export const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}§]/gu, '');
export function fieldFor(layout: ImportLayout, column: string): Field | null {
  const name = plain(column);
  return (Object.entries(LAYOUTS[layout]) as [Field, readonly string[]][]).find(([, names]) => names.includes(name))?.[0] ?? null;
}

const KINDS: Record<string, CaseKind> = { einstellung: 'hiring', eingruppierung: 'grading', umgruppierung: 'regrading', höhergruppierung: 'regrading', versetzung: 'transfer' };
/** What the word says and nothing more: null = ask, `dismissal_unknown` = a dismissal without its kind. */
export function kindOf(word: string, paragraph: string): CaseKind | null {
  const w = plain(word);
  if (KINDS[w]) return KINDS[w];
  if (!w.includes('kündigung') || w.includes('änderung')) return null;
  if (/103/.test(paragraph)) return 'protected_person';
  const extra = w.includes('außerordentlich') || w.includes('ausserordentlich') || w.includes('fristlos');
  const ordinary = /ordentlich/.test(w.replace(/(außer|ausser)ordentlich/g, '')) || w.includes('fristgerecht');
  if (extra && w.includes('auslauf')) return null; // one week or three days: only the letter says which
  return extra && ordinary ? 'dismissal_both' : extra ? 'dismissal_extraordinary' : ordinary ? 'dismissal_ordinary' : 'dismissal_unknown';
}
/** Whether the paragraph in the list is the one of this kind. */
export const paragraphFits = (kind: CaseKind, paragraph: string) =>
  !/\d/.test(paragraph) || kind === 'other' || new RegExp(`(^|\\D)${kind === 'protected_person' ? 103 : (KINDS_99 as readonly string[]).includes(kind) ? 99 : 102}(\\D|$)`).test(paragraph);
/** Only the two offices; "PersA" sent the request, nobody knows from it who took it. */
export function receiverOf(word: string): Receiver | null {
  const w = plain(word);
  if (/^(brv|betriebsratsvorsitz\w*|vorsitz\w*)$/.test(w)) return 'chair';
  return /^(stellv\w*|stv\w*|brvstellv\w*|stellvbrv|stvbrv|brvstv)$/.test(w) ? 'deputy' : null;
}
export const yesNo = (word: string) => (/^(ja|j|x|ok|vollständig|komplett)$/.test(plain(word)) ? true : /^(nein|n|unvollständig)$/.test(plain(word)) ? false : null);
export function mandateOf(word: string): MandateKind | null {
  const w = plain(word);
  if (/^(mitglied|ordentlichesmitglied|vorsitz\w*|brv|stellv\w*)$/.test(w)) return 'member';
  if (/^(ersatz|ersatzmitglied|nachrücker\w*)$/.test(w)) return 'substitute';
  return w === 'sbv' ? 'sbv' : w === 'jav' ? 'jav' : null;
}
export function genderOf(word: string): Gender | null {
  const w = plain(word);
  return /^(m|männlich|mann|herr)$/.test(w) ? 'm' : /^(w|f|weiblich|frau)$/.test(w) ? 'f' : /^(d|x|divers)$/.test(w) ? 'x' : null;
}

/** Answers the database accepts for a kind of case (reply_kind in migration 1001), without the urgency that no list holds. */
export function repliesFor(kind: CaseKind): ReplyKind[] {
  if (kind === 'dismissal_unknown') return ['concerns', 'ask_documents'];
  if (kind === 'dismissal_ordinary' || kind === 'dismissal_run_out' || kind === 'dismissal_both') return ['objection', 'concerns', 'consent', 'no_statement', 'ask_documents'];
  if (kind === 'dismissal_extraordinary') return ['concerns', 'consent', 'no_statement', 'ask_documents'];
  return kind === 'other' ? ['statement', 'consent', 'refuse', 'no_statement', 'ask_documents'] : ['refuse', 'consent', 'no_statement', 'ask_documents'];
}
/** "2027/015" or "15/2027" → year and number. */
export function numberOf(s: string): { year: number; no: number } | null {
  const m = /^(20\d{2})\s*[/-]\s*(\d{1,4})$/.exec(s) ?? /^(\d{1,4})\s*[/-]\s*(20\d{2})$/.exec(s);
  if (!m) return null;
  const [a, b] = [Number(m[1]), Number(m[2])];
  const r = m[1]!.length === 4 && a >= 2000 ? { year: a, no: b } : { year: b, no: a };
  return r.no > 0 ? r : null;
}
