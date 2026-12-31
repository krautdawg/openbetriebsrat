import type { CSSProperties } from 'react';
import type { AnswerWord as Value } from '../../../../shared/br/deadline.ts';
import outlines from '../../../../shared/br/words.json' with { type: 'json' };
import { useText, useUiLang } from '../../../lang/index.ts';

const OUTLINE = { de: { yes: outlines.Ja, no: outlines.Nein, nothing: outlines.Nichts }, en: { yes: outlines.Yes, no: outlines.No, nothing: outlines.Nothing } } as const;

/**
 * What the employer hears about one period, as a word whose ink stands at the level the server calculated (DESIGN.md, "The
 * answer word"). Yellow while nothing has arrived, hatched while a fact is missing, underlined ink for the council's own answer.
 * Its size follows the font size of the tile. Takes `word` of a CasePeriod; show nothing where that is null.
 */
export function AnswerWord({ value }: { value: Value }) {
  const tx = useText();
  const { lang } = useUiLang();
  const { w, h, d } = OUTLINE[lang][value.word];
  const own = value.voice === 'own', word = tx(`br.word.${value.word}`);
  const label = own ? tx('br.word.own', { word }) : value.level === null ? tx('br.word.unclear', { word }) : value.level >= 1 ? tx('br.word.passed', { word }) : tx('br.word.running', { word, percent: Math.round(value.level * 100) });
  const outline = (part?: string) => <svg className={part} viewBox={`0 0 ${w} ${h}`} aria-hidden><path d={d} /></svg>;
  return (
    <span className="kachel" data-word={value.word} data-voice={value.voice}>
      <span className={`wort${own ? ' eigen' : value.level === null ? ' unklar' : ''}`} role="img" aria-label={label} style={{ '--p': value.level ?? 1, width: `${w / 1000}em` } as CSSProperties}>
        {own ? outline() : <>{outline('leer')}{outline('voll')}</>}
      </span>
    </span>
  );
}
