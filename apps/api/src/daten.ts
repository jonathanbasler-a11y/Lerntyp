import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AliasWortlisteSchema,
  KartenDatenSchema,
  LerndetektiveDatenSchema,
  S1DatenSchema,
  S2DatenSchema,
  S3DatenSchema,
  TexteSchema,
  type KartenDaten,
  type LerndetektiveDaten,
  type ParcoursDaten,
} from '@lerntyp/shared';

/** Inhalte aus /data, beim Start gegen die gemeinsamen Schemas geprüft. Kein Text ist im Code hartkodiert. */
export interface Inhalte {
  lerndetektive: LerndetektiveDaten;
  parcours: ParcoursDaten;
  karten: KartenDaten;
  /** Pflichthinweis für jede Lehrkraft-Antwort mit Kinderdaten (01 §7.5). */
  hinweis: string;
  tiere: readonly string[];
}

const lies = (dataDir: string, rel: string): unknown => JSON.parse(readFileSync(join(dataDir, rel), 'utf8'));

export function ladeInhalte(dataDir: string): Inhalte {
  const texte = TexteSchema.parse(lies(dataDir, 'texte/de.json'));
  const hinweis = texte['hinweis.lernbegleitung'];
  if (!hinweis) throw new Error('texte/de.json: Schlüssel hinweis.lernbegleitung fehlt');
  return {
    lerndetektive: LerndetektiveDatenSchema.parse(lies(dataDir, 'lerndetektive/experiment.json')),
    parcours: {
      s1: S1DatenSchema.parse(lies(dataDir, 'parcours/s1-wort-werkstatt.json')),
      s2: S2DatenSchema.parse(lies(dataDir, 'parcours/s2-satz-baukasten.json')),
      s3: S3DatenSchema.parse(lies(dataDir, 'parcours/s3-wuerfel-baumeister.json')),
    },
    karten: KartenDatenSchema.parse(lies(dataDir, 'profil/karten.json')),
    hinweis,
    tiere: AliasWortlisteSchema.parse(lies(dataDir, 'aliasse/tiere.json')).tiere,
  };
}
