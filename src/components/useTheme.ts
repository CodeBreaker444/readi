'use client';

import { startTransition, useSyncExternalStore } from 'react';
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
    let latest: string | null | undefined = currentTheme;
    try {
      const stored = localStorage.getItem('theme');
      if (stored) {
        latest = stored === 'system'
          ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
          : stored;
      }
    } catch {
      // storage unavailable: fall back to the rendered theme
    }
    const next = latest === 'dark' ? 'light' : 'dark';
    startTransition(() => setTheme(next));
  };

  return {
    theme: mounted ? currentTheme : undefined,
    isDark,
    toggleTheme,
    setTheme,
  };
}
