import jsQR from 'jsqr';
import { describe, expect, it } from 'vitest';
import { parseQrInhalt, qrInhalt, qrMatrix } from '../src/lernausweis-qr';

/** Zeichnet die Matrix als Graustufenbild (RGBA) mit Rand; `faktor` Pixel je Modul. */
function alsBild(matrix: boolean[][], faktor = 6, rand = 4): { data: Uint8ClampedArray; breite: number } {
  const breite = (matrix.length + rand * 2) * faktor;
  const data = new Uint8ClampedArray(breite * breite * 4).fill(255);
  matrix.forEach((zeile, y) =>
    zeile.forEach((dunkel, x) => {
      if (!dunkel) return;
      for (let dy = 0; dy < faktor; dy++)
        for (let dx = 0; dx < faktor; dx++) {
          const i = (((y + rand) * faktor + dy) * breite + (x + rand) * faktor + dx) * 4;
          data[i] = data[i + 1] = data[i + 2] = 0;
        }
    }),
  );
  return { data, breite };
}

describe('Lernausweis-QR', () => {
  it('Inhalt enthält nur Sitzungscode und Alias und lässt sich zurücklesen', () => {
    const text = qrInhalt('K7M2QX', 'Fuchs-27');
    expect(text).toBe('lerntyp1|K7M2QX|Fuchs-27');
    expect(parseQrInhalt(text)).toEqual({ sitzungscode: 'K7M2QX', alias: 'Fuchs-27' });
  });

  it('lehnt fremde QR-Codes und Namen statt Aliasen ab', () => {
    expect(parseQrInhalt('https://example.org')).toBeNull();
    expect(parseQrInhalt('lerntyp1|K7M2QX|Maria Muster')).toBeNull();
    expect(parseQrInhalt('lerntyp1|K7M2QX|')).toBeNull();
    expect(parseQrInhalt('lerntyp2|K7M2QX|Fuchs-27')).toBeNull();
  });

  it('erzeugter QR-Code wird vom Decoder gelesen (Rundlauf)', () => {
    const text = qrInhalt('K7M2QX', 'Eule-08');
    const { data, breite } = alsBild(qrMatrix(text));
    const treffer = jsQR(data, breite, breite);
    expect(treffer?.data).toBe(text);
    expect(parseQrInhalt(treffer?.data ?? '')).toEqual({ sitzungscode: 'K7M2QX', alias: 'Eule-08' });
  });
});
