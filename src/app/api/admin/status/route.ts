import {
  getStatusConfigView,
  getStatusOverview,
  runIntegrationStatusChecks,
} from '@/backend/services/integrations/integration-status-service';
import { requireSuperAdmin } from '@/lib/auth/api-auth';
import { internalError } from '@/lib/api-error';
import { E } from '@/lib/error-codes';
import { NextResponse } from 'next/server';

export const maxDuration = 120;

export async function GET() {
  const { error } = await requireSuperAdmin();
  if (error) return error;
  try {
    const [overview, config] = await Promise.all([getStatusOverview(), getStatusConfigView()]);
    return NextResponse.json({ code: 1, data: { ...overview, config } });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}

export async function POST() {
  const { error } = await requireSuperAdmin();
  if (error) return error;
  try {
    const summary = await runIntegrationStatusChecks({ force: true });
    const overview = await getStatusOverview();
    return NextResponse.json({ code: 1, data: { summary, ...overview } });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}
