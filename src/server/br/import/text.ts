import { isoDate } from '../../../shared/dates.ts';
import { Problem } from '../../http/problem.ts';

/** Bytes to text, rows, days and times, from openbetreuung without its bank parts. Nothing is guessed: what cannot be read is null. */

export const badLine = (line: number, detail: string) => new Problem(422, 'unreadable-line', `Zeile ${line} der Datei lässt sich nicht lesen.`, `${detail} Es wurde nichts übernommen.`, { line });
export const notAList = () => new Problem(422, 'not-a-list', 'In dieser Datei steht keine Tabelle.', 'Speichere die Liste in Excel oder LibreOffice als XLSX oder CSV, mit den Namen der Spalten in der ersten Zeile. Es wurde nichts übernommen.');

/** UTF-8 with or without BOM; bytes that are no valid UTF-8 are Windows-1252. */
export function decode(bytes: Buffer): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  // A PDF or another binary file; spreadsheets went another way (sheet.ts).
  if (text.includes('\0') || text.startsWith('%PDF')) throw notAList();
  return text;
}

export interface CsvRecord { line: number; cells: string[] }

/** Cells are found by name, so a line of thousands would keep the server busy. */
export const MAX_COLUMNS = 200;
export const MAX_ROWS = 2_000;
export const tooLarge = () => new Problem(413, 'too-large', 'Die Tabelle ist zu groß.', 'Eine Tabelle darf höchstens 2.000 Zeilen, 200 Spalten und entpackt 10 MB haben. Teile sie auf. Es wurde nichts übernommen.');

/** RFC 4180 with any separator. Quotes count only at the start of a cell; the line is the one a text editor shows. */
export function readCsv(text: string, separator = ';'): CsvRecord[] {
  const out: CsvRecord[] = [];
  let [line, start, cell, quoted] = [1, 1, '', false];
  let cells: string[] = [];
  const endCell = () => {
    if (cells.length === MAX_COLUMNS) throw notAList();
    cells.push(cell.trim());
    cell = '';
  };
  const endRecord = () => {
    endCell();
    // Empty lines are no rows. Counted while reading: a file of ten million lines must not fill the memory first.
    if (cells.some(Boolean)) out.push({ line: start, cells });
    if (out.length > MAX_ROWS) throw tooLarge();
    cells = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    const newline = c === '\n' || (c === '\r' && text[i + 1] !== '\n');
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === separator) endCell();
    else if (newline) endRecord();
    else if (c !== '\r') cell += c;
    if (newline) {
      line++;
      if (!quoted) start = line;
    }
  }
  if (quoted) throw badLine(start, 'Ein Anführungszeichen ist nicht geschlossen.');
  if (cell !== '' || cells.length) endRecord();
  return out;
}

const DATES = [/^(?<d>\d{1,2})\.\s?(?<m>\d{1,2})\.\s?(?<y>\d{4}|\d{2})$/, /^(?<y>\d{4})-(?<m>\d{2})-(?<d>\d{2})$/, /^(?<d>\d{1,2})\/(?<m>\d{1,2})\/(?<y>\d{4})$/];
/** A day that exists in the calendar, German or ISO, with a time of day behind it or not; else null. */
export function parseDay(s: string): string | null {
  const day = s.trim().replace(/^(?:Mo|Di|Mi|Do|Fr|Sa|So)\.?,?\s+/i, '').replace(/[ T,]+\d{1,2}:\d{2}.*$/, '');
  const g = DATES.map((d) => d.exec(day)?.groups).find(Boolean);
  if (!g) return null;
  const iso = `${g.y!.padStart(4, '20')}-${g.m!.padStart(2, '0')}-${g.d!.padStart(2, '0')}`;
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(t) || isoDate(new Date(t)) !== iso ? null : iso;
}
/** "9:30", "09.30 Uhr" → "09:30"; null when it is no time. */
export function parseTime(s: string): string | null {
  const m = /^(\d{1,2})[:.](\d{2})(?::\d{2})?(?:\s*Uhr)?$/i.exec(s.trim());
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1]!.padStart(2, '0')}:${m[2]}` : null;
}
/** "Beispiel, Erna" or "Erna Beispiel"; a single word is the last name. */
export function parseName(s: string): { lastName: string; firstName: string | null } | null {
  const text = s.replace(/\s+/g, ' ').trim();
  if (!/\p{L}/u.test(text)) return null;
  const comma = text.indexOf(',');
  const [last, first] = comma >= 0 ? [text.slice(0, comma), text.slice(comma + 1)] : [text.slice(text.lastIndexOf(' ') + 1), text.slice(0, Math.max(0, text.lastIndexOf(' ')))];
  return last.trim() ? { lastName: last.trim().slice(0, 80), firstName: first.trim().slice(0, 80) || null } : { lastName: first.trim().slice(0, 80), firstName: null };
}
