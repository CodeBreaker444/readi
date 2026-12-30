import { buildClientSystemZonesKmz } from '@/backend/services/system/client-system-service';
import { internalError } from '@/lib/api-error';
import { requireApiKey } from '@/lib/auth/api-key-auth';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';

const fail = (error: string, status: number) => NextResponse.json({ code: 0, status: 'ERROR', error }, { status });

/** KMZ file with the operation zones of one of the client's systems (DCC). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ systemId: string }> }) {
  try {
    const { session, error } = await requireApiKey(req);
    if (error) return error;
    if (!session!.client_id) return fail('This API key is not linked to a client', 403);

    const { systemId } = await params;
    const toolId = Number(systemId);
    if (!/^[1-9]\d{0,8}$/.test(systemId)) return fail('systemId must be a positive number', 400);

    const file = await buildClientSystemZonesKmz(session!.owner_id, session!.client_id, toolId);
    if (!file) return fail('No zones found for this system', 404);

    return new NextResponse(file.data, {
      headers: {
        'Content-Type': 'application/vnd.google-earth.kmz',
        'Content-Disposition': `attachment; filename="${file.filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('[GET /api/missions/systems/[systemId]/zones]', err);
    return internalError(E.SV001, err);
  }
}
