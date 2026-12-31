import { sql } from 'kysely';
import { z } from 'zod';
import { CASE_KINDS, type CaseKind, type Gender, type ImportLayout, type MandateKind, numberText, type Receiver, type ReplyKind } from '../../../shared/br/common.ts';
import { type Facts, groupOf, type Place, type Reply } from '../../../shared/br/deadline.ts';
import type { ImportPreview, RowState } from '../../../shared/br/imports.ts';
import { formatDate } from '../../../shared/dates.ts';
import type { UiLang } from '../../../shared/lang.ts';
import type { Db } from '../../db.ts';
import { msg, type MsgKey } from '../../lang/index.ts';
import { orgToday } from '../../tenant.ts';
import { councilPlace } from '../access.ts';
import { livePeriods } from '../cases.ts';
import { activeTerm } from '../council.ts';
import type { ReadTable } from './index.ts';
import { type Field, fieldsOf, genderOf, kindOf, mandateOf, numberOf, paragraphFits, plain, receiverOf, repliesFor, REQUIRED, yesNo } from './layouts.ts';
import { parseDay, parseName, parseTime } from './text.ts';

/** What `rows_encrypted` holds: the columns taken over, their cells and the answers so far. */
export interface Draft extends ReadTable { decisions: Record<string, string> }
export interface PersonName { lastName: string; firstName: string | null }

export interface NewCase {
  person: PersonName | null; facts: Facts; year: number; number: { year: number; no: number } | null; department: string | null; effectiveOn: string | null; note: string;
  reply: { kind: ReplyKind; writtenOn: string; deliveredOn: string | null } | null;
}
export interface NewMandate { person: PersonName; kind: MandateKind; listLabel: string | null; listPlace: number | null; votes: number | null; gender: Gender | null; email: string | null; office: 'chair' | 'deputy' | null; /** the running mandate of the same person, whose gaps are filled */ mandateId: string | null }
export interface NewResolution { number: string | null; heldOn: string | null; topic: string | null; wording: string; votes: string | null; result: string | null }
interface Take { cases: NewCase; council: NewMandate; resolutions: NewResolution }
export interface Term { id: string; startsOn: string; election?: 'lists' | 'persons'; minorityGender?: 'f' | 'm' | null; minorityMin?: number | null }
export type Prepared = Pick<ImportPreview, 'columns' | 'fields' | 'questions' | 'rows' | 'open' | 'counts'> & { term: Term | null; take: { line: number; cases?: NewCase; council?: NewMandate; resolutions?: NewResolution }[] };

type Row = ImportPreview['rows'][number];
type Question = ImportPreview['questions'][number];

/** One line of the file while it is read: what is in it, and what the person must know about it. */
class Line {
  state: RowState = 'new';
  readonly problems: string[] = [];
  readonly notes: string[] = [];
  readonly values: Partial<Record<Field, string | null>> = {};
  shown: Pick<Row, 'periods' | 'group'> = { periods: [], group: null };
  readonly line: number;
  private readonly t: Say;
  constructor(d: Draft, r: Draft['rows'][number], t: Say) {
    this.line = r.line;
    this.t = t;
    d.columns.forEach((c, i) => { this.values[c.field] = r.cells[i] ?? null; });
  }
  get(f: Field) { return this.values[f] ?? null; }
  /** Text in one line that fits its column in the database; what does not fit is said, never lost silently. */
  text(f: Field, max: number) {
    const v = this.get(f)?.replace(/\s+/g, ' ') ?? null;
    if (v && v.length > max) this.problems.push(this.t('br.import.row.cut', { field: this.label(f), max }));
    return v?.slice(0, max) ?? null;
  }
  read<T>(f: Field, parse: (s: string) => T | null): T | null {
    const v = this.get(f);
    const r = v === null ? null : parse(v);
    if (v !== null && r === null) this.problems.push(this.t('br.import.row.unreadable', { field: this.label(f), value: v.slice(0, 60) }));
    return r;
  }
  label(f: Field) { return this.t(`br.import.field.${f}` as MsgKey); }
  name(): PersonName | null {
    const n = this.read('name', parseName);
    const first = this.get('first_name')?.slice(0, 80);
    return n && first ? { lastName: this.get('name')!.replace(/\s+/g, ' ').slice(0, 80), firstName: first } : n;
  }
  skip(why: string) { this.state = 'skipped'; this.problems.push(why); }
}
type Say = (key: MsgKey, vars?: Record<string, string | number>) => string;

const nameKey = (n: PersonName | null) => (n ? `${n.lastName}|${n.firstName ?? ''}`.toLowerCase() : '');
const whole = (max: number) => (s: string) => { const n = /^\d+$/.test(s) ? Number(s) : NaN; return n >= 0 && n <= max ? n : null; };

/** Reads the stored rows with the answers so far: what the page shows and what the commit writes come from here. */
export async function prepare(db: Db, organizationId: string, layout: ImportLayout, d: Draft, lang: UiLang): Promise<Prepared> {
  const t: Say = (key, vars) => msg(lang, key, vars);
  const questions: Question[] = [], open: string[] = [];
  /** Asks once per key and answers with the choice so far; an answer that is no option (any more) counts as none. */
  const ask = (key: string, text: () => string, options: () => [value: string, label: string][], preset?: string): string | null => {
    let q = questions.find((x) => x.key === key);
    if (!q) {
      const o = options().map(([value, label]) => ({ value, label }));
      const given = Object.hasOwn(d.decisions, key) ? d.decisions[key] : preset;
      q = { key, text: text(), options: o, answer: o.some((x) => x.value === given) ? given! : null };
      questions.push(q);
    }
    return q.answer;
  };
  const lines = d.rows.map((r) => new Line(d, r, t));
  const missing = REQUIRED[layout].filter((f) => !d.columns.some((c) => c.field === f));
  for (const f of missing) open.push(t('br.import.open.column', { field: t(`br.import.field.${f}` as MsgKey) }));
  for (const l of lines) {
    if (!Object.values(l.values).some(Boolean)) l.skip(t('br.import.row.empty'));
    else if (d.decisions[`row:${l.line}`] === 'skip') l.state = 'skipped';
  }

  const ctx = { db, organizationId, t, ask, open, lines: lines.filter((l) => l.state === 'new'), today: await orgToday(db, organizationId) };
  let taken = new Map<Line, Take[ImportLayout]>(), term: Term | null = null;
  if (!missing.length) {
    if (layout === 'cases') taken = await readCases(ctx);
    else if (layout === 'resolutions') taken = await readResolutions(ctx);
    else [taken, term] = await readCouncil(ctx);
  }
  const unanswered = questions.filter((q) => q.answer === null).length;
  if (unanswered) open.push(t(unanswered === 1 ? 'br.import.open.question' : 'br.import.open.questions', { count: unanswered }));
  const count = (s: RowState) => lines.filter((l) => l.state === s).length;
  if (!missing.length && !unanswered && !taken.size) open.push(t('br.import.open.nothing'));
  return {
    columns: [
      ...d.columns.map((c, i) => ({ name: c.name, field: c.field as string | null, samples: [...new Set(d.rows.map((r) => r.cells[i]).filter((v): v is string => !!v))].slice(0, 3).map((v) => v.slice(0, 80)) })),
      ...d.dropped.map((name) => ({ name, field: null, samples: [] })),
    ],
    fields: fieldsOf(layout).map((key) => ({ key, label: t(`br.import.field.${key}` as MsgKey), required: REQUIRED[layout].includes(key) })),
    questions, open, term,
    rows: lines.map((l) => ({ line: l.line, state: l.state, values: l.values as Row['values'], ...l.shown, problems: l.problems, notes: l.notes })),
    counts: { rows: lines.length, new: count('new'), known: count('known'), skipped: count('skipped') },
    take: [...taken].map(([l, v]) => ({ line: l.line, [layout]: v })),
  };
}
interface Ctx {
  db: Db; organizationId: string; t: Say; lines: Line[]; open: string[]; today: string;
  ask: (key: string, text: () => string, options: () => [string, string][], preset?: string) => string | null;
}

async function readCases({ db, organizationId, t, lines, ask, today }: Ctx) {
  const place: Place = await councilPlace(db, organizationId);
  const known = await db.selectFrom('council_case as c').leftJoin('person as p', 'p.id', 'c.person_id').select(['c.case_year', 'c.case_no', 'c.kind', 'c.received_on', 'c.received_at', 'c.department', 'p.last_name', 'p.first_name']).where('c.organization_id', '=', organizationId).where('c.erased_at', 'is', null).execute();
  const key = (kind: string, on: string | null, at: string | null, name: PersonName | null, department: string | null) => [kind, on, nameKey(name), ...(name ? [] : [at, department])].join('§');
  const seen = new Map(known.map((c) => [key(c.kind, c.received_on, c.received_at?.slice(0, 5) ?? null, c.last_name ? { lastName: c.last_name, firstName: c.first_name } : null, c.department), numberText(c.case_year, c.case_no)]));
  const nameless = new Map<string, { line: number; number: string | null }[]>();
  const out = new Map<Line, NewCase>();
  const kindLabel = (k: CaseKind) => t(`br.import.kind.${k}` as MsgKey);

  for (const l of lines) {
    const word = l.get('kind') ?? '', paragraph = l.get('paragraph') ?? '';
    const read = kindOf(word, paragraph);
    const kind = (read && read !== 'dismissal_unknown' ? read
      : ask(`kind:${plain(word)}`, () => (word ? t('br.import.ask.kind', { word: word.slice(0, 60) }) : t('br.import.ask.kindEmpty')), () => (read ? CASE_KINDS.filter((k) => k.startsWith('dismissal')) : [...CASE_KINDS]).map((k) => [k, kindLabel(k)]), read ?? undefined)) as CaseKind | null;
    if (kind && !paragraphFits(kind, paragraph)) l.problems.push(t('br.import.row.paragraph', { value: paragraph.slice(0, 60), kind: kindLabel(kind) }));
    // A day to come is a slip of the pen ("2072", "62"): taken as it stands the case would look safe for years.
    const past = (f: 'received_on' | 'written_on') => {
      const d = l.read(f, parseDay);
      if (!d || d <= today) return d;
      l.problems.push(t('br.import.row.future', { field: l.label(f), day: formatDate(d) }));
      return null;
    };
    const receivedOn = past('received_on');
    // A sheet often keeps day and time in one cell.
    const receivedAt = receivedOn && (l.read('received_at', parseTime) ?? parseTime(/\d{1,2}:\d{2}$/.exec(l.get('received_on')!)?.[0] ?? ''));
    const person = l.name(), department = l.text('department', 120);
    const number = l.text('number', 40);
    // Asks nothing more about a row that is in the app already.
    const k = kind && key(kind, receivedOn, receivedAt || null, person, department);
    let same = k ? seen.get(k) : undefined;
    // Without a name two requests can look alike, so nothing is left out unless a person says it is the same one.
    if (k && kind && !person) {
      const alike = nameless.get(k) ?? [], twin = alike.find((x) => !x.number || !number || x.number === number);
      nameless.set(k, [...alike, { line: l.line, number }]);
      const asked = same || twin ? ask(`same:${l.line}`, () => (same ? t('br.import.ask.sameCase', { line: l.line, kind: kindLabel(kind), number: same }) : t('br.import.ask.sameLine', { line: l.line, kind: kindLabel(kind), other: twin!.line })), () => (['yes', 'no'] as const).map((v) => [v, t(`br.import.same.${v}`)]), same ? 'yes' : undefined) : 'no';
      if (asked !== 'yes') same = undefined;
      else same ??= '';
    }
    if (same !== undefined) {
      l.state = 'known';
      l.notes.push(same ? t('br.import.row.knownCase', { number: same }) : t('br.import.row.twice'));
      continue;
    }
    if (k && person) seen.set(k, '');
    const readReceiver = receiverOf(l.get('receiver') ?? '');
    const said = receivedOn && !readReceiver ? ask('receiver', () => t('br.import.ask.receiver'), () => (['chair', 'deputy', 'other', 'unknown'] as const).map((r) => [r, t(`br.import.receiver.${r}`)])) : null;
    const receivedBy: Receiver | null = !receivedOn ? null : readReceiver ?? (said === 'unknown' ? null : (said as Receiver | null));
    if (!receivedOn) l.notes.push(t('br.import.row.noReceipt'));
    const complete = l.read('documents', yesNo);
    if (!kind) continue;

    const writtenOn = past('written_on');
    let deliveredOn = l.read('delivered_on', parseDay);
    if (deliveredOn && (deliveredOn > today || (receivedOn && deliveredOn < receivedOn) || (writtenOn && deliveredOn < writtenOn))) {
      l.problems.push(t('br.import.row.delivery', { day: formatDate(deliveredOn) }));
      deliveredOn = null;
    }
    let reply: NewCase['reply'] = null;
    if (writtenOn || deliveredOn) {
      const answer = ask(`reply:${l.line}`, () => t('br.import.ask.reply', { line: l.line, kind: kindLabel(kind) }), () => [...repliesFor(kind).map((r): [string, string] => [r, t(`br.import.reply.${r}` as MsgKey)]), ['none', t('br.import.reply.none')]]);
      if (answer && answer !== 'none') {
        reply = { kind: answer as ReplyKind, writtenOn: writtenOn ?? deliveredOn!, deliveredOn };
        if (!writtenOn) l.notes.push(t('br.import.row.writtenMissing'));
        if (!deliveredOn) l.notes.push(t('br.import.row.notDelivered'));
      }
    }
    const facts: Facts = {
      kind, receivedOn, receivedAt: receivedAt || null, receivedBy, chairPrevented: null, receiverEntitled: null, reachedChairOn: null, documents: complete === null ? 'unknown' : complete ? 'complete' : 'incomplete',
      completedOn: null, extendedTo: null, extendedOn: null, dueOn: null, askedOn: reply?.kind === 'ask_documents' ? reply.deliveredOn : null,
    };
    const replies: Reply[] = reply ? [{ kind: reply.kind, covers: coversOf(kind, reply.kind), deliveredOn: reply.deliveredOn }] : [], periods = livePeriods(facts, place, today, replies);
    l.shown = { periods, group: groupOf(periods, today, replies) };
    const due = l.read('due', parseDay), last = periods.map((p) => p.endsOn ?? p.actBy).filter((d) => d !== null).sort();
    if (due && last.length && !last.includes(due)) l.notes.push(t('br.import.row.otherDue', { file: formatDate(due), app: formatDate(last[0]!) }));
    // Stored text of the council, so German whatever the language of the page.
    const note = [
      msg('de', number ? 'br.import.stored.fromNumber' : 'br.import.stored.from', { line: l.line, number: number ?? '' }),
      due && msg('de', 'br.import.stored.due', { day: formatDate(due) }),
      l.get('note'),
    ].filter(Boolean).join('\n');
    out.set(l, { person, facts, year: Number((receivedOn ?? today).slice(0, 4)), number: number ? numberOf(number) : null, department, effectiveOn: l.read('effective_on', parseDay), note, reply });
  }
  return out;
}
/** An objection answers the period of one week only; every other letter both. */
export const coversOf = (kind: CaseKind, reply: ReplyKind) => (kind === 'dismissal_both' && reply === 'objection' ? 'week' as const : 'all' as const);

async function readResolutions({ db, organizationId, t, lines }: Ctx) {
  const old = await db.selectFrom('old_resolution').select(['number', 'held_on', 'topic']).where('organization_id', '=', organizationId).execute();
  const own = await db.selectFrom('resolution').select(['resolution_year', 'resolution_no']).where('organization_id', '=', organizationId).execute();
  const key = (number: string | null, on: string | null, topic: string | null) => (number ? plain(number) : `${on}§${topic?.toLowerCase()}`);
  const seen = new Set([...old.map((r) => key(r.number, r.held_on, r.topic)), ...own.map((r) => plain(numberText(r.resolution_year, r.resolution_no)))]);
  const out = new Map<Line, NewResolution>();
  for (const l of lines) {
    const wording = l.get('wording');
    if (!wording) { l.skip(t('br.import.row.noWording')); continue; }
    const number = l.text('number', 40), heldOn = l.read('held_on', parseDay), topic = l.text('topic', 300);
    const parts = (['yes', 'no', 'abstained'] as const).map((f) => l.text(f, 40));
    // Three numbers become 7:0:0; a word such as "einstimmig" stays a word.
    const votes = l.text('votes', 120) ?? (parts.every((p) => p && /^\d+$/.test(p)) ? parts.join(':') : parts.filter(Boolean).join(', ') || null);
    if (votes && !/\d/.test(votes)) l.notes.push(t('br.import.row.votesWord', { word: votes }));
    if (!number) l.notes.push(t('br.import.row.noNumber'));
    const k = key(number, heldOn, topic);
    if (seen.has(k)) { l.state = 'known'; l.notes.push(t('br.import.row.known')); continue; }
    seen.add(k);
    out.set(l, { number, heldOn, topic, wording, votes, result: l.text('result', 120) });
  }
  return out;
}

async function readCouncil({ db, organizationId, t, lines, ask, open }: Ctx): Promise<[Map<Line, NewMandate>, Term]> {
  const term = await activeTerm(db, organizationId);
  const running = await db.selectFrom('mandate as m').innerJoin('person as p', 'p.id', 'm.person_id').leftJoin('council_office as o', (j) => j.onRef('o.mandate_id', '=', 'm.id').on(sql<boolean>`o.ends_on is null`))
    .select(['m.id', 'm.kind', 'm.list_label', 'm.list_place', 'm.votes', 'm.gender', 'p.last_name', 'p.first_name', 'o.office']).where('m.term_id', '=', term.id).where((eb) => eb.or([eb('m.ends_on', 'is', null), eb('m.ends_on', '>=', sql<string>`br_today(m.organization_id)`)])).execute();
  const people = new Map(running.map((m) => [nameKey({ lastName: m.last_name ?? '', firstName: m.first_name }), m]));
  const place = (label: string | null, no: number | null) => (label && no ? `${label} ${no}` : null);
  const places = new Set(running.map((m) => place(m.list_label, m.list_place)).filter(Boolean));
  const out = new Map<Line, NewMandate>(), seen = new Set<string>();
  for (const l of lines) {
    const person = l.name();
    if (!person) { l.skip(t('br.import.row.noName')); continue; }
    const word = l.get('kind') ?? '';
    const said = mandateOf(word) ?? ask(`status:${plain(word)}`, () => (word ? t('br.import.ask.status', { word: word.slice(0, 60) }) : t('br.import.ask.statusEmpty')), () => (['member', 'substitute', 'sbv', 'jav', 'skip'] as const).map((k) => [k, t(`br.import.status.${k}`)]));
    const v = { listLabel: l.text('list_label', 80), listPlace: l.read('list_place', whole(500)) || null, votes: l.read('votes', whole(1_000_000)), gender: l.read('gender', genderOf) };
    const email = l.read('email', (s) => z.email().max(254).safeParse(s).data ?? null);
    const k = nameKey(person), known = people.get(k);
    if (seen.has(k)) { l.skip(t('br.import.row.twice')); continue; }
    seen.add(k);
    if (known) {
      l.state = 'known';
      const gaps = { listLabel: known.list_label === null, listPlace: known.list_place === null, votes: known.votes === null, gender: known.gender === null };
      const fill = (Object.keys(gaps) as (keyof typeof gaps)[]).filter((f) => gaps[f] && v[f] !== null);
      const at = fill.includes('listPlace') ? place(known.list_label ?? v.listLabel, v.listPlace) : null;
      if (at && places.has(at)) open.push(t('br.import.open.place', { line: l.line, place: at }));
      if (at) places.add(at);
      l.notes.push(t(fill.length ? 'br.import.row.fills' : 'br.import.row.knownPerson'));
      if (fill.length) out.set(l, { person, kind: known.kind, listLabel: fill.includes('listLabel') ? v.listLabel : null, listPlace: fill.includes('listPlace') ? v.listPlace : null, votes: fill.includes('votes') ? v.votes : null, gender: fill.includes('gender') ? v.gender : null, email: null, office: null, mandateId: known.id });
      continue;
    }
    if (said === 'skip') { l.state = 'skipped'; l.notes.push(t('br.import.row.statusSkip')); continue; }
    if (!said) continue;
    const at = place(v.listLabel, v.listPlace);
    if (at && ['member', 'substitute'].includes(said)) {
      if (places.has(at)) open.push(t('br.import.open.place', { line: l.line, place: at }));
      places.add(at);
    }
    out.set(l, { person, kind: said as MandateKind, ...v, email, office: null, mandateId: null });
  }
  const fresh = [...out].filter(([, m]) => !m.mandateId && m.kind === 'member');
  const members = running.filter((m) => m.kind === 'member').length + fresh.length;
  if (members > term.seats) open.push(t('br.import.open.seats', { members, seats: term.seats }));

  const election = ask('election', () => t('br.import.ask.election'), () => (['lists', 'persons'] as const).map((e) => [e, t(`br.import.election.${e}`)]), term.election);
  const minority = ask('minority', () => t('br.import.ask.minority'), () => (['none', 'f', 'm'] as const).map((g) => [g, t(`br.import.minority.${g}`)]), term.minority_gender ?? undefined);
  const min = minority && minority !== 'none' ? ask('minority_min', () => t('br.import.ask.minorityMin'), () => Array.from({ length: term.seats + 1 }, (_, n) => [String(n), String(n)]), term.minority_min?.toString()) : null;
  // Only an office that nobody holds: a list must not take the rights from the person who reads it in.
  const free = (['chair', 'deputy'] as const).filter((o) => fresh.length && !running.some((m) => m.office === o));
  const chosen = free.map((o) => [o, ask(o, () => t(`br.import.ask.${o}`), () => [...fresh.map(([l, m]): [string, string] => [String(l.line), [m.person.firstName, m.person.lastName].filter(Boolean).join(' ')]), ['none', t('br.import.office.none')]])] as const);
  for (const [l, m] of fresh) m.office = chosen.find(([, line]) => line === String(l.line))?.[0] ?? null;
  if (chosen.length === 2 && chosen[0]![1] && chosen[0]![1] !== 'none' && chosen[0]![1] === chosen[1]![1]) open.push(t('br.import.open.twoOffices'));
  return [out, {
    id: term.id, startsOn: term.starts_on, ...(election && { election: election as 'lists' | 'persons' }),
    ...(minority === 'none' ? { minorityGender: null, minorityMin: null } : minority && min !== null ? { minorityGender: minority as 'f' | 'm', minorityMin: Number(min) } : {}),
  }];
}
