'use client';

import { useSyncExternalStore } from 'react';
import { useTheme as useNextTheme } from 'next-themes';

const subscribe = () => () => {};

export function useTheme() {
  const { theme, setTheme, systemTheme } = useNextTheme();

  // next-themes reads localStorage on the client's first render, but the server
  // has no theme. Report light until hydration finishes so markup matches.
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );

  const currentTheme = theme === 'system' ? systemTheme : theme;
  const isDark = mounted && currentTheme === 'dark';

  const toggleTheme = () => {
    setTheme(isDark ? 'light' : 'dark');
  };

  return {
    theme: mounted ? currentTheme : undefined,
    isDark,
    toggleTheme,
    setTheme,
  };
}
