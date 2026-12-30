import { listClientSystems } from '@/backend/services/system/client-system-service';
import { internalError } from '@/lib/api-error';
import { requireApiKey } from '@/lib/auth/api-key-auth';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';

/** The systems of the client whose API key is used (DCC). */
export async function GET(req: NextRequest) {
  try {
    const { session, error } = await requireApiKey(req);
    if (error) return error;
    if (!session!.client_id) {
      return NextResponse.json({ code: 0, status: 'ERROR', error: 'This API key is not linked to a client' }, { status: 403 });
    }

    const systems = (await listClientSystems(session!.owner_id, session!.client_id)).map((s) => ({
      systemId: s.id,
      code: s.code,
      name: s.name,
      latitude: s.lat,
      longitude: s.lng,
      hasZones: s.hasZones,
    }));

    return NextResponse.json({
      code: 1,
      status: 'SUCCESS',
      systems,
      timestamp: Math.floor(Date.now() / 1000),
      dataRows: systems.length,
    });
  } catch (err) {
    console.error('[GET /api/missions/systems]', err);
    return internalError(E.SV001, err);
  }
}
