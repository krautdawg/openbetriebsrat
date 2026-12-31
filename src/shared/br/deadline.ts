import { addDays } from '../dates.ts';
import type { CaseKind, Covers, DocumentsState, Land, LocalHoliday, Receiver, ReplyKind } from './common.ts';
import { holidays, type HolidayKey } from './holidays.ts';

/**
 * The deadlines of §§ 99, 100, 102 and 103 BetrVG. Pure: "today" is an argument, nothing is stored (design.md D3, §3.1).
 * A needed fact that is missing leaves `endsOn` empty and is named; `actBy` stands beside it. List, case, paper, mail and
 * agent all read these functions.
 */
export interface Place { land: Land; local?: readonly LocalHoliday[]; closesAt?: string }
export interface Facts {
  kind: CaseKind;
  receivedOn?: string | null; receivedAt?: string | null; receivedBy?: Receiver | null; chairPrevented?: boolean | null; receiverEntitled?: boolean | null; reachedChairOn?: string | null;
  documents?: DocumentsState; completedOn?: string | null;
  /** First delivered letter asking for the papers. */
  askedOn?: string | null;
  /** `extendedOn` is the day of the agreement. */
  extendedTo?: string | null; extendedOn?: string | null;
  dueOn?: string | null;
}
export const MISSING = ['receipt', 'receiver', 'chair_prevented', 'receiver_entitled', 'reached_chair', 'documents', 'kind', 'no_statutory_period', 'asked_in_time', 'extension_in_time'] as const;
export type Missing = (typeof MISSING)[number];
export const PERIOD_KEYS = ['week', 'three_days', 'set'] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];

/** One line of the calculation: what happens on `day` and which rule says so. Words come from the catalogs, so the frozen copy holds no text. */
export const STEP_KEYS = ['received', 'reached_chair', 'completed', 'counted', 'weekend', 'holiday', 'last_day', 'extended', 'set'] as const;
export interface Step { key: (typeof STEP_KEYS)[number]; day: string; rule?: string; holiday?: HolidayKey }

export interface Period {
  key: PeriodKey;
  missing: Missing[];
  /** The day whose arrival starts the count, not counted itself; null while a fact is missing. */
  startedOn: string | null;
  /** The count alone. */
  plainEndsOn: string | null;
  /** With § 193 BGB; null while a fact is missing. */
  endsOn: string | null;
  /** From the earliest day the period can have started, or an extension agreed before that; null only without a day of receipt. */
  actBy: string | null;
  /** Last working day not after the plain count of `actBy`: reminders and "last useful meeting day". */
  targetOn: string | null;
  /** "unverzüglich": the days are only the outer limit. */
  atOnce: boolean;
  /** After office hours: a note, never another date. */
  lateReceipt: boolean;
  steps: Step[];
}

const dayOff = (p: Place) => (d: string): { key: 'weekend' | 'holiday'; holiday?: HolidayKey } | null => {
  const holiday = holidays(Number(d.slice(0, 4)), p.land, p.local).get(d);
  return holiday ? { key: 'holiday', holiday } : [0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()) ? { key: 'weekend' } : null;
};

/** The day itself or the last working day before it. */
export const workdayBefore = (d: string, p: Place) => { const off = dayOff(p); while (off(d)) d = addDays(d, -1); return d; };

export function periodsOf(f: Facts, p: Place): Period[] {
  const off = dayOff(p);
  const next = (d: string) => { while (off(d)) d = addDays(d, 1); return d; };
  const before = (d: string) => workdayBefore(d, p);
  const late = !!f.receivedAt && !!p.closesAt && f.receivedAt >= p.closesAt;
  if (f.kind === 'other') {
    const d = f.dueOn;
    return d ? [{ key: 'set', missing: [], startedOn: null, plainEndsOn: d, endsOn: d, actBy: d, targetOn: before(d), atOnce: false, lateReceipt: false, steps: [{ key: 'set', day: d }] }] : [];
  }
  const missing: Missing[] = [];
  if (!f.receivedOn) missing.push('receipt');
  if (!f.receivedBy) missing.push('receiver');
  // § 26 (2): the deputy receives for the council only while the chair is prevented; then this day counts and no later one.
  // Somebody else is a messenger, and the period waits for the chair, unless they could take it for the council
  // (its resolution or rules, or chair and deputy both prevented); not known leaves the last day open.
  const messenger = f.receivedBy === 'other' || (f.receivedBy === 'deputy' && f.chairPrevented === false), later = messenger && f.receiverEntitled !== true;
  if (f.receivedBy === 'deputy' && f.chairPrevented == null) missing.push('chair_prevented');
  if (messenger && f.receiverEntitled == null) missing.push('receiver_entitled');
  if (later && !f.reachedChairOn) missing.push('reached_chair');
  if ((f.documents ?? 'unknown') !== 'complete') missing.push('documents');
  if (f.kind === 'dismissal_unknown') missing.push('kind');
  if (f.kind === 'protected_person') missing.push('no_statutory_period');
  const rule99 = f.kind === 'hiring' || f.kind === 'grading' || f.kind === 'regrading' || f.kind === 'transfer';
  const one = (key: 'week' | 'three_days', days: number): Period => {
    const open = [...missing], cautious = f.receivedOn ? addDays(f.receivedOn, days) : null, received = (later && f.reachedChairOn) || f.receivedOn;
    const first = received ? addDays(received, days) : null;
    // § 99: papers that came later move the last day only if the council had asked for them before, within the first count
    // (BAG 7 ABR 39/11, 34 and 35). § 102: they never do, the week of the hearing runs from the first receipt (BAG 2 AZR 736/13).
    const completed = rule99 && f.completedOn && received && f.completedOn > received ? f.completedOn : null;
    if (completed && !(f.askedOn && f.askedOn <= next(first!) && f.askedOn <= completed)) open.push('asked_in_time');
    let plain = completed ? addDays(completed, days) : first;
    const counted = plain, moved = plain && next(plain);
    let end = moved, act = cautious && next(cautious), target = cautious && before(cautious), extended = false;
    // An agreed extension counts only if it was agreed while the period still ran (BAG 7 ABR 39/11, 41 and 42; § 102: BAG 2 AZR 561/85).
    // With both dismissals in one letter it moves the week only: nobody said that the three days were meant.
    if (f.extendedTo && !(f.kind === 'dismissal_both' && key === 'three_days') && end && f.extendedTo > end) {
      if (!f.extendedOn || f.extendedOn > end) open.push('extension_in_time');
      else { plain = end = f.extendedTo; extended = true; }
      if (f.extendedOn && f.extendedOn <= act!) { act = f.extendedTo; target = before(act); }
    }
    if (target && target < f.receivedOn!) target = f.receivedOn!; // three days that begin before a long weekend
    const steps: Step[] = [];
    if (f.receivedOn) steps.push({ key: 'received', day: f.receivedOn, rule: '§ 187 Abs. 1 BGB' });
    if (later && f.reachedChairOn && f.reachedChairOn !== f.receivedOn) steps.push({ key: 'reached_chair', day: f.reachedChairOn, rule: '§ 26 Abs. 2 BetrVG' });
    if (completed && !open.length) steps.push({ key: 'completed', day: completed, rule: 'BAG 7 ABR 39/11' });
    if (!open.length) {
      steps.push({ key: 'counted', day: counted!, rule: rule99 ? '§ 99 Abs. 3 BetrVG' : '§ 102 Abs. 2 BetrVG' });
      for (let d = counted!; d < moved!; d = addDays(d, 1)) steps.push({ ...off(d)!, day: d, rule: '§ 193 BGB' });
      if (extended) steps.push({ key: 'extended', day: end!, rule: rule99 ? 'BAG 7 ABR 39/11' : 'BAG 2 AZR 561/85' });
      steps.push({ key: 'last_day', day: end! });
    }
    const known = <T>(v: T) => (open.length ? null : v);
    return { key, missing: open, startedOn: known(completed ?? received ?? null), plainEndsOn: known(plain ?? null), endsOn: known(end ?? null), actBy: act, targetOn: target, atOnce: key === 'three_days', lateReceipt: late, steps };
  };
  const week = () => one('week', 7), three = () => one('three_days', 3);
  if (f.kind === 'dismissal_both') return [three(), week()];
  return [f.kind === 'dismissal_extraordinary' || f.kind === 'dismissal_unknown' || f.kind === 'protected_person' ? three() : week()];
}

/** A letter to the employer as the rules need it; the caller leaves void ones out. */
export interface Reply { kind: ReplyKind; covers?: Covers; deliveredOn?: string | null; deliveredAt?: string | null }
const ANSWERS_NOTHING: ReplyKind[] = ['ask_documents', 'dispute_urgency'];
const answerOf = (p: Period, replies: readonly Reply[]) =>
  replies.filter((r) => r.deliveredOn && !ANSWERS_NOTHING.includes(r.kind) && ['all', p.key].includes(r.covers ?? 'all')).sort((a, b) => a.deliveredOn!.localeCompare(b.deliveredOn!))[0];
/** Day of the first letter that arrived and answers this period. Asking for papers or disputing the urgency answers nothing: the week keeps running. */
export const answeredOn = (p: Period, replies: readonly Reply[]): string | undefined => answerOf(p, replies)?.deliveredOn ?? undefined;
/**
 * The answer came on the last day without a time, or after office hours: it counts only if it reached the employer while
 * somebody was there. shortcut: the council's own closing time stands for the employer's, until the settings know both.
 */
export function officeHoursCount(p: Period, replies: readonly Reply[], closesAt?: string): boolean {
  const r = answerOf(p, replies);
  return !!r && r.deliveredOn === (p.endsOn ?? p.actBy) && (!r.deliveredAt || (!!closesAt && r.deliveredAt >= closesAt));
}

export const STATES = ['unclear', 'running', 'last_day', 'passed', 'answered', 'answered_late', 'answered_unclear'] as const;
export type State = (typeof STATES)[number];
/** The state of one period on one day. An answer counts only with its recorded delivery. */
export function stateOf(p: Period, today: string, replies: readonly Reply[] = []): State {
  const day = answeredOn(p, replies);
  // Without a last day nobody can say "in time" or "too late" (§ 103 names none at all).
  if (day && p.actBy) return !p.endsOn ? 'answered_unclear' : day <= p.endsOn ? 'answered' : 'answered_late';
  if (!p.endsOn) return 'unclear';
  return today > p.endsOn ? 'passed' : today === p.endsOn ? 'last_day' : 'running';
}

/** Arrived by the last day, or while that is not known by the day to act by. */
const inTime = (p: Period, replies: readonly Reply[]) => { const day = answeredOn(p, replies), limit = p.endsOn ?? p.actBy; return !!day && !!limit && day <= limit; };

export const GROUPS = ['clear_up', 'today', 'coming', 'done'] as const;
export type Group = (typeof GROUPS)[number];
/** Order and group of the list: first what somebody must clear up, then today, then by target day. The most urgent period decides. */
export function groupOf(periods: readonly Period[], today: string, replies: readonly Reply[] = [], provisionalOn?: string | null): Group {
  const one = (p: Period): Group => {
    if (answeredOn(p, replies) && p.actBy) return inTime(p, replies) || p.missing.join() === 'no_statutory_period' ? 'done' : 'clear_up';
    if (!p.actBy || (p.endsOn ?? p.actBy) < today) return 'clear_up';
    return p.targetOn! <= today ? 'today' : 'coming';
  };
  const all = periods.map(one);
  if (urgencyOpen(replies, provisionalOn)) all.push('today');
  if (!periods.length) all.push(replies.some((r) => r.deliveredOn && r.kind !== 'ask_documents') ? 'done' : 'coming'); // kind other without a date
  return GROUPS.find((g) => all.includes(g))!;
}
/** § 100 (2): a provisional measure wants its own answer at once; refusing the consent does not dispute the urgency. */
export const urgencyOpen = (replies: readonly Reply[], provisionalOn?: string | null) =>
  !!provisionalOn && !replies.some((r) => r.deliveredOn && ['dispute_urgency', 'consent', 'no_statement'].includes(r.kind));
/** Sorts a list of cases: group, then target day, then day to act by; without a day of receipt first. */
export const byUrgency = (a: { group: Group; periods: readonly Period[] }, b: { group: Group; periods: readonly Period[] }) => {
  const first = (c: { periods: readonly Period[] }, k: 'targetOn' | 'actBy') => c.periods.map((p) => p[k] ?? '').sort()[0] ?? '9999';
  return GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || first(a, 'targetOn').localeCompare(first(b, 'targetOn')) || first(a, 'actBy').localeCompare(first(b, 'actBy'));
};

/** What the employer hears (DESIGN.md, "The answer word"). */
export type Word = 'yes' | 'no' | 'nothing';
export interface AnswerWord {
  word: Word;
  /** `silent`: the answer if nothing arrives. `own`: the council's answer, arrived in time. */
  voice: 'silent' | 'own';
  /** 0 to 1, how far the silent answer has come; null = a fact is missing (hatched) or the word is the council's own. */
  level: number | null;
  /** Days gone and days in all, for the cells of the mail; null like `level`. */
  days: { gone: number; total: number } | null;
  /** Last day, else the day to act by. */
  lastDay: string | null;
  missing: Missing | null;
}
/** The word of one period, or null where silence means something else (§ 103 and "other"). An answer that arrived too late leaves the silent word full. */
export function wordOf(p: Period, kind: CaseKind, today: string, replies: readonly Reply[] = []): AnswerWord | null {
  if (kind === 'other' || kind === 'protected_person') return null;
  const lastDay = p.endsOn ?? p.actBy;
  if (inTime(p, replies)) {
    const said = answerOf(p, replies)!.kind;
    return { word: said === 'consent' ? 'yes' : said === 'no_statement' ? 'nothing' : 'no', voice: 'own', level: null, days: null, lastDay, missing: null };
  }
  const word = p.key === 'three_days' ? 'nothing' : 'yes';
  if (!p.endsOn) return { word, voice: 'silent', level: null, days: null, lastDay, missing: p.missing[0] ?? null };
  const between = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;
  const total = between(p.startedOn!, p.endsOn), gone = Math.min(total, Math.max(0, between(p.startedOn!, today) - 1));
  return { word, voice: 'silent', level: gone / total, days: { gone, total }, lastDay, missing: null };
}
