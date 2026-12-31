# Installieren: drei Wege

Entscheidet zuerst, wer den Server betreibt. Diese Person kann die Daten technisch lesen, und das verhindert die App nicht. Beschließt den Weg im Gremium, bevor echte Vorgänge hineinkommen. Die Einrichtung fragt danach, und die Antwort steht in Eurem Datenschutzkonzept.

| | Beim Arbeitgeber | Im Betriebsratsbüro | Bei einem Dienstleister |
|---|---|---|---|
| Wer betreibt | IT des Arbeitgebers | ein Mitglied | die Firma, die Ihr beauftragen lasst |
| Wer technisch lesen kann | wer den Server, die Datenbank oder eine Sicherung öffnen kann | wer ein Konto auf dem Rechner hat | das Betriebspersonal der Firma |
| Was Ihr vorher klärt | [Vereinbarung für die Administration](administratoren-vereinbarung.md) | verschlossener Raum, verschlüsselte Platte, wer sichert und aktualisiert | Vertrag zur Auftragsverarbeitung (Art. 28 DSGVO) mit dem Arbeitgeber als Verantwortlichem |
| Schwachstelle | Vertraulichkeit | Ausfall, wenn die eine Person fehlt | Abhängigkeit vom Anbieter |

Nötig sind Docker mit Compose und ein SMTP-Zugang für E-Mails. Einladungen gehen oft an Adressen auf dem Mailserver des Arbeitgebers. Deshalb stehen darin nur Tag, Ort und neutrale Titel.

## 1. Starten

```sh
git clone https://github.com/krautdawg/openbetriebsrat && cd openbetriebsrat
install -m 600 /dev/null deploy/.env
```

In `deploy/.env` eintragen: `DOMAIN`, `POSTGRES_PASSWORD`, `DATA_KEY` (mit `openssl rand -base64 32` erzeugen), `SMTP_URL`, `MAIL_FROM`; ist die Startseite öffentlich, auch `IMPRINT_URL` und `PRIVACY_URL`. Danach je nach Weg:

**Beim Arbeitgeber.** Meist gibt es schon einen Proxy mit Zertifikat. Dann startet ohne den mitgelieferten Caddy und lasst den Proxy auf `127.0.0.1:3400` zeigen. `TRUST_PROXY` muss dessen Adresse nennen ([operations.md](operations.md)).

```sh
docker compose -f deploy/compose.yml -f deploy/compose.external.yml --env-file deploy/.env up -d --build
```

**Im Betriebsratsbüro.** Läuft die App nur auf diesem einen Rechner, setzt `DOMAIN=localhost`. Caddy stellt dafür ein eigenes Zertifikat aus, dem Ihr im Browser einmal zustimmt. Sollen alle Mitglieder von ihren Geräten zugreifen, braucht der Rechner einen Namen mit gültigem Zertifikat. Gebt ihn nicht ohne Not ins offene Internet frei.

**Bei einem Dienstleister.** Er übernimmt die Schritte dieser Seite. Lasst Euch schriftlich geben, wo Server und Sicherungen stehen, wer Zugriff hat und wie Ihr bei einer Kündigung an Eure Daten kommt.

```sh
docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build
```

## 2. Sichern, bevor der erste Vorgang hineinkommt

Eine Sicherung enthält Namen im Klartext, denn in der Datenbank stehen Name, Art und Tage unverschlüsselt. Verschlüsselt sie deshalb und legt sie an einen Ort, den nur der Betriebsrat öffnet.

```sh
dc="docker compose -f deploy/compose.yml --env-file deploy/.env"   # beim Arbeitgeber zusätzlich -f deploy/compose.external.yml
umask 077
$dc exec -T db pg_dump -U openapps -Fc openapps | gpg --symmetric --cipher-algo AES256 -o ../betriebsrat-$(date +%F)-db.gpg
$dc exec -T app tar -C /data -czf - . | gpg --symmetric --cipher-algo AES256 -o ../betriebsrat-$(date +%F)-dateien.gpg
```

- `DATA_KEY` und das Passwort der Sicherung gehören nicht zur Sicherung. Schreibt beide auf und legt sie getrennt voneinander in den verschlossenen Schrank. Ohne `DATA_KEY` sind Dateien, Notizen und Begründungen verloren.
- Legt fest, wer sichert, wie oft und wer vertritt. Täglich ist angemessen, sobald Fristen in der App laufen.
- Bewahrt höchstens so viele Stände auf, wie Ihr braucht. Gelöschte Personalfälle leben in alten Sicherungen weiter.
- **Probiert das Zurückspielen einmal aus**, bevor Ihr Euch auf die App verlasst. Die Befehle stehen in [operations.md](operations.md#sichern-aktualisieren-zurückspielen), davor kommt `gpg --decrypt`.

## 3. Einrichten

Öffnet `https://<DOMAIN>/app/`. Wer den Vorsitz oder die Stellvertretung hat, legt den ersten Zugang an und beantwortet die Fragen zu Betrieb, Bundesland, Amtszeit und Server. Danach: Mitglieder eintragen oder einlesen, einen zweiten Zugang für die Stellvertretung anlegen, zweiten Faktor einrichten. Weiter in der [Anleitung](anleitung.md).

## 4. Aktuell halten

```sh
git pull && $dc up -d --build
```

Sichert vorher. Änderungen an der Datenbank laufen beim Start von selbst.
