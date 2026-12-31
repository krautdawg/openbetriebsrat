import { describe, expect, it } from 'vitest';
import { kindOf, numberOf, receiverOf } from '../../../src/server/br/import/layouts.ts';
import { readTable } from '../../../src/server/br/import/index.ts';
import { parseDay, parseName, parseTime } from '../../../src/server/br/import/text.ts';
import { zip } from '../../../src/server/exports/zip.ts';
import { sample } from './helpers.ts';

const words = (...cells: string[]) => `<row>${cells.map((c) => `<c t="inlineStr"><is><t>${c}</t></is></c>`).join('')}</row>`;
/** Styles: 0 plain, 1 the built-in day, 2 a time. */
const STYLES = '<styleSheet><numFmts><numFmt numFmtId="165" formatCode="hh:mm"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="165"/></cellXfs></styleSheet>';
const xlsx = (...sheets: string[]) => zip(Object.entries({
  'xl/workbook.xml': `<workbook><sheets>${sheets.map((_, i) => `<sheet name="S${i}" r:id="r${i}"/>`).join('')}</sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `<Relationships>${sheets.map((_, i) => `<Relationship Id="r${i}" Type="http://x/worksheet" Target="worksheets/s${i}.xml"/>`).join('')}<Relationship Id="s" Type="http://x/styles" Target="styles.xml"/></Relationships>`,
  'xl/styles.xml': STYLES, ...Object.fromEntries(sheets.map((rows, i) => [`xl/worksheets/s${i}.xml`, `<worksheet><sheetData>${rows}</sheetData></worksheet>`])),
}).map(([name, xml]) => ({ name, data: Buffer.from(xml) })));
const refusal = (f: () => unknown) => { try { f(); } catch (e) { return (e as { type: string }).type; } return 'read'; };

describe('reader', () => {
  it('reads Windows-1252 and UTF-8, names with a comma, and line breaks in a cell', () => {
    const list = readTable(sample('excel-fristenliste.csv'), 'cases');
    expect(list.columns.map((c) => c.field)).toEqual(['number', 'received_on', 'received_at', 'kind', 'paragraph', 'name', 'documents', 'receiver', 'written_on', 'delivered_on', 'note']);
    expect([list.rows.length, list.rows[1]!.line, list.rows[1]!.cells[5]]).toEqual([10, 3, 'Müster, Jörg']);
    const old = readTable(sample('excel-beschlussliste.csv'), 'resolutions');
    // The line is the one a text editor shows, behind a cell with a line break too.
    expect([old.dropped, old.rows.map((r) => r.line), old.rows[1]!.cells[3]]).toEqual([['TOP'], [2, 3, 5, 6], 'Der Betriebsrat verweigert die Zustimmung zur Einstellung von Bernd Still.\nGründe: siehe Anlage 1.']);
  });

  it('reads days and times of an XLSX file and finds the sheet and the row with the names', () => {
    // 46461 = 15 March 2027; 0.427083 = 10:15
    const t = readTable(xlsx(words('Notizen'), `${words('Fristen 2027')}${words('Eingang', 'Uhrzeit', 'Vorgang', 'Gehalt')}<row><c s="1"><v>46461</v></c><c s="2"><v>0.4270833333</v></c><c t="inlineStr"><is><t>Einstellung</t></is></c><c><v>51000</v></c></row>`), 'cases');
    expect(t).toEqual({ columns: [{ name: 'Eingang', field: 'received_on' }, { name: 'Uhrzeit', field: 'received_at' }, { name: 'Vorgang', field: 'kind' }], dropped: ['Gehalt'], rows: [{ line: 3, cells: ['15.03.2027', '10:15', 'Einstellung'] }] });
  });

  it.each([
    ['a PDF', () => Buffer.from('%PDF-1.7\n1 0 obj'), 'not-a-list'], ['only a heading', () => Buffer.from('Name;Status'), 'not-a-list'], ['nothing but spaces', () => Buffer.from(' \n \n'), 'not-a-list'],
    ['old XLS, or a password', () => Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(600)]), 'locked-sheet'],
    ['an open quotation mark', () => Buffer.from('"Name;Status\nBeispiel;Mitglied'), 'unreadable-line'],
    ['a bomb', () => xlsx(`${words('Name')}<row>${' '.repeat(11_000_000)}</row>`), 'too-large'], ['a row far down', () => xlsx('<row r="1048576"><c><v>1</v></c></row>'), 'too-large'],
    ['too many lines', () => Buffer.from(`Name\n${'A\n'.repeat(2001)}`), 'too-large'], ['a cut file', () => xlsx(words('Name'), words('A')).subarray(0, 300), 'damaged-sheet'],
  ] as [string, () => Buffer, string][])('refuses %s', (_name, file, type) => expect(refusal(() => readTable(file(), 'council'))).toBe(type));
});

describe('words', () => {
  it('takes a word for what it says and asks for the rest', () => {
    expect(['Einstellung', 'Kündigung', 'ordentliche Kündigung', 'Kündigung außerordentlich', 'fristlose Kündigung, hilfsweise ordentlich', 'Änderungskündigung', 'außerordentliche Kündigung mit Auslauffrist', 'Urlaub'].map((w) => kindOf(w, ''))).toEqual(['hiring', 'dismissal_unknown', 'dismissal_ordinary', 'dismissal_extraordinary', 'dismissal_both', null, null, null]);
    expect(kindOf('Kündigung außerordentlich', '§ 103')).toBe('protected_person');
    expect(['BRV', 'PersA', '', 'Vorsitz', 'stellv. BRV'].map(receiverOf)).toEqual(['chair', null, null, 'chair', 'deputy']);
    expect(['2027/015', '15/2027', 'F1', '2027/0'].map(numberOf)).toEqual([{ year: 2027, no: 15 }, { year: 2027, no: 15 }, null, null]);
  });

  it('reads days, times and names, and nothing that is none', () => {
    expect(['15.03.2027', '5.3.27', '2027-03-15', '15/03/2027', 'Mo, 15.03.2027 10:15', '31.02.2027', 'Ostern'].map(parseDay)).toEqual(['2027-03-15', '2027-03-05', '2027-03-15', '2027-03-15', '2027-03-15', null, null]);
    expect(['9:30', '09.30 Uhr', '25:00', 'mittags'].map(parseTime)).toEqual(['09:30', '09:30', null, null]);
    expect(['Beispiel, Erna', 'Erna Maria Beispiel', 'Beispiel', '–'].map(parseName)).toEqual([{ lastName: 'Beispiel', firstName: 'Erna' }, { lastName: 'Beispiel', firstName: 'Erna Maria' }, { lastName: 'Beispiel', firstName: null }, null]);
  });
});
