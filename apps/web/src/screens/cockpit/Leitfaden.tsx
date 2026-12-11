import { t, type TextKey } from '../../text';

const LEITFADEN_SCHRITTE = [1, 2, 3, 4, 5] as const;

/** Gesprächsleitfaden nur auf dem Lehrkraftgerät, nie am Beamer: Kinder sollen das erwartete Ergebnis nicht vorher lesen (02 §7.2). */
export function Leitfaden({ offen }: { offen: boolean }) {
  return (
    <details className="leitfaden" open={offen} data-testid="leitfaden">
      <summary>{t('leitfaden.titel')}</summary>
      <ol>
        {LEITFADEN_SCHRITTE.map((n) => (
          <li key={n}>
            <strong>{t(`leitfaden.${n}.titel` as TextKey)}</strong> {t(`leitfaden.${n}.text` as TextKey)}
          </li>
        ))}
      </ol>
    </details>
  );
}
