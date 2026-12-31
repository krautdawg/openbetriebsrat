# Product

<!-- impeccable:product-schema 1 -->

Facts come from `research/openbetriebsrat/product.md`, `research/openbetriebsrat/legal.md` and `research/openbetriebsrat/competition/`. No interview was possible in this run. Inferred points are marked.

## Platform

web

## Users

- **Chair (Vorsitz), unpaid office** (primary): sees what must be decided by when, calls a valid meeting, gets the answer to the employer. Often between shifts, on a phone (inferred).
- **Deputy:** takes over at once when the chair is away.
- **Minute taker (Schriftführung):** minutes that grow out of the agenda, exact wording, no retyping.
- **Members:** may read the council's records at any time (§ 34 (3) BetrVG).
- **Substitutes, SBV, JAV:** see what the meeting they are invited to needs.
- **The employer never has an account.**

Target for version 1: councils of 3 to 11 members (choice, not evidence).

## Product Purpose

OpenBetriebsrat keeps the deadlines, meetings, resolutions and minutes of a German works council. Success: no case ends in silence by mistake, and for each answer the council can show the receipt, the invitation, the vote and the handover as one chain.

## Positioning

Open source (AGPL), self-hostable, German and English. Fair claim: "We found no open-source app that links § 99 and § 102 deadlines to resolutions and minutes for the whole council." Not fair: "There is none", or "the others are hobby projects".

## Operating Context

- A council office with one shared PC, a meeting room, a phone in the break. The employer's IT may run the machine.
- Requests arrive on paper or by mail, sometimes late on a Friday. The day of receipt decides everything.
- Output is paper: invitation, answer with reasons, minutes with two handwritten signatures, an attendance list each person signs.
- Data arrives as an Excel list. Deadlines are calculated again, never copied.

## Capabilities and Constraints

- Built on the suite chassis (Fastify, React, Vite, plain CSS with tokens). Brand lives in `tokens.css` and `brand.ts`.
- § 99: one week. § 102: one week, or without delay and at most three days for a dismissal without notice; one week again if it comes with a run-out period because notice is ruled out. Calculation by §§ 187, 188, 193 BGB with the holidays of the state.
- A deadline is never shown as safe while a needed fact is missing.
- A case counts as answered only with a recorded handover: who received it, when, and what proves it.
- Votes as numbers. A majority of those present decides, so an abstention works like a No (§ 33 BetrVG).
- Personnel cases: names only inside the case, every opening is logged. Lists, mails and calendars use the case number.
- No audio, no transcription, no vote by click, no signature on screen.
- MCP server included, off at first; it does not read personnel cases.
- Not in version 1: elections, time records, staff councils of the public sector and of the churches.
- Fonts self-hosted, no external requests. Light and dark; print and PDF always light.

## Brand Commitments

- Own identity: not the KI Katapult house style, not a sister app.
- Signature: the silent Ja. The word shows only what has arrived at the employer.
- "Du" for one person, "Ihr" for the council, neutral on paper.
- No fists, no handshakes, no meeting photos, no scales or paragraph signs as decoration.

## Evidence on Hand

None: no customers, quotes, figures or endorsements. Do not invent any. All people, cases and votes in the prototypes are invented and say so.

## Product Principles

1. First what goes out today.
2. Decided is not answered.
3. Unknown looks unknown.
4. Every date shows how it came about and who entered it.
5. The app calculates and reminds; the judgement stays with people.

## Accessibility & Inclusion

WCAG 2.2 AA as target. 18 px text, 48 px controls, visible focus, no meaning by colour alone, reduced motion respected, both languages complete. Known exception: the day scale in the landing hero is 24 to 26 px high on phones, which meets AA (24 px) but not 44 px.
