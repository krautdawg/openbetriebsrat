import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { CasePeriod } from '../../src/shared/br/cases.ts';
import type { AnswerWord as Value } from '../../src/shared/br/deadline.ts';
import { AnswerWord } from '../../src/web/pages/br/shared/AnswerWord.tsx';
import { CaseRef } from '../../src/web/pages/br/shared/CaseRef.tsx';
import { PeriodState } from '../../src/web/pages/br/shared/PeriodState.tsx';

/** What the shared components say; how the state is reached is in deadline.test.ts. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const label = (v: Partial<Value>) => /aria-label="([^"]*)"/.exec(renderToStaticMarkup(createElement(AnswerWord, { value: { word: 'yes', voice: 'silent', level: 0, days: null, lastDay: null, missing: null, ...v } })))![1];
const says = (p: Partial<CasePeriod>) => words(renderToStaticMarkup(createElement(PeriodState, { period: { key: 'week', missing: [], startedOn: null, plainEndsOn: null, endsOn: '2027-03-22', actBy: '2027-03-22', targetOn: null, atOnce: false, lateReceipt: false, steps: [], state: 'running', answeredOn: null, word: { word: 'yes', voice: 'silent', level: 0.5, days: null, lastDay: null, missing: null }, ...p } as CasePeriod })));

describe('the answer word', () => {
  it('says aloud what the level shows', () => {
    expect(label({ level: 0.857 })).toBe('Ohne Antwort: Ja, zu 86 Prozent abgelaufen');
    expect(label({ level: null, word: 'nothing' })).toBe('Ohne Antwort: Nichts, Stand unklar');
    expect(label({ level: 1 })).toBe('Ohne Antwort abgelaufen: Ja');
    expect(label({ voice: 'own', word: 'no', level: null })).toBe('Eure Antwort: Nein');
  });
});

describe('the state of a period', () => {
  it('names the last day as the council\'s own calculation and what silence means', () => {
    expect(says({})).toBe('Letzter Tag nach Euren Angaben: 22.03.2027 Ohne Antwort gilt Eure Zustimmung danach als erteilt.');
    expect(says({ state: 'passed', word: { word: 'nothing', voice: 'silent', level: 1, days: null, lastDay: null, missing: null } })).toBe('Abgelaufen am 22.03.2027 Der Arbeitgeber kann kündigen, ohne Eure Bedenken zu kennen.');
  });

  it('never shows a day as certain while a fact is missing', () => {
    expect(says({ state: 'unclear', endsOn: null, actBy: null, missing: ['receipt'] })).toMatch(/^Letzter Tag unklar Der Tag des Eingangs fehlt\./);
    expect(says({ state: 'unclear', endsOn: null, actBy: '2027-03-23', missing: ['documents'] })).toMatch(/^Letzter Tag unklar\. Antwortet vorsorglich bis 23\.03\.2027/);
  });

  it('keeps the consequence after an answer that came too late, and drops it after one in time', () => {
    expect(says({ state: 'answered_late', answeredOn: '2027-03-23' })).toMatch(/nach dem letzten Tag .*gilt damit als erteilt\.$/);
    expect(says({ state: 'answered', answeredOn: '2027-03-22', word: { word: 'no', voice: 'own', level: null, days: null, lastDay: null, missing: null } })).toBe('Angekommen am 22.03.2027');
  });
});

it('a case in a list shows kind, number, paragraph and initials, and no name', () => {
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(CaseRef, { row: { id: 'x', number: '2027/031', kind: 'dismissal_ordinary', initials: 'E. B.' } })));
  expect(words(html)).toBe('Ordentliche Kündigung Vorgang 2027/031, § 102 BetrVG, E. B.');
});
