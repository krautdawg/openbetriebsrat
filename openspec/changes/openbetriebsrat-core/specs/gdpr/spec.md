## MODIFIED Requirements

### Requirement: Anonymisierung
Das System MUSS (SHALL) eine Person anonymisieren, indem Name, Anschrift, Kontaktdaten, Notizen, eigene Felder, Einwilligungen, Aufgaben und löschbare Dateien gelöscht oder ersetzt werden; der Personendatensatz behält eine opake ID, und Dateien innerhalb ihrer Aufbewahrungsfrist bleiben bis zu deren Ende. Unter Löschsperre, mit laufendem Mandat und mit einem offenen oder gesperrten Personalfall MUSS die Anonymisierung gesperrt sein. Unterschriebene Niederschriften bleiben unverändert, und das System MUSS darauf hinweisen.

#### Scenario: Durch Löschsperre blockiert
- **WHEN** der Vorsitz eine Person unter Löschsperre anonymisiert
- **THEN** lehnt das System ab und nennt die Sperre

#### Scenario: Anonymisierte Person
- **WHEN** eine Person ohne Sperre anonymisiert wird
- **THEN** zeigt ihr Datensatz keine personenbezogenen Daten mehr, und das Audit-Protokoll enthält das Ereignis ohne ihren Namen

#### Scenario: Offener Personalfall
- **WHEN** zu der Person eine offene Anfrage besteht
- **THEN** lehnt das System ab und nennt deren Nummer

#### Scenario: Blockiert, aber ohne Recht auf Personalfälle
- **WHEN** das Büro ohne Recht auf Personalfälle wissen will, was die Anonymisierung sperrt
- **THEN** erfährt es nur, dass im Betriebsrat noch etwas offen ist

#### Scenario: Unterlagen auf der Tagesordnung
- **WHEN** Unterlagen zu einem Personalfall an seinem Tagesordnungspunkt hängen
- **THEN** stehen sie in der Auskunft und werden mit dem Fall gelöscht

### Requirement: Auskunftsexport für Betroffene
Das System MUSS (SHALL) dem Vorsitz für eine Person ein ZIP mit maschinenlesbarem JSON und einem menschenlesbaren PDF aller Daten über sie erzeugen lassen, einschließlich Stammdaten, eigener Felder, Einwilligungen, Dateien, Aufgaben, versendeter E-Mails, Audit-Einträgen über sie, Personalfällen mit Antworten und Beschlüssen dazu sowie Mandaten und Teilnahmen. Jede Tabelle mit Bezug auf eine Person MUSS im Export vorkommen. Die Seite MUSS sagen, dass die Auskunft nicht über die Personalabteilung laufen soll.

#### Scenario: Vollständiger Export
- **WHEN** der Vorsitz „Auskunft (Art. 15)“ für eine Person wählt
- **THEN** enthält das ZIP JSON und PDF mit allen Daten über diese Person

#### Scenario: Beschäftigte mit Personalfall
- **WHEN** die Person von einer Kündigungsanhörung betroffen war
- **THEN** enthält das ZIP den Fall, die Antwort und den Beschluss dazu
