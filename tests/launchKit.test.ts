import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/shared/brand.ts';

/** Files a product rewrites before it goes public (docs/BUILDING-A-PRODUCT.md, "Launch kit"). */
const ROOT = join(import.meta.dirname, '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const KIT = ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'docs/anleitung.md', 'docs/guide.md', 'docs/agents.md', 'docs/releases/v0.1.0.md', 'llms.txt', 'server.json', 'glama.json', '.claude-plugin/marketplace.json', '.github/ISSUE_TEMPLATE/config.yml', '.github/ISSUE_TEMPLATE/fehler.yml'];
// OWNER only in capitals: every marketplace.json has a key "owner".
const PLACEHOLDER = /\bOWNER\b|\b[Oo]pen[Aa]pp\b|\bTODO\b|demo\.openbetriebsrat\.example/;
// Both names must still be the chassis's: an app that renamed only one of them is already an app.
const isChassis = (JSON.parse(read('package.json')) as { name: string }).name === 'openapps-chassis' && (BRAND.name as string) === 'OpenApp';

describe('launch kit', () => {
  it.each(KIT)('%s: placeholders in the chassis, none left in an app', (file) => {
    const left = read(file).split('\n').filter((l) => PLACEHOLDER.test(l));
    if (isChassis) expect(left).not.toEqual([]);
    else expect(left).toEqual([]);
  });

  // Words in bold that are no label of the app: signposts of the guide itself.
  const HEADS = ['fetter Schrift', 'bold type', 'Wer liest was?', 'Who reads what?', 'Eine Liste einlesen.', 'Reading in a list.', 'Das große Wort', 'The big word', 'Unterlagen fehlen?', 'Papers missing?', 'Der Arbeitgeber will nicht warten?', 'The employer does not want to wait?', 'Die Frist ist verlängert?', 'Has the period been extended?', 'Erinnerungen', 'Reminders', 'Jemand hat Urlaub:', 'Somebody is on leave:', 'Jemand scheidet aus:', 'Somebody leaves:', 'Vorsitz oder Stellvertretung wechselt:', 'A new chair or deputy:', 'Neuwahl:', 'New election:', 'SBV, JAV und andere Gäste:', 'SBV, JAV and other guests:', 'Kommst Du?', 'Are you coming?', 'Erasing:', 'Data protection:', 'Alles mitnehmen:', 'Take everything with you:', 'Wer hat was gesehen?', 'Who has seen what?', 'KI-Assistent:', 'AI assistant:'];
  it.each([['docs/anleitung.md', 'de'], ['docs/guide.md', 'en']] as const)('%s: every label in bold and every quoted message is a text of the app', async (file, lang) => {
    const labels = new Set<string>();
    for (const f of globSync('src/web/lang/catalog/**/*.ts', { cwd: ROOT })) {
      for (const c of Object.values((await import(join(ROOT, f))) as Record<string, Record<string, Record<string, string>>>)) for (const t of Object.values(c[lang] ?? {})) labels.add(t);
    }
    const bold = [...read(file).matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1]!).filter((b) => !HEADS.includes(b)).flatMap((b) => b.split(' → '));
    expect(bold.length).toBeGreaterThan(70);
    expect(bold.filter((l) => !labels.has(l) && !labels.has(l.replace(/[.:]$/, '')))).toEqual([]);
    const code = [...globSync('src/server/**/*.ts', { cwd: ROOT }), 'src/web/lang/catalog/shell.ts'].map(read).join('\n');
    const messages = [...read(file).matchAll(/^\| [„"](.+?)[“"] \|/gm)].map((m) => m[1]!);
    expect(messages.length).toBeGreaterThan(10);
    expect(messages.filter((m) => !code.includes(`'${m}'`) && !code.includes(`"${m}"`))).toEqual([]);
  });

  it('describes the MCP server for the registry', () => {
    const s = JSON.parse(read('server.json')) as { name: string; description: string; version: string; repository: { url: string }; remotes: { url: string }[] };
    expect(s.repository.url).toBe(`https://github.com/${s.name.replace('io.github.', '')}`);
    expect(s.description.length).toBeLessThanOrEqual(100);
    expect(s.version).toBe((JSON.parse(read('package.json')) as { version: string }).version);
    expect(s.remotes[0]!.url).toBe('https://{host}/mcp');
  });
});
