# Anleitung

Für Betriebsräte, ihre Ersatzmitglieder und ihr Büro. [English version](guide.md)

Probier alles zuerst in der [Demo](https://openbetriebsrat.saas-killer.de/app/anmelden) aus. Auf der Anmeldeseite stehen drei Zugänge: Vorsitz, Mitglied und Ersatzmitglied. Dort ist alles erfunden, trag bitte nichts Echtes ein. Wörter in **fetter Schrift** stehen genau so in der App. Wie Ihr OpenBetriebsrat auf einen Server bringt, steht in [installation.md](installation.md), was mit den Daten passiert, in [datenschutz.md](datenschutz.md).

Zwei Sätze gelten immer: Die App rechnet mit dem, was Ihr eintragt. Und sie gibt keine Rechtsberatung.

**Wer liest was?**

- Du hast den Vorsitz oder die Stellvertretung: alles, zuerst Abschnitt 1
- Du bist Mitglied: Abschnitte 2 bis 5
- Du bist Ersatzmitglied, in der SBV oder der JAV: nur Abschnitt 7
- Du arbeitest im Büro des Betriebsrats: Abschnitte 4 und 7

## 1. Einrichten (Vorsitz oder Stellvertretung)

1. Beim ersten Start fragt die App nach Amt, Betrieb, Bundesland, Wahl, Amtszeit und danach, wer den Server betreibt. Zum Schluss **Einrichtung abschließen**. Das Bundesland bestimmt die Feiertage.
2. **Einstellungen → Name und Anschrift:** Die Angaben stehen auf Euren Briefen.
3. **Gremium → Person eintragen:** Mitglieder und Ersatzmitglieder, mit Liste und Platz oder mit Stimmen. Ohne diese Angaben kann die App niemanden als Ersatz vorschlagen. Habt Ihr eine Excel-Liste, lest sie ein (siehe unten).
4. Bei der Person **Zugang einrichten**, dann **Einladung erstellen**. Fang mit der Stellvertretung an, damit bei Krankheit jemand weiterarbeiten kann. Nehmt E-Mail-Adressen, die der Arbeitgeber nicht mitliest.
5. **Einstellungen → Sicherheit:** Richte einen zweiten Faktor ein, am einfachsten einen Passkey. Unter **Einstellungen → Betriebsrat** kann der Vorsitz ihn für Personalfälle **Zur Pflicht machen**. Bewahr die Wiederherstellungscodes getrennt vom Handy auf.

**Eine Liste einlesen.** Der Link **Habt Ihr das bisher in einer Excel-Liste geführt?** steht unten auf den Seiten **Anfragen**, **Beschlüsse** und **Gremium**. Die App liest XLSX und CSV. Sie erkennt übliche deutsche Spaltennamen, den Rest ordnest Du in der Vorschau zu.

| Liste | Was sie enthalten sollte |
|---|---|
| **Mitglieder und Ersatzmitglieder** | Name (nötig), Vorname, Status, Liste, Platz oder Stimmen, Geschlecht, E-Mail |
| **Anfragen und Fristen** | Eingang, Vorgang, Name, Abteilung, Frist, Antwort am |
| **Beschlüsse** | Wortlaut (nötig), Nummer, Sitzung, Thema, Ja, Nein, Enthaltung |

1. Wähl, was in der Liste steht, dann die Datei, dann **Liste prüfen**.
2. Sieh nach, welche Spalten übernommen werden. Andere speichert die App nicht.
3. Beantworte die offenen Fragen und wähl **Liste übernehmen**. Vorher ändert sich nichts.
4. Vergleich ein paar Zeilen mit Deiner alten Liste. Jede Frist rechnet die App neu. Stimmt etwas nicht: **Übernahme rückgängig machen**.

Getestet haben wir das nur mit erfundenen Dateien, nicht mit dem Export eines anderen Programms.

## 2. Eine Anfrage kommt an

Wähl am selben Tag **Anfragen → Anfrage eintragen**: was der Arbeitgeber will, wann es ankam, wer es angenommen hat, ob die Unterlagen vollständig sind. Weißt Du etwas nicht, lass es leer. Die App fragt danach. So lange heißt es **Letzter Tag unklar**, und sie nennt vorsorglich einen früheren Tag.

Leg das Schreiben des Arbeitgebers mit **Datei ablegen** dazu.

**Das große Wort** zeigt, was gilt, wenn Ihr nichts sagt: **Ja** bei § 99 und bei der ordentlichen Kündigung, **Nichts** bei der fristlosen, **Nein** bei § 103. Es füllt sich mit der Zeit. Unter **So kommt der Tag zustande** steht der Rechenweg mit Wochenenden und Feiertagen.

Die Anfragen stehen in vier Gruppen:

| Gruppe | Bedeutung |
|---|---|
| **Klären** | Eine Angabe oder der Nachweis fehlt, oder die Frist ist vorbei |
| **Heute** | Heute solltet Ihr handeln |
| **Läuft** | Nach dem Tag geordnet, an dem Ihr handeln solltet |
| **Beantwortet** | Die Antwort ist angekommen |

Jede Anfrage hat genau einen nächsten Schritt als Knopf.

- **Unterlagen fehlen?** Nimm **Unterlagen anfordern**, bevor die Frist abläuft. Der Vorsitz kann sofort darum bitten; lasst das in der nächsten Sitzung bestätigen. Die Frist läuft weiter, und es ersetzt Eure Antwort nicht.
- **Der Arbeitgeber will nicht warten?** Trag die vorläufige Maßnahme bei den Angaben ein. Dann steht **Dringlichkeit bestreiten** vorn. Ob Ihr das wollt, entscheidet Ihr; wenn ja, dann sofort.
- **Die Frist ist verlängert?** Trag das bei den Angaben ein, mit dem Tag der Absprache und dem Nachweis. Es zählt nur, wenn die Absprache vor dem Ende der Frist lag.
- **Erinnerungen** gehen per E-Mail an Vorsitz, Stellvertretung und das zuständige Mitglied. Darin stehen Nummer, Paragraf und Tag, keine Namen. Verlasst Euch nicht nur darauf: Eine E-Mail kann ausbleiben.

## 3. Sitzung

1. **Auf die Tagesordnung** setzt die Anfrage in eine Sitzung. Dort steht nur ihre Nummer. Reicht der nächste Termin nicht, wähl **Neue außerordentliche Sitzung**. Andere Sitzungen legst Du unter **Sitzungen → Sitzung planen** an.
2. **Punkt hinzufügen:** Titel, Ziel, Beschlussvorschlag und Unterlagen. Schreib keine Namen in Titel, sie stehen in der E-Mail.
3. **Wer kommt:** Fehlt jemand, schlägt die App mit **Ersatz laden** die nächste Person vor und sagt, warum. Kann sie es nicht sicher sagen, entscheidet Ihr und schreibt den Grund dazu.
4. **Einladung verschicken:** Die Liste darüber zeigt, was noch fehlt. Wer keine E-Mail bekommt, erhält sie auf Papier: **Einladung als PDF**. Kommt danach ein Punkt dazu, nimm **Nachtrag verschicken**.
5. Am Tag der Sitzung: **Sitzung eröffnen**, Anwesenheit eintragen, **Anwesenheit speichern**.
6. Je Punkt **Abstimmen**: Wortlaut und Stimmen, dann **Beschluss festhalten**. Ihr stimmt im Raum ab, die App zählt nach. Sie sagt, ob Ihr beschlussfähig seid und welche Mehrheit nötig ist. Eine Enthaltung wirkt wie ein Nein.

**Niederschrift:** Ergänzt, was noch fehlt, dann **Niederschrift drucken (PDF)**. Zwei Personen unterschreiben auf dem Papier: wer geleitet hat und ein weiteres Mitglied. Tragt Tag und Ablageort ein und wählt **Unterschriften vermerken und abschließen**. Ab dann ist der Text gesperrt. Einwände kommen mit **Einwendung oder Nachtrag anhängen** dazu.

## 4. Antworten

1. **Antwort schreiben** geht erst mit einem angenommenen Beschluss zu dieser Anfrage. Gründe wählst Du aus dem Gesetz, die Begründung schreibt Ihr. Den Gesetzestext zu wiederholen reicht nicht.
2. **Brief anlegen**, dann **Brief öffnen (PDF)**. Drucken, unterschreiben, übergeben. Lass Dir den Empfang auf einer Kopie unterschreiben. Die App verschickt den Brief nicht.
3. **Zugang eintragen:** Tag, Uhrzeit, wer ihn angenommen hat und womit es sich zeigen lässt. Erst jetzt gilt die Anfrage als beantwortet.
4. **Vorgang abschließen.** Danach ändert niemand mehr etwas. Der Vorsitz kann ihn mit Grund **Wieder öffnen**. Solange die Frist läuft, braucht **Bewusst ohne Stellungnahme** einen Beschluss.

Steht im Brief etwas Falsches, wähl **Brief ändern**. Ist er schon weg, aber nicht gültig: **Für ungültig erklären**. Die Frist zählt dann wieder als offen.

## 5. Beschlüsse finden und aussetzen

**Beschlüsse** sucht nach Thema, Nummer und Jahr. Beantragt eine Vertretung, einen Beschluss auszusetzen, wähl beim Beschluss **Aussetzung eintragen**. Er ruht dann eine Woche. Die Frist gegenüber dem Arbeitgeber läuft weiter, beide Tage stehen da. Endet sie vor der Woche, stimmt Ihr vorher neu ab. Sonst geht das vor Ablauf der Woche nur, wenn die Vertretung einverstanden ist. Ist die Antwort schon beim Arbeitgeber angekommen, ändert eine Aussetzung nichts mehr.

## 6. Das Gremium ändert sich

- **Jemand hat Urlaub:** **Gremium → Abwesenheit eintragen**. Jedes Mitglied trägt die eigene ein.
- **Jemand scheidet aus:** bei der Person **Mandat beenden**, dann **Nachrücken lassen**. Rechte und Ämter gelten am letzten Tag noch und enden dann von selbst.
- **Vorsitz oder Stellvertretung wechselt:** **Amt übertragen**.
- **Neuwahl:** **Gremium → Amtszeit**, dort **Nächste Amtszeit vorbereiten**. Die alte läuft weiter, bis Du **Amtszeit beginnen lassen** wählst. Die Wahl selbst führt Ihr außerhalb der App durch.

## 7. Für Ersatzmitglieder, SBV, JAV und Büro

Du bekommst eine E-Mail mit einem Link und legst ein Passwort fest.

- **Ersatzmitglied:** Du siehst eine Sitzung, wenn Du dafür geladen bist, und das bis zum Ende dieses Tages.
- **SBV, JAV und andere Gäste:** Ihr seht die Sitzungen, zu denen Ihr eingeladen seid, keine Personalfälle.
- **Büro:** Du siehst Termine und Sitzungen. Personalfälle öffnen sich nur, wenn der Betriebsrat das beschlossen hat und der Tag eingetragen ist.
- **Kommst Du?** Wähl in der Sitzung **Antworten**, damit rechtzeitig Ersatz geladen wird. Eilt es, ruf an.

## 8. Daten mitnehmen, zeigen und löschen

- **Löschen:** **Einstellungen → Löschen** zeigt abgeschlossene Personalfälle, die anstehen. Wähl **Fall löschen** oder **Fall behalten** und trag ein, warum. Von selbst löscht die App keinen Fall.
- **Datenschutz:** Auf derselben Seite **Datenschutzkonzept öffnen (PDF)** und **Text für das Verzeichnis zeigen**. Beides entsteht aus Euren Einstellungen. Lest und beschließt es.
- **Alles mitnehmen:** **Einstellungen → Gesamtexport → Gesamtexport erstellen** gibt Euch alle Daten und Dateien als ZIP. Sie steht sieben Tage bereit. Sie enthält Personalfälle, also verschlossen aufbewahren.
- **Wer hat was gesehen?** Unten im Vorgang steht **Wer den Vorgang geöffnet hat**. Änderungen stehen unter **Einstellungen → Protokoll**.
- **KI-Assistent:** Er ist aus, bis der Vorsitz unter **Einstellungen → Betriebsrat** den Tag Eures Beschlusses einträgt und **Agenten einschalten** wählt. Er rechnet Fristen und entwirft Sitzungen und Aufgaben. Anfragen, Namen, Beschlüsse und Niederschriften sieht er nicht. Mehr in [agents.md](agents.md).

## 9. Wenn die App etwas ablehnt

| Meldung | Was sie bedeutet | Was Du tust |
|---|---|---|
| „Zu dieser Antwort fehlt ein Beschluss.“ | Ohne Beschluss gibt es keine Antwort an den Arbeitgeber. | **Auf die Tagesordnung**, dann abstimmen. |
| „Es ist noch keine Antwort angekommen.“ | Der Brief ist geschrieben, sein Zugang aber nicht eingetragen. | **Zugang eintragen** oder beim Abschließen einen anderen Ausgang wählen. |
| „Dieser Vorgang steht schon auf der Tagesordnung.“ | Er ist schon in einer kommenden Sitzung. | Öffne die Sitzung. |
| „Diese Sitzung ist erst am {day}.“ | Eröffnen geht nur am Tag der Sitzung. | Warte, oder plant eine außerordentliche Sitzung. |
| „Die Einladung ist schon verschickt.“ | Alle haben den alten Stand. | Ergänze einen Punkt und wähl **Nachtrag verschicken**, oder sag die Sitzung ab. |
| „Dieser Punkt stand nicht rechtzeitig in der Einladung.“ | Alle Anwesenden müssen erst zustimmen, ihn zu behandeln. | Fragt alle und tragt ein, wie viele dafür sind. |
| „Die Frist läuft noch.“ | Nichts zu sagen hat vor dem letzten Tag Folgen und braucht einen Beschluss. | Darüber abstimmen oder den letzten Tag abwarten. |
| „Dieser Vorgang betrifft {name} selbst.“ | Wer selbst betroffen ist, berät und stimmt nicht mit. | Die Person als betroffen eintragen und **Ersatz laden**. |
| „Weniger als die Hälfte hat mitgemacht. So kommt kein Beschluss zustande.“ | Ihr seid nicht beschlussfähig. | Ersatz laden, neue Sitzung. |
| „Es sind mehr Stimmen als Anwesende bei diesem Punkt.“ | Anwesenheit und Stimmen passen nicht zusammen. | Beides prüfen. |
| „Von dieser Niederschrift gibt es noch keinen Ausdruck.“ | Unterschrieben wird auf Papier. | Erst **Niederschrift drucken (PDF)**. |
| „Seit dem letzten Ausdruck hat sich die Niederschrift geändert.“ | Das Papier zeigt einen alten Stand. | Neu drucken, neu unterschreiben. |
| „Die Niederschrift ist unterschrieben.“ | Der Text ist gesperrt. | **Einwendung oder Nachtrag anhängen**. |
| „Für Videositzungen fehlt die Regel in Eurer Geschäftsordnung.“ | Ohne sie plant die App keine Teilnahme per Video. | Beschließen, dann unter **Einstellungen → Betriebsrat** eintragen. |
| „An einem dieser Tage sind alle Sitze besetzt.“ | So viele Mitglieder habt Ihr nicht. | Erst bei jemandem **Mandat beenden**. |
| „Dann hätte an einem Tag niemand mit Zugang Vorsitz oder Stellvertretung.“ | Sonst könnte niemand mehr verwalten. | Erst das andere Amt besetzen. |
| „Du hast heute kein Mandat im Betriebsrat.“ | Dein Mandat ist vorbei oder beginnt noch. | Frag den Vorsitz. |
| „Du siehst nur die Sitzungen, zu denen Du eingeladen bist.“ | Die Seite gehört zu einer anderen Sitzung. | Frag den Vorsitz. |
| „Jemand hat das inzwischen geändert.“ | Zwei haben gleichzeitig gearbeitet. | Seite neu laden, noch einmal eintragen. |
| „Die Tabelle ist zu groß.“ | Mehr als 2.000 Zeilen, 200 Spalten oder 10 MB entpackt. | Auf mehrere Dateien aufteilen. |
| „Diese Tabelle lässt sich nicht öffnen.“ | Sie hat zum Beispiel ein Passwort oder das alte Format XLS. | Ohne Passwort als XLSX speichern. |
| „Der Einladungslink ist ungültig oder abgelaufen.“ | Er gilt einmal und sieben Tage. | Der Vorsitz lädt neu ein. |
| „In der Demo ist das gesperrt.“ | Zugänge, Ämter und Uploads sind dort aus. | Dafür braucht Ihr eine eigene Installation. |

Nach fünf falschen Passwörtern ist die Anmeldung gesperrt, zuerst eine Minute, dann jedes Mal doppelt so lang, höchstens eine Stunde. **Passwort vergessen?** schickt Dir einen Link, der 60 Minuten gilt. Eine Datei darf höchstens 20 MB groß sein.

## 10. Die Wörter der App

| Wort | Bedeutung | Englisch in der App | Name in API und MCP |
|---|---|---|---|
| Anfrage, Vorgang | Was der Arbeitgeber dem Betriebsrat vorlegt | request, case | |
| Zugang der Antwort | Der Tag, an dem Euer Brief beim Arbeitgeber ankommt | receipt | |
| Frist | Die Zeit, die Ihr zum Antworten habt | period | `deadline-calculation` |
| **Sitzung am {day}** | Treffen des Betriebsrats mit Tagesordnung | meeting | `meetings` |
| **Tagesordnung** | Worüber Ihr sprecht und beschließt | agenda | `items` |
| **Beschluss** | Was Ihr mit Mehrheit entschieden habt | resolution | |
| **Niederschrift** | Das Protokoll mit zwei Unterschriften | minutes | |
| **Ersatzmitglied** | Vertritt ein verhindertes Mitglied oder rückt nach | substitute | |
| **Aussetzung eintragen** | Ein Beschluss ruht eine Woche | suspension | |
| **Aufgaben** | Was jemand bis wann erledigt | tasks | `tasks` |

Wo die letzte Spalte leer ist, hat ein Assistent keinen Zugriff.

## 11. Was OpenBetriebsrat nicht macht

- Es prüft nicht, ob Eure Gründe tragen oder ein Beschluss wirksam ist. Fragt Eure Gewerkschaft oder Sachverständige.
- Es verschickt keine Briefe an den Arbeitgeber und ersetzt keine Unterschrift.
- Es stimmt nicht online ab und zeichnet keine Sitzung auf.
- Betriebsratswahlen, Zeiterfassung, Ausschüsse, Gesamt- und Konzernbetriebsrat und Betriebsräte mit einer Person fehlen.
- Personalräte und kirchliche Mitarbeitervertretungen haben anderes Recht. Für sie rechnet die App falsch.
- Es verbirgt nichts vor der Person, die den Server betreibt. Lest vorher [die drei Wege](installation.md).
- Gedrucktes ist auf Deutsch.

## Etwas fehlt oder ist unklar?

Schreib ein [Issue](https://github.com/krautdawg/openbetriebsrat/issues/new/choose), ohne echte Namen und ohne Vorgänge aus Eurem Betrieb, auch nicht in Bildern.
