import { addDays } from '../dates.ts';
import type { Land, LocalHoliday } from './common.ts';

/** Day the sixteen acts below were read. Several states can declare a single holiday by ordinance: check the table every December for the coming year. */
export const HOLIDAYS_READ_ON = '2026-12-28';
/** The act of each state. NI was opened at VORIS on 28 December 2026: § 2 NFeiertagsG, version in force since 29 June 2018. */
export const HOLIDAY_ACTS: Record<Land, string> = {
  BW: 'https://www.landesrecht-bw.de/perma?j=FeiertG_BW_!_1',
  BY: 'https://www.gesetze-bayern.de/Content/Document/BayFTG-1',
  BE: 'https://gesetze.berlin.de/bsbe/document/jlr-NNLBE000049DFNN00000000009',
  BB: 'https://bravors.brandenburg.de/gesetze/ftg_2015',
  HB: 'https://www.transparenz.bremen.de/metainformationen/gesetz-ueber-die-sonn-gedenk-und-feiertage-vom-12-november-1954-296390',
  HH: 'https://www.landesrecht-hamburg.de/bsha/document/jlr-NNLHH00006CB9NN00000000002',
  HE: 'https://www.rv.hessenrecht.hessen.de/bshe/document/jlr-NNLHE000051B5NN00000000002',
  MV: 'https://www.landesrecht-mv.de/bsmv/document/jlr-NNLMV00007A2FNN00000000003',
  NI: 'https://voris.wolterskluwer-online.de/browse/document/f74bc6e7-6ded-3c2c-9afb-b34620456e56',
  NW: 'https://recht.nrw.de/lrgv/gesetz/01012000-bekanntmachung-der-neufassung-des-gesetzes-ueber-die-sonn-und-feiertage/',
  RP: 'https://www.landesrecht.rlp.de/bsrp/document/jlr-NNLRP00006125NN00000000004',
  SL: 'https://recht.saarland.de/bssl/document/jlr-NNLSL0000A2D6NN00000000007',
  SN: 'https://www.revosax.sachsen.de/vorschrift/3997',
  ST: 'https://www.landesrecht.sachsen-anhalt.de/bsst/document/jlr-NNLST0000411CNN00000000003',
  SH: 'https://www.gesetze-rechtsprechung.sh.juris.de/bssh/document/jlr-NNLSH00003261NN00000000005',
  TH: 'https://landesrecht.thueringen.de/bsth/document/jlr-NNLTH00003E03NN00000000006',
};
/** Which box of the settings makes sense in which state. */
export const LOCAL_OF: Partial<Record<Land, readonly LocalHoliday[]>> = { BY: ['assumption', 'augsburg'], SN: ['corpus_christi'], TH: ['corpus_christi'] };

export type HolidayKey =
  | 'new_year' | 'epiphany' | 'womens_day' | 'good_friday' | 'easter_monday' | 'labour_day' | 'ascension' | 'whit_monday' | 'corpus_christi' | 'augsburg'
  | 'assumption' | 'childrens_day' | 'german_unity' | 'reformation' | 'all_saints' | 'repentance' | 'christmas_1' | 'christmas_2' | 'single';

/** Easter Sunday, Gregorian (Gauss). Compared with PTB (to 2031) and the US Census Bureau (to 2040) in the test. */
export function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Public holidays of one year in one state. Those that always fall on a Sunday are left out: a Sunday moves the last day anyway. */
export function holidays(y: number, land: Land, local: readonly LocalHoliday[] = []): Map<string, HolidayKey> {
  const e = easter(y), out = new Map<string, HolidayKey>();
  const on = (day: string, key: HolidayKey, here = true) => { if (here && !out.has(day)) out.set(day, key); };
  const within = (...l: Land[]) => l.includes(land);
  const weekday = new Date(`${y}-11-23T00:00:00Z`).getUTCDay();
  on(`${y}-01-01`, 'new_year');
  on(`${y}-01-06`, 'epiphany', within('BW', 'BY', 'ST'));
  on(`${y}-03-08`, 'womens_day', within('BE', 'MV'));
  on(addDays(e, -2), 'good_friday');
  on(addDays(e, 1), 'easter_monday');
  on(`${y}-05-01`, 'labour_day');
  on(addDays(e, 39), 'ascension');
  on(addDays(e, 50), 'whit_monday');
  on(addDays(e, 60), 'corpus_christi', within('BW', 'BY', 'HE', 'NW', 'RP', 'SL') || (within('SN', 'TH') && local.includes('corpus_christi')));
  on(`${y}-08-08`, 'augsburg', land === 'BY' && local.includes('augsburg'));
  on(`${y}-08-15`, 'assumption', land === 'SL' || (land === 'BY' && local.includes('assumption')));
  on(`${y}-09-20`, 'childrens_day', land === 'TH');
  on(`${y}-10-03`, 'german_unity');
  on(`${y}-10-31`, 'reformation', within('BB', 'HB', 'HH', 'MV', 'NI', 'SH', 'SN', 'ST', 'TH'));
  on(`${y}-11-01`, 'all_saints', within('BW', 'BY', 'NW', 'RP', 'SL'));
  on(addDays(`${y}-11-23`, -((weekday + 4) % 7 || 7)), 'repentance', land === 'SN'); // Wednesday before 23 November
  on(`${y}-12-25`, 'christmas_1');
  on(`${y}-12-26`, 'christmas_2');
  on('2028-06-17', 'single', land === 'BE' && y === 2028); // once, by the act of Berlin
  return out;
}
