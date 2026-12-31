import type { Majority } from './common.ts';

export interface Votes {
  /** Seats, or the smaller number set with a reason: the quorum of § 33 (2) counts against it. */
  base: number;
  /** People who can vote on this item. */
  present: number;
  majority: Majority;
  yes: number; no: number; abstained: number;
  jav?: { present: number; yes: number };
}
export type Outcome = 'adopted' | 'rejected' | 'votes_exceed_present' | 'no_quorum';
export interface VoteResult { outcome: Outcome; took: number; /** Votes for it that are needed. */ needed: number }

/**
 * The result while somebody types. Mirror of the trigger br_resolution_compute, which alone writes the stored result (§ 33);
 * tests/br/votes.test.ts runs every combination up to nine seats through both.
 */
export function resultOf(v: Votes): VoteResult {
  const took = v.yes + v.no + v.abstained, all = v.present + (v.jav?.present ?? 0), yes = v.yes + (v.jav?.yes ?? 0);
  // Of those present: an abstention works like a no, a tie rejects.
  const needed = v.majority === 'simple' ? Math.floor(all / 2) + 1 : v.majority === 'all_members' ? Math.floor(v.base / 2) + 1 : Math.ceil((3 * v.base) / 4);
  const outcome = took > v.present ? 'votes_exceed_present' : 2 * took < v.base ? 'no_quorum' : yes >= needed ? 'adopted' : 'rejected';
  return { outcome, took, needed };
}
