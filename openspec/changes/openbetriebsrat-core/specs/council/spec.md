## ADDED Requirements

### Requirement: Amtszeit und Mandate
Das System MUSS (SHALL) Amtszeiten mit ungerader Sitzzahl ab drei und Mandate mit Beginn und Ende führen und mehr Mitglieder als Sitze an einem Tag ablehnen. Eine neue Amtszeit MUSS sich vorbereiten lassen, ohne Rechte zu geben, und beendet die alte erst, wenn der Vorsitz sie aktiviert. Dabei MUSS das System die Sitzungen nennen, die das alte Gremium für spätere Tage geplant hat. Der regelmäßige Ablauf DARF NIEMANDEN aussperren; nach dem 31. Mai eines Wahljahrs ohne neues Gremium MUSS die App auf das Ende der Amtszeit nach § 21 BetrVG hinweisen.

#### Scenario: Kein freier Sitz
- **WHEN** bei sieben Sitzen ein achtes Mitglied eingetragen wird
- **THEN** lehnt das System mit 409 `mandate-seats` ab

#### Scenario: Neue Amtszeit
- **WHEN** der Vorsitz die vorbereitete Amtszeit ab dem 01.06. aktiviert
- **THEN** enden die alten Mandate am 31.05., und die neuen geben ab dem 01.06. Rechte

### Requirement: Ersatzmitglied nur im einfachen Fall vorschlagen
Das System MUSS (SHALL) bei Verhinderung das nächste Ersatzmitglied derselben Liste oder nach Stimmen vorschlagen, wenn die Mindestzahl des Geschlechts in der Minderheit erhalten bleibt, und den Vorschlag begründen. In jedem anderen Fall MUSS es „von Hand entscheiden“ sagen, die bekannten Tatsachen nennen und einen Grund verlangen. Wer kommen könnte, aber nicht kommt, bekommt kein Ersatzmitglied.

#### Scenario: Nächster auf der Liste
- **WHEN** Hanno von Liste A im Urlaub ist
- **THEN** schlägt das System Emil auf Platz 5 vor

#### Scenario: Geschlechterquote
- **WHEN** eine der zwei Frauen verhindert ist, zwei gefordert sind und der nächste Platz ein Mann ist
- **THEN** lautet das Ergebnis „von Hand entscheiden“ mit diesem Grund

#### Scenario: Liste erschöpft
- **WHEN** die Liste des verhinderten Mitglieds kein Ersatzmitglied mehr hat
- **THEN** lautet das Ergebnis „von Hand entscheiden“, und keine andere Liste wird vorgeschlagen

### Requirement: Abwesenheiten ohne Krankheit
Das System MUSS (SHALL) Abwesenheiten mit Zeitraum und nur mit „Urlaub“ oder „anderer Grund“ speichern und DARF KEIN Feld für Krankheiten anbieten.

#### Scenario: Krank gemeldet
- **WHEN** ein krankes Mitglied seine Verhinderung einträgt
- **THEN** speichert das System „anderer Grund“

### Requirement: Büro nur mit Beschluss
Das System MUSS (SHALL) für Zugänge des Büros den Tag des Beschlusses verlangen und Personalfälle erst mit einem zweiten Beschlusstag öffnen.

#### Scenario: Büro ohne Personalfälle
- **WHEN** nur der erste Beschlusstag eingetragen ist
- **THEN** bereitet das Büro Sitzungen vor und erhält bei Anfragen 403

### Requirement: Kein Zugang für den Arbeitgeber
Das System DARF (SHALL NOT) eine Rolle oder einen Zugang für Arbeitgeber, Personalabteilung oder IT anbieten. Es MUSS bei der Einrichtung nach dem Betrieb des Servers fragen und in Einstellungen und Datenschutzkonzept sagen, wer die Daten technisch lesen kann.

#### Scenario: Server beim Arbeitgeber
- **WHEN** als Betriebsform „auf Servern des Arbeitgebers“ gewählt ist
- **THEN** steht dort, dass die Verwaltung dieses Servers an die Daten gelangen kann und die App das nicht verhindert
