import type { Election, Gender, StandInRule } from './common.ts';

/** Why the app does not name a substitute by itself (design section 3.3). `minimum_missing`: nobody entered how many seats the minority needs, 0 included. */
export const BY_HAND = ['list_used_up', 'equal_votes', 'place_missing', 'gender_missing', 'minimum_missing', 'minority_minimum', 'nobody_left'] as const;
export type ByHand = (typeof BY_HAND)[number];
/** Why somebody was passed over. */
export const PASSED_OVER = ['absent', 'declined', 'stands_in_already', 'affected'] as const;
export type PassedOver = (typeof PASSED_OVER)[number];

/** Somebody to invite, or `byHand` with the facts; the two exclude each other. `null` = no substitute at all ("could come but does not"). */
export interface StandInProposal {
  candidate: { mandateId: string; name: string; rule: Exclude<StandInRule, 'by_hand'> } | null;
  byHand: ByHand | null;
  passedOver: { mandateId: string; name: string; why: PassedOver }[];
}

export interface Seat { mandateId: string; name: string; listLabel: string | null; listPlace: number | null; votes: number | null; gender: Gender | null }
export interface StandInFacts {
  election: Election;
  /** § 15 (2) BetrVG; null = not entered */
  minorityGender: 'f' | 'm' | null;
  minorityMin: number | null;
  member: Seat;
  substitutes: readonly (Seat & { why?: PassedOver })[];
  /** Everybody else who sits there on paper, stand-ins included. */
  others: readonly Pick<Seat, 'gender'>[];
}

/**
 * Who follows (§ 25 (2) BetrVG), only in the simple case: the next free place of the same list, or the most votes, and the
 * minority keeps its seats. In every other case it says which fact stops it, and never goes on to another list by itself.
 */
export function standInFor(f: StandInFacts): StandInProposal {
  const lists = f.election === 'lists';
  // Somebody without a list could belong to this one.
  const line = f.substitutes.filter((s) => !lists || s.listLabel === null || s.listLabel === f.member.listLabel);
  const rank = (s: Seat) => (lists ? (s.listLabel === null ? null : s.listPlace) : s.votes === null ? null : -s.votes);
  const passed = line.filter((s) => s.why);
  const named = (l: typeof passed) => l.map((s) => ({ mandateId: s.mandateId, name: s.name, why: s.why! }));
  const byHand = (why: ByHand): StandInProposal => ({ candidate: null, byHand: why, passedOver: named(passed) });

  const free = line.filter((s) => !s.why).sort((a, b) => (rank(a) ?? 0) - (rank(b) ?? 0));
  if (lists && f.member.listLabel === null) return byHand('place_missing');
  const next = free[0];
  if (!next) return byHand(lists ? 'list_used_up' : 'nobody_left');
  if (free.some((s) => rank(s) === null)) return byHand('place_missing');
  if (free[1] && rank(free[1]) === rank(next)) return byHand('equal_votes');

  if (f.minorityGender === null || f.minorityMin === null) return byHand('minimum_missing');
  const there = [...f.others, next];
  const sure = there.filter((s) => s.gender === f.minorityGender).length, unknown = there.filter((s) => s.gender === null).length;
  if (sure < f.minorityMin) return byHand(sure + unknown < f.minorityMin ? 'minority_minimum' : 'gender_missing');

  // Named are those who would have come first.
  return { candidate: { mandateId: next.mandateId, name: next.name, rule: lists ? 'next_on_list' : 'by_votes' }, byHand: null, passedOver: named(passed.filter((s) => (rank(s) ?? -Infinity) <= rank(next)!)) };
}
