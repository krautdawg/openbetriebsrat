<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="assets/banner-compact-dark.png">
  <source media="(max-width: 600px)" srcset="assets/banner-compact-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.png">
  <img src="assets/banner-light.png" alt="OpenBetriebsrat: Sagt Ihr nichts, heißt das Ja. Das Wort Ja steht auf gelbem Grund und ist gut zur Hälfte mit Schwarz vollgelaufen: Vier von sieben Tagen sind vorbei.">
</picture>

# OpenBetriebsrat für Claude Code: Frist rechnen, Sitzung vorbereiten

Das Plugin verbindet Claude Code mit Eurer Installation von OpenBetriebsrat, der quelloffenen Software für Betriebsräte. Claude lässt die App Fristen nach § 99 und § 102 BetrVG rechnen und entwirft Sitzungen mit neutraler Tagesordnung. Personalfälle, Beschlüsse und Niederschriften sieht es nicht.

[Demo](https://openbetriebsrat.saas-killer.de/app/anmelden) · [Anleitung](../../docs/anleitung.md) · [Quellcode](https://github.com/krautdawg/openbetriebsrat) · [Datenschutz](#datenschutz) · [English](#english)

## So sieht das aus

Nachgestellt mit erfundenen Angaben:

```text
> /openbetriebsrat:frist-rechnen Am 22. März 2027 kam eine Versetzung
  beim Vorsitz an, Unterlagen vollständig. Bis wann müssen wir antworten?

Letzter Tag nach Euren Angaben: Dienstag, 30. März 2027
  22.03.  Eingang beim Vorsitz, zählt nicht mit
  29.03.  Eine Woche danach. Ostermontag, weiter zum nächsten Tag
  30.03.  Letzter Tag (Feiertage für Niedersachsen)

Nehmt Euch Donnerstag, den 25. März vor: Danach kommen Karfreitag und
Ostern. Die Antwort zählt erst, wenn sie beim Arbeitgeber angekommen ist.
```

## Installieren

Vorher einschalten: Assistenten haben keinen Zugriff, bis der Vorsitz ihn unter **Einstellungen → Betriebsrat** mit dem Tag Eures Beschlusses einschaltet. In der Demo ist er an.

**Claude Code**

```text
/plugin install openbetriebsrat --marketplace krautdawg/openbetriebsrat
```

In älteren Versionen mit zwei Befehlen im Terminal:

```sh
claude plugin marketplace add krautdawg/openbetriebsrat
claude plugin install openbetriebsrat@openbetriebsrat
```

Claude Code fragt nach der Adresse Eurer Installation (ohne `/mcp`). Zum Ausprobieren nimmst Du die Demo `https://openbetriebsrat.saas-killer.de`. Beim ersten Aufruf öffnet sich der Browser: anmelden, auswählen, was der Assistent darf, erlauben.

**Codex** (nur die Werkzeuge, ohne die Aufgaben)

```sh
codex mcp add openbetriebsrat --url https://<eure-instanz>/mcp
```

**Claude Desktop, claude.ai und andere MCP-Clients:** Adresse `https://<eure-instanz>/mcp`, Schritte in [docs/agents.md](../../docs/agents.md).

## Zwei Aufgaben und die Regeln dazu

| Skill | Was passiert |
|---|---|
| `/openbetriebsrat:frist-rechnen` | Fragt nach Eingang, Empfänger und Unterlagen, lässt die App rechnen und erklärt jeden Schritt |
| `/openbetriebsrat:sitzung-vorbereiten` | Entwirft eine Sitzung mit Tagesordnung, ohne Namen in den Titeln |
| `openbetriebsrat` | Die Regeln: was der Assistent sieht und was bei Euch bleibt. Claude lädt sie selbst. |

Frag zum Beispiel: „Eine Versetzung kam am Montag beim Vorsitz an. Bis wann müssen wir antworten?“

## Werkzeuge des MCP-Servers

Der Assistent bekommt höchstens 9 Operationen einzeln als Werkzeuge. Schreiben kann er mit drei davon:

| Werkzeug | Was es tut |
|---|---|
| `getDeadlineCalculation` | Eine Frist aus Angaben ohne Namen rechnen, ohne etwas zu speichern |
| `getStatuteReferences` | Die Fristen, die die App kennt, mit Paragraf und Lesetag |
| `getMeetings`, `getMeetingsId` | Sitzungen und neutrale Tagesordnungen lesen |
| `postMeetings`, `postMeetingsIdItems` | Eine Sitzung oder einen Punkt als Entwurf anlegen |
| `getTasks`, `postTasks` | Aufgaben lesen und anlegen |

Alle Werkzeuge: [docs/tools.md](../../docs/tools.md)

## So arbeitet es

- **Die App rechnet, nicht das Sprachmodell.** Fehlt eine Angabe, nennt sie keinen letzten Tag, nur einen vorsorglichen.
- **Sitzungen und Punkte sind Entwürfe,** bis ein Mitglied sie übernimmt. Aufgaben legt der Assistent nur für Dich an, im Titel als Entwurf gekennzeichnet.
- **Einladen, abstimmen, unterschreiben und antworten machen Menschen.** Dafür hat der Assistent kein Werkzeug.
- **Er darf höchstens, was Du darfst.** Auf Wunsch weniger: Beim Verbinden wählst Du „Nur lesen“ oder „Lesen und ändern“.
- **Kein Token in einer Datei des Plugins.** Du meldest Dich im Browser an.
- **Jeder Aufruf steht im Protokoll** unter Einstellungen → Agenten. Dort trennst Du die Verbindung.

## Datenschutz

Das Plugin selbst schickt nichts an andere und sammelt nichts. Claude Code spricht mit der Installation, die Du nennst. Was der Assistent dort liest, geht an seinen Anbieter: Sitzungstage, Orte, Titel der Tagesordnung, Aufgaben und von Deinem eigenen Zugang Name und E-Mail-Adresse. Titel und Aufgaben tippt Ihr selbst: Steht dort ein Name, liest er ihn mit. Schreib keine Namen von Beschäftigten in den Chat und gib ihm keine Personalunterlagen. Läuft Claude auf einem Konto oder Gerät des Arbeitgebers, kann auch der mitlesen.

## Fragen

**Brauchen wir eine eigene Installation?** Für echte Daten ja. [So richtet Ihr sie ein.](../../docs/installation.md) Eine gehostete Ausgabe ist geplant und noch nicht buchbar.

**Kann ich mich auf den Tag verlassen?** Er stimmt nur, wenn Eure Angaben stimmen. Ob die Unterlagen vollständig waren oder wann ein Schreiben wirklich ankam, weiß die App nicht. Sie gibt keine Rechtsberatung.

**Kann Claude dem Arbeitgeber antworten?** Nein. Dafür braucht es Euren Beschluss, und den Brief übergebt Ihr selbst.

**Was kostet das Plugin?** Nichts. Du brauchst ein eigenes Konto für Claude oder einen anderen Assistenten.

## Entwickeln

```sh
claude plugin validate --strict plugins/openbetriebsrat
npx vitest run tests/plugin.test.ts
```

Einrichtung und Regeln: [README](../../README.md#entwickeln), [AGENTS.md](../../AGENTS.md)

## English

The plugin connects Claude Code to your installation of OpenBetriebsrat, the open-source software for works councils in Germany. Claude has the app calculate the periods of sections 99 and 102 BetrVG and drafts meetings with a neutral agenda. It does not see personnel cases, resolutions or minutes.

[Demo](https://openbetriebsrat.saas-killer.com/app/anmelden) · [User guide](../../docs/guide.md) · [Connecting agents](../../docs/agents.md#english) · [Privacy](#privacy)

| Skill | What happens |
|---|---|
| `/openbetriebsrat:frist-rechnen` | Calculate a period: asks for receipt, receiver and papers, has the app calculate and explains every step |
| `/openbetriebsrat:sitzung-vorbereiten` | Prepare a meeting: drafts it with an agenda, without names in the titles |
| `openbetriebsrat` | The rules: what the assistant sees and what stays with you. Claude loads them itself. |

**Install** with the commands above. Claude Code asks for the address of your installation (without `/mcp`); to try it, use the demo `https://openbetriebsrat.saas-killer.com`. On the first call your browser opens: sign in, choose what the assistant may do, allow.

**Switch it on first:** assistants have no access until the chair switches it on under **Settings → Works council** with the day of your resolution. In the demo it is on.

**Limits:** meetings and items are drafts until a member adopts them; the assistant creates tasks only for you, marked as a draft in the title. The assistant cannot invite, vote, sign or answer the employer. A day is only as right as the details you give, and the app gives no legal advice.

### Privacy

The plugin itself sends nothing to anyone else and collects nothing. Claude Code talks to the installation you name. What the assistant reads there goes to its provider: days and places of meetings, agenda titles, tasks, and the name and e-mail address of your own account. You type titles and tasks yourselves; if a name is in one, the assistant reads it. Write no names of employees into the chat and give it no personnel papers. If Claude runs on an account or device of the employer, the employer may be able to read along. Every call is listed under Settings → Agents, where you disconnect it.

## Über das Projekt · About

OpenBetriebsrat ist ein unabhängiges Projekt von SaaS Killer, einer Marke von KI Katapult. Es gehört zu keiner Gewerkschaft, keinem Arbeitgeberverband und keiner Behörde und ist nicht mit Anthropic oder OpenAI verbunden. OpenBetriebsrat is an independent project of SaaS Killer, a brand of KI Katapult. It belongs to no trade union, employers' association or authority and is not affiliated with Anthropic or OpenAI. Claude, Claude Code and Codex are names of their owners.

[AGPL-3.0-only](../../LICENSE) · [Impressum · Legal notice](https://saas-killer.com/de/impressum) · [Sicherheitslücke melden · Report a vulnerability](../../SECURITY.md)
