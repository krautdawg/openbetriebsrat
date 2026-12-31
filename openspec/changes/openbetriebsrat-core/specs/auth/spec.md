## ADDED Requirements

### Requirement: Zweiter Faktor für Personalfälle
Das System MUSS (SHALL) dem Vorsitz erlauben, für Personalfälle einen zweiten Faktor zu verlangen, sobald er selbst einen hat. Ist das eingeschaltet, MUSS jeder Zugang ohne zweiten Faktor bei Personalfällen 403 erhalten und zur Einrichtung geführt werden; alles andere bleibt offen. Das gilt auch für ein Ersatzmitglied, das wegen eines Personalfalls geladen ist; seine Einladung MUSS es darauf hinweisen.

#### Scenario: Eingeschaltet
- **WHEN** die Pflicht gilt und ein Mitglied ohne zweiten Faktor eine Anfrage öffnet
- **THEN** antwortet das System mit 403, und die App führt zur Einrichtung

#### Scenario: Vorsitz ohne eigenen Faktor
- **WHEN** ein Vorsitz ohne zweiten Faktor die Pflicht einschalten will
- **THEN** antwortet das System mit 409 `own-factor-first`

## MODIFIED Requirements

### Requirement: Neues Passwort beendet fremde Zugriffe
Das System MUSS (SHALL) mit einem geänderten oder zurückgesetzten Passwort alle anderen Anmeldungen und alle Zugriffe von Agenten und verbundenen Apps des Kontos beenden.

#### Scenario: Agent nach der Rücksetzung
- **WHEN** jemand sein Passwort zurücksetzt und ein Agent mit seinem alten Schlüssel anfragt
- **THEN** antwortet das System mit 401

### Requirement: Ersteinrichtung
Das System MUSS (SHALL) der ersten Besucher:in einer leeren Installation erlauben, in einem Schritt die Organisation (Name) und das erste Konto (Name, E-Mail, Passwort mit mindestens 12 Zeichen) anzulegen, sie anzumelden und jede weitere Einrichtung abzulehnen, sobald eine Organisation existiert. Dieses Konto MUSS mit einem Mandat und dem Vorsitz einer vorläufigen Amtszeit verbunden sein. Danach MUSS das System Betrieb, Bundesland, Sitze, Amtszeit und Betriebsform erfragen und bis dahin alle Fachbereiche mit 409 `council-not-set-up` ablehnen.

#### Scenario: Einrichtung legt Organisation und Vorsitz an
- **WHEN** eine Besucher:in das Einrichtungsformular auf einer leeren Installation absendet
- **THEN** existieren die Organisation, ein aktives Konto und sein Mandat mit Vorsitz, die Besucher:in ist angemeldet, und ein Audit-Ereignis `organization.setup` wird geschrieben

#### Scenario: Einrichtung nur einmal
- **WHEN** jemand den Einrichtungs-Endpunkt aufruft, nachdem eine Organisation existiert
- **THEN** antwortet die API mit 409 und einem Problem-Dokument, und nichts wird angelegt

#### Scenario: Bundesland fehlt noch
- **WHEN** jemand vor den Angaben zum Betrieb eine Anfrage anlegen will
- **THEN** antwortet die API mit 409 `council-not-set-up`

### Requirement: Zweiter Faktor für Admins und geschützte Module
Das System MUSS (SHALL) allen Zugängen, auch Admins, einen zweiten Faktor (TOTP oder Passkey) dringend empfehlen und DARF ohne ihn kein Modul und keine Rolle sperren. Nur wenn der Vorsitz es für Personalfälle einschaltet oder der Betrieb ein Modul in `MFA_MODULES` einträgt (beides ausgeliefert aus), MUSS für jeden Zugriff darauf bei jeder Anfrage ein Faktor eingerichtet sein. Die Erst-Einrichtung MUSS zehn gehashte Einmal-Wiederherstellungscodes ausgeben.

#### Scenario: Ohne zweiten Faktor arbeiten
- **WHEN** ein Admin ohne zweiten Faktor sich mit seinem Passwort anmeldet
- **THEN** sind alle Module seiner Rolle offen, und das System empfiehlt den zweiten Faktor

#### Scenario: Geschütztes Modul ohne zweiten Faktor
- **WHEN** ein Produkt ein Modul in `MFA_MODULES` einträgt und eine Benutzer:in mit Zugriff darauf keinen zweiten Faktor eingerichtet hat
- **THEN** werden Anfragen an dieses Modul mit 403 abgelehnt, bis der Faktor eingerichtet ist

#### Scenario: TOTP bei der Anmeldung geprüft
- **WHEN** eine Benutzer:in mit eingerichtetem TOTP ein korrektes Passwort eingibt
- **THEN** wird die Sitzung erst nach einem gültigen TOTP-Code oder Wiederherstellungscode angelegt

#### Scenario: Zugang mit Passkey statt App
- **WHEN** ein Admin als einzigen Faktor einen Passkey hat und sich mit Passwort oder über das Organisations-Konto anmeldet
- **THEN** kommt vor der Sitzung der Schritt mit dem Passkey, und er erfüllt auch die Pflicht für ein Modul in `MFA_MODULES`

#### Scenario: Wiederherstellungscode nur einmal nutzbar
- **WHEN** ein Wiederherstellungscode einmal benutzt wurde
- **THEN** schlägt eine erneute Nutzung fehl
