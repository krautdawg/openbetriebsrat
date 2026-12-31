# Agenten verbinden (MCP) · Connecting agents (MCP)

[Deutsch](#deutsch) · [English](#english) · [Für Entwickler:innen](#für-entwicklerinnen)

## Deutsch

Die App hat einen MCP-Server unter `https://<deine-instanz>/mcp`. Ein Agent wie Claude arbeitet darüber mit Deinem Zugang, sieht aber viel weniger als Du. Jeder Aufruf steht unter **Einstellungen → Agenten**.

### Zuerst einschalten

Nach der Installation ist der Zugang aus, auch für API-Schlüssel. Der Betriebsrat beschließt, ob er das will. Dann schaltet der Vorsitz ihn unter **Einstellungen → Betriebsrat → Zugriff für Agenten** ein: mit zweitem Faktor, frischer Bestätigung und dem Tag des Beschlusses. Was ein Agent liest, erhält auch sein Anbieter.

| Ein Agent kann | Ein Agent kann nicht |
|---|---|
| eine Frist aus Angaben ohne Namen rechnen | Anfragen, Personalfälle oder Namen anderer sehen |
| Sitzungen mit Tag, Ort und Titeln lesen | Wortlaut, Stimmen, Niederschriften oder Dateien lesen |
| eine Sitzung mit Punkten entwerfen (Titel und Ziel) | einladen, absagen, Anwesenheit oder Beschlüsse eintragen |
| Aufgaben lesen und anlegen | Eingang, Übergabe oder Unterschrift eintragen, löschen, ausgeben, Rechte ändern |

Alle Werkzeuge: [tools.md](tools.md). Was ein Agent anlegt, ist ein Entwurf, bis ein Mitglied ihn übernimmt, und trägt den Zusatz „Agent: …“. Titel und Aufgaben schreiben Menschen: Steht dort ein Name, liest der Agent ihn mit.

### Claude Code

```sh
claude mcp add --transport http openbetriebsrat https://<deine-instanz>/mcp
```

Beim ersten Aufruf öffnet sich der Browser: Melde Dich an, wähle „Nur lesen“ oder „Lesen und ändern“ und die Gültigkeit, dann **Erlauben**. Bequemer geht es mit dem Plugin des Produkts (`plugins/openbetriebsrat/`, siehe README dort).

### Claude Desktop und claude.ai

Einstellungen → Konnektoren → **Eigenen Konnektor hinzufügen**. URL: `https://<deine-instanz>/mcp`. Danach **Verbinden**, anmelden, erlauben.

### Skripte und Programme ohne OAuth

Unter **Einstellungen → Agenten → Token für Skripte** erstellst Du ein Token (`ov_pat_…`). Es wird nur einmal angezeigt. Schick es als Kopfzeile `Authorization: Bearer <Token>` an `/mcp` oder an die API (`/api/v1`, Beschreibung unter `/api/docs`). Du kannst es auf „Nur lesen“ beschränken. Auch ein Token erreicht nur die Aufrufe aus der Tabelle oben. Ein neues Passwort beendet alle Deine Tokens und Verbindungen.

### Trennen

**Einstellungen → Agenten → Trennen** beim jeweiligen Agenten. Das wirkt sofort: Der nächste Aufruf bekommt 401. Ein gesperrter Zugang nimmt alle seine Agenten mit.

### Öffentliche Demo

In der Demo kannst Du mit dem Demo-Zugang des Vorsitzes oder des Mitglieds einen Agenten verbinden. Der Zugang gehört allen Besuchern: Jeder sieht die Agenten der anderen und kann sie trennen. Ab dem elften Token fällt das älteste weg, und mit jedem Zurücksetzen der Demo sind alle Tokens weg. Gib keine echten Daten ein.

## English

The app has an MCP server at `https://<your-instance>/mcp`. An agent such as Claude works through it with your account but sees far less than you do. Every call is listed under **Settings → Agents**.

### Switch it on first

After installation access is off, for API keys as well. The works council resolves whether it wants this. Then the chair switches it on under **Settings → Works council → Access for agents**, with a second factor, a fresh confirmation and the day of the resolution. Whatever an agent reads also goes to its provider.

| An agent can | An agent cannot |
|---|---|
| calculate a period from facts without a name | see requests, personnel cases or the names of others |
| read meetings with day, place and titles | read wording, votes, minutes or files |
| draft a meeting with items (title and goal) | invite, cancel, enter attendance or resolutions |
| read and create tasks | enter receipt, delivery or signature, delete, export, change rights |

All tools: [tools.md](tools.md). What an agent creates is a draft until a member adopts it, and carries the note "Agent: …". Titles and tasks are written by people: if a name is in there, the agent reads it.

### Claude Code

```sh
claude mcp add --transport http openbetriebsrat https://<your-instance>/mcp
```

On first use your browser opens: sign in, choose "Read only" or "Read and change" and how long it is valid, then **Allow**. The plugin (`plugins/openbetriebsrat/`, see its README) does this in one step.

### Claude Desktop and claude.ai

Settings → Connectors → **Add custom connector**. URL: `https://<your-instance>/mcp`. Then **Connect**, sign in, allow.

### Scripts and programs without OAuth

Under **Settings → Agents → Token for scripts** you create a token (`ov_pat_…`). It is shown only once. Send it as the header `Authorization: Bearer <token>` to `/mcp` or to the API (`/api/v1`, described at `/api/docs`). You can limit it to read only. A token too reaches only the calls in the table above. A new password ends all your tokens and connections.

### Disconnecting

**Settings → Agents → Disconnect** next to the agent. It takes effect at once: the next call gets 401. A locked account takes all its agents with it.

### Public demo

In the demo you can connect an agent with the demo account of the chair or of the member. The account belongs to every visitor: everyone sees the others' agents and can disconnect them. From the eleventh token on the oldest one goes, and every reset of the demo removes all tokens. Do not enter real data.

## Für Entwickler:innen

- `src/server/agents/index.ts`: `registerAgentHooks` (vor dem Actor-Hook: Token auflösen, Rate-Limit, Aufrufprotokoll) und `registerAgentEndpoints` (MCP und OAuth); `app.ts` ruft beide.
- `src/server/agents/mcp.ts`: Werkzeuge aus dem OpenAPI-Dokument, eines je `operationId`; über 60 sichtbaren Operationen drei Meta-Werkzeuge (`search_operations`, `describe_operation`, `call_operation`). Jeder Aufruf läuft als interne Anfrage derselben Route mit dem Token, also mit Rechten, Validierung, Idempotenz und Audit.
- `src/server/agents/oauth.ts`: OAuth 2.1 (Metadaten, dynamische Registrierung, PKCE S256, Zustimmung unter `/app/verbinden`, Token nur für `/mcp`).
- `src/server/agents/tokens.ts`: persönliche Tokens `ov_pat_`, OAuth-Tokens `ov_oat_`, höchstens 10 aktive je Zugang, nur der Hash gespeichert, Aufrufe 90 Tage.
- Was ein Agent darf, steht in `AGENT_OPERATIONS` (`src/server/policy.ts`). Alles andere ist zu, auch neue Routen. Anleitung für Agenten: `agents.mcp.productGuide` in `src/server/lang/catalog/agents.ts`.
- Tests: `tests/agents/`, `tests/br/attacks.test.ts` (jede Route mit Token und API-Schlüssel, keine Antwort enthält einen Namen), E2E `e2e/81-agents.spec.ts`.
