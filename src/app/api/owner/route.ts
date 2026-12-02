import { logEvent } from "@/backend/services/auditLog/audit-log";
import { addOwnerWithAdmin, getOwners } from "@/backend/services/company/owner-service";
import { DccVpnConfigError, PROXY_KEY_MAX, validateNewCompanyVpn } from "@/backend/services/mission/dcc-vpn-service";
import { getUserSession } from "@/lib/auth/server-session";
import { internalError, unauthorized, forbidden, zodError } from "@/lib/api-error";
import { E } from "@/lib/error-codes";
import { NextResponse } from "next/server";
import z from "zod";

const GET = async () => {
    try {
        const session = await getUserSession();
        if (!session) return unauthorized(E.AU001);

        if (session.user.role !== 'SUPERADMIN') {
            return forbidden(E.PX004);
        }

        const owners = await getOwners();
        return NextResponse.json({ code: 1, data: owners });
    } catch (err) {
        return internalError(E.SV001, err);
    }
}

const ownerValidation = z.object({
    owner_code: z.string().max(50).min(2, "Organization code must be at least 2 characters"),
    owner_name: z.string().max(255).min(2, "Organization name must be at least 2 characters"),
    owner_email: z.string().max(255).email("Invalid email format"),
    owner_website: z.string().max(255).url("Invalid website URL"),
    dcc_vpn_enabled: z.boolean().optional(),
    dcc_vpn_proxy_key: z.string().max(PROXY_KEY_MAX, `The proxy key must be at most ${PROXY_KEY_MAX} characters`).optional().nullable(),
});

const POST = async (req: Request) => {
    try {
        const session = await getUserSession();
        if (!session) return unauthorized(E.AU001);

        if (session.user.role !== 'SUPERADMIN') {
            return forbidden(E.PX004);
        }

        const body = await req.json();

        const validation = ownerValidation.safeParse(body);
        if (!validation.success) return zodError(E.VL001, validation.error);

        // VPN input is checked before anything is created, so a bad key never leaves a half-made company.
        try {
            validateNewCompanyVpn({ enabled: validation.data.dcc_vpn_enabled, proxyKey: validation.data.dcc_vpn_proxy_key });
        } catch (err) {
            if (err instanceof DccVpnConfigError) {
                return NextResponse.json({ code: 0, message: err.message }, { status: 400 });
            }
            throw err;
        }

        const result = await addOwnerWithAdmin({
            ...body,
            dcc_vpn_enabled: validation.data.dcc_vpn_enabled === true,
            dcc_vpn_proxy_key: validation.data.dcc_vpn_enabled ? validation.data.dcc_vpn_proxy_key : null,
        });


        logEvent({
            eventType: 'CREATE',
            entityType: 'company',
            entityId: result.owner.owner_id,
            description: `Created company '${result.owner.owner_name}' (${result.owner.owner_code})`,
            userId: session.user.userId,
            userName: session.user.fullname,
            userEmail: session.user.email,
            userRole: session.user.role,
            ownerId: session.user.ownerId,
            // Never the proxy key itself.
            metadata: { owner_code: result.owner.owner_code, dcc_vpn_enabled: validation.data.dcc_vpn_enabled === true },
        });

        return NextResponse.json({
            code: 1,
            message: 'Organization and admin created',
            data: result.owner,
            newCode: result.owner.owner_code,
            admin: {
                userId: result.admin.userId,
                emailSent: result.admin.emailSent,
            },
        });

    } catch (err) {
        return internalError(E.SV001, err);
    }
}

export { GET, POST };
