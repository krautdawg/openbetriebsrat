## ADDED Requirements

### Requirement: Rechte folgen aus dem Mandat
Das System MUSS (SHALL) Rechte aus Mandat, Vorsitz und Einladung als Ersatzmitglied für den heutigen Tag berechnen und jede Vergabe von Hand ablehnen. Jedes ordentliche Mitglied MUSS alle Unterlagen des Betriebsrats lesen können (§ 34 Abs. 3 BetrVG); keine Einstellung DARF das einschränken. Ersatzmitglieder MÜSSEN nur die Sitzungen sehen, zu denen sie eingeladen sind, bis zum Ende des Sitzungstags.

#### Scenario: Mandat endet
- **WHEN** ein Mandat am 31.03. endet
- **THEN** sieht die Person am 01.04. nichts mehr vom Gremium, ohne dass jemand etwas getan hat

#### Scenario: Ersatzmitglied nach der Sitzung
- **WHEN** ein Ersatzmitglied am Tag nach der Sitzung deren Seite öffnet
- **THEN** antwortet das System mit 403

#### Scenario: Recht von Hand
- **WHEN** jemand einem Zugang über die API eine Rolle geben will
- **THEN** antwortet das System mit 409 `rights-follow-mandate`

## MODIFIED Requirements

### Requirement: Modulberechtigungen und eingebaute Rollen
Das System MUSS (SHALL) je Modul `none`, `read` oder `write` vergeben (Gremium, Sitzungen, Personalfälle, Personen, Kommunikation, Dokumente, Einstellungen, Audit, Exporte, API) und die eingebauten Rollen Vorsitz, Mitglied, Büro, Büro mit Personalfällen, Ersatz im Einsatz sowie SBV und JAV mitliefern, die nicht bearbeitet werden können; es gibt keine Platzbegrenzung.

#### Scenario: Eingebaute Rolle unveränderlich
- **WHEN** der Vorsitz die Rolle Mitglied bearbeiten will
- **THEN** lehnt das System ab

#### Scenario: SBV öffnet eine Anfrage
- **WHEN** die Schwerbehindertenvertretung eine Anfrage nach § 102 aufruft
- **THEN** antwortet das System mit 403; ihre Sitzung und die für sie freigegebenen Unterlagen bleiben offen

### Requirement: Mindestens ein Admin bleibt
Das System MUSS (SHALL) jede Änderung ablehnen, nach der an einem Tag ab heute weder Vorsitz noch Stellvertretung mit aktivem Zugang besetzt wäre, und MUSS ablehnen, dass Benutzer:innen ihr eigenes Konto deaktivieren.

#### Scenario: Letzter Vorsitz
- **WHEN** das Mandat des Vorsitzes enden soll und die Stellvertretung keinen Zugang hat
- **THEN** wird die Anfrage mit 409 `last-admin` abgelehnt, und nichts ändert sich

### Requirement: Eigene Rollen pflegen
Das System DARF (SHALL NOT) eigene Rollen anbieten: Rechte folgen aus dem Mandat, und das Leserecht der Mitglieder lässt sich nicht einschränken. Die Rollen MÜSSEN zum Nachlesen sichtbar sein.

#### Scenario: Rolle kopieren
- **WHEN** jemand über die API eine Rolle anlegt, ändert oder löscht
- **THEN** antwortet das System mit 409 `rights-follow-mandate`

### Requirement: Audit-Ereignisse
Das System MUSS (SHALL) im Audit-Protokoll jedes Anlegen, Ändern und löschungsgleiche Ereignis mit Vorher- / Nachher-Werten auf Feldebene (maskiert für Benutzer:innen ohne Feldrecht), Anmeldungen und fehlgeschlagene Anmeldungen, Exporte, Berechtigungsänderungen und versendete E-Mails erfassen, jeweils mit Akteur (Benutzer:in, API-Schlüssel oder System), Zeit und Entität. Es MUSS auch jeden Blick in einen Personalfall und jede Namenssuche ohne den Suchbegriff erfassen. Namen Beschäftigter, Begründungen und Beschlusstexte DÜRFEN NICHT im Protokoll stehen.

#### Scenario: Maskierter Diff
- **WHEN** eine Benutzer:in ohne Recht auf Notizen den Audit-Eintrag einer Notiz-Änderung liest
- **THEN** sind Vorher- und Nachher-Wert maskiert

#### Scenario: Schreibzugriffe per Schlüssel zugeordnet
- **WHEN** ein API-Schlüssel einen Entwurf anlegt
- **THEN** nennt das Audit-Ereignis den Schlüssel

#### Scenario: Begründung geändert
- **WHEN** jemand die Begründung einer Antwort ändert
- **THEN** nennt das Protokoll das geänderte Feld ohne seinen Inhalt

### Requirement: Einschränkungen auf Feldebene
Das System MUSS (SHALL) Felder, die eine Rolle nicht sehen darf, in Oberfläche, API-Antworten, Exporten, E-Mail-Platzhaltern, Suchergebnissen und Audit-Diffs weglassen. Für ordentliche Mitglieder DARF es KEINE eingeschränkten Felder geben. Büro ohne Personalfälle, Ersatzmitglieder und Gäste MÜSSEN Namen betroffener Beschäftigter nirgends sehen, außer ein Ersatzmitglied in den Punkten seiner Sitzung.

#### Scenario: Büro sieht keine Namen
- **WHEN** das Büro ohne Personalfälle eine Sitzung mit einem Personalfall öffnet
- **THEN** zeigen Oberfläche und API-Antwort nur den neutralen Titel

### Requirement: Ansicht zum Prüfen von Berechtigungen
Das System MUSS (SHALL) für einen gewählten Zugang die effektiven Rechte je Modul mit dem Grund (Mandat, Vorsitz, Einladung) und dem letzten Tag zeigen, berechnet von denselben Policy-Funktionen, die den Zugriff durchsetzen.

#### Scenario: Effektive Rechte
- **WHEN** der Vorsitz den Zugang eines geladenen Ersatzmitglieds prüft
- **THEN** listet die Ansicht die Sitzung und deren Tag als Ende des Zugriffs
