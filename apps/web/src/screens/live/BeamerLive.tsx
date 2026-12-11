import { useEffect, useState } from 'react';
import type { KlassenergebnisAntwort, LiveClient, SitzungInfo } from '../../api/live';
import { BalkenDiagramm } from '../../components/BalkenDiagramm';
import { alleGruppen, nachVermutungGruppen, vergleichGruppen } from '../../lerndetektive/diagramm';
import { fuelle, t } from '../../text';

/** Beamer-Ansicht im Live-Modus (02 §7): Aggregat vom Server, Mindestgruppe wird dort erzwungen. */
export function BeamerLive({ client, sitzung, onHinweis }: { client: LiveClient; sitzung: SitzungInfo; onHinweis: (h: string) => void }) {
  const [erg, setErg] = useState<KlassenergebnisAntwort | null>(null);
  const [nachVermutung, setNachVermutung] = useState(false);
  const [fehler, setFehler] = useState(false);

  // Neu laden bei jeder Freigabe und, gebündelt, wenn Kinder neue Antworten schicken.
  useEffect(() => {
    let aktiv = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const laden = async () => {
      try {
        const r = await client.klassenergebnis();
        if (!aktiv) return;
        setErg(r);
        onHinweis(r.hinweis);
        setFehler(false);
      } catch {
        if (aktiv) setFehler(true);
      }
    };
    void laden();
    const weg = client.abonniereLive(() => {
      timer ??= setTimeout(() => {
        timer = null;
        void laden();
      }, 1500);
    });
    return () => {
      aktiv = false;
      weg();
      if (timer) clearTimeout(timer);
    };
  }, [client, sitzung.freigabe, onHinweis]);

  const folge = sitzung.stunde === 'folge';
  const geteilt = erg?.ergebnis ? nachVermutungGruppen(erg.ergebnis) : null;

  return (
    <div data-testid="beamer">
      {fehler && (
        <p className="hint fehler" role="alert">
          {t('cockpit.live.fehler')}
        </p>
      )}
      {erg && !erg.sichtbar && <p className="lead">{t(folge ? 'beamer.noch_nicht_folge' : 'beamer.noch_nicht')}</p>}
      {erg?.sichtbar && erg.grund === 'zu_wenige_kinder' && (
        <p className="lead" data-testid="vergleich-zu-klein">
          {fuelle(t('beamer.zu_klein'), { n: erg.mindestgruppe })}
        </p>
      )}
      {erg?.sichtbar && erg.ergebnis && !folge && (
        <>
          <h2>{t('beamer.titel')}</h2>
          <BalkenDiagramm testId="diagramm-alle" titel={t(nachVermutung && geteilt ? 'beamer.titel_vermutung' : 'beamer.titel')} gruppen={nachVermutung && geteilt ? geteilt : alleGruppen(erg.ergebnis)} />
          <p className="hint">{fuelle(t('beamer.anzahl'), { n: erg.ergebnis.alle.n })}</p>
          {geteilt && (
            <button type="button" className="btn btn-secondary" aria-pressed={nachVermutung} onClick={() => setNachVermutung((v) => !v)} data-testid="toggle-vermutung">
              {t(nachVermutung ? 'beamer.toggle_alle' : 'beamer.toggle_vermutung')}
            </button>
          )}
        </>
      )}
      {erg?.sichtbar && erg.ergebnis && folge && (
        <>
          <h2>{t('beamer.vergleich_titel')}</h2>
          {erg.vergleich ? (
            <>
              <BalkenDiagramm testId="diagramm-vergleich" titel={t('beamer.vergleich_titel')} gruppen={vergleichGruppen(erg.vergleich)} />
              <p className="hint">{fuelle(t('beamer.anzahl'), { n: erg.vergleich.n })}</p>
            </>
          ) : (
            <p className="lead" data-testid="vergleich-zu-klein">
              {fuelle(t('beamer.zu_klein'), { n: erg.mindestgruppe })}
            </p>
          )}
        </>
      )}
    </div>
  );
}
