import { blockAnzeige, pruefeS2, satzText, type S2Aufgabe, type S2Daten } from '@lerntyp/shared';
import { useRef, useState } from 'react';
import { SatzBlock } from '../../../components/SatzBlock';
import { useReaktionszeit } from '../../../lerndetektive/hooks';
import { t } from '../../../text';
import type { AntwortDaten } from './S1';

type Bloecke = S2Aufgabe['bloecke'];

/** Eine Reihe Blöcke in der Reihenfolge `reihenfolge`; der erste Block beginnt den Satz (Großbuchstabe). */
function Reihe({ bloecke, reihenfolge, testId }: { bloecke: Bloecke; reihenfolge: readonly number[]; testId?: string }) {
  return (
    <div className="satz-reihe" data-testid={testId}>
      {reihenfolge.map((i, pos) => {
        const b = bloecke[i]!;
        return <SatzBlock key={i} art={b.art} text={blockAnzeige(b.text, b.immer_gross, pos === 0)} />;
      })}
    </div>
  );
}

/**
 * S2 Satz-Baukasten (Umstellprobe): Blöcke in der Reihenfolge antippen oder in das Baufeld ziehen.
 * Tippen bleibt voll gültig; Ziehen (Pointer-Events, ohne Bibliothek) setzt den Block ans Ende der Reihe.
 * „Zurück“ nimmt den letzten Block weg.
 */
export function S2Aufgabe({ aufgabe, anzeige, onAntwort }: { aufgabe: S2Aufgabe; anzeige: S2Daten['anzeige']; onAntwort: (a: AntwortDaten) => void }) {
  const rt = useReaktionszeit();
  const [reihenfolge, setReihenfolge] = useState<number[]>([]);
  const fertig = reihenfolge.length === aufgabe.bloecke.length;
  const texte = aufgabe.bloecke.map((b) => b.text);
  const bauRef = useRef<HTMLDivElement>(null);
  const start = useRef<{ i: number; x: number; y: number; aktiv: boolean } | null>(null);
  const klickUnterdruecken = useRef(false);
  const [zieher, setZieher] = useState<{ i: number; x: number; y: number; ueber: boolean } | null>(null);

  const imBaufeld = (x: number, y: number) => {
    const r = bauRef.current?.getBoundingClientRect();
    return !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  };
  const setze = (i: number) => setReihenfolge((alt) => (alt.includes(i) ? alt : [...alt, i]));
  const ziehen = (i: number): React.ButtonHTMLAttributes<HTMLButtonElement> => ({
    onPointerDown: (e) => {
      if (e.button !== 0 || reihenfolge.includes(i)) return;
      start.current = { i, x: e.clientX, y: e.clientY, aktiv: false };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e) => {
      const s = start.current;
      if (!s) return;
      if (!s.aktiv && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) s.aktiv = true;
      if (s.aktiv) setZieher({ i, x: e.clientX, y: e.clientY, ueber: imBaufeld(e.clientX, e.clientY) });
    },
    onPointerUp: (e) => {
      const s = start.current;
      start.current = null;
      if (!s?.aktiv) return;
      // Nach einem Zug folgt ein Click auf dem Block: den nicht als Tippen werten.
      klickUnterdruecken.current = true;
      setTimeout(() => (klickUnterdruecken.current = false), 0);
      setZieher(null);
      if (imBaufeld(e.clientX, e.clientY)) setze(i);
    },
    onPointerCancel: () => {
      start.current = null;
      setZieher(null);
    },
  });
  return (
    <>
      <p className="hint">{t('parcours.s2.bloecke')}</p>
      <div className="satz-reihe" data-testid="s2-vorrat">
        {aufgabe.bloecke.map((b, i) => (
          <SatzBlock
            key={i}
            art={b.art}
            text={blockAnzeige(b.text, b.immer_gross, false)}
            testId={`s2-block-${i}`}
            disabled={reihenfolge.includes(i)}
            onClick={() => {
              if (klickUnterdruecken.current) return;
              setze(i);
            }}
            zieh={ziehen(i)}
          />
        ))}
      </div>
      <h2>{t('parcours.s2.dein_satz')}</h2>
      <div className={`satz-bau${zieher?.ueber ? ' satz-bau-ueber' : ''}`} data-testid="s2-bau" ref={bauRef}>
        {reihenfolge.length === 0 ? <p className="hint">{t('parcours.s2.leer')}</p> : <Reihe bloecke={aufgabe.bloecke} reihenfolge={reihenfolge} testId="s2-gebaut" />}
        {fertig && (
          <p className="lead satz-text" data-testid="s2-satz">
            {satzText(texte, reihenfolge, anzeige)}
          </p>
        )}
      </div>
      {zieher && (
        <div className="satz-zieher" style={{ left: zieher.x, top: zieher.y }} aria-hidden="true">
          <SatzBlock art={aufgabe.bloecke[zieher.i]!.art} text={blockAnzeige(aufgabe.bloecke[zieher.i]!.text, aufgabe.bloecke[zieher.i]!.immer_gross, false)} />
        </div>
      )}
      <div className="row">
        <button type="button" className="btn btn-quiet" disabled={reihenfolge.length === 0} data-testid="s2-zurueck" onClick={() => setReihenfolge((alt) => alt.slice(0, -1))}>
          {t('parcours.s2.rueckgaengig')}
        </button>
        <button type="button" className="btn btn-quiet" disabled={reihenfolge.length === 0} data-testid="s2-neu" onClick={() => setReihenfolge([])}>
          {t('parcours.s2.zuruecksetzen')}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!fertig}
          data-testid="antwort-pruefen"
          onClick={() => onAntwort({ antwort: reihenfolge.join(','), korrekt: pruefeS2(aufgabe, reihenfolge).korrekt, rt_ms: rt() })}
        >
          {t('parcours.ueben.pruefen')}
        </button>
      </div>
    </>
  );
}

export function S2Muster({ muster, anzeige }: { muster: S2Daten['musterbeispiel']; anzeige: S2Daten['anzeige'] }) {
  const neu = muster.erlaubte_reihenfolgen.find((r) => r[0] !== 0) ?? muster.erlaubte_reihenfolgen[0]!;
  const original = muster.bloecke.map((_, i) => i);
  const texte = muster.bloecke.map((b) => b.text);
  return (
    <>
      <Reihe bloecke={muster.bloecke} reihenfolge={original} />
      <p className="satz-text">{satzText(texte, original, anzeige)}</p>
      <Reihe bloecke={muster.bloecke} reihenfolge={neu} />
      <p className="satz-text">{satzText(texte, neu, anzeige)}</p>
      <p>{muster.erklaerung}</p>
    </>
  );
}
