Lanes follow design.md §7. L0 runs alone and leaves the suite green; l1 to l5 run in parallel, each in its own git worktree with its own databases, and edit only the files their lane owns; L6 runs alone last.
Before hand-off every lane runs `npm run typecheck`, `npm run lint`, its vitest folder with `--maxWorkers=2` and its own e2e spec, one after another, each heavy command behind the suite's lock.
A change needed outside the lane's files goes into `HANDOFF-<lane>.md` for L6. Appearance comes from `DESIGN.md`. Small commits, no push.

## 1. L0 Foundation (alone, first)

- [x] 1.1 Databases `openbetriebsrat_test`, `_e2e` in `tests/`, `e2e/`, `playwright.config.ts` and CI; `E2E_PORT` 3490; package name, `src/shared/brand.ts`, plugin folder, `AGENTS.md`; tokens, fonts, logo and favicon from `docs/design`
- [x] 1.2 Migrations `1000` to `1002` exactly as design.md §1, Kysely types; `orgToday` calls `br_today`; `foundation.test.ts` from `worked-example.sql`, every rule of §1.5 provoked once, the races of `worked-example-races.sh`
- [x] 1.3 `holidays.ts`: table, URLs and reading date from design §3.1; open the act of Niedersachsen at VORIS and mark it in the code if that fails; Easter from 2026 to 2040 against a second source
- [x] 1.4 `deadline.ts` from `worked-example.ts` with `steps[]`, and `wordOf` after `DESIGN.md`; `deadline.test.ts` with line 1, every further row of the file and the property test of §8
- [x] 1.5 `votes.ts` as mirror of `br_resolution_compute`; test of all combinations up to nine seats through both; line 2
- [x] 1.6 `policy.ts`: modules `council`, `meetings`, `cases`, six built-in roles, `AGENT_OPERATIONS`, audit modules, labels in both languages; every write to `role_grant` out of chassis routes and tests (409 `rights-follow-mandate`), own roles gone
- [x] 1.7 `createCouncil` for setup, `seedAccounts.ts` and the operator route; `/council/setup`; `assertChairLeft`; 409 `council-not-set-up` before
- [x] 1.8 `gate.ts` closed by default: stand-ins and guests only on routes marked own, factor for cases, agents and API keys by allow list; `gate.test.ts` for all six roles, before, on and after the meeting day, former member, foreign organisation
- [x] 1.9 Files encrypted on disk (`store.ts` from openbetreuung), purpose `record` unreachable through `/documents`; `caseView` with `case.viewed`; `people.ts`
- [x] 1.10 `errorForLog`, `acceptRawBytes`, `laneTexts`, `pdf/table.ts` copied from openfriedhof; `refusals.ts`; query cut from the request log
- [x] 1.11 Settings routes and pages: council data, hosting shape with its sentence, factor for cases, agent switch; setup questions of §6
- [x] 1.12 Every file and folder of the lane table as a stub with final schemas (501 `not-built`), registered; raw upload rule, `DEMO_LOCKED`, `IDEMPOTENT_ROUTES`, `Countable`; test: operation IDs, rights and marks equal the tables of design §2; the demo seed goes through `createCouncil`
- [x] 1.13 Shell, navigation, phone bar, overview frame, shared components (the answer word over `docs/design/prototypes/words.json`, state of a period, name behind the case, proof form); keyboard and screen-reader text
- [x] 1.14 GDPR: Art. 15 tables, blockers, anonymise, replay, full export as handover package; the five mails in the brand frame with the optional word band of `DESIGN.md` in `mailHtml`, HTML and text, both languages, checked at 360 px in light and dark
- [x] 1.15 `tests/br/fixtures.ts` (the council of the worked example, users per role, agent token); attack suite green; owned paths checked for overlap by script; full vitest and e2e suite, `openspec validate --all --strict`

## 2. l1 Cases, deadlines, replies

- [x] 2.1 New case in one short form, everything but the kind may be missing; kinds explained in one line each; hint for twenty voters and fewer
- [x] 2.2 List in the four groups with order, initials and next step; name search logged without the term
- [x] 2.3 Case page: periods with steps and statute, plain day beside the moved one, missing facts as questions to answer on the spot; two periods for `dismissal_both`; provisional measure stays under Heute until disputed; extension with the day it was agreed; "nicht rechtzeitig angefordert" as a question
- [x] 2.4 Files with "vom Arbeitgeber als geheim gekennzeichnet"; readers of the case
- [x] 2.5 Reply from an adopted resolution, grounds in the words of the statute, letter as PDF, letter asking for papers; which period a letter answers; statement to an authority; hint before a final statement that it ends the hearing early
- [x] 2.6 Delivery with day, hour, person, proof and note; void with reason; close with frozen calculation, reopen by the chair
- [x] 2.7 `getDeadlineCalculation` and `getStatuteReferences` without storing anything
- [x] 2.8 `runCaseReminders` as §3.6, safe to repeat; no name in subject or text
- [x] 2.9 Components `CaseFacts`, `CaseGroups`; e2e `30-cases` with lines 1, 6 and 11 of the worked example

## 3. l2 Council, accounts, stand-ins

- [x] 3.1 Page Gremium: members by list or votes, substitutes, offices, SBV, JAV, office staff; free seats, minority count, hint from nine seats
- [x] 3.2 Mandates begin, end, move up; offices change; `last-admin` in every path, also for a locked account
- [x] 3.3 Next term prepared and activated; the old one ends the day before; nobody loses access by the regular end
- [x] 3.4 Accounts by invitation, link shown once; office staff only with the day of the council's resolution, personnel cases with a second one
- [x] 3.5 Absences, own and for others, never with an illness
- [x] 3.6 `standIn.ts` as §3.3: Hanno → Emil, Lena → by hand, Axel → by hand, equal votes, missing facts; explanation in words
- [x] 3.7 e2e `31-council` with lines 3 and 9

## 4. l3 Meetings

- [x] 4.1 Meeting and copy of an earlier agenda; items with neutral title, hint while typing, goal, majority with presets, proposal, papers
- [x] 4.2 `addCaseToMeeting`: neutral title, warning if the meeting lies after the target day, affected member marked
- [x] 4.3 Invitation: freeze, mail to people with address, PDF for the others, state per person (sent, opened, answered, failed), supplement
- [x] 4.4 Reply for oneself and by phone; "komme nicht, könnte aber"; stand-in from the proposal or by hand with reason; next one when somebody declines
- [x] 4.5 Check list of §3.4 with its closing line; cancel and copy
- [x] 4.6 Page of one meeting for stand-ins, SBV and JAV; drafts of agents adopted or deleted
- [x] 4.7 e2e `32-meetings` with line 4

## 5. l4 Session, resolutions, minutes

- [x] 5.1 Open the session; attendance for all in one table, room or remote; late, left, affected per item; quorum always visible
- [x] 5.2 Vote: numbers, result while typing, stored result from the database; late item with its unanimous vote; JAV; correction before the signature
- [x] 5.3 Resolution list with taken-over ones marked; suspension with the running deadline beside it, second vote, no new letter from the old resolution
- [x] 5.4 Minutes from the agenda, who led, what § 34 (1) still misses, confirmation of remote members in text form
- [x] 5.5 PDF with attendance list and two signature lines, excerpt, print number and fingerprint; signature note only for the current print, then locked; scan; objection and addendum
- [x] 5.6 e2e `33-session` with lines 5, 7 and 8, on a phone too

## 6. l5 Import, retention, concept paper

- [x] 6.1 Reader from openbetreuung without bank parts; three layouts of §4 with mapping, dropped columns, questions, preview, commit, undo
- [x] 6.2 The three samples against `erwartung-fristen.csv`; same file twice; missing receipt; "einstimmig"; numbering goes on at 2027/016
- [x] 6.3 `retentionProposals`, keep with reason, erase with confirmation; line 10 to the day; numbers stay, free texts that must stay filled say "entfernt"; person without other records anonymised
- [x] 6.4 Concept paper and register text from the settings, with the sentence on who runs the server
- [x] 6.5 e2e `34-import-retention`

## 7. L6 Integration (alone, last)

- [x] 7.1 Merge the lanes, apply every `HANDOFF-<lane>.md`, no stub left
- [x] 7.2 Demo of design §6 with three public accounts, days relative to today, no mail, safe to start again
- [x] 7.3 Landing page in both languages; imprint and privacy are links of the operator (`IMPRINT_URL`, `PRIVACY_URL`, with `%LANG%`), because their text names who runs the server; test of both catalogs and all mails for the words of `legal.md` 7
- [x] 7.4 Agent texts, `productGuide`, plugin with `frist-rechnen` and `sitzung-vorbereiten`, `server.json`; test: no agent answer contains a name of the fixtures
- [x] 7.5 README, `docs/` (installation in the three hosting shapes with backup as a step, data protection, limits, administrator arrangement as own text); feedback button on every signed-in page
- [x] 7.6 `tests/br/acceptance.test.ts` with all eleven lines of the worked example; `e2e/39-chain.spec.ts`
- [x] 7.7 Full suite, axe on every page in both themes at 390 and 1280 px, `openspec validate --all --strict`

## 8. Legal review of 29 December 2026

- [x] 8.1 F1, F2, F3, F14: resolutions, suspension and the person of a case; `tests/br/legal.test.ts`
- [x] 8.2 F4 to F8: receiver, office hours, run-out period, extension, § 103; the review's worked examples in `tests/br/deadline.test.ts`
- [x] 8.3 F9 to F13, F15: register text, base for video objections, texts
- [x] 8.4 Migration `1004` on a database with cases and votes
