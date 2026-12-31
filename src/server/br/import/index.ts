import type { ImportLayout } from '../../../shared/br/common.ts';
import { type Field, fieldFor, fieldsOf } from './layouts.ts';
import { readSheets } from './sheet.ts';
import { decode, MAX_ROWS, notAList, readCsv, tooLarge } from './text.ts';

export interface ReadTable {
  /** Columns that fit a field, in the order of the file. */
  columns: { name: string; field: Field }[];
  /** Names of the other columns; their cells are gone. */
  dropped: string[];
  rows: { line: number; cells: (string | null)[] }[];
}
export type Mapping = Record<string, string | null>;
interface Raw { line: number; cells: string[] }

/** The text cut at each separator. A quotation mark that is open under a wrong separator says nothing about the file. */
function csvTables(text: string): Raw[][] {
  const errors: unknown[] = [];
  const tables = [';', ',', '\t'].flatMap((s) => { try { return [readCsv(text, s)]; } catch (e) { errors.push(e); return []; } });
  if (!tables.length) throw errors[0];
  return tables;
}

/**
 * Reads an XLSX or CSV file (design section 4) into rows. Columns that fit no field of the layout are dropped here, before
 * anything is stored; `mapping` names the columns a person assigned by hand.
 */
export function readTable(bytes: Buffer, layout: ImportLayout, mapping: Mapping = {}): ReadTable {
  const fields = fieldsOf(layout);
  const wanted = (name: string): Field | null => (Object.hasOwn(mapping, name) ? (fields.find((f) => f === mapping[name]) ?? null) : fieldFor(layout, name));
  const sheets = readSheets(bytes)?.map((rows): Raw[] => rows.map((cells, i) => ({ line: i + 1, cells })));
  const text = sheets ? '' : decode(bytes);
  const tables = sheets ?? csvTables(text);

  // The table whose heading row knows the most fields; lists often start with a title above it.
  let best: { rows: Raw[]; head: number; known: number; width: number } | undefined;
  for (const all of tables) {
    const rows = all.filter((r) => r.cells.some(Boolean));
    rows.slice(0, 20).forEach((r, head) => {
      const known = new Set(r.cells.map(wanted).filter(Boolean)).size, width = r.cells.filter(Boolean).length;
      if (!best || known > best.known || (known === best.known && !known && width > best.width)) best = { rows, head, known, width };
    });
  }
  if (!best || best.rows.length <= best.head + 1) throw notAList();
  if (best.rows.length > MAX_ROWS) throw tooLarge();

  const columns: (ReadTable['columns'][number] & { at: number })[] = [], dropped: string[] = [];
  best.rows[best.head]!.cells.forEach((cell, at) => {
    const base = cell.replace(/\s+/g, ' ').slice(0, 190);
    if (!base) return;
    let name = base;
    for (let n = 2; columns.some((c) => c.name === name) || dropped.includes(name); n++) name = `${base} (${n})`;
    const field = wanted(name);
    // The first column of a field wins, unless a person chose another one.
    if (field && !columns.some((c) => c.field === field) && (Object.hasOwn(mapping, name) || !Object.values(mapping).includes(field))) columns.push({ name, field, at });
    else dropped.push(name);
  });
  return {
    columns: columns.map(({ name, field }) => ({ name, field })), dropped,
    rows: best.rows.slice(best.head + 1).map((r) => ({ line: r.line, cells: columns.map((c) => r.cells[c.at]?.trim() || null) })),
  };
}
