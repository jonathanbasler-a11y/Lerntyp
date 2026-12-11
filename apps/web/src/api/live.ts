import { parseEvent, type EventEnvelope, type Rotation } from '@lerntyp/shared';
import type { ApiClient, BeitrittsAntwort, SitzungsStand, Teilnehmer } from './client';
import { ApiFehler, type CockpitLiveAntwort, type KlassenergebnisAntwort, type LiveZeile, type ProfilAntwort, type SitzungArt, type SitzungInfo, type TeilnehmerListe } from './live-typen';
import { EreignisQueue, fuehreZusammen, UploadFehler, type QueueSpeicher, type UploadErgebnis } from './queue';
import { IdbSpeicher } from './speicher-idb';

export { ApiFehler } from './live-typen';
export type { CockpitLiveAntwort, KlassenergebnisAntwort, LiveZeile, ProfilAntwort, SitzungArt, SitzungInfo, TeilnehmerEinwilligung, TeilnehmerListe } from './live-typen';

/** Basis-URL der API: zur Bauzeit über `VITE_API_URL`, ohne Wert gleiche Origin (Caddy leitet `/api` weiter). */
const API_BASIS = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');

export interface VerbindungsStatus {
  /** Browser meldet Netz (`navigator.onLine`) und der letzte Aufruf war erfolgreich. */
  online: boolean;
  /** Ereignisse, die noch nicht beim Server bestätigt sind. */
  offen: number;
  /** Live-Kanal (SSE) steht. */
  live: boolean;
}

export interface LiveClient extends ApiClient {
  readonly kind: 'live';
  /** Kind: Sitzung verlassen (Live-Kanal zu); noch offene Ereignisse werden weiter gesendet. */
  verlasse(): void;
  status(): VerbindungsStatus;
  lehrkraftAngemeldet(): boolean;
  lehrkraftAnmelden(zugangscode: string): Promise<void>;
  lehrkraftAbmelden(): void;
  sitzungen(): Promise<SitzungInfo[]>;
  neueSitzung(art: SitzungArt): Promise<SitzungInfo>;
  oeffneSitzung(id: string): Promise<SitzungInfo>;
  /** Zurück zur Sitzungsliste. */
  schliesseSitzung(): void;
  aktuelleSitzung(): SitzungInfo | null;
  freigeben(phase: string): Promise<void>;
  cockpitLive(): Promise<CockpitLiveAntwort>;
  klassenergebnis(): Promise<KlassenergebnisAntwort>;
  profil(alias: string): Promise<ProfilAntwort>;
  teilnehmerListe(): Promise<TeilnehmerListe>;
  setzeEinwilligung(alias: string, consentResearch: boolean): Promise<void>;
  abonniereLive(callback: (zeile: LiveZeile) => void): () => void;
}

interface Anfrage {
  methode?: 'GET' | 'POST' | 'PATCH';
  body?: unknown;
  token?: string | null;
}

async function apiFetch<T>(pfad: string, opt: Anfrage = {}): Promise<T> {
  const antwort = await fetch(`${API_BASIS}${pfad}`, {
    method: opt.methode ?? 'GET',
    headers: { ...(opt.body !== undefined ? { 'content-type': 'application/json' } : {}), ...(opt.token ? { authorization: `Bearer ${opt.token}` } : {}) },
    ...(opt.body !== undefined ? { body: JSON.stringify(opt.body) } : {}),
    cache: 'no-store',
  });
  const text = await antwort.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!antwort.ok) {
    const f = (json ?? {}) as { fehler?: string; meldung?: string };
    throw new ApiFehler(antwort.status, f.fehler ?? 'fehler', f.meldung ?? `HTTP ${antwort.status}`);
  }
  return json as T;
}

const alsStand = (d: { stunde: SitzungArt; sitzung: string; freigabe: string }): SitzungsStand => ({ stunde: d.stunde, sitzung: d.sitzung, freigabe: d.freigabe, simuliert: false }) as SitzungsStand;

/** Übersetzt Fehler eines Upload-Aufrufs in die Sprache der Warteschlange. */
function alsUploadFehler(e: unknown): UploadFehler {
  if (e instanceof UploadFehler) return e;
  if (e instanceof ApiFehler) {
    if (e.status === 401) return new UploadFehler('auth', 401);
    if (e.status === 429 || e.status >= 500) return new UploadFehler('server', e.status);
    return new UploadFehler('ungueltig', e.status, e.message);
  }
  return new UploadFehler('netz');
}

interface BeitrittsDaten {
  token: string;
  teilnehmer: { alias: string; rotation: Rotation; seed: number };
  sitzung: { id: string; art: SitzungArt; bezug_sitzung_id: string | null };
  stand: { stunde: SitzungArt; sitzung: string; freigabe: string };
  resume: { naechste_seq: number; ereignisse: EventEnvelope[] };
}

interface KindZustand {
  code: string;
  alias: string;
  token: string;
  sitzung: string;
  stand: SitzungsStand;
  teilnehmer: Teilnehmer;
  ereignisse: Map<string, EventEnvelope>;
}

interface LehrkraftZustand {
  token: string;
  sitzung: SitzungInfo | null;
}

export interface LiveOptionen {
  speicher?: QueueSpeicher;
  /** Takt für den Hintergrund-Upload; 0 schaltet ihn ab (Tests). */
  takt_ms?: number;
}

export function erzeugeLiveClient(opt: LiveOptionen = {}): LiveClient {
  const hoerer = new Set<() => void>();
  const liveHoerer = new Set<(z: LiveZeile) => void>();
  const melde = () => {
    for (const h of [...hoerer]) h();
  };

  let kind: KindZustand | null = null;
  /** Token für Uploads: bleibt auch nach `verlasse()` erhalten, damit offene Ereignisse noch ankommen. */
  let uploadToken: string | null = null;
  let lehr: LehrkraftZustand | null = null;
  let online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  let kindSse: EventSource | null = null;
  let kindSseOffen = false;
  let lehrSse: EventSource | null = null;
  let lehrSseOffen = false;
  let sseTimer: ReturnType<typeof setTimeout> | null = null;
  let sseVersuche = 0;

  const queue = new EreignisQueue({
    speicher: opt.speicher ?? new IdbSpeicher(),
    hochladen: async (stapel): Promise<UploadErgebnis> => {
      if (!uploadToken) throw new UploadFehler('netz', undefined, 'noch kein Beitritt');
      try {
        const r = await apiFetch<{ gespeichert_ids: string[]; bereits_vorhanden_ids: string[] }>('/api/ereignisse', { methode: 'POST', token: uploadToken, body: { ereignisse: stapel } });
        online = true;
        return r;
      } catch (e) {
        const f = alsUploadFehler(e);
        if (f.art === 'netz' || f.art === 'server') online = false;
        throw f;
      } finally {
        melde();
      }
    },
    erneuereAuth: async () => {
      if (!kind) return false;
      try {
        const d = await apiFetch<BeitrittsDaten>('/api/beitritt', { methode: 'POST', body: { sitzungscode: kind.code, alias: kind.alias } });
        kind.token = d.token;
        uploadToken = d.token;
        return true;
      } catch {
        return false;
      }
    },
    beiAenderung: melde,
  });
  const bereit = queue.init();

  const schliesseKindSse = () => {
    kindSse?.close();
    kindSse = null;
    kindSseOffen = false;
  };
  const schliesseLehrSse = () => {
    lehrSse?.close();
    lehrSse = null;
    lehrSseOffen = false;
  };

  const planeSseNeu = (neu: () => void) => {
    if (sseTimer) return;
    sseVersuche++;
    sseTimer = setTimeout(
      () => {
        sseTimer = null;
        neu();
      },
      Math.min(30_000, 3000 * 2 ** Math.min(sseVersuche - 1, 4)),
    );
  };

  const verbindeKindSse = () => {
    schliesseKindSse();
    const k = kind;
    if (!k || typeof EventSource === 'undefined') return;
    const es = new EventSource(`${API_BASIS}/api/events?sitzung=${encodeURIComponent(k.sitzung)}&token=${encodeURIComponent(k.token)}`);
    kindSse = es;
    es.onopen = () => {
      sseVersuche = 0;
      kindSseOffen = true;
      online = true;
      melde();
    };
    es.addEventListener('stand', (ev) => {
      try {
        k.stand = alsStand(JSON.parse((ev as MessageEvent<string>).data));
        melde();
      } catch {
        // kaputte Nachricht ignorieren
      }
    });
    es.onerror = () => {
      kindSseOffen = false;
      melde();
      // EventSource verbindet bei Netzfehlern selbst neu; bei HTTP-Fehlern (z. B. abgelaufenes Token) gibt es auf.
      if (es.readyState === EventSource.CLOSED && kindSse === es) {
        schliesseKindSse();
        planeSseNeu(() => {
          void (async () => {
            if (!kind) return;
            try {
              const d = await apiFetch<BeitrittsDaten>('/api/beitritt', { methode: 'POST', body: { sitzungscode: kind.code, alias: kind.alias } });
              kind.token = d.token;
              uploadToken = d.token;
              kind.stand = alsStand(d.stand);
            } catch {
              // nächster Versuch
            }
            verbindeKindSse();
          })();
        });
      }
    };
  };

  const verbindeLehrSse = () => {
    schliesseLehrSse();
    const l = lehr;
    if (!l?.sitzung || typeof EventSource === 'undefined') return;
    const es = new EventSource(`${API_BASIS}/api/events?sitzung=${encodeURIComponent(l.sitzung.id)}&token=${encodeURIComponent(l.token)}`);
    lehrSse = es;
    es.onopen = () => {
      sseVersuche = 0;
      lehrSseOffen = true;
      melde();
    };
    es.addEventListener('stand', (ev) => {
      try {
        const d = JSON.parse((ev as MessageEvent<string>).data) as SitzungInfo & { sitzung: string };
        if (l.sitzung && d.sitzung === l.sitzung.id) {
          l.sitzung = { ...l.sitzung, freigabe: d.freigabe, phasen: d.phasen ?? l.sitzung.phasen };
          melde();
        }
      } catch {
        // ignorieren
      }
    });
    es.addEventListener('live', (ev) => {
      try {
        const z = JSON.parse((ev as MessageEvent<string>).data) as LiveZeile;
        for (const h of [...liveHoerer]) h(z);
      } catch {
        // ignorieren
      }
    });
    es.onerror = () => {
      lehrSseOffen = false;
      melde();
      if (es.readyState === EventSource.CLOSED && lehrSse === es) {
        schliesseLehrSse();
        planeSseNeu(verbindeLehrSse);
      }
    };
  };

  const lehrkraftToken = (): string => {
    if (!lehr) throw new ApiFehler(401, 'nicht_angemeldet', 'Nicht angemeldet.');
    return lehr.token;
  };
  const lehrAufruf = async <T>(pfad: string, o: Anfrage = {}): Promise<T> => {
    try {
      const r = await apiFetch<T>(pfad, { ...o, token: lehrkraftToken() });
      online = true;
      return r;
    } catch (e) {
      if (e instanceof ApiFehler && e.status === 401) {
        lehr = null;
        schliesseLehrSse();
        melde();
      } else if (!(e instanceof ApiFehler)) {
        online = false;
        melde();
      }
      throw e;
    }
  };
  const sitzungId = (): string => {
    if (!lehr?.sitzung) throw new ApiFehler(400, 'keine_sitzung', 'Keine Sitzung geöffnet.');
    return lehr.sitzung.id;
  };

  const sofortSenden = () => {
    if (queue.anzahlOffen() > 0) void queue.flush().catch(() => undefined);
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
      online = true;
      melde();
      sofortSenden();
      // Stand nachholen, falls während der Pause eine Phase freigegeben wurde.
      if (kind) void apiFetch<{ stunde: SitzungArt; sitzung: string; freigabe: string }>('/api/stand', { token: kind.token }).then((d) => {
        if (kind) {
          kind.stand = alsStand(d);
          melde();
        }
      }, () => undefined);
      if (kind && !kindSse) verbindeKindSse();
      if (lehr?.sitzung && !lehrSse) verbindeLehrSse();
    });
    window.addEventListener('offline', () => {
      online = false;
      melde();
    });
    const takt = opt.takt_ms ?? 15_000;
    if (takt > 0) window.setInterval(sofortSenden, takt);
  }

  const client: LiveClient = {
    kind: 'live',

    async joinSession(code, alias): Promise<BeitrittsAntwort> {
      await bereit;
      const roh = code.trim();
      if (kind && kind.alias === alias && kind.code.toLowerCase() === roh.toLowerCase()) {
        return { sitzung: kind.sitzung, teilnehmer: kind.teilnehmer };
      }
      const d = await apiFetch<BeitrittsDaten>('/api/beitritt', { methode: 'POST', body: { sitzungscode: roh, alias } });
      const teilnehmer: Teilnehmer = { alias: d.teilnehmer.alias, rotation: d.teilnehmer.rotation, seed: d.teilnehmer.seed, simuliert: false };
      // Resume: Stand des Servers plus lokal noch nicht gesendete Ereignisse dieses Alias (z. B. nach Neuladen im Funkloch).
      const offen = queue.offene().filter((e) => e.teilnehmer_alias === teilnehmer.alias);
      const ereignisse = new Map(fuehreZusammen(d.resume.ereignisse, offen).map((e) => [e.id, e]));
      schliesseKindSse();
      kind = { code: roh, alias: teilnehmer.alias, token: d.token, sitzung: d.sitzung.id, stand: alsStand(d.stand), teilnehmer, ereignisse };
      uploadToken = d.token;
      online = true;
      verbindeKindSse();
      sofortSenden();
      melde();
      return { sitzung: d.sitzung.id, teilnehmer };
    },

    async sendEvents(events) {
      for (const roh of events) {
        const ev = parseEvent(roh);
        kind?.ereignisse.set(ev.id, ev);
        void queue.hinzufuegen(ev);
      }
      melde();
      void queue.flush().catch(() => undefined);
    },

    async getStand() {
      if (kind) return kind.stand;
      if (lehr?.sitzung) return alsStand(lehr.sitzung);
      throw new Error('Keine Sitzung');
    },

    async setFreigabe(freigabe) {
      await client.freigeben(freigabe);
    },

    async getEvents(filter) {
      if (!kind) return [];
      const alle = [...kind.ereignisse.values()];
      return filter?.alias ? alle.filter((e) => e.teilnehmer_alias === filter.alias) : alle;
    },

    // Das Lehrkraftgerät bekommt nie rohe Ereignisse oder Teilnehmerdaten; Cockpit-Daten kommen aggregiert über die Cockpit-Methoden.
    async listTeilnehmer() {
      return [];
    },

    async starteFolgestunde() {
      await client.neueSitzung('folge');
    },

    abonniere(callback) {
      hoerer.add(callback);
      return () => hoerer.delete(callback);
    },

    verlasse() {
      schliesseKindSse();
      kind = null;
      melde();
    },

    status() {
      return { online: online && (typeof navigator === 'undefined' || navigator.onLine !== false), offen: queue.anzahlOffen(), live: kind ? kindSseOffen : lehrSseOffen };
    },

    lehrkraftAngemeldet: () => lehr !== null,

    async lehrkraftAnmelden(zugangscode) {
      const d = await apiFetch<{ token: string }>('/api/lehrkraft/anmeldung', { methode: 'POST', body: { zugangscode: zugangscode.trim() } });
      lehr = { token: d.token, sitzung: null };
      online = true;
      melde();
    },

    lehrkraftAbmelden() {
      schliesseLehrSse();
      lehr = null;
      melde();
    },

    async sitzungen() {
      return (await lehrAufruf<{ sitzungen: SitzungInfo[] }>('/api/sitzungen')).sitzungen;
    },

    async neueSitzung(art) {
      const r = await lehrAufruf<{ sitzung: SitzungInfo }>('/api/sitzung', { methode: 'POST', body: { art } });
      return client.oeffneSitzung(r.sitzung.id);
    },

    async oeffneSitzung(id) {
      const s = (await client.sitzungen()).find((x) => x.id === id);
      if (!s || !lehr) throw new ApiFehler(404, 'sitzung_unbekannt', 'Sitzung nicht gefunden.');
      lehr.sitzung = s;
      verbindeLehrSse();
      melde();
      return s;
    },

    schliesseSitzung() {
      schliesseLehrSse();
      if (lehr) lehr.sitzung = null;
      melde();
    },

    aktuelleSitzung: () => lehr?.sitzung ?? null,

    async freigeben(phase) {
      const id = sitzungId();
      const d = await lehrAufruf<SitzungInfo & { sitzung: string }>('/api/freigabe', { methode: 'POST', body: { sitzung: id, freigabe: phase } });
      if (lehr?.sitzung) lehr.sitzung = { ...lehr.sitzung, freigabe: d.freigabe };
      melde();
    },

    cockpitLive: () => lehrAufruf<CockpitLiveAntwort>(`/api/cockpit/live?sitzung=${encodeURIComponent(sitzungId())}`),
    klassenergebnis: () => lehrAufruf<KlassenergebnisAntwort>(`/api/cockpit/klassenergebnis?sitzung=${encodeURIComponent(sitzungId())}`),
    profil: (alias) => lehrAufruf<ProfilAntwort>(`/api/cockpit/profil/${encodeURIComponent(alias)}`),
    teilnehmerListe: () => lehrAufruf<TeilnehmerListe>('/api/cockpit/teilnehmer'),
    async setzeEinwilligung(alias, consentResearch) {
      await lehrAufruf(`/api/teilnehmer/${encodeURIComponent(alias)}/einwilligung`, { methode: 'PATCH', body: { consent_research: consentResearch } });
    },

    abonniereLive(callback) {
      liveHoerer.add(callback);
      return () => liveHoerer.delete(callback);
    },
  };
  return client;
}

let instanz: LiveClient | null = null;

export function createLiveClient(): LiveClient {
  instanz ??= erzeugeLiveClient();
  return instanz;
}

export const istLiveClient = (c: ApiClient): c is LiveClient => c.kind === 'live';
