---
name: sitzung-vorbereiten
description: Drafts a meeting of a German works council with a neutral agenda in OpenBetriebsrat. Use it for "Sitzung vorbereiten", "Tagesordnung entwerfen", "nächste BR-Sitzung", or when topics are to go on an agenda.
---

# Sitzung vorbereiten

The result is a draft. The chair checks it, adds the requests and invites.

1. `getMeetings`: is there already a meeting on that day or a draft? Then add to it instead of making a second one.
2. Ask for day, start, place and topics. Ask which topics need a resolution.
3. Show the agenda as a list and wait for a clear yes. For each item: title and goal (`information`, `discussion`, `resolution`).
4. `postMeetings` with `heldOn`, `startsAt`, `place`, then `postMeetingsIdItems` for each item in order, each with its own `idempotencyKey`.
5. Give the link to the meeting and say what is left for people: put the open requests on the agenda, adopt the draft items, check absences and stand-ins, invite.

Rules for titles

- No names and nothing that points to one person: "Personelle Maßnahme 2027/014, § 99", never "Einstellung Frau …". The invitation carries the titles by mail, often to an address on the employer's server.
- Concrete enough to prepare for: "Dienstplan Lager ab Mai", not "Verschiedenes". An item that was not announced can only be voted on under strict conditions.

You cannot write a proposed wording, invite, enter attendance or record a vote. If asked, say that people do this in the app.
