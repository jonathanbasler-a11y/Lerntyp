import { useEffect, useState } from 'react';
import type { LiveClient, TeilnehmerEinwilligung } from '../../api/live';
import { symbolFuer } from '../../aliasSymbol';
import { t } from '../../text';
import { nachAlias } from './hilfen';

/** Klasse: Einwilligung zur Forschung je Alias und Zugang zum Druck der Lernausweise. */
export function KlasseLive({ client, onHinweis, onAusweise }: { client: LiveClient; onHinweis: (h: string) => void; onAusweise: () => void }) {
  const [liste, setListe] = useState<TeilnehmerEinwilligung[] | null>(null);
  const [fehler, setFehler] = useState(false);

  useEffect(() => {
    let aktiv = true;
    client.teilnehmerListe().then(
      (r) => {
        if (!aktiv) return;
        setListe([...r.teilnehmer].sort((a, b) => nachAlias(a.alias, b.alias)));
        onHinweis(r.hinweis);
      },
      () => aktiv && setFehler(true),
    );
    return () => {
      aktiv = false;
    };
  }, [client, onHinweis]);

  const umschalten = async (alias: string, wert: boolean) => {
    const setze = (w: boolean) => setListe((alt) => alt?.map((k) => (k.alias === alias ? { ...k, consent_research: w } : k)) ?? alt);
    setFehler(false);
    setze(wert); // sofort sichtbar; bei einem Fehler wird zurückgesetzt
    try {
      await client.setzeEinwilligung(alias, wert);
    } catch {
      setze(!wert);
      setFehler(true);
    }
  };

  return (
    <div data-testid="klasse">
      <h2>{t('ausweise.titel')}</h2>
      <p className="hint">{t('ausweise.text')}</p>
      <button type="button" className="btn btn-primary" onClick={onAusweise} data-testid="ausweise-drucken">
        {t('ausweise.drucken_knopf')}
      </button>

      <h2>{t('cockpit.einwilligung.titel')}</h2>
      <p className="hint">{t('cockpit.einwilligung.text')}</p>
      {fehler && (
        <p className="hint fehler" role="alert">
          {t('cockpit.live.fehler')}
        </p>
      )}
      <ul className="liste" data-testid="einwilligung-liste">
        {(liste ?? []).map((k) => (
          <li key={k.alias} className="liste-zeile">
            <label className="einwilligung">
              <input type="checkbox" checked={k.consent_research} onChange={(e) => void umschalten(k.alias, e.target.checked)} data-testid={`einwilligung-${k.alias}`} />
              <span aria-hidden="true">{symbolFuer(k.alias)}</span>
              <span className="liste-alias">{k.alias}</span>
              <span className="hint">{t('cockpit.einwilligung.liegt_vor')}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
