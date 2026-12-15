import { berechneProfil, STRATEGIEN } from '@lerntyp/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import de from '@data/texte/de.json';
import { createMockClient, demoEreignisse, setzeDemoZurueck } from '../src/api/mock';
import { simParameter } from '../src/demo/simulation';
import { kartenDaten } from '../src/parcours/daten';
import { gespeichertesProfil } from '../src/parcours/profil';
import { Superkraft } from '../src/screens/kind/Superkraft';
import { PHASEN_STUNDE } from '@lerntyp/shared';

const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, "'");
const dt = de as Record<string, string>;

describe('Folgestunde: Superkraft-Frage', () => {
  beforeEach(() => setzeDemoZurueck());

  it('nennt die echte Superkraft des Kindes, für jede der sechs Strategien', () => {
    for (const s of STRATEGIEN) {
      const html = text(renderToStaticMarkup(<Superkraft superkraft={s} onAntwort={() => undefined} />));
      expect(html).toContain(dt['kind.superkraft.frage_profil']!.replace('{name}', dt[`strategie.${s}`]!));
      expect(html).not.toContain(dt['kind.superkraft.frage']!);
    }
  });

  it('fällt nur ohne Profil auf die feste Frage („Doppelt merken“) zurück', () => {
    const html = text(renderToStaticMarkup(<Superkraft superkraft={null} onAntwort={() => undefined} />));
    expect(html).toContain(dt['kind.superkraft.frage']!);
    expect(html).not.toContain('Hast du diese Woche deine Lern-Superkraft');
  });

  it('die gespeicherte Superkraft jedes Kindes stammt aus berechneProfil über seine Hauptstunden-Ereignisse', async () => {
    const c = createMockClient();
    for (const p of PHASEN_STUNDE.slice(1, PHASEN_STUNDE.indexOf('profil') + 1)) await c.setFreigabe(p);
    const alle = demoEreignisse();
    const verschieden = new Set<string>();
    for (const alias of simParameter.kinder) {
      const eigene = alle.filter((e) => e.teilnehmer_alias === alias);
      const gespeichert = gespeichertesProfil(eigene);
      expect(gespeichert, alias).not.toBeNull();
      const vorProfil = eigene.slice(0, eigene.findIndex((e) => e.typ === 'profil_angezeigt'));
      expect(gespeichert!.superkraft, alias).toBe(berechneProfil(vorProfil, kartenDaten).superkraft);
      verschieden.add(gespeichert!.superkraft);
    }
    expect(verschieden.size).toBeGreaterThan(1);
  });
});
