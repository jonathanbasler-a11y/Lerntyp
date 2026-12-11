import { useCallback, useEffect, useState } from 'react';
import { ApiFehler, type LiveClient, type SitzungInfo } from '../../api/live';
import { t } from '../../text';
import { AusweiseDruck } from './AusweiseDruck';
import { BeamerLive } from './BeamerLive';
import { useAenderung } from './hilfen';
import { KlasseLive } from './KlasseLive';
import { LehrkraftAnmeldung } from './LehrkraftAnmeldung';
import { ProfileLive } from './ProfileLive';
import { SteuernLive } from './SteuernLive';

type Ansicht = 'steuern' | 'beamer' | 'profile' | 'klasse';

/** Auswahl oder Anlegen einer Sitzung der Klasse. */
function SitzungsWahl({ client, onZurueck }: { client: LiveClient; onZurueck: () => void }) {
  const [liste, setListe] = useState<SitzungInfo[] | null>(null);
  const [fehler, setFehler] = useState(false);

  useEffect(() => {
    let aktiv = true;
    client.sitzungen().then((l) => aktiv && setListe([...l].reverse()), () => aktiv && setFehler(true));
    return () => {
      aktiv = false;
    };
  }, [client]);

  const los = (aktion: () => Promise<unknown>) => {
    setFehler(false);
    void aktion().catch((e: unknown) => {
      if (!(e instanceof ApiFehler && e.status === 401)) setFehler(true);
    });
  };
  const hatHaupt = (liste ?? []).some((s) => s.stunde === 'haupt');

  return (
    <section className="screen screen-wide screen-cockpit" aria-labelledby="h" data-testid="sitzungswahl">
      <h1 id="h">{t('cockpit.titel')}</h1>
      <div className="row row-links">
        <button type="button" className="btn btn-primary" onClick={() => los(() => client.neueSitzung('haupt'))} data-testid="neue-haupt">
          {t('cockpit.live.neu_haupt')}
        </button>
        <button type="button" className="btn btn-secondary" disabled={!hatHaupt} onClick={() => los(() => client.neueSitzung('folge'))} data-testid="neue-folge">
          {t('cockpit.live.neu_folge')}
        </button>
      </div>
      {fehler && (
        <p className="hint fehler" role="alert">
          {t('cockpit.live.fehler')}
        </p>
      )}
      <h2>{t('cockpit.live.sitzungen')}</h2>
      {liste?.length === 0 && <p className="hint">{t('cockpit.live.keine')}</p>}
      <ul className="liste">
        {(liste ?? []).map((s) => (
          <li key={s.id} className="liste-zeile">
            <span className="liste-alias">{t(s.stunde === 'haupt' ? 'cockpit.live.sitzung_art_haupt' : 'cockpit.live.sitzung_art_folge')}</span>
            <strong>{s.code}</strong>
            <button type="button" className="btn btn-secondary" onClick={() => los(() => client.oeffneSitzung(s.id))} data-testid={`sitzung-oeffnen-${s.code}`}>
              {t('cockpit.live.oeffnen')}
            </button>
          </li>
        ))}
      </ul>
      <div className="row row-links">
        <button type="button" className="btn btn-quiet" onClick={() => client.schliesseSitzung()} data-testid="cockpit-andere-sitzung">
          {t('cockpit.live.andere_sitzung')}
        </button>
        <button type="button" className="btn btn-quiet" onClick={() => client.lehrkraftAbmelden()} data-testid="cockpit-abmelden">
          {t('cockpit.abmelden')}
        </button>
        <button type="button" className="btn btn-quiet" onClick={onZurueck}>
          {t('cockpit.zurueck')}
        </button>
      </div>
    </section>
  );
}

/** Lehrkraft-Cockpit im Live-Modus: Anmeldung, Sitzung, Steuerung, Beamer, Einzelprofile, Klasse und Lernausweise. */
export function CockpitLive({ client, onZurueck }: { client: LiveClient; onZurueck: () => void }) {
  useAenderung(client);
  const [ansicht, setAnsicht] = useState<Ansicht>('steuern');
  const [ausweise, setAusweise] = useState(false);
  const [hinweis, setHinweisText] = useState(t('hinweis.lernbegleitung'));
  const setHinweis = useCallback((h: string) => setHinweisText(h), []);

  if (!client.lehrkraftAngemeldet()) return <LehrkraftAnmeldung client={client} onZurueck={onZurueck} />;
  const sitzung = client.aktuelleSitzung();
  if (!sitzung) return <SitzungsWahl client={client} onZurueck={onZurueck} />;
  if (ausweise) return <AusweiseDruck client={client} sitzung={sitzung} hinweis={hinweis} onHinweis={setHinweis} onZurueck={() => setAusweise(false)} />;

  const status = client.status();
  return (
    <section className="screen screen-wide screen-cockpit" aria-labelledby="h" data-testid="cockpit">
      <h1 id="h">{t('cockpit.titel')}</h1>
      <p className="code">
        <span>{t('cockpit.code')}</span>
        <strong data-testid="sitzungscode">{sitzung.code}</strong>
      </p>
      {!status.online && (
        <p className="hint fehler" role="status" data-testid="verbindung-offline">
          {t('cockpit.live.offline')}
        </p>
      )}
      <div className="row row-links" role="group" aria-label={t('cockpit.ansicht')}>
        <button type="button" className="btn btn-secondary" aria-pressed={ansicht === 'steuern'} onClick={() => setAnsicht('steuern')} data-testid="tab-steuern">
          {t('cockpit.tab.steuern')}
        </button>
        <button type="button" className="btn btn-secondary" aria-pressed={ansicht === 'beamer'} onClick={() => setAnsicht('beamer')} data-testid="tab-beamer">
          {t('cockpit.tab.beamer')}
        </button>
        <button type="button" className="btn btn-secondary" aria-pressed={ansicht === 'profile'} onClick={() => setAnsicht('profile')} data-testid="tab-profile">
          {t('cockpit.tab.profile')}
        </button>
        <button type="button" className="btn btn-secondary" aria-pressed={ansicht === 'klasse'} onClick={() => setAnsicht('klasse')} data-testid="tab-klasse">
          {t('cockpit.tab.klasse')}
        </button>
      </div>

      {ansicht === 'steuern' && <SteuernLive client={client} sitzung={sitzung} verbunden={status.live} onHinweis={setHinweis} />}
      {ansicht === 'beamer' && <BeamerLive client={client} sitzung={sitzung} onHinweis={setHinweis} />}
      {ansicht === 'profile' && <ProfileLive client={client} hinweis={hinweis} onHinweis={setHinweis} />}
      {ansicht === 'klasse' && <KlasseLive client={client} onHinweis={setHinweis} onAusweise={() => setAusweise(true)} />}

      <p className="notice" role="note" data-testid="hinweis-lernbegleitung">
        {hinweis}
      </p>
      <div className="row row-links">
        <button type="button" className="btn btn-quiet" onClick={() => client.schliesseSitzung()} data-testid="cockpit-andere-sitzung">
          {t('cockpit.live.andere_sitzung')}
        </button>
        <button type="button" className="btn btn-quiet" onClick={() => client.lehrkraftAbmelden()} data-testid="cockpit-abmelden">
          {t('cockpit.abmelden')}
        </button>
        <button type="button" className="btn btn-quiet" onClick={onZurueck}>
          {t('cockpit.zurueck')}
        </button>
      </div>
    </section>
  );
}
