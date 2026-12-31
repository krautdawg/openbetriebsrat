## ADDED Requirements

### Requirement: Übernahme mit Vorschau
Das System MUSS (SHALL) Gremium, Fristenliste und Beschlussliste aus XLSX und CSV einlesen, vor dem Speichern jede Zeile mit Fragen und Fehlern zeigen, nicht zugeordnete Spalten vor dem Speichern verwerfen und eine ganze Übernahme rückgängig machen, solange nichts darauf aufbaut.

#### Scenario: Rückgängig
- **WHEN** eine eingelesene Anfrage schon auf einer Tagesordnung steht
- **THEN** lehnt das System das Rückgängigmachen mit 409 `import-in-use` ab und nennt die Anfrage

### Requirement: Nichts erfinden
Das System MUSS (SHALL) Fristen aus den übernommenen Angaben neu berechnen und ein abweichendes Datum der Datei daneben zeigen. Fehlende Angaben MÜSSEN fehlen bleiben. Übernommene Beschlüsse MÜSSEN als „übernommen“ gekennzeichnet sein und gelten nie als von der App geprüft.

#### Scenario: Musterdatei
- **WHEN** die Fristenliste mit zehn Zeilen am 22.03.2027 eingelesen wird
- **THEN** stehen F6, F8 und F10 unter „Klären“, F1, F4 und F9 unter „Heute“, und F7 ist beantwortet

#### Scenario: Stimmen als Wort
- **WHEN** in der Spalte der Stimmen „einstimmig“ steht
- **THEN** bleibt dieses Wort stehen, und keine Zahl wird eingetragen

#### Scenario: Tag in der Zukunft
- **WHEN** als Eingang der 01.02.2072 in der Liste steht
- **THEN** bleibt der Eingang leer, die Zeile nennt den Grund, und die Anfrage steht unter „Klären“

#### Scenario: Zwei gleiche Zeilen ohne Namen
- **WHEN** zwei Zeilen dieselbe Art und denselben Eingang haben und keinen Namen
- **THEN** fragt das System, ob es derselbe Vorgang ist, und lässt keine von selbst weg
