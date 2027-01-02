/**
 * Pilot shown in the flight request list, and when it is marked as chosen by the PIC schedule.
 *
 * Run:  npm test -- flight-request-list
 */

const prismaMock: Record<string, any> = {
  flight_requests: { findMany: jest.fn() },
  flight_request_alert_ack: { findMany: jest.fn().mockResolvedValue([]) },
  client: { findMany: jest.fn().mockResolvedValue([]) },
  pilot_mission: { findMany: jest.fn() },
  public_users: { findMany: jest.fn() },
};
jest.mock('@/lib/prisma', () => ({ prisma: prismaMock }));
jest.mock('@/backend/services/mission/flight-request-mission-service', () => ({}));
jest.mock('@/backend/services/slot-booking/slot-booking-service', () => ({ notify: jest.fn() }));
jest.mock('@/backend/services/auditLog/audit-log', () => ({ logEvent: jest.fn() }));

import { listFlightRequests } from '@/backend/services/mission/flight-request-service';

const row = (extra = {}) => ({ request_id: 1, created_at: new Date(), fk_client_id: null, fk_pilot_mission_id: null, fk_assigned_pic_id: 11, pic_schedule: 'FR-1 08:00–09:00', ...extra });
const list = async (r: object, pilot: number | null = null) => {
  prismaMock.flight_requests.findMany.mockResolvedValue([r]);
  prismaMock.pilot_mission.findMany.mockResolvedValue([{ pilot_mission_id: 50, mission_code: 'M-1', status_name: 'PLANNED', fk_pilot_user_id: pilot }]);
  const [item] = await listFlightRequests(7);
  return [item.pic_name, item.pic_schedule];
};

beforeEach(() => prismaMock.public_users.findMany.mockResolvedValue([
  { user_id: 11, first_name: 'Ada', last_name: 'Pilot', email: null },
  { user_id: 12, first_name: 'Bob', last_name: 'Pilot', email: null },
]));

it('marks a PIC chosen by a schedule, and only then', async () => {
  expect(await list(row())).toEqual(['Ada Pilot', 'FR-1 08:00–09:00']);
  expect(await list(row({ pic_schedule: null }))).toEqual(['Ada Pilot', null]);
  expect(await list(row({ fk_assigned_pic_id: null, pic_schedule: null }))).toEqual([null, null]);
});

it('shows the pilot of the linked mission, unmarked when it is not the scheduled one', async () => {
  expect(await list(row({ fk_pilot_mission_id: 50 }), 11)).toEqual(['Ada Pilot', 'FR-1 08:00–09:00']);
  expect(await list(row({ fk_pilot_mission_id: 50 }), 12)).toEqual(['Bob Pilot', null]);
});
