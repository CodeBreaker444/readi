'use client';

import { AccessLevel, FeatureKey, canCreateFeature, canDeleteFeature, canEditFeature } from '@/lib/auth/feature-permissions-types';
import axios from 'axios';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

interface PermissionsContextValue {
  loading: boolean;
  isManager: boolean;
  role: string | null;
  userId: number | null;
  access: (feature: FeatureKey) => AccessLevel | null;
  canEdit: (feature: FeatureKey) => boolean;
  canDelete: (feature: FeatureKey) => boolean;
  canCreate: (feature: FeatureKey) => boolean;
}

const PermissionsContext = createContext<PermissionsContextValue>({
  loading: true,
  isManager: false,
  role: null,
  userId: null,
  access: () => null,
  canEdit: () => false,
  canDelete: () => false,
  canCreate: () => false,
});

interface PermissionsProviderProps {
  children: React.ReactNode;
  /** Skip fetching (e.g. on auth pages, or before a session exists). */
  enabled?: boolean;
}

export function PermissionsProvider({ children, enabled = true }: PermissionsProviderProps) {
  const [permissions, setPermissions] = useState<Partial<Record<FeatureKey, AccessLevel | null>>>({});
  const [isManager, setIsManager] = useState(false);
  const [role, setRole] = useState<string | null>(null);
  const [userId, setUserId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    axios.get('/api/permissions/me').then((res) => {
      if (cancelled) return;
      if (res.data?.code === 1) {
        setPermissions(res.data.data.permissions ?? {});
        setIsManager(res.data.data.isManager ?? false);
        setRole(res.data.data.role ?? null);
        setUserId(res.data.data.userId ?? null);
      }
    }).catch(() => {
      // Fail closed: an empty map means every feature resolves to no-access.
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [enabled]);

  // Memoized so a layout re-render (theme, sidebar toggle) does not re-render every consumer.
  const value = useMemo<PermissionsContextValue>(() => ({
    loading,
    isManager,
    role,
    userId,
    access: (feature) => permissions[feature] ?? null,
    canEdit: (feature) => canEditFeature(permissions[feature]),
    canDelete: (feature) => canDeleteFeature(permissions[feature], isManager),
    canCreate: (feature) => canCreateFeature(permissions[feature]),
  }), [loading, isManager, role, userId, permissions]);

  return <PermissionsContext.Provider value={value}>{children}</PermissionsContext.Provider>;
}

export function usePermissions() {
  return useContext(PermissionsContext);
}
