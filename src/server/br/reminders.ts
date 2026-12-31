import { sql } from 'kysely';
import type { CasePeriod } from '../../shared/br/cases.ts';
import { type CaseKind, KINDS_102, KINDS_99, numberText } from '../../shared/br/common.ts';
import { type Place, urgencyOpen, workdayBefore } from '../../shared/br/deadline.ts';
import { addDays, formatDate, todayIn } from '../../shared/dates.ts';
import type { UiLang } from '../../shared/lang.ts';
import { config } from '../config.ts';
import type { Db } from '../db.ts';
import { msg } from '../lang/index.ts';
import { sendSystemMail } from '../mail/system.ts';
import { appUrlFor } from '../tenant.ts';
import { councilPlace, factsOf, repliesOf } from './access.ts';
import { livePeriods } from './cases.ts';
import type { ReminderSentTable } from './tables.ts';
import { mailWord } from './word.ts';

type Stage = ReminderSentTable['stage'];
const STAGES: Stage[] = ['passed', 'last_day', 'target', 'soon', 'new'];
class NotSent extends Error {}
interface Due { stage: Stage; period: string }

function twoWorkingDaysBefore(day: string, place: Place) {
  let d = day;
  for (let n = 0; n < 2; n++) d = workdayBefore(addDays(d, -1), place);
  return d;
}
/** The day a period is reminded by: the cautious one until it has gone, because the first receipt may count, then the last one. */
const dayOf = (p: CasePeriod, today: string) => (p.endsOn && p.actBy && today > p.actBy ? p.endsOn : (p.actBy ?? p.endsOn));

/** Where a period without an answer stands. The days are part of the key, so a changed fact reminds again. */
export function dueOf(p: CasePeriod, today: string, place: Place): Due | null {
  const last = dayOf(p, today);
  if (p.answeredOn || !last || !p.targetOn) return null;
  const stage: Stage | null = today > last ? 'passed' : today === last ? 'last_day' : today >= p.targetOn ? 'target' : today >= twoWorkingDaysBefore(p.targetOn, place) ? 'soon' : null;
  return stage && { stage, period: `${p.key}:${last}` };
}

const paragraph = (k: CaseKind, lang: UiLang) => ((KINDS_99 as readonly CaseKind[]).includes(k) ? '§ 99 BetrVG' : (KINDS_102 as readonly CaseKind[]).includes(k) ? '§ 102 BetrVG' : k === 'protected_person' ? '§ 103 BetrVG' : msg(lang, 'br.kind.other'));
const sentence = (p: CasePeriod, today: string, lang: UiLang) => {
  const last = p.endsOn ?? p.actBy;
  if (!last) return msg(lang, 'mail.case.noReceipt');
  const written = (d: string) => (lang === 'en' ? d.split('-').reverse().join('/') : formatDate(d)), tag = written(last);
  if (today > last) return msg(lang, p.endsOn ? 'mail.case.passed' : 'mail.case.actByPassed', { tag });
  const said = msg(lang, !p.endsOn ? 'mail.case.actBy' : today === last ? 'mail.case.today' : 'mail.case.lastDay', { tag });
  return p.endsOn && p.actBy && p.actBy < p.endsOn ? `${said} ${msg(lang, today > p.actBy ? 'mail.case.firstPassed' : 'mail.case.firstCounts', { tag: written(p.actBy) })}` : said;
};

/**
 * Hourly from index.ts: mails to chair, deputy and the member in charge (design section 3.6). Answers with the number of
 * mails sent. A mail holds number, paragraph, day and link. The row in `reminder_sent` commits only when the mail went out,
 * so a repeated or a second run sends nothing twice and a refused mail is tried again an hour later.
 */
export async function runCaseReminders(db: Db, now = new Date()): Promise<number> {
  if (config.demoMode) return 0;
  let sent = 0;
  for (const org of await db.selectFrom('organization as o').innerJoin('council_settings as s', 's.organization_id', 'o.id').select(['o.id', 'o.time_zone']).where('o.is_demo', '=', false).execute()) {
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: org.time_zone, hour: '2-digit', hourCycle: 'h23' }).format(now));
    if (hour < 7 || hour >= 19) continue;
    const cases = await db.selectFrom('council_case').selectAll().where('organization_id', '=', org.id).where('closed_on', 'is', null).orderBy('case_year').orderBy('case_no').execute();
    if (!cases.length) continue;
    const today = todayIn(org.time_zone, now), place = await councilPlace(db, org.id), link = `${await appUrlFor(db, org.id)}/anfragen`;
    const monday = new Date(`${today}T00:00:00Z`).getUTCDay() === 1;
    const replies = await db.selectFrom('case_reply').selectAll().where('case_id', 'in', cases.map((c) => c.id)).execute();
    const before = await db.selectFrom('reminder_sent').select(['user_id', 'case_id', 'stage', 'period']).where('organization_id', '=', org.id).execute();
    // Everybody with a running member mandate and an account that works; `office` where they hold one today.
    const { rows: members } = await sql<{ user_id: string; email: string; name: string; ui_language: UiLang | null; mandate_id: string; office: boolean }>`
      select u.id as user_id, u.email, u.name, u.ui_language, m.id as mandate_id,
        exists (select from council_office o where o.mandate_id = m.id and ${today}::date <@ daterange(o.starts_on, o.ends_on, '[]')) as office
      from mandate m join council_term t on t.id = m.term_id and t.active
        join person_account a on a.person_id = m.person_id join app_user u on u.id = a.user_id and u.status = 'active' and u.password_hash is not null
      where m.organization_id = ${org.id} and m.kind = 'member' and ${today}::date <@ daterange(m.starts_on, m.ends_on, '[]')`.execute(db);

    for (const c of cases) {
      const own = replies.filter((r) => r.case_id === c.id), answers = repliesOf(own);
      const periods = livePeriods(factsOf(c, own), place, today, answers).filter((p) => !p.answeredOn);
      const due = periods.map((p) => dueOf(p, today, place)).filter((d) => d !== null);
      // What an import brought in is not news. Without a day of receipt: once, then every Monday.
      if (!c.import_id && !(periods.length === 0 && answers.some((a) => a.deliveredOn))) due.push({ stage: 'new', period: 'entry' });
      // § 100 (2): at once and then every working day until the urgency is disputed; a refusal of the consent does not end it.
      const urgent = urgencyOpen(answers, c.provisional_on);
      if (urgent && (workdayBefore(today, place) === today || !before.some((b) => b.case_id === c.id && b.period.startsWith('urgency:')))) due.push({ stage: 'target', period: `urgency:${today}` });
      if (monday && periods.some((p) => !p.actBy)) due.push({ stage: 'new', period: `monday:${today}` });
      if (!due.length) continue;
      for (const m of members.filter((x) => x.office || x.mandate_id === c.responsible_mandate_id)) {
        const open = due.filter((d) => !before.some((b) => b.user_id === m.user_id && b.case_id === c.id && b.stage === d.stage && b.period === d.period));
        if (!open.length) continue;
        const lang = m.ui_language ?? 'de';
        // One mail for everything due now: the first one says that the case is there, later ones how urgent it is.
        const isNew = open.some((d) => d.period === 'entry'), stage = STAGES.find((s) => open.some((d) => d.stage === s))!;
        const words = periods.map((p) => p.word && mailWord(p.word, lang)).filter((w) => !!w);
        const values = {
          nummer: numberText(c.case_year, c.case_no), paragraf: paragraph(c.kind, lang), frist: [...(urgent ? [msg(lang, 'mail.case.urgent')] : []), ...new Set(periods.map((p) => sentence(p, today, lang)))].join(' ') || msg(lang, 'mail.case.noPeriod'),
          lage: msg(lang, stage === 'new' ? 'mail.case.stage.new' : `mail.case.stage.${stage}`), link: `${link}/${c.id}`, name: m.name,
        };
        try {
          await db.transaction().execute(async (tx) => {
            const rows = await tx.insertInto('reminder_sent').values(open.map((d) => ({ organization_id: org.id, user_id: m.user_id, case_id: c.id, ...d }))).onConflict((oc) => oc.doNothing()).returning('stage').execute();
            if (!rows.length) return; // another run was faster
            if (!(await sendSystemMail(tx, org.id, isNew ? 'case_new' : 'case_due', m.email, values, [], lang, words))) throw new NotSent();
            sent++;
          });
        } catch (e) {
          if (!(e instanceof NotSent)) throw e;
        }
      }
    }
  }
  return sent;
}
