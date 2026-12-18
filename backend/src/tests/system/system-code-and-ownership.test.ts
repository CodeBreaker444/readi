/**
 * - A duplicate system code reports the state of the conflicting system and is written to the audit log.
 * - A system or component can only be updated by the company that owns it.
 */
const prismaMock = {
  tool: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
  tool_component: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
};
const logEvent = jest.fn();
const session = { user: { ownerId: 1, userId: 5, fullname: 'Test User', email: 't@example.com', role: 'ADMIN' } };

jest.mock('@/lib/prisma', () => ({ prisma: prismaMock }));
jest.mock('@/lib/s3Client', () => ({}));
jest.mock('@/backend/services/auditLog/audit-log', () => ({ logEvent: (...a: unknown[]) => logEvent(...a) }));
jest.mock('@/backend/utils/refresh-maintenance-days', () => ({
  refreshMaintenanceDaysForTool: jest.fn(),
  refreshMaintenanceDaysForOwner: jest.fn(),
}));
jest.mock('@/lib/auth/api-auth', () => ({
  requirePermission: jest.fn(async () => ({ session })),
  requireFeatureAccess: jest.fn(async () => ({})),
}));

import { POST as addRoute } from '@/app/api/system/add/route';
import { POST as updateRoute } from '@/app/api/system/[id]/update/route';
import { POST as addComponentRoute } from '@/app/api/system/component/add/route';
import { POST as updateComponentRoute } from '@/app/api/system/component/[id]/update/route';
import { NextRequest } from 'next/server';

const add = async (tool_code: string) => {
  const form = new FormData();
  form.append('data', JSON.stringify({ tool_code, fk_client_id: 2 }));
  return (await addRoute(new NextRequest('http://localhost/api/system/add', { method: 'POST', body: form }))).json();
};

const update = (id: string) =>
  updateRoute(
    new NextRequest(`http://localhost/api/system/${id}/update`, {
      method: 'POST',
      body: JSON.stringify({ tool_code: 'SYS-1', fk_client_id: 2 }),
    }),
    { params: Promise.resolve({ id }) },
  );

beforeEach(() => jest.clearAllMocks());

describe('duplicate system code', () => {
  it('reports the state of the conflicting system and logs the rejected attempt', async () => {
    prismaMock.tool.findMany.mockResolvedValue([
      { tool_id: 123, tool_active: 'N', tool_metadata: { status: 'NOT_OPERATIONAL' } },
    ]);

    const res = await add('SYS-1');

    expect(res.code).toBe(0);
    expect(res.message).toBe('System code "SYS-1" already exists (Not operational, Inactive).');
    expect(prismaMock.tool.create).not.toHaveBeenCalled();
    expect(logEvent).toHaveBeenCalledTimes(1);
    expect(logEvent.mock.calls[0][0]).toMatchObject({
      eventType: 'REJECTED', entityId: 123, ownerId: 1, metadata: { requestedCode: 'SYS-1', conflictToolId: 123 },
    });
  });

  it('leaves the brackets out when there is no state to report', async () => {
    prismaMock.tool.findMany.mockResolvedValue([
      { tool_id: 123, tool_active: 'Y', tool_metadata: { status: 'OPERATIONAL' } },
    ]);

    expect((await add('SYS-1')).message).toBe('System code "SYS-1" already exists.');
  });

  it('creates the system when the code is free', async () => {
    prismaMock.tool.findMany.mockResolvedValue([]);
    prismaMock.tool.create.mockResolvedValue({ tool_id: 124 });

    expect((await add('SYS-1')).code).toBe(1);
    expect(logEvent.mock.calls.map(([e]) => e.eventType)).toEqual(['CREATE']);
  });
});

describe('system update ownership', () => {
  it('answers 404 and writes nothing for a system of another company', async () => {
    prismaMock.tool.findFirst.mockResolvedValue(null);

    expect((await update('99')).status).toBe(404);
    expect(prismaMock.tool.findFirst.mock.calls[0][0].where).toEqual({ tool_id: 99, fk_owner_id: 1 });
    expect(prismaMock.tool.update).not.toHaveBeenCalled();
    expect(logEvent).not.toHaveBeenCalled();
  });

  it('updates a system of the own company', async () => {
    prismaMock.tool.findFirst.mockResolvedValue({ tool_metadata: { status: 'OPERATIONAL' } });
    prismaMock.tool.update.mockResolvedValue({ tool_id: 7 });

    expect((await update('7')).status).toBe(200);
    expect(prismaMock.tool.update.mock.calls[0][0].where).toEqual({ tool_id: 7, fk_owner_id: 1 });
  });
});

describe('component update ownership', () => {
  const updateComponent = (fk_tool_id: number) =>
    updateComponentRoute(
      new NextRequest('http://localhost/api/system/component/7/update', {
        method: 'POST',
        body: JSON.stringify({ fk_tool_id, component_type: 'BATTERY' }),
      }),
      { params: Promise.resolve({ id: '7' }) },
    );
  const ownedBy = (fk_owner_id: number) => ({ fk_tool_id: 3, component_metadata: {}, tool: { fk_owner_id } });

  it('answers 404 and writes nothing for a component of another company', async () => {
    prismaMock.tool_component.findUnique.mockResolvedValue(ownedBy(2));

    const res = await updateComponent(3);

    expect(res.status).toBe(404);
    expect((await res.json()).errorCode).toBe('NF009');
    expect(prismaMock.tool_component.update).not.toHaveBeenCalled();
    expect(logEvent).not.toHaveBeenCalled();
  });

  it('refuses to move an own component into a system of another company', async () => {
    prismaMock.tool_component.findUnique.mockResolvedValue(ownedBy(1));
    prismaMock.tool.findFirst.mockResolvedValue(null);

    const res = await updateComponent(99);

    expect(res.status).toBe(404);
    expect((await res.json()).errorCode).toBe('NF008');
    expect(prismaMock.tool.findFirst.mock.calls[0][0].where).toEqual({ tool_id: 99, fk_owner_id: 1 });
    expect(prismaMock.tool_component.update).not.toHaveBeenCalled();
  });

  it('updates a component of the own company', async () => {
    prismaMock.tool_component.findUnique.mockResolvedValue(ownedBy(1));
    prismaMock.tool_component.update.mockResolvedValue({ component_id: 7, fk_tool_id: 3 });
    prismaMock.tool.findFirst.mockResolvedValue({ tool_code: 'SYS-1' });

    expect((await updateComponent(3)).status).toBe(200);
    expect(prismaMock.tool_component.update).toHaveBeenCalledTimes(1);
  });
});

describe('component creation ownership', () => {
  const addComponent = (body: object) =>
    addComponentRoute(
      new NextRequest('http://localhost/api/system/component/add', {
        method: 'POST',
        body: JSON.stringify({ component_type: 'BATTERY', ...body }),
      }),
    );

  it('refuses to add a component to a system of another company', async () => {
    prismaMock.tool.findFirst.mockResolvedValue(null);

    const res = await addComponent({ fk_tool_id: 99 });

    expect(res.status).toBe(404);
    expect((await res.json()).errorCode).toBe('NF008');
    expect(prismaMock.tool.findFirst.mock.calls[0][0].where).toEqual({ tool_id: 99, fk_owner_id: 1 });
    expect(prismaMock.tool_component.create).not.toHaveBeenCalled();
    expect(logEvent).not.toHaveBeenCalled();
  });

  it('adds a component to an own system', async () => {
    prismaMock.tool.findFirst.mockResolvedValue({ tool_id: 3, tool_code: 'SYS-1' });
    prismaMock.tool_component.create.mockResolvedValue({ component_id: 8 });

    expect((await (await addComponent({ fk_tool_id: 3 })).json()).code).toBe(1);
  });

  it('still adds a component to the own warehouse', async () => {
    prismaMock.tool.findMany.mockResolvedValue([{ tool_id: 50, tool_metadata: { is_warehouse: true } }]);
    prismaMock.tool.findFirst.mockResolvedValue({ tool_id: 50 });
    prismaMock.tool_component.create.mockResolvedValue({ component_id: 9 });

    expect((await (await addComponent({ warehouse: true })).json()).code).toBe(1);
    expect(prismaMock.tool_component.create.mock.calls[0][0].data.fk_tool_id).toBe(50);
  });
});
