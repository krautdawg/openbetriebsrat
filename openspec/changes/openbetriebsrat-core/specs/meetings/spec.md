## ADDED Requirements

### Requirement: Einladung friert die Tagesordnung ein
Das System MUSS (SHALL) mit dem Versand der Einladung Tag, Uhrzeit, Ort und angekündigte Punkte festhalten und spätere Änderungen ablehnen. Neue Punkte MÜSSEN als Ergänzung verschickt oder in der Sitzung als nicht angekündigt behandelt werden; eine Verlegung ist Absage mit neuer Einladung. Einladen DARF nur der Vorsitz oder die Stellvertretung.

#### Scenario: Titel nach dem Versand
- **WHEN** jemand den Titel eines angekündigten Punkts ändert
- **THEN** lehnt das System mit 409 `agenda-frozen` ab

#### Scenario: Verlegung
- **WHEN** der Vorsitz die Sitzung absagt und einen neuen Tag nennt
- **THEN** erhalten alle Eingeladenen die Absage, und eine neue Sitzung mit denselben offenen Punkten wartet auf ihre Einladung

### Requirement: Einladung mit Stand je Person
Das System MUSS (SHALL) Mitglieder, Schwerbehindertenvertretung und Jugend- und Auszubildendenvertretung einladen und je Person Versand, Öffnen, Antwort und Fehler zeigen. Die E-Mail MUSS Tag, Uhrzeit, Ort, neutrale Titel und einen Link enthalten und DARF KEINE Namen Beschäftigter oder Gründe enthalten. Für Personen ohne E-Mail MUSS es einen Ausdruck geben.

#### Scenario: Personalfall in der Einladung
- **WHEN** eine Einstellung auf der Tagesordnung steht
- **THEN** lautet ihr Titel in der E-Mail „Personelle Maßnahme 2027-001, § 99“

### Requirement: Verhinderung verlangt eine Entscheidung
Das System MUSS (SHALL) bei jeder gemeldeten Verhinderung zeigen, dass ein Ersatzmitglied zu laden ist, bis es geladen oder der Grund dagegen eingetragen ist. Ist ein Mitglied von einem Punkt selbst betroffen, MUSS das nur für diesen Punkt gelten.

#### Scenario: Betroffenes Mitglied
- **WHEN** Punkt 3 die Versetzung des Mitglieds Paul betrifft
- **THEN** stimmt Paul bei Punkt 3 nicht mit, und das System schlägt für diesen Punkt ein Ersatzmitglied vor

### Requirement: Prüfliste der Ladung
Das System MUSS (SHALL) vor dem Versand und auf der Sitzungsseite Lücken der Ladung nennen und warnen, wenn eine Sitzung nach dem letzten sinnvollen Tag einer Anfrage liegt. Es DARF nur „Alle erfassten Angaben sind vollständig“ sagen, nie, dass ein Beschluss wirksam wird.

#### Scenario: Sitzung zu spät
- **WHEN** eine Anfrage mit Zieltag 25.03. auf eine Sitzung am 31.03. gesetzt wird
- **THEN** warnt das System „Sitzung liegt nach dem letzten sinnvollen Tag“ und bietet eine außerordentliche Sitzung an

#### Scenario: Einladung am Tag davor
- **WHEN** das Gremium keine eigene Ladungsfrist eingetragen hat und zwischen Einladung und Sitzung höchstens ein Tag liegt
- **THEN** fragt die Prüfliste, ob das rechtzeitig war, statt „vollständig“ zu sagen

#### Scenario: Amtszeit beendet
- **WHEN** die Sitzung nach dem letzten Tag der Amtszeit liegt, für die sie geplant wurde
- **THEN** nennt die Prüfliste das, und die Sitzung lässt sich nicht eröffnen

### Requirement: Teilnahme per Video nur mit Regel
Das System MUSS (SHALL) Teilnahme per Video oder Telefon nur zulassen, wenn der Tag des Beschlusses über die Regel in der Geschäftsordnung eingetragen ist und weniger als ein Viertel der Mitglieder widersprochen hat. Es DARF KEINE Aufzeichnung oder Mitschrift anbieten.

#### Scenario: Zu viele Widersprüche
- **WHEN** bei sieben Sitzen zwei Mitglieder widersprechen
- **THEN** lässt sich niemand als per Video anwesend eintragen
