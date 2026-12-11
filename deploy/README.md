# deploy/ – Lerntyp mit Server (Phase 3)

Docker Compose mit zwei Diensten:

- **web**: Caddy liefert die gebaute Web-App (Live-Build) aus und leitet `/api` an die API weiter (gleiche Origin, kein CORS). CSP und Sicherheits-Header stehen in `Caddyfile` (die CSP entspricht `frontendCsp()` aus `apps/api/src/security.ts`; `scripts/deploy.test.ts` prüft das).
- **api**: Node 22, Fastify, SQLite. Die Datenbank liegt im Volume `data` (`/data/lerntyp.sqlite`), Migrationen werden beim Start angewendet.

## Wichtig vor echten Kindern

Diese Anordnung läuft lokal oder auf einem eigenen Rechner zum Ausprobieren. **Echte Kinderdaten (auch reale Geräte-IPs) nur auf einem EU-Host mit Auftragsverarbeitungsvertrag (AVV)**, das ist Hosting-Stufe 2 (`docs/03-architektur.md` §7, Phase P5). Bis dahin nur mit Testdaten arbeiten. Rechtliche Punkte, die in den Docs „zu verifizieren (R0)“ heißen, sind damit nicht geklärt.

## Lokal starten

```bash
cd deploy
cp .env.example .env
# LERNTYP_TOKEN_SECRET in .env eintragen, mindestens 32 Zeichen:  openssl rand -hex 32
docker compose up -d --build
```

Die App läuft danach auf <http://localhost:8080> (Port über `HTTP_PORT`).

### Erste Klasse anlegen

```bash
docker compose exec api npm run klasse:anlegen -- --name 4a --aliasse 24
```

Der Befehl zeigt den **Zugangscode der Lehrkraft** (`XXXX-XXXX-XXXX-XXXX`) **einmalig** an; in der Datenbank steht nur ein Hash. Optionen: `--schuljahr`, `--loeschdatum JJJJ-MM-TT`. Die Lehrkraft meldet sich im Cockpit damit an, startet eine Hauptstunde und druckt unter „Klasse und Ausweise“ die Lernausweise (Alias, Tiersymbol, QR-Code mit Stundencode und Alias).

### Anhalten, Logs, Aufräumen

```bash
docker compose logs -f api
docker compose down          # Daten bleiben im Volume
docker compose down -v       # löscht auch die Datenbank
```

## Umgebungsvariablen (`deploy/.env`)

| Variable | Standard | Bedeutung |
|---|---|---|
| `LERNTYP_TOKEN_SECRET` | – (Pflicht) | HMAC-Geheimnis für Tokens, mindestens 32 Zeichen |
| `SITE_ADDRESS` | `:80` | Adresse für Caddy; mit Domain holt Caddy automatisch ein TLS-Zertifikat |
| `HTTP_PORT` | `8080` | Host-Port für HTTP |
| `LERNTYP_LEHRKRAFT_TOKEN_SEKUNDEN` / `LERNTYP_KIND_TOKEN_SEKUNDEN` | `28800` / `43200` | Lebensdauer der Tokens |
| `LERNTYP_RATE_ANMELDUNG` / `LERNTYP_RATE_BEITRITT` | `10` / `30` | Anfragen pro Minute (Anmeldung pro IP; Beitritt pro IP und Alias) |

Weitere API-Variablen: `apps/api/README.md`. Die API-Adresse der Web-App ist standardmäßig dieselbe Origin; für eine andere Origin beim Build `VITE_API_URL` setzen (Build-Argument `VITE_API_URL` in `Dockerfile.web`, dazu `LERNTYP_CORS_ORIGIN` an der API und die CSP `connect-src` anpassen).

## Backup

Das Volume `data` enthält die SQLite-Datei. Sicherung: Dienste anhalten (`docker compose stop`) und das Volume kopieren, z. B. `docker run --rm -v deploy_data:/d -v "$PWD":/b alpine tar czf /b/data.tgz -C /d .` (Volume-Name je nach Projektname).

## Kamera und QR-Scan

Der QR-Scan der Lernausweise braucht eine sichere Origin (HTTPS oder `localhost`). Ohne Kamera geben Kinder Code und Alias von Hand ein. Caddy erlaubt die Kamera nur für die eigene Origin (`Permissions-Policy`).

## CI

Der Job `compose` in `.github/workflows/ci.yml` baut den Stapel, startet ihn und prüft Health, ausgelieferte App, CSP-Header, Anlegen einer Klasse und die Lehrkraft-Anmeldung.
