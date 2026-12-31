import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Words the product never uses because they promise a legal result or a technique it does not have (research legal.md section 7). */
const ROOT = join(import.meta.dirname, '../..');
const NEVER = [
  /rechtssicher|gerichtsfest|(?:BetrVG|DSGVO|GDPR)[- ](?:konform|compliant)|legally (?:watertight|compliant|secure)|court[- ]proof/i,
  /Fristen? (?:ist |sind |wurden? )?(?:gewahrt|sicher)\b|deadline (?:is |was )?(?:met|safe)\b/i,
  /digital\w* (?:Unterschrift|unterschr|sign)|electronic signature/i,
  /Umlaufbeschl|Beschl[uü]ss\w* per Klick|circular resolution|resolution by click/i,
  /Ende[- ]zu[- ]Ende|end[- ]to[- ]end/i,
  /offizielle[rsn]? Formular|amtliche[rsn]? Muster|official form/i,
  /\bdie (?:erste|einzige)n? (?:quelloffene|freie|Software|App|L[öo]sung)|\bthe (?:first|only) (?:open|free|software|app|solution)/i,
  /ersetzt (?:den Anwalt|die Gewerkschaft|die Schulung)/i,
];
const under = (dir: string, ending: RegExp) => readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' }).filter((f) => ending.test(f)).map((f) => join(dir, f));
/** Both catalogs hold every text of app, mails and letters; the landing page and the public files hold the rest. */
const FILES = [
  ...under('src/web', /\.tsx?$/), ...under('src/server/lang', /\.ts$/), ...under('src/server/mail', /\.ts$/), ...under('src/server/pdf', /\.ts$/), ...under('src/server/br', /\.ts$/), ...under('src/server/demo', /\.ts$/), ...under('src/shared', /\.ts$/),
  ...under('src/landing', /\.html$/), ...under('plugins', /\.(?:md|json)$/), 'README.md', 'docs/anleitung.md', 'docs/agents.md', 'docs/installation.md', 'docs/datenschutz.md', 'server.json', '.claude-plugin/marketplace.json',
];

describe('wording', () => {
  it('promises nothing the product cannot keep', () => {
    expect(FILES.length).toBeGreaterThan(100);
    const found = FILES.flatMap((f) => readFileSync(join(ROOT, f), 'utf8').split('\n').flatMap((line, i) => NEVER.filter((re) => re.test(line)).map(() => `${f}:${i + 1} ${line.trim().slice(0, 120)}`)));
    expect(found).toEqual([]);
  });
});
