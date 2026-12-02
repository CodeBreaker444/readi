import { env } from '@/backend/config/env';
import { prisma } from '@/lib/prisma';
import { BUCKET, deleteFileFromS3, getFileBufferFromS3, getPresignedDownloadUrl, s3 } from '@/lib/s3Client';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import bcrypt from 'bcrypt';
import { sendAdminPasswordChangedEmail, sendUserActivationEmail } from '../../../../lib/resend/mail';
import { ensureSupportAdmin, EXCLUDE_SUPPORT_ADMIN } from './support-admin';
import { generateActivationToken, generateUniqueCode } from '../user/user-management';
import { ALL_FEATURE_KEYS, DEFAULT_ROLE_FEATURE_ACCESS, MATRIX_ROLES } from '@/lib/auth/feature-permissions-types';
import { updateDccVpnSettings } from '../mission/dcc-vpn-service';

export interface OwnerData {
    owner_id: number;
    owner_code: string;
    support_access_code?: string | null;
    owner_name: string;
    owner_address: string | null;
    owner_phone: string | null;
    owner_email: string;
    owner_website: string;
    owner_active: string;
    drone_atc_enabled: boolean;
    d_flight_enabled: boolean;
    flytrelay_enabled: boolean;
    email_notifications_enabled: boolean;
    operation_email_enabled: boolean;
    system_email_enabled: boolean;
    training_email_enabled: boolean;
    easa_operator_code: string | null;
    daily_email_limit: number | null;
    owner_logo: string | null;
    owner_logo_url?: string | null;
    created_at: string;
}

export interface AddOwnerWithAdminPayload {
    owner_code: string;
    owner_name: string;
    owner_legal_name?: string;
    owner_type?: string;
    owner_address?: string;
    owner_city?: string;
    owner_state?: string;
    owner_postal_code?: string;
    owner_phone?: string;
    owner_email: string;
    owner_website: string;
    owner_active: string;
    drone_atc_enabled?: boolean;
    d_flight_enabled?: boolean;
    flytrelay_enabled?: boolean;
    email_notifications_enabled?: boolean;
    operation_email_enabled?: boolean;
    system_email_enabled?: boolean;
    training_email_enabled?: boolean;
    easa_operator_code?: string;
    tax_id?: string;
    registration_number?: string;
    license_number?: string;
    license_expiry?: string;
    admin_username: string;
    admin_fullname: string;
    admin_email: string;
    admin_phone?: string;
    admin_timezone?: string;
    dcc_vpn_enabled?: boolean;
    dcc_vpn_proxy_key?: string | null;
}

export interface AddOwnerPayload {
    owner_code: string;
    owner_name: string;
    owner_address?: string;
    owner_phone?: string;
    owner_email: string;
    owner_website: string;
    owner_active: string;
}

export interface UpdateOwnerPayload {
    owner_code?: string;
    owner_name: string;
    owner_legal_name?: string | null;
    owner_type?: string | null;
    owner_address?: string | null;
    owner_city?: string | null;
    owner_state?: string | null;
    owner_postal_code?: string | null;
    owner_phone?: string | null;
    owner_email: string;
    owner_website: string;
    owner_active: string;
    drone_atc_enabled?: boolean;
    d_flight_enabled?: boolean;
    flytrelay_enabled?: boolean;
    email_notifications_enabled?: boolean;
    operation_email_enabled?: boolean;
    system_email_enabled?: boolean;
    training_email_enabled?: boolean;
    easa_operator_code?: string | null;
    daily_email_limit?: number | null;
    tax_id?: string | null;
    registration_number?: string | null;
    license_number?: string | null;
    license_expiry?: string | null;
}

export interface OwnerMetrics {
    total_users: number;
    active_users: number;
    inactive_users: number;
    users_by_role: Record<string, number>;
    storage_bytes: number;
    storage_file_count: number;
}

export interface OwnerWithAdmin extends OwnerData {
    admin_user?: {
        user_id: number;
        username: string;
        email: string;
        first_name: string;
        last_name: string;
        phone: string | null;
        user_active: string;
    } | null;
}

export async function getOwners(): Promise<OwnerWithAdmin[]> {
    const owners = await prisma.owner.findMany({
        orderBy: { created_at: 'desc' },
        include: {
            user_owner: {
                where: { relationship_type: 'OWNER_ADMIN', is_primary: true },
                select: {
                    fk_owner_id: true,
                    users: {
                        select: {
                            user_id: true,
                            username: true,
                            email: true,
                            first_name: true,
                            last_name: true,
                            phone: true,
                            user_active: true,
                        },
                    },
                },
            },
        },
    });

    return Promise.all(owners.map(async (owner) => {
        const { user_owner, ...ownerData } = owner;
        const adminRel = user_owner[0];

        let owner_logo_url: string | null = null;
        if (ownerData.owner_logo?.startsWith('logos/')) {
            try {
                owner_logo_url = await getPresignedDownloadUrl(ownerData.owner_logo, 3600);
            } catch {
                owner_logo_url = null;
            }
        }

        return {
            ...ownerData,
            owner_logo_url,
            created_at: ownerData.created_at?.toISOString() ?? '',
            admin_user: adminRel?.users
                ? {
                      user_id: adminRel.users.user_id,
                      username: adminRel.users.username ?? '',
                      email: adminRel.users.email ?? '',
                      first_name: adminRel.users.first_name ?? '',
                      last_name: adminRel.users.last_name ?? '',
                      phone: adminRel.users.phone ?? null,
                      user_active: adminRel.users.user_active ?? '',
                  }
                : null,
        } as unknown as OwnerWithAdmin;
    }));
}

export async function getOwnerById(id: string): Promise<OwnerWithAdmin | null> {
    const ownerId = parseInt(id);

    const owner = await prisma.owner.findUnique({
        where: { owner_id: ownerId },
        include: {
            user_owner: {
                where: { relationship_type: 'OWNER_ADMIN', is_primary: true },
                select: {
                    users: {
                        select: {
                            user_id: true,
                            username: true,
                            email: true,
                            first_name: true,
                            last_name: true,
                            phone: true,
                            user_active: true,
                        },
                    },
                },
                take: 1,
            },
        },
    });

    if (!owner) return null;

    const { user_owner, ...ownerData } = owner;
    const adminRel = user_owner[0];

    // Companies created before the support admin existed get theirs the first time they're opened.
    const support_access_code = await ensureSupportAdmin(ownerId);

    let owner_logo_url: string | null = null;
    if (ownerData.owner_logo?.startsWith('logos/')) {
        try {
            owner_logo_url = await getPresignedDownloadUrl(ownerData.owner_logo, 3600);
        } catch {
            owner_logo_url = null;
        }
    }

    return {
        ...ownerData,
        support_access_code,
        owner_logo_url,
        created_at: ownerData.created_at?.toISOString() ?? '',
        admin_user: adminRel?.users
            ? {
                  user_id: adminRel.users.user_id,
                  username: adminRel.users.username ?? '',
                  email: adminRel.users.email ?? '',
                  first_name: adminRel.users.first_name ?? '',
                  last_name: adminRel.users.last_name ?? '',
                  phone: adminRel.users.phone ?? null,
                  user_active: adminRel.users.user_active ?? '',
              }
            : null,
    } as unknown as OwnerWithAdmin;
}

export async function getOwnerMetrics(id: string): Promise<OwnerMetrics> {
    const ownerId = parseInt(id);

    const users = await prisma.public_users.findMany({
        where: { fk_owner_id: ownerId, ...EXCLUDE_SUPPORT_ADMIN },
        select: { user_id: true, user_active: true, user_role: true },
    });

    const total_users = users.length;
    const active_users = users.filter((u) => u.user_active === 'Y').length;
    const inactive_users = total_users - active_users;

    const users_by_role: Record<string, number> = {};
    for (const u of users) {
        if (u.user_role) {
            users_by_role[u.user_role] = (users_by_role[u.user_role] ?? 0) + 1;
        }
    }

    const [lucAgg, evalAgg, maintAgg, repoAgg] = await Promise.all([
        // LUC document revisions 
        prisma.luc_document_rev.aggregate({
            where: { luc_document: { fk_owner_id: ownerId, document_active: 'Y' } },
            _sum: { file_size: true },
            _count: { revision_id: true },
        }),

        // Evaluation files  
        prisma.evaluation_file.aggregate({
            where: { evaluation: { fk_owner_id: ownerId } },
            _sum: { file_size: true },
            _count: { file_id: true },
        }),

        // Maintenance ticket attachments  
        prisma.maintenance_ticket_attachment.aggregate({
            where: { maintenance_ticket: { fk_owner_id: ownerId } },
            _sum: { file_size: true },
            _count: { attachment_id: true },
        }),

        // Repository files 
        prisma.repository_file.aggregate({
            where: { fk_owner_id: ownerId },
            _sum: { file_size: true },
            _count: { file_id: true },
        }),
    ]);

    const storage_bytes =
        Number(lucAgg._sum.file_size ?? 0) +
        Number(evalAgg._sum.file_size ?? 0) +
        Number(maintAgg._sum.file_size ?? 0) +
        Number(repoAgg._sum.file_size ?? 0);

    const storage_file_count =
        (lucAgg._count.revision_id ?? 0) +
        (evalAgg._count.file_id ?? 0) +
        (maintAgg._count.attachment_id ?? 0) +
        (repoAgg._count.file_id ?? 0);

    return { total_users, active_users, inactive_users, users_by_role, storage_bytes, storage_file_count };
}

export async function updateOwner(id: string, payload: UpdateOwnerPayload) {
    const ownerId = parseInt(id);

    const current = await prisma.owner.findUnique({
        where: { owner_id: ownerId },
        select: { owner_active: true, owner_code: true },
    });

    if (payload.owner_code && payload.owner_code !== current?.owner_code) {
        const taken = await prisma.owner.findFirst({
            where: {
                owner_code: { equals: payload.owner_code, mode: 'insensitive' },
                owner_id: { not: ownerId },
            },
            select: { owner_id: true },
        });
        if (taken) throw new Error('This company code is already in use');
    }

    const updated = await prisma.owner.update({
        where: { owner_id: ownerId },
        data: {
            ...(payload.owner_code ? { owner_code: payload.owner_code } : {}),
            owner_name: payload.owner_name,
            owner_legal_name: payload.owner_legal_name ?? null,
            owner_type: payload.owner_type ?? null,
            owner_address: payload.owner_address ?? null,
            owner_city: payload.owner_city ?? null,
            owner_state: payload.owner_state ?? null,
            owner_postal_code: payload.owner_postal_code ?? null,
            owner_phone: payload.owner_phone ?? null,
            owner_email: payload.owner_email,
            owner_website: payload.owner_website,
            owner_active: payload.owner_active,
            drone_atc_enabled: payload.drone_atc_enabled ?? false,
            d_flight_enabled: payload.d_flight_enabled ?? false,
            flytrelay_enabled: payload.flytrelay_enabled ?? false,
            email_notifications_enabled: payload.email_notifications_enabled ?? false,
            operation_email_enabled: payload.operation_email_enabled ?? false,
            system_email_enabled: payload.system_email_enabled ?? false,
            training_email_enabled: payload.training_email_enabled ?? false,
            easa_operator_code: payload.easa_operator_code ?? null,
            daily_email_limit: payload.daily_email_limit ?? 100,
            tax_id: payload.tax_id ?? null,
            registration_number: payload.registration_number ?? null,
            license_number: payload.license_number ?? null,
            license_expiry: payload.license_expiry ? new Date(payload.license_expiry) : null,
        },
    });

    // Reactivate all company users when transitioning from disabled to active
    if (current?.owner_active === 'N' && payload.owner_active === 'Y') {
        await Promise.all([
            prisma.public_users.updateMany({
                where: { fk_owner_id: ownerId },
                data: { user_active: 'Y' },
            }),
            prisma.user_owner.updateMany({
                where: { fk_owner_id: ownerId },
                data: { is_active: true },
            }),
        ]);
    }

    return updated as unknown as OwnerData;
}

export async function updateCompanyEasaCode(ownerId: number, easaCode: string | null): Promise<void> {
    await prisma.owner.update({
        where: { owner_id: ownerId },
        data: { easa_operator_code: easaCode ?? null },
    });
}

function buildOwnerLogoS3Key(ownerId: number, originalName: string): string {
    const ext = originalName.split('.').pop() ?? 'png';
    return `logos/${ownerId}/${Date.now()}.${ext}`;
}

export async function uploadOwnerLogo(ownerId: number, file: File): Promise<{ logoUrl: string | null }> {
    const current = await prisma.owner.findUnique({
        where: { owner_id: ownerId },
        select: { owner_logo: true },
    });

    if (current?.owner_logo?.startsWith('logos/')) {
        try {
            await deleteFileFromS3(current.owner_logo);
        } catch {
            // Non-fatal: old file may already be gone
        }
    }

    const s3Key = buildOwnerLogoS3Key(ownerId, file.name);
    const buffer = Buffer.from(await file.arrayBuffer());

    await s3.send(
        new PutObjectCommand({
            Bucket: BUCKET,
            Key: s3Key,
            Body: buffer,
            ContentType: file.type || 'image/png',
            ServerSideEncryption: 'AES256',
        }),
    );

    await prisma.owner.update({
        where: { owner_id: ownerId },
        data: { owner_logo: s3Key },
    });

    let logoUrl: string | null = null;
    try {
        logoUrl = await getPresignedDownloadUrl(s3Key, 3600);
    } catch {
        logoUrl = null;
    }

    return { logoUrl };
}

export async function deleteOwnerLogo(ownerId: number): Promise<void> {
    const current = await prisma.owner.findUnique({
        where: { owner_id: ownerId },
        select: { owner_logo: true },
    });

    if (current?.owner_logo?.startsWith('logos/')) {
        try {
            await deleteFileFromS3(current.owner_logo);
        } catch {
            // Non-fatal: file may already be gone
        }
    }

    await prisma.owner.update({
        where: { owner_id: ownerId },
        data: { owner_logo: null },
    });
}

/** Base64 data URL for embedding the company logo directly into a generated PDF (e.g. the QTB report). */
export async function getOwnerLogoDataUrl(ownerId: number): Promise<string | null> {
    const owner = await prisma.owner.findUnique({
        where: { owner_id: ownerId },
        select: { owner_logo: true },
    });

    if (!owner?.owner_logo?.startsWith('logos/')) return null;

    try {
        const { buffer, contentType } = await getFileBufferFromS3(owner.owner_logo);
        return `data:${contentType ?? 'image/png'};base64,${buffer.toString('base64')}`;
    } catch {
        return null;
    }
}

export async function deleteOwner(id: string, deletedByUserId: number) {
    const ownerId = parseInt(id);

    const owner = await prisma.owner.findUnique({ where: { owner_id: ownerId } });
    if (!owner) throw new Error('Organization not found');

    const users = await prisma.public_users.findMany({
        where: { fk_owner_id: ownerId },
        select: {
            user_id: true,
            username: true,
            email: true,
            first_name: true,
            last_name: true,
            phone: true,
            user_role: true,
            user_type: true,
            fk_owner_id: true,
            created_at: true,
        },
    });

    await prisma.deleted_owner.create({
        data: {
            owner_id: owner.owner_id,
            owner_code: owner.owner_code,
            owner_name: owner.owner_name,
            owner_legal_name: owner.owner_legal_name,
            owner_type: owner.owner_type,
            owner_address: owner.owner_address,
            owner_city: owner.owner_city,
            owner_state: owner.owner_state,
            owner_postal_code: owner.owner_postal_code,
            fk_country_id: owner.fk_country_id,
            owner_phone: owner.owner_phone,
            owner_email: owner.owner_email,
            owner_website: owner.owner_website,
            owner_logo: owner.owner_logo,
            owner_active: owner.owner_active,
            tax_id: owner.tax_id,
            registration_number: owner.registration_number,
            license_number: owner.license_number,
            license_expiry: owner.license_expiry,
            original_created_at: owner.created_at,
            deleted_by_user_id: deletedByUserId,
        },
    });

    if (users.length > 0) {
        await prisma.deleted_user.createMany({
            data: users.map((user) => ({
                user_id: user.user_id,
                username: user.username,
                email: user.email,
                first_name: user.first_name,
                last_name: user.last_name,
                phone: user.phone,
                user_role: user.user_role,
                user_type: user.user_type,
                fk_owner_id: user.fk_owner_id,
                owner_code: owner.owner_code,
                owner_name: owner.owner_name,
                original_created_at: user.created_at,
                deleted_by_user_id: deletedByUserId,
            })),
            skipDuplicates: true,
        }).catch((e) => console.error('Failed to archive users:', e));

        const userIds = users.map((u) => u.user_id);

        await Promise.all([
            prisma.public_users.updateMany({
                where: { user_id: { in: userIds } },
                data: { user_active: 'N' },
            }).catch((e) => console.error('Failed to deactivate users:', e)),

            prisma.user_owner.updateMany({
                where: { fk_owner_id: ownerId },
                data: { is_active: false },
            }).catch((e) => console.error('Failed to deactivate user_owner:', e)),
        ]);
    }

    await prisma.owner.update({
        where: { owner_id: ownerId },
        data: { owner_active: 'N' },
    });

    return true;
}

/** Seeds the default per-role feature permission matrix for a newly created company. */
export async function seedDefaultRolePermissions(ownerId: number): Promise<void> {
    const rows = MATRIX_ROLES.flatMap((role) =>
        ALL_FEATURE_KEYS
            .filter((feature_key) => DEFAULT_ROLE_FEATURE_ACCESS[role]?.[feature_key] !== undefined)
            .map((feature_key) => ({
                fk_owner_id: ownerId,
                role,
                feature_key,
                access: DEFAULT_ROLE_FEATURE_ACCESS[role]![feature_key]!,
            })),
    );

    await prisma.role_feature_permission.createMany({
        data: rows,
        skipDuplicates: true,
    });
}

export async function addOwnerWithAdmin(payload: AddOwnerWithAdminPayload) {
    const existing = await prisma.owner.findFirst({
        where: { owner_code: payload.owner_code },
        select: { owner_id: true },
    });
    if (existing) throw new Error('Organization code already exists');

    const existingUser = await prisma.public_users.findFirst({
        where: {
            OR: [
                { email: { equals: payload.admin_email, mode: 'insensitive' } },
                { username: payload.admin_username },
            ],
        },
        select: { user_id: true, email: true, username: true },
    });

    if (existingUser) {
        if (existingUser.email?.toLowerCase() === payload.admin_email.toLowerCase()) {
            throw new Error('Admin email is already registered');
        }
        if (existingUser.username === payload.admin_username) {
            throw new Error('Admin username is already taken');
        }
    }

    const owner = await prisma.owner.create({
        data: {
            owner_code: payload.owner_code,
            owner_name: payload.owner_name,
            owner_legal_name: payload.owner_legal_name || null,
            owner_type: payload.owner_type || null,
            owner_address: payload.owner_address || null,
            owner_city: payload.owner_city || null,
            owner_state: payload.owner_state || null,
            owner_postal_code: payload.owner_postal_code || null,
            owner_phone: payload.owner_phone || null,
            owner_email: payload.owner_email,
            owner_website: payload.owner_website,
            owner_active: payload.owner_active,
            drone_atc_enabled: payload.drone_atc_enabled ?? false,
            d_flight_enabled: payload.d_flight_enabled ?? false,
            flytrelay_enabled: payload.flytrelay_enabled ?? false,
            email_notifications_enabled: payload.email_notifications_enabled ?? false,
            operation_email_enabled: payload.operation_email_enabled ?? false,
            system_email_enabled: payload.system_email_enabled ?? false,
            tax_id: payload.tax_id || null,
            registration_number: payload.registration_number || null,
            license_number: payload.license_number || null,
            license_expiry: payload.license_expiry ? new Date(payload.license_expiry) : null,
        },
    });

    try {
        // DCC VPN proxy, once the owner row exists. A failure rolls the company back (catch below);
        // the dcc_vpn_config row is removed with it (ON DELETE CASCADE).
        if (payload.dcc_vpn_enabled) {
            await updateDccVpnSettings(owner.owner_id, { enabled: true, proxyKey: payload.dcc_vpn_proxy_key });
        }

        await seedDefaultRolePermissions(owner.owner_id);
        const support_access_code = await ensureSupportAdmin(owner.owner_id, payload.admin_timezone || 'IST');

        const uid = generateUniqueCode();
        const key = generateActivationToken(128);
        const nameParts = payload.admin_fullname.trim().split(' ');
        const firstName = nameParts[0] || '';
        const lastName = nameParts.slice(1).join(' ') || '';
        const hashedPasscode = await bcrypt.hash(uid, 10);
        const userName = payload.admin_username.toLocaleLowerCase();

        const adminUser = await prisma.public_users.create({
            data: {
                username: userName,
                email: payload.admin_email,
                password_hash: hashedPasscode,
                first_name: firstName,
                last_name: lastName,
                phone: payload.admin_phone || null,
                fk_owner_id: owner.owner_id,
                user_type: 'ADMIN',
                user_active: 'N',
                user_role: 'ADMIN',
                is_viewer: 'Y',
                is_manager: 'Y',
                user_timezone: payload.admin_timezone || 'IST',
                user_unique_code: uid,
                key_: key,
            },
        });

        await prisma.user_owner.create({
            data: {
                fk_user_id: adminUser.user_id,
                fk_owner_id: owner.owner_id,
                relationship_type: 'OWNER_ADMIN',
                role_in_organization: 'Administrator',
                is_primary: true,
                is_active: true,
            },
        });

        await prisma.users_profile.create({
            data: {
                fk_user_id: adminUser.user_id,
                address: payload.owner_address || null,
            },
        });

        const activationLink = `${env.APP_URL}/auth/activate?o=${owner.owner_id}&email=${encodeURIComponent(payload.admin_email)}&username=${encodeURIComponent(payload.admin_username)}&id=${key}`;

        const emailResult = await sendUserActivationEmail(
            payload.admin_email,
            payload.admin_fullname,
            {
                organization: payload.owner_name,
                username: payload.admin_username,
                passcode: uid,
                loginlink: activationLink,
            }
        );

        return {
            owner: { ...owner, support_access_code },
            admin: {
                userId: adminUser.user_id,
                activationKey: key,
                emailSent: emailResult.message,
            },
        };
    } catch (error) {
        await prisma.owner.delete({ where: { owner_id: owner.owner_id } }).catch(() => {});
        throw error;
    }
}

export async function resendAdminActivationEmail(ownerId: string) {
    const ownerIdNum = parseInt(ownerId);

    // Get the owner with admin user
    const owner = await prisma.owner.findUnique({
        where: { owner_id: ownerIdNum },
        include: {
            user_owner: {
                where: { relationship_type: 'OWNER_ADMIN', is_primary: true },
                select: {
                    users: {
                        select: {
                            user_id: true,
                            username: true,
                            email: true,
                            first_name: true,
                            last_name: true,
                            user_active: true,
                            user_unique_code: true,
                        },
                    },
                },
                take: 1,
            },
        },
    });

    if (!owner) throw new Error('Company not found');

    const adminRel = owner.user_owner[0];
    if (!adminRel?.users) {
        throw new Error('No admin user found for this company');
    }

    const adminUser = adminRel.users;

    // Check if account is already active
    if (adminUser.user_active === 'Y') {
        throw new Error('Account is already active');
    }

    // Generate new activation token
    const activationToken = generateActivationToken(128);

    // Update the user with new activation token
    await prisma.public_users.update({
        where: { user_id: adminUser.user_id },
        data: { key_: activationToken },
    });

    // Send activation email
    const fullname = [adminUser.first_name, adminUser.last_name].filter(Boolean).join(' ');
    const activationLink = `${env.APP_URL}/auth/activate?o=${ownerIdNum}&email=${encodeURIComponent(adminUser.email!)}&username=${encodeURIComponent(adminUser.username!)}&id=${activationToken}`;

    const emailResult = await sendUserActivationEmail(
        adminUser.email!,
        fullname,
        {
            organization: owner.owner_name,
            username: adminUser.username!,
            passcode: adminUser.user_unique_code || activationToken.substring(0, 10),
            loginlink: activationLink,
        }
    );

    return {
        success: true,
        message: 'Activation email sent successfully',
        emailResult,
    };
}

export async function updateAdminPassword(ownerId: string, adminUserId: number, newPassword: string) {
    const ownerIdNum = parseInt(ownerId);

    const user = await prisma.public_users.findFirst({
        where: { user_id: adminUserId, fk_owner_id: ownerIdNum },
        select: { user_id: true, email: true, username: true, first_name: true, last_name: true, fk_owner_id: true },
    });
    if (!user) throw new Error('Admin user not found for this company');

    const owner = await prisma.owner.findUnique({
        where: { owner_id: ownerIdNum },
        select: { owner_name: true },
    });
    if (!owner) throw new Error('Company not found');

    const password_hash = await bcrypt.hash(newPassword, 10);

    await prisma.public_users.update({
        where: { user_id: adminUserId },
        data: { password_hash },
    });

    const fullname = [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username || '';

    await sendAdminPasswordChangedEmail(
        user.email ?? '',
        fullname,
        user.username ?? '',
        newPassword,
        owner.owner_name
    );

    return { message: 'Password updated successfully' };
}

export async function updateAdminEmail(ownerId: string, adminUserId: number, newEmail: string) {
    const ownerIdNum = parseInt(ownerId);
    const email = newEmail.toLowerCase().trim();

    const user = await prisma.public_users.findFirst({
        where: { user_id: adminUserId, fk_owner_id: ownerIdNum },
        select: {
            user_id: true, email: true, username: true, user_active: true,
            first_name: true, last_name: true, user_unique_code: true,
        },
    });
    if (!user) throw new Error('Admin user not found for this company');

    if (user.email?.toLowerCase() === email) {
        return { message: 'Email unchanged', email: user.email, activationEmailSent: false };
    }

    const existing = await prisma.public_users.findFirst({
        where: { email: { equals: email, mode: 'insensitive' }, user_id: { not: adminUserId } },
        select: { user_id: true },
    });
    if (existing) throw new Error('A user with this email already exists');

    // Pending (not yet activated) accounts get a fresh activation link at the new address —
    // the old link's key_ is bound to the old email and would fail the activate route's lookup.
    const isPending = user.user_active !== 'Y';
    const activationToken = isPending ? generateActivationToken(128) : undefined;

    await prisma.public_users.update({
        where: { user_id: adminUserId },
        data: {
            email,
            updated_at: new Date(),
            ...(activationToken ? { key_: activationToken } : {}),
        },
    });

    let activationEmailSent = false;
    if (isPending && activationToken) {
        const owner = await prisma.owner.findUnique({
            where: { owner_id: ownerIdNum },
            select: { owner_name: true },
        });
        const fullname = [user.first_name, user.last_name].filter(Boolean).join(' ');
        const activationLink = `${env.APP_URL}/auth/activate?o=${ownerIdNum}&email=${encodeURIComponent(email)}&username=${encodeURIComponent(user.username!)}&id=${activationToken}`;

        await sendUserActivationEmail(email, fullname, {
            organization: owner?.owner_name ?? 'ReADI',
            username: user.username!,
            passcode: user.user_unique_code || activationToken.substring(0, 10),
            loginlink: activationLink,
        });
        activationEmailSent = true;
    }

    return {
        message: activationEmailSent ? 'Email updated and activation link resent' : 'Email updated successfully',
        email,
        activationEmailSent,
    };
}
