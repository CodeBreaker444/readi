'use server';

import { prisma } from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import { verifyFlytbaseTokenAndGetUser } from './flytbase-service';

export interface FlytbaseOrganization {
  id: number;
  name: string;
  org_id: string;
  api_token: string;
  created_at: Date | null;
  updated_at: Date | null;
  fk_client_id?: number | null;
}

export interface FlytbaseOrganizationWithClient extends FlytbaseOrganization {
  client: { client_id: number; client_name: string } | null;
}

export interface UserFlytbaseAccess {
  id: number;
  user_id: number;
  organization_id: number;
  created_at: Date | null;
  flytbase_organizations?: FlytbaseOrganization;
}

/**
 * Ensure a client belongs to the company before linking it to an organization.
 */
async function assertClientBelongsToCompany(clientId: number, companyId: number): Promise<void> {
  const client = await prisma.client.findFirst({
    where: { client_id: clientId, fk_owner_id: companyId },
    select: { client_id: true },
  });
  if (!client) {
    throw new Error('Invalid client: not found for this company');
  }
}

/**
 * Create a new FlytBase organization
 */
export async function createFlytbaseOrganization(
  name: string,
  orgId: string,
  apiToken: string,
  companyId: number,
  creatorUserId?: number,
  clientId?: number | null,
): Promise<FlytbaseOrganization> {
  if (!companyId || companyId <= 0) {
    throw new Error('Invalid company ID: must be a positive number');
  }

  if (clientId) await assertClientBelongsToCompany(clientId, companyId);

  await verifyFlytbaseTokenAndGetUser(apiToken, orgId);

  let organization;
  try {
    organization = await prisma.flytbase_organizations.create({
      data: {
        name: name.trim(),
        org_id: orgId.trim(),
        api_token: apiToken.trim(),
        fk_owner_id: companyId,
        fk_client_id: clientId ?? null,
      },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      throw new Error('An organization with this FlytBase Organization ID already exists.');
    }
    throw e;
  }

  // Grant the creating admin access immediately, otherwise the new organization
  // stays invisible (recent flights, FlytRelay sync) until someone grants access
  // separately via the Permissions screen.
  if (creatorUserId) {
    await prisma.user_flytbase_access.create({
      data: {
        user_id: creatorUserId,
        organization_id: organization.id,
        fk_owner_id: companyId,
      },
    });
  }

  return organization;
}

/**
 * Get all FlytBase organizations for a company
 */
export async function getAllFlytbaseOrganizations(companyId: number): Promise<FlytbaseOrganizationWithClient[]> {
  return prisma.flytbase_organizations.findMany({
    where: { fk_owner_id: companyId },
    orderBy: { created_at: 'desc' },
    include: { client: { select: { client_id: true, client_name: true } } },
  });
}

/**
 * Clients of a company, for the organization → client link dropdown.
 */
export async function getClientsForOrganizationLink(
  companyId: number,
): Promise<Array<{ client_id: number; client_name: string }>> {
  return prisma.client.findMany({
    where: { fk_owner_id: companyId },
    orderBy: { client_name: 'asc' },
    select: { client_id: true, client_name: true },
  });
}

/**
 * Resolve a mission's client: the mission's own client, falling back to its
 * planning's client. Scoped to the company: returns null when the mission is not
 * found for this company, and { clientId: null } when it has no client.
 */
export async function getMissionClient(
  missionId: number,
  companyId: number,
): Promise<{ clientId: number | null } | null> {
  const mission = await prisma.pilot_mission.findFirst({
    where: { pilot_mission_id: missionId, fk_owner_id: companyId },
    select: { fk_client_id: true, planning: { select: { fk_client_id: true } } },
  });
  if (!mission) return null;
  return { clientId: mission.fk_client_id ?? mission.planning?.fk_client_id ?? null };
}

/**
 * Get a specific FlytBase organization by ID
 */
export async function getFlytbaseOrganizationById(
  id: number,
): Promise<FlytbaseOrganization | null> {
  return prisma.flytbase_organizations.findUnique({
    where: { id },
  });
}

/**
 * Update a FlytBase organization
 */
export async function updateFlytbaseOrganization(
  id: number,
  companyId: number,
  updates: {
    name?: string;
    orgId?: string;
    apiToken?: string;
    /** null unlinks the client; undefined leaves it unchanged */
    clientId?: number | null;
  },
): Promise<FlytbaseOrganization> {
  // id comes from the client: only organizations of the caller's company may be edited.
  const existing = await prisma.flytbase_organizations.findFirst({
    where: { id, fk_owner_id: companyId },
    select: { org_id: true, api_token: true },
  });
  if (!existing) {
    throw new Error('FlytBase organization not found');
  }

  const { name, orgId, apiToken, clientId } = updates;
  const updateData: Prisma.flytbase_organizationsUncheckedUpdateInput = { updated_at: new Date() };

  if (name !== undefined) updateData.name = name.trim();
  if (orgId !== undefined) updateData.org_id = orgId.trim();
  if (apiToken !== undefined) updateData.api_token = apiToken.trim();

  // Re-verify whenever the credentials pair changes, using the effective values.
  const orgIdChanged = orgId !== undefined && orgId.trim() !== existing.org_id;
  if (apiToken !== undefined || orgIdChanged) {
    await verifyFlytbaseTokenAndGetUser(
      apiToken?.trim() ?? existing.api_token,
      orgId?.trim() ?? existing.org_id,
    );
  }

  if (clientId !== undefined) {
    if (clientId !== null) await assertClientBelongsToCompany(clientId, companyId);
    updateData.fk_client_id = clientId;
  }

  try {
    return await prisma.flytbase_organizations.update({
      where: { id },
      data: updateData,
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      throw new Error('An organization with this FlytBase Organization ID already exists.');
    }
    throw e;
  }
}

/**
 * Delete a FlytBase organization
 */
export async function deleteFlytbaseOrganization(id: number, companyId: number): Promise<void> {
  // id comes from the client: only organizations of the caller's company may be deleted.
  const { count } = await prisma.flytbase_organizations.deleteMany({
    where: { id, fk_owner_id: companyId },
  });
  if (count === 0) {
    throw new Error('FlytBase organization not found');
  }
}

/**
 * Get organizations accessible to a user
 */
export async function getUserFlytbaseOrganizations(
  userId: number,
  companyId: number,
): Promise<FlytbaseOrganization[]> {
  const accessRecords = await prisma.user_flytbase_access.findMany({
    where: {
      user_id: userId,
      flytbase_organizations: {
        fk_owner_id: companyId,
      },
    },
   include: {
    flytbase_organizations: true,
  },
  });

  return accessRecords.map((record) => record.flytbase_organizations);
}

/**
 * Grant a user access to an organization
 */
export async function grantUserFlytbaseAccess(
  userId: number,
  organizationId: number,
): Promise<UserFlytbaseAccess> {
  const organization = await prisma.flytbase_organizations.findUnique({
    where: { id: organizationId },
    select: { fk_owner_id: true },
  });

  if (!organization) {
    throw new Error('FlytBase organization not found');
  }

  return prisma.user_flytbase_access.create({
    data: {
      user_id: userId,
      organization_id: organizationId,
      fk_owner_id: organization.fk_owner_id!,
    },
    include: {
      flytbase_organizations: true,
    },
  });
}

/**
 * Revoke a user's access to an organization
 */
export async function revokeUserFlytbaseAccess(
  userId: number,
  organizationId: number,
): Promise<void> {
  await prisma.user_flytbase_access.deleteMany({
    where: {
      user_id: userId,
      organization_id: organizationId,
    },
  });
}

/**
 * Get all users with their FlytBase organization access for a company
 */
export async function getAllUsersWithFlytbaseAccess(companyId: number): Promise<
  Array<{ user_id: number; fullname: string; email: string; role: string; organizations: FlytbaseOrganization[] }>
> {
  const users = await prisma.public_users.findMany({
    where: { 
      fk_owner_id: companyId,
      user_role: { not: 'CLIENT' },
    },
    select: {
      user_id: true,
      first_name: true,
      last_name: true,
      email: true,
      user_role: true,
    },
  });

  const accessRecords = await prisma.user_flytbase_access.findMany({
    where: {
      user_id: { in: users.map(u => u.user_id) },
      flytbase_organizations: {
        fk_owner_id: companyId,
      },
    },
    include: {
      flytbase_organizations: true,
    },
  });

  const accessByUser = new Map<number, FlytbaseOrganization[]>();
  for (const record of accessRecords) {
    if (record.flytbase_organizations) {
      const existing = accessByUser.get(record.user_id) ?? [];
      existing.push(record.flytbase_organizations);
      accessByUser.set(record.user_id, existing);
    }
  }

  return users.map((user) => ({
    user_id: user.user_id,
    fullname: [user.first_name, user.last_name].filter(Boolean).join(' ') || user.email || `User ${user.user_id}`,
    email: user.email ?? '',
    role: user.user_role ?? 'USER',
    organizations: accessByUser.get(user.user_id) ?? [],
  }));
}
/**
 * Get FlytBase credentials for a specific organization, scoped to the caller's
 * company. organizationId comes from the client, so an org belonging to another
 * company must resolve to null rather than hand out that company's API token.
 */
export async function getOrganizationCredentials(
  organizationId: number,
  ownerId: number,
): Promise<{ token: string; orgId: string } | null> {
  const organization = await prisma.flytbase_organizations.findFirst({
    where: { id: organizationId, fk_owner_id: ownerId },
    select: { api_token: true, org_id: true },
  });

  if (!organization) return null;

  return {
    token: organization.api_token,
    orgId: organization.org_id,
  };
}

/**
 * Get FlytBase credentials for a user (from their accessible organizations)
 * Returns the first available organization's credentials
 */
export async function getUserFlytbaseCredentials(
  userId: number,
): Promise<{ token: string; orgId: string; organizationId: number } | null> {
  const accessRecord = await prisma.user_flytbase_access.findFirst({
    where: { user_id: userId },
    include: {
      flytbase_organizations: true,
    },
  });

  if (!accessRecord || !accessRecord.flytbase_organizations) return null;

  return {
    token: accessRecord.flytbase_organizations.api_token,
    orgId: accessRecord.flytbase_organizations.org_id,
    organizationId: accessRecord.flytbase_organizations.id,
  };
}

/**
 * Get all FlytBase credentials for a user (all accessible organizations)
 * Returns an array of all organization credentials the user has access to
 * based on organization assignments
 */
export async function getAllUserFlytbaseCredentials(
  userId: number,
): Promise<Array<{ orgName: string; token: string; orgId: string; organizationId: number }>> {
  const accessRecords = await prisma.user_flytbase_access.findMany({
    where: { user_id: userId },
    include: {
      flytbase_organizations: true,
    },
  });

  return accessRecords
    .filter((record) => record.flytbase_organizations)
    .map((record) => ({
      orgName: record.flytbase_organizations.name,
      token: record.flytbase_organizations.api_token,
      orgId: record.flytbase_organizations.org_id,
      organizationId: record.flytbase_organizations.id,
    }));
}
