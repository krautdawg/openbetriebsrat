## MODIFIED Requirements

### Requirement: Gruppierte Navigation mit Zahlen offener Arbeit
Das System MUSS (SHALL) in der Leiste Übersicht, Anfragen, Sitzungen, Beschlüsse, Gremium, Aufgaben und Unterlagen zeigen und Einstellungen am Fuß. Personen und Kommunikation stehen nicht in der Leiste. Einträge mit offener Arbeit MÜSSEN die Zahl am rechten Rand zeigen. Die Zahlen MÜSSEN aus einem Endpunkt kommen, `GET /api/v1/overview/counts`, der für Module ohne Leserecht `null` liefert. Ersatzmitglieder im Einsatz und Gäste MÜSSEN nur ihre Sitzungen sehen.

#### Scenario: Zahlen folgen den Rechten
- **WHEN** das Büro ohne Recht auf Personalfälle die Zahlen lädt
- **THEN** ist die Zahl der Anfragen `null`, und der Eintrag Anfragen fehlt in der Leiste

#### Scenario: Ersatzmitglied
- **WHEN** ein eingeladenes Ersatzmitglied sich anmeldet
- **THEN** zeigt die App nur die Sitzung, zu der es eingeladen ist

### Requirement: Untere Leiste auf Telefonen
Das System MUSS (SHALL) unter 861 px statt der Seitenleiste eine untere Leiste mit Übersicht, Anfragen, Sitzungen und Mehr zeigen; Mehr öffnet ein Panel mit allen übrigen Einträgen, sodass jede Route der Leiste erreichbar bleibt.

#### Scenario: Beschlüsse auf dem Telefon
- **WHEN** eine Person auf einem 390 px breiten Bildschirm „Mehr“ tippt
- **THEN** listet ein Panel Beschlüsse, Gremium, Aufgaben, Unterlagen und Einstellungen

### Requirement: Übersicht als Liste offener Arbeit
Das System MUSS (SHALL) die Übersicht mit den Anfragen in der Reihenfolge Klären, Heute, Läuft beginnen, je Anfrage mit Tag oder fehlender Angabe und einem nächsten Schritt, danach die nächste Sitzung mit ihren Lücken, eigene Aufgaben, Löschvorschläge und verbleibende Einrichtungsschritte. Wartet nichts, MUSS die Liste das sagen.

#### Scenario: Einrichtung offen
- **WHEN** der erste Vorsitz direkt nach der Einrichtung die Übersicht öffnet
- **THEN** zeigt sie „Einrichtung“ mit „Zugang für die Stellvertretung anlegen“ und „Zweiten Faktor einrichten“

#### Scenario: Eingang fehlt
- **WHEN** eine Anfrage keinen Eingangstag hat
- **THEN** steht sie über allen Anfragen mit Datum

### Requirement: Zugänge aus der Umgebung anlegen
Das System MUSS (SHALL) mit `npm run seed:accounts` aus `ADMIN_EMAIL`/`ADMIN_PASSWORD` und optional `TEST_EMAIL`/`TEST_PASSWORD` einen Vorsitz und ein Mitglied einer vorläufigen Amtszeit anlegen; die Angaben zum Betrieb bleiben offen. Der Befehl MUSS idempotent sein, bestehende Zugänge und Passwörter unverändert lassen und DARF Passwörter NICHT ausgeben.

#### Scenario: Zweiter Lauf
- **WHEN** der Befehl ein zweites Mal mit denselben Werten läuft
- **THEN** meldet er beide Zugänge als unverändert, und nichts wird angelegt

#### Scenario: Leere Installation
- **WHEN** der Befehl auf einer leeren Datenbank läuft
- **THEN** existieren danach die Organisation, der Vorsitz und das Mitglied, und der Vorsitz wird nach Betrieb und Bundesland gefragt
