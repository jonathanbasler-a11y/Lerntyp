import { lazy, Suspense, useEffect, useState } from 'react';
import type { ApiClient } from './api/client';
import type { LiveClient } from './api/live';
import { createApiClient } from './api/client';
import { DemoBanner } from './components/DemoBanner';
import { DemoSteuerung } from './components/DemoSteuerung';
import { Benennen } from './screens/Benennen';
import { Cockpit } from './screens/Cockpit';
import { Kind } from './screens/Kind';
import { Lernausweis } from './screens/Lernausweis';
import { Start } from './screens/Start';
import { demo } from './demoData';
import { t } from './text';

// Live-Bildschirme gibt es nur im Live-Build; im Demo-Build fällt der Zweig samt Chunk weg.
const KindBeitritt = __DEMO__ ? null : lazy(() => import('./screens/live/KindBeitritt').then((m) => ({ default: m.KindBeitritt })));
const CockpitLive = __DEMO__ ? null : lazy(() => import('./screens/live/CockpitLive').then((m) => ({ default: m.CockpitLive })));

export type Screen = 'start' | 'lernausweis' | 'kind' | 'cockpit';

export function App() {
  const [screen, setScreen] = useState<Screen>('start');
  const [alias, setAlias] = useState<string | null>(null);
  const [sitzungscode, setSitzungscode] = useState(__DEMO__ ? demo.sitzungscode : '');
  const [client, setClient] = useState<ApiClient | null>(null);

  useEffect(() => {
    let aktiv = true;
    void createApiClient().then((c) => aktiv && setClient(c));
    return () => {
      aktiv = false;
    };
  }, []);

  const zumStart = () => {
    if (!__DEMO__) (client as LiveClient | null)?.verlasse();
    setAlias(null);
    setScreen('start');
  };

  // Benennungstest (nur Demo): Werkzeug für Erwachsene, speichert und sendet nichts.
  if (__DEMO__ && new URLSearchParams(window.location.search).get('benennen') === '1') {
    return (
      <div className="app">
        <DemoBanner />
        <main className="main">
          <Benennen />
        </main>
      </div>
    );
  }

  return (
    <div className={__DEMO__ && screen === 'kind' ? 'app app-mit-demoleiste' : 'app'}>
      {__DEMO__ && <DemoBanner />}
      <main className="main">
        {screen === 'start' && <Start onKind={() => setScreen('lernausweis')} onLehrkraft={() => setScreen('cockpit')} />}
        {screen === 'lernausweis' && __DEMO__ && (
          <Lernausweis
            onWaehle={(a) => {
              setAlias(a);
              setScreen('kind');
            }}
            onZurueck={zumStart}
          />
        )}
        {screen === 'lernausweis' && !__DEMO__ && client && KindBeitritt && (
          <Suspense fallback={null}>
            <KindBeitritt
              client={client as LiveClient}
              onBeigetreten={(code, a) => {
                setSitzungscode(code);
                setAlias(a);
                setScreen('kind');
              }}
              onZurueck={zumStart}
            />
          </Suspense>
        )}
        {screen === 'kind' && alias && client && <Kind key={`${sitzungscode}/${alias}`} client={client} alias={alias} sitzungscode={sitzungscode} onZumStart={zumStart} />}
        {screen === 'cockpit' && __DEMO__ && client && <Cockpit client={client} onZurueck={zumStart} onZumKind={alias ? () => setScreen('kind') : null} />}
        {screen === 'cockpit' && !__DEMO__ && client && CockpitLive && (
          <Suspense fallback={null}>
            <CockpitLive client={client as LiveClient} onZurueck={zumStart} />
          </Suspense>
        )}
        {(screen === 'kind' || screen === 'cockpit' || screen === 'lernausweis') && !__DEMO__ && !client && <p className="hint">{t('kind.laedt.text')}</p>}
        {(screen === 'kind' || screen === 'cockpit') && __DEMO__ && !client && <p className="hint">{t('kind.laedt.text')}</p>}
      </main>
      {__DEMO__ && screen === 'kind' && client && <DemoSteuerung client={client} onLehrkraft={() => setScreen('cockpit')} onStart={zumStart} />}
    </div>
  );
}
