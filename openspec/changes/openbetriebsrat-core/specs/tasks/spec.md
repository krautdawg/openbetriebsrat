## MODIFIED Requirements

### Requirement: Aufgaben
Das System MUSS (SHALL) Mitgliedern und Büro erlauben, Aufgaben mit zuständiger Person und Fälligkeitsdatum anzulegen, MUSS Änderungen an einer Aufgabe nur der erstellenden Person, der zuständigen Person oder dem Vorsitz erlauben und MUSS eine verknüpfte Person nur Benutzer:innen anzeigen, die Personen lesen dürfen. Gesetzliche Fristen DÜRFEN NICHT als Aufgabe erscheinen; sie stehen nur bei der Anfrage.

#### Scenario: Verknüpfte Person ohne Leserecht
- **WHEN** das Büro ohne Leserecht auf Personen eine Aufgabe ansieht, die mit einer Person verknüpft ist
- **THEN** wird die Aufgabe ohne die Person angezeigt

#### Scenario: Offene Aufgaben in der Übersicht
- **WHEN** einer Benutzer:in eine fällige Aufgabe zugewiesen ist
- **THEN** zählt die Übersicht sie als offen, bis sie abgehakt ist

#### Scenario: Ersatzmitglied
- **WHEN** ein Ersatzmitglied im Einsatz die Aufgaben abruft
- **THEN** antwortet die API mit 403
