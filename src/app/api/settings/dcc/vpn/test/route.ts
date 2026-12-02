import { testDccVpnConnection } from '@/backend/services/mission/dcc-vpn-service';
import { internalError } from '@/lib/api-error';
import { requireFullAccessRole } from '@/lib/auth/api-auth';
import { E } from '@/lib/error-codes';
import { NextResponse } from 'next/server';

export async function POST() {
  try {
    const { session, error } = await requireFullAccessRole();
    if (error) return error;
    return NextResponse.json({ code: 1, data: await testDccVpnConnection(session!.user.ownerId) });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}
