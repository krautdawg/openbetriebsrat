import { describe, expect, it } from 'vitest';
import { type PassedOver, standInFor, type StandInFacts, type Seat } from '../../../src/shared/br/standIn.ts';

/** The rule of design section 3.3 on the council of section 8, without a database. */
const COUNCIL = 'Otto A1m, Lena A2f, Hanno A3m, Paul A4m, Käthe B1f, Axel B2m, Bodo C1m', SUBSTITUTES = 'Emil A5m, Frieda A6f, Gerd C2m';
const seats = (text: string): Seat[] => text.split(', ').map((s) => {
  const [, name, listLabel, place, gender] = /^(\S+) (\w)(\d+)(\w)$/.exec(s)!;
  return { mandateId: name!, name: name!, listLabel: listLabel!, listPlace: Number(place), votes: 100 - Number(place), gender: gender === 'f' ? 'f' : 'm' };
});
const ask = (name: string, more: Partial<StandInFacts> = {}, why: Record<string, PassedOver> = {}, change: Record<string, Partial<Seat>> = {}) => {
  const [council, substitutes] = [COUNCIL, SUBSTITUTES].map((l) => seats(l).map((s) => ({ ...s, ...change[s.name] })));
  return standInFor({ election: 'lists', minorityGender: 'f', minorityMin: 2, member: council!.find((s) => s.name === name)!, others: council!.filter((s) => s.name !== name), substitutes: substitutes!.map((s) => ({ ...s, why: why[s.name] })), ...more });
};
const said = (p: ReturnType<typeof ask>) => p.candidate?.name ?? p.byHand;

describe('who stands in', () => {
  it('takes the next place on the same list', () => {
    expect(ask('Hanno')).toEqual({ candidate: { mandateId: 'Emil', name: 'Emil', rule: 'next_on_list' }, byHand: null, passedOver: [] });
    expect(said(ask('Bodo'))).toBe('Gerd');
  });

  it('leaves it to the council when the minority would lose a seat, a list is used up, or the minimum is unknown', () => {
    expect(said(ask('Lena'))).toBe('minority_minimum');
    expect(ask('Axel')).toEqual({ candidate: null, byHand: 'list_used_up', passedOver: [] });
    expect(said(ask('Hanno', { minorityGender: null, minorityMin: null }))).toBe('minimum_missing');
    expect(said(ask('Lena', { minorityMin: 0 }))).toBe('Emil');
  });

  it('passes over who cannot come, says why, and names only those who would have been first', () => {
    expect(ask('Paul', {}, { Emil: 'stands_in_already', Gerd: 'absent' })).toEqual({ candidate: { mandateId: 'Frieda', name: 'Frieda', rule: 'next_on_list' }, byHand: null, passedOver: [{ mandateId: 'Emil', name: 'Emil', why: 'stands_in_already' }] });
    expect(ask('Hanno', {}, { Frieda: 'absent' }).passedOver).toEqual([]);
    expect(ask('Bodo', {}, { Gerd: 'declined' })).toMatchObject({ byHand: 'list_used_up', passedOver: [{ name: 'Gerd', why: 'declined' }] });
  });

  it('never guesses a missing place, list or gender', () => {
    expect(said(ask('Hanno', {}, {}, { Frieda: { listPlace: null } }))).toBe('place_missing');
    expect(said(ask('Hanno', {}, {}, { Gerd: { listLabel: null } }))).toBe('place_missing');
    expect(said(ask('Hanno', {}, {}, { Hanno: { listLabel: null } }))).toBe('place_missing');
    // A place on another list is not needed, nor a gender that changes nothing.
    expect(said(ask('Hanno', {}, {}, { Gerd: { listPlace: null }, Bodo: { gender: null }, Emil: { gender: null } }))).toBe('Emil');
    expect(said(ask('Hanno', {}, {}, { Lena: { gender: null } }))).toBe('gender_missing');
  });

  it('counts votes where people were elected, across all lists, and stops at equal ones', () => {
    const persons = { election: 'persons' } as const;
    expect(ask('Axel', persons).candidate).toEqual({ mandateId: 'Gerd', name: 'Gerd', rule: 'by_votes' });
    expect(said(ask('Axel', persons, {}, { Emil: { votes: 98 } }))).toBe('equal_votes');
    // Equal votes further down do not matter.
    expect(said(ask('Axel', persons, {}, { Emil: { votes: 94 } }))).toBe('Gerd');
    expect(said(ask('Axel', persons, {}, { Frieda: { votes: null } }))).toBe('place_missing');
    expect(said(ask('Axel', { ...persons, substitutes: [] }))).toBe('nobody_left');
  });
});
