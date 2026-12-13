'use client';

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { statusMeta } from './theme';
import type { CheckStatus, TFn } from './types';

const HINT_KEYS: Record<CheckStatus | 'PENDING', string> = {
  UP: 'statusPage.statusHint.up',
  DOWN: 'statusPage.statusHint.down',
  NOT_CONFIGURED: 'statusPage.statusHint.notConfigured',
  PAUSED: 'statusPage.statusHint.paused',
  PENDING: 'statusPage.statusHint.pending',
};

interface Props {
  status: CheckStatus | null;
  t: TFn;
  /** The check's own message, shown as the specific reason (e.g. why it is N/A). */
  reason?: string | null;
}

/** Status badge; hovering explains what the status means and, for a single check, why. */
export default function StatusPill({ status, t, reason }: Props) {
  const meta = statusMeta(status);

  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            className={`inline-flex cursor-help items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold border ${meta.pill}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${meta.dot} ${status === 'DOWN' ? 'animate-pulse' : ''}`} />
            {t(meta.labelKey)}
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs text-xs">
          <p>{t(HINT_KEYS[status ?? 'PENDING'])}</p>
          {reason && status !== 'UP' && (
            <p className="mt-1 opacity-80">
              {t('statusPage.statusHint.reason')}: {reason}
            </p>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
