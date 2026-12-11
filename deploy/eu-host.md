# Betrieb auf einem EU-Host (Hosting-Stufe 2, Phase 5)

Schritt-für-Schritt-Anleitung, um den Stapel aus `deploy/` (Caddy + API + SQLite) auf einem deutschen/EU-Server zu betreiben. Das Beispiel nennt einen kleinen VPS bei einem deutschen Anbieter (z. B. Hetzner); der Anbieter ist **nur ein Beispiel**, die Auswahl ist offen (`docs/03-architektur.md` §11 Nr. 10).

> **Warnung: Echte Kinderdaten erst nach AVV und Genehmigungen.** Auf diesem Host dürfen erst dann echte Aliasdaten von Kindern (und reale Geräte-IPs) verarbeitet werden, wenn (1) der Auftragsverarbeitungsvertrag unterzeichnet ist, (2) die Genehmigungen und Zustimmungen nach `docs/04-datenschutz-genehmigungen.md` §5 vorliegen und (3) die Punkte in dieser Anleitung, die als „zu verifizieren (R0)“ markiert sind, geklärt sind. Bis dahin nur Testdaten. Diese Anleitung ist keine Rechtsberatung und stellt keine Rechtsaussage als gesichert dar.

Die Anwendung selbst leistet: keine Namen, gehashte Zugangscodes, Tokens, Rate-Limits, CSP, Logs ohne IP, Löschjob, Forschungsexport, tägliche Sicherung (Übersicht: `docs/04` §6.6). **Nicht** die Anwendung, sondern Host und Organisation leisten: Festplattenverschlüsselung, Zugriffsschutz auf den Server, Verschlüsselung der Sicherungen, AVV.

## 1. Server wählen

- Kleiner VPS genügt für eine Klasse (z. B. 2 vCPU, 2–4 GB RAM, 20–40 GB SSD); Lasttest: `apps/api/README.md`.
- **Standort in Deutschland oder der EU** wählen (Rechenzentrum und Backup-Speicher). Der Hoster ist Unterauftragsverarbeiter bzw. Auftragsverarbeiter: Sitz, Serverstandort und Unterauftragsverarbeiter prüfen und den AVV abschließen (Checkliste: `docs/04` §6.5). Ob der Hoster einen eigenen AVV-Mustervertrag anbietet oder ein Muster des Landes zu verwenden ist: zu verifizieren (R0).
- Keine Drittlandübermittlung: weder Hoster-Konzernstruktur noch Zusatzdienste (Monitoring, Backup, DNS) außerhalb der EU nutzen. Rechtliche Bewertung: zu verifizieren (R0).
- Wenn möglich einen Server mit verschlüsseltem Datenträger wählen bzw. die Verschlüsselung des Volumes beim Anbieter aktivieren (Details Abschnitt 8).
- Falls der Schulträger den Server stellt: Zustimmung des Schulträgers einholen (`docs/04` §5, Zeile 7): zu verifizieren (R0).

## 2. Betriebssystem und Zugang absichern

1. Aktuelles LTS-Linux installieren (z. B. Debian oder Ubuntu LTS), danach Updates einspielen:
   ```bash
   apt update && apt upgrade -y
   apt install -y unattended-upgrades ufw
   dpkg-reconfigure -plow unattended-upgrades   # automatische Sicherheitsupdates
   ```
2. **SSH nur mit Schlüsseln:** eigenen Benutzer anlegen, öffentlichen Schlüssel hinterlegen, in `/etc/ssh/sshd_config` `PasswordAuthentication no` und `PermitRootLogin no` setzen, SSH neu starten. Wer Zugang zum Server hat, kann alle Daten lesen: Zugang auf wenige benannte Personen begrenzen und festhalten, wer (`docs/04` §6.6 „Zugriff“; Verpflichtung auf Vertraulichkeit: organisatorisch).
3. **Firewall: nur 80 und 443 von außen** (SSH auf eine feste Quelladresse beschränken, wenn möglich):
   ```bash
   ufw default deny incoming
   ufw default allow outgoing
   ufw allow 80/tcp
   ufw allow 443/tcp
   ufw allow from <eigene-IP> to any port 22 proto tcp   # oder: ufw limit 22/tcp
   ufw enable
   ```
   Der API-Port 3000 ist in Compose nur `expose`d (nicht veröffentlicht) und von außen nicht erreichbar. Zusätzlich die Firewall des Anbieters nutzen, falls vorhanden. Hinweis: Docker umgeht ufw bei veröffentlichten Ports; deshalb veröffentlicht `docker-compose.yml` nur die Ports von `web`.

## 3. DNS

Eine Domain oder Subdomain (z. B. `lerntyp.example.org`) per A-Eintrag (und AAAA) auf die Server-IP zeigen lassen. Caddy holt das Zertifikat erst, wenn der Name auf den Server zeigt und Port 80/443 erreichbar sind. Der DNS-Anbieter sollte ebenfalls in der EU sitzen (Drittland-Frage: zu verifizieren (R0)).

## 4. Docker installieren

Docker Engine und das Compose-Plugin aus der offiziellen Paketquelle für das gewählte Betriebssystem installieren (Anleitung der Docker-Dokumentation), dann prüfen:

```bash
docker --version && docker compose version
```

Repository klonen (oder die Dateien auf den Server kopieren) und ins Verzeichnis `deploy/` wechseln.

## 5. Konfiguration (`deploy/.env`)

```bash
cd deploy
cp .env.example .env
chmod 600 .env
openssl rand -hex 32     # Ausgabe als LERNTYP_TOKEN_SECRET eintragen
```

Die Datei `.env` **nie einchecken** und nicht in Tickets oder Chats kopieren. Die Werte:

| Variable | Wert auf dem EU-Host |
|---|---|
| `LERNTYP_TOKEN_SECRET` | Pflicht, mindestens 32 Zeichen (Ausgabe von `openssl rand -hex 32`). Ändern macht alle ausgegebenen Tokens ungültig (Kinder/Lehrkräfte müssen sich neu anmelden); Daten bleiben unberührt |
| `SITE_ADDRESS` | Die Domain, z. B. `lerntyp.example.org` (nicht `:80`), damit Caddy automatisch HTTPS einrichtet |
| `HTTP_PORT` | `80` (Standard ist `8080`; für das Zertifikat muss Port 80 erreichbar sein) |
| `LERNTYP_SCHULJAHRESENDE` | Standard-Löschdatum neuer Klassen, `JJJJ-MM-TT`. Das Datum ist **zu verifizieren (R0)**; erst eintragen, wenn es feststeht, sonst beim Anlegen jeder Klasse `--loeschdatum` angeben. Die letzten verzögerten Tests aus R3 müssen **vor** diesem Datum abgeschlossen sein |
| `LERNTYP_BACKUP_TAGE` | Aufbewahrung der Sicherungen in Tagen (Standard `7`). Gelöschte Daten verbleiben so lange in den Sicherungen (Abschnitt 9; `docs/04` §7). Den Wert mit dem Datenschutzbeauftragten abstimmen: zu verifizieren (R0) |
| `LERNTYP_LEHRKRAFT_TOKEN_SEKUNDEN` / `LERNTYP_KIND_TOKEN_SEKUNDEN` | optional, Standard 28800 / 43200 |
| `LERNTYP_RATE_ANMELDUNG` / `LERNTYP_RATE_BEITRITT` | optional, Standard 10 / 30 pro Minute |
| `LERNTYP_CORS_ORIGIN` | Im Standardaufbau **nicht setzen**: Web-App und API liegen hinter derselben Origin (Caddy), CORS ist aus. Nur bei getrennten Origins setzen (z. B. `https://app.example.org`); dann muss die Variable zusätzlich in `docker-compose.yml` an den Dienst `api` durchgereicht werden, beim Build `VITE_API_URL` gesetzt und `connect-src` der CSP angepasst werden |

Von Compose fest gesetzt (nicht in `.env`): `NODE_ENV=production`, `LERNTYP_DB_PATH=/data/lerntyp.sqlite`, `LERNTYP_BACKUP_DIR=/backups` (eigenes Volume), `LERNTYP_TRUST_PROXY=1`. Weitere API-Variablen: `apps/api/README.md`.

## 6. Starten

```bash
docker compose up -d --build
docker compose ps                    # api sollte „healthy“ sein
docker compose logs -f web           # TLS-Zertifikat wird beim ersten Start geholt
curl -s https://lerntyp.example.org/api/health    # {"status":"ok","db":"ok",...}
```

**TLS** übernimmt Caddy automatisch (Zertifikat und Erneuerung; Zustand im Volume `caddy_data`, das nicht gelöscht werden darf). Die Sicherheits-Header und die CSP stehen in `deploy/Caddyfile`. Der Caddy-**Zugriffslog ist aus**; der Betriebslog kürzt IP-Adressen. Ob die Zertifikatsausstellung (Let's Encrypt, Anfrage vom Server an die Zertifizierungsstelle) datenschutzrechtlich unproblematisch ist: zu verifizieren (R0).

### Erste Klasse anlegen

```bash
docker compose exec api npm run klasse:anlegen -- --name 4a --aliasse 24 --loeschdatum 2027-07-30
```

(`--loeschdatum` ist ein Platzhalter-Beispiel; das echte Datum ist zu verifizieren (R0).) Der **Zugangscode der Lehrkraft** wird nur **einmal** angezeigt (in der Datenbank steht nur ein Hash). Sicher an die Lehrkraft übergeben, nicht per unverschlüsselter Mail. Die Lehrkraft druckt die Lernausweise im Cockpit; die Zuordnung Alias ↔ Name führt sie nur **auf Papier**.

## 7. Betrieb und Überwachung ohne Drittanbieter

- **Health:** `GET /api/health` prüft die Datenbank (`select 1`); bei Fehler `503`. Der Docker-Healthcheck der API nutzt ihn bereits. Für externe Überwachung genügt ein eigener Cron auf dem Server oder einem zweiten EU-Rechner, z. B. `curl -fsS https://lerntyp.example.org/api/health || <Benachrichtigung>`. Keine Dienste von Drittanbietern einbinden (Invariante „keine Drittanbieter“).
- **Logs:** `docker compose logs api` zeigt Methode, Routenmuster, Status und Dauer, **keine IP-Adressen**, keine Aliasse, keine Tokens. Docker hält die Logs auf dem Host; die Größe mit der Docker-Log-Rotation begrenzen (`/etc/docker/daemon.json`: `"log-driver": "local"` mit `max-size`/`max-file`).
- **Tageslauf in der API:** einmal je UTC-Kalendertag (erster Lauf 30 s nach dem Start) werden fällige Klassen gelöscht (nie ohne Export) und danach eine Sicherung angelegt. Abgelehnte Löschungen stehen im Log („Löschjob: Klasse … NICHT gelöscht“): **dieses Log beobachten**.
- **Speicherplatz** und Updates regelmäßig prüfen.

## 8. Sicherungen

**In der Anwendung:** täglich eine konsistente SQLite-Sicherung (`lerntyp-JJJJMMTT-HHMMSS.sqlite`, Rechte 0600) in das Volume `backups` (`/backups`); Sicherungen älter als `LERNTYP_BACKUP_TAGE` Tage werden entfernt. Manuell: `docker compose exec api npm run backup`. Sicherungen anzeigen:

```bash
docker compose exec api ls -l /backups
```

**Die Anwendung verschlüsselt die Sicherungen nicht** (`docs/03` §8 verlangt Verschlüsselung at rest; das leistet der Host). Empfehlung:

1. **Verschlüsselter Datenträger auf dem Host** (z. B. LUKS auf dem Docker-Datenverzeichnis bzw. verschlüsseltes Volume des Anbieters), damit Datenbank *und* Sicherungen at rest verschlüsselt sind. Bei einem VPS ohne Verschlüsselung dies mit dem Anbieter klären; ob das den TOM-Anforderungen genügt: zu verifizieren (R0).
2. **Offsite-Kopie nur verschlüsselt und nur in der EU:** z. B. nächtlich die jüngste Sicherung mit `age` oder `gpg` verschlüsseln und per `rsync`/SFTP auf einen zweiten EU-Speicher kopieren. Schlüssel getrennt vom Server aufbewahren. **Die Aufbewahrung der Offsite-Kopie darf `LERNTYP_BACKUP_TAGE` nicht überschreiten**, sonst gilt die dokumentierte Löschfrist nicht (`docs/04` §7). Löschtermin und Standort der Offsite-Kopie: zu verifizieren (R0).
3. Snapshots des Hosters (Image-Backups) enthalten ebenfalls alle Daten: entweder nicht aktivieren oder die Aufbewahrung gleich behandeln und im AVV benennen.

### Wiederherstellen

```bash
cd deploy
docker compose stop api                                   # API vorher stoppen
docker compose run --rm api npm run restore -- /backups/lerntyp-20270315-030000.sqlite --ja
docker compose start api
curl -s https://lerntyp.example.org/api/health
```

Der Befehl prüft die Sicherung (`integrity_check`) und ersetzt die Datenbank samt WAL/SHM; ohne `--ja` passiert nichts. **Nach einem Restore sind bereits gelöschte Daten wieder da:** danach `docker compose exec api npm run loeschen:faellige` ausführen und Einzellöschungen (Widerrufe) erneut vornehmen; das Löschprotokoll (`loesch_log`) zeigt, was zuvor gelöscht wurde. Die Wiederherstellung auf dem echten Host einmal vor Beginn von R2 probeweise durchführen und das Ergebnis dokumentieren (Abnahmekriterium P5).

## 9. Updates und Rückfall

```bash
cd <repo> && git fetch && git log --oneline HEAD..origin/main   # Änderungen ansehen
docker compose exec api npm run backup                          # Sicherung vorher
git pull
cd deploy && docker compose up -d --build
curl -s https://lerntyp.example.org/api/health
```

Migrationen werden beim Start automatisch angewendet (Tabelle `schema_migrationen`); sie sind nicht rückwärts umkehrbar. **Rückfall:** vorherigen Git-Stand auschecken (`git checkout <alter-Stand>`), `docker compose up -d --build`; war eine Migration beteiligt, zusätzlich die Datenbank aus der Sicherung vor dem Update wiederherstellen (Abschnitt 8). Das Betriebssystem laufend patchen (automatische Sicherheitsupdates, Neustart bei Kernel-Updates außerhalb der Unterrichtszeit). Updates der Container-Images nur durch bewusstes Neubauen.

## 10. Ende des Schuljahres: Export, Löschung, Papierlisten

Reihenfolge (`docs/03` §10, `docs/04` §7), **nicht vertauschen**:

1. **Letzte verzögerte Tests** (R3) abschließen und bestätigen; erst danach weiter. Das Löschdatum (`loeschdatum`, Standard `LERNTYP_SCHULJAHRESENDE`) muss nach diesen Tests liegen (Datum: zu verifizieren (R0)).
2. **Forschungsexport** durch die berechtigte Person, je Klasse:
   ```bash
   docker compose exec api npm run export:forschung -- --klasse 4a --ziel /tmp/export --durch "<Name der ausführenden Person>"
   docker compose cp api:/tmp/export ./export-4a        # aus dem Container holen
   ```
   Der Export enthält nur Kinder mit `consent_research = true`, Forschungs-IDs statt Aliasse (je Export neu, Zuordnung nirgends gespeichert), keine absoluten Zeitstempel, keinen `seed`. Der Export wird in `export_log` protokolliert (wer, wann, Umfang, SHA-256). Das Ziel danach nur auf den gesicherten Speicher der Partner-PH übertragen (Speicherort und Übertragungsweg: zu verifizieren (R0)); die Kopie im Container löschen (`docker compose exec api rm -r /tmp/export`).
3. **Löschung:** der Tageslauf löscht fällige Klassen am `loeschdatum` automatisch, **aber nur, wenn der Export vorliegt**. Ist ein Export offen, bleibt die Klasse stehen und das Log meldet „NICHT gelöscht“. Manuell: `docker compose exec api npm run loeschen:faellige` (verweigert ohne Export; `--ohne-export` nur bewusst, es wird im Löschprotokoll vermerkt). Vorzeitig: `loeschen:klasse`, `loeschen:kind` oder Lehrkraft-Endpunkt.
4. **Sicherungen:** gelöschte Daten verschwinden nach `LERNTYP_BACKUP_TAGE` Tagen aus den Sicherungen (und aus Offsite-Kopien, Abschnitt 8). Erst danach gelten die Daten auf dem Server als vollständig gelöscht.
5. **Papierlisten Alias ↔ Name** durch die Lehrkräfte vernichten (Organisation der Schule; Nachweis festlegen: zu verifizieren (R0)). Ab dann sind die Forschungsdaten anonym.

**Widerruf nach dem Export:** siehe `docs/04` §7 (Kind auf dem Server löschen, Klasse neu exportieren, vorherige Exportdatei vernichten, protokollieren; rechtliche Angemessenheit: zu verifizieren (R0)).

## 11. Checkliste vor Beginn von R2 (nichts davon ist durch diese Anleitung erledigt)

- [ ] AVV mit dem Hoster unterzeichnet (`docs/04` §6.5): zu verifizieren (R0)
- [ ] Zustimmung des Schulträgers (falls dessen Server oder MDM genutzt wird): zu verifizieren (R0)
- [ ] Löschtermin (Schuljahresende) festgelegt: zu verifizieren (R0)
- [ ] Keine Drittlandübermittlung (Hoster, DNS, Zertifikatsstelle, Offsite-Backup): zu verifizieren (R0)
- [ ] Festplatten-/Volumenverschlüsselung und verschlüsselte Offsite-Sicherung eingerichtet
- [ ] Server gehärtet (SSH-Schlüssel, Firewall 80/443, automatische Updates), Zugriffsberechtigte benannt
- [ ] Restore auf dem Host einmal getestet
- [ ] Netzwerk-Test gegen den gehosteten Live-Build: keine Requests an Dritte
- [ ] Genehmigungen und Einwilligungen nach `docs/04` §5 vorhanden
