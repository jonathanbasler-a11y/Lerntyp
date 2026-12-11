import { useState } from 'react';
import { ApiFehler, type LiveClient } from '../../api/live';
import { QrScanner } from '../../components/QrScanner';
import { VorleseKnopf } from '../../components/VorleseKnopf';
import { t } from '../../text';

/** Live-Modus: Kind kommt mit Sitzungscode und Alias in die Stunde (von Hand oder per QR-Code des Lernausweises). */
export function KindBeitritt({ client, onBeigetreten, onZurueck }: { client: LiveClient; onBeigetreten: (sitzungscode: string, alias: string) => void; onZurueck: () => void }) {
  const [code, setCode] = useState('');
  const [alias, setAlias] = useState('');
  const [fehler, setFehler] = useState<'ungueltig' | 'netz' | 'kamera' | null>(null);
  const [laedt, setLaedt] = useState(false);
  const [scannen, setScannen] = useState(false);

  const beitreten = async (c: string, a: string) => {
    setLaedt(true);
    setFehler(null);
    try {
      await client.joinSession(c, a);
      onBeigetreten(c.trim(), a.trim());
    } catch (e) {
      setFehler(e instanceof ApiFehler ? 'ungueltig' : 'netz');
      setLaedt(false);
    }
  };

  if (scannen) {
    return (
      <section className="screen" aria-labelledby="h">
        <h1 id="h">{t('beitritt.titel')}</h1>
        <QrScanner
          onGelesen={(c, a) => {
            setScannen(false);
            setCode(c);
            setAlias(a);
            void beitreten(c, a);
          }}
          onAbbruch={() => setScannen(false)}
          onFehler={() => {
            setScannen(false);
            setFehler('kamera');
          }}
        />
      </section>
    );
  }

  return (
    <section className="screen" aria-labelledby="h" data-testid="beitritt">
      <h1 id="h">{t('beitritt.titel')}</h1>
      <p className="lead">{t('beitritt.text')}</p>
      <form
        className="stack formular"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim() && alias.trim()) void beitreten(code, alias);
        }}
      >
        <label className="feld">
          <span>{t('beitritt.code')}</span>
          <input value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} data-testid="beitritt-code" />
        </label>
        <label className="feld">
          <span>{t('beitritt.alias')}</span>
          <input value={alias} onChange={(e) => setAlias(e.target.value)} autoCapitalize="words" autoComplete="off" autoCorrect="off" spellCheck={false} data-testid="beitritt-alias" />
        </label>
        {fehler === 'ungueltig' && (
          <p className="hint fehler" role="alert" data-testid="beitritt-fehler">
            {t('beitritt.fehler')}
          </p>
        )}
        {fehler === 'netz' && (
          <p className="hint fehler" role="alert" data-testid="beitritt-fehler">
            {t('beitritt.netz')}
          </p>
        )}
        {fehler === 'kamera' && (
          <p className="hint" role="status" data-testid="beitritt-keine-kamera">
            {t('beitritt.scan.keine_kamera')}
          </p>
        )}
        <button type="submit" className="btn btn-primary" disabled={laedt || !code.trim() || !alias.trim()} data-testid="beitritt-los">
          {laedt ? t('beitritt.verbinde') : t('beitritt.los')}
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => setScannen(true)} data-testid="beitritt-scan">
          {t('beitritt.scan')}
        </button>
      </form>
      <div className="row">
        <button type="button" className="btn btn-quiet" onClick={onZurueck}>
          {t('lernausweis.zurueck')}
        </button>
        <VorleseKnopf keys={['beitritt.titel', 'beitritt.text']} />
      </div>
    </section>
  );
}
