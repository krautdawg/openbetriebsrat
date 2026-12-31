// Reference for src/shared/br/{holidays,deadline}.ts and lines 1 and 2 of the worked example in design.md section 8.
// Run: node worked-example.ts . No clock, no database: "today" is an argument.
import assert from 'node:assert/strict';

type Land = 'BW' | 'BY' | 'BE' | 'BB' | 'HB' | 'HH' | 'HE' | 'MV' | 'NI' | 'NW' | 'RP' | 'SL' | 'SN' | 'ST' | 'SH' | 'TH';
type Local = 'corpus_christi' | 'assumption' | 'augsburg';
const at = (s: string) => new Date(`${s}T00:00:00Z`);
const add = (s: string, n: number) => new Date(at(s).getTime() + n * 86_400_000).toISOString().slice(0, 10);

function easter(y: number) { // Gauss, Gregorian
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
export function holidays(y: number, land: Land, local: Local[] = []) {
  const e = easter(y), on = (md: string, ...l: string[]) => (l.length === 0 || l.includes(land) ? [`${y}-${md}`] : []);
  const repentance = add(`${y}-11-23`, -((at(`${y}-11-23`).getUTCDay() + 4) % 7 || 7)); // Wednesday before 23 November
  return new Set([
    ...on('01-01'), add(e, -2), add(e, 1), ...on('05-01'), add(e, 39), add(e, 50), ...on('10-03'), ...on('12-25'), ...on('12-26'),
    ...on('01-06', 'BW', 'BY', 'ST'), ...on('03-08', 'BE', 'MV'), ...on('09-20', 'TH'), ...on('10-31', 'BB', 'HB', 'HH', 'MV', 'NI', 'SH', 'SN', 'ST', 'TH'), ...on('11-01', 'BW', 'BY', 'NW', 'RP', 'SL'),
    ...(['BW', 'BY', 'HE', 'NW', 'RP', 'SL'].includes(land) || (['SN', 'TH'].includes(land) && local.includes('corpus_christi')) ? [add(e, 60)] : []),
    ...(land === 'SL' || (land === 'BY' && local.includes('assumption')) ? [`${y}-08-15`] : []),
    ...(land === 'BY' && local.includes('augsburg') ? [`${y}-08-08`] : []), ...(land === 'SN' ? [repentance] : []),
    ...(land === 'BE' && y === 2028 ? ['2028-06-17'] : []), // once, by the act; a Saturday
  ]);
}

export interface Place { land: Land; local?: Local[]; closesAt?: string }
export interface Facts {
  kind: 'hiring' | 'grading' | 'regrading' | 'transfer' | 'dismissal_ordinary' | 'dismissal_extraordinary' | 'dismissal_both' | 'dismissal_unknown' | 'protected_person' | 'other';
  receivedOn?: string | null; receivedAt?: string | null; receivedBy?: 'chair' | 'deputy' | 'other' | null; chairPrevented?: boolean | null; reachedChairOn?: string | null;
  documents?: 'complete' | 'incomplete' | 'unknown'; completedOn?: string | null;
  askedOn?: string | null; // first delivered letter asking for the papers
  extendedTo?: string | null; extendedOn?: string | null; // extendedOn: day of the agreement
  dueOn?: string | null;
}
export type Missing = 'receipt' | 'receiver' | 'reached_chair' | 'chair_prevented' | 'documents' | 'asked_in_time' | 'extension_in_time' | 'kind' | 'no_statutory_period';
export interface Period {
  key: 'week' | 'three_days' | 'set';
  missing: Missing[];
  plainEndsOn: string | null; // the count alone
  endsOn: string | null; // with § 193 BGB; null while a fact is missing
  actBy: string | null; // from the earliest day the period can have started, or an extension agreed before that; null only without a day of receipt
  targetOn: string | null; // last working day not after the plain count of actBy: reminders and "last useful meeting day"
  atOnce: boolean; // "unverzüglich": the days are only the outer limit
  lateReceipt: boolean; // after office hours: a note, never another date
}

export function periodsOf(f: Facts, p: Place): Period[] {
  const off = (d: string) => [0, 6].includes(at(d).getUTCDay()) || holidays(Number(d.slice(0, 4)), p.land, p.local).has(d);
  const next = (d: string) => { while (off(d)) d = add(d, 1); return d; };
  const before = (d: string) => { while (off(d)) d = add(d, -1); return d; };
  const late = !!f.receivedAt && !!p.closesAt && f.receivedAt >= p.closesAt;
  if (f.kind === 'other') return f.dueOn ? [{ key: 'set', missing: [], plainEndsOn: f.dueOn, endsOn: f.dueOn, actBy: f.dueOn, targetOn: before(f.dueOn), atOnce: false, lateReceipt: false }] : [];
  const missing: Missing[] = [];
  if (!f.receivedOn) missing.push('receipt');
  if (!f.receivedBy) missing.push('receiver');
  // § 26 (2): the deputy receives for the council only while the chair is prevented; then this day counts and no later one.
  const later = f.receivedBy === 'other' || (f.receivedBy === 'deputy' && f.chairPrevented === false);
  if (f.receivedBy === 'deputy' && f.chairPrevented == null) missing.push('chair_prevented');
  if (later && !f.reachedChairOn) missing.push('reached_chair');
  if ((f.documents ?? 'unknown') !== 'complete') missing.push('documents');
  if (f.kind === 'dismissal_unknown') missing.push('kind');
  if (f.kind === 'protected_person') missing.push('no_statutory_period');
  const one = (key: 'week' | 'three_days', days: number): Period => {
    const open = [...missing], cautious = f.receivedOn ? add(f.receivedOn, days) : null, received = (later && f.reachedChairOn) || f.receivedOn;
    const first = received ? add(received, days) : null;
    // Papers that came later move the last day only if the council asked for them within the first count (BAG 7 ABR 39/11, 34 and 35).
    const completed = f.completedOn && received && f.completedOn > received ? f.completedOn : null;
    if (completed && !(f.askedOn && f.askedOn <= next(first!))) open.push('asked_in_time');
    let plain = completed ? add(completed, days) : first;
    let end = plain && next(plain), act = cautious && next(cautious), target = cautious && before(cautious);
    // An agreed extension counts only if it was agreed while the period still ran (BAG 7 ABR 39/11, 41 and 42).
    if (f.extendedTo && end && f.extendedTo > end) {
      if (!f.extendedOn || f.extendedOn > end) open.push('extension_in_time');
      else plain = end = f.extendedTo;
      if (f.extendedOn && f.extendedOn <= act!) { act = f.extendedTo; target = before(act); }
    }
    if (target && target < f.receivedOn!) target = f.receivedOn!; // three days that begin before a long weekend
    return { key, missing: open, plainEndsOn: open.length ? null : plain, endsOn: open.length ? null : end, actBy: act, targetOn: target, atOnce: key === 'three_days', lateReceipt: late };
  };
  const week = () => one('week', 7), three = () => one('three_days', 3);
  if (f.kind === 'dismissal_both') return [three(), week()];
  return [['dismissal_extraordinary', 'dismissal_unknown', 'protected_person'].includes(f.kind) ? three() : week()];
}

export interface Reply { kind: 'refuse' | 'consent' | 'concerns' | 'objection' | 'statement' | 'no_statement' | 'dispute_urgency' | 'ask_documents'; covers?: 'all' | 'week' | 'three_days'; deliveredOn?: string | null }
/** Day of the first letter that arrived and answers this period. Asking for papers or disputing the urgency answers nothing: the week keeps running. Void letters are left out by the caller. */
export const answeredOn = (p: Period, replies: Reply[]) => replies.filter((r) => r.deliveredOn && !['ask_documents', 'dispute_urgency'].includes(r.kind) && ['all', p.key].includes(r.covers ?? 'all')).map((r) => r.deliveredOn!).sort()[0];
export type State = 'unclear' | 'running' | 'last_day' | 'passed' | 'answered' | 'answered_late';
/** The state of one period on one day. An answer counts only with its recorded delivery. */
export function stateOf(p: Period, today: string, replies: Reply[] = []): State {
  const limit = p.endsOn ?? p.actBy, day = answeredOn(p, replies);
  if (day && limit) return day <= limit ? 'answered' : 'answered_late';
  if (!p.endsOn) return 'unclear';
  return today > p.endsOn ? 'passed' : today === p.endsOn ? 'last_day' : 'running';
}
const GROUPS = ['clear_up', 'today', 'coming', 'done'] as const;
/** Order and group of the list: first what somebody must clear up, then today, then by target day. The most urgent period decides. */
export function groupOf(periods: Period[], today: string, replies: Reply[] = [], provisionalOn?: string | null): (typeof GROUPS)[number] {
  const one = (p: Period) => {
    if (answeredOn(p, replies) && p.actBy) return stateOf(p, today, replies) === 'answered' ? 'done' : 'clear_up';
    if (!p.actBy || (p.endsOn ?? p.actBy) < today) return 'clear_up';
    return p.targetOn! <= today ? 'today' : 'coming';
  };
  // § 100 (2): a provisional measure wants its own answer at once; refusing the consent does not dispute the urgency.
  const urgent = provisionalOn && !replies.some((r) => r.deliveredOn && ['dispute_urgency', 'consent', 'no_statement'].includes(r.kind)) ? ['today' as const] : [];
  const all = [...periods.map(one), ...urgent];
  if (!periods.length) all.push(replies.some((r) => r.deliveredOn && r.kind !== 'ask_documents') ? 'done' : 'coming'); // kind other without a date
  return GROUPS.find((g) => all.includes(g))!;
}

// ---------- Line 1: the ten sample requests on Monday 22 March 2027, North Rhine-Westphalia, written by hand ----------
const NW: Place = { land: 'NW', closesAt: '17:00' }, today = '2027-03-22';
const base = { receivedBy: 'chair', documents: 'complete' } as const;
const rows: [string, Facts, Reply | undefined, string | null, string | null, string | null, string | null, State, string][] = [
  // name, facts, answer, plain end, end, act by, target, state, group
  ['F1', { ...base, kind: 'hiring', receivedOn: '2027-03-15', receivedAt: '10:15' }, undefined, '2027-03-22', '2027-03-22', '2027-03-22', '2027-03-22', 'last_day', 'today'],
  ['F2', { ...base, kind: 'transfer', receivedOn: '2027-03-19', receivedAt: '09:30' }, undefined, '2027-03-26', '2027-03-30', '2027-03-30', '2027-03-25', 'running', 'coming'],
  ['F3', { ...base, kind: 'dismissal_ordinary', receivedOn: '2027-03-18', receivedAt: '19:40' }, undefined, '2027-03-25', '2027-03-25', '2027-03-25', '2027-03-25', 'running', 'coming'],
  ['F4', { ...base, kind: 'dismissal_extraordinary', receivedOn: '2027-03-18', receivedAt: '11:00' }, undefined, '2027-03-21', '2027-03-22', '2027-03-22', '2027-03-19', 'last_day', 'today'],
  ['F5', { ...base, kind: 'hiring', receivedOn: '2027-03-16', documents: 'incomplete' }, undefined, null, null, '2027-03-23', '2027-03-23', 'unclear', 'coming'],
  ['F6', { ...base, kind: 'regrading' }, undefined, null, null, null, null, 'unclear', 'clear_up'],
  ['F7', { ...base, kind: 'hiring', receivedOn: '2027-03-10' }, { kind: 'refuse', deliveredOn: '2027-03-16' }, '2027-03-17', '2027-03-17', '2027-03-17', '2027-03-17', 'answered', 'done'],
  ['F8', { ...base, kind: 'grading', receivedOn: '2027-03-09' }, undefined, '2027-03-16', '2027-03-16', '2027-03-16', '2027-03-16', 'passed', 'clear_up'],
  ['F9', { ...base, kind: 'dismissal_unknown', receivedOn: '2027-03-17' }, undefined, null, null, '2027-03-22', '2027-03-19', 'unclear', 'today'],
  ['F10', { ...base, kind: 'transfer', receivedOn: '2027-03-10' }, { kind: 'refuse' }, '2027-03-17', '2027-03-17', '2027-03-17', '2027-03-17', 'passed', 'clear_up'],
  // the examples of legal.md 3.1
  ['L1', { ...base, kind: 'dismissal_ordinary', receivedOn: '2027-01-12' }, undefined, '2027-01-19', '2027-01-19', '2027-01-19', '2027-01-19', 'passed', 'clear_up'],
  ['L2', { ...base, kind: 'dismissal_ordinary', receivedOn: '2027-03-22' }, undefined, '2027-03-29', '2027-03-30', '2027-03-30', '2027-03-25', 'running', 'coming'],
  ['L3', { ...base, kind: 'dismissal_extraordinary', receivedOn: '2027-01-13' }, undefined, '2027-01-16', '2027-01-18', '2027-01-18', '2027-01-15', 'passed', 'clear_up'],
  // handed to another member on Tuesday, reached the chair on Thursday: the later day ends the period, the earlier one is the day to act by
  ['R1', { ...base, kind: 'hiring', receivedBy: 'other', receivedOn: '2027-03-16' }, undefined, null, null, '2027-03-23', '2027-03-23', 'unclear', 'coming'],
  ['R2', { ...base, kind: 'hiring', receivedBy: 'other', receivedOn: '2027-03-16', reachedChairOn: '2027-03-18' }, undefined, '2027-03-25', '2027-03-25', '2027-03-23', '2027-03-23', 'running', 'coming'],
  // missing papers, asked for on 17 March, arrived on 19 March: Good Friday again
  ['R3', { ...base, kind: 'hiring', receivedOn: '2027-03-16', askedOn: '2027-03-17', completedOn: '2027-03-19' }, undefined, '2027-03-26', '2027-03-30', '2027-03-23', '2027-03-23', 'running', 'coming'],
  // answered after the day to act by while the facts are unclear: not shown as done
  ['R4', { ...base, kind: 'hiring', receivedOn: '2027-03-09', documents: 'unknown' }, { kind: 'refuse', deliveredOn: '2027-03-18' }, null, null, '2027-03-16', '2027-03-16', 'answered_late', 'clear_up'],
  // papers completed, but nobody asked for them in time: the first receipt may still count
  ['R5', { ...base, kind: 'hiring', receivedOn: '2027-03-16', completedOn: '2027-03-19' }, undefined, null, null, '2027-03-23', '2027-03-23', 'unclear', 'coming'],
  // the letter asking for papers arrived: the week keeps running
  ['R6', { ...base, kind: 'hiring', receivedOn: '2027-03-15' }, { kind: 'ask_documents', deliveredOn: '2027-03-17' }, '2027-03-22', '2027-03-22', '2027-03-22', '2027-03-22', 'last_day', 'today'],
  // extension agreed on the last day, one day too late, and without the day of the agreement
  ['R7', { ...base, kind: 'hiring', receivedOn: '2027-03-10', extendedTo: '2027-03-31', extendedOn: '2027-03-17' }, undefined, '2027-03-31', '2027-03-31', '2027-03-31', '2027-03-31', 'running', 'coming'],
  ['R8', { ...base, kind: 'hiring', receivedOn: '2027-03-10', extendedTo: '2027-03-31', extendedOn: '2027-03-18' }, undefined, null, null, '2027-03-17', '2027-03-17', 'unclear', 'clear_up'],
  ['R9', { ...base, kind: 'hiring', receivedOn: '2027-03-16', extendedTo: '2027-03-31' }, undefined, null, null, '2027-03-23', '2027-03-23', 'unclear', 'coming'],
  // deputy: chair prevented, then her day counts and the later one is ignored; chair there, then the later one; not known, then no last day
  ['V1', { ...base, kind: 'hiring', receivedBy: 'deputy', chairPrevented: true, receivedOn: '2027-03-16', reachedChairOn: '2027-03-18' }, undefined, '2027-03-23', '2027-03-23', '2027-03-23', '2027-03-23', 'running', 'coming'],
  ['V2', { ...base, kind: 'hiring', receivedBy: 'deputy', chairPrevented: false, receivedOn: '2027-03-16', reachedChairOn: '2027-03-18' }, undefined, '2027-03-25', '2027-03-25', '2027-03-23', '2027-03-23', 'running', 'coming'],
  ['V3', { ...base, kind: 'hiring', receivedBy: 'deputy', receivedOn: '2027-03-16', reachedChairOn: '2027-03-18' }, undefined, null, null, '2027-03-23', '2027-03-23', 'unclear', 'coming'],
  // three days over Easter, received on Good Friday: the target day never lies before the receipt
  ['V4', { ...base, kind: 'dismissal_extraordinary', receivedOn: '2027-03-26' }, undefined, '2027-03-29', '2027-03-30', '2027-03-30', '2027-03-26', 'running', 'coming'],
];
for (const [name, facts, answer, plain, end, act, target, state, group] of rows) {
  const p = periodsOf(facts, NW)[0]!;
  assert.deepEqual([p.plainEndsOn, p.endsOn, p.actBy, p.targetOn, stateOf(p, today, answer && [answer]), groupOf([p], today, answer && [answer])], [plain, end, act, target, state, group], name);
}
assert.equal(periodsOf(rows[2]![1], NW)[0]!.lateReceipt, true);
assert.deepEqual(periodsOf({ ...base, kind: 'dismissal_both', receivedOn: '2027-01-13' }, NW).map((p) => p.endsOn), ['2027-01-18', '2027-01-20']);
// Both dismissals in one letter of the employer: every period needs its own answer; the most urgent one places the case
const both = periodsOf({ ...base, kind: 'dismissal_both', receivedOn: '2027-03-18' }, NW), concerns: Reply = { kind: 'concerns', covers: 'three_days', deliveredOn: '2027-03-22' };
assert.deepEqual(both.map((p) => stateOf(p, today, [concerns])), ['answered', 'running']);
assert.deepEqual([[], [concerns], [concerns, { kind: 'objection', covers: 'week', deliveredOn: '2027-03-22' } as Reply]].map((a) => groupOf(both, today, a)), ['today', 'coming', 'done']);
// Provisional measure: today until the urgency is disputed, whatever the week says; a refusal does not do that
const running = periodsOf({ ...base, kind: 'hiring', receivedOn: '2027-03-19' }, NW), refusal: Reply = { kind: 'refuse', deliveredOn: '2027-03-22' };
assert.deepEqual([[], [refusal], [refusal, { kind: 'dispute_urgency', deliveredOn: '2027-03-22' } as Reply]].map((a) => groupOf(running, today, a, '2027-03-19')), ['today', 'today', 'done']);
// kind other: a date set by the sender, or none
assert.equal(groupOf(periodsOf({ kind: 'other' }, NW), today), 'coming');
assert.equal(groupOf(periodsOf({ kind: 'other', dueOn: '2027-04-12' }, NW), today, [{ kind: 'statement', deliveredOn: '2027-04-09' }]), 'done');
// Any receipt of three years, any state: the last day is a working day and never before the plain end, the target day lies between receipt and plain end
for (let d = '2026-01-01'; d < '2029-01-01'; d = add(d, 1)) for (const land of ['NW', 'BE', 'BY', 'SN', 'MV'] as const) for (const kind of ['hiring', 'dismissal_extraordinary'] as const) {
  const p = periodsOf({ ...base, kind, receivedOn: d }, { land })[0]!;
  assert.ok(p.endsOn! >= p.plainEndsOn! && ![0, 6].includes(at(p.endsOn!).getUTCDay()) && !holidays(Number(p.endsOn!.slice(0, 4)), land).has(p.endsOn!) && p.targetOn! >= d && p.targetOn! <= p.plainEndsOn!, `${d} ${land} ${kind}`);
}
// Corpus Christi, Thursday 27 May 2027: a holiday in North Rhine-Westphalia, not in Berlin; in Saxony only where the council ticked it
const may = { ...base, kind: 'hiring', receivedOn: '2027-05-20' } as const;
assert.equal(periodsOf(may, NW)[0]!.endsOn, '2027-05-28');
assert.equal(periodsOf(may, { land: 'BE' })[0]!.endsOn, '2027-05-27');
assert.equal(periodsOf(may, { land: 'SN' })[0]!.endsOn, '2027-05-27');
assert.equal(periodsOf(may, { land: 'SN', local: ['corpus_christi'] })[0]!.endsOn, '2027-05-28');
// Christmas over the turn of the year: Friday 25 December 2026 to Monday 28 December 2026; New Year's Day 2027 is a Friday
assert.equal(periodsOf({ ...base, kind: 'hiring', receivedOn: '2026-12-18' }, NW)[0]!.endsOn, '2026-12-28');
assert.equal(periodsOf({ ...base, kind: 'hiring', receivedOn: '2026-12-25' }, NW)[0]!.endsOn, '2027-01-04');
// Day of repentance is the Wednesday before 23 November: 18 November 2026, 17 November 2027, 22 November 2028
for (const d of ['2026-11-18', '2027-11-17', '2028-11-22']) assert.ok(holidays(Number(d.slice(0, 4)), 'SN').has(d), d);
// Order of the first list: clear up (no receipt first), today, then by target day
const order = rows.slice(0, 10).map(([n, f, a]) => ({ n, p: periodsOf(f, NW)[0]!, a })).sort((x, y) =>
  GROUPS.indexOf(groupOf([x.p], today, x.a && [x.a])) - GROUPS.indexOf(groupOf([y.p], today, y.a && [y.a])) || (x.p.targetOn ?? '').localeCompare(y.p.targetOn ?? '') || (x.p.actBy ?? '').localeCompare(y.p.actBy ?? ''));
assert.deepEqual(order.map((x) => x.n), ['F6', 'F8', 'F10', 'F4', 'F9', 'F1', 'F5', 'F3', 'F2', 'F7']);
console.log(`${rows.length} requests, two periods, provisional measure, holidays and order match`);
