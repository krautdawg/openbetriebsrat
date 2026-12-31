import { BRAND } from '../../shared/brand.ts';
import type { UiLang } from '../../shared/lang.ts';
import { escapeHtml, linked } from '../../shared/mail.ts';
import { msg } from '../lang/index.ts';

/** Values of src/web/styles/tokens.css, [light, dark]: mail programs read no custom properties. */
const C = { ground: ['#eceef1', '#15171b'], sheet: ['#fbfcfd', '#1f2228'], field: ['#1e2128', '#0b0c0f'], onField: ['#f3f5f8', '#f3f5f8'], ink: ['#17191e', '#eff1f4'], meta: ['#575d69', '#a3abb7'], accent: ['#17191e', '#eff1f4'], onAccent: ['#fbfcfd', '#17191e'], still: ['#d3e83a', '#3b4309'], leer: ['#728200', '#84923a'], voll: ['#17191e', '#f1f8c4'] } as const;
const TEXT = "font-family:'Golos Text',-apple-system,'Segoe UI',Roboto,Arial,sans-serif;";
const HEAD = `${TEXT}font-weight:800;`;
const DARK = `${(['ground', 'sheet', 'still', 'leer', 'voll'] as const).map((c) => `.${c}{background:${C[c][1]}!important}`).join('')}.field{background:${C.field[1]}!important;color:${C.onField[1]}!important}.ink{color:${C.ink[1]}!important}.on{color:${C.voll[1]}!important}.meta{color:${C.meta[1]}!important}.link a{color:${C.accent[1]}!important}.button{background:${C.accent[1]}!important}.button a{color:${C.onAccent[1]}!important}`;

/**
 * The word band of a mail about a deadline (DESIGN.md, E-mails): the silent answer as live text, one line that says the
 * same, and one cell per day. `days` stays away when a fact is missing: no level is drawn for an unclear period.
 */
export interface MailWord { word: string; line: string; days?: { gone: number; total: number } }

/** The plain-text part of a mail with word bands: the words first, as lines, in the order of the HTML part. */
export const mailText = (text: string, words: readonly MailWord[] = []) => [...words.map((w) => `${w.word}: ${w.line}`), text].join('\n\n');

function band({ word, line, days }: MailWord) {
  // shortcut: cells only up to seven days, a longer agreed period says its days in the line alone.
  const cells = days && days.total <= 7
    ? `<td width="28" style="width:28px;padding-top:3px"><table role="presentation" width="28" cellpadding="0" cellspacing="0">${Array.from({ length: days.total }, (_, i) => days.total - 1 - i).map((n) => { const c = n < days.gone ? 'voll' : 'leer'; return `<tr><td class="${c}" height="9" style="height:9px;font-size:0;line-height:0;background:${C[c][0]}">&nbsp;</td></tr><tr><td height="3" style="height:3px;font-size:0;line-height:0">&nbsp;</td></tr>`; }).join('')}</table></td>`
    : '';
  // "Nichts" at 88 px is wider than a phone leaves room for: a long word gets the smaller size. The line stands below it.
  const size = word.length > 4 ? 60 : 88;
  return `<tr><td class="still" style="padding:20px 24px;background:${C.still[0]}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td class="on" width="1" style="${HEAD}font-size:${size}px;line-height:84px;letter-spacing:-2px;color:${C.voll[0]};padding-right:16px">${escapeHtml(word)}</td>
${cells}<td style="font-size:0;line-height:0">&nbsp;</td></tr></table>
<p class="on" style="margin:4px 0 0;${TEXT}font-size:15px;line-height:21px;color:${C.voll[0]}">${escapeHtml(line)}</p></td></tr>`;
}

/** A line that is only a link, "https://…" or "Label: https://…"; with a full stop after it, it stays text. */
const LINK_LINE = /^((?:[^\n]+: )?https?:\/\/\S*[^\s.,;:!?)>])$/gm;

/**
 * The one frame of every mail: logo and name on the rail colour, subject as title, the text on a white sheet. Made from
 * the plain text, so both parts always say the same. A line that is only a link into the app (`base`, its address with
 * /app) becomes a button with the address below it; a `letter`, written by a person, stays as written. Only the logo loads.
 * `words` puts the word band above the subject; give the text part the same words with mailText.
 */
export function mailHtml(m: { lang: UiLang; subject: string; text: string; base: string; letter?: boolean; words?: readonly MailWord[] }) {
  const prose = (text: string) => text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => `<p class="ink link" style="margin:0 0 16px;${TEXT}font-size:17px;line-height:26px;color:${C.ink[0]};overflow-wrap:anywhere">${linked(p).replace(/<a /g, `<a style="color:${C.accent[0]}" `)}</p>`).join('\n');
  // The capture group puts the link lines at the odd places.
  const parts = m.letter ? [m.text] : m.text.split(LINK_LINE);
  const html = parts.map((part, i) => {
    const [, label, target = ''] = i % 2 ? /^(?:(.+?): )?(https?:\/\/\S+)$/.exec(part)! : [];
    if (!URL.canParse(target) || new URL(target).origin !== new URL(m.base).origin) return prose(part);
    const url = escapeHtml(target);
    return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0"><tr><td class="button" style="border-radius:2px;background:${C.accent[0]};mso-padding-alt:12px 24px"><a href="${url}" style="display:inline-block;padding:12px 24px;mso-padding-alt:0;${TEXT}font-size:17px;line-height:24px;font-weight:600;color:${C.onAccent[0]};text-decoration:none">${escapeHtml(label ?? msg(m.lang, 'mail.open'))}</a></td></tr></table>
<p class="meta" style="margin:0 0 24px;${TEXT}font-size:15px;line-height:22px;color:${C.meta[0]};overflow-wrap:anywhere">${url}</p>`;
  });
  return `<!DOCTYPE html>
<html lang="${m.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapeHtml(m.subject)}</title>
<style>:root{color-scheme:light dark}@media (prefers-color-scheme:dark){${DARK}}</style></head>
<body class="ground" style="margin:0;padding:0;background:${C.ground[0]}">
<table role="presentation" class="ground" width="100%" cellpadding="0" cellspacing="0" style="background:${C.ground[0]}"><tr><td align="center" style="padding:16px 8px 32px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;text-align:left">
<tr><td class="field" style="padding:12px 24px;background:${C.field[0]};${HEAD}font-size:20px;line-height:36px;color:${C.onField[0]}"><img src="${escapeHtml(m.base)}/logo-mail.png" width="36" height="36" alt="" style="border:0;vertical-align:middle;margin-right:12px">${escapeHtml(BRAND.name)}</td></tr>
${(m.words ?? []).map(band).join('\n')}
<tr><td class="sheet" style="padding:28px 24px 16px;background:${C.sheet[0]}">
<h1 class="ink" style="margin:0 0 20px;${HEAD}font-size:26px;line-height:32px;color:${C.ink[0]};overflow-wrap:anywhere;text-wrap:balance">${escapeHtml(m.subject)}</h1>
${html.join('\n')}
</td></tr></table></td></tr></table>
</body></html>`;
}
