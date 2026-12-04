import { logEvent } from '@/backend/services/auditLog/audit-log';
import {
    DccVpnConfigError,
    getDccVpnSettings,
    PROXY_KEY_MAX,
    updateDccVpnSettings,
} from '@/backend/services/mission/dcc-vpn-service';
import { forbidden, internalError, notFound, unauthorized } from '@/lib/api-error';
import { getUserSession } from '@/lib/auth/server-session';
import { E } from '@/lib/error-codes';
import { prisma } from '@/lib/prisma';
import { NextResponse } from 'next/server';
import z from 'zod';

async function resolveOwnerId(params: Promise<{ id: string }>): Promise<number | null> {
    const { id } = await params;
    const ownerId = Number(id);
    if (!Number.isInteger(ownerId) || ownerId <= 0) return null;
    const owner = await prisma.owner.findUnique({ where: { owner_id: ownerId }, select: { owner_id: true } });
    return owner ? ownerId : null;
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const session = await getUserSession();
        if (!session) return unauthorized(E.AU001);
        if (session.user.role !== 'SUPERADMIN') return forbidden(E.PX004);

        const ownerId = await resolveOwnerId(params);
        if (!ownerId) return notFound(E.NF002);

        return NextResponse.json({ code: 1, data: await getDccVpnSettings(ownerId) });
    } catch (err) {
        return internalError(E.SV001, err);
    }
}

const schema = z.object({
    enabled: z.boolean(),
    /** New key; omit / null / blank to keep the stored one. */
    proxy_key: z.string().max(PROXY_KEY_MAX, `The proxy key must be at most ${PROXY_KEY_MAX} characters`).optional().nullable(),
});

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const session = await getUserSession();
        if (!session) return unauthorized(E.AU001);
        if (session.user.role !== 'SUPERADMIN') return forbidden(E.PX004);

        const ownerId = await resolveOwnerId(params);
        if (!ownerId) return notFound(E.NF002);

        const parsed = schema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            const msg = parsed.error.issues.map((i) => i.message).join(', ');
            return NextResponse.json({ code: 0, message: msg }, { status: 400 });
        }

        const before = await getDccVpnSettings(ownerId);
        const keyChanged = !!parsed.data.proxy_key?.trim();
        const data = await updateDccVpnSettings(ownerId, {
            enabled: parsed.data.enabled,
            proxyKey: parsed.data.proxy_key,
        });

        const changes = [
            before.enabled !== data.enabled ? (data.enabled ? 'enabled' : 'disabled') : null,
            keyChanged ? 'proxy key updated' : null,
        ].filter(Boolean);
        logEvent({
            eventType: 'UPDATE',
            entityType: 'company',
            entityId: ownerId,
            description: `DCC VPN settings updated${changes.length ? ` (${changes.join(', ')})` : ''}`,
            userId: session.user.userId,
            userName: session.user.fullname,
            userEmail: session.user.email,
            userRole: session.user.role,
            ownerId: session.user.ownerId,
            // Never the key itself.
            metadata: { enabled: data.enabled, key_last4: data.key_last4, key_changed: keyChanged },
        });

        return NextResponse.json({ code: 1, message: 'VPN settings saved', data });
    } catch (err) {
        if (err instanceof DccVpnConfigError) {
            return NextResponse.json({ code: 0, message: err.message }, { status: 400 });
        }
        return internalError(E.SV001, err);
    }
}
