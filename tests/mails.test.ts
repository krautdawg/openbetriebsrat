import { afterAll, beforeAll, expect, it } from 'vitest';
import { config } from '../src/server/config.ts';
import { mailWord } from '../src/server/br/word.ts';
import { sendSystemMail } from '../src/server/mail/system.ts';
import { setMailer } from '../src/server/mail/transport.ts';
import { processQueue } from '../src/server/mail/worker.ts';
import { accountWithRole, client, setupOrganization, testApp } from './helpers.ts';
import { checkMail, type Mail } from './mail-check.ts';

const ctx = await testApp();
const sent: Mail[] = [];
let admin: ReturnType<typeof client>;
beforeAll(async () => {
  config.feedbackTo = 'betreiber@example.org';
  setMailer({ sendMail: async (m: Mail) => (sent.push(m), {}) } as never);
  admin = client(ctx.app, { cookie: (await setupOrganization(ctx.app, { organizationName: 'Küche <Nord> & Söhne' })).cookie });
});
afterAll(() => { config.feedbackTo = ''; setMailer(null); return ctx.close(); });

it.each(['de', 'en'] as const)('sends every mail as text and in the frame (%s)', async (lang) => {
  sent.length = 0;
  expect((await admin.put('/language', { language: lang })).status).toBeLessThan(300);
  const email = `alex-${lang}@example.org`;
  await admin.post(`/users/${(await accountWithRole(ctx.app, 'Alex <i>Beispiel</i>', email, 'Mitglied')).id}/invite`);
  await admin.post('/mail/test', {});
  await admin.post('/feedback', { kind: 'idea', message: 'Bitte <u>größere</u> Knöpfe.', wantsReply: true, page: '/personen' });
  await ctx.db.updateTable('app_user').set({ reset_expires_at: null }).execute(); // one link per five minutes
  await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/password/forgot', payload: { email: 'erika@example.org' } });
  await expect.poll(() => sent.length).toBe(4);
  // Tasks mail everyone but the person who creates them, in the reader's language.
  const alex = await ctx.db.updateTable('app_user').set({ ui_language: lang, invite_token_hash: null }).where('email', '=', email).returning('id').executeTakeFirstOrThrow();
  await admin.post('/tasks', { title: 'Schlüssel <Halle> zählen', assigneeUserId: alex.id, dueOn: '2027-01-15' });
  await admin.post('/persons', { firstName: 'Eva', lastName: lang, email: `eva-${lang}@example.org` });
  await admin.post('/messages', { subject: 'Hallo {{vorname}}', body: `Liebe {{vorname}},\n\nkomm zu <uns>:\n${config.publicUrl}/app/`, category: 'newsletter', filter: { mode: 'all' } });
  await processQueue(ctx.db, { baseUrl: config.publicUrl });

  const [invitation, test, feedback, reset, task, letter] = sent;
  expect(sent.length).toBeGreaterThanOrEqual(6);
  for (const m of [invitation, test, reset, task]) checkMail(m!, lang, `${config.publicUrl}/app`);
  // The operator reads German; a letter keeps the language and the words of its writer.
  for (const m of [feedback, letter]) checkMail(m!, 'de', `${config.publicUrl}/app`);
  expect([invitation, reset, task].map((m) => />([^<]+)<\/a><\/td>/.exec(m!.html)?.[1])).toEqual(lang === 'de' ? ['Passwort festlegen', 'Neues Passwort festlegen', 'Aufgaben öffnen'] : ['Set password', 'Set new password', 'Open tasks']);
  expect(letter!.html).not.toContain('class="button"');
});

/** The mails the lanes send (l1 reminders, l3 invitations), with the answer word above the text. */
it.each(['de', 'en'] as const)('fills the mails about meetings and requests, words and all (%s)', async (lang) => {
  sent.length = 0;
  const org = await ctx.db.selectFrom('organization').selectAll().executeTakeFirstOrThrow();
  const vars = { name: 'Käthe <b>Muster</b>', tag: '22.03.2027', uhrzeit: '13:00', ort: 'BR-Büro', punkte: '1. Personelle Maßnahme 2027/001', anlass: 'Sitzung', nummer: '2027/001', paragraf: '§ 99 BetrVG', frist: '22.03.2027', lage: 'Heute', link: `${config.publicUrl}/app/anfragen` };
  for (const key of ['meeting_invitation', 'meeting_cancelled', 'meeting_reply_no', 'case_new', 'case_due'] as const) {
    const words = key.startsWith('case') ? [mailWord({ word: 'yes', voice: 'silent', level: 0.86, days: { gone: 6, total: 7 }, lastDay: '2027-03-22', missing: null }, lang), mailWord({ word: 'nothing', voice: 'silent', level: null, days: null, lastDay: null, missing: 'receipt' }, lang)].filter((w) => w !== null) : [];
    await sendSystemMail(ctx.db, org.id, key, 'kaethe@example.org', vars, [], lang, words);
    const m = sent.at(-1)!;
    expect(m.subject.length, key).toBeGreaterThan(5);
    checkMail(m, lang, `${config.publicUrl}/app`);
    // The words stand in the plain text too: a reader without pictures or colours learns the same.
    for (const w of words) for (const part of [m.text, m.html]) expect(part, key).toContain(w.word);
  }
});

it.each([['de', 'Hallo,\n'], ['en', 'Hello,\n']] as const)('greets nobody with an internet or mail address (%s)', async (lang, greeting) => {
  await admin.put('/language', { language: lang });
  const { id } = await accountWithRole(ctx.app, 'Eva Beispiel', `eva-${lang}@example.net`, 'Mitglied');
  const invite = async (name: string) => {
    sent.length = 0;
    await ctx.db.updateTable('app_user').set({ name }).where('id', '=', id).execute();
    await admin.post(`/users/${id}/invite`);
  };
  for (const name of ['Gewinn www.phish.example', 'gewinn@phish.example', 'http://phish']) {
    await invite(name);
    expect(sent[0]!.text).toContain(greeting);
    expect(sent[0]!.text + sent[0]!.html + sent[0]!.subject).not.toMatch(/phish/);
  }
  await invite('Dr. Eva Beispiel');
  expect(sent[0]!.text).toContain('Dr. Eva Beispiel');
});
