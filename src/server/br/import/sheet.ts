import { crc32, inflateRawSync } from 'node:zlib';
import { Problem } from '../../http/problem.ts';
import { decode, MAX_COLUMNS, MAX_ROWS, notAList, tooLarge } from './text.ts';
import { all, readXml, textAt, type XmlNode } from './xml.ts';

/**
 * The sheets of an XLSX file as rows of text, from openbetreuung without ODS and bank parts. The file is hostile until read:
 * every size is bounded, and a formula is only its stored value.
 */

/** Unpacked XML and text of the cells. */
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_ENTRIES = 1000;
/** Rows of a sheet; far more than a council has requests in a term. */
/** Over all sheets of a file, the empty cells before a filled one included: they cost no bytes in the file, but memory here. */
const MAX_CELLS = 400_000;
const MAX_SHEETS = 100;

const locked = () => new Problem(422, 'locked-sheet', 'Diese Tabelle lässt sich nicht öffnen.', 'Sie hat ein Passwort oder das alte Format XLS. Speichere sie in Excel oder LibreOffice ohne Passwort als XLSX. Es wurde nichts übernommen.');
const damaged = () => new Problem(422, 'damaged-sheet', 'Die Tabelle ist beschädigt.', 'Speichere sie in Excel oder LibreOffice noch einmal. Es wurde nichts übernommen.');

/** The sheets of an XLSX file, or null when the bytes are no spreadsheet. */
export function readSheets(bytes: Buffer): string[][][] | null {
  // The old Office container: .xls, and every XLSX with a password.
  if (bytes.toString('hex', 0, 8) === 'd0cf11e0a1b11ae1') throw locked();
  if (bytes.toString('latin1', 0, 4) !== 'PK\u0003\u0004') return null;
  try {
    return [...xlsxSheets(unzip(bytes))];
  } catch (e) {
    // A line of the XML inside tells the person nothing; reading past the end is a RangeError.
    if (e instanceof RangeError || (e instanceof Problem && e.type === 'unreadable-line')) throw damaged();
    throw e;
  }
}

/** Reads entries of a ZIP archive by name; together they may not unpack to more than the bound. */
function unzip(b: Buffer) {
  const end = b.lastIndexOf('PK\u0005\u0006');
  if (end < 0) throw damaged();
  const count = b.readUInt16LE(end + 10);
  if (count > MAX_ENTRIES) throw tooLarge();
  const entries = new Map<string, number>();
  for (let i = 0, p = b.readUInt32LE(end + 16); i < count; i++) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw damaged();
    const name = p + 46;
    entries.set(b.toString('utf8', name, name + b.readUInt16LE(p + 28)), p);
    p = name + b.readUInt16LE(p + 28) + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  let left = MAX_BYTES;
  return (name: string): string | undefined => {
    const p = entries.get(name);
    if (p === undefined) return undefined;
    if (b.readUInt16LE(p + 8) & 1) throw locked();
    const local = b.readUInt32LE(p + 42);
    const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const packed = b.subarray(start, start + b.readUInt32LE(p + 20));
    let data = packed;
    if (b.readUInt16LE(p + 10) !== 0) {
      try {
        data = inflateRawSync(packed, { maxOutputLength: Math.max(left, 1) });
      } catch (e) {
        throw (e as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE' ? tooLarge() : damaged();
      }
    }
    left -= data.length;
    if (left < 0) throw tooLarge();
    if (crc32(data) !== b.readUInt32LE(p + 16)) throw damaged();
    return decode(data);
  };
}

/** What all sheets of one file may hold together. */
class Budget {
  chars = MAX_BYTES;
  cells = MAX_CELLS;
  private sheets = MAX_SHEETS;
  sheet() {
    if (--this.sheets < 0) throw tooLarge();
    return new Sheet(this);
  }
}

/** Collects cells at their place; the index of a row stays its number in the sheet, so a message names the right line. */
class Sheet {
  readonly rows: string[][] = [];
  private readonly left: Budget;
  constructor(left: Budget) {
    this.left = left;
  }
  set(row: number, column: number, value: string) {
    const text = value.replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').trim();
    if (!text) return;
    if (row >= MAX_ROWS || column >= MAX_COLUMNS) throw tooLarge();
    const cells = this.rows[row] ?? [];
    this.left.chars -= text.length;
    this.left.cells -= Math.max(0, row + 1 - this.rows.length) + Math.max(0, column + 1 - cells.length);
    if (this.left.chars < 0 || this.left.cells < 0) throw tooLarge();
    while (this.rows.length <= row) this.rows.push([]);
    this.rows[row] = cells;
    while (cells.length < column) cells.push('');
    cells[column] = text;
  }
}

/** A stored number as people here write it. */
const numberText = (raw: string) => (/^-?\d+$/.test(raw) || raw === '' || !Number.isFinite(Number(raw)) ? raw : String(Number(Number(raw).toFixed(4))).replace('.', ','));
/** Days since 1970 as a German day, with the time of day if there is one; under one day only the time. */
function dayText(days: number, timeOnly = false) {
  const iso = new Date(Math.round(days * 1440) * 60_000).toISOString();
  const [y, m, d] = iso.slice(0, 10).split('-');
  const time = iso.slice(11, 16);
  return timeOnly ? time : `${d}.${m}.${y}${time === '00:00' ? '' : ` ${time}`}`;
}
/** "AB12" → 27; null without a column. */
const colIndex = (ref: string) => {
  const letters = /^[A-Z]+/.exec(ref)?.[0];
  return letters ? [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : null;
};
/** A number format that shows a day or a time; Excel allows 255 characters for one. */
const isDateFormat = (id: number, code = '') => (id >= 14 && id <= 22) || (id >= 45 && id <= 47) || /[dmyh]/i.test(code.slice(0, 255).replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''));

function* xlsxSheets(read: (name: string) => string | undefined): Generator<string[][]> {
  const book = read('xl/workbook.xml');
  if (book === undefined) throw notAList();
  const workbook = readXml(book);
  const parts = all(readXml(read('xl/_rels/workbook.xml.rels') ?? ''), 'Relationship').map((r) => r.attrs);
  const part = (is: (r: Record<string, string>) => boolean | undefined) => {
    const target = parts.find(is)?.Target;
    return target && read(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  };
  const strings = all(readXml(part((r) => r.Type?.endsWith('/sharedStrings')) || '<sst/>'), 'si').map(runs);
  const styles = readXml(part((r) => r.Type?.endsWith('/styles')) || '<styleSheet/>');
  const formats = new Map(all(styles, 'numFmts/numFmt').map((f) => [f.attrs.numFmtId, f.attrs.formatCode]));
  const dates = all(styles, 'cellXfs/xf').map(({ attrs: { numFmtId } }) => isDateFormat(Number(numFmtId), formats.get(numFmtId)));
  // Day 0 of Excel is 1899-12-30, on old Macs 1904-01-01.
  const epoch = /^(1|true)$/.test(all(workbook, 'workbookPr')[0]?.attrs.date1904 ?? '') ? 24_107 : 25_569;
  const value = (c: XmlNode) => {
    const v = textAt(c, 'v');
    switch (c.attrs.t ?? 'n') {
      case 's': {
        const text = strings[Number(v)];
        if (text === undefined) throw damaged();
        return text;
      }
      case 'inlineStr': return all(c, 'is').map(runs).join('');
      case 'd': return dayText(Date.parse(`${v.slice(0, 10)}T00:00:00Z`) / 86_400_000);
      // Excel knows days up to the year 9999; below one it is a time.
      case 'n': return v !== '' && dates[Number(c.attrs.s ?? 0)] && Number(v) >= 0 && Number(v) < 2_958_466 ? (Number(v) < 1 ? dayText(Number(v), true) : dayText(Number(v) - epoch)) : numberText(v);
      case 'b': return v === '1' ? 'ja' : 'nein';
      default: return v;
    }
  };
  const budget = new Budget();
  for (const s of all(workbook, 'sheets/sheet')) {
    const xml = part((r) => r.Id === s.attrs['r:id']);
    if (!xml) throw damaged();
    const sheet = budget.sheet();
    let row = -1;
    for (const r of all(readXml(xml), 'sheetData/row')) {
      row = r.attrs.r ? Number(r.attrs.r) - 1 : row + 1;
      if (!(row >= 0)) throw damaged();
      let column = -1;
      for (const c of all(r, 'c')) {
        column = colIndex(c.attrs.r ?? '') ?? column + 1;
        sheet.set(row, column, value(c));
      }
    }
    yield sheet.rows;
  }
}
/** Text of a shared or inline string; formatted text comes in several runs. */
const runs = (n: XmlNode) => n.children.flatMap((c) => (c.name === 't' ? [c] : c.name === 'r' ? all(c, 't') : [])).map((t) => t.text).join('');
