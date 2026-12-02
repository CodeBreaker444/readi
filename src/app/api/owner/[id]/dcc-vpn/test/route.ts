import { testDccVpnConnection } from '@/backend/services/mission/dcc-vpn-service';
import { forbidden, internalError, notFound, unauthorized } from '@/lib/api-error';
import { getUserSession } from '@/lib/auth/server-session';
import { E } from '@/lib/error-codes';
import { prisma } from '@/lib/prisma';
import { NextResponse } from 'next/server';

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const session = await getUserSession();
        if (!session) return unauthorized(E.AU001);
        if (session.user.role !== 'SUPERADMIN') return forbidden(E.PX004);

        const { id } = await params;
        const ownerId = Number(id);
        if (!Number.isInteger(ownerId) || ownerId <= 0) return notFound(E.NF002);
        const owner = await prisma.owner.findUnique({ where: { owner_id: ownerId }, select: { owner_id: true } });
        if (!owner) return notFound(E.NF002);

        return NextResponse.json({ code: 1, data: await testDccVpnConnection(ownerId) });
    } catch (err) {
        return internalError(E.SV001, err);
    }
}
