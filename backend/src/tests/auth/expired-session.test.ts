/**
 * With no valid session, requests made by a page get a 401 (so the app sends the user to log in), while pages and
 * links opened in the browser are redirected to the login page.
 *
 * Run:  npm test -- expired-session
 */

jest.mock('@supabase/ssr', () => ({ createServerClient: jest.fn(() => ({ auth: { getUser: jest.fn() } })) }));

import { middleware } from '@/middleware';
import { NextRequest } from 'next/server';

const token = (exp: number) =>
  ['{"alg":"none"}', JSON.stringify({ role: 'ADMIN', exp }), 'x'].map((p) => Buffer.from(p).toString('base64url')).join('.');
const EXPIRED = token(1);
const VALID = token(Math.floor(Date.now() / 1000) + 3600);

const JSON_ACCEPT = 'application/json, text/plain, */*';
const PAGE_ACCEPT = 'text/html,application/xhtml+xml,*/*;q=0.8';
const call = (path: string, accept: string, jwt?: string) =>
  middleware(new NextRequest(`http://localhost${path}`, { headers: { accept, ...(jwt && { cookie: `readi_auth_token=${jwt}` }) } }));

it.each([['expired', EXPIRED], ['missing', undefined]])('answers 401 to a page request when the login is %s', async (_, jwt) => {
  const res = await call('/api/operation/board', JSON_ACCEPT, jwt);
  expect(res.status).toBe(401);
  expect((await res.json()).errorCode).toBe('AU001');
});

it('clears the expired login', async () => {
  const res = await call('/api/operation/board', JSON_ACCEPT, EXPIRED);
  expect(res.cookies.get('readi_auth_token')?.value).toBe('');
});

it('redirects pages and opened links to the login page', async () => {
  const page = await call('/operations/board?x=1', PAGE_ACCEPT, EXPIRED);
  expect(page.headers.get('location')).toBe('http://localhost/auth/login?next=%2Foperations%2Fboard%3Fx%3D1');
  const link = await call('/api/evaluation/export', PAGE_ACCEPT, EXPIRED);
  expect(link.headers.get('location')).toBe('http://localhost/auth/login');
});

it('lets a valid login and the login endpoints through', async () => {
  expect((await call('/api/operation/calendar', JSON_ACCEPT, VALID)).status).toBe(200);
  expect((await call('/api/auth/login', JSON_ACCEPT)).status).toBe(200);
});
