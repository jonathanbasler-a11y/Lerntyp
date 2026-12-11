-- Datenmodell nach docs/03-architektur.md §4.1–4.5. Keine Namen, keine Geburtsdaten, keine Geräte-IDs.

CREATE TABLE klasse (
  id TEXT PRIMARY KEY,
  -- Optionale, nicht personenbezogene Bezeichnung wie „4a“.
  name_intern TEXT,
  -- Nur der Hash des Lehrkraft-Zugangscodes (scrypt); der Klartext wird nie gespeichert.
  zugangscode_hash TEXT NOT NULL,
  schuljahr TEXT,
  loeschdatum TEXT,
  erstellt_am TEXT NOT NULL
);

CREATE TABLE sitzung (
  id TEXT PRIMARY KEY,
  klasse_id TEXT NOT NULL REFERENCES klasse (id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  art TEXT NOT NULL CHECK (art IN ('haupt', 'folge')),
  bezug_sitzung_id TEXT REFERENCES sitzung (id) ON DELETE CASCADE,
  freigabe TEXT NOT NULL,
  -- Beitrittszähler dieser Sitzung (02 §5.3): bestimmt die Rotation neuer Teilnehmer.
  join_zaehler INTEGER NOT NULL DEFAULT 0,
  erstellt_am TEXT NOT NULL,
  CHECK ((art = 'folge') = (bezug_sitzung_id IS NOT NULL))
);
CREATE INDEX sitzung_klasse ON sitzung (klasse_id);

CREATE TABLE teilnehmer (
  id TEXT PRIMARY KEY,
  klasse_id TEXT NOT NULL REFERENCES klasse (id) ON DELETE CASCADE,
  alias TEXT NOT NULL,
  -- Rotation und Seed werden beim ersten Beitritt vergeben und bleiben für alle Sitzungen der Klasse gleich.
  rotation TEXT CHECK (rotation IN ('ROT1', 'ROT2', 'ROT3')),
  seed INTEGER,
  consent_research INTEGER NOT NULL DEFAULT 0 CHECK (consent_research IN (0, 1)),
  consent_gesetzt_am TEXT,
  erstellt_am TEXT NOT NULL,
  UNIQUE (klasse_id, alias)
);

CREATE TABLE beitritt (
  sitzung_id TEXT NOT NULL REFERENCES sitzung (id) ON DELETE CASCADE,
  teilnehmer_id TEXT NOT NULL REFERENCES teilnehmer (id) ON DELETE CASCADE,
  beigetreten_am TEXT NOT NULL,
  PRIMARY KEY (sitzung_id, teilnehmer_id)
);

CREATE TABLE ereignis (
  id TEXT PRIMARY KEY,
  sitzung_id TEXT NOT NULL REFERENCES sitzung (id) ON DELETE CASCADE,
  teilnehmer_alias TEXT NOT NULL,
  modul TEXT NOT NULL CHECK (modul IN ('start', 'lerndetektive', 'parcours', 'profil')),
  typ TEXT NOT NULL,
  zeitstempel TEXT NOT NULL,
  client_seq INTEGER NOT NULL CHECK (client_seq >= 0),
  payload TEXT NOT NULL,
  empfangen_am TEXT NOT NULL,
  UNIQUE (sitzung_id, teilnehmer_alias, client_seq)
);
CREATE INDEX ereignis_alias ON ereignis (sitzung_id, teilnehmer_alias);

-- Abgeleitete Sicht auf Antwort-Ereignisse (03 §4.5); das Ereignis bleibt die Wahrheit.
CREATE TABLE antwort (
  id TEXT PRIMARY KEY,
  ereignis_id TEXT NOT NULL UNIQUE REFERENCES ereignis (id) ON DELETE CASCADE,
  sitzung_id TEXT NOT NULL REFERENCES sitzung (id) ON DELETE CASCADE,
  teilnehmer_alias TEXT NOT NULL,
  modul TEXT NOT NULL,
  item_id TEXT NOT NULL,
  bedingung TEXT CHECK (bedingung IN ('wort', 'bild', 'bild_wort')),
  test TEXT CHECK (test IN ('sofort', 'verzoegert')),
  korrekt INTEGER CHECK (korrekt IN (0, 1)),
  rt_ms INTEGER NOT NULL,
  versuch INTEGER NOT NULL
);
CREATE INDEX antwort_alias ON antwort (sitzung_id, teilnehmer_alias);
