import { useMemo } from 'react';
import { qrMatrix, qrPfad } from '../lernausweis-qr';

const RAND = 4;

/** QR-Code als SVG (ohne Netz, ohne Bild-Datei); `beschriftung` ist das Label für Screenreader. */
export function QrCode({ inhalt, beschriftung, groesse = 180 }: { inhalt: string; beschriftung: string; groesse?: number }) {
  const matrix = useMemo(() => qrMatrix(inhalt), [inhalt]);
  const n = matrix.length + RAND * 2;
  return (
    <svg viewBox={`0 0 ${n} ${n}`} width={groesse} height={groesse} role="img" aria-label={beschriftung} shapeRendering="crispEdges" data-testid="qr-code" data-qr={inhalt}>
      <rect width={n} height={n} fill="#fff" />
      <path d={qrPfad(matrix, RAND)} fill="#000" />
    </svg>
  );
}
