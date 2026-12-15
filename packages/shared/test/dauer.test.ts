import { describe, expect, it } from 'vitest';
import { dauerJeTeil, type EventEnvelope } from '../src';

let n = 0;
const ev = (modul: EventEnvelope['modul'], typ: string, sek: number, payload: Record<string, unknown> = {}, sitzung = 'haupt'): EventEnvelope => ({
  id: `e${n++}`,
  sitzung,
  teilnehmer_alias: 'Fuchs-27',
  modul,
  typ,
  zeitstempel: new Date(Date.UTC(2026, 11, 15, 8, 0, 0) + sek * 1000).toISOString(),
  client_seq: n,
  payload,
});

describe('dauerJeTeil', () => {
  it('ohne Ereignisse: leer', () => {
    expect(dauerJeTeil([])).toEqual([]);
  });

  it('rechnet je Teil erster bis letzter Zeitstempel, rundet auf ganze Minuten und lässt leere Teile weg', () => {
    const e = [
      ev('start', 'beitritt', 0),
      ev('lerndetektive', 'audio_check', 5),
      ev('lerndetektive', 'phase_abgeschlossen', 5 + 600), // 10 Minuten
      ev('parcours', 'ziel_gesetzt', 700, { station: 's1' }),
      ev('parcours', 'hilfreich_gewaehlt', 700 + 89, { station: 's1' }), // 89 s -> 1 Minute
      ev('parcours', 'ziel_gesetzt', 900, { station: 's2' }),
      ev('parcours', 'hilfreich_gewaehlt', 900 + 59, { station: 's2' }), // unter 1 Minute
      ev('profil', 'profil_angezeigt', 1000),
      ev('profil', 'profil_passt', 1090), // 90 s -> 2 Minuten
    ];
    expect(dauerJeTeil(e)).toEqual([
      { teil: 'lerndetektive', minuten: 10 },
      { teil: 's1', minuten: 1 },
      { teil: 's2', minuten: 0 },
      { teil: 'profil', minuten: 2 },
    ]);
  });

  it('spätere Sitzung zählt als Folgestunde; ein einzelnes Ereignis ergibt „unter 1 Minute“', () => {
    const e = [
      ev('lerndetektive', 'audio_check', 0),
      ev('lerndetektive', 'audio_check', 120, {}, 'folge'),
      ev('profil', 'superkraft_ausprobiert', 420, {}, 'folge'),
    ];
    expect(dauerJeTeil(e)).toEqual([
      { teil: 'lerndetektive', minuten: 0 },
      { teil: 'folgestunde', minuten: 5 },
    ]);
  });
});
