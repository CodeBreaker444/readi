import { getDccVpnSettings } from '@/backend/services/mission/dcc-vpn-service';
import { internalError } from '@/lib/api-error';
import { requireFullAccessRole } from '@/lib/auth/api-auth';
import { E } from '@/lib/error-codes';
import { NextResponse } from 'next/server';

export async function GET() {
  try {
    const { session, error } = await requireFullAccessRole();
    if (error) return error;
    const s = await getDccVpnSettings(session!.user.ownerId);
    return NextResponse.json({ code: 1, data: { enabled: s.enabled, key_last4: s.key_last4, proxy_urls: s.proxy_urls } });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}
