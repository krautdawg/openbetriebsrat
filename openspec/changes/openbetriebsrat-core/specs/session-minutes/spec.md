## ADDED Requirements

### Requirement: Ergebnis aus Anwesenheit und Stimmen
Das System MUSS (SHALL) das Ergebnis jeder Abstimmung aus der Anwesenheit bei diesem Punkt, den Stimmenzahlen und der nötigen Mehrheit selbst berechnen: mindestens die Hälfte der Mitglieder nimmt teil, die Mehrheit der Anwesenden entscheidet, Stimmengleichheit lehnt ab, Enthaltung wirkt wie Nein. Ein Ergebnis DARF NICHT von Hand gesetzt werden. Abstimmen außerhalb einer eröffneten Sitzung DARF NICHT möglich sein.

#### Scenario: Stimmengleichheit
- **WHEN** sieben Anwesende mit 3 Ja, 3 Nein und 1 Enthaltung stimmen
- **THEN** ist der Antrag abgelehnt

#### Scenario: Nicht beschlussfähig
- **WHEN** bei sieben Sitzen nur drei an der Abstimmung teilnehmen
- **THEN** lehnt das System mit 409 `no-quorum` ab

#### Scenario: Mehrheit aller Mitglieder
- **WHEN** über die Geschäftsordnung vier Anwesende mit 3 Ja und 1 Enthaltung stimmen
- **THEN** ist der Antrag abgelehnt, weil vier Ja-Stimmen nötig sind

#### Scenario: Anwesenheit nachträglich geändert
- **WHEN** eine Korrektur der Anwesenheit weniger Anwesende ergibt als abgegebene Stimmen
- **THEN** lehnt das System die Korrektur ab

### Requirement: Nicht angekündigte Punkte
Das System MUSS (SHALL) einen Beschluss zu einem nicht angekündigten Punkt nur zulassen, wenn die Anwesenden beschlussfähig sind und alle bei der Abstimmung Anwesenden zuvor einstimmig für seine Behandlung gestimmt haben und dieses Ergebnis eingetragen ist. Eine Person DARF je Punkt nur eine Stimme haben, und nur Mitglieder und Ersatzmitglieder im Einsatz DÜRFEN mitstimmen. Ein Punkt, der erst mit einer Ergänzung nach Ablauf der Ladungsfrist des Gremiums oder am Tag der Sitzung angekündigt wurde, MUSS wie ein nicht angekündigter behandelt werden; für eine frühere Ergänzung kann das Gremium dieselbe Abstimmung eintragen.

#### Scenario: Eine Gegenstimme
- **WHEN** fünf von sechs Anwesenden den Punkt behandeln wollen
- **THEN** lehnt das System die Abstimmung mit 409 `item-not-announced` ab

#### Scenario: Ergänzung zu spät
- **WHEN** eine Ladungsfrist von sieben Tagen gilt und ein Punkt drei Tage vor der Sitzung nachgereicht wird
- **THEN** nennt die Prüfliste ihn, und ein Beschluss braucht zuerst die Zustimmung aller Anwesenden

### Requirement: Selbst Betroffene stimmen nicht mit
Das System MUSS (SHALL) ein Mitglied, das der Personalfall eines Punkts als betroffen oder als Person nennt, bei diesem Punkt von selbst von Beratung und Abstimmung ausnehmen, auch bei einem später ergänzten Punkt. Wer selbst die Person des Falls ist, DARF NIE mitstimmen; das MUSS die Datenbank ablehnen, auch wenn ein Grund eingetragen ist oder die Person erst nach der Abstimmung im Fall eingetragen wird. Ein von Hand als betroffen genanntes Mitglied DARF nur mitstimmen, wenn das Gremium den Grund einträgt; er steht in der Niederschrift. Wer der Betroffene ist, DÜRFEN nur Personen mit Recht auf Personalfälle sehen.

#### Scenario: Ohne Grund wieder eingetragen
- **WHEN** jemand das betroffene Mitglied ohne Begründung mitstimmen lassen will
- **THEN** lehnt das System mit 409 `voter-affected` ab

#### Scenario: Der eigene Fall
- **WHEN** das Mitglied, um dessen Umgruppierung es geht, mit einer Begründung mitstimmen soll
- **THEN** lehnt das System mit 409 `voter-own-case` ab

### Requirement: Stimmen der Jugend- und Auszubildendenvertretung
Das System MUSS (SHALL) höchstens so viele Stimmen der JAV zählen, wie Mitglieder der JAV bei diesem Punkt mit Namen anwesend eingetragen sind.

#### Scenario: Mehr angegeben als da
- **WHEN** drei Mitglieder der JAV angegeben sind und keines in der Anwesenheit steht
- **THEN** lehnt das System die Abstimmung mit 409 `jav-not-listed` ab

### Requirement: Gegangen bleibt gegangen
Das System MUSS (SHALL) eine Person, die nach einem Punkt gegangen ist, auch bei jedem danach ergänzten Punkt als abwesend führen, bis jemand ihre Rückkehr einträgt.

#### Scenario: Punkt nach dem Weggang ergänzt
- **WHEN** Axel nach dem letzten Punkt geht und danach „Sommerfest“ auf die Tagesordnung kommt
- **THEN** zählt Axel dort nicht als anwesend

### Requirement: Aussetzung
Das System MUSS (SHALL) einen Antrag auf Aussetzung nach § 35 BetrVG nur innerhalb einer Woche nach dem Beschluss und nur einmal annehmen, danach die erneute Abstimmung anbieten und die weiterlaufende Frist daneben zeigen. Vor Ablauf der Woche MUSS die erneute Abstimmung möglich sein, wenn die Frist der Anfrage in der Woche endet oder die Vertretung einverstanden ist, die die Aussetzung beantragt hat; das Einverständnis steht in der Niederschrift. Ist die Antwort aus dem Beschluss beim Arbeitgeber angekommen, MUSS das System die Aussetzung ablehnen.

#### Scenario: Frist läuft weiter
- **WHEN** ein Beschluss zu einer Anfrage ausgesetzt wird
- **THEN** ändert sich der letzte Tag der Anfrage nicht, und beide Tage stehen nebeneinander

#### Scenario: Frist endet in der Woche
- **WHEN** ein Beschluss vom 18.03.2027 zu einer Anfrage ausgesetzt ist, deren letzter Tag der 22.03. ist
- **THEN** kann der Betriebsrat am 22.03. neu abstimmen, auch ohne Einverständnis der Vertretung

#### Scenario: Zu früh neu abgestimmt
- **WHEN** die Frist erst nach der Woche endet und niemand das Einverständnis einträgt
- **THEN** lehnt das System die Abstimmung vor Ablauf der Woche mit 409 `still-resting` ab

#### Scenario: Antwort schon angekommen
- **WHEN** die Antwort aus dem Beschluss beim Arbeitgeber angekommen ist
- **THEN** lehnt das System die Aussetzung mit 409 `answer-arrived` ab

#### Scenario: Erneut abgestimmt
- **WHEN** die erneute Abstimmung den Beschluss ablehnt
- **THEN** lehnt das System eine neue Antwort aus dem alten Beschluss mit 409 `resolution-replaced` ab

### Requirement: Niederschrift nach § 34 BetrVG
Das System MUSS (SHALL) aus der Tagesordnung eine Niederschrift mit Wortlaut und Stimmenzahlen jedes Beschlusses erzeugen und als PDF mit Anwesenheitsliste zum Eintragen von Hand und zwei Unterschriftszeilen ausgeben. Es MUSS sagen, was am Mindestinhalt fehlt, und DARF einen Klick NICHT als Unterschrift bezeichnen.

#### Scenario: Ausdruck
- **WHEN** die Sitzung beendet ist und jemand die Niederschrift druckt
- **THEN** enthält das PDF Beschlüsse, Stimmen, Anwesenheitsliste, zwei Unterschriftszeilen und die Nummer des Ausdrucks

### Requirement: Nach der Unterschrift gesperrt
Das System MUSS (SHALL) die Unterschrift nur vermerken, wenn der letzte Ausdruck dem gespeicherten Stand entspricht und zwei verschiedene Personen genannt sind, für alle in der Liste die Anwesenheit eingetragen ist und keine Bestätigung einer zugeschalteten Person fehlt. Danach MUSS die Datenbank Text, Stimmen und Anwesenheit sperren; Einwendungen und Nachträge werden angehängt.

#### Scenario: Ausdruck veraltet
- **WHEN** nach dem Ausdruck ein Beschlusstext geändert wurde und jemand die Unterschrift vermerkt
- **THEN** antwortet das System mit 409 `print-outdated`

#### Scenario: Einwendung
- **WHEN** ein Mitglied nach der Unterschrift eine Einwendung erhebt
- **THEN** wird sie mit Name und Tag angehängt, und der Text bleibt unverändert

### Requirement: Bestätigung in Textform
Das System MUSS (SHALL) zugeschaltete Mitglieder ihre Teilnahme selbst in Textform bestätigen lassen, die Bestätigung unveränderlich speichern und der Niederschrift beifügen. Kam sie auf einem anderen Weg an, DARF sie eintragen, wer Sitzungen bearbeitet; das Protokoll nennt, wer es war.

#### Scenario: Nachträglich ändern
- **WHEN** jemand eine abgegebene Bestätigung ändern will
- **THEN** lehnt das System ab
