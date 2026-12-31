// Builds the static prototypes from one invented works council, so every date, level and vote on every page agrees.
// Run: node build.mjs   Writes the .html and .txt files, tokens.css, favicon.svg and logo.svg.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const here = (f) => new URL(f, import.meta.url), json = (f) => JSON.parse(readFileSync(here(f), 'utf8'));
const icons = json('./icons.json'), W = json('./words.json'); // Lucide, ISC licence; outlines from ../words.py
const i = (n) => { assert.ok(icons[n], n); return `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${icons[n]}</svg>`; };
const NAME = 'OpenBetriebsrat'; // one place to change it

/* ---------- Deadlines: §§ 187, 188, 193 BGB on calendar days, holidays of North Rhine-Westphalia in the sample weeks ---------- */
const day = (iso) => Date.parse(`${iso}T00:00Z`) / 864e5, iso = (d) => new Date(d * 864e5).toISOString().slice(0, 10);
const FREI = ['2027-03-26', '2027-03-29'].map(day); // Good Friday, Easter Monday
const werktag = (d) => { while (FREI.includes(d) || [0, 6].includes(new Date(d * 864e5).getUTCDay())) d++; return d; };
const HEUTE = day('2027-03-22');
const de = (d, o = { weekday: 'long', day: 'numeric', month: 'long' }) => new Date(d * 864e5).toLocaleDateString('de-DE', { timeZone: 'UTC', ...o });
const kurz = (d) => `${de(d, { weekday: 'short' })} ${de(d, { day: '2-digit', month: '2-digit' })}`;
/** The ten cases of research/openbetriebsrat/import-samples/excel-fristenliste.csv; expected ends from erwartung-fristen.csv. */
const F = Object.fromEntries([
  ['F1', 31, 'Einstellung', '§ 99', '2027-03-15', 7, '2027-03-22'], ['F2', 32, 'Versetzung', '§ 99', '2027-03-19', 7, '2027-03-30'],
  ['F3', 33, 'Ordentliche Kündigung', '§ 102', '2027-03-18', 7, '2027-03-25'], ['F4', 34, 'Außerordentliche Kündigung', '§ 102', '2027-03-18', 3, '2027-03-22'],
  ['F5', 35, 'Einstellung', '§ 99', '2027-03-16', 7, '2027-03-23'], ['F6', 36, 'Umgruppierung', '§ 99', null, 7, null],
  ['F7', 28, 'Einstellung', '§ 99', '2027-03-10', 7, '2027-03-17'], ['F8', 27, 'Eingruppierung', '§ 99', '2027-03-09', 7, '2027-03-16'],
  ['F9', 37, 'Kündigung', '§ 102', '2027-03-17', 3, '2027-03-22'], ['F10', 29, 'Versetzung', '§ 99', '2027-03-10', 7, '2027-03-17'],
].map(([k, nr, art, par, ein, tage, soll]) => {
  const e = ein && day(ein), ende = e && werktag(e + tage);
  assert.equal(ende && iso(ende), soll, k);
  return [k, { nr, art, par, e, ende, p: ende ? Math.min(1, Math.max(0, (HEUTE - e - 1) / (ende - e))) : 1 }];
}));
const pAm = (f, d) => (day(d) - f.e - 1) / (f.ende - f.e);

/* ---------- The answer word ---------- */
const bild = (w, cls) => `<svg class="${cls}" viewBox="0 0 ${W[w].w} ${W[w].h}" aria-hidden="true"><path d="${W[w].d}"/></svg>`;
/** Silent word at level p (0 to 1). `unklar`: a fact is missing. `eigen`: the council's own word, received by the employer. */
const wort = (w, p = 1, { unklar, eigen, label } = {}) => {
  const text = label ?? (eigen ? `Eure Antwort: ${w}` : unklar ? `Ohne Antwort: ${w}, Stand unklar` : p >= 1 ? `Ohne Antwort abgelaufen: ${w}` : `Ohne Antwort: ${w}, zu ${Math.round(p * 100)} Prozent abgelaufen`);
  return `<span class="wort${unklar ? ' unklar' : ''}${eigen ? ' eigen' : ''}" role="img" aria-label="${text}" style="--p:${p.toFixed(3)};width:${(W[w].w / 1000).toFixed(3)}em">${eigen ? bild(w, 'ganz') : bild(w, 'leer') + bild(w, 'voll')}</span>`;
};
const kachel = (...a) => `<span class="kachel">${wort(...a)}</span>`;

/* ---------- Logo: the B, five sevenths full, on the yellow field ---------- */
const css = readFileSync(here('../tokens.css'), 'utf8');
const hex = (n) => { const m = css.match(new RegExp(`--${n}: (?:light-dark\\((#\\w{6}), (#\\w{6})\\)|(#\\w{6}));`)); return m[3] ? [m[3], m[3]] : [m[1], m[2]]; };
const [Y, L, V] = ['still', 'still-leer', 'still-voll'].map((n) => hex(n)[0]);
const logo = (box, h) => { const s = h / W.B.h, x = (box - W.B.w * s) / 2, y = (box - h) / 2, cut = (W.B.h * 2) / 7; // the same colours in both themes: the tile carries its own ground
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}"><title>${NAME}</title><path fill="${Y}" d="M0 0h${box}v${box}H0z"/><svg x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${(W.B.w * s).toFixed(2)}" height="${h}" viewBox="0 0 ${W.B.w} ${W.B.h}"><path fill="${L}" d="${W.B.d}"/><svg y="${cut}" width="${W.B.w}" height="${W.B.h - cut}" viewBox="0 ${cut} ${W.B.w} ${W.B.h - cut}"><path fill="${V}" d="${W.B.d}"/></svg></svg></svg>\n`; };
writeFileSync(here('../logo.svg'), logo(108, 72)); writeFileSync(here('../favicon.svg'), logo(32, 25)); writeFileSync(here('./favicon.svg'), logo(32, 25));
const mark = '<img class="mark" src="../logo.svg" width="34" height="34" alt="">';

const page = (o) => `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${o.title}</title>
<meta name="description" content="${o.desc}">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${o.css}">
</head>
<body${o.body ? ` class="${o.body}"` : ''}>
${o.html.replaceAll('§ ', '§\u00a0').replaceAll('Abs. ', 'Abs.\u00a0')}
</body>
</html>
`;

/* ---------- Landing page ---------- */
const shot = (n, alt, w, h, cls = '') => `<picture${cls ? ` class="${cls}"` : ''}><source media="(prefers-color-scheme: dark)" srcset="img/${n}-dark.png"><img src="img/${n}.png" width="${w}" height="${h}" loading="lazy" alt="${alt}"></picture>`;
const TAGE = [...Array(8)].map((_, n) => ({ n, d: F.F1.e + 1 + n, p: n / 7 }));
const REST = ['Noch sieben Tage', 'Noch sechs Tage', 'Noch fünf Tage', 'Noch vier Tage', 'Noch drei Tage', 'Noch zwei Tage', 'Heute ist der letzte Tag', 'Vorbei: Eure Zustimmung gilt als erteilt'];
const START = 3;
const kette = [
  ['Mo 15. März', 'Der Arbeitgeber legt eine Einstellung vor', 'Ab morgen läuft eine Woche.', ['Ja', 0]],
  ['Do 18. März', 'Alle sind geladen', 'Paul fehlt. Die App nennt, wer für ihn nachrückt und warum.', ['Ja', pAm(F.F1, '2027-03-18')]],
  ['Mo 22. März, 13:20', 'Ihr verweigert die Zustimmung, 5 zu 1', 'Beim Arbeitgeber ist davon noch nichts angekommen.', ['Ja', F.F1.p]],
  ['Mo 22. März, 14:20', 'Die Personalabteilung zeichnet ab', 'Erst jetzt ist der Vorgang beantwortet.', ['Nein', 1, { eigen: true }]],
];
const landing = page({
  title: `${NAME}: Fristen, Sitzungen und Niederschriften`, desc: 'Quelloffene Software für Betriebsräte: Fristen nach § 99 und § 102 BetrVG, Sitzungen, Beschlüsse und Niederschriften.', css: 'landing.css',
  html: `<a class="skip" href="#main">Zum Inhalt</a>
<div class="hero">
<header class="container top"><a class="wordmark" href="#main">${bild('B', 'b-zeichen')}${NAME}</a><nav aria-label="Seite"><a href="#offen">Quellcode</a><a href="#main" lang="en">English</a></nav></header>
<main id="main" class="container hero-in">
  <h1><span class="stumm">Sagt Ihr nichts, heißt das</span><span class="gesagt">Sagt Ihr es selbst, zählt Euer</span> ${wort('Ja', START / 7, { label: 'Ja' }).replace('class="wort"', 'class="wort stumm"')}${wort('Nein', 1, { eigen: true, label: 'Nein' }).replace('class="wort eigen"', 'class="wort eigen gesagt"')}</h1>
  <fieldset class="tage"><legend class="vh">Tag wählen: eine Woche nach § 99 BetrVG</legend>
  ${TAGE.map(({ n, d }) => `<input type="radio" name="tag" id="t${n}" class="vh"${n === START ? ' checked' : ''}><label for="t${n}"><span>${kurz(d).slice(0, -3)}<span class="monat">03.</span></span>${n === 6 ? '<span class="zusatz">letzter Tag</span>' : n === 7 ? '<span class="zusatz">zu spät</span>' : ''}</label>`).join('')}</fieldset>
  <div class="hero-text"><p class="lead">Die quelloffene Software für Betriebsräte zählt mit, bis Eure Antwort ankommt.</p><a class="btn btn--primary" href="app-uebersicht.html">Demo öffnen</a></div>
  <div class="hero-probe"><p class="stand" role="status">${REST.map((t, n) => `<span class="stumm r${n}">${t}</span>`).join('')}<span class="gesagt">Eure Antwort ist angekommen</span></p>
  <label class="schalter"><input type="checkbox" id="nein">Nein beschließen und übergeben</label></div>
</main>
</div>
<section class="kette" aria-labelledby="h1"><div class="container">
  <h2 id="h1">Beschlossen heißt noch nicht beantwortet</h2>
  <p class="unter">Das Wort zeigt nur, was beim Arbeitgeber angekommen ist.</p>
  <ol>${kette.map(([w, t, p, a]) => `<li><p class="wann">${w}</p><div><h3>${t}</h3><p>${p}</p></div>${kachel(...a)}</li>`).join('')}</ol>
</div></section>
<section class="luecke" aria-labelledby="h2"><div class="container">
  ${kachel('Ja', 1, { unklar: true, label: 'Das Wort Ja, schraffiert: der Stand ist unklar' })}
  <div><h2 id="h2">Fehlt eine Angabe, bleibt das Datum unklar</h2>
  <dl><div><dt>Wann kam es an?</dt><dd>Ohne Eingang gibt es kein Datum. Der Vorgang steht ganz oben.</dd></div>
  <div><dt>Sind die Unterlagen vollständig?</dt><dd>Die App nennt vorsorglich den frühen Tag und schreibt die Nachfrage.</dd></div>
  <div><dt>Ordentlich oder fristlos?</dt><dd>Bis das klar ist, rechnet sie mit drei Tagen.</dd></div>
  <div><dt>Fällt das Ende auf Karfreitag?</dt><dd>Du siehst beide Tage und wirst vor dem früheren erinnert.</dd></div></dl></div>
</div></section>
<section class="blick" aria-labelledby="h3"><div class="container">
  <div class="kopf"><h2 id="h3">Was heute hinausmuss, steht oben</h2><p>Zehn Vorgänge aus einer Excel-Liste, neu berechnet. Namen erscheinen erst im Vorgang.</p></div>
  <div class="bilder">${shot('uebersicht', 'Übersicht der App: drei Vorgänge mit letztem Tag heute, einer ohne Eingang', 2560, 1640)}${shot('uebersicht-390', 'Dieselbe Übersicht auf dem Telefon', 780, 1640, 'klein')}</div>
</div></section>
<section class="papier" aria-labelledby="h4"><div class="container">
  <img src="img/niederschrift.png" width="1588" height="2246" loading="lazy" alt="Muster einer Niederschrift mit drei Beschlüssen, Stimmen und zwei Unterschriftszeilen">
  <div><h2 id="h4">Zwei Unterschriften, von Hand</h2><p>Die Niederschrift wächst aus der Tagesordnung. Ihr druckt sie, unterschreibt sie und legt den Scan dazu.</p><p>Danach ist der Text gesperrt. Einwände kommen als Anlage hinzu.</p><p><a href="pdf-niederschrift.html">Muster ansehen</a></p></div>
</div></section>
<section class="lesen" aria-labelledby="h5"><div class="container">
  <h2 id="h5">Wer den Server betreibt, kommt an die Daten</h2>
  <table><caption class="vh">Wer technisch an die Daten kommt</caption><thead><tr><th scope="col">Wo es läuft</th><th scope="col">Wer herankommt</th><th scope="col">Was dagegen hilft</th></tr></thead><tbody>
  <tr><th scope="row">Beim Arbeitgeber</th><td>Seine IT, auch über Sicherungen</td><td>Schriftlich festlegen, wer Zugriff hat</td></tr>
  <tr><th scope="row">Im Betriebsratsbüro</th><td>Nur Leute mit Konto auf dem Rechner</td><td>Sicherung selbst übernehmen</td></tr>
  <tr><th scope="row">Bei uns</th><td>Unser Betriebspersonal</td><td>Zugriff nur auf Bitte des Vorsitzes, mit Protokoll</td></tr></tbody></table>
  <p class="unter">Ein Konto für den Arbeitgeber gibt es in keinem Fall.</p>
</div></section>
<section class="offen" id="offen" aria-labelledby="h6"><div class="container">
  <h2 id="h6">Quelloffen, bei Euch oder bei uns</h2>
  <dl><div><dt>Selbst betreiben</dt><dd>Kostenlos und mit allen Funktionen. Lizenz: AGPL. <a href="#offen">Quellcode ansehen</a></dd></div>
  <div><dt>Betreiben lassen</dt><dd>Erforderliche Kosten trägt der Arbeitgeber (§ 40 BetrVG). <a href="#offen">Nachricht schreiben</a></dd></div>
  <div><dt>Mit KI-Agenten</dt><dd>Ein MCP-Server ist dabei, zu Beginn aus. Personalvorgänge liest er nie.</dd></div>
  <div><dt>Noch nicht dabei</dt><dd>Wahlen, Zeiterfassung, Personalräte, kirchliche Mitarbeitervertretungen.</dd></div></dl>
</div></section>
<footer><div class="container">
  <div class="schluss">${wort('Ja', 1, { eigen: true, label: 'Ja, unterstrichen: Eure eigene Antwort' })}<div><h2>Auch ein Ja sagt Ihr besser selbst</h2><a class="btn btn--primary" href="app-uebersicht.html">Demo öffnen</a></div></div>
  <div class="fuss"><p>Alle Personen und Vorgänge sind erfunden. Keine Rechtsberatung.</p><nav aria-label="Rechtliches"><a href="#main">Impressum</a><a href="#main">Datenschutz</a></nav></div>
</div></footer>` });

/* ---------- App ---------- */
const NAV = [['house', 'Übersicht', 'app-uebersicht.html'], ['inbox', 'Vorgänge', 'app-vorgang.html'], ['calendar-days', 'Sitzungen', 'app-sitzung.html'], ['gavel', 'Beschlüsse'], ['users', 'Gremium'], ['settings', 'Einstellungen']];
const link = ([ic, t, h = '#main'], on) => `<a href="${h}"${on ? ' aria-current="page"' : ''}>${i(ic)}${t}</a>`;
const app = ({ nav, title, desc, main }) => page({ title: `${title}, ${NAME}`, desc, css: 'app.css', body: 'app', html: `<a class="skip" href="#main">Zum Inhalt</a>
<aside class="demo" aria-label="Hinweis zur Demo">Demo mit erfundenen Namen. Es wird nichts verschickt.</aside>
<div class="shell">
<header class="rail"><a class="wordmark" href="app-uebersicht.html" aria-label="${NAME}">${mark}<span>${NAME}</span></a>
<p class="ort"><b>Muster Metallbau</b><span>7 Mitglieder, Nordrhein-Westfalen</span></p>
<nav aria-label="Hauptmenü">${NAV.map((x, n) => link(x, n === nav)).join('')}</nav>
<div class="rail-fuss"><p>${i('lock')}Läuft auf dem Rechner im Betriebsratsbüro</p><button type="button">${i('message-square')}Feedback</button><button type="button" data-theme-toggle>${i('sun-moon')}Hell oder dunkel</button></div></header>
<main id="main" tabindex="-1">${main}
</main></div>
<nav class="tabs" aria-label="Hauptmenü">${NAV.slice(0, 4).map((x, n) => link(x, n === nav)).join('')}<a href="#main"${nav > 3 ? ' aria-current="page"' : ''}>${i('ellipsis')}Mehr</a></nav>
<script src="app.js"></script>` });

const zeile = (k, w, o, folge, tag, tun, haupt, href = '#main') => { const f = F[k]; return `<li>${kachel(w, f.p, o)}<div class="was"><h3><a href="${href}">${f.art}</a></h3><p class="nr">Vorgang ${f.nr}, ${f.par}</p></div><p class="folge">${folge}</p><p class="tag">${tag}</p>${tun ? `<a class="btn${haupt ? ' btn--primary' : ''}" href="${href}">${tun}</a>` : ''}</li>`; };
const T = (k, vor = '') => `<b>${kurz(F[k].ende)}</b>${vor ? `<span>${vor}</span>` : ''}`;
const heuteAm = `${de(HEUTE)}, 13:45 Uhr`;
const uebersicht = app({ nav: 0, title: 'Übersicht', desc: 'Welche Antworten der Betriebsrat heute noch geben muss.', main: `
<header class="page-head"><h1>Heute ist für drei Vorgänge der letzte Tag</h1><p>${heuteAm}. Berechnet aus Euren Angaben.</p></header>
<section><h2>Heute</h2><ol class="vorgaenge">
${zeile('F6', 'Ja', { unklar: true }, 'Kann jeden Tag ablaufen. Niemand hat den Eingang notiert.', '<b>unklar</b><span>Eingang fehlt</span>', 'Eingang klären')}
${zeile('F1', 'Ja', {}, 'Ihr habt Nein beschlossen. Beim Arbeitgeber ist noch nichts angekommen.', T('F1', 'heute'), 'Übergabe eintragen', true, 'app-vorgang.html')}
${zeile('F4', 'Nichts', {}, 'Ab morgen kann der Arbeitgeber kündigen, ohne Eure Bedenken zu kennen.', T('F4', 'heute'), 'Zur Sitzung', false, 'app-sitzung.html')}
${zeile('F9', 'Nichts', { unklar: true }, 'Ordentlich oder fristlos? Bis das klar ist, gelten drei Tage.', T('F9', 'vorsorglich'), 'Art klären')}
</ol></section>
<section><h2>Diese und nächste Woche</h2><ol class="vorgaenge">
${zeile('F5', 'Ja', { unklar: true }, 'Bewerbungen fehlen. Die Nachfrage ist geschrieben, aber nicht übergeben.', T('F5', 'vorsorglich'), 'Nachfrage öffnen')}
${zeile('F3', 'Ja', {}, 'Kam um 19:40 Uhr. Rechnet nicht mit einem Tag mehr.', T('F3'), 'Einplanen')}
${zeile('F2', 'Ja', {}, 'Ohne Feiertage gerechnet endet die Woche schon am Karfreitag, 26.03.', T('F2', 'nach Ostern'), 'Einplanen')}
</ol></section>
<section><h2>Abgelaufen</h2><ol class="vorgaenge">
${zeile('F10', 'Ja', {}, 'Antwort am 16.03. verschickt. Ein Nachweis, dass sie ankam, fehlt.', T('F10', 'abgelaufen'), 'Nachweis suchen')}
${zeile('F8', 'Ja', {}, 'Keine Antwort eingetragen. Die Zustimmung gilt als erteilt.', T('F8', 'abgelaufen'), 'Ansehen')}
</ol></section>
<section><h2>Beantwortet</h2><ol class="vorgaenge">
${zeile('F7', 'Nein', { eigen: true }, `<span class="ok">${i('check')}Angekommen am 16.03.</span><br>Beschluss 2027/014.`, T('F7', 'war der letzte Tag'), 'Ansehen')}
</ol></section>` });

const vorgang = app({ nav: 1, title: 'Vorgang 31', desc: 'Ein Vorgang mit Frist, Beschluss und Übergabe.', main: `
<header class="page-head"><h1>Vorgang 31: Einstellung</h1><p>Erna Beispiel, Lager, ab 1. April 2027. Wer den Vorgang öffnet, steht im Leseprotokoll.</p></header>
<section class="antwort" id="antwort">
<div class="gross"><div data-vor>${kachel('Ja', F.F1.p)}</div><div data-nach hidden>${kachel('Nein', 1, { eigen: true })}</div></div>
<div>
<div data-vor><h2>Kommt heute nichts an, gilt Eure Zustimmung als erteilt</h2><p>Euer Nein ist beschlossen, 5 zu 1 bei 1 Enthaltung. Jetzt muss es zum Arbeitgeber, am besten zu Bürozeiten.</p>
<form id="uebergabe" novalidate>
<div class="field"><label for="wem">Übergeben an</label><input id="wem" name="wem" autocomplete="off" aria-describedby="wem-h"><p id="wem-h">Name der Person, die den Empfang bestätigt.</p></div>
<div class="field"><label for="wann">Tag und Uhrzeit</label><input id="wann" name="wann" value="22.03.2027, 14:20" autocomplete="off"></div>
<div class="field"><label for="wie">Nachweis</label><select id="wie" name="wie"><option>Kopie abgezeichnet</option><option>Bote mit Protokoll</option><option>E-Mail mit Antwort</option></select></div>
<div class="acts"><button class="btn btn--primary">Übergabe festhalten</button><a class="btn" href="#main">Schreiben drucken</a></div></form></div>
<div data-nach hidden role="status"><h2 tabindex="-1">Eure Antwort ist angekommen</h2><p class="ok">${i('check')}<span id="quittung"></span></p><p>Heute war der letzte Tag. Legt die abgezeichnete Kopie als Scan dazu.</p><div class="acts"><button type="button" class="btn">Scan hinzufügen</button><button type="button" class="btn" id="zurueck">Eintrag ändern</button></div></div>
</div></section>
<section><h2>So kommt der 22. März zustande</h2>
<table class="rechnung"><thead><tr><th scope="col">Schritt</th><th scope="col">Tag</th><th scope="col">Regel und Angabe</th></tr></thead><tbody>
<tr><th scope="row">Eingang</th><td class="n">Mo 15.03.2027</td><td>10:15 Uhr bei Otto Beispiel, Vorsitz. Dieser Tag zählt nicht mit (§ 187 Abs. 1 BGB).</td></tr>
<tr><th scope="row">Eine Woche</th><td class="n">Mo 22.03.2027</td><td>Gleicher Wochentag der nächsten Woche (§ 99 Abs. 3 BetrVG, § 188 Abs. 2 BGB).</td></tr>
<tr><th scope="row">Feiertag</th><td>keiner</td><td>Geprüft für Nordrhein-Westfalen (§ 193 BGB).</td></tr>
<tr><th scope="row">Unterlagen</th><td>vollständig</td><td>Eingetragen von Otto Beispiel am 15.03.2027.</td></tr></tbody></table></section>
<section><h2>Was schon geschehen ist</h2>
<ol class="verlauf"><li><p class="n">15.03., 10:15</p><p><b>Eingegangen</b> bei Otto Beispiel</p></li><li><p class="n">18.03., 09:05</p><p><b>Sitzung einberufen</b> für heute, 13:00 Uhr. Alle geladen, Emil Ersatz für Paul Muster</p></li><li><p class="n">22.03., 13:20</p><p><b>Beschluss 2027/017:</b> Zustimmung verweigert, Gründe in Anlage 1</p></li><li data-vor class="offen-schritt"><p>offen</p><p><b>Übergabe an den Arbeitgeber</b></p></li><li data-nach hidden><p class="n">22.03., 14:20</p><p><b>Angekommen beim Arbeitgeber</b></p></li></ol></section>` });

const zaehler = (k, t, v) => `<div class="field zaehler"><label for="z-${k}">${t}</label><div><button type="button" class="btn" data-schritt="-1" aria-label="${t}: eine Stimme weniger">${i('minus')}</button><input id="z-${k}" name="${k}" value="${v}" inputmode="numeric" autocomplete="off"><button type="button" class="btn" data-schritt="1" aria-label="${t}: eine Stimme mehr">${i('plus')}</button></div></div>`;
const top = (n, t, s, on) => `<li${on ? ' aria-current="step"' : ''}><b>${n}</b><div><h3>${t}</h3><p>${s}</p></div></li>`;
const sitzung = app({ nav: 2, title: 'Sitzung am 22. März', desc: 'Beschluss in der laufenden Sitzung erfassen.', main: `
<header class="page-head"><h1>Zusätzliche Sitzung am 22. März</h1><p>13:00 Uhr, Raum B2. Geladen am 18. März mit dieser Tagesordnung.</p></header>
<div class="sitzung">
<section class="jetzt"><h2>TOP 2: Außerordentliche Kündigung, Vorgang 34</h2>
<div class="lage">${kachel('Nichts', F.F4.p)}<p><b>Heute ist der letzte Tag.</b> Ab morgen kann der Arbeitgeber kündigen, ohne Eure Bedenken zu kennen.</p></div>
<form id="stimmen"><div class="field"><label for="wortlaut">Wortlaut</label><textarea id="wortlaut" rows="3">Der Betriebsrat teilt gegen die außerordentliche Kündigung im Vorgang 34 Bedenken mit. Gründe: Anlage 2.</textarea></div>
<div class="zaehl">${zaehler('ja', 'Ja', 6)}${zaehler('nein', 'Nein', 1)}${zaehler('enth', 'Enthaltung', 0)}</div>
<div role="status" id="ergebnis" class="ergebnis"><h3>Angenommen: 6 von 7</h3><p>Nötig sind 4, die Mehrheit der Anwesenden. Enthaltungen wirken wie Nein.</p></div>
<div class="acts"><button type="submit" class="btn btn--primary" id="fest">Beschluss festhalten</button><button type="button" class="btn">Vertagen</button></div></form></section>
<div class="neben"><section><h2>Tagesordnung</h2><ol class="tops">
${top(1, 'Einstellung, Vorgang 31', 'Zustimmung verweigert, 5 zu 1 bei 1 Enthaltung')}${top(2, 'Außerordentliche Kündigung, Vorgang 34', 'Jetzt', true)}${top(3, 'Kündigung, Vorgang 37', 'Art noch unklar, letzter Tag vorsorglich heute')}</ol></section>
<section><h2>7 von 7 stimmen ab</h2><p>Otto Beispiel, Lena Kurz, Hanno Probe, Käthe Müster, Axel Fiktiv, Bodo Still.</p><p><b>Emil Ersatz</b> vertritt Paul Muster: der Nächste auf Liste A.</p></section></div>
</div>` });

const stand = (t, text, ...a) => `<li>${kachel(...a)}<div><h3>${t}</h3><p>${text}</p></div></li>`;
const bausteine = app({ nav: 5, title: 'Bausteine', desc: 'Zustände der Bausteine für den Nachbau.', main: `
<header class="page-head"><h1>Bausteine und Zustände</h1><p>Für den Nachbau. Kein Bildschirm der App.</p></header>
<section><h2>Das Wort</h2><ul class="staende">
${stand('Gerade eingegangen', 'Der Tag des Eingangs zählt nicht. Das Wort ist leer.', 'Ja', 0)}
${stand('Läuft', 'Je Tag steigt der Stand um einen Teil.', 'Ja', 3 / 7)}
${stand('Letzter Tag', 'Der oberste Teil ist heute.', 'Ja', 6 / 7)}
${stand('Abgelaufen', 'Ganz voll. Kein Rot, sondern die Folge als Satz.', 'Ja', 1)}
${stand('Unklar', 'Eine Angabe fehlt. Schraffiert, weil niemand den Stand kennt.', 'Ja', 1, { unklar: true })}
${stand('Ohne Zustimmungsfolge', 'Außerordentliche Kündigung: Schweigen ist hier kein Ja. Der Arbeitgeber hat nur nichts gehört.', 'Nichts', 3 / 4)}
${stand('Beantwortet: Nein', 'Erst nach dem Nachweis der Übergabe. Papier statt Gelb, unterstrichen.', 'Nein', 1, { eigen: true })}
${stand('Beantwortet: Ja', 'Dasselbe Wort, aber selbst gesagt.', 'Ja', 1, { eigen: true })}
</ul></section>
<section><h2>Knöpfe</h2><div class="acts"><button type="button" class="btn btn--primary">Übergabe festhalten</button><button type="button" class="btn">Zurück</button><button type="button" class="btn" disabled>Gesperrt</button><button type="button" class="btn" aria-busy="true">Wird gespeichert…</button></div></section>
<section><h2>Felder</h2><div class="cols"><div class="field"><label for="f1">Eingegangen am</label><input id="f1" value="15.03.2027, 10:15" autocomplete="off"><p>Wann hielt es der Vorsitz in der Hand?</p></div><div class="field"><label for="f2">Eingegangen am</label><input id="f2" value="31.02.2027" autocomplete="off" aria-invalid="true" aria-describedby="f2e"><p class="err" id="f2e">${i('triangle-alert')}Den 31. Februar gibt es nicht. Schreib zum Beispiel 28.02.2027.</p></div><div class="field"><label for="f3">Tagesordnung</label><input id="f3" value="3 Punkte" disabled><p>Mit der Ladung vom 18.03. festgeschrieben.</p></div></div></section>
<section><h2>Leer, lädt, Fehler, Rückfrage</h2><div class="cols">
<div class="box"><h3>Noch kein Vorgang</h3><p>Trag das nächste Schreiben des Arbeitgebers ein oder lies Eure Excel-Liste ein.</p><button type="button" class="btn">Vorgang eintragen</button></div>
<div class="box" aria-busy="true"><h3>Vorgänge werden geladen</h3><i class="sk"></i><i class="sk"></i><i class="sk"></i></div>
<div class="box is-err" role="alert"><h3>Nicht gespeichert</h3><p>Die Verbindung ist weg. Die Stimmen stehen noch hier. Notiert sie zur Sicherheit auf der Tagesordnung.</p><button type="button" class="btn">Noch einmal speichern</button></div>
<div class="box"><h3>Vorgang 27 löschen?</h3><p>Er ist seit sechs Monaten abgeschlossen. Beschluss und Niederschrift bleiben, das Schreiben mit den Personendaten verschwindet endgültig.</p><button type="button" class="btn btn--danger">Personendaten löschen</button></div></div></section>` });

/* ---------- PDF: minutes. Always light. Resolutions name the case number, not the person. ---------- */
const beschluss = (n, titel, nr, wortlaut, [ja, nein, enth], erg, [frist, p]) => { assert.ok(ja + nein + enth === 7 && ja > 3.5); return `<section class="top"><div><h2>TOP ${n}: ${titel}</h2><p class="nr">Beschluss ${nr}</p><blockquote>„${wortlaut}“</blockquote>
<table><thead><tr><th scope="col">Anwesend</th><th scope="col">Ja</th><th scope="col">Nein</th><th scope="col">Enthaltung</th><th scope="col">Nötig</th></tr></thead><tbody><tr><td>7</td><td>${ja}</td><td>${nein}</td><td>${enth}</td><td>4, Mehrheit der Anwesenden</td></tr></tbody></table><p><b>Angenommen.</b> ${erg}</p></div>
<div class="stand">${wort('Nein', 1, { eigen: true })}<div class="sonst">${kachel(frist, p)}<p>${frist === 'Ja' ? 'gilt, wenn bis zum letzten Tag keine Antwort ankommt' : 'hat der Arbeitgeber gehört, solange keine Antwort ankommt'}. Letzter Tag: <b>22.03.2027</b></p></div></aside></section>`; };
const seite = (n, html) => `<div class="a4"><header><p class="von">Betriebsrat der Muster Metallbau GmbH</p><p>Muster mit erfundenen Angaben</p></header>${html}<footer><p>Niederschrift nach § 34 BetrVG, Sitzung 2027/06</p><p>Seite ${n} von 2</p></footer></div>`;
const liste = [['Otto Beispiel', 'Vorsitz'], ['Lena Kurz', 'Stellvertretung, Schriftführung'], ['Hanno Probe', 'Mitglied'], ['Käthe Müster', 'Mitglied'], ['Axel Fiktiv', 'Mitglied'], ['Bodo Still', 'Mitglied'], ['Emil Ersatz', 'Ersatzmitglied für Paul Muster'], ['Ines Probst', 'Schwerbehindertenvertretung, ohne Stimme']];
const pdf = page({ title: 'Niederschrift vom 22.03.2027, Muster', desc: 'Beispiel einer Niederschrift mit erfundenen Angaben.', css: 'pdf.css', html: `<main>${seite(1, `
<h1>Niederschrift der Sitzung vom 22. März 2027</h1>
<dl class="kopf"><div><dt>Zeit und Ort</dt><dd>13:00 bis 14:05 Uhr, Raum B2, Präsenzsitzung</dd></div><div><dt>Geladen</dt><dd>am 18. März 2027 mit Tagesordnung</dd></div><div><dt>Leitung</dt><dd>Otto Beispiel, Vorsitz</dd></div><div><dt>Beschlussfähig</dt><dd>ja, 7 von 7 Mitgliedern nehmen teil, davon 1 Ersatzmitglied</dd></div><div><dt>Verhindert</dt><dd>Paul Muster, vertreten durch Emil Ersatz (Liste A, nächster Platz)</dd></div></dl>
${beschluss(1, 'Einstellung, Vorgang 31', '2027/017', 'Der Betriebsrat verweigert die Zustimmung zur Einstellung im Vorgang 31. Gründe: Anlage 1.', [5, 1, 1], 'Die Zustimmung wird verweigert (§ 99 Abs. 3 BetrVG).', ['Ja', F.F1.p])}
${beschluss(2, 'Außerordentliche Kündigung, Vorgang 34', '2027/018', 'Der Betriebsrat teilt gegen die außerordentliche Kündigung im Vorgang 34 Bedenken mit. Gründe: Anlage 2.', [6, 1, 0], 'Bedenken werden mitgeteilt (§ 102 Abs. 2 BetrVG).', ['Nichts', F.F4.p])}
${beschluss(3, 'Kündigung, Vorgang 37', '2027/019', 'Der Betriebsrat fragt nach der Art der Kündigung im Vorgang 37 und teilt vorsorglich Bedenken mit. Gründe: Anlage 3.', [7, 0, 0], 'Bedenken werden vorsorglich mitgeteilt (§ 102 Abs. 2 BetrVG).', ['Nichts', F.F4.p])}
<div class="sign"><p>Otto Beispiel, Vorsitz</p><p>Lena Kurz, Mitglied</p></div>`)}
${seite(2, `<h1>Anwesenheitsliste</h1><p class="lese">Jede Person trägt sich selbst und von Hand ein. Die Liste gehört zur Niederschrift.</p>
<table class="liste"><thead><tr><th scope="col">Name</th><th scope="col">Funktion</th><th scope="col">Von</th><th scope="col">Bis</th><th scope="col">Eigenhändige Unterschrift</th></tr></thead><tbody>${liste.map(([a, b]) => `<tr><th scope="row">${a}</th><td>${b}</td><td></td><td></td><td></td></tr>`).join('')}<tr><td></td><td></td><td></td><td></td><td></td></tr></tbody></table>
<h2 class="anlagen">Anlagen</h2><ol class="anl"><li>Gründe der Verweigerung im Vorgang 31</li><li>Bedenken im Vorgang 34</li><li>Nachfrage und Bedenken im Vorgang 37</li></ol>
<h2 class="anlagen">Einwände gegen die Niederschrift</h2><p>Einwände sind unverzüglich schriftlich zu erheben und werden beigefügt (§ 34 Abs. 2 BetrVG).</p>`)}</main>` });

/* ---------- E-mail: one frame. No names of employees, no kind of measure beyond the paragraph. ---------- */
const C = Object.fromEntries(Object.entries({ ground: 'ground', sheet: 'surface', field: 'rail', onField: 'rail-ink', ink: 'ink', meta: 'ink-3', accent: 'accent', onAccent: 'accent-ink', still: 'still', leer: 'still-leer', voll: 'still-voll' }).map(([k, v]) => [k, hex(v)]));
const TEXT = "font-family:'Golos Text',-apple-system,'Segoe UI',Roboto,Arial,sans-serif;", HEAD = `${TEXT}font-weight:800;`;
const MAIL_TAG = '2027-03-24', um = Math.round(pAm(F.F3, MAIL_TAG) * 7);
assert.equal(um, 5);
const mail = (m) => {
  const p = (t, meta) => `<p class="${meta ? 'meta' : 'ink'}" style="margin:0 0 ${meta ? 24 : 16}px;${TEXT}font-size:${meta ? 15 : 17}px;line-height:${meta ? 22 : 26}px;color:${C[meta ? 'meta' : 'ink'][0]};overflow-wrap:anywhere">${t}</p>`;
  const tag = (n) => `<tr><td class="${n < um ? 'voll' : 'leer'}" height="9" style="height:9px;font-size:0;line-height:0;background:${C[n < um ? 'voll' : 'leer'][0]}">&nbsp;</td></tr><tr><td height="3" style="height:3px;font-size:0;line-height:0">&nbsp;</td></tr>`;
  return `<!DOCTYPE html>
<html lang="${m.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${m.subject}</title>
<style>:root{color-scheme:light dark}@media (prefers-color-scheme:dark){${['ground', 'sheet', 'still', 'leer', 'voll'].map((c) => `.${c}{background:${C[c][1]}!important}`).join('')}.field{background:${C.field[1]}!important;color:${C.onField[1]}!important}.ink{color:${C.ink[1]}!important}.on{color:${C.voll[1]}!important}.meta{color:${C.meta[1]}!important}.button{background:${C.accent[1]}!important}.button a{color:${C.onAccent[1]}!important}}</style></head>
<body class="ground" style="margin:0;padding:0;background:${C.ground[0]}">
<table role="presentation" class="ground" width="100%" cellpadding="0" cellspacing="0" style="background:${C.ground[0]}"><tr><td align="center" style="padding:16px 8px 32px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;text-align:left">
<tr><td class="field" style="padding:12px 24px;background:${C.field[0]};${HEAD}font-size:20px;line-height:36px;color:${C.onField[0]}"><img src="logo-mail.png" width="36" height="36" alt="" style="border:0;vertical-align:middle;margin-right:12px">${NAME}</td></tr>
<tr><td class="still" style="padding:20px 24px;background:${C.still[0]}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td class="on" width="1" style="${HEAD}font-size:88px;line-height:84px;letter-spacing:-2px;color:${C.voll[0]};padding-right:16px">${m.wort}</td>
<td width="28" style="width:28px;padding-top:3px"><table role="presentation" width="28" cellpadding="0" cellspacing="0">${[6, 5, 4, 3, 2, 1, 0].map(tag).join('')}</table></td>
<td class="on" style="padding-left:16px;${TEXT}font-size:15px;line-height:21px;color:${C.voll[0]}">${m.stand}</td></tr></table></td></tr>
<tr><td class="sheet" style="padding:28px 24px 16px;background:${C.sheet[0]}">
<h1 class="ink" style="margin:0 0 20px;${HEAD}font-size:26px;line-height:32px;color:${C.ink[0]};overflow-wrap:anywhere">${m.subject}</h1>
${p(m.hello)}
${p(m.what)}
${p(m.todo)}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0"><tr><td class="button" style="border-radius:2px;background:${C.accent[0]};mso-padding-alt:12px 24px"><a href="${m.url}" style="display:inline-block;padding:12px 24px;mso-padding-alt:0;${TEXT}font-size:17px;line-height:24px;font-weight:600;color:${C.onAccent[0]};text-decoration:none">${m.button}</a></td></tr></table>
${p(m.url, true)}
${p(m.why, true)}
</td></tr></table></td></tr></table>
</body></html>
`;
};
const mailText = (m) => [m.subject, m.hello, m.what, `${m.wort}: ${m.stand.replace('<br>', ' ')}`, m.todo, `${m.button}: ${m.url}`, m.why].join('\n\n') + '\n';
const URL_ = 'https://br.example/app/vorgaenge/33';
const MAILS = {
  de: { lang: 'de', wort: 'Ja', stand: `Antwort ohne Euer Zutun.<br>${um} von 7 Tagen sind um.`, subject: 'Morgen ist der letzte Tag: Vorgang 33', hello: 'Hallo Otto,', what: 'zu Vorgang 33 (§ 102 BetrVG) ist beim Arbeitgeber noch keine Antwort angekommen. Der letzte Tag ist Donnerstag, der 25.03.2027. Danach gilt die Zustimmung als erteilt.', todo: 'Es fehlen: der Beschluss und die Übergabe. Eine Sitzung ist noch nicht einberufen.', button: 'Vorgang 33 öffnen', url: URL_, why: 'Diese Erinnerung geht an Vorsitz und Stellvertretung. Namen und Gründe stehen nur in der App. Das Datum ist aus Euren Angaben berechnet: Eingang 18.03.2027, eine Woche.' },
  en: { lang: 'en', wort: 'Yes', stand: `The answer if you say nothing.<br>${um} of 7 days are gone.`, subject: 'Tomorrow is the last day: case 33', hello: 'Hello Otto,', what: 'The employer has not received an answer to case 33 (section 102 BetrVG). The last day is Thursday, 25 March 2027. After that, consent is deemed to be given.', todo: 'Still missing: the resolution and the handover. No meeting has been called yet.', button: 'Open case 33', url: URL_, why: 'This reminder goes to the chair and the deputy. Names and reasons are shown only in the app. The date is calculated from your entries: received 18 March 2027, one week.' },
};

writeFileSync(here('./tokens.css'), css.replace(/@import '@fontsource[^\n]+\n/, `/* Prototype copy, written by build.mjs. The product imports the face from @fontsource-variable. */
${[['latin-ext', 'U+0100-02BA, U+1E00-1E9F, U+1EF2-1EFF'], ['latin', 'U+0000-00FF, U+2000-206F, U+20AC']].map(([s, r]) => `@font-face { font-family: 'Golos Text Variable'; src: url('../fonts/golos-text-${s}-wght-normal.woff2') format('woff2'); font-weight: 400 900; font-display: swap; unicode-range: ${r}; }`).join('\n')}
`));
for (const [f, h] of Object.entries({ 'index.html': landing, 'app-uebersicht.html': uebersicht, 'app-vorgang.html': vorgang, 'app-sitzung.html': sitzung, 'app-bausteine.html': bausteine, 'pdf-niederschrift.html': pdf })) writeFileSync(here(`./${f}`), h);
for (const [l, m] of Object.entries(MAILS)) { writeFileSync(here(`./mail-frist.${l}.html`), mail(m)); writeFileSync(here(`./mail-frist.${l}.txt`), mailText(m)); }
console.log('built');
