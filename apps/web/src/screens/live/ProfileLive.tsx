import { useEffect, useState } from 'react';
import { profilAnzeige } from '@lerntyp/shared';
import type { LiveClient, ProfilAntwort, TeilnehmerEinwilligung } from '../../api/live';
import { ProfilInhalt } from '../../components/ProfilInhalt';
import { kartenDaten } from '../../parcours/daten';
import { t } from '../../text';
import { indikatorZeilenAus } from '../cockpit/Profile';
import { ProfilDruckAnsicht } from '../cockpit/ProfilDruck';
import { nachAlias } from './hilfen';

/** Einzelprofile im Live-Modus (01 §7.5): Karten, Superkraft und Indikatoren in Worten, direkt aus der API. */
export function ProfileLive({ client, hinweis, onHinweis }: { client: LiveClient; hinweis: string; onHinweis: (h: string) => void }) {
  const [liste, setListe] = useState<TeilnehmerEinwilligung[] | null>(null);
  const [alias, setAlias] = useState<string | null>(null);
  const [geladen, setProfil] = useState<ProfilAntwort | null>(null);
  const [druck, setDruck] = useState(false);
  const [fehler, setFehler] = useState(false);

  useEffect(() => {
    let aktiv = true;
    client.teilnehmerListe().then(
      (r) => {
        if (!aktiv) return;
        setListe(r.teilnehmer);
        onHinweis(r.hinweis);
      },
      () => aktiv && setFehler(true),
    );
    return () => {
      aktiv = false;
    };
  }, [client, onHinweis]);

  useEffect(() => {
    if (!alias) return;
    let aktiv = true;
    client.profil(alias).then(
      (r) => {
        if (!aktiv) return;
        setProfil(r);
        onHinweis(r.hinweis);
      },
      () => aktiv && setFehler(true),
    );
    return () => {
      aktiv = false;
    };
  }, [client, alias, onHinweis]);

  if (alias && geladen?.alias === alias && druck) {
    return <ProfilDruckAnsicht anzeige={profilAnzeige(geladen.profil, kartenDaten)} alias={alias} onZurueck={() => setDruck(false)} hinweis={hinweis} />;
  }

  if (alias) {
    const profil = geladen?.alias === alias ? geladen : null;
    const zeilen = profil ? indikatorZeilenAus(profil.indikatoren) : [];
    return (
      <div data-testid="profil-ansicht" data-alias={alias}>
        <button type="button" className="btn btn-quiet" data-testid="profil-zurueck" onClick={() => setAlias(null)}>
          {t('cockpit.profil.zurueck_liste')}
        </button>
        <h2 data-testid="profil-alias">{alias}</h2>
        {profil && (
          <>
            <ProfilInhalt anzeige={profilAnzeige(profil.profil, kartenDaten)} ueberschrift="h3" />
            <h3>{t('cockpit.profil.indikatoren')}</h3>
            {zeilen.length === 0 ? (
              <p className="hint">{t('cockpit.profil.keine')}</p>
            ) : (
              <ul className="indikatoren" data-testid="indikatoren">
                {zeilen.map((z) => (
                  <li key={z.verhalten}>
                    <span>{z.text}</span>
                    {z.wo && <span className="hint indikator-wo">{z.wo}</span>}
                  </li>
                ))}
              </ul>
            )}
            <p className="hint">{t('cockpit.profil.hinweis')}</p>
            <button type="button" className="btn btn-primary" data-testid="profil-drucken" onClick={() => setDruck(true)}>
              {t('cockpit.profil.mitnehmen')}
            </button>
          </>
        )}
        {fehler && <p className="hint fehler">{t('cockpit.live.fehler')}</p>}
      </div>
    );
  }

  return (
    <div data-testid="profil-liste">
      <h2>{t('cockpit.profil.titel')}</h2>
      <p className="hint">{t('cockpit.profil.waehle')}</p>
      {fehler && <p className="hint fehler">{t('cockpit.live.fehler')}</p>}
      <ul className="liste">
        {(liste ?? [])
          .map((k) => k.alias)
          .sort(nachAlias)
          .map((a) => (
            <li key={a}>
              <button type="button" className="btn btn-secondary profil-alias-knopf" data-testid={`profil-alias-${a}`} onClick={() => setAlias(a)}>
                <span>{a}</span>
              </button>
            </li>
          ))}
      </ul>
    </div>
  );
}
