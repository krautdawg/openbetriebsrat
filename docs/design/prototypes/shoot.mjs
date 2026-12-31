// The sample PDF, its picture, the mail logo and the review shots. Run: node shoot.mjs [img|shots] [name]
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = (f) => new URL(f, import.meta.url).href, path = (f) => fileURLToPath(new URL(f, import.meta.url));
mkdirSync(path('img'), { recursive: true }); mkdirSync(path('../shots'), { recursive: true });
const b = await chromium.launch({ channel: 'chrome' });
const open = async (file, width, height, colorScheme, deviceScaleFactor = 1) => { const p = await b.newPage({ viewport: { width, height }, colorScheme, deviceScaleFactor, reducedMotion: 'reduce' }); p.on('pageerror', (e) => console.log('error', file, e.message)); await p.goto(url(file)); await p.evaluate(() => document.fonts.ready); return p; };
const what = process.argv[2] ?? 'all', only = process.argv[3];
if (what !== 'shots') {
  const logo = await b.newPage({ viewport: { width: 108, height: 108 } });
  await logo.setContent(`<style>body{margin:0;background:#d3e83a}svg{display:block;width:108px}</style>${readFileSync(new URL('../logo.svg', import.meta.url), 'utf8')}`);
  await logo.screenshot({ path: path('logo-mail.png') }); await logo.close();
  const pdf = await open('pdf-niederschrift.html', 1000, 1123, 'light', 2);
  await pdf.locator('.a4').first().screenshot({ path: path('img/niederschrift.png') });
  await pdf.pdf({ path: path('niederschrift-beispiel.pdf'), preferCSSPageSize: true, printBackground: true, tagged: true });
  await pdf.close();
  for (const [w, h, n] of [[1280, 820, 'uebersicht'], [390, 820, 'uebersicht-390']]) for (const c of ['light', 'dark']) { const p = await open('app-uebersicht.html', w, h, c, 2); await p.screenshot({ path: path(`img/${n}${c === 'dark' ? '-dark' : ''}.png`) }); await p.close(); }
}
const pages = [['index.html', 'landing'], ['app-uebersicht.html', 'uebersicht'], ['app-vorgang.html', 'vorgang'], ['app-sitzung.html', 'sitzung'], ['app-bausteine.html', 'bausteine'], ['mail-frist.de.html', 'mail-de'], ['mail-frist.en.html', 'mail-en'], ['pdf-niederschrift.html', 'pdf']].filter(([, n]) => !only || n === only);
if (what !== 'img') for (const [f, n] of pages) for (const w of n.startsWith('mail') ? [360, 1280] : [360, 390, 768, 1280, 1920]) for (const c of n === 'pdf' ? ['light'] : ['light', 'dark']) {
  const p = await open(f, w, w < 400 ? 844 : w === 768 ? 1024 : w === 1920 ? 1080 : 800, c), shot = (s) => p.screenshot({ path: path(`../shots/${n}-${w}-${c}${s}.png`) });
  await p.evaluate(async () => { document.querySelectorAll('img').forEach((x) => { x.loading = 'eager'; }); await Promise.all([...document.images].map((x) => x.decode().catch(() => {}))); });
  const over = await p.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => !e.closest('.skip, .vh') && e.getBoundingClientRect().right > innerWidth + 0.6).map((e) => e.className || e.tagName).slice(0, 4).join(' | '));
  if (over) console.log('overflow', n, w, c, over);
  if (n === 'landing') {
    await shot('-fold');
    if (w === 390 || w === 1280) { await p.check('#nein'); await p.focus('#t3'); await p.keyboard.press('ArrowDown'); await shot('-nein-focus'); await p.click('label[for=t7]'); await shot('-zu-spaet'); await p.uncheck('#nein'); await p.click('label[for=t3]'); }
  }
  if (n === 'vorgang' && (w === 390 || w === 1280)) { await p.click('#uebergabe .btn--primary'); await shot('-fehler'); await p.fill('#wem', 'Ina Thiel'); await p.click('#uebergabe .btn--primary'); await shot('-angekommen'); await p.click('#zurueck'); }
  if (n === 'sitzung' && w === 1280) { await p.click('[aria-label="Ja: eine Stimme weniger"]'); await shot('-stimme-fehlt'); await p.click('[aria-label="Ja: eine Stimme mehr"]'); }
  await p.evaluate(() => { document.activeElement.blur(); scrollTo(0, 0); });
  await p.setViewportSize({ width: w, height: await p.evaluate(() => document.documentElement.scrollHeight) }); // whole page in one screen, so sticky bars sit at the end
  await shot(''); await p.close();
}
await b.close();
