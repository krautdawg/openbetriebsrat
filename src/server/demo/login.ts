import { randomUUID } from 'node:crypto';
import type { UiLang } from '../../shared/lang.ts';
import { msg } from '../lang/index.ts';

/** Public accounts of the demo council, shown on the demo's sign-in page with one-tap sign-in. */
export const DEMO_LOGIN = { email: 'vorsitz@openbetriebsrat.example', password: 'openbetriebsrat-vorsitz-demo' };
export const DEMO_STAFF_LOGIN = { email: 'mitglied@openbetriebsrat.example', password: 'openbetriebsrat-mitglied-demo' };
/** Invited to the meeting of tomorrow, sees nothing else. */
export const DEMO_STAND_IN_LOGIN = { email: 'ersatz@openbetriebsrat.example', password: 'openbetriebsrat-ersatz-demo' };
/** The three public accounts with role and hint in the visitor's language. */
export const demoLogins = (lang: UiLang) => [
  { role: msg(lang, 'demo.admin.role'), hint: msg(lang, 'demo.admin.hint'), ...DEMO_LOGIN },
  { role: msg(lang, 'demo.staff.role'), hint: msg(lang, 'demo.staff.hint'), ...DEMO_STAFF_LOGIN },
  { role: msg(lang, 'demo.standIn.role'), hint: msg(lang, 'demo.standIn.hint'), ...DEMO_STAND_IN_LOGIN },
];

/** Per-process secret: only the demo seed may run setup on a demo instance (and its organisation is marked as demo). */
export const DEMO_SEED_KEY = randomUUID();
