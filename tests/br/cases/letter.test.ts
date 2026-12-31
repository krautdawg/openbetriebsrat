import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { GROUNDS_102, GROUNDS_99, repliesFor, type Reply } from '../../../src/shared/br/cases.ts';
import { CASE_KINDS, type CaseKind } from '../../../src/shared/br/common.ts';
import { BRAND } from '../../../src/shared/brand.ts';
import { renderReplyLetter, replyBody, type ReplyLetter } from '../../../src/server/pdf/br/letter.ts';

const letter = (kind: CaseKind, reply: Partial<Reply>, more: Partial<ReplyLetter> = {}): ReplyLetter => ({
  council: { name: 'Betriebsrat Beispielwerk', street: 'Werkstraße 1', postalCode: '12345', city: 'Musterstadt', email: null }, employer: 'Beispielwerk GmbH', number: '2027/001', kind, receivedOn: '2027-03-15', personName: 'Erna Beispielfrau',
  reply: { id: '', kind: 'refuse', covers: 'all', addressedTo: null, resolutionId: '', grounds: [], reasons: null, writtenOn: '2027-03-22', delivery: null, voided: null, imported: false, files: [], version: '', ...reply },
  resolvedOn: '2027-03-22', signer: { name: 'Otto Muster', office: 'chair' }, demo: false, ...more,
});

describe('the letter', () => {
  it('names case, decision, grounds in the words of the statute, reasons and who signs', () => {
    const text = replyBody(letter('hiring', { grounds: [2, 5], reasons: 'Die Stelle war nicht ausgeschrieben.' }));
    for (const s of ['Einstellung, Erna Beispielfrau, beim Betriebsrat eingegangen am 15.03.2027', 'am 22.03.2027 darüber beschlossen', 'verweigert die Zustimmung (§ 99 Abs. 2 und 3 BetrVG)', `Nr. 2: ${GROUNDS_99[1]}.`, `Nr. 5: ${GROUNDS_99[4]}.`, 'Die Stelle war nicht ausgeschrieben.', '____', 'Otto Muster', 'Vorsitz des Betriebsrats']) expect(text).toContain(s);
    expect(text).not.toContain('Nr. 1:');
    expect(replyBody(letter('dismissal_both', { kind: 'objection', covers: 'week', grounds: [3], reasons: 'x' }))).toContain(`Nr. 3: ${GROUNDS_102[2]}.`);
    expect(replyBody(letter('dismissal_both', { kind: 'concerns', covers: 'three_days', reasons: 'x' }))).toContain('betrifft die außerordentliche Kündigung');
    expect(replyBody(letter('dismissal_run_out', { kind: 'objection', covers: 'week', grounds: [3], reasons: 'x' }))).toContain('Der Betriebsrat widerspricht der beabsichtigten außerordentlichen Kündigung mit Auslauffrist (§ 102 Abs. 3 BetrVG entsprechend).');
    expect(replyBody(letter('hiring', { kind: 'ask_documents', reasons: 'Lebenslauf' }))).toContain('Bitte reichen Sie nach:\nLebenslauf');
    expect(replyBody(letter('other', { kind: 'statement', addressedTo: 'Agentur für Arbeit', reasons: 'x' }))).toContain('es geht um eine Anfrage unseres Arbeitgebers, Beispielwerk GmbH, beim Betriebsrat eingegangen am 15.03.2027.');
    expect(replyBody(letter('other', { kind: 'statement', reasons: 'x' }))).toContain('es geht um Ihre Anfrage, beim Betriebsrat eingegangen am 15.03.2027.');
    expect(replyBody(letter('other', { kind: 'statement', addressedTo: 'Agentur für Arbeit', reasons: 'x' }))).toContain('Der Arbeitgeber erhält eine Abschrift');
  });

  it('has a sentence for every answer, never promises anything and never names the product', () => {
    for (const kind of CASE_KINDS) for (const r of repliesFor(kind, true)) {
      const text = replyBody(letter(kind, { kind: r, reasons: 'x' }));
      expect(text, `${kind} ${r}`).not.toMatch(new RegExp(`undefined|null|${BRAND.name}|rechtssicher|fristgerecht`, 'i'));
      expect(text).toMatch(/Der Betriebsrat|nicht vollständig/);
    }
  });

  it('prints as a PDF over as many pages as the reasons need, without a name in its title', async () => {
    const pdf = await PDFDocument.load(await renderReplyLetter(letter('hiring', { grounds: [5], reasons: 'Zeile. '.repeat(900) })), { updateMetadata: false });
    expect(pdf.getPageCount()).toBeGreaterThan(1);
    expect((await PDFDocument.load(await renderReplyLetter(letter('hiring', { grounds: [5], reasons: 'Zeile.' })))).getPageCount()).toBe(1);
    expect([pdf.getTitle(), pdf.getAuthor()]).toEqual(['Zustimmung verweigert: Einstellung (Vorgang 2027/001)', 'Betriebsrat Beispielwerk']);
  });
});
