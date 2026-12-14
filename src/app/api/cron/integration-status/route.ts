import { isAuthorizedCronRequest } from '@/backend/services/cron/cron-utils';
import { runIntegrationStatusChecks } from '@/backend/services/integrations/integration-status-service';
import { NextRequest, NextResponse } from 'next/server';

export const maxDuration = 120;

/**
 * Fires every 10 minutes. The service decides whether a run is due:
 * hourly while everything is up, every 10 minutes while anything is down.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCronRequest(request.headers.get('authorization'), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const summary = await runIntegrationStatusChecks({ force: false });
    return NextResponse.json({
      code: 1,
      ran: summary.ran,
      reason: summary.reason,
      wentDown: summary.wentDown,
      recovered: summary.recovered,
      emailed: summary.emailed,
    });
  } catch (error) {
    console.error('[Cron] Integration status error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
