import PDFDocument from 'pdfkit';
import { formatDate } from '../../../shared/dates.ts';
import type { CouncilSettings } from '../../../shared/br/settings.ts';
import { msg } from '../../lang/index.ts';
import { FONT, FONT_BOLD, type LetterSender } from '../letter.ts';

/** The settings the papers speak about. */
export type ConceptSettings = Pick<CouncilSettings, 'employerName' | 'establishment' | 'hostingShape' | 'factorForCases'> & { agentsResolutionOn: string | null };
/** A paragraph, or a list of points with a term in front. */
type Block = string | [term: string, text: string][];

/**
 * What the paper says, from the settings and from what the app really does; German like every paper of the council. It names
 * facts and rules and promises no legal effect (research legal.md 6.3, 6.4 and 6.6).
 */
export function conceptSections(s: ConceptSettings): [heading: string, blocks: Block[]][] {
  return [
    ['Worum es geht', [
      `Der Betriebsrat im Betrieb ${s.establishment} verarbeitet personenbezogene Daten, um seine gesetzlichen Aufgaben zu erfüllen. Verantwortlicher im Sinne des Datenschutzrechts ist nach § 79a BetrVG der Arbeitgeber, ${s.employerName}. Der Betriebsrat sorgt in seinem Bereich selbst für den Schutz der Daten.`,
      'Dieses Papier beschreibt, wie er das in seiner Anwendung tut. Es gibt die Einstellungen vom Tag des Drucks wieder. Prüft den Text und beschließt ihn, bevor Ihr Euch darauf beruft.',
    ]],
    ['Wer was lesen kann', [[
      ['Mitglieder', 'lesen alle Unterlagen des Betriebsrats. Das Recht dazu steht in § 34 Abs. 3 BetrVG.'],
      ['Vorsitz und Stellvertretung', 'laden zusätzlich ein, tragen Mandate ein, ändern Einstellungen und bestätigen Löschungen.'],
      ['Ersatzmitglieder', 'sehen eine Sitzung und ihre Unterlagen nur, solange sie dort jemanden vertreten.'],
      ['SBV und JAV', 'sehen als Vertretung der schwerbehinderten und der jungen Beschäftigten die Sitzungen, zu denen sie eingeladen sind, aber keine Personalfälle.'],
      ['Bürokräfte', 'arbeiten mit Terminen und Sitzungen. Personalfälle sehen sie nur, wenn der Betriebsrat das beschlossen hat und der Tag des Beschlusses eingetragen ist.'],
      ['Datenschutzbeauftragte', 'bekommen Auskunft vom Vorsitz und haben keinen eigenen Zugang. Gegenüber dem Arbeitgeber schweigen sie über die Meinungsbildung des Betriebsrats.'],
      ['Arbeitgeber und Personalabteilung', 'haben keinen Zugang zur Anwendung.'],
    ]]],
    ['Wer den Server betreibt', [msg('de', `br.hosting.${s.hostingShape}`)]],
    ['Wie der Zugang geschützt ist', [[
      ['Eigene Konten', 'Jede Person meldet sich mit ihrem eigenen Konto an. Endet das Mandat, endet das Recht zu lesen am selben Tag.'],
      ['Zweiter Faktor', s.factorForCases ? 'Personalfälle öffnen sich nur nach einer Anmeldung mit zweitem Faktor.' : 'Ein zweiter Faktor ist möglich, für Personalfälle zurzeit aber nicht vorgeschrieben.'],
      ['Verschlüsselung', 'Dateien, Begründungen, Notizen und der Wortlaut von Beschlüssen liegen verschlüsselt auf dem Server. Namen, Art und Tage eines Falls stehen unverschlüsselt in der Datenbank.'],
      ['Protokoll', 'Die Anwendung hält fest, wer einen Personalfall geöffnet und wer etwas geändert, ausgegeben oder gelöscht hat. In der Anwendung sieht das Protokoll nur der Betriebsrat.'],
      ['E-Mails', 'nennen Tag, Ort und neutrale Titel, aber keine betroffene Person und keine Gründe.'],
      ['Programme mit KI', s.agentsResolutionOn ? `Der Betriebsrat hat am ${formatDate(s.agentsResolutionOn)} beschlossen, dass solche Programme Termine, neutrale Titel und Fristen lesen dürfen. Personalfälle, Namen anderer, Wortlaut und Stimmen bekommen sie nicht.` : 'Der Zugriff für solche Programme ist ausgeschaltet.'],
    ]]],
    ['Wann etwas gelöscht wird', [
      'Nach seinem Abschluss steht jeder Personalfall einmal zur Prüfung an. Die Anwendung schlägt vor, ein Mensch entscheidet. Wer einen Fall behält, trägt den Grund ein und wird nach sechs Monaten wieder gefragt.',
      [
        ['Kündigungen', 'sieben Monate, nachdem die Kündigung zugegangen ist. Fehlt dieser Tag, fragt die Anwendung sechs Monate nach dem Abschluss danach.'],
        ['Andere Personalfälle', 'sechs Monate nach dem Abschluss.'],
        ['Bewerbungsunterlagen', 'sobald der Fall abgeschlossen ist.'],
        ['Laufende Verfahren', 'Ist ein Gerichtsverfahren eingetragen, bleibt der Fall bis zu dessen Ende.'],
        ['Niederschriften und Beschlüsse', 'werden nicht automatisch zur Löschung vorgeschlagen. Der Betriebsrat prüft sie zu Beginn jeder Amtszeit.'],
      ],
      'Beim Löschen verschwinden Person, Texte, Begründungen und Dateien eines Falls. Nummer, Art und Tage bleiben, damit die Zählung keine Lücke hat. In Sicherungen bleiben gelöschte Daten, bis diese überschrieben sind.',
    ]],
    ['Woran sich die Mitglieder halten', [[
      ['Schweigen', 'Persönliche Verhältnisse, die im Personalfall bekannt werden, bleiben vertraulich (§ 99 Abs. 1 und § 102 Abs. 2 BetrVG).'],
      ['Neutrale Titel', 'Auf Tagesordnungen und in Aufgaben stehen keine Namen von Betroffenen.'],
      ['Ausdrucke', 'Gedruckte Unterlagen liegen verschlossen und werden nach der Sitzung vernichtet, soweit sie nicht zur Niederschrift gehören.'],
      ['Auskunft und Pannen', 'Anfragen von Beschäftigten beantwortet der Betriebsrat über die Datenschutzbeauftragten oder direkt. Eine Datenpanne meldet er dem Arbeitgeber ohne Verzug.'],
    ]]],
  ];
}

const mm = (v: number) => (v * 72) / 25.4;

/** The council's data protection concept from its settings: who may read what, when it goes, who runs the server. */
export async function renderConcept({ council, settings, today, demo }: { council: LetterSender; settings: ConceptSettings; today: string; demo: boolean }): Promise<Buffer> {
  const [left, bottom] = [mm(25), mm(24)];
  const doc = new PDFDocument({ size: 'A4', bufferPages: true, lang: 'de-DE', margins: { top: mm(18), left, right: mm(25), bottom }, info: { Title: 'Datenschutzkonzept', Author: council.name } });
  doc.registerFont('text', FONT).registerFont('bold', FONT_BOLD);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => doc.on('end', () => resolve(Buffer.concat(chunks))).on('error', reject));
  const width = doc.page.width - 2 * left, ink = '#111111', muted = '#555555', term = mm(46);
  const room = (h: number) => { if (doc.y + h > doc.page.height - bottom) doc.addPage(); };

  doc.font('bold').fontSize(24).fillColor(ink).text('Datenschutzkonzept', { width });
  doc.moveDown(0.3).font('text').fontSize(12).text(council.name, { width });
  doc.fontSize(10).fillColor(muted).text(`Stand ${formatDate(today)}`, { width });
  for (const [heading, blocks] of conceptSections(settings)) {
    doc.font('bold').fontSize(13);
    // A heading never stands alone at the foot of a page.
    room(mm(30));
    doc.moveDown(0.8).fillColor(ink).text(heading, left, doc.y, { width }).moveDown(0.35);
    for (const b of blocks) {
      if (typeof b === 'string') {
        doc.font('text').fontSize(10).fillColor(ink);
        room(doc.heightOfString(b, { width, lineGap: 1 }));
        doc.text(b, left, doc.y, { width, lineGap: 1 }).moveDown(0.55);
        continue;
      }
      for (const [name, text] of b) {
        doc.fontSize(10);
        const h = Math.max(doc.font('bold').heightOfString(name, { width: term - 10, lineGap: 1 }), doc.font('text').heightOfString(text, { width: width - term, lineGap: 1 }));
        room(h + 7);
        const y = doc.y + 4;
        doc.moveTo(left, y - 3).lineTo(left + width, y - 3).lineWidth(0.5).strokeColor('#bbbbbb').stroke();
        doc.font('bold').fillColor(ink).text(name, left, y, { width: term - 10, lineGap: 1 });
        doc.font('text').text(text, left + term, y, { width: width - term, lineGap: 1 });
        doc.y = y + h + 1.5;
      }
      doc.x = left;
      doc.moveDown(0.4);
    }
  }
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    if (demo) doc.save().rotate(-35, { origin: [doc.page.width / 2, doc.page.height / 2] }).font('bold').fontSize(80).fillColor('#888888').opacity(0.15).text('DEMO', 0, doc.page.height / 2 - 60, { width: doc.page.width, align: 'center', lineBreak: false }).restore().opacity(1);
    const y = doc.page.height - mm(16);
    doc.font('text').fontSize(8.5).fillColor(muted).text(`${council.name}, Datenschutzkonzept`, left, y, { width: width - 80, height: 12, ellipsis: true });
    doc.text(`Seite ${i + 1} von ${count}`, left, y, { width, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}

/** Entry for the employer's register of processing activities (Art. 30 GDPR), in general terms: the council keeps no register of its own. */
export const registerTextOf = (s: ConceptSettings) => [
  ['Verarbeitungstätigkeit', 'Arbeit des Betriebsrats (Sitzungen, Beschlüsse, Beteiligung bei personellen Maßnahmen)'],
  ['Verantwortlicher', `${s.employerName} (§ 79a BetrVG)`],
  ['Zuständige Stelle', `Betriebsrat im Betrieb ${s.establishment}. Der Betriebsrat trifft die Schutzmaßnahmen in seinem Bereich selbst`],
  ['Zwecke', 'Erfüllung der Aufgaben des Betriebsrats nach dem Betriebsverfassungsgesetz, insbesondere Beteiligung nach den §§ 99, 102 und 103 BetrVG, Vorbereitung und Niederschrift der Sitzungen'],
  ['Rechtsgrundlagen', 'Art. 6 Abs. 1 Buchst. c und Abs. 3 DSGVO in Verbindung mit § 26 Abs. 1 Satz 1 BDSG und den Aufgaben des Betriebsrats nach dem BetrVG (insbesondere §§ 80, 99, 102, 103). Für besondere Kategorien personenbezogener Daten Art. 9 Abs. 2 Buchst. b DSGVO in Verbindung mit § 26 Abs. 3 und § 22 Abs. 2 BDSG'],
  ['Betroffene Personen', 'Beschäftigte und Bewerbende, die von einer Maßnahme betroffen sind; Mitglieder und Ersatzmitglieder des Betriebsrats; weitere Teilnehmende an Sitzungen'],
  ['Kategorien von Daten', 'Name und Abteilung, Art und Tag der Maßnahme, vorgelegte Unterlagen, Begründungen und Beschlüsse, Mandat und Anwesenheit. Im Einzelfall besondere Kategorien, etwa Angaben zur Gesundheit oder zu einer Schwerbehinderung'],
  ['Empfänger', `Mitglieder des Betriebsrats, Ersatzmitglieder im Vertretungsfall, Arbeitgeber für Antworten des Betriebsrats${{ employer: ', Verwaltung des Servers beim Arbeitgeber', council: '', host: ', Dienstleister für den Betrieb des Servers als Auftragsverarbeiter' }[s.hostingShape]}`],
  ['Löschfristen', 'Kündigungsfälle zur Löschung vorgeschlagen sieben Monate nach Zugang der Kündigung, andere Personalfälle sechs Monate nach Abschluss, Bewerbungsunterlagen mit dem Abschluss. Niederschriften und Beschlüsse werden zu Beginn jeder Amtszeit geprüft'],
  ['Schutzmaßnahmen', `Eigene Konten mit abgestuften Rechten, ${s.factorForCases ? 'zweiter Faktor für Personalfälle, ' : ''}verschlüsselte Ablage von Dateien und Begründungen, Protokoll über Zugriffe auf Personalfälle. Einzelheiten im Datenschutzkonzept des Betriebsrats`],
].map(([k, v]) => `${k}:\n${v}.`).join('\n\n');
