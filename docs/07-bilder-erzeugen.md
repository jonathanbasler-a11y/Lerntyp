# 07 – Bilder für die Lerndetektive erzeugen (Anleitung für Windows)

Die 120 Bilder entstehen auf deinem PC mit deinem lokalen ComfyUI (SDXL Base 1.0 auf der GPU, ca. 10 s pro Bild). Die Prompts liegen in `art/lerndetektive-prompts.json`, Stil, negativer Prompt und Modell-Einstellungen in `.art-style.json` (Block `erzeugung`). SDXL Turbo ist ungeeignet: Bei cfg 1.0 wirkt der negative Prompt nicht, und das Motiv folgt kaum dem Prompt (Test vom 27.11.2026: Brücke als Landschaft, Fahrrad als Tandem). Die App zeigt ein echtes Bild, sobald seine ID in `data/lerndetektive/bilder.json` steht; sonst bleibt der Platzhalter. Eine Teillieferung (z. B. 20 Bilder) ist also in Ordnung.

## Einmal vorbereiten
1. **ffmpeg installieren** (für die Umwandlung PNG zu WebP): `winget install ffmpeg`, danach ein **neues** Terminal öffnen. Prüfen mit `ffmpeg -version`.
2. Node.js (Version 22 oder neuer) ist für `npm` nötig; `npm install` im Repo-Ordner ausführen.

## Ablauf
1. **Aktuellen Stand holen:** `git pull`.
2. **ComfyUI starten**, und zwar mit dem Python aus seinem eigenen venv, sonst läuft es nicht auf der GPU (das System-Python hat oft ein torch ohne CUDA):
   `cd C:\Users\Joni\ComfyUI` und dann `.\venv\Scripts\python.exe main.py --lowvram`
   Im Log muss `Device: cuda:0 …` stehen. Das Modell `sd_xl_base_1.0.safetensors` muss in ComfyUI vorhanden sein.
3. **Erste 5 Bilder erzeugen** (im Repo-Ordner): `npm run bilder:erzeugen -- --start 0 --anzahl 5`
   Das geht auch über Claude Code mit dem game-art-pipeline-Skill; Claude nutzt dann dasselbe Skript. Ausgabe: `art/ausgabe/<id>.png`, 1024×1024, feste Seed.
4. **Ansehen und beurteilen.** Passt der Stil? Dann den Rest in **Chargen von 20** erzeugen, z. B. `npm run bilder:erzeugen -- --start 5 --anzahl 20`. Die feste Seed sorgt für einen einheitlichen Look; ändere sie nicht zwischendurch.
5. **Aussortieren:** Jedes Bild mit **Buchstaben, Zahlen, Schriftzeichen oder Pseudo-Schrift** (das Modell malt manchmal buchstabenähnliche Schnörkel) wird verworfen und neu erzeugt, ebenso Bilder mit Personen, unklarem Motiv oder mehreren Objekten. Ein Bild darf das Wort nicht verraten. Auch mehrdeutige Motive neu erzeugen lassen (z. B. Kette: Halskette, nicht Fahrradkette).
   **Neu erzeugen:** zuerst den `prompt` des Items in `art/lerndetektive-prompts.json` schärfen und typische Fehlbilder in `nicht` aufnehmen (der negative Prompt wirkt bei SDXL Base). Dann mehrere Kandidaten erzeugen:
   `npm run bilder:erzeugen -- --ids <id> --ausgabe art/kandidaten --kandidaten 4`
   Das schreibt `art/kandidaten/<id>__<seed>.png` mit Seed, Seed+1, … (Ordner nicht eingecheckt). Den besten Kandidaten nach `art/ausgabe/<id>.png` kopieren und seine Seed als Feld `"seed"` beim Item eintragen (nur wenn sie von der festen Seed abweicht). So bleibt jedes Bild reproduzierbar: `npm run bilder:erzeugen -- --ids <id>` erzeugt danach exakt dasselbe Bild.
   Häufige Fehler und was half: Muster aus vielen Objekten (Obst, Werkzeug) → `seamless pattern, repeating pattern, wallpaper, many` in `nicht`; reine Strichzeichnung → Prompt mit `colorful` beginnen, `line art, coloring page, black and white, sketch` in `nicht`; Szene statt Objekt → `room, interior, landscape` in `nicht`.
   **Hintergrund weiß machen:** `npm run bilder:hintergrund -- art/ausgabe`
   SDXL malt oft einen leicht getönten Hintergrund (grau, beige, hellgrün). Das Skript macht einen einheitlichen Hintergrund, der mit dem Bildrand verbunden ist, rein weiß; Bilder mit Szene am Rand oder schon weißem Hintergrund bleiben unverändert. Es braucht Pillow und numpy (`pip install pillow numpy`) und kann gefahrlos mehrfach laufen. Nach jedem Neu-Erzeugen eines Items erneut ausführen.
6. **Umwandeln** (1024² PNG zu 512² WebP, Dateiname `<id>.webp`):
   `npm run bilder:konvertieren -- art/ausgabe`
   Die PNGs in `art/ausgabe/` sind per `.gitignore` ausgeschlossen und werden nie committet.
7. **Prüfen:** `npm run bilder:pruefen`
   Das Skript prüft Name (= Item-ID), quadratisch und 512×512, meldet fehlende Items und schreibt `data/lerndetektive/bilder.json`.
8. **Ansehen in der App:** `npm run dev`, dann im Browser `http://localhost:5173/?benennen=1` öffnen (Port steht in der Ausgabe von `npm run dev`; mit Basis-Pfad ggf. `/Lerntyp/?benennen=1`).
   Dort siehst du alle 120 Bilder einzeln **ohne Wort**. „Wort zeigen“ blendet das Wort ein, „Weiter“ und „Zurück“ blättern. Das ist zugleich der **Benennungstest** mit deinem Sohn (02 §5.1, 05 L8, 06 §7). Es wird nichts gespeichert.
9. **Committen:** nur
   - `apps/web/public/bilder/*.webp`
   - `data/lerndetektive/bilder.json`

   Dann pushen. `npm run validate:data` prüft, dass jede in `bilder.json` gelistete ID eine Datei hat.

## Einzelne Bilder neu erzeugen
Beispiel: die 15 Bilder aus der Bildprüfung 2026-12 (`docs/research/bildpruefung-2026-12.md`). Die Prompts sind in `art/lerndetektive-prompts.json` schon angepasst; die IDs stehen in `art/neu-erzeugen-2026-12.txt` (nur zum Kopieren, kein Skript liest die Datei).
1. ComfyUI wie oben starten, dann je Bild drei Kandidaten erzeugen:
   `npm run bilder:erzeugen -- --ids bruecke handschuh puppe glocke schaukel tafel wolke brot gurke mond stern krone teller flasche uhr --ausgabe art/kandidaten --kandidaten 3`
   Das schreibt `art/kandidaten/<id>__<seed>.png` (Seed, Seed+1, Seed+2; ohne `--ausgabe` landen sie in `art/ausgabe/`, dann dort aussortieren).
2. Den besten Kandidaten je Bild nach `art/ausgabe/<id>.png` kopieren (umbenennen, ohne `__<seed>`). Wenn die Seed von der festen Seed abweicht, sie als Feld `"seed"` beim Item in `art/lerndetektive-prompts.json` eintragen, damit das Bild reproduzierbar bleibt.
3. `npm run bilder:hintergrund -- art/ausgabe`, dann `npm run bilder:konvertieren -- art/ausgabe`, dann `npm run bilder:pruefen`.
4. Committen: nur `apps/web/public/bilder/*.webp` und `data/lerndetektive/bilder.json` (plus `art/lerndetektive-prompts.json`, falls Seeds ergänzt wurden).

Alternative: In einer lokalen Claude-Code-Sitzung mit dem game-art-pipeline-Skill sagen „Erzeuge die Bilder aus `art/neu-erzeugen-2026-12.txt` mit je 3 Kandidaten und zeige sie mir“; Claude nutzt dasselbe Skript.

## Fremdbilder (Ausnahme für einzelne Items)
Wenn ein Item trotz mehrerer Runden nicht gelingt, darf es ein Fremdbild bekommen. Die Bedingungen stehen in [02](02-lerndetektive-experiment.md) §5.1. Ablauf:
1. Bild mit passender Lizenz suchen (z. B. Openclipart, Pixabay, Wikimedia Commons, OpenMoji). Lizenzseite prüfen; NC und ND scheiden aus.
2. Bild als PNG nach `art/ausgabe/<id>.png` legen (das Umwandlungsskript liest nur PNG). Hintergrund weiß, quadratisch, Gegenstand mittig.
3. Eintrag in `art/bildquellen.json` ergänzen: `id`, `quelle` (Adresse der Bildseite), `urheber`, `lizenz`, `lizenz_url`, `aenderungen` (z. B. „Hintergrund weiß, auf 512×512 skaliert“), `namensnennung_noetig` (true/false).
4. Weiter wie gewohnt mit `bilder:konvertieren` und `bilder:pruefen`.

Bilder mit `namensnennung_noetig: true` werden erst committet, wenn die App die Namensnennung anzeigt.
`bilder:erzeugen` überspringt alle Items aus `art/bildquellen.json`, damit ein Fremdbild nicht versehentlich überschrieben wird. Die heruntergeladene Originaldatei liegt nicht im Repo; sie lässt sich über `quelle` jederzeit neu holen.

## Hinweise
- Nach `git pull` auf einem anderen Rechner genügt `npm run bilder:pruefen`, um `bilder.json` aus den vorhandenen WebP-Dateien neu zu erzeugen.
- Neu erzeugte Bilder überschreiben gleichnamige WebP-Dateien; danach erneut `bilder:pruefen` ausführen.
- ComfyUI nummeriert Dateien (z. B. `kette_00001_.png`); das Umwandlungsskript nimmt je Item die Datei mit der höchsten Nummer.

## Audio (nur zur Orientierung)
Die Sprachausgabe ist vorproduziert (Piper, Stimme „Thorsten“) und wird mit `npm run audio:erzeugen` neu erzeugt, wenn sich Texte ändern. Die Umgebungsvariablen `PIPER_BIN` und `PIPER_MODEL` zeigen auf Piper und das Stimmenmodell (Windows-Beispiel im Kopf von `scripts/audio/erzeugen.py`). Ohne Textänderung ist nichts zu tun. `npm run validate:data` meldet veraltetes Audio.
