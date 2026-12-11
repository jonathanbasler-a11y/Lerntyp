import { useState } from 'react';
import { ApiFehler, type LiveClient } from '../../api/live';
import { t } from '../../text';

/** Live-Modus: Anmeldung der Lehrkraft mit dem Zugangscode der Klasse (kein Konto, kein Name). */
export function LehrkraftAnmeldung({ client, onZurueck }: { client: LiveClient; onZurueck: () => void }) {
  const [code, setCode] = useState('');
  const [fehler, setFehler] = useState<'code' | 'netz' | null>(null);
  const [laedt, setLaedt] = useState(false);

  const anmelden = async () => {
    setLaedt(true);
    setFehler(null);
    try {
      await client.lehrkraftAnmelden(code);
    } catch (e) {
      setFehler(e instanceof ApiFehler ? 'code' : 'netz');
    } finally {
      setLaedt(false);
    }
  };

  return (
    <section className="screen" aria-labelledby="h" data-testid="anmeldung">
      <h1 id="h">{t('anmeldung.titel')}</h1>
      <p className="lead">{t('anmeldung.text')}</p>
      <form
        className="stack formular"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim()) void anmelden();
        }}
      >
        <label className="feld">
          <span>{t('anmeldung.code')}</span>
          <input type="password" value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} data-testid="anmeldung-code" />
        </label>
        {fehler && (
          <p className="hint fehler" role="alert" data-testid="anmeldung-fehler">
            {t(fehler === 'code' ? 'anmeldung.fehler' : 'anmeldung.netz')}
          </p>
        )}
        <button type="submit" className="btn btn-primary" disabled={laedt || !code.trim()} data-testid="anmeldung-los">
          {t('anmeldung.los')}
        </button>
      </form>
      <button type="button" className="btn btn-quiet" onClick={onZurueck}>
        {t('cockpit.zurueck')}
      </button>
    </section>
  );
}
