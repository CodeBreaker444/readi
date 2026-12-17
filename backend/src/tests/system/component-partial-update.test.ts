/**
 * The component relations screen only sends the system, type and parent.
 * Fields missing from the request keep their stored value; an explicit null clears them.
 */
const prismaMock = {
  tool: { findFirst: jest.fn() },
  tool_component: { findUnique: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
};
const session = { user: { ownerId: 1, userId: 5, fullname: 'Test User', email: 't@example.com', role: 'ADMIN' } };

jest.mock('@/lib/prisma', () => ({ prisma: prismaMock }));
jest.mock('@/lib/s3Client', () => ({}));
jest.mock('@/backend/services/auditLog/audit-log', () => ({ logEvent: jest.fn() }));
jest.mock('@/backend/utils/refresh-maintenance-days', () => ({
  refreshMaintenanceDaysForTool: jest.fn(),
  refreshMaintenanceDaysForOwner: jest.fn(),
}));
jest.mock('@/lib/auth/api-auth', () => ({
  requirePermission: jest.fn(async () => ({ session })),
  requireFeatureAccess: jest.fn(async () => ({})),
}));

import { POST } from '@/app/api/system/component/[id]/update/route';
import { NextRequest } from 'next/server';

const storedMeta = {
  cc_platform: 'DJI', gcs_type: 'RC', component_status: 'OPERATIONAL', expiry_permanent: false,
  component_category: 'CRITICAL', fk_tool_model_id: 4, fk_parent_component_id: 2,
  component_purchase_date: '2025-01-01', component_guarantee_day: 365, component_vendor: 'Vendor',
  battery_cycle_ratio: 0.5, latitude: 45, longitude: 9, pseudo_name: 'Hangar', drone_classes: ['C5'],
  location_history: [{ latitude: 45, longitude: 9 }], is_primary: true,
};

const save = async (body: object) => {
  const res = await POST(
    new NextRequest('http://localhost/api/system/component/7/update', {
      method: 'POST',
      body: JSON.stringify({ fk_tool_id: 3, component_type: 'BATTERY', ...body }),
    }),
    { params: Promise.resolve({ id: '7' }) },
  );
  expect((await res.json()).code).toBe(1);
  return prismaMock.tool_component.update.mock.calls[0][0].data;
};

/** What the database ends up with: Prisma leaves a column alone when its value is undefined. */
const written = (data: Record<string, unknown>) => Object.keys(data).filter((k) => data[k] !== undefined).sort();

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.tool.findFirst.mockResolvedValue({ tool_code: 'SYS-1' });
  prismaMock.tool_component.findFirst.mockResolvedValue(null);
  prismaMock.tool_component.update.mockResolvedValue({ component_id: 7, fk_tool_id: 3 });
  prismaMock.tool_component.findUnique.mockResolvedValue({
    fk_tool_id: 3, tool: { fk_owner_id: 1 }, serial_number: 'SN-1', drone_registration_code: null,
    maintenance_cycle: 'HOURS', expiration_date: new Date('2090-01-01'), expiry_type: 'MIXED',
    expiration_flights: 100, expiration_flight_hours: 50, current_usage_hours: 1,
    current_maintenance_hours: 1, current_maintenance_flights: 1, component_metadata: storedMeta,
  });
});

describe('component update from the relations screen', () => {
  it('only changes the parent', async () => {
    const data = await save({ fk_parent_component_id: 5 });

    expect(written(data)).toEqual(['component_metadata', 'component_type', 'expiry_type', 'fk_tool_id', 'serial_number']);
    expect(data).toMatchObject({ fk_tool_id: 3, component_type: 'BATTERY', expiry_type: 'MIXED', serial_number: 'SN-1' });
    expect(data.component_metadata).toEqual({ ...storedMeta, fk_parent_component_id: 5 });
  });

  it('removes the parent when null is sent', async () => {
    const data = await save({ fk_parent_component_id: null });
    expect(data.component_metadata).toEqual({ ...storedMeta, fk_parent_component_id: null });
  });

  it('keeps the parent when it is not sent', async () => {
    expect((await save({})).component_metadata).toEqual(storedMeta);
  });
});

describe('component update from the edit form', () => {
  it('still clears the fields sent as null', async () => {
    const data = await save({
      component_code: null, component_name: null, component_sn: null, dcc_drone_id: null, expiration_date: null,
      expiration_flights: null, certifications: null, component_vendor: null, fk_tool_model_id: null,
      latitude: null, longitude: null, locationPseudoName: null,
    });

    expect(data).toMatchObject({
      component_code: null, component_name: 'BATTERY', serial_number: null, dcc_drone_id: null,
      expiration_date: null, expiration_flights: null,
    });
    expect(data.certifications).toBeDefined();
    expect(data.component_metadata).toMatchObject({
      component_vendor: null, fk_tool_model_id: null, latitude: null, longitude: null, pseudo_name: null,
    });
  });
});
