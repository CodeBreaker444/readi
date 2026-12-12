import { sendTestStatusEmail } from '@/backend/services/integrations/integration-status-service';
import { requireSuperAdmin } from '@/lib/auth/api-auth';
import { internalError } from '@/lib/api-error';
import { E } from '@/lib/error-codes';
import { NextResponse } from 'next/server';

export async function POST() {
  const { error } = await requireSuperAdmin();
  if (error) return error;
  try {
    const result = await sendTestStatusEmail();
    return NextResponse.json({ code: result.sent ? 1 : 0, data: result });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}
