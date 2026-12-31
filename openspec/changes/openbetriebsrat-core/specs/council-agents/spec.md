## ADDED Requirements

### Requirement: Agenten nur nach Beschluss
Das System MUSS (SHALL) den Zugang für Agenten und API-Schlüssel ausgeschaltet ausliefern. Einschalten DARF ihn nur der Vorsitz mit eigenem zweitem Faktor, frischer Bestätigung und dem Tag des Beschlusses, nach dem Hinweis, dass der Anbieter des Agenten erhält, was der Agent liest.

#### Scenario: Ausgeschaltet
- **WHEN** ein Agent mit gültigem Token eine Sitzung abfragt, bevor der Zugang eingeschaltet ist
- **THEN** antwortet das System mit 403 `agents-disabled`

### Requirement: Agenten sehen keine Personalfälle
Das System DARF (SHALL NOT) Agenten und API-Schlüsseln Anfragen, Namen, Beschlusstexte, Stimmen, Niederschriften, Dateien oder das Audit-Protokoll geben. Erlaubt sind Fristenrechner, Paragrafen, Termine mit neutraler Tagesordnung und Aufgaben ohne Personen.

#### Scenario: Agent fragt nach Anfragen
- **WHEN** ein Agent die Liste der Anfragen abruft
- **THEN** erhält er 403, und das Werkzeug fehlt in seiner Liste

### Requirement: Agenten entwerfen, Menschen entscheiden
Das System MUSS (SHALL) Sitzungen, Punkte und Aufgaben eines Agenten als Entwurf kennzeichnen, bis ein Mensch sie übernimmt. Einladen, Abstimmungen, Eingang, Zugang, Unterschrift, Löschen, Exporte und Rechte MÜSSEN Agenten verschlossen sein.

#### Scenario: Entwurf einladen
- **WHEN** zu einer Sitzung eingeladen wird, die ein Agent entworfen und niemand übernommen hat
- **THEN** lehnt das System mit 409 `meeting-draft` ab
