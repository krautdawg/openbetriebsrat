## ADDED Requirements

### Requirement: Löschen auf Vorschlag
Das System MUSS (SHALL) Kündigungsfälle sieben Monate nach Zugang der Kündigung und andere Personalfälle sechs Monate nach Abschluss zur Löschung vorschlagen. Löschen MUSS ein Mensch bestätigen, Behalten braucht einen Grund und wird nach sechs Monaten erneut gefragt. Ein eingetragenes Gerichtsverfahren MUSS die Löschung sperren. Jede Löschung MUSS protokolliert und nach dem Zurückspielen einer Sicherung wiederholt werden, auch wenn nur Unterlagen gelöscht wurden. Niederschriften und Beschlüsse DÜRFEN NICHT vorgeschlagen werden.

#### Scenario: Fällig
- **WHEN** eine Einstellung am 22.03.2027 abgeschlossen wurde
- **THEN** steht sie am 22.09.2027 mit Grund auf der Vorschlagsliste

#### Scenario: Gelöscht
- **WHEN** der Vorsitz den Vorschlag bestätigt
- **THEN** sind Person, Texte, Begründungen und Dateien weg, auch der Entwurf auf der Tagesordnung, und Nummer, Art und Tage bleiben

#### Scenario: Ältere Sicherung zurückgespielt
- **WHEN** eine Sicherung von vor der Löschung eingespielt wird und der Server startet
- **THEN** sind Person, Texte und Dateien des Falls wieder gelöscht

### Requirement: Datenschutzkonzept
Das System MUSS (SHALL) aus den Einstellungen des Gremiums ein Datenschutzkonzept als PDF und einen Text für das Verzeichnis des Arbeitgebers erzeugen, die Zugriffe, Löschregeln und den Betrieb des Servers beschreiben, ohne eine Rechtsfolge zu versprechen.

#### Scenario: Betriebsform geändert
- **WHEN** die Betriebsform in den Einstellungen wechselt
- **THEN** nennt das nächste PDF die neue Betriebsform und wer dort lesen kann
