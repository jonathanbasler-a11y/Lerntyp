/** Live-Kanal-Verteiler im Prozess (SSE). Ein einzelner API-Prozess genügt für den Pilot (03 §3.2). */
export type BusNachricht =
  | { art: 'stand'; klasseId: string; sitzungId: string; daten: unknown }
  | { art: 'live'; klasseId: string; sitzungId: string; daten: unknown };

export interface Abonnent {
  klasseId: string;
  sitzungId: string;
  rolle: 'lehrkraft' | 'kind';
  senden: (ereignis: string, daten: unknown) => void;
}

export class Bus {
  private readonly abonnenten = new Set<Abonnent>();

  abonnieren(a: Abonnent): () => void {
    this.abonnenten.add(a);
    return () => this.abonnenten.delete(a);
  }

  /** `stand` geht an Lehrkraft und Kinder der Sitzung, `live` (Fortschritt) nur an die Lehrkraft. */
  veroeffentliche(n: BusNachricht): void {
    for (const a of this.abonnenten) {
      if (a.klasseId !== n.klasseId || a.sitzungId !== n.sitzungId) continue;
      if (n.art === 'live' && a.rolle !== 'lehrkraft') continue;
      a.senden(n.art, n.daten);
    }
  }

  get anzahl(): number {
    return this.abonnenten.size;
  }

  schliesseAlle(): void {
    this.abonnenten.clear();
  }
}
