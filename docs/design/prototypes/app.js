// Prototype behaviour only: theme switch, the handover on the case page, the live count in the meeting.
const $ = (s) => document.querySelector(s);
$('[data-theme-toggle]')?.addEventListener('click', () => {
  const r = document.documentElement, dark = r.dataset.theme ? r.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  r.dataset.theme = dark ? 'light' : 'dark';
});

const zeige = (nach) => { document.querySelectorAll('[data-vor]').forEach((e) => { e.hidden = nach; }); document.querySelectorAll('[data-nach]').forEach((e) => { e.hidden = !nach; }); };
$('#uebergabe')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const wem = $('#wem'), hilfe = $('#wem-h'), leer = !wem.value.trim();
  wem.setAttribute('aria-invalid', leer);
  hilfe.classList.toggle('err', leer);
  hilfe.textContent = leer ? 'Wer hat den Empfang bestätigt? Ohne Namen gilt die Antwort nicht als angekommen.' : 'Name der Person, die den Empfang bestätigt.';
  if (leer) return wem.focus();
  $('#quittung').textContent = `${$('#wann').value} Uhr, ${wem.value.trim()}, ${$('#wie').value}`;
  zeige(true);
  $('#antwort [data-nach] h2').focus();
});
$('#zurueck')?.addEventListener('click', () => { zeige(false); $('#wem').focus(); });

const stimmen = $('#stimmen'), ANWESEND = 7;
const zaehle = () => {
  const [ja, nein, enth] = ['ja', 'nein', 'enth'].map((k) => (/^\d+$/.test(stimmen[k].value.trim()) ? Number(stimmen[k].value) : NaN));
  const rest = ANWESEND - ja - nein - enth, noetig = Math.floor(ANWESEND / 2) + 1, ok = rest === 0;
  $('#fest').disabled = !ok;
  const [t, s] = Number.isNaN(rest) ? ['Bitte ganze Zahlen eintragen', 'Zum Beispiel 6, 1 und 0.']
    : rest > 0 ? [`${rest === 1 ? 'Eine Stimme fehlt' : `${rest} Stimmen fehlen`} noch`, `${ANWESEND} Stimmberechtigte sind da.`]
    : rest < 0 ? [`${-rest === 1 ? 'Eine Stimme' : `${-rest} Stimmen`} zu viel`, `Nur ${ANWESEND} Stimmberechtigte sind da.`]
    : [`${ja >= noetig ? 'Angenommen' : 'Abgelehnt'}: ${ja} von ${ANWESEND}`, `Nötig sind ${noetig}, die Mehrheit der Anwesenden. Enthaltungen wirken wie Nein.`];
  $('#ergebnis h3').textContent = t; $('#ergebnis p').textContent = s;
};
stimmen?.addEventListener('input', zaehle);
stimmen?.addEventListener('click', (e) => {
  const b = e.target.closest('[data-schritt]'); if (!b) return;
  const f = b.parentElement.querySelector('input');
  f.value = Math.min(ANWESEND, Math.max(0, (Number(f.value) || 0) + Number(b.dataset.schritt))); zaehle();
});
stimmen?.addEventListener('submit', (e) => { e.preventDefault(); $('#fest').disabled = true; $('#ergebnis p').textContent = 'Festgehalten als Beschluss 2027/018. Beim Arbeitgeber ist noch nichts angekommen: Schreiben drucken und übergeben.'; });
