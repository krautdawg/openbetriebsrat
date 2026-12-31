## MODIFIED Requirements

### Requirement: Inhaltsadressierter Dateispeicher
Das System MUSS (SHALL) jede Datei unter ihrem SHA-256 mit Größe, MIME-Typ, Originalname, Eigentümer:in, Aufbewahrungsklasse und Legal-Hold-Kennzeichen speichern, identische Bytes nur einmal auf einem lokalen Volume ablegen und sie dort verschlüsselt ablegen. Dateien einer Anfrage oder Sitzung DÜRFEN nur über diese Anfrage oder Sitzung abrufbar sein, nie über die allgemeinen Unterlagen.

#### Scenario: Deduplizierte Bytes
- **WHEN** dasselbe PDF zweimal hochgeladen wird
- **THEN** werden die Bytes einmal gespeichert und beide Dateieinträge verweisen auf denselben Hash

#### Scenario: Datei auf der Festplatte
- **WHEN** jemand die gespeicherte Datei ohne den Schlüssel der Installation liest
- **THEN** ist ihr Inhalt nicht lesbar

#### Scenario: Anhörung über die Unterlagen
- **WHEN** das Büro die Kennung einer Datei aus einem Personalfall über die Unterlagen abruft
- **THEN** antwortet das System mit 404
