-- Datenlebenszyklus (03 §10, 04 §7): Protokolle für Forschungsexport und Löschung.
-- Beide Tabellen enthalten keine Aliasse, keine Namen und keine Kind-Daten; sie bleiben nach der Löschung einer Klasse bestehen
-- (Nachweis „wer hat wann was exportiert/gelöscht“). Absichtlich ohne Fremdschlüssel auf klasse.

CREATE TABLE export_log (
  id TEXT PRIMARY KEY,
  -- Wer den Export ausgeführt hat (CLI-Parameter --durch).
  durch TEXT NOT NULL,
  zeitpunkt TEXT NOT NULL,
  klasse_id TEXT NOT NULL,
  klasse_bezeichnung TEXT,
  anzahl_kinder INTEGER NOT NULL,
  anzahl_ereignisse INTEGER NOT NULL,
  -- JSON: [{ "datei": "...", "sha256": "..." }]
  dateien TEXT NOT NULL
);
CREATE INDEX export_log_klasse ON export_log (klasse_id, zeitpunkt);

CREATE TABLE loesch_log (
  id TEXT PRIMARY KEY,
  zeitpunkt TEXT NOT NULL,
  art TEXT NOT NULL CHECK (art IN ('klasse', 'kind')),
  klasse_id TEXT NOT NULL,
  klasse_bezeichnung TEXT,
  -- Auslöser: automatischer Job, CLI oder Lehrkraft-Endpunkt.
  ausgeloest_durch TEXT NOT NULL CHECK (ausgeloest_durch IN ('job', 'cli', 'lehrkraft')),
  -- 1, wenn die Sperre „Export vor Löschung“ mit --ohne-export übergangen wurde.
  ohne_export INTEGER NOT NULL DEFAULT 0 CHECK (ohne_export IN (0, 1)),
  anzahl_kinder INTEGER NOT NULL,
  anzahl_ereignisse INTEGER NOT NULL
);

CREATE INDEX klasse_loeschdatum ON klasse (loeschdatum);
