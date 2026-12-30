'use client';

import { AuthorizationProvider } from '@/components/authorization/AuthorizationProvider';
import InsuranceExpiryAlertModal from '@/components/dflight/InsuranceExpiryAlertModal';
import { PermissionsProvider } from '@/components/permissions/PermissionsProvider';
import { Session, SessionUser } from '@/lib/auth/server-session';
import axios from 'axios';
import { usePathname, useRouter } from 'next/navigation';
import React, { useEffect, useRef, useState } from 'react';
import { Role } from '../lib/auth/roles';
import MobileSidebar from './MobileSidebar';
import { RoleIndicator } from './RoleIndicator';
import { RouteLoadingOverlay, RouteLoadingProvider } from './RouteLoading';
import Sidebar from './Sidebar';
import TopBar from './TopBar';
import { FlightRequestAlerts } from '@/components/operation/flight-requests/FlightRequestAlerts';
import { useTheme } from './useTheme';
import { enrichApiErrorBody, localizeApiBody } from '@/lib/api-error-message';

interface ClientLayoutWrapperProps {
  children: React.ReactNode;
  sessionPromise: Promise<Session | null>;
  initialSession?: Session | null;
}

const ClientLayoutWrapper: React.FC<ClientLayoutWrapperProps> = ({
  children,
  sessionPromise,
  initialSession = null,
}) => {
  const pathname = usePathname();
  const router = useRouter();
  const isAuthPage = pathname?.startsWith('/auth');
  const isDocsPage = pathname?.startsWith('/docs');
  const isBarelessPage = isAuthPage || isDocsPage;
  const { isDark, toggleTheme } = useTheme();
  const [session, setSession] = useState<Session | null>(initialSession);
  const [loading, setLoading] = useState<boolean>(!initialSession);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const interceptorRef = useRef<number | null>(null);
  const sessionRetriedRef = useRef(false);

  const expiringRef = useRef(false);

  const handleExpiredSession = async () => {
    // Several requests can fail at the same moment; log out only once.
    if (expiringRef.current) return;
    expiringRef.current = true;
    const next = window.location.pathname + window.location.search;
    try {
      await axios.post('/api/auth/logout');
    } catch {
    }
    router.replace(`/auth/login?next=${encodeURIComponent(next)}`);
  };

  useEffect(() => {
    if (isAuthPage) expiringRef.current = false;
  }, [isAuthPage]);

  useEffect(() => {
    let cancelled = false;
    sessionPromise.then((sess) => {
      if (cancelled) return;
      // Keep the current object when nothing changed, so the shell does not re-render after hydration.
      setSession((prev) => (prev && sess && JSON.stringify(prev) === JSON.stringify(sess) ? prev : sess));
      setLoading(false);
      if (sess) {
        sessionRetriedRef.current = false;
        return;
      }
      if (isAuthPage) return;
     // Re-fetch the session after sign-in to avoid stale empty session data.
      if (!sessionRetriedRef.current) {
        sessionRetriedRef.current = true;
        router.refresh();
        return;
      }
      router.replace('/auth/login');
    });
    return () => { cancelled = true; };
  }, [sessionPromise]);

  useEffect(() => {
    interceptorRef.current = axios.interceptors.response.use(
      (response) => {
        // Show server messages in the language the user has selected at this moment.
        localizeApiBody(response?.data);
        return response;
      },
      (error) => {
        if (error?.response?.status === 401 && !isAuthPage) {
          handleExpiredSession();
        }
        enrichApiErrorBody(error?.response?.data);
        const localized = error?.response?.data?.message;
        if (typeof localized === 'string' && localized) error.message = localized;
        return Promise.reject(error);
      }
    );

    return () => {
      if (interceptorRef.current !== null) {
        axios.interceptors.response.eject(interceptorRef.current);
      }
    };
  }, [isAuthPage]);

  const role: Role | null = session?.user?.role ?? null;
  const userData: SessionUser | null = session?.user ?? null;

  const toggleSidebar = () => setSidebarCollapsed((prev) => !prev);

  return (
    <RouteLoadingProvider>
      <PermissionsProvider enabled={!isBarelessPage && !loading && !!session}>
      <AuthorizationProvider>
      {isBarelessPage ? (
        <>
          {children}
          <RouteLoadingOverlay variant="fullscreen" isDark={isDark} />
        </>
      ) : (
        <div className={`flex h-screen ${isDark ? 'bg-slate-900' : 'bg-gray-50'}`}>
          {!loading && <RoleIndicator role={role} />}

          <div className="hidden lg:block ">
            <Sidebar
              isDark={isDark}
              role={role}
              isCollapsed={sidebarCollapsed}
              onToggleCollapse={toggleSidebar}
              userData={userData}
            />
          </div>

          <MobileSidebar isDark={isDark} role={role} userData={userData} />

          <FlightRequestAlerts isDark={isDark} />

          <InsuranceExpiryAlertModal enabled={!loading && !!userData?.dFlightEnabled} />

          <div className="flex-1 flex flex-col overflow-hidden pt-1">
            <TopBar isDark={isDark} toggleTheme={toggleTheme} userData={userData} loading={loading} />

            <main
              className={`relative isolate flex-1 overflow-y-auto ${
                isDark ? 'bg-slate-900' : 'bg-gray-50'
              }`}
            >
              {children}
              <RouteLoadingOverlay variant="main" isDark={isDark} />
            </main>
          </div>
        </div>
      )}
      </AuthorizationProvider>
      </PermissionsProvider>
    </RouteLoadingProvider>
  );
};

export default ClientLayoutWrapper;