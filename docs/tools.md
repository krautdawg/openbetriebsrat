# Werkzeuge des MCP-Servers · Tools of the MCP server

9 Operationen kann ein KI-Assistent höchstens aufrufen, jede mit den Rechten der Person, die ihn verbunden hat, und erst, wenn der Vorsitz den Zugriff mit dem Tag Eures Beschlusses eingeschaltet hat. Er bekommt Termine, neutrale Titel, Fristen und Aufgaben, keine Anfragen, Namen, Beschlüsse oder Niederschriften. Ein- und Ausgaben im Einzelnen: `/api/docs` jeder Installation. Einrichten: [agents.md](agents.md).

An AI assistant can call at most these 9 operations, each with the rights of the person who connected it, and only after the chair has switched access on with the day of the council’s resolution. It gets dates, neutral titles, periods and tasks, no requests, names, resolutions or minutes. The descriptions are in German, as the server sends them. Setup: [agents.md](agents.md#english).

Erzeugt mit `npm run docs`, nicht von Hand ändern. Generated, do not edit.

## auth

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getAuthMe` | Das angemeldete Konto mit seinen effektiven Rechten (GET /auth/me) |  |

## tasks

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getTasks` | Aufgaben: offen (Standard), meine oder erledigt (GET /tasks) |  |
| `postTasks` | Aufgabe anlegen (die zugewiesene Person bekommt eine E-Mail) (POST /tasks) | ja · yes |

## council

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getDeadlineCalculation` | Frist aus Angaben berechnen, ohne Namen und ohne etwas zu speichern (GET /deadline-calculation) |  |
| `getStatuteReferences` | Fristen, die die App kennt, mit Paragraf, Fundstelle und Lesetag (GET /statute-references) |  |

## meetings

| Werkzeug · Tool | Was es tut · What it does | Schreibt · Writes |
|---|---|---|
| `getMeetings` | Sitzungen mit Tag, Uhrzeit und Ort; ab einem Tag die nächste zuerst, sonst die letzte zuerst (GET /meetings) |  |
| `postMeetings` | Sitzung anlegen; von einem Agenten als Entwurf (POST /meetings) | ja · yes |
| `getMeetingsId` | Eine Sitzung mit neutraler Tagesordnung; für Agenten ohne Teilnehmende (GET /meetings/{id}) |  |
| `postMeetingsIdItems` | Punkt auf die Tagesordnung setzen; von einem Agenten nur Titel und Ziel, als Entwurf (POST /meetings/{id}/items) | ja · yes |
