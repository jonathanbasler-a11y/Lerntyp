import { useEffect, useState } from 'react';
import type { LiveClient } from '../../api/live';

/** Rendert neu, wenn sich im Live-Adapter etwas ändert (Verbindung, Stand, Anmeldung). */
export function useAenderung(client: LiveClient): void {
  const [, setZaehler] = useState(0);
  useEffect(() => client.abonniere(() => setZaehler((n) => n + 1)), [client]);
}

/** Sortiert Aliasse nach Tiername und Nummer. */
export const nachAlias = (a: string, b: string): number => a.localeCompare(b, 'de');
