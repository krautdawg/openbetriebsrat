# OpenBetriebsrat: Direction

**Das stille Ja (the silent Yes).** If a works council says nothing, the statute answers for it: after a week its consent counts as given. The app writes that word and fills it with ink, one day at a time. Only the council's own answer, received by the employer, replaces it.

Facts come from `research/openbetriebsrat/product.md`, `research/openbetriebsrat/legal.md` and `research/openbetriebsrat/competition/design-voice.md`. Nobody could be asked in this run; inferences are marked. System used: its own, not the KI Katapult house style and not a sister app.

## Brief

- **Subject, audience, job:** the one week in which silence counts as consent ([§ 99 (3)](https://www.gesetze-im-internet.de/betrvg/__99.html), [§ 102 (2) BetrVG](https://www.gesetze-im-internet.de/betrvg/__102.html)); chair, deputy and minute taker, unpaid, between shifts; get the council's answer to the employer before that week is over.
- **Feel:** plain-spoken.
- **Signature move:** the silent Ja. One rule: *the word shows only what has arrived at the employer.*

## What we take from the average voice, and what we leave

| Taken | How we use it |
|---|---|
| Light ground, bold sans-serif headline, left-aligned | Kept, at 18 px body text |
| Sidebar and tables | Kept, a graphite rail and ruled lists without boxes |
| The exact legal terms | Kept, always beside the plain word |
| A deadline calculation with its paragraph (Auterra shows one) | Kept, as a table that says who entered each fact |

**Left out:** stock photos of meetings, "rechtssicher", "DSGVO-konform" with flags, laptop frames, rows of feature cards, discounts, the demo call as the main door, red, small grey text, mascots, green ticks on running deadlines.

**Where we go further than the 8 products looked at.** As far as their public pages show: none has a dark theme or an English site, leads with the deadline, shows finished minutes, or says who can read the data. This is a finding about 8 public sites, so never print "the first" or "the only one".

## Colour, and where it comes from

Hi-vis yellow (#d3e83a), the colour of the safety vest on the shop floor. It is the designer's image, not a claim. It has one meaning: *the employer has heard nothing yet.* Ink is everything the council says and does. No red on deadlines.

Free among the neighbours: orange is OpenElterninitiative, dove blue OpenBetreuung, earth and berry OpenFriedhof, reseda and royal blue OpenGanztag, rose and green OpenJagdgenossenschaft, petrol OpenHACCP; dark green with mint is Auterra, indigo BRbase, red the unions. KI Katapult's yellow (#FFDE04) is warmer and is not used.

## The signature in five places

- **Landing:** the headline runs into the word: "Sagt Ihr nichts, heißt das **Ja**". The days beside it can be picked and set the level. One tick turns it into a "Nein".
- **App, list:** every case has its word; the yellow column shows at a glance what is unanswered.
- **App, case:** recording the handover flips the tile. Recording the resolution does not.
- **PDF:** the council's word is underlined like a signature; beneath it stands what applies until it arrives.
- **E-mail:** the word as text with seven cells beside it.

## Three directions sketched

1. **Das stille Ja** (chosen). It says the rule everybody trips over in one word, and works at 40 px, on paper and in a mail.
2. **Die Kette:** request, deadline, resolution and handover as links of one chain. Right about the work, but it looks like any process bar. Survives as the second landing section and as the history of a case.
3. **Zwei Unterschriften:** everything set as signed minutes. Right on paper, slow on a screen that must say "today". Survives in the underline and in the PDF.

Dropped early: a strip of days, because BRbase's calculator already shows one.

## Voice

"Du" for one person, "Ihr" and "Euch" for the council, neutral wording on paper. Short verbs. "Letzter Tag nach Euren Angaben", "berechnet aus Euren Angaben". Never rechtssicher, gerichtsfest, BetrVG- or DSGVO-konform, "Frist gewahrt", "digitale Unterschrift", "Beschluss per Klick", "Ende-zu-Ende", "offizielles Formular", and never "Der Arbeitgeber kann nicht mitlesen" without the condition. The employer is not an enemy; he also pays the bill (§ 40 BetrVG).

## Landing page

One goal, **Demo öffnen**, at the top and at the end. Order: the silent Ja, the chain of one case, what happens when a fact is missing, the overview, the minutes, who can read the data, how to get it, a Ja you say yourself. No proof section, because there is no proof yet.

## Where two sources disagreed

`product.md` wants an early, precautionary date when documents are missing; `legal.md` wants no certain end date. Both hold: the word is hatched (level unknown) and the date carries "vorsorglich". Without a day of receipt there is no date at all and the case stands at the top.

## Open for Tim

1. **Headline.** "Sagt Ihr nichts, heißt das Ja" holds for § 99 and for an ordinary dismissal. For a dismissal without notice the statute has no such sentence, so the app writes "Nichts" there. The landing page leaves that out of the hero and shows it in the overview.
2. **Du and Ihr.** The suite rule. 6 of the 8 competitors say Sie.
3. **Name.** `product.md` found no conflict; a similarity search is open. The mark is a B and would also fit "Betriebsratsheft".
4. **Golos Text** comes from the Russian foundry ParaType. The licence is free (OFL 1.1). If the origin is a problem, change the family and rerun `words.py`.
5. **A promise in the table "Wer den Server betreibt":** "Zugriff nur auf Bitte des Vorsitzes, mit Protokoll" must be true in the hosted edition before launch, or the line goes.
