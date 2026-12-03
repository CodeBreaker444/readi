import {
  getMissionClient,
  getUserFlytbaseOrganizations,
} from '@/backend/services/integrations/flytbase-organization-service';
import { internalError } from '@/lib/api-error';
import { requireAuth } from '@/lib/auth/api-auth';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';

/**
 * Organizations the user can access.
 *
 * With ?missionId=, only the organizations linked to the mission's client are
 * returned (for a mission without a client: the organizations not linked to any
 * client), and default_organization_id names the one to preselect.
 */
export async function GET(req: NextRequest) {
  try {
    const { session, error } = await requireAuth();
    if (error) return error;

    const organizations = await getUserFlytbaseOrganizations(session!.user.userId, session!.user.ownerId);
    let transformedOrgs = organizations.map((org) => ({
      organization_id: org.id,
      org_name: org.name,
      org_id: org.org_id,
      client_id: org.fk_client_id ?? null,
    }));

    let defaultOrganizationId: number | null = null;
    const missionIdParam = req.nextUrl.searchParams.get('missionId');
    if (missionIdParam !== null) {
      const missionId = Number(missionIdParam);
      const mission = Number.isInteger(missionId) && missionId > 0
        ? await getMissionClient(missionId, session!.user.ownerId)
        : null;
      // Unknown or foreign mission: list nothing rather than every organization.
      transformedOrgs = mission
        ? transformedOrgs.filter((o) => o.client_id === mission.clientId)
        : [];
      defaultOrganizationId = transformedOrgs[0]?.organization_id ?? null;
    }

    return NextResponse.json({
      success: true,
      organizations: transformedOrgs,
      default_organization_id: defaultOrganizationId,
    });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}
