## ADDED Requirements

### Requirement: Frist nur aus vollständigen Angaben
Das System MUSS (SHALL) zu jeder Anfrage des Arbeitgebers die Antwortfrist aus Art, Tag des Eingangs, Empfänger:in, Vollständigkeit der Unterlagen und Bundesland berechnen und den Rechenweg mit Paragraf zeigen. Fehlt eine Angabe, MUSS es sie nennen, DARF es KEINEN letzten Tag zeigen und MUSS, sobald ein Eingangstag bekannt ist, daneben den Tag nennen, bis zu dem vorsorglich zu handeln ist, gerechnet ab dem frühesten möglichen Beginn.

#### Scenario: Unterlagen unvollständig
- **WHEN** eine Einstellung am Dienstag, 16.03.2027, mit unvollständigen Unterlagen einging
- **THEN** zeigt die Anfrage „Unklar: Unterlagen unvollständig“, keinen letzten Tag und „vorsorglich handeln bis 23.03.2027“

#### Scenario: Eingang unbekannt
- **WHEN** der Tag des Eingangs fehlt
- **THEN** steht die Anfrage ganz oben, ohne Datum, mit der Frage nach dem Eingang

#### Scenario: An ein anderes Mitglied übergeben
- **WHEN** ein Mitglied ohne Vorsitz die Anfrage am 16.03. annahm und sie den Vorsitz am 18.03. erreichte
- **THEN** ist der letzte Tag der 25.03., und vorsorglich zu handeln ist bis 23.03.

#### Scenario: Nicht bekannt, ob das Mitglied annehmen durfte
- **WHEN** ein Mitglied ohne Vorsitz die Anfrage am 08.02.2027 annahm, sie den Vorsitz am 10.02. erreichte und nicht eingetragen ist, ob es Post für den Betriebsrat annehmen durfte
- **THEN** zeigt die Anfrage keinen letzten Tag und „vorsorglich handeln bis 15.02.“, und eine Antwort vom 16.02. steht als „Am 16.02.2027 angekommen“ ohne Haken

#### Scenario: Das Mitglied durfte annehmen
- **WHEN** eingetragen ist, dass das Mitglied Post annehmen durfte oder Vorsitz und Stellvertretung beide verhindert waren
- **THEN** zählt der erste Eingang, der letzte Tag ist der 15.02., und ein Tag des Vorsitzes wird abgelehnt

#### Scenario: Stellvertretung nimmt an, Vorsitz verhindert
- **WHEN** die Stellvertretung die Anfrage am 16.03. annahm, weil der Vorsitz verhindert war
- **THEN** zählt dieser Tag, der letzte Tag ist der 23.03., und ein späterer Tag des Vorsitzes wird abgelehnt

### Requirement: Spätere Unterlagen und Verlängerung
Das System MUSS (SHALL) den Beginn der Frist nur dann auf den Tag nachgereichter Unterlagen legen, wenn der Zugang der Nachforderung innerhalb der ersten Frist eingetragen ist. Eine Verlängerung ist bei jeder Anfrage mit einer Frist möglich, bei einer fristlosen und hilfsweise ordentlichen Kündigung verschiebt sie nur die Woche. Sie DARF den letzten Tag nur verschieben, wenn sie vor Ablauf der Frist vereinbart wurde. Fehlt der Tag der Nachforderung oder der Vereinbarung oder liegt er zu spät, MUSS das System das nennen und DARF KEINEN letzten Tag zeigen.

#### Scenario: Nicht nachgefordert
- **WHEN** eine Einstellung am 16.03.2027 einging, die Unterlagen am 19.03. vollständig wurden und keine Nachforderung eingetragen ist
- **THEN** zeigt die Anfrage keinen letzten Tag und „vorsorglich handeln bis 23.03.2027“

#### Scenario: Verlängerung bei einer Kündigung
- **WHEN** die Anhörung zu einer ordentlichen Kündigung am 08.02.2027 einging und der Arbeitgeber am 11.02. schriftlich bis 19.02. verlängert
- **THEN** ist der letzte Tag der 19.02., und ein Widerspruch vom 18.02. zählt als beantwortet

#### Scenario: Verlängerung zu spät vereinbart
- **WHEN** die Frist am 17.03. endete und die Verlängerung bis 31.03. am 18.03. vereinbart wurde
- **THEN** zeigt die Anfrage keinen letzten Tag und steht unter „Klären“

### Requirement: Fristberechnung nach BGB und BetrVG
Das System MUSS (SHALL) eine Woche für § 99 Abs. 3 und die ordentliche Kündigung, höchstens drei Tage und „unverzüglich“ für die außerordentliche Kündigung ansetzen; für eine außerordentliche Kündigung mit notwendiger Auslauffrist gelten die Woche und der Widerspruch der ordentlichen. Es MUSS den Tag des Eingangs nicht mitzählen und einen letzten Tag an Samstag, Sonntag oder Feiertag des Bundeslands auf den nächsten Werktag legen. Neben einem so verschobenen Tag MUSS immer der Tag ohne Verschiebung stehen. Erinnerungen und der letzte sinnvolle Sitzungstag MÜSSEN sich nach dem letzten Werktag bis zu diesem Tag richten.

#### Scenario: Ostern
- **WHEN** eine Versetzung am Freitag, 19.03.2027, vollständig beim Vorsitz einging
- **THEN** ist der letzte Tag Dienstag, 30.03.2027, daneben steht „ohne Feiertagsregel 26.03.“, und der letzte sinnvolle Sitzungstag ist der 25.03.

#### Scenario: Feiertag eines Landes
- **WHEN** eine Einstellung am 20.05.2027 einging
- **THEN** ist der letzte Tag in Nordrhein-Westfalen der 28.05. und in Berlin der 27.05.

#### Scenario: Auslauffrist
- **WHEN** die Anhörung zu einer außerordentlichen Kündigung mit Auslauffrist einer ordentlich unkündbaren Person am 11.01.2027 einging
- **THEN** ist der letzte Tag der 18.01., und ein Widerspruch steht zur Wahl

#### Scenario: Kündigung ohne Art
- **WHEN** nicht bekannt ist, ob eine Kündigung ordentlich oder außerordentlich ist
- **THEN** fehlt der letzte Tag, und vorsorglich gelten drei Tage

#### Scenario: Eingang nach Büroschluss
- **WHEN** die Anfrage um 19:40 Uhr einging
- **THEN** ändert sich das Datum nicht, und ein Hinweis rät, sich auf einen späteren Beginn nicht zu verlassen

### Requirement: Kein falsches Aufatmen
Das System MUSS (SHALL) eine Anfrage erst als beantwortet zeigen, wenn der Zugang der Antwort beim Arbeitgeber mit Tag, Person und Nachweis eingetragen ist. Es DARF eine Frist NIE als sicher oder gewahrt bezeichnen. Eine abgelaufene Anfrage ohne eingetragenen Zugang MUSS sichtbar bleiben, bis jemand sie mit Grund abschließt. Solange eine Frist läuft, DARF „Bewusst ohne Stellungnahme“ nur mit einem angenommenen, nicht ersetzten Beschluss zu dieser Anfrage zum Abschluss führen. Eine Antwort DARF nur dann als rechtzeitig erscheinen, wenn der letzte Tag feststeht.

#### Scenario: Ohne Stellungnahme ohne Beschluss
- **WHEN** jemand eine laufende Anfrage ohne Beschluss als „Bewusst ohne Stellungnahme“ abschließen will
- **THEN** lehnt das System mit 409 `no-statement-resolution` ab

#### Scenario: Angekommen am letzten Tag
- **WHEN** der Zugang am letzten Tag ohne Uhrzeit oder nach Büroschluss eingetragen ist
- **THEN** steht daneben, dass er nur während der üblichen Bürozeit zählt

#### Scenario: Antwort ohne festen letzten Tag
- **WHEN** die Zustimmung zu einer Anfrage nach § 103 am 18.01.2027 zugeht
- **THEN** zeigt die Anfrage „Am 18.01.2027 angekommen“ und „Der letzte Tag stand nicht fest.“, ohne Haken und ohne „nach dem letzten Tag“

#### Scenario: Antwort verschickt, Zugang nicht belegt
- **WHEN** die Antwort geschrieben, ihr Zugang aber nicht eingetragen ist und der letzte Tag vorbei ist
- **THEN** steht die Anfrage unter „Klären“ mit „Abgelaufen, Zugang der Antwort fehlt“

#### Scenario: Zugang eingetragen
- **WHEN** der Zugang am letzten Tag mit Person und Nachweis eingetragen wird
- **THEN** zeigt die Anfrage „Antwort zugegangen am …, letzter Tag war …“

#### Scenario: Unterlagen nachgefordert
- **WHEN** nur die Nachforderung von Unterlagen beim Arbeitgeber angekommen ist
- **THEN** gilt die Anfrage nicht als beantwortet, und die Frist läuft sichtbar weiter

#### Scenario: Zwei Kündigungen in einer Anfrage
- **WHEN** zu einer ordentlichen und außerordentlichen Kündigung nur die Bedenken zur außerordentlichen zugegangen sind
- **THEN** bleibt die Woche offen, und der Abschluss als beantwortet wird mit 409 `delivery-missing` abgelehnt

#### Scenario: Vorläufige Maßnahme
- **WHEN** der Arbeitgeber eine vorläufige Maßnahme mitgeteilt hat und das Bestreiten der Dringlichkeit noch nicht zugegangen ist
- **THEN** steht die Anfrage unter „Heute“, auch wenn die Verweigerung der Zustimmung schon zugegangen ist

### Requirement: Antwort nur aus passendem Beschluss
Das System MUSS (SHALL) eine Antwort an den Arbeitgeber nur zulassen, wenn ein angenommener Beschluss zu genau dieser Anfrage vorliegt; ausgenommen ist das Nachfordern von Unterlagen. Zustimmungsverweigerung nach § 99 und Widerspruch nach § 102 MÜSSEN mindestens einen Grund aus § 99 Abs. 2 oder § 102 Abs. 3 und eine Begründung tragen; bei § 103 und sonstigen Anfragen DARF KEIN solcher Grund verlangt werden. Eine Stellungnahme DARF an eine Behörde gerichtet sein. Nach einer erneuten Abstimmung DARF aus dem alten Beschluss KEINE neue Antwort entstehen. Der Brief MUSS als PDF zum Ausdrucken entstehen und DARF NICHT automatisch versendet werden.

#### Scenario: Beschluss abgelehnt
- **WHEN** der Antrag auf Verweigerung bei Stimmengleichheit abgelehnt wurde
- **THEN** lehnt das System eine Verweigerung mit 409 `reply-resolution-fits` ab

#### Scenario: Zugegangene Antwort ändern
- **WHEN** jemand eine Antwort mit eingetragenem Zugang ändern will
- **THEN** lehnt das System ab; sie lässt sich nur mit Grund für ungültig erklären

### Requirement: Erinnerungen ohne Inhalte
Das System MUSS (SHALL) Vorsitz, Stellvertretung und zuständiges Mitglied bei Eingang, zwei Werktage vor dem Zieltag, am Zieltag, am letzten Tag und nach Ablauf je einmal per E-Mail erinnern. Die E-Mail DARF nur Nummer, Paragraf, Tag und Link enthalten.

#### Scenario: Stellvertretung wird erinnert
- **WHEN** der Zieltag einer offenen Anfrage erreicht ist und der Vorsitz im Urlaub ist
- **THEN** erhält auch die Stellvertretung die Erinnerung, ohne Namen der betroffenen Person

### Requirement: Einblick wird protokolliert
Das System MUSS (SHALL) jeden Blick in eine Anfrage, ihre Dateien und Briefe mit Person und Zeit protokollieren und den Leser:innen des Falls zeigen. Listen MÜSSEN statt des Namens nur Initialen zeigen.

#### Scenario: Wer hat hineingesehen
- **WHEN** ein Mitglied eine Kündigungsanhörung öffnet
- **THEN** steht dieser Blick im Protokoll des Gremiums und auf der Seite des Falls
