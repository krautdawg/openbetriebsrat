## Why

Schweigt ein Betriebsrat eine Woche lang zu einer Einstellung oder ordentlichen Kündigung, gilt seine Zustimmung als erteilt (§ 99 Abs. 3, § 102 Abs. 2 BetrVG). Eine Antwort in der Frist hilft nur, wenn ein Beschluss dahintersteht, der in einer richtig einberufenen Sitzung gefasst wurde, und wenn sie den Arbeitgeber nachweisbar erreicht hat. In keinem der fünf untersuchten Produkte war diese Kette von außen vollständig zu sehen, und keines zeigte eine Warnung, wenn die Sitzung nach dem Fristende liegt (`research/openbetriebsrat/competition/feature-matrix.md`; niemand war angemeldet).

Version 1 gibt ein prüfbares Versprechen: **Zu jeder Anfrage des Arbeitgebers siehst Du, bis wann Ihr handeln müsst und warum. Erledigt ist sie erst, wenn ein Beschluss und der Zugang der Antwort eingetragen sind. Fehlt eine Angabe, steht da, welche, und bis wann Ihr vorsorglich handelt, nie ein grüner Haken.**

Grundlagen: `legal.md` (geht vor), `product.md` und `competition/feature-matrix.md` in `research/openbetriebsrat/`. Der Name „OpenBetriebsrat“ und „nur Deutschland, nur BetrVG“ sind Annahmen von Claude, keine Entscheidungen von Tim.

## What Changes

- **Anfragen und Fristen:** Eingang mit Tag, Uhrzeit, Empfänger und Vollständigkeit; Rechenweg nach §§ 187, 188, 193 BGB mit Feiertagen des Landes; vorsorglicher Tag, letzter sinnvoller Sitzungstag, Erinnerungen an Vorsitz und Stellvertretung.
- **Antwort an den Arbeitgeber:** nur aus einem angenommenen Beschluss zu genau diesem Fall; Brief als PDF; Zugang mit Tag, Person und Nachweis.
- **Gremium:** Amtszeit, Mitglieder, Ersatzmitglieder, Vorsitz, SBV, JAV, Büro, Abwesenheiten. Rechte folgen aus dem Mandat und enden mit ihm.
- **Ersatzmitglieder:** Vorschlag mit Begründung im einfachen Fall, sonst „von Hand entscheiden“ mit den bekannten Tatsachen.
- **Sitzung:** Tagesordnung mit neutralen Titeln, Einladung mit Stand je Person, eingefroren mit dem Versand; Prüfliste der Ladung.
- **Beschluss:** Die Datenbank rechnet Beschlussfähigkeit und Mehrheit aus Anwesenheit und Stimmen je Punkt.
- **Niederschrift:** entsteht aus der Tagesordnung, Ausdruck mit zwei Unterschriftszeilen und Anwesenheitsliste, nach der Unterschrift gesperrt; Einwendungen werden angehängt.
- **Übernahme:** Gremium, Fristenliste und Beschlussliste aus Excel oder CSV, mit Vorschau und Rückgängig.
- **Löschen auf Vorschlag** nach sechs Monaten, bei Kündigungen nach sieben; Datenschutzkonzept aus den eigenen Einstellungen als PDF.
- **Vertraulichkeit:** kein Zugang für den Arbeitgeber, Protokoll jedes Blicks in einen Personalfall, E-Mails ohne Namen, Dateien verschlüsselt, klare Auskunft, wer den Server lesen kann.
- **Agenten:** MCP ab Werk aus; eingeschaltet nur Fristenrechner, Termine und neutrale Tagesordnung, schreibend nur Entwürfe.
- **BREAKING:** Rechte werden nicht mehr von Hand vergeben, eigene Rollen entfallen. Personen und Kommunikation des Chassis verlassen die Navigation, ihr Code bleibt.

### Nicht in dieser Änderung

Wahlen (nächste regelmäßige 2030), einköpfige Betriebsräte, Betriebsausschuss und andere Ausschüsse, Gesamt- und Konzernbetriebsrat, Personalrat, kirchliche Mitarbeitervertretung, Österreich, Schweiz; Ersatzmitglieder über Listen hinweg; Jahresplan, Betriebsversammlung, Sprechstunden; Bibliothek der Betriebsvereinbarungen mit Kündigungsfristen; Zeiterfassung der Betriebsratsarbeit; Kalenderdatei und Kalender-Abo; Sitzungsreihen; Textbausteine für Gründe; Anmeldung externer Gäste; Zugang für Arbeitgeber oder Personalabteilung; Abstimmen auf Geräten, Umlaufbeschluss, Aufzeichnung, Mitschrift, elektronische Unterschrift; Versand an den Arbeitgeber aus der App; Rechtsprüfung einer Begründung; zusätzliches Kennwort für Personalfälle; Agenten-Stufe 2 (Niederschriften, Mitgliederliste).

## Capabilities

### New Capabilities

- `cases-deadlines`: Anfragen, Fristen, Erinnerungen, Antwort, Zugang
- `council`: Amtszeit, Mandate, Vorsitz, Abwesenheit, Ersatzmitglieder, Zugänge
- `meetings`: Tagesordnung, Einladung, Antworten, Prüfliste, Teilnahme per Video
- `session-minutes`: Anwesenheit, Abstimmung, Beschlüsse, Aussetzung, Niederschrift
- `list-import`: Übernahme aus Tabellen
- `retention`: Löschvorschläge und Datenschutzkonzept
- `council-agents`: Grenzen für Agenten und API-Schlüssel
- `public-site`: Landingpage, Demo, Sprache und Wortwahl

### Modified Capabilities

- `platform`: Navigation, untere Leiste, Übersicht
- `tasks`: Aufgaben für Mitglieder und Büro
- `roles-and-audit`: Module und Rollen, Rechte aus Mandaten, letzter Vorsitz, keine eigenen Rollen, Leseprotokoll
- `auth`: Ersteinrichtung mit Gremium, zweiter Faktor für Personalfälle einschaltbar
- `documents`: Dateien verschlüsselt gespeichert
- `gdpr`: Anonymisierung und Auskunft mit Personalfällen

## Impact

- **Modulrechte:** `council`, `meetings` und `cases` neu. `role_grant` wird eine Sicht auf Mandat, Vorsitz und Einsatz als Ersatz; Schreiben schlägt fehl.
- **Audit-Ereignisse:** `case.*`, `reply.*`, `term.*`, `mandate.*`, `office.*`, `absence.*`, `meeting.*`, `agenda.*`, `participant.*`, `resolution.*`, `minutes.*`, `import.*`, `retention.*`, `settings.*`, darunter `case.viewed` und `case.searched`. Diffs enthalten keine Namen Beschäftigter und keine Begründungen.
- **DSGVO:** Neue personenbezogene Daten: betroffene Beschäftigte mit Personalfall (auch Art. 9), Gremium, Abwesenheiten ohne Krankheit, Gäste, Stimmenzahlen ohne Namen. Verantwortlich ist der Arbeitgeber (§ 79a BetrVG), lesen darf er nichts.
- **Code:** Migrationen `1000` bis `1002`, `src/server/br`, `src/server/routes/br`, `src/shared/br`, `src/web/pages/br`, Landingpage, Demo, Plugin. Tests des Chassis, die Rechte direkt vergeben, werden angepasst.
- **Abhängigkeiten:** keine neuen außer der Schrift Golos Text (`@fontsource-variable/golos-text`, OFL 1.1), die die Schrift des Chassis ersetzt. PostgreSQL braucht `btree_gist` (Teil der mitgelieferten contrib-Module).
