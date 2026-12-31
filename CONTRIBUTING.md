# Mitmachen bei OpenBetriebsrat

Sicherheitslücken bitte **nicht** als Issue melden, sondern wie in [SECURITY.md](SECURITY.md) beschrieben.

## Du nutzt OpenBetriebsrat

Schreib ein [Issue](https://github.com/krautdawg/openbetriebsrat/issues/new/choose): was nicht klappt, was fehlt. Du musst nichts programmieren können.

**Nichts aus Eurem Betrieb.** Ein Issue kann jeder lesen, auch Euer Arbeitgeber. Schreib keine Namen, keine Vorgänge, keinen Firmennamen und keine Beschlüsse hinein, auch nicht in Screenshots. Stell den Fehler in der [Demo](https://openbetriebsrat.saas-killer.de/app/anmelden) nach, dort ist alles erfunden. Bedenk, dass auch Dein GitHub-Name sichtbar ist.

**Eure Liste lässt sich nicht einlesen?** Schreib uns, aus welchem Programm sie kommt und wie die Spalten heißen. Häng die Liste selbst nie an, auch nicht geschwärzt.

**Ein Tag ist falsch gerechnet, oder ein Feiertag fehlt?** Nenn Bundesland, Paragraf, Tag des Eingangs und Euer Ergebnis, dazu den Link zum Gesetz oder Urteil. Ohne Quelle ändern wir keine Regel.

## Du willst Code beitragen

**Pull Requests von außen nehmen wir im Moment nicht an.** Dafür fehlt noch eine Vereinbarung über die Rechte an Beiträgen. Bis es sie gibt, hilft ein genaues Issue am meisten: was Du tust, was passiert, was passieren soll.

Für Deine eigene Kopie brauchst Du Node 24 und Docker. Einrichtung und Prüfbefehle stehen im README unter [Entwickeln](README.md#entwickeln), die Regeln im Code in [AGENTS.md](AGENTS.md). Nach einer Änderung an der API führst Du `npm run docs` aus.

## Lizenz

OpenBetriebsrat steht unter der [AGPL-3.0-only](LICENSE).

## English

Report bugs and wishes as an [issue](https://github.com/krautdawg/openbetriebsrat/issues/new/choose), in English or German. Everybody can read an issue, your employer included: write no names, cases, company names or resolutions, not even in screenshots, and remember that your GitHub name is visible too. Reproduce the problem in the [demo](https://openbetriebsrat.saas-killer.com/app/anmelden). Never attach a list; tell us the program it comes from and the names of its columns. If a day is calculated wrongly or a public holiday is missing, give us the state, the section, the day of receipt, your result and the link to the statute or ruling. Report vulnerabilities privately, see [SECURITY.md](SECURITY.md).

We cannot accept pull requests from outside at the moment, because there is no contributor agreement yet. You may change your own copy under the AGPL-3.0-only.
