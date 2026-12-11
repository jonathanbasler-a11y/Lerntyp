# apps/api – Lerntyp-API (Phase 3 und 5)

Fastify (TypeScript) mit SQLite (`better-sqlite3`) hinter einer Repository-Schicht (`src/repo.ts`, asynchrone Schnittstelle, damit Postgres später ohne Änderung der Routen möglich bleibt). Spezifikation: `docs/03-architektur.md` §3–§8, §10; Cockpit-Regeln `docs/01-konzept.md` §7.5.

Die API enthält **keine** Namen, **keine** IP-Speicherung in Anwendungsdaten, **keine** ausgehenden Requests. Alle Inhalte (Items, Texte, Wortliste) kommen aus `/data`; der Pflichthinweis stammt aus `data/texte/de.json` (`hinweis.lernbegleitung`).

## Start

```bash
npm run klasse:anlegen -- --name 4a --aliasse 24   # legt Klasse + Aliasse an, zeigt den Zugangscode EINMALIG
npm run dev -w @lerntyp/api                         # Entwicklung (tsx watch)
npm run start -w @lerntyp/api                       # Produktion/Compose
```

`klasse:anlegen` (Optionen `--name`, `--aliasse N` (Standard 24), `--schuljahr`, `--loeschdatum JJJJ-MM-TT`) speichert nur den scrypt-Hash des Codes. Format des Codes: `XXXX-XXXX-XXXX-XXXX` (die ersten vier Zeichen sind die öffentliche Klassen-ID). Aliasse sind `Tier-NN` aus `data/aliasse/tiere.json`.

## Umgebungsvariablen

| Variable | Standard | Bedeutung |
|---|---|---|
| `PORT` / `HOST` | `3000` / `0.0.0.0` | Listener |
| `LERNTYP_DB_PATH` | `./data/lerntyp.sqlite` | SQLite-Datei (`:memory:` für Tests); Ordner wird angelegt |
| `LERNTYP_TOKEN_SECRET` | – | HMAC-Geheimnis für Tokens (≥ 32 Zeichen). **Pflicht bei `NODE_ENV=production`**; sonst flüchtiges Geheimnis |
| `LERNTYP_CORS_ORIGIN` | – | Erlaubte Origin (z. B. `https://app.example`); ohne Wert kein CORS (gleiche Origin) |
| `LERNTYP_DATA_DIR` | `<repo>/data` | Inhalte (JSON) |
| `LERNTYP_TRUST_PROXY` | `0` | `1` hinter Caddy/nginx (korrekte Client-IP fürs Rate-Limit) |
| `LERNTYP_LEHRKRAFT_TOKEN_SEKUNDEN` / `LERNTYP_KIND_TOKEN_SEKUNDEN` | `28800` / `43200` | Lebensdauer der Tokens |
| `LERNTYP_SCHULJAHRESENDE` | – | Standard-`loeschdatum` neuer Klassen (`JJJJ-MM-TT`; Datum zu verifizieren (R0)); `klasse:anlegen --loeschdatum` überschreibt |
| `LERNTYP_BACKUP_DIR` | `<Ordner der DB>/backups` | Verzeichnis der Sicherungen (in Compose eigenes Volume `/backups`) |
| `LERNTYP_BACKUP_TAGE` | `7` | Aufbewahrung der Sicherungen in Tagen |
| `LERNTYP_PLANER` | `1` | `0` schaltet den Tageslauf (Löschjob + Sicherung) im API-Prozess ab; Tests starten ihn nie |
| `LERNTYP_LOG_LEVEL` | `info` (Produktion), sonst `silent` | Fastify-Log-Level; Logs enthalten nie IP-Adressen |
| `LERNTYP_RATE_GLOBAL` / `_ANMELDUNG` / `_BEITRITT` / `_EREIGNISSE` | `3000` / `10` / `30` / `300` | Anfragen pro Minute (global: pro IP – hoch, weil eine Klasse oft eine Schul-IP teilt; Anmeldung: pro IP; Beitritt: pro IP+Alias; Ereignisse: pro IP+Token) |

Migrationen (`migrations/NNN_*.sql`) werden beim Start automatisch angewendet (Tabelle `schema_migrationen`). Das Verzeichnis `migrations/` muss im Container mit ausgeliefert werden.

## Datenlebenszyklus (Phase 5; 03 §10, 04 §7)

Alle Befehle laufen im Verzeichnis des Repos (oder im Container mit `docker compose exec api npm run … -- …`) und lesen `LERNTYP_DB_PATH`. `--klasse` nimmt die interne Bezeichnung (`4a`) oder die Klassen-ID. Ausgaben nennen nie Aliasse.

| Befehl | Wirkung |
|---|---|
| `npm run klasse:anlegen -- --name 4a [--loeschdatum JJJJ-MM-TT]` | Standard für `--loeschdatum` ist `LERNTYP_SCHULJAHRESENDE` |
| `npm run export:forschung -- --klasse 4a --ziel <Ordner> --durch "<Name>"` | Forschungsexport (siehe unten); verweigert ohne einwilligendes Kind und überschreibt keine Dateien |
| `npm run loeschen:faellige [-- --ohne-export]` | Löscht alle Klassen mit `loeschdatum` ≤ heute (UTC). Klassen mit einwilligenden Kindern, deren Daten noch in keinem Export stehen, bleiben stehen (Exit-Code 1). `--ohne-export` löscht trotzdem und vermerkt es im Löschprotokoll |
| `npm run loeschen:klasse -- --klasse 4a [--ohne-export]` | Vorzeitige Löschung einer Klasse, gleiche Export-Sperre |
| `npm run loeschen:kind -- --klasse 4a --alias Fuchs-27` | Widerruf: entfernt ein Kind (ohne Export-Sperre, ein Widerruf muss immer wirken). Gleiches per Lehrkraft-Endpunkt `DELETE /api/teilnehmer/:alias` |
| `npm run backup` | Sicherung jetzt (SQLite-Online-Backup) und Aufräumen nach `LERNTYP_BACKUP_TAGE` |
| `npm run restore -- <sicherung.sqlite> --ja` | Ersetzt die Datenbank durch die Sicherung (vorher prüfen: `integrity_check`). **API vorher stoppen.** Ohne `--ja` passiert nichts |
| `npm run lasttest -- --zugangscode … [--url …]` | Lasttest, siehe unten (nicht in der CI) |

**Löschung** läuft in einer Transaktion über Klasse, Sitzungen, Teilnehmer, Beitritte, Ereignisse und Antworten. Übrig bleiben nur die Protokolltabellen `export_log` und `loesch_log` (Zeitpunkt, ausführende Person bzw. Auslöser, Klassenbezeichnung, Anzahlen; **keine** Aliasse, keine Kinderdaten).

**Export vor Löschung:** Eine Klasse gilt als „Export offen“, wenn einwilligende Kinder Ereignisse haben (oder ihre Einwilligung später gesetzt wurde), die jünger sind als der letzte Eintrag in `export_log`. Dann verweigern Löschjob und `loeschen:klasse`, außer mit `--ohne-export`.

**Tageslauf im API-Prozess** (`src/planer.ts`, nur in `server.ts`, nie in Tests): einmal je UTC-Kalendertag, erster Lauf 30 s nach dem Start. Erst fällige Klassen löschen (nie `--ohne-export`; abgelehnte Klassen stehen im Log), dann Sicherung anlegen und alte entfernen.

**Forschungsexport** schreibt in den Zielordner:

- `forschung_ereignisse.csv`: `forschungs_id, sitzung_art (haupt|folge), sitzung_nr, modul, typ, relative_ms` (ms seit Beginn der Sitzung) und eine Spalte `payload.<feld>` je Payload-Feld (Listen mit `|`). Kein Alias, keine IDs, keine absoluten Zeitstempel, keine IPs; der `seed` wird weggelassen, weil er Exporte verknüpfen würde.
- `forschung_kinder.csv`: je Kind `forschungs_id`, `rotation`, `vorliebe_gruppe` (`vorliebeGruppe` aus `@lerntyp/shared`), `vermutung_v4`, Teilnahme-Kennzeichen (`audio_ok`, `hat_gelernt`, `lernen_abgebrochen`) und die Kennwerte aus `berechneKennwerte` für Sofort- und verzögerten Test.

Die Forschungs-ID ist je Export neu (`crypto.randomUUID`), die Zuordnung zum Alias wird nirgends gespeichert; die Zeilen sind nach Forschungs-ID sortiert, nicht nach Alias. Das Export-Protokoll (`export_log`) hält fest: wer (`--durch`), wann, Klasse, Anzahl Kinder und Ereignisse, SHA-256 beider Dateien.

**Sicherungen:** `lerntyp-JJJJMMTT-HHMMSS.sqlite` in `LERNTYP_BACKUP_DIR` (Rechte 0600), die Frist wird nach dem Dateinamen bemessen. **Gelöschte Daten verschwinden erst nach Ablauf von `LERNTYP_BACKUP_TAGE` (Standard 7 Tage) aus den Sicherungen**; diese Frist gehört in die Datenschutzunterlagen. Nach einem Restore sind bereits gelöschte Daten wieder da: `loeschen:faellige` bzw. die Einzellöschungen danach erneut ausführen. Verschlüsselung der Sicherungen (03 §8) leistet der Host (verschlüsseltes Volume/Speicher), nicht die Anwendung.

**Logs:** Fastify-Logs enthalten nur Methode, Routenmuster, Status und Dauer – keine IP-Adressen, keine Header, keine Query (`?token=`), keine Aliasse im Pfad. Der Caddy-Zugriffslog ist aus (`deploy/Caddyfile`), der Betriebslog kürzt IPs.

**Lasttest** (`scripts/lasttest.ts`, nur Node-`fetch`): 30 Tablets treten bei und senden je ca. 150 Ereignisse in Batches, parallel pollt das Cockpit; Ausgabe p50/p95/max je Endpunkt und Fehler. Gegen eine laufende API starten, am besten mit temporärer Datenbank und hohen Rate-Limits (`LERNTYP_RATE_GLOBAL=100000 LERNTYP_RATE_EREIGNISSE=100000 LERNTYP_RATE_BEITRITT=100000`), weil alle Tablets von einer IP kommen.

## Authentifizierung

- **Lehrkraft:** `POST /api/lehrkraft/anmeldung` mit dem Zugangscode → Bearer-Token (HMAC, kurzlebig). Kein Lehrkraft-Konto.
- **Kind:** `POST /api/beitritt` (Sitzungscode + Alias) → Bearer-Token für diese Sitzung. Ereignisse dürfen für jeden Alias der Klasse gesendet werden (Offline-Queue eines Tablets, auf dem vorher ein anderes Kind war).
- Header `Authorization: Bearer <token>`. Nur für `GET /api/events` ist zusätzlich `?token=` erlaubt (`EventSource` kann keine Header setzen; Logging bleibt aus).
- Fehlt/ungültig: `401`; falsche Rolle: `403`.

## Endpunkte (JSON)

Fehler: `{ "fehler": "<code>", "meldung": "<Text>", "details"?: [...] }`. Jede Lehrkraft-Antwort mit Kinderdaten enthält `"hinweis": "Nur zur Lernbegleitung – nicht für die Grundschulempfehlung oder Kompass 4."`.

| Methode, Pfad | Rolle | Anfrage → Antwort |
|---|---|---|
| `GET /api/health` | – | `{status:"ok", db:"ok", version}` (prüft die Datenbank mit `select 1`); bei Datenbankfehler `503 {status:"fehler", db:"fehler", version}` |
| `POST /api/lehrkraft/anmeldung` | – | `{zugangscode}` → `{token, laeuft_ab_am, klasse:{id,name_intern}}` |
| `POST /api/sitzung` | Lehrkraft | `{art:"haupt"\|"folge", bezug_sitzung_id?}` → `201 {sitzung:{id, stunde, sitzung, freigabe, phasen[], bezug_sitzung, code, erstellt_am, simuliert:false}}`. Folge ohne Bezug nimmt die letzte Hauptstunde |
| `GET /api/sitzungen` | Lehrkraft | `{sitzungen:[…wie oben]}` |
| `POST /api/beitritt` | – (Rate-Limit) | `{sitzungscode, alias}` → `{token, laeuft_ab_am, teilnehmer:{alias,rotation,seed}, sitzung:{id,art,bezug_sitzung_id}, stand, resume:{bestaetigt_bis, luecken[], naechste_seq, ereignisse[]}}`; unbekannt: `404 beitritt_unbekannt` |
| `POST /api/ereignisse` | Kind | `{ereignisse:[EventEnvelope,…]}` (1–200) → `{gespeichert, bereits_vorhanden, gespeichert_ids[], bereits_vorhanden_ids[], bestaetigung:[{sitzung,alias,bestaetigt_bis,luecken[]}]}`. Alles oder nichts: ungültig ⇒ `400` (`ungueltiges_ereignis`/`unbekannter_typ`), nichts gespeichert; fremde Sitzung/Alias ⇒ `403` |
| `GET /api/stand?sitzung=` | beide | `{stunde, sitzung, freigabe, simuliert:false, bezug_sitzung, phasen[], code?}` (`code` nur Lehrkraft; Kind: nur eigene Sitzung) |
| `POST /api/freigabe` | Lehrkraft | `{sitzung, freigabe}` → Stand; löst SSE aus |
| `PATCH /api/teilnehmer/:alias/einwilligung` | Lehrkraft | `{consent_research:boolean}` → `{hinweis, alias, consent_research}` |
| `DELETE /api/teilnehmer/:alias` | Lehrkraft | → `{hinweis, alias, geloescht:true}`; entfernt das Kind samt Beitritten, Ereignissen und Antworten (Widerruf, 04 §7); danach ist der Alias unbekannt (`404 alias_unbekannt`) |
| `GET /api/cockpit/teilnehmer` | Lehrkraft | `{hinweis, teilnehmer:[{alias, consent_research}]}` |
| `GET /api/cockpit/live?sitzung=` | Lehrkraft | `{hinweis, stand, anzahl_klasse, beigetreten, teilnehmer:[{alias, schritt, station?, hilfe, pausiert, ton_problem, letzte_aktivitaet}]}` – nie Ergebnisse |
| `GET /api/cockpit/klassenergebnis?sitzung=` | Lehrkraft | `{hinweis, sitzung, art, mindestgruppe, sichtbar, n_kinder, ergebnis:KlassenErgebnis\|null, vergleich\|null, grund:null\|"noch_nicht_freigegeben"\|"zu_wenige_kinder"}`; unter 5 Kindern kein Wert |
| `GET /api/cockpit/profil/:alias` | Lehrkraft | `{hinweis, alias, profil:{regelversion,karten_ids[],superkraft,fallback}, indikatoren}` – nie Lerndetektive-Ergebnisse |
| `GET /api/events?sitzung=&token=` | beide | SSE, siehe unten |

`sitzung` ist bei Lehrkraft-Routen optional (Standard: jüngste Sitzung der Klasse).

### Bedeutung einzelner Felder

- `schritt`: `art` aus `naechsterSchrittStunde` bzw. `naechsterSchritt` (z. B. `lernen`, `test`, `warten`, `parcours`, `fertig`); bei `parcours` zusätzlich `station`.
- `hilfe`: letztes Ereignis des Kindes in dieser Sitzung ist `hilfe_angefordert` (nächste Aktion des Kindes löscht es). `pausiert`: letztes `pause` hat `aktiv:true`. `ton_problem`: Ton-Check oder Darbietung mit Ton schlug fehl.
- `bestaetigt_bis`: höchste lückenlose `client_seq` (−1, wenn 0 fehlt); `luecken`: fehlende Nummern darunter. Der Client löscht bis dahin bestätigte Queue-Einträge.
- Rotation (`ROT1`–`ROT3`) und Seed werden beim ersten Beitritt vergeben (Zähler pro Sitzung, `rotationFuerBeitritt`) und bleiben danach (auch in Folgestunden) gleich. Das Ereignis `rotation_zugewiesen` sendet der Client selbst.

### SSE `GET /api/events`

`Content-Type: text/event-stream`. Beim Verbinden sofort `event: stand`, danach:

- `event: stand` – `data` = Stand (ohne `code`); an Lehrkraft und Kinder der Sitzung, bei jeder Freigabe.
- `event: live` – `data` = eine Live-Zeile `{alias, schritt, station?, hilfe, pausiert, ton_problem, letzte_aktivitaet}`; **nur Lehrkraft**, nach Beitritt, Ereignis-Upload und Freigabe.
- Kommentar `: ping` alle 20 s; `retry: 3000`.

## Sicherheit

Rate-Limits (siehe Tabelle oben), Sicherheits-Header an jeder Antwort (u. a. `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`), CORS nur für `LERNTYP_CORS_ORIGIN`, Body ≤ 512 KB, Payload je Ereignis ≤ 4 KB, keine ausgehenden Requests. `frontendCsp()` in `src/security.ts` liefert die strikte CSP für die ausgelieferte Web-App (für Caddy/nginx). Die API liefert selbst keine statischen Dateien aus.

## Tests

`npx vitest run apps/api` – Integrationstests mit `fastify.inject` bzw. echtem Listener (SSE), In-Memory- und Temp-Datei-Datenbanken.
