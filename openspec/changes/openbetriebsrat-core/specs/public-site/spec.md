## ADDED Requirements

### Requirement: Landingpage mit ehrlichen Aussagen
Das System MUSS (SHALL) unter `/` eine Landingpage auf Deutsch und Englisch zeigen, die sagt, für wen die App ist, was sie nicht kann und wer die Daten technisch lesen kann. Landingpage, App und E-Mails DÜRFEN KEINE Rechtsfolge versprechen und die Wörter aus `legal.md` 7 nicht verwenden.

#### Scenario: Verbotene Wörter
- **WHEN** die Tests beide Sprachkataloge durchsuchen
- **THEN** finden sie weder „rechtssicher“ noch „Frist gewahrt“ noch „digitale Unterschrift“

### Requirement: Demo mit erfundenem Gremium
Das System MUSS (SHALL) im Demo-Modus ein erfundenes Gremium mit Anfragen in allen Zuständen relativ zum heutigen Tag und Zugänge für Vorsitz, Mitglied und Ersatzmitglied zeigen und DARF daraus KEINE E-Mail versenden.

#### Scenario: Demo an einem beliebigen Tag
- **WHEN** jemand die Demo öffnet
- **THEN** gibt es mindestens eine Anfrage zum Klären, eine für heute und eine beantwortete
