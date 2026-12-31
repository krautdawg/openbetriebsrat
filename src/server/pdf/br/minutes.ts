import PDFDocument from 'pdfkit';
import type { SeatRole } from '../../../shared/br/session.ts';
import { resultOf } from '../../../shared/br/votes.ts';
import outlines from '../../../shared/br/words.json' with { type: 'json' };
import { formatDate } from '../../../shared/dates.ts';
import type { MinutesPaper } from '../../br/minutes.ts';
import { FONT, FONT_BOLD } from '../letter.ts';
import { drawTable } from '../table.ts';

type Item = MinutesPaper['items'][number];
type Seat = MinutesPaper['attendance'][number];
const INK = '#17191e', INK_2 = '#414651', LINE = '#737a87', STILL = '#d3e83a', STILL_FREE = '#728200';
const MARGIN = { top: 56, left: 57, right: 45, bottom: 62 };
const WIDTH = 595.28 - MARGIN.left - MARGIN.right;
const TILE = 114, GAP = 21;

const ROLE: Record<SeatRole, string> = { chair: 'Vorsitz', deputy: 'Stellvertretung', member: 'Mitglied', stand_in: 'Ersatzmitglied', sbv: 'Schwerbehindertenvertretung', jav: 'JAV', union: 'Gewerkschaft', employer: 'Arbeitgeber', expert: 'Sachverständige Person', other: 'Gast' };
const MAJORITY = { simple: 'Mehrheit der Anwesenden', all_members: 'Mehrheit aller Mitglieder', three_quarters: 'drei Viertel aller Mitglieder' };
const AWAY = { late: 'noch nicht da', left: 'nicht mehr da', affected: 'selbst betroffen' };
const WORD = { yes: outlines.Ja, no: outlines.Nein, nothing: outlines.Nichts };
const APPLIES = { yes: 'gilt, wenn bis zum letzten Tag keine Antwort ankommt.', nothing: 'hat der Arbeitgeber gehört, solange keine Antwort ankommt.', no: 'gilt ohne Antwort.' };
const MODE = { room: 'im Raum', remote: 'zugeschaltet' };
const voting = (s: Seat) => ['chair', 'deputy', 'member', 'stand_in'].includes(s.role);
const roleText = (s: Seat) => (s.standsFor ? `${ROLE[s.role]} für ${s.standsFor}` : voting(s) ? ROLE[s.role] : `${ROLE[s.role]}, ohne Stimme`);

export interface MinutesPdf {
  paper: MinutesPaper;
  /** Left out for an excerpt: a copy is not what gets signed. */
  print?: { no: number; fingerprint: string };
  /** Only these items, as the copy for the employer or the union (§ 34 (2)). */
  itemIds?: string[];
  demo: boolean;
}

/** The minutes after § 34 BetrVG with attendance list and two lines for signatures by hand. German only, never the product's name. */
export function renderMinutes({ paper: p, print, itemIds, demo }: MinutesPdf): Promise<Buffer> {
  const day = formatDate(p.heldOn), title = `${itemIds ? 'Auszug aus der Niederschrift' : 'Niederschrift'} der Sitzung vom ${day}`;
  const doc = new PDFDocument({ size: 'A4', margins: MARGIN, bufferPages: true, lang: 'de-DE', info: { Title: title, Author: p.council } });
  doc.registerFont('text', FONT).registerFont('bold', FONT_BOLD);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const left = MARGIN.left, bottom = doc.page.height - MARGIN.bottom;
  const items = itemIds ? p.items.filter((i) => itemIds.includes(i.id)) : p.items;

  const room = (h: number) => { if (doc.y + h > bottom) doc.addPage(); };
  const para = (t: string, { font = 'text', size = 10, color = INK, width = WIDTH, gap = 4 } = {}) => { doc.font(font).fontSize(size).fillColor(color).text(t, left, doc.y, { width, paragraphGap: 2 }); doc.y += gap; };
  const heading = (t: string) => { room(70); doc.y += 14; para(t, { font: 'bold', size: 12 }); };
  const facts = (rows: [string, string][]) => {
    for (const [k, v] of rows) {
      room(doc.font('text').fontSize(10).heightOfString(v, { width: WIDTH - 104 }));
      const y = doc.y;
      doc.fillColor(INK_2).text(k, left, y, { width: 98 });
      doc.fillColor(INK).text(v, left + 104, y, { width: WIDTH - 104 });
      doc.y += 2;
    }
  };

  // Papers of the items, then the confirmations of remote members. An excerpt keeps the numbers, because the wording names them.
  const confirmed = p.attendance.filter((s) => s.confirmation);
  const annexes = [...p.items.flatMap((i) => i.papers.map((text) => ({ of: i.id, text }))), ...confirmed.map((s) => ({ of: s.id, text: `Bestätigung der Teilnahme von ${s.name} in Textform` }))].map((a, n) => ({ ...a, no: n + 1 }));
  const annexOf = (id: string) => annexes.filter((a) => a.of === id).map((a) => `Anlage ${a.no}`).join(', ');

  doc.font('bold').fontSize(20).fillColor(INK).text(title, left, doc.y + 6, { width: WIDTH });
  doc.y += 8;
  const people = p.attendance.filter((s) => s.present), members = people.filter(voting), missing = p.attendance.filter((s) => voting(s) && s.present === false && s.role !== 'stand_in');
  facts([
    ['Zeit', p.begunAt ? `${p.begunAt} bis ${p.endedAt ?? '……'} Uhr` : '……'],
    ['Ort', `${p.place}${members.some((s) => s.mode === 'remote') ? ', mit zugeschalteten Mitgliedern' : ''}`],
    ['Leitung', p.leader ?? '……'],
    ...(p.writer ? [['Schriftführung', p.writer] as [string, string]] : []),
    ['Beschlussfähig', `wenn mindestens ${Math.ceil(p.base / 2)} von ${p.base} an der Abstimmung teilnehmen`],
    ...(itemIds ? [] : [['Teilnahme', `${members.length} Mitglieder und Ersatzmitglieder${people.length > members.length ? `, ${people.length - members.length} als Gast ohne Stimme` : ''}, siehe Anwesenheitsliste`] as [string, string]]),
    ...(missing.length && !itemIds ? [['Nicht dabei', missing.map((s) => { const by = p.attendance.filter((x) => x.standsFor === s.name && x.present); return `${s.name}${by.length ? `, vertreten durch ${by.map((x) => x.name).join(', ')}` : ''}`; }).join('; ')] as [string, string]] : []),
  ]);
  if (itemIds) { doc.y += 6; para('Abschrift des Teils der Niederschrift, bei dem die Empfängerin oder der Empfänger dabei war (§ 34 Abs. 2 BetrVG).', { color: INK_2 }); }
  if (p.general && !itemIds) { heading('Allgemeines'); para(p.general); }

  for (const i of items) drawItem(i);

  function drawItem(i: Item) {
    const tiles = itemIds ? [] : i.silent, width = tiles.length ? WIDTH - TILE - GAP : WIDTH;
    room(Math.max(110, tiles.length * 104));
    doc.y += 14;
    doc.moveTo(left, doc.y).lineTo(left + WIDTH, doc.y).lineWidth(0.6).strokeColor(LINE).stroke();
    const top = doc.y + 10, pages = doc.bufferedPageRange().count;
    let y = top;
    for (const t of tiles) y = tile(t, left + WIDTH - TILE, y) + 8;
    const tilesEnd = tiles.length ? y : top;
    doc.y = top;
    para(`TOP ${i.position}: ${i.title}`, { font: 'bold', size: 12, width });
    if (!i.announced || i.addedOn) para(`${i.addedOn ? `${i.late ? 'Zu spät ergänzt, erst' : 'Ergänzt'} am ${formatDate(i.addedOn)}.` : 'Stand nicht in der Einladung.'}${i.admission ? ` Dafür, den Punkt zu behandeln: ${i.admission.yes} von ${i.admission.present} Anwesenden.` : ''}`, { color: INK_2, width });
    if (i.dropped) para('Von der Tagesordnung genommen.', { width });
    if (i.absent.length) para(`Bei diesem Punkt nicht dabei: ${i.absent.map((a) => `${a.name} (${AWAY[a.reason]})`).join(', ')}.`, { color: INK_2, width });
    if (i.affectedNote) para(`Der Vorgang nennt ein Mitglied, das hier mit abstimmt. Begründung: ${i.affectedNote}`, { color: INK_2, width });
    if (i.text) para(i.text, { width });
    if (i.papers.length) para(`Unterlagen: ${annexOf(i.id)}.`, { color: INK_2, width });
    for (const r of i.resolutions) {
      room(90);
      para(`Beschluss ${r.number}`, { color: INK_2, width, gap: 1 });
      para(`„${r.wording}“`, { size: 10.5, width });
      const { needed } = resultOf({ ...r, jav: r.jav ?? undefined });
      const jav = r.jav, cells = (n: number, v: { yes: number; no: number; abstained: number }) => [n, v.yes, v.no, v.abstained].map(String);
      drawTable(doc, {
        columns: [...(jav ? [{ title: '', width: 60 }] : []), { title: 'Anwesend', width: 56 }, { title: 'Ja', width: 32 }, { title: 'Nein', width: 36 }, { title: 'Enthaltung', width: 62 }, { title: 'Nötig', width: width - 186 - (jav ? 60 : 0) }],
        rows: [{ cells: [...(jav ? ['Betriebsrat'] : []), ...cells(r.present, r), `${needed} Ja, ${MAJORITY[r.majority]}`] }, ...(jav ? [{ cells: ['JAV', ...cells(jav.present, jav), ''] }] : [])],
      });
      doc.y += 5;
      para(`${r.again ? `Erneute Abstimmung nach einer Aussetzung${r.agreed ? ', vor Ablauf der Woche mit Einverständnis der Vertretung, die sie beantragt hat' : ''}. ` : ''}${r.adopted ? 'Angenommen.' : 'Abgelehnt.'}`, { font: 'bold', width });
      if (r.suspension) para(`Ausgesetzt auf Antrag der ${ROLE[r.suspension.by]} vom ${formatDate(r.suspension.on)}, bis zum ${formatDate(r.suspension.restsUntil)} (§\u00a035 BetrVG).`, { width });
    }
    if (doc.bufferedPageRange().count === pages) doc.y = Math.max(doc.y, tilesEnd);
  }

  /** What silence means for the employer's request, with the level it had on the day of the meeting (DESIGN.md, "PDF"). */
  function tile(t: Item['silent'][number], x: number, y: number) {
    const { w, h, d } = WORD[t.word], scale = Math.min(54 / w, 18 / h), ww = w * scale, wh = h * scale;
    doc.rect(x, y, 66, 27).fill(STILL);
    const word = (color: string, clipTo?: number) => {
      doc.save();
      if (clipTo !== undefined) doc.rect(x, y + (27 - wh) / 2 + wh * (1 - clipTo), 66, wh * clipTo + 1).clip();
      doc.translate(x + (66 - ww) / 2, y + (27 - wh) / 2).scale(scale).path(d).fill(color).restore();
    };
    word(STILL_FREE);
    if (t.level) word(INK, t.level);
    doc.font('text').fontSize(9).fillColor(INK_2).text(`${{ yes: 'Ja', no: 'Nein', nothing: 'Nichts' }[t.word]} ${APPLIES[t.word]} ${t.lastDay ? '' : 'Letzter Tag unklar.'}`, x, y + 31, { width: TILE });
    if (t.lastDay) doc.font('bold').fillColor(INK).text(`Letzter Tag: ${formatDate(t.lastDay)}`, x, doc.y, { width: TILE });
    return doc.y;
  }

  if (!itemIds) {
    // Names what is signed, because the lines may land on a page of their own.
    const signed = `${title}. Tagesordnungspunkte: ${items.length}. Beschlüsse: ${items.flatMap((i) => i.resolutions.map((r) => r.number)).join(', ') || 'keine'}.`;
    room(86 + doc.font('text').fontSize(10).heightOfString(signed, { width: WIDTH }));
    doc.y += 14;
    para(signed);
    doc.y += 36;
    const y = doc.y, half = (WIDTH - 36) / 2;
    for (const [n, who] of [`${p.leader ?? '……'}, Leitung der Sitzung`, 'Weiteres Mitglied des Betriebsrats'].entries()) {
      const x = left + n * (half + 36);
      doc.moveTo(x, y).lineTo(x + half, y).lineWidth(0.8).strokeColor(INK).stroke();
      doc.font('text').fontSize(9).fillColor(INK).text(who, x, y + 4, { width: half }).fillColor(INK_2).text('Tag, Unterschrift von Hand', x, doc.y, { width: half });
    }

    doc.addPage();
    doc.font('bold').fontSize(16).fillColor(INK).text('Anwesenheitsliste', left, doc.y, { width: WIDTH });
    doc.y += 4;
    para('Jede Person im Raum trägt sich selbst und von Hand ein. Die Liste gehört zur Niederschrift.', { color: INK_2, gap: 8 });
    drawTable(doc, {
      fontSize: 10,
      columns: [{ title: 'Name', width: 116 }, { title: 'Funktion', width: 146 }, { title: 'Von', width: 44 }, { title: 'Bis', width: 44 }, { title: 'Eigenhändige Unterschrift', width: WIDTH - 350 }],
      // The second line in the first cell keeps the row high enough to sign in.
      rows: people.map((s) => ({ cells: [`${s.name}\n\u00a0`, roleText(s), s.only ? `TOP ${s.only}` : s.from ? `TOP ${s.from}` : '', s.only ? `TOP ${s.only}` : s.until ? `TOP ${s.until}` : '', s.mode === 'remote' ? `${MODE.remote}, ${annexOf(s.id) || 'Bestätigung in Textform fehlt'}` : ''] })),
    });
    for (const s of confirmed) {
      heading(annexOf(s.id));
      para(`${s.name} schreibt am ${new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' }).format(new Date(s.confirmedAt!))} Uhr:`, { color: INK_2, gap: 1 });
      para(`„${s.confirmation}“`);
    }
  }
  const listed = annexes.filter((a) => !itemIds || itemIds.includes(a.of));
  if (listed.length) { heading('Anlagen'); para(listed.map((a) => `${a.no}. ${a.text}`).join('\n')); }
  if (!itemIds) { heading('Einwände gegen die Niederschrift'); para('Einwände sind unverzüglich schriftlich zu erheben und werden beigefügt (§\u00a034 Abs.\u00a02 BetrVG).'); }

  const { count } = doc.bufferedPageRange();
  for (let n = 0; n < count; n++) {
    doc.switchToPage(n);
    // Head and foot stand in the margins, where pdfkit would otherwise start a new page.
    doc.page.margins = { ...MARGIN, top: 0, bottom: 0 };
    if (demo) {
      doc.save().rotate(-35, { origin: [doc.page.width / 2, doc.page.height / 2] }).font('bold').fontSize(80).fillColor('#737a87').opacity(0.18)
        .text('DEMO', 0, doc.page.height / 2 - 60, { width: doc.page.width, align: 'center' }).restore().opacity(1);
    }
    doc.font('bold').fontSize(10).fillColor(INK).text(p.council, left, 26, { width: WIDTH - 170, height: 12, ellipsis: true });
    if (demo) doc.font('text').fontSize(9).text('Muster mit erfundenen Angaben', left, 27, { width: WIDTH, align: 'right' });
    doc.moveTo(left, 42).lineTo(left + WIDTH, 42).lineWidth(1.2).strokeColor(INK).stroke();
    doc.font('text').fontSize(9).fillColor(INK_2).text(`${itemIds ? 'Auszug' : 'Niederschrift'} nach §\u00a034 BetrVG, Sitzung vom ${day}${print ? ` · Ausdruck Nr.\u00a0${print.no} · Stand ${print.fingerprint}` : ''}`, left, doc.page.height - 40, { width: WIDTH - 90, lineBreak: false })
      .text(`Seite ${n + 1} von ${count}`, left, doc.page.height - 40, { width: WIDTH, align: 'right' });
  }
  doc.end();
  return done;
}
