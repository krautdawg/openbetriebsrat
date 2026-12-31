import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { orgToday } from '../src/server/tenant.ts';
import { addDays, addMonthsKeepDay, formatDate } from '../src/shared/dates.ts';
import { signIn, stepUp, withDb } from './helpers.ts';

/** On a phone and on a desktop, in both themes: nothing runs out of the page, no serious axe finding. SHOTS=<folder> keeps the pictures. */
async function look(page: Page, name: string) {
  for (const width of [390, 768, 1280]) for (const colorScheme of ['light', 'dark'] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    expect(await page.evaluate(() => (document.documentElement.scrollWidth <= innerWidth ? [] : [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth).map((e) => `${e.tagName}.${e.className}`))), `${name} ${width}`).toEqual([]);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), `${name} ${width} ${colorScheme}`).toEqual([]);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}-${colorScheme}.png`, fullPage: true });
  }
}
const today = () => withDb(orgToday);

test('a deadline list: questions, a column by hand, taking over and undoing', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  await stepUp(page);
  const on = await today(), day = (n: number) => formatDate(addDays(on, n));
  await page.goto('/app/einlesen');
  await look(page, 'import-start');
  await page.getByRole('button', { name: 'Liste prüfen' }).click();
  await expect(page.getByRole('alert')).toHaveText('Wähle zuerst, was in der Liste steht.');
  await page.getByText('Anfragen und Fristen', { exact: true }).click();
  await page.getByLabel('Datei', { exact: true }).setInputFiles({
    name: 'fristen-e2e.csv', mimeType: 'text/csv',
    buffer: Buffer.from(`Nr;Kam an;Vorgang;Name;Unterlagen komplett;zuständig;Antwort am;Antwort zugegangen am;Gehalt\nF1;${day(-3)};Einstellung;Listenfall, Ida;ja;BRV;;;51000\nF2;;Umgruppierung;Listenfall, Udo;ja;;;;1\nF3;${day(-12)};Versetzung;Listenfall, Eva;ja;PersA;${day(-6)};${day(-6)};2\nF4;${day(-2)};Kündigung;Listenfall, Jan;nein;BRV;;;3`),
  });
  await page.getByRole('button', { name: 'Liste prüfen' }).click();

  await expect(page.getByRole('heading', { name: 'Liste prüfen', level: 1 })).toBeVisible();
  await expect(page.getByText('Nicht übernommen und nicht gespeichert: Kam an, Gehalt.')).toBeVisible();
  await page.getByText('Spalten selbst zuordnen').click();
  await page.getByLabel('Kam an').selectOption({ label: 'Eingang' });
  await page.getByRole('button', { name: 'Spalten zuordnen' }).click();
  await expect(page.getByText('Nicht übernommen und nicht gespeichert: Gehalt.')).toBeVisible();

  await expect(page.getByRole('button', { name: 'Liste übernehmen' })).toBeDisabled();
  await page.getByLabel('Wer hat die Anfragen angenommen, bei denen es nicht in der Liste steht?').selectOption({ label: 'Der Vorsitz' });
  await page.getByLabel('Zeile 4, Versetzung: Was habt Ihr geantwortet?').selectOption({ label: 'Zustimmung verweigert' });
  await expect(page.getByText('Ohne den Tag des Eingangs gibt es keine Frist.')).toBeVisible();
  await expect(page.getByText(`Angekommen am ${day(-6)}`)).toBeVisible();
  await look(page, 'import-preview');

  await page.getByRole('button', { name: 'Liste übernehmen' }).click();
  await expect(page.locator('.alert-ok')).toContainText('Übernommen aus fristen-e2e.csv: 4 neue Einträge.');
  const count = () => withDb(async (db) => (await db.selectFrom('council_case').select('id').where('import_id', 'is not', null).execute()).length);
  expect(await count()).toBe(4);
  await look(page, 'import-done');

  await page.getByRole('button', { name: 'Übernahme rückgängig machen' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Übernahme rückgängig machen' }).click();
  await expect(page.getByText(/^Anfragen und Fristen\. Rückgängig gemacht/)).toBeVisible();
  expect(await count()).toBe(0);
});

test('erasure: keep with a reason, erase after a question, papers from the settings', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  await stepUp(page);
  const on = await today(), closed = addMonthsKeepDay(on, -7);
  await withDb(async (db, organization_id) => {
    for (const [no, kind, extra] of [[901, 'transfer', {}], [902, 'hiring', {}], [903, 'dismissal_ordinary', {}], [904, 'grading', { hold_reason: 'Klage beim Arbeitsgericht' }]] as const) {
      const person = await db.insertInto('person').values({ organization_id, first_name: 'Ida', last_name: `Altfall${no}` }).returning('id').executeTakeFirstOrThrow();
      await db.insertInto('council_case').values({ organization_id, case_year: 2025, case_no: no, kind, person_id: person.id, received_on: addDays(closed, -5), received_by: 'chair', documents: 'complete', closed_on: closed, closed_as: 'no_statement', closed_reason: 'erledigt', calculation: '{}', ...extra } as never).execute();
    }
  });
  await page.goto('/app/');
  await page.getByRole('link', { name: 'Vorschläge ansehen' }).click();
  const row = (no: number) => page.getByRole('listitem').filter({ hasText: `2025/${no}` });
  await expect(row(901)).toContainText('Sechs Monate waren am');
  await expect(row(903).getByLabel('Kündigung zugegangen am')).toBeVisible();
  await expect(row(904)).toContainText('Klage beim Arbeitsgericht');
  await expect(page.locator('main')).not.toContainText('Altfall');

  await row(901).getByRole('button', { name: 'Fall behalten' }).click();
  await look(page, 'retention');
  await row(901).getByLabel('Warum braucht Ihr den Fall noch?').fill('Ida prüft eine Klage');
  await row(901).getByRole('button', { name: 'Grund eintragen' }).click();
  await expect(page.locator('.alert-ok')).toHaveText(`Fall 2025/901 bleibt. Am ${formatDate(addMonthsKeepDay(on, 6))} fragen wir wieder.`);

  await row(902).getByRole('button', { name: 'Fall löschen' }).click();
  await look(page, 'retention-ask');
  await page.getByRole('dialog').getByRole('button', { name: 'Fall löschen' }).click();
  await expect(page.locator('.alert-ok')).toHaveText('Fall 2025/902 ist gelöscht, der Name der Person auch.');
  await expect(row(902)).toHaveCount(0);
  expect(await withDb((db) => db.selectFrom('person').select('id').where('last_name', '=', 'Altfall902').execute())).toEqual([]);

  await page.getByRole('button', { name: 'Text für das Verzeichnis zeigen' }).click();
  await expect(page.getByLabel('Für das Verzeichnis der Verarbeitungstätigkeiten beim Arbeitgeber')).toHaveValue(/§ 79a BetrVG/);
  await look(page, 'retention-papers');
  const pdf = await page.request.get((await page.getByRole('link', { name: 'Datenschutzkonzept öffnen (PDF)' }).getAttribute('href'))!);
  expect([pdf.status(), pdf.headers()['content-type']]).toEqual([200, 'application/pdf']);
});
