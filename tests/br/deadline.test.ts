import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/shared/dates.ts';
import { type CaseKind, LANDS } from '../../src/shared/br/common.ts';
import { byUrgency, type Facts, groupOf, periodsOf, type Place, type Reply, type State, stateOf, wordOf } from '../../src/shared/br/deadline.ts';
import { easter, HOLIDAY_ACTS, holidays } from '../../src/shared/br/holidays.ts';

const NW: Place = { land: 'NW', closesAt: '17:00' };
const today = '2027-03-22';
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
  ['R1', { ...base, kind: 'hiring', receivedBy: 'other', receiverEntitled: false, receivedOn: '2027-03-16' }, undefined, null, null, '2027-03-23', '2027-03-23', 'unclear', 'coming'],
  ['R2', { ...base, kind: 'hiring', receivedBy: 'other', receiverEntitled: false, receivedOn: '2027-03-16', reachedChairOn: '2027-03-18' }, undefined, '2027-03-25', '2027-03-25', '2027-03-23', '2027-03-23', 'running', 'coming'],
  // missing papers, asked for on 17 March, arrived on 19 March: Good Friday again
  ['R3', { ...base, kind: 'hiring', receivedOn: '2027-03-16', askedOn: '2027-03-17', completedOn: '2027-03-19' }, undefined, '2027-03-26', '2027-03-30', '2027-03-23', '2027-03-23', 'running', 'coming'],
  // answered after the day to act by while the facts are unclear: not shown as done
  ['R4', { ...base, kind: 'hiring', receivedOn: '2027-03-09', documents: 'unknown' }, { kind: 'refuse', deliveredOn: '2027-03-18' }, null, null, '2027-03-16', '2027-03-16', 'answered_unclear', 'clear_up'],
  // papers completed, but nobody asked for them in time: the first receipt may still count
  ['R5', { ...base, kind: 'hiring', receivedOn: '2027-03-16', completedOn: '2027-03-19' }, undefined, null, null, '2027-03-23', '2027-03-23', 'unclear', 'coming'],
  // the letter asking for them arrived after the papers did: it cannot have brought them
  ['R10', { ...base, kind: 'hiring', receivedOn: '2027-03-15', askedOn: '2027-03-19', completedOn: '2027-03-18' }, undefined, null, null, '2027-03-22', '2027-03-22', 'unclear', 'today'],
  // a dismissal: papers that come later never move the last day, asked for or not (BAG 2 AZR 736/13)
  ['R11', { ...base, kind: 'dismissal_ordinary', receivedOn: '2027-03-16', askedOn: '2027-03-17', completedOn: '2027-04-04' }, undefined, '2027-03-23', '2027-03-23', '2027-03-23', '2027-03-23', 'running', 'coming'],
  // the letter asking for papers arrived: the week keeps running
  ['R6', { ...base, kind: 'hiring', receivedOn: '2027-03-15' }, { kind: 'ask_documents', deliveredOn: '2027-03-17' }, '2027-03-22', '2027-03-22', '2027-03-22', '2027-03-22', 'last_day', 'today'],
  // extension agreed on the last day, one day too late, and without the day of the agreement
  ['R7', { ...base, kind: 'hiring', receivedOn: '2027-03-10', extendedTo: '2027-03-31', extendedOn: '2027-03-17' }, undefined, '2027-03-31', '2027-03-31', '2027-03-31', '2027-03-31', 'running', 'coming'],
  ['R8', { ...base, kind: 'hiring', receivedOn: '2027-03-10', extendedTo: '2027-03-31', extendedOn: '2027-03-18' }, undefined, null, null, '2027-03-17', '2027-03-17', 'unclear', 'clear_up'],
  ['R9', { ...base, kind: 'hiring', receivedOn: '2027-03-16', extendedTo: '2027-03-31' }, undefined, null, null, '2027-03-23', '2027-03-23', 'unclear', 'coming'],
  // deputy: chair prevented, then her day counts and the later one is ignored; chair there, then the later one; not known, then no last day
  ['V1', { ...base, kind: 'hiring', receivedBy: 'deputy', chairPrevented: true, receivedOn: '2027-03-16', reachedChairOn: '2027-03-18' }, undefined, '2027-03-23', '2027-03-23', '2027-03-23', '2027-03-23', 'running', 'coming'],
  ['V2', { ...base, kind: 'hiring', receivedBy: 'deputy', chairPrevented: false, receiverEntitled: false, receivedOn: '2027-03-16', reachedChairOn: '2027-03-18' }, undefined, '2027-03-25', '2027-03-25', '2027-03-23', '2027-03-23', 'running', 'coming'],
  ['V3', { ...base, kind: 'hiring', receivedBy: 'deputy', receivedOn: '2027-03-16', reachedChairOn: '2027-03-18' }, undefined, null, null, '2027-03-23', '2027-03-23', 'unclear', 'coming'],
  // three days over Easter, received on Good Friday: the target day never lies before the receipt
  ['V4', { ...base, kind: 'dismissal_extraordinary', receivedOn: '2027-03-26' }, undefined, '2027-03-29', '2027-03-30', '2027-03-30', '2027-03-26', 'running', 'coming'],
];
const first = (f: Facts, p = NW) => periodsOf(f, p)[0]!;

/** Worked examples of the legal review of 29 December 2026: facts by hand, place Brandenburg unless named. Per period: last day, day to act by, day of the reminder. */
const REVIEW: [string, Facts, [string | null, string, string][], Place?][] = [
  ['1 ordinary', { ...base, kind: 'dismissal_ordinary', receivedOn: '2027-01-12' }, [['2027-01-19', '2027-01-19', '2027-01-19']]],
  ['2 extraordinary over a weekend', { ...base, kind: 'dismissal_extraordinary', receivedOn: '2027-01-13' }, [['2027-01-18', '2027-01-18', '2027-01-15']]],
  ['3 transfer over Easter', { ...base, kind: 'transfer', receivedOn: '2027-03-19' }, [['2027-03-30', '2027-03-30', '2027-03-25']], NW],
  ['4 extraordinary to a Sunday', { ...base, kind: 'dismissal_extraordinary', receivedOn: '2027-03-18' }, [['2027-03-22', '2027-03-22', '2027-03-19']]],
  ['5 Corpus Christi', { ...base, kind: 'hiring', receivedOn: '2027-05-20' }, [['2027-05-28', '2027-05-28', '2027-05-26']], NW],
  ['5b the same in Hamburg', { ...base, kind: 'hiring', receivedOn: '2027-05-20' }, [['2027-05-27', '2027-05-27', '2027-05-27']], { land: 'HH' }],
  ['6 hiring', { ...base, kind: 'hiring', receivedOn: '2027-03-15' }, [['2027-03-22', '2027-03-22', '2027-03-22']]],
  ['7 both dismissals', { ...base, kind: 'dismissal_both', receivedOn: '2027-01-11' }, [['2027-01-14', '2027-01-14', '2027-01-14'], ['2027-01-18', '2027-01-18', '2027-01-18']]],
  ['8 § 103', { ...base, kind: 'protected_person', receivedOn: '2027-01-11' }, [[null, '2027-01-14', '2027-01-14']]],
  ['9 another member, who could not take it', { ...base, kind: 'dismissal_ordinary', receivedBy: 'other', receiverEntitled: false, receivedOn: '2027-02-08', reachedChairOn: '2027-02-10' }, [['2027-02-17', '2027-02-15', '2027-02-15']]],
  ['9 another member, who could', { ...base, kind: 'dismissal_ordinary', receivedBy: 'other', receiverEntitled: true, receivedOn: '2027-02-08' }, [['2027-02-15', '2027-02-15', '2027-02-15']]],
  ['9 another member, nobody knows', { ...base, kind: 'dismissal_ordinary', receivedBy: 'other', receivedOn: '2027-02-08', reachedChairOn: '2027-02-10' }, [[null, '2027-02-15', '2027-02-15']]],
  ['10 before New Year', { ...base, kind: 'hiring', receivedOn: '2027-12-23' }, [['2027-12-30', '2027-12-30', '2027-12-30']]],
  ['11 extraordinary at Christmas', { ...base, kind: 'dismissal_extraordinary', receivedOn: '2027-12-23' }, [['2027-12-27', '2027-12-27', '2027-12-24']]],
  ['12 papers not confirmed', { kind: 'hiring', receivedBy: 'chair', receivedOn: '2027-03-15' }, [[null, '2027-03-22', '2027-03-22']]],
  ['13 papers later, asked in time', { ...base, kind: 'hiring', receivedOn: '2027-03-15', askedOn: '2027-03-17', completedOn: '2027-03-19' }, [['2027-03-30', '2027-03-22', '2027-03-22']]],
  ['14 extension to a holiday stays', { ...base, kind: 'hiring', receivedOn: '2027-03-15', extendedTo: '2027-03-26', extendedOn: '2027-03-19' }, [['2027-03-26', '2027-03-26', '2027-03-25']]],
  ['F6 extraordinary with a run-out period', { ...base, kind: 'dismissal_run_out', receivedOn: '2027-01-11' }, [['2027-01-18', '2027-01-18', '2027-01-18']]],
  ['F6 without one', { ...base, kind: 'dismissal_extraordinary', receivedOn: '2027-01-11' }, [['2027-01-14', '2027-01-14', '2027-01-14']]],
  ['F7 extension of a dismissal', { ...base, kind: 'dismissal_ordinary', receivedOn: '2027-02-08', extendedTo: '2027-02-19', extendedOn: '2027-02-11' }, [['2027-02-19', '2027-02-19', '2027-02-19']]],
  // One date for two periods: only the week moves, the three days stay on the cautious side.
  ['F7 extension with both dismissals', { ...base, kind: 'dismissal_both', receivedOn: '2027-02-08', extendedTo: '2027-02-19', extendedOn: '2027-02-10' }, [['2027-02-11', '2027-02-11', '2027-02-11'], ['2027-02-19', '2027-02-19', '2027-02-19']]],
];
describe('worked examples of the legal review', () => {
  it.each(REVIEW)('%s', (_name, facts, want, place = { land: 'BB' }) => {
    expect(periodsOf(facts, place).map((p) => [p.endsOn, p.actBy, p.targetOn])).toEqual(want);
  });

  it('F7: names the rule of the extension', () => {
    const rule = (kind: CaseKind) => first({ ...base, kind, receivedOn: '2027-02-08', extendedTo: '2027-02-19', extendedOn: '2027-02-10' }).steps.find((s) => s.key === 'extended')?.rule;
    expect([rule('hiring'), rule('dismissal_ordinary')]).toEqual(['BAG 7 ABR 39/11', 'BAG 2 AZR 561/85']);
  });

  it('F4, F8: says neither "in time" nor "too late" where the last day is not known', () => {
    const guarded: Facts = { ...base, kind: 'protected_person', receivedOn: '2027-01-11' }, unclear: Facts = { ...base, kind: 'dismissal_ordinary', receivedBy: 'other', receivedOn: '2027-02-08', reachedChairOn: '2027-02-10' };
    const at = (f: Facts, deliveredOn: string) => { const r: Reply[] = [{ kind: 'consent', deliveredOn }], p = first(f); return [stateOf(p, deliveredOn, r), groupOf([p], deliveredOn, r), wordOf(p, f.kind, deliveredOn, r)?.voice]; };
    expect(at(guarded, '2027-01-18')).toEqual(['answered_unclear', 'done', undefined]);
    expect(at(unclear, '2027-02-16')).toEqual(['answered_unclear', 'clear_up', 'silent']);
    expect(at(unclear, '2027-02-15')).toEqual(['answered_unclear', 'done', 'own']);
  });
});

describe('deadlines of the worked example', () => {
  it.each(rows)('%s', (_name, facts, answer, plain, end, act, target, state, group) => {
    const p = first(facts), replies = answer && [answer];
    expect([p.plainEndsOn, p.endsOn, p.actBy, p.targetOn, stateOf(p, today, replies), groupOf([p], today, replies)]).toEqual([plain, end, act, target, state, group]);
  });

  it('notes a receipt after office hours and moves nothing', () => {
    expect(first(rows[2]![1]).lateReceipt).toBe(true);
    expect(first({ ...rows[2]![1], receivedAt: '09:00' }).endsOn).toBe(first(rows[2]![1]).endsOn);
  });

  it('keeps two periods apart when one letter holds both dismissals', () => {
    expect(periodsOf({ ...base, kind: 'dismissal_both', receivedOn: '2027-01-13' }, NW).map((p) => p.endsOn)).toEqual(['2027-01-18', '2027-01-20']);
    const both = periodsOf({ ...base, kind: 'dismissal_both', receivedOn: '2027-03-18' }, NW);
    const concerns: Reply = { kind: 'concerns', covers: 'three_days', deliveredOn: '2027-03-22' }, objection: Reply = { kind: 'objection', covers: 'week', deliveredOn: '2027-03-22' };
    expect(both.map((p) => stateOf(p, today, [concerns]))).toEqual(['answered', 'running']);
    expect([[], [concerns], [concerns, objection]].map((a) => groupOf(both, today, a))).toEqual(['today', 'coming', 'done']);
  });

  it('keeps a provisional measure under today until its urgency is disputed', () => {
    const p = periodsOf({ ...base, kind: 'hiring', receivedOn: '2027-03-19' }, NW);
    const refuse: Reply = { kind: 'refuse', deliveredOn: '2027-03-22' }, dispute: Reply = { kind: 'dispute_urgency', deliveredOn: '2027-03-22' };
    expect([[], [refuse], [refuse, dispute]].map((a) => groupOf(p, today, a, '2027-03-19'))).toEqual(['today', 'today', 'done']);
  });

  it('takes the date of the sender for other requests, or none', () => {
    expect(groupOf(periodsOf({ kind: 'other' }, NW), today)).toBe('coming');
    expect(groupOf(periodsOf({ kind: 'other', dueOn: '2027-04-12' }, NW), today, [{ kind: 'statement', deliveredOn: '2027-04-09' }])).toBe('done');
  });

  it('orders the list: clear up, today, then by target day', () => {
    const list = rows.slice(0, 10).map(([name, f, a]) => { const periods = periodsOf(f, NW); return { name, periods, group: groupOf(periods, today, a && [a]) }; });
    expect(list.sort(byUrgency).map((x) => x.name)).toEqual(['F6', 'F8', 'F10', 'F4', 'F9', 'F1', 'F5', 'F3', 'F2', 'F7']);
  });

  it('explains every day it moves', () => {
    expect(first(rows[1]![1]).steps.map((s) => [s.key, s.day, s.holiday])).toEqual([
      ['received', '2027-03-19', undefined], ['counted', '2027-03-26', undefined], ['holiday', '2027-03-26', 'good_friday'],
      ['weekend', '2027-03-27', undefined], ['weekend', '2027-03-28', undefined], ['holiday', '2027-03-29', 'easter_monday'], ['last_day', '2027-03-30', undefined],
    ]);
  });
});

describe('holidays', () => {
  it('has an act for every state', () => expect(Object.keys(HOLIDAY_ACTS).sort()).toEqual([...LANDS].sort()));

  // PTB, "Wann ist Ostern?" (to 2031), and US Census Bureau, Easter dates (to 2040); both read on 28 December 2026.
  it('knows Easter from 2026 to 2040', () => {
    expect(Array.from({ length: 15 }, (_, i) => easter(2026 + i).slice(5))).toEqual(['04-05', '03-28', '04-16', '04-01', '04-21', '04-13', '03-28', '04-17', '04-09', '03-25', '04-13', '04-05', '04-25', '04-10', '04-01']);
  });

  it('knows Corpus Christi per state, and in Saxony only where it is ticked', () => {
    const may = { ...base, kind: 'hiring', receivedOn: '2027-05-20' } as const;
    expect([NW, { land: 'BE' }, { land: 'SN' }, { land: 'SN', local: ['corpus_christi'] }].map((p) => first(may, p as Place).endsOn)).toEqual(['2027-05-28', '2027-05-27', '2027-05-27', '2027-05-28']);
  });

  it('gets over Christmas and the turn of the year', () => {
    expect(['2026-12-18', '2026-12-25'].map((receivedOn) => first({ ...base, kind: 'hiring', receivedOn }).endsOn)).toEqual(['2026-12-28', '2027-01-04']);
  });

  it('puts the day of repentance on the Wednesday before 23 November, in Saxony only', () => {
    for (const d of ['2026-11-18', '2027-11-17', '2028-11-22']) {
      expect(holidays(Number(d.slice(0, 4)), 'SN').get(d)).toBe('repentance');
      expect(holidays(Number(d.slice(0, 4)), 'ST').has(d)).toBe(false);
    }
  });
});

describe('any request', () => {
  const KINDS: CaseKind[] = ['hiring', 'grading', 'regrading', 'transfer', 'dismissal_ordinary', 'dismissal_extraordinary', 'dismissal_run_out', 'dismissal_both'];
  const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();

  it('ends on a working day, never before the plain count, over every day of three years', () => {
    // Covers the turn of the year, the leap day of 2028 and both clock changes of each year.
    for (let day = '2026-01-01'; day < '2029-01-01'; day = addDays(day, 1)) for (const land of LANDS) for (const kind of ['hiring', 'dismissal_extraordinary'] as const) {
      const p = first({ ...base, kind, receivedOn: day }, { land }), at = `${day} ${land} ${kind}`;
      if (p.plainEndsOn !== addDays(day, kind === 'hiring' ? 7 : 3) || p.endsOn! < p.plainEndsOn || [0, 6].includes(weekday(p.endsOn!)) || holidays(Number(p.endsOn!.slice(0, 4)), land).has(p.endsOn!)
        || p.targetOn! < day || p.targetOn! > p.plainEndsOn) expect.fail(at);
    }
  });

  it('never shows a last day while a needed fact is missing, but always the day to act by', () => {
    let seed = 20270322; // a fixed sequence, so a failure can be repeated
    const pick = <T>(l: readonly T[]) => { seed = (seed * 48271) % 2147483647; return l[seed % l.length]!; };
    for (let i = 0; i < 20_000; i++) {
      const receivedOn = pick([null, addDays('2026-06-01', pick([...Array(900).keys()]))]);
      const after = (n: number) => (receivedOn ? pick([null, addDays(receivedOn, pick([...Array(n).keys()]))]) : null);
      const f: Facts = { kind: pick(KINDS), receivedOn, receivedBy: pick(['chair', 'deputy', 'other', null]), chairPrevented: pick([true, false, null]), receiverEntitled: pick([true, false, null]), reachedChairOn: after(5), documents: pick(['complete', 'incomplete', 'unknown']), completedOn: after(10), askedOn: after(6), extendedTo: after(30), extendedOn: after(12) };
      for (const p of periodsOf(f, { land: pick(LANDS) })) {
        const at = JSON.stringify({ f, p });
        if ((p.endsOn === null) !== p.missing.length > 0) expect.fail(at);
        if (p.endsOn && p.actBy! > p.endsOn) expect.fail(at); // the cautious day never lies behind the last day
        if (!!receivedOn !== !!p.actBy) expect.fail(at);
        const w = wordOf(p, f.kind, addDays(receivedOn ?? '2026-06-01', 4))!;
        if ((w.level === null) !== (p.endsOn === null)) expect.fail(at);
      }
    }
  });
});

describe('the answer word', () => {
  const word = (f: Facts, day: string, replies: Reply[] = []) => wordOf(first(f), f.kind, day, replies);
  const F1 = rows[0]![1];
  it('fills day by day and is full after the last day', () => {
    expect(['2027-03-15', '2027-03-16', '2027-03-19', '2027-03-22', '2027-03-23', '2027-04-20'].map((d) => word(F1, d)!.days!.gone)).toEqual([0, 0, 3, 6, 7, 7]);
    expect(word(F1, '2027-03-22')).toEqual({ word: 'yes', voice: 'silent', level: 6 / 7, days: { gone: 6, total: 7 }, lastDay: '2027-03-22', missing: null });
    expect(Math.round(word(F1, '2027-03-22')!.level! * 100)).toBe(86);
  });
  it('says nothing, not yes, when an extraordinary dismissal stays unanswered', () => expect(word({ ...base, kind: 'dismissal_extraordinary', receivedOn: '2027-03-18' }, today)!.word).toBe('nothing'));
  it('has no level while a fact is missing', () => expect(word(rows[4]![1], today)).toMatchObject({ level: null, days: null, missing: 'documents', lastDay: '2027-03-23' }));
  it('becomes the council\'s own once the answer has arrived in time, and stays full when it came too late', () => {
    expect(word(F1, today, [{ kind: 'refuse', deliveredOn: '2027-03-22' }])).toMatchObject({ word: 'no', voice: 'own' });
    expect(word(F1, today, [{ kind: 'consent', deliveredOn: '2027-03-18' }])).toMatchObject({ word: 'yes', voice: 'own' });
    expect(word(F1, '2027-03-24', [{ kind: 'refuse', deliveredOn: '2027-03-23' }])).toMatchObject({ word: 'yes', voice: 'silent', level: 1 });
    expect(word(F1, today, [{ kind: 'refuse' }])!.voice).toBe('silent'); // written, not delivered
  });
  it('is silent where silence means something else', () => expect(['other', 'protected_person'].map((kind) => word({ ...base, kind: kind as CaseKind, receivedOn: '2027-03-15', dueOn: '2027-03-20' }, today))).toEqual([null, null]));
});
