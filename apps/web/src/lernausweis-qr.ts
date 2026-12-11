import * as QRCode from 'qrcode';

/** Inhalt des Lernausweis-QR-Codes: nur Sitzungscode und Alias, nie ein Name (03 §6.3). */
const PRAEFIX = 'lerntyp1';
const MUSTER = new RegExp(`^${PRAEFIX}\\|([A-Za-z0-9-]{3,32})\\|([A-ZÄÖÜ][a-zäöüß]+-\\d{2})$`);

export function qrInhalt(sitzungscode: string, alias: string): string {
  return `${PRAEFIX}|${sitzungscode}|${alias}`;
}

export function parseQrInhalt(text: string): { sitzungscode: string; alias: string } | null {
  const m = MUSTER.exec(text.trim());
  return m?.[1] && m[2] ? { sitzungscode: m[1], alias: m[2] } : null;
}

/** QR-Matrix (true = dunkles Modul) für `text`; Fehlerkorrektur M, ohne Außenrand. */
export function qrMatrix(text: string): boolean[][] {
  const q = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = q.modules.size;
  const zeilen: boolean[][] = [];
  for (let y = 0; y < n; y++) {
    const zeile: boolean[] = [];
    for (let x = 0; x < n; x++) zeile.push(q.modules.get(y, x) === 1);
    zeilen.push(zeile);
  }
  return zeilen;
}

/** SVG-Pfad (ein Rechteck je dunklem Modul) für die Matrix. */
export function qrPfad(matrix: readonly (readonly boolean[])[], rand = 0): string {
  const teile: string[] = [];
  matrix.forEach((zeile, y) =>
    zeile.forEach((dunkel, x) => {
      if (dunkel) teile.push(`M${x + rand} ${y + rand}h1v1h-1z`);
    }),
  );
  return teile.join('');
}
