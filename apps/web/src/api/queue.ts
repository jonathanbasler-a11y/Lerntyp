import type { EventEnvelope } from '@lerntyp/shared';

/**
 * Offline-Warteschlange für Ereignisse (03 §6): Jedes Ereignis wird zuerst lokal gespeichert und dann
 * stapelweise hochgeladen. Der Server ist idempotent (`UNIQUE(sitzung, alias, client_seq)`), deshalb darf
 * jeder Stapel beliebig oft gesendet werden; „bereits vorhanden“ zählt als Erfolg.
 */

export type QueueStatus = 'offen' | 'abgelehnt';

export interface QueueEintrag {
  /** Ereignis-ID (UUID). */
  id: string;
  sitzung: string;
  alias: string;
  client_seq: number;
  status: QueueStatus;
  ereignis: EventEnvelope;
}

/** Dauerhafter Speicher der Warteschlange (Produktion: IndexedDB, Tests: Arbeitsspeicher). */
export interface QueueSpeicher {
  ladeAlle(): Promise<QueueEintrag[]>;
  schreibe(eintrag: QueueEintrag): Promise<void>;
  loesche(ids: readonly string[]): Promise<void>;
}

export class SpeicherImArbeitsspeicher implements QueueSpeicher {
  private readonly daten = new Map<string, QueueEintrag>();
  async ladeAlle(): Promise<QueueEintrag[]> {
    return [...this.daten.values()].map((e) => structuredClone(e));
  }
  async schreibe(eintrag: QueueEintrag): Promise<void> {
    this.daten.set(eintrag.id, structuredClone(eintrag));
  }
  async loesche(ids: readonly string[]): Promise<void> {
    for (const id of ids) this.daten.delete(id);
  }
}

/** Art eines fehlgeschlagenen Uploads; bestimmt, ob die Warteschlange wiederholt, sich neu anmeldet oder aussortiert. */
export type UploadFehlerArt = 'netz' | 'server' | 'auth' | 'ungueltig';

export class UploadFehler extends Error {
  constructor(
    readonly art: UploadFehlerArt,
    readonly status?: number,
    meldung = '',
  ) {
    super(meldung || `Upload fehlgeschlagen (${art}${status ? ` ${status}` : ''})`);
  }
}

export interface UploadErgebnis {
  gespeichert_ids: readonly string[];
  bereits_vorhanden_ids: readonly string[];
}

export type FlushErgebnis = 'ok' | 'wiederholen';

export interface QueueOptionen {
  speicher: QueueSpeicher;
  /** Sendet einen Stapel; wirft `UploadFehler`. Erfolg heißt: Server hat alle Ereignisse (neu oder schon vorhanden). */
  hochladen(stapel: EventEnvelope[]): Promise<UploadErgebnis>;
  /** Neu anmelden, wenn das Token abgelaufen ist; `true` = es gibt ein neues Token. */
  erneuereAuth?(): Promise<boolean>;
  maxStapel?: number;
  backoffStartMs?: number;
  backoffMaxMs?: number;
  setTimer?(fn: () => void, ms: number): unknown;
  loescheTimer?(handle: unknown): void;
  /** Wird nach jeder Änderung der Warteschlange aufgerufen (Anzeige „noch nicht gesendet“). */
  beiAenderung?(): void;
}

const reihenfolge = (a: QueueEintrag, b: QueueEintrag): number =>
  a.sitzung.localeCompare(b.sitzung) || a.alias.localeCompare(b.alias) || a.client_seq - b.client_seq;

export class EreignisQueue {
  private readonly eintraege = new Map<string, QueueEintrag>();
  private laeuft: Promise<FlushErgebnis> | null = null;
  private erneut = false;
  private timer: unknown = null;
  private fehlversuche = 0;
  private gestoppt = false;
  private readonly maxStapel: number;
  private readonly start: number;
  private readonly max: number;

  constructor(private readonly opt: QueueOptionen) {
    this.maxStapel = opt.maxStapel ?? 100;
    this.start = opt.backoffStartMs ?? 1000;
    this.max = opt.backoffMaxMs ?? 30_000;
  }

  /** Lädt noch nicht bestätigte Ereignisse aus dem dauerhaften Speicher (z. B. nach Neustart der App). */
  async init(): Promise<void> {
    try {
      for (const e of await this.opt.speicher.ladeAlle()) this.eintraege.set(e.id, e);
    } catch {
      // Speicher nicht lesbar (z. B. privates Fenster): weiter im Arbeitsspeicher.
    }
    this.beiAenderung();
  }

  /** Nimmt ein Ereignis auf (idempotent über die ID) und merkt es dauerhaft vor. */
  async hinzufuegen(ev: EventEnvelope): Promise<void> {
    if (this.eintraege.has(ev.id)) return;
    const eintrag: QueueEintrag = { id: ev.id, sitzung: ev.sitzung, alias: ev.teilnehmer_alias, client_seq: ev.client_seq, status: 'offen', ereignis: ev };
    this.eintraege.set(ev.id, eintrag);
    this.beiAenderung();
    try {
      await this.opt.speicher.schreibe(eintrag);
    } catch {
      // Nur im Arbeitsspeicher: reicht, solange die Seite offen bleibt.
    }
  }

  /** Noch nicht bestätigte Ereignisse, in Sendereihenfolge. */
  offene(): EventEnvelope[] {
    return [...this.eintraege.values()].filter((e) => e.status === 'offen').sort(reihenfolge).map((e) => e.ereignis);
  }

  abgelehnte(): EventEnvelope[] {
    return [...this.eintraege.values()].filter((e) => e.status === 'abgelehnt').sort(reihenfolge).map((e) => e.ereignis);
  }

  anzahlOffen(): number {
    return this.offene().length;
  }

  /** Verzögerung bis zum nächsten Versuch nach `fehlversuche` Fehlern (exponentiell, gedeckelt). */
  verzoegerung(fehlversuche = this.fehlversuche): number {
    return Math.min(this.max, this.start * 2 ** Math.max(0, fehlversuche - 1));
  }

  /** Sendet alles Offene. Mehrere gleichzeitige Aufrufe teilen sich einen Lauf; Ereignisse, die währenddessen dazukommen, werden noch mitgenommen. */
  flush(): Promise<FlushErgebnis> {
    if (this.laeuft) {
      this.erneut = true;
      return this.laeuft;
    }
    this.laeuft = this.lauf().finally(() => {
      this.laeuft = null;
    });
    return this.laeuft;
  }

  stoppe(): void {
    this.gestoppt = true;
    this.loescheTimer();
  }

  weiter(): void {
    this.gestoppt = false;
  }

  private async lauf(): Promise<FlushErgebnis> {
    for (;;) {
      this.erneut = false;
      const r = await this.durchgang();
      if (r !== 'ok' || !this.erneut) return r;
    }
  }

  private async durchgang(): Promise<FlushErgebnis> {
    let authVersucht = false;
    for (;;) {
      const stapel = this.offene().slice(0, this.maxStapel);
      if (stapel.length === 0) {
        this.fehlversuche = 0;
        this.loescheTimer();
        return 'ok';
      }
      try {
        await this.opt.hochladen(stapel);
        await this.entferne(stapel.map((e) => e.id));
        this.fehlversuche = 0;
      } catch (e) {
        const art = e instanceof UploadFehler ? e.art : 'netz';
        if (art === 'auth') {
          if (!authVersucht && this.opt.erneuereAuth && (await this.opt.erneuereAuth())) {
            authVersucht = true;
            continue;
          }
          return this.spaeter();
        }
        if (art === 'ungueltig') {
          try {
            await this.sortiereAus(stapel);
          } catch {
            return this.spaeter();
          }
          continue;
        }
        return this.spaeter();
      }
    }
  }

  /** Der Server hat den Stapel abgelehnt: einzeln erneut senden, damit nur wirklich ungültige Ereignisse aussortiert werden. */
  private async sortiereAus(stapel: EventEnvelope[]): Promise<void> {
    if (stapel.length > 1) {
      for (const ev of stapel) {
        try {
          await this.opt.hochladen([ev]);
          await this.entferne([ev.id]);
        } catch (e) {
          if (e instanceof UploadFehler && e.art === 'ungueltig') await this.lehneAb(ev.id);
          else throw e;
        }
      }
      return;
    }
    const ev = stapel[0];
    if (ev) await this.lehneAb(ev.id);
  }

  private async lehneAb(id: string): Promise<void> {
    const e = this.eintraege.get(id);
    if (!e) return;
    e.status = 'abgelehnt';
    this.beiAenderung();
    try {
      await this.opt.speicher.schreibe(e);
    } catch {
      // egal
    }
  }

  private async entferne(ids: readonly string[]): Promise<void> {
    for (const id of ids) this.eintraege.delete(id);
    this.beiAenderung();
    try {
      await this.opt.speicher.loesche(ids);
    } catch {
      // egal
    }
  }

  private spaeter(): FlushErgebnis {
    this.fehlversuche++;
    if (!this.gestoppt && this.timer === null) {
      const setze = this.opt.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
      this.timer = setze(() => {
        this.timer = null;
        void this.flush().catch(() => undefined);
      }, this.verzoegerung());
    }
    return 'wiederholen';
  }

  private loescheTimer(): void {
    if (this.timer === null) return;
    (this.opt.loescheTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>)))(this.timer);
    this.timer = null;
  }

  private beiAenderung(): void {
    this.opt.beiAenderung?.();
  }
}

/** Server-Ereignisse (Resume) plus lokal noch offene, ohne Doppelte (nach ID). */
export function fuehreZusammen(vomServer: readonly EventEnvelope[], offen: readonly EventEnvelope[]): EventEnvelope[] {
  const ids = new Set(vomServer.map((e) => e.id));
  return [...vomServer, ...offen.filter((e) => !ids.has(e.id))];
}
