<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="plugins/openbetriebsrat/assets/banner-compact-dark.png">
  <source media="(max-width: 600px)" srcset="plugins/openbetriebsrat/assets/banner-compact-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="plugins/openbetriebsrat/assets/banner-dark.png">
  <img src="plugins/openbetriebsrat/assets/banner-light.png" alt="OpenBetriebsrat: Sagt Ihr nichts, heißt das Ja. Das Wort Ja steht auf gelbem Grund und ist gut zur Hälfte mit Schwarz vollgelaufen: Vier von sieben Tagen sind vorbei.">
</picture>

# OpenBetriebsrat

Quelloffene Software für Betriebsräte in Deutschland. Sie rechnet die Fristen nach § 99 und § 102 BetrVG, bringt jede Anfrage des Arbeitgebers auf eine Tagesordnung, hält Beschlüsse fest und schreibt Niederschrift und Antwort. [English summary](#english)

![Übersicht der App: Anfragen in den Gruppen Klären und Heute, jede mit ihrem Wort, dem letzten Tag und dem nächsten Schritt. Alle Angaben erfunden.](src/landing/uebersicht-de.webp)

**[Demo ohne Registrierung](https://openbetriebsrat.saas-killer.de/app/anmelden)** · **[Muster einer Niederschrift (PDF)](src/landing/niederschrift-muster.pdf)** · **[Anleitung](docs/anleitung.md)** · **[Installieren](docs/installation.md)** · **[Datenschutz](docs/datenschutz.md)** · **[Mitmachen, Fehler melden](CONTRIBUTING.md)**

Version 0.1.0 ist die erste. Noch kein Betriebsrat hat damit gearbeitet: [was drin ist und was fehlt](docs/releases/v0.1.0.md). Ein unabhängiges Open-Source-Projekt von KI Katapult, ohne Verbindung zu einer Gewerkschaft, einem Arbeitgeberverband oder einer Behörde.

## Was die App macht

- **Sagt Ihr nichts, heißt das Ja.** Zu jeder Anfrage zeigt ein Wort, was ohne Eure Antwort gilt, und wie viel Zeit vorbei ist. Beantwortet ist sie erst, wenn der Zugang beim Arbeitgeber eingetragen ist.
- **Fehlt eine Angabe, bleibt der letzte Tag unklar.** Die App sagt, was fehlt, und nennt vorsorglich den früheren Tag. Der Rechenweg mit Wochenenden und Feiertagen Eures Bundeslands steht dabei.
- **Sitzung und Ersatz.** Tagesordnung mit neutralen Titeln, Einladung per Mail oder auf Papier, Vorschlag für das nächste Ersatzmitglied mit Begründung. Reichen die Regeln nicht, entscheidet Ihr von Hand.
- **Beschlüsse** mit Wortlaut, Stimmen, Beschlussfähigkeit und laufender Nummer. Abgestimmt wird in der Sitzung, nicht in der App.
- **Niederschrift** aus der Tagesordnung, als PDF mit zwei Unterschriftszeilen und Anwesenheitsliste. Nach der Unterschrift ist der Text gesperrt, Einwände kommen hinzu.
- **Antwort an den Arbeitgeber** aus dem Beschluss, mit den Gründen aus dem Gesetz zur Auswahl. Die App verschickt sie nicht. Ihr übergebt sie und tragt ein, womit sich der Zugang zeigen lässt.
- **Listen aus Excel** für Fristen, Beschlüsse und Gremium, mit Vorschau und Rücknahme. Jede Frist wird neu gerechnet.
- **Vertraulich nach innen.** Rechte folgen aus dem Mandat und enden mit ihm. Personalfälle führen eine Liste ihrer Leser. Abgeschlossene Fälle stehen nach sechs oder sieben Monaten zum Löschen an.

Nicht dabei: Betriebsratswahlen, Zeiterfassung, Ausschüsse, Ersatz über mehrere Listen hinweg, Betriebsräte mit nur einer Person, Personalräte und kirchliche Mitarbeitervertretungen. Alle Grenzen: [docs/datenschutz.md](docs/datenschutz.md#grenzen).

> OpenBetriebsrat rechnet, erinnert und ordnet. Es prüft weder Eure Gründe noch die Wirksamkeit eines Beschlusses und gibt keine Rechtsberatung.

**Wer den Server betreibt, kommt an die Daten.** Auf einem Server des Arbeitgebers ist das seine IT, auch über Sicherungen. Lest [die drei Wege](docs/installation.md), bevor Ihr echte Vorgänge eintragt.

## KI-Agenten (MCP-Server)

Unter `/mcp` liegt ein MCP-Server. Er ist aus, bis der Vorsitz ihn mit dem Tag Eures Beschlusses einschaltet. Ein Agent rechnet Fristen und entwirft Sitzungen und Aufgaben. Anfragen, Namen, Beschlüsse, Stimmen, Niederschriften und Dateien bekommt er nicht. Was er liest, geht an seinen Anbieter. Anleitung: [docs/agents.md](docs/agents.md), alle Werkzeuge: [docs/tools.md](docs/tools.md), Überblick für Assistenten: [llms.txt](llms.txt)

```sh
claude mcp add --transport http openbetriebsrat https://<eure-instanz>/mcp
```

Für Claude Code gibt es ein Plugin mit den Skills `frist-rechnen` und `sitzung-vorbereiten`: [plugins/openbetriebsrat/README.md](plugins/openbetriebsrat/README.md).

## Selbst betreiben

```sh
git clone https://github.com/krautdawg/openbetriebsrat && cd openbetriebsrat
install -m 600 /dev/null deploy/.env
# in deploy/.env eintragen: DOMAIN, POSTGRES_PASSWORD, DATA_KEY (openssl rand -base64 32), SMTP_URL, MAIL_FROM
docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build
# https://<DOMAIN>/app/ öffnen und den Betriebsrat einrichten
```

Zur Installation gehört die Sicherung: [docs/installation.md](docs/installation.md). Alle Einstellungen: [docs/operations.md](docs/operations.md). Eine gehostete Ausgabe ist geplant und noch nicht buchbar.

## Entwickeln

Node 24 führt TypeScript direkt aus, Fastify 5 + zod, Kysely + pg auf PostgreSQL 18, React 19 + Vite, CSS mit Tokens, vitest, Playwright, ein Docker-Image.

```sh
cp .env.example .env              # Werte prüfen; Geheimnisse nie committen
npm ci
npm run dev                       # startet Postgres und Mailpit (docker compose), migriert, API + Vite
```

App: http://localhost:5173/app/. Landingpage: http://localhost:3400/ (nach `npm run build`). API-Doku: http://localhost:3400/api/docs. Demo-Daten: `DEMO_MODE=true npm run seed:demo` (nur in eine leere Datenbank, die drei Zugänge stehen auf der Anmeldeseite).

```sh
npm run typecheck
npm run lint
npm run docs -- --check           # docs/tools.md passt zur API; ohne --check wird sie neu erzeugt
npm test                          # vitest, braucht Postgres (TEST_DATABASE_URL), Mailpit und pdftotext (poppler)
npm run test:e2e                  # Playwright, baut und startet die App auf 3490
npm run build && docker build -t openbetriebsrat .
npx @fission-ai/openspec validate --all --strict
```

Starte immer nur eine Testsuite auf einmal. Regeln im Code: [AGENTS.md](AGENTS.md). Fachlicher Entwurf mit Quellen: `openspec/changes/openbetriebsrat-core/`. Gestaltung: [DESIGN.md](DESIGN.md).

## English

OpenBetriebsrat is an open-source web app for works councils in Germany. It calculates the periods of sections 99 and 102 of the Works Constitution Act (BetrVG), puts each request of the employer on an agenda, records resolutions and writes the minutes and the answer. A request counts as answered only when its arrival at the employer is recorded; if a fact is missing, the last day stays unclear and the app names the earlier day as a precaution. App, landing page and mails are in German and English, letters and minutes in German only, because German law applies. It gives no legal advice and does not check whether a resolution is valid. Whoever runs the server can reach the data.

Not part of version 1: elections, time recording, committees, stand-ins across several lists and councils with one person. For staff councils of public authorities (Personalrat) and churches (MAV) the app calculates wrongly, because other law applies. No works council has worked with it yet. AI assistants connect over MCP, off by default, and never see personnel cases. A hosted edition is planned and cannot be booked yet.

[Demo](https://openbetriebsrat.saas-killer.com/app/anmelden) · [User guide](docs/guide.md) · [Release notes](docs/releases/v0.1.0.md#english) · [Agents](docs/agents.md#english) · [Plugin](plugins/openbetriebsrat/README.md#english)

## Lizenz

[AGPL-3.0-only](LICENSE), Herkunft und Schriften in [NOTICE](NOTICE). Aufgebaut auf dem OpenApps-Chassis, abgeleitet aus [OpenVerein](https://github.com/KI-Klub-Werder-e-V/openverein) (`a90c228`, `MODULES.md`).
