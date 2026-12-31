import type { AnswerWord } from '../../shared/br/deadline.ts';
import type { UiLang } from '../../shared/lang.ts';
import { msg } from '../lang/index.ts';
import type { MailWord } from '../mail/html.ts';

/** The word band of a mail about one period; null once the employer has the council's own answer. No level for an unclear period. */
export function mailWord(w: AnswerWord, lang: UiLang): MailWord | null {
  if (w.voice === 'own') return null;
  return { word: msg(lang, `br.word.${w.word}`), line: w.days ? msg(lang, 'br.word.line', w.days) : msg(lang, 'br.word.unclear'), ...(w.days && { days: w.days }) };
}
