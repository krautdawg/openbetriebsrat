import { groundsFor, type Reply } from '../../../shared/br/cases.ts';
import { type CaseKind, KINDS_102, KINDS_99, type ReplyKind } from '../../../shared/br/common.ts';
import { formatDate } from '../../../shared/dates.ts';
import { type LetterSender, renderLetter } from '../letter.ts';

export interface ReplyLetter {
  council: LetterSender; employer: string; number: string; kind: CaseKind; receivedOn: string | null; personName: string | null;
  reply: Reply; /** day of the meeting that voted */ resolvedOn: string | null; signer: { name: string; office: 'chair' | 'deputy' } | null; demo: boolean;
}

const MEASURE: Record<CaseKind, string> = {
  hiring: 'Einstellung', grading: 'Eingruppierung', regrading: 'Umgruppierung', transfer: 'Versetzung', dismissal_ordinary: 'Ordentliche Kündigung', dismissal_extraordinary: 'Außerordentliche Kündigung', dismissal_run_out: 'Außerordentliche Kündigung mit Auslauffrist',
  dismissal_both: 'Außerordentliche, hilfsweise ordentliche Kündigung', dismissal_unknown: 'Kündigung', protected_person: 'Maßnahme nach § 103 BetrVG', other: 'Anfrage des Arbeitgebers',
};
const SUBJECT: Record<ReplyKind, string> = {
  refuse: 'Zustimmung verweigert', consent: 'Zustimmung', concerns: 'Bedenken', objection: 'Widerspruch', statement: 'Stellungnahme', no_statement: 'Keine Stellungnahme', dispute_urgency: 'Dringlichkeit bestritten', ask_documents: 'Fehlende Unterlagen',
};

/** The sentence of the decision. */
function decision(kind: CaseKind, reply: ReplyKind): string {
  const rule99 = (KINDS_99 as readonly CaseKind[]).includes(kind), dismissal = (KINDS_102 as readonly CaseKind[]).includes(kind);
  switch (reply) {
    case 'refuse': return rule99 ? 'Der Betriebsrat verweigert die Zustimmung (§ 99 Abs. 2 und 3 BetrVG).' : kind === 'protected_person' ? 'Der Betriebsrat erteilt die Zustimmung nach § 103 BetrVG nicht.' : 'Der Betriebsrat stimmt nicht zu.';
    case 'consent': return dismissal ? 'Der Betriebsrat stimmt der beabsichtigten Kündigung zu.' : 'Der Betriebsrat stimmt zu.';
    case 'concerns': return 'Der Betriebsrat hat gegen die beabsichtigte Kündigung Bedenken (§ 102 Abs. 2 BetrVG).';
    case 'objection': return kind === 'dismissal_run_out' ? 'Der Betriebsrat widerspricht der beabsichtigten außerordentlichen Kündigung mit Auslauffrist (§ 102 Abs. 3 BetrVG entsprechend).' : 'Der Betriebsrat widerspricht der beabsichtigten ordentlichen Kündigung (§ 102 Abs. 3 BetrVG).';
    case 'statement': return 'Der Betriebsrat nimmt dazu wie folgt Stellung.';
    case 'no_statement': return 'Der Betriebsrat gibt dazu keine Stellungnahme ab.';
    case 'dispute_urgency': return 'Der Betriebsrat bestreitet, dass die vorläufige Maßnahme aus sachlichen Gründen dringend erforderlich ist (§ 100 Abs. 2 BetrVG).';
    case 'ask_documents': return `Die Angaben dazu sind nicht vollständig. ${rule99 ? 'Der Betriebsrat braucht die erforderlichen Bewerbungsunterlagen und Auskünfte, auch über die Auswirkungen der geplanten Maßnahme (§ 99 Abs. 1 BetrVG).' : dismissal ? 'Der Betriebsrat braucht die Gründe für die Kündigung und die Angaben, die er zu ihrer Beurteilung braucht (§ 102 Abs. 1 BetrVG).' : 'Der Betriebsrat kann sich ohne sie kein Bild machen.'}`;
  }
}

/** The text without the frame, so that a test can read it. */
export function replyBody(l: ReplyLetter): string {
  const r = l.reply, asks = r.kind === 'ask_documents', grounds = groundsFor(l.kind, r.kind);
  const arrived = l.receivedOn ? `, beim Betriebsrat eingegangen am ${formatDate(l.receivedOn)}` : '';
  // An authority does not know the request; the employer's own one needs no name beyond "Ihre".
  const about = r.addressedTo ? `eine Anfrage unseres Arbeitgebers, ${l.employer}${arrived}` : l.kind === 'other' ? `Ihre Anfrage${arrived}` : `diese Anfrage: ${[MEASURE[l.kind], l.personName].filter(Boolean).join(', ')}${arrived}`;
  const period = l.kind === 'dismissal_both' && r.covers !== 'all' ? `Dieser Brief betrifft die ${r.covers === 'week' ? 'ordentliche' : 'außerordentliche'} Kündigung.` : '';
  return [
    'Sehr geehrte Damen und Herren,',
    `es geht um ${about}.`,
    l.resolvedOn && !asks ? `Der Betriebsrat hat am ${formatDate(l.resolvedOn)} darüber beschlossen.` : '',
    `${decision(l.kind, r.kind)} ${period}`.trim(),
    grounds.length && r.grounds.length ? (r.kind === 'objection' ? 'Nach § 102 Abs. 3 BetrVG kann der Betriebsrat widersprechen, wenn' : 'Nach § 99 Abs. 2 BetrVG kann der Betriebsrat die Zustimmung verweigern, wenn') : '',
    ...r.grounds.map((n) => `Nr. ${n}: ${grounds[n - 1]}.`),
    r.reasons ? `${asks ? 'Bitte reichen Sie nach' : r.kind === 'statement' ? 'Stellungnahme' : 'Begründung'}:\n${r.reasons}` : asks ? 'Bitte reichen Sie die fehlenden Angaben und Unterlagen nach.' : '',
    asks ? 'Bitte lassen Sie uns die Unterlagen so bald wie möglich zukommen.' : '',
    r.addressedTo ? 'Der Arbeitgeber erhält eine Abschrift dieser Stellungnahme.' : '',
    'Mit freundlichen Grüßen',
    '\u00a0\n\u00a0', // room for the signature
    `______________________________\n${l.signer ? `${l.signer.name}\n${l.signer.office === 'chair' ? 'Vorsitz' : 'Stellvertretender Vorsitz'} des Betriebsrats` : 'Für den Betriebsrat'}`,
  ].filter(Boolean).join('\n\n');
}

/** The council's letter for paper and signature (design section 3.5). German only, never the product's name. */
export const renderReplyLetter = (l: ReplyLetter): Promise<Buffer> => renderLetter({
  org: l.council, recipientLines: [l.reply.addressedTo ?? l.employer], info: [['Unser Zeichen', l.number]], date: l.reply.writtenOn, demo: l.demo,
  subject: `${SUBJECT[l.reply.kind]}: ${MEASURE[l.kind]} (Vorgang ${l.number})`, body: replyBody(l),
});
