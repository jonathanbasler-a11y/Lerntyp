import { useEffect, useState } from 'react';
import type { LiveClient, LiveZeile, SitzungInfo } from '../../api/live';
import { phaseLabel } from '../../components/DemoSteuerung';
import { fuelle, hatText, t } from '../../text';
import { Leitfaden } from '../cockpit/Leitfaden';
import { nachAlias } from './hilfen';

/** Statuswort einer Live-Zeile: nur Schrittart, nie ein Ergebnis. */
function statusText(z: LiveZeile): string {
  const key = `status.${z.schritt}`;
  return t(hatText(key) ? key : 'status.unbekannt');
}

/** Phasen freigeben (synchron über API und Live-Kanal) und Live-Fortschritt je Alias, nur auf dem Lehrkraftgerät. */
export function SteuernLive({ client, sitzung, verbunden, onHinweis }: { client: LiveClient; sitzung: SitzungInfo; verbunden: boolean; onHinweis: (h: string) => void }) {
  const [zeilen, setZeilen] = useState<ReadonlyMap<string, LiveZeile>>(new Map());
  const [anzahlKlasse, setAnzahlKlasse] = useState(0);
  const [fehler, setFehler] = useState(false);
  const [beschaeftigt, setBeschaeftigt] = useState(false);

  // Neu laden beim Öffnen und jedes Mal, wenn der Live-Kanal (wieder) steht: so geht nach einem Funkloch nichts verloren.
  useEffect(() => {
    let aktiv = true;
    void (async () => {
      try {
        const r = await client.cockpitLive();
        if (!aktiv) return;
        setZeilen(new Map(r.teilnehmer.map((z) => [z.alias, z])));
        setAnzahlKlasse(r.anzahl_klasse);
        onHinweis(r.hinweis);
        setFehler(false);
      } catch {
        if (aktiv) setFehler(true);
      }
    })();
    return () => {
      aktiv = false;
    };
  }, [client, verbunden, onHinweis]);
  useEffect(() => client.abonniereLive((z) => setZeilen((alt) => new Map(alt).set(z.alias, z))), [client]);

  const phasen = sitzung.phasen;
  const index = phasen.indexOf(sitzung.freigabe);
  const naechste = phasen[index + 1];
  const liste = [...zeilen.values()].sort((a, b) => nachAlias(a.alias, b.alias));

  const freigeben = async (phase: string) => {
    setBeschaeftigt(true);
    setFehler(false);
    try {
      await client.freigeben(phase);
    } catch {
      setFehler(true);
    } finally {
      setBeschaeftigt(false);
    }
  };

  return (
    <>
      <h2>{t(sitzung.stunde === 'haupt' ? 'cockpit.haupt' : 'cockpit.folge')}</h2>
      <ol className="phasen" aria-label={t('cockpit.phasen')}>
        {phasen.map((p, i) => (
          <li key={p} className={i < index ? 'phase getan' : i === index ? 'phase aktuell' : 'phase'} aria-current={i === index ? 'step' : undefined} data-testid={`phase-${p}`}>
            {phaseLabel(p)}
          </li>
        ))}
      </ol>
      <div className="row row-links">
        {naechste && (
          <button type="button" className="btn btn-primary" disabled={beschaeftigt} onClick={() => void freigeben(naechste)} data-testid="phase-weiter">
            {t('cockpit.weiter')}
          </button>
        )}
        {sitzung.stunde === 'haupt' && !naechste && (
          <button type="button" className="btn btn-secondary" onClick={() => void client.neueSitzung('folge')} data-testid="cockpit-woche">
            {t('cockpit.live.neu_folge')}
          </button>
        )}
      </div>
      {fehler && (
        <p className="hint fehler" role="alert" data-testid="cockpit-fehler">
          {t('cockpit.live.fehler')}
        </p>
      )}

      <Leitfaden offen={sitzung.freigabe === 'ergebnis' || sitzung.freigabe === 'vergleich'} />

      <h2>{t('cockpit.kinder')}</h2>
      <p className="hint" data-testid="live-anzahl">
        {fuelle(t('cockpit.live.beigetreten'), { n: zeilen.size, m: anzahlKlasse })}
      </p>
      <ul className="liste" data-testid="live-liste">
        {liste.map((z) => (
          <li key={z.alias} className="liste-zeile" data-testid="live-zeile" data-alias={z.alias}>
            <span className="liste-alias">{z.alias}</span>
            {z.hilfe && <span className="flagge flagge-hilfe">{t('cockpit.hilfe')}</span>}
            {z.pausiert && <span className="flagge">{t('cockpit.pause')}</span>}
            {z.ton_problem && <span className="flagge">{t('cockpit.live.ton')}</span>}
            <span className="status" data-testid="live-status">
              {statusText(z)}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
