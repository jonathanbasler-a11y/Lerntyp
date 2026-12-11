import { useEffect, useRef, useState } from 'react';
import { parseQrInhalt } from '../lernausweis-qr';
import { t } from '../text';

/**
 * Liest den QR-Code eines Lernausweises mit der Kamera (jsQR, im Bundle). Ohne Kamera oder Erlaubnis
 * meldet der Scanner `onFehler`, die Eingabe von Code und Alias von Hand bleibt immer möglich.
 */
export function QrScanner({ onGelesen, onAbbruch, onFehler }: { onGelesen: (sitzungscode: string, alias: string) => void; onAbbruch: () => void; onFehler: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [fremd, setFremd] = useState(false);

  useEffect(() => {
    let aktiv = true;
    let strom: MediaStream | null = null;
    let raf = 0;
    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('keine Kamera');
        const [{ default: jsQR }, s] = await Promise.all([import('jsqr'), navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })]);
        if (!aktiv) {
          for (const spur of s.getTracks()) spur.stop();
          return;
        }
        strom = s;
        const v = video.current;
        if (!v) return;
        v.srcObject = s;
        await v.play();
        const leinwand = document.createElement('canvas');
        const ctx = leinwand.getContext('2d', { willReadFrequently: true });
        const schleife = () => {
          if (!aktiv) return;
          if (ctx && v.videoWidth > 0) {
            const breite = Math.min(480, v.videoWidth);
            leinwand.width = breite;
            leinwand.height = Math.round((v.videoHeight / v.videoWidth) * breite);
            ctx.drawImage(v, 0, 0, leinwand.width, leinwand.height);
            const bild = ctx.getImageData(0, 0, leinwand.width, leinwand.height);
            const treffer = jsQR(bild.data, bild.width, bild.height, { inversionAttempts: 'dontInvert' });
            if (treffer) {
              const inhalt = parseQrInhalt(treffer.data);
              if (inhalt) {
                aktiv = false;
                onGelesen(inhalt.sitzungscode, inhalt.alias);
                return;
              }
              setFremd(true);
            }
          }
          raf = requestAnimationFrame(schleife);
        };
        raf = requestAnimationFrame(schleife);
      } catch {
        if (aktiv) onFehler();
      }
    })();
    return () => {
      aktiv = false;
      cancelAnimationFrame(raf);
      if (strom) for (const spur of strom.getTracks()) spur.stop();
    };
    // Die Rückrufe ändern sich bei jedem Rendern; der Scanner soll nicht neu starten.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="scanner" data-testid="scanner">
      <p className="lead">{t('beitritt.scan.titel')}</p>
      <video ref={video} className="scanner-video" muted playsInline />
      {fremd && <p className="hint">{t('beitritt.scan.unbekannt')}</p>}
      <button type="button" className="btn btn-quiet" onClick={onAbbruch} data-testid="scan-abbrechen">
        {t('beitritt.scan.abbrechen')}
      </button>
    </div>
  );
}
