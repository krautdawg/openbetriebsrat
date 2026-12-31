---
name: OpenBetriebsrat
description: Fristen, Sitzungen und Niederschriften eines Betriebsrats
colors:
  ground: "#eceef1"
  sheet: "#fbfcfd"
  sunk: "#dde1e7"
  rail: "#1e2128"
  rail-raised: "#383d48"
  ink: "#17191e"
  ink-secondary: "#414651"
  ink-meta: "#575d69"
  still: "#d3e83a"
  still-empty: "#728200"
  still-full: "#17191e"
  ok-green: "#1b6742"
  warn-olive: "#5f5200"
  error-red: "#a81f2b"
  demo-grey: "#c4cad4"
  dark-ground: "#15171b"
  dark-sheet: "#1f2228"
  dark-sunk: "#2d313a"
  dark-rail: "#0b0c0f"
  dark-rail-raised: "#2a2e37"
  dark-ink: "#eff1f4"
  dark-ink-secondary: "#c3c9d2"
  dark-ink-meta: "#a3abb7"
  dark-still: "#3b4309"
  dark-still-empty: "#84923a"
  dark-still-full: "#f1f8c4"
  dark-ok-green: "#82d3a4"
  dark-warn: "#dccb62"
  dark-error-red: "#ff9f99"
  dark-demo-grey: "#434955"
typography:
  poster:
    fontFamily: "Golos Text Variable, Golos Text, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(2.125rem, 6.1vw, 5.25rem)"
    fontWeight: 800
    lineHeight: 1.04
    letterSpacing: "-0.03em"
  display:
    fontFamily: "Golos Text Variable, Golos Text, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(1.875rem, 1.3rem + 1.9vw, 2.625rem)"
    fontWeight: 800
    lineHeight: 1.1
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "Golos Text Variable, Golos Text, Segoe UI, system-ui, sans-serif"
    fontSize: "1.625rem"
    fontWeight: 800
    lineHeight: 1.1
  body:
    fontFamily: "Golos Text Variable, Golos Text, Segoe UI, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Golos Text Variable, Golos Text, Segoe UI, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 650
    lineHeight: 1.3
rounded:
  base: "2px"
spacing:
  s-1: "4px"
  s-2: "8px"
  s-3: "12px"
  s-4: "16px"
  s-5: "24px"
  s-6: "32px"
  s-7: "48px"
  s-8: "64px"
components:
  button:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.base}"
    height: "48px"
    padding: "8px 24px"
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.sheet}"
    rounded: "{rounded.base}"
    height: "48px"
  word-tile-silent:
    backgroundColor: "{colors.still}"
    textColor: "{colors.still-full}"
  word-tile-own:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
  input:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.base}"
    height: "48px"
---

# Design System: OpenBetriebsrat

`docs/design/tokens.css` is the source of every value; this file explains it. Reference for each part: `docs/design/prototypes/`, reference for each state: `docs/design/prototypes/app-bausteine.html`. Paths below are relative to `docs/design/`.

**Data, rules and navigation come from the specification** (`openspec/changes/openbetriebsrat-core`). The prototypes were drawn beside it; where they differ, the text below already follows the specification:

| Prototype | Build |
|---|---|
| Navigation "Vorgänge", path `/vorgaenge` | "Anfragen", `/anfragen`. "Vorgang 31" stays the neutral name of one request on paper, in agenda titles and mails |
| Groups Heute, Diese und nächste Woche, Abgelaufen, Beantwortet | Klären, Heute, Läuft, Beantwortet |
| Tab bar below 1081 px with five entries | below 861 px with four: Übersicht, Anfragen, Sitzungen, Mehr |
| The mail says that resolution and handover are missing, and the day of receipt | number, paragraph, last day, link. What the council has decided or not stays in the app |
| One word per case | with ordinary and extraordinary dismissal in one request two words, Ja and Nichts, each with its own last day |

## Overview

**Creative North Star: "Das stille Ja" (the silent Yes)**

If the council says nothing, its consent counts as given. The app writes that answer in heavy letters on hi-vis yellow and lets the ink rise day by day. **The word shows only what has arrived at the employer.** So a resolution alone changes nothing; the recorded handover does.

**Key characteristics**
- One word per case, in the list, on the case, in the minutes, in the mail.
- One loud colour with one meaning: nothing has arrived yet.
- Everything the council says or does is ink: its own word, buttons, links, focus.
- 18 px text, 48 px controls, ruled lists, no boxes around rows.
- No photographs, no icons as decoration.

## Colors

- **Yellow** (`--still`, #d3e83a): the employer has heard nothing. Word tiles, the open step in the history, landing hero, logo. Never a button, a highlight or a hover.
- **Olive** (`--still-leer`, #728200): the part of the word that is still free, 3.1:1 on the yellow. **Full ink** (`--still-voll`, #17191e): 12.8:1.
- **Ink** (#17191e): text and every action. 15.1:1 on the ground; its button text 17.1:1. **Secondary** (#414651) 8.1:1, **meta** (#575d69) 5.6:1 and 5.0:1 on sunk.
- **Ground** (#eceef1), a cool concrete grey. **Sheet** (#fbfcfd): inputs, buttons, the council's own word. **Sunk** (#dde1e7): hover, skeletons, the open agenda item. **Rail** (#1e2128): graphite.
- **State:** green (#1b6742, 5.8:1) only for "arrived" or "saved", always with a tick and words. Red (#a81f2b, 6.2:1) only for an input error, a failed save or a deletion. Olive-brown (#5f5200, 6.7:1) for a warning. Grey (#c4cad4) is the demo banner.

**An expired deadline is not red.** The word is full and a sentence states the consequence. A running one is never green: nothing about it is safe.

### Dark theme

Its own palette, not an inversion. Ground #15171b, sheet #1f2228, rail #0b0c0f. The yellow turns into a deep olive field (#3b4309), the free part is #84923a (3.0:1), the ink becomes pale yellow (#f1f8c4, 9.5:1). Text 15.8:1, secondary 10.7:1, meta 7.7:1. The logo tile stays bright in both themes. Paper previews stay a white plate.

All figures come from `node contrast.mjs`, rounded down. It checks the pairs of the chassis `tokens.test.ts` plus this product's own. All pass; the lowest text pair is 5.0:1 (meta on sunk, light), the lowest graphic pair 3.0:1.

**How it switches.** Each colour is `light-dark(light, dark)`. The system decides, `data-theme="light|dark"` on `<html>` overrides. Print and PDF are always light; e-mails follow the reader's mail program.

## Typography

One family: **Golos Text** (variable, 400 to 900). Weight 800 for headlines, 650 for labels and row heads, 400 for text; 900 exists only as the outline of the answer word. SIL Open Font License 1.1, self-hosted through `@fontsource-variable/golos-text` 6.0.0. No external requests.

- **Scale:** page title 30 to 42 px, section head 26, item head 20, body 18, second lines and table heads 16. Tab bar labels 14, on phones 13. Prose up to 70ch.
- Heads: one colour, one weight, sentence case, left-aligned, `text-wrap: balance`. No label above a heading.
- **Figures:** tabular only in table columns and count inputs.
- § and Abs. are followed by a no-break space.

## The answer word

Two copies of one outline lie on top of each other: the free part, and the full part cut at the level `--p`. `prototypes/build.mjs` (`wort()`, `kachel()`) and the end of `prototypes/base.css` are the reference.

| State | What it looks like | Text beside it |
|---|---|---|
| Just received | olive word on yellow, empty | Ab morgen läuft eine Woche |
| Running | ink rises from below | last day, what is missing |
| Last day | only the top slice is free | "heute", and one filled button |
| Expired | completely full, still yellow | the consequence as a sentence |
| A fact is missing | hatched, no level | "unklar", or the date with "vorsorglich" |
| Only papers asked for, or only the urgency disputed | unchanged, the ink keeps rising | that the period keeps running |
| Dismissal without notice | **Nichts** instead of Ja | Ab morgen kann der Arbeitgeber kündigen, ohne Eure Bedenken zu kennen |
| Answered with No | **Nein** in ink on paper, underlined | green tick: Angekommen am … |
| Answered with Yes | **Ja** in ink on paper, underlined | the same |
| Answered, last day not known | the answer word as above | no tick: Am … angekommen. Der letzte Tag stand nicht fest. |
| Arrived on the last day, no time or after closing time | as answered | that it counts only during usual office hours |

English: Yes, No, Nothing.

- **Level.** `p = (today - received - 1) / (last day - received)`, between 0 and 1, in calendar days. The day of receipt does not count, today is still free. The last day comes from the server's calculation, never from the drawing.
- **Missing facts win over the level.** No receipt, unclear completeness or unclear kind of dismissal: hatched. Never draw an exact level for them.
- **Nothing but a recorded handover** removes the yellow: who received it, when, what proves it. An answer sent without proof stays yellow.
- **The word is plain language.** The legal term stands beside it: Zustimmung verweigert, Bedenken nach § 102 Abs. 2.
- **Only for §§ 99 and 102.** Other deadlines get a date in a row, no word, because silence means something else there.
- **Sizes:** about 28 to 44 px high letters in lists, a third of the page on a case, the first screen on the landing page, 88 px text in mails. Below 24 px letter height only on paper.
- **Text.** One label for screen readers: "Ohne Antwort: Ja, zu 86 Prozent abgelaufen". In the list the date and the reason carry the meaning too, so nothing depends on colour or level alone.
- **Grey printers:** full is dark, free is mid grey, hatched has stripes.
- **Motion:** only on the landing page: when a day is picked, the cut moves for 400 ms, and with reduced motion it changes at once. In the app it always changes at once. It never moves by itself on load.
- **Never** as a loading bar, a badge, a pattern, or for any other word.

**Logo.** The B on the yellow tile, five sevenths full. `logo.svg` (108), `favicon.svg` (32), `prototypes/logo-mail.png` for mails. On the yellow hero the B stands alone in ink. The rest of the name is set in Golos Text 800.

## Layout

8 px grid with a 4 px half step. App: 256 px rail and a content column of 1200 px at most. Below 861 px a top bar with the council's name and a 64 px tab bar with four entries. Landing container 1320 px, side padding 48 px, on phones 16.

- **Overview:** groups in the order Klären, Heute, Läuft, Beantwortet. Cases without a day of receipt stand first under Klären; expired ones and answers without proof follow there. A row holds word, kind and number, reason, date, one button. On phones the row becomes a block, the yellow column stays.
- **Case:** word left, next step right, then the calculation, then the history. One filled button per screen.
- **Meeting:** the current item left with its count, the agenda and the voters right. The result is a live sentence with the number needed.
- The landing hero is as high as the screen, up to 960 px.

## Elevation & Depth

Flat. Shadows only for things that float (sheets, menus) and under the pictures on the landing page.

## Shapes

2 px corners everywhere, 0 on word tiles. Rules are 1 px between rows and 2 px under heads. Inputs and buttons have a 2 px border (3.7:1 light, 5.2:1 dark).

## Components

- **Buttons:** primary is ink, secondary is a sheet with a border, deletion is a red border with red text and always asks first. Verb and object: "Übergabe eintragen", never "OK". A waiting button says so and keeps its width.
- **Fields:** label above, help or error below, linked by `aria-describedby`. An error says what is wrong and gives an example. The focus goes to the first wrong field.
- **Count field:** minus, number, plus, each 48 px; the number can be typed. The sum is checked against the voters present: "Eine Stimme fehlt noch" locks the button.
- **History:** time, event; the open step has a yellow cell.
- **Calculation:** a table with step, day, rule and who entered the fact.
- **Empty, loading, failed, question:** see `app-bausteine.html`. A failed save keeps the input and says what to write down on paper.
- **Icons:** Lucide, 20 px, stroke 2, only in the navigation and beside state words.
- **Focus:** 3 px ink ring, 3 px away; white on the rail.

## PDF

A4, always light, static text in the council's own name, no logo of ours. `prototypes/pdf-niederschrift.html`, printed copy `prototypes/niederschrift-beispiel.pdf`.

- Per resolution: exact wording, numbers of the vote, number needed, result. Right of it the council's word, underlined, and under it the small yellow tile with what applies until the answer arrives, and the last day.
- **Two lines for handwritten signatures** (chair and one more member) and an attendance list everyone signs by hand (§ 34 (1) BetrVG). Never a drawn or typed signature.
- Names of the people concerned stay out of the minutes; they stand in the annex ("Vorgang 31").
- Body 13 px (9.75 pt), nothing below 12 px (9 pt). Page number and meeting number at the foot of each page.
- An invented example says "Muster mit erfundenen Angaben" at the top.

## E-mails

Every mail of the product uses one frame, `mail()` in `prototypes/build.mjs`; `prototypes/mail-frist.{de,en}.{html,txt}` are the reference. **Kinds:** deadline reminder, missing fact, invitation, change of invitation for a substitute, minutes ready to sign, account mails (invitation, sign-in, reset), hosted billing mails. Only the texts change.

1. **Bar:** graphite, 36 px logo (PNG with an empty alt), name as text.
2. **Word band**, only in mails about a deadline: the word as live text (88 px, weight 800 in the reader's system font) on yellow, beside it **seven table cells**, one per day, and one line that says the same in words. Outlines and clipping do not survive mail programs, cells do. For three days, three cells. When a fact is missing, no cells and the word "unklar" in the line. All other mails start with the headline.
3. **Headline** 26 px, the same as the subject. Then number, paragraph and last day, one button, the link as text. Never whether the council has voted.
4. **Last paragraph** in meta: who gets this mail and why, and that the date was calculated from the council's own entries.

- **No names of employees, no reasons, no kind of case in subject, preheader or body.** Number and paragraph only. The employer may run the mail server.
- One column, 600 px at most, tested at 360 px; no line may push the frame wider (`overflow-wrap: anywhere`).
- Light and dark with `color-scheme` and a `prefers-color-scheme` block. Programs that ignore it get the light version. Text colours are set on the cells, so forced darkening stays readable (not tested in real programs).
- System fonts only, no web font, no remote image, no tracking pixel, no tracked links.
- **Plain text** always goes along with the same content in the same order; the word becomes a line: "Ja: Antwort ohne Euer Zutun. 5 von 7 Tagen sind um."
- German with Du and Ihr, English complete. The language follows the account.

## For the builder

- **New tokens** beside the chassis names: `--still`, `--still-leer`, `--still-voll`, `--weight-display`. All chassis names are present. Add the three pairs to `tokens.test.ts`; the values are in `contrast.mjs`.
- `BRAND.themeColor` is #1e2128, `themeColorDark` #0b0c0f.
- **Word:** one React component over `prototypes/words.json`. Do not set it as live text, because the crop of the outline makes a percentage true. New word: add it to `words.py` and run it.
- **One function** returns `{ word, state, level, lastDay, reason }` on the server. App, PDF, mail and MCP read it. Test it with `research/openbetriebsrat/import-samples/erwartung-fristen.csv`; the prototype passes all ten cases, with only two holidays built in.
- **Mail:** `mailHtml` in the chassis needs one optional block for the word band.
- **PDF on the server** is set in Source Sans 3 (400, 600; `FONT`, `FONT_BOLD` in `src/server/pdf/letter.ts`), not in Golos Text: Golos has no Vietnamese and no Greek letters, and a letter must print the name of the person concerned right. The word comes from its paths.
- **Landing hero** works without script: radios, a checkbox and `:has()`.
- **Placeholders in the prototype:** links for source code, message, imprint and privacy; the English landing page (only the words and the mail exist in English); `%FOOTER%` and the sign-up slot of the chassis.
- The rail names where the server runs ("Läuft auf dem Rechner im Betriebsratsbüro"). It must come from the configuration, or be left out.

## Do's and Don'ts

**Do**
- Do show "unklar" when a fact is missing.
- Do say "letzter Tag nach Euren Angaben".
- Do put the legal term beside the plain word.
- Do keep one filled button per screen.

**Don't**
- Don't use yellow for anything the employer has already heard.
- Don't turn the word into Nein when the vote is counted.
- Don't use red or a countdown clock to make people hurry.
- Don't write "Ja" for a dismissal without notice.
- Don't put a name into a list, a subject line or a file name.
- Don't write rechtssicher, gerichtsfest, konform or "Frist gewahrt".
