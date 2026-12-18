import {
  getStatusConfigView,
  updateDFlightMonitorConfig,
  updateDFlightPwMonitorConfig,
  updateFlytbaseMonitorConfig,
  updateNotifyEmails,
  setMonitoringEnabled,
  setServicePaused,
} from '@/backend/services/integrations/integration-status-service';
import { requireSuperAdmin } from '@/lib/auth/api-auth';
import { internalError, zodError } from '@/lib/api-error';
import { getDFlightBaseUrlError } from '@/lib/dflight-service';
import { E } from '@/lib/error-codes';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

const flytbaseSchema = z.object({
  section: z.literal('flytbase'),
  org_id: z.string().trim().min(4, 'Org ID too short').max(255),
  api_token: z.string().max(4096).optional().nullable(),
});

const dflightSchema = z.object({
  section: z.literal('dflight'),
  base_url: z.string().trim().min(3, 'Base URL is required').max(255),
  username: z.string().trim().min(1, 'Username is required').max(255),
  client_id: z.string().trim().min(1, 'Client ID is required').max(255),
  password: z.string().max(500).optional().nullable(),
  pfx_content: z.string().max(200_000).optional().nullable(), // base64
  pfx_password: z.string().max(500).optional().nullable(),
});

const dflightPwSchema = z.object({
  section: z.literal('dflight_pw'),
  base_url: z.string().trim().min(3, 'Base URL is required').max(255),
  username: z.string().trim().min(1, 'Username is required').max(255),
  client_id: z.string().trim().min(1, 'Client ID is required').max(255),
  password: z.string().max(500).optional().nullable(),
});

const notifySchema = z.object({
  section: z.literal('notify'),
  emails: z.array(z.string().trim().email('Invalid email address')).max(50),
});

const monitoringSchema = z.object({
  section: z.literal('monitoring'),
  enabled: z.boolean(),
});

const serviceSchema = z.object({
  section: z.literal('service'),
  service: z.enum(['flytbase', 'dflight', 'dflight_pw', 'flytrelay']),
  paused: z.boolean(),
});

const bodySchema = z.discriminatedUnion('section', [
  flytbaseSchema,
  dflightSchema,
  dflightPwSchema,
  notifySchema,
  monitoringSchema,
  serviceSchema,
]);

const resetSchema = z.object({ section: z.enum(['flytbase', 'dflight', 'dflight_pw']) });

export async function PUT(req: NextRequest) {
  const { error } = await requireSuperAdmin();
  if (error) return error;
  try {
    const parsed = bodySchema.safeParse(await req.json());
    if (!parsed.success) return zodError(E.VL001, parsed.error);
    const body = parsed.data;

    if (body.section === 'flytbase') {
      try {
        await updateFlytbaseMonitorConfig({ org_id: body.org_id, api_token: body.api_token });
      } catch (e) {
        return NextResponse.json({ code: 0, message: (e as Error).message }, { status: 400 });
      }
    } else if (body.section === 'dflight') {
      const urlError = getDFlightBaseUrlError(body.base_url, body.client_id);
      if (urlError) return NextResponse.json({ code: 0, message: urlError }, { status: 400 });
      await updateDFlightMonitorConfig(body);
    } else if (body.section === 'dflight_pw') {
      const urlError = getDFlightBaseUrlError(body.base_url, body.client_id);
      if (urlError) return NextResponse.json({ code: 0, message: urlError }, { status: 400 });
      try {
        await updateDFlightPwMonitorConfig(body);
      } catch (e) {
        return NextResponse.json({ code: 0, message: (e as Error).message }, { status: 400 });
      }
    } else if (body.section === 'notify') {
      await updateNotifyEmails(body.emails);
    } else if (body.section === 'monitoring') {
      await setMonitoringEnabled(body.enabled);
    } else {
      await setServicePaused(body.service, body.paused);
    }

    return NextResponse.json({ code: 1, data: await getStatusConfigView() });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}

export async function DELETE(req: NextRequest) {
  const { error } = await requireSuperAdmin();
  if (error) return error;
  try {
    const parsed = resetSchema.safeParse({ section: req.nextUrl.searchParams.get('section') });
    if (!parsed.success) return zodError(E.VL004, parsed.error);

    if (parsed.data.section === 'flytbase') await updateFlytbaseMonitorConfig(null);
    else if (parsed.data.section === 'dflight_pw') await updateDFlightPwMonitorConfig(null);
    else await updateDFlightMonitorConfig(null);

    return NextResponse.json({ code: 1, data: await getStatusConfigView() });
  } catch (err) {
    return internalError(E.SV001, err);
  }
}
