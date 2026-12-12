import { useCallback, useEffect, useState } from 'react';
import type { BackgroundSceneId } from '../types/finance';

export type ThemeMode = 'light' | 'dark';
export type { BackgroundSceneId };

const GLOBAL_THEME_STORAGE_KEY = 'kutumba_theme';
const THEME_CHANGE_EVENT = 'kutumba-theme-changed';

const GLOBAL_SCENE_STORAGE_KEY = 'kutumba_bg_scene';
const SCENE_CHANGE_EVENT = 'kutumba-scene-changed';

export interface BackgroundSceneMeta {
  id: BackgroundSceneId;
  label: string;
  subtitle: string;
  lightSwatch: string;
  darkSwatch: string;
  accentSwatch: string;
}

export const BACKGROUND_SCENES: BackgroundSceneMeta[] = [
  {
    id: 'pearl_aurora',
    label: 'Pearl Aurora',
    subtitle: 'Soft ivory, emerald silk & champagne gold',
    lightSwatch: 'linear-gradient(135deg, #FAF8F3 0%, #ECFDF5 55%, #FEF3C7 100%)',
    darkSwatch: 'linear-gradient(135deg, #05110D 0%, #0A221A 60%, #1E2923 100%)',
    accentSwatch: '#047857',
  },
  {
    id: 'emerald_silk',
    label: 'Emerald Silk',
    subtitle: 'Lush mint ivory & deep forest jade',
    lightSwatch: 'linear-gradient(135deg, #F4FBF7 0%, #D1FAE5 55%, #CCFBF1 100%)',
    darkSwatch: 'linear-gradient(135deg, #04120D 0%, #063526 55%, #0D3B2E 100%)',
    accentSwatch: '#0D9488',
  },
  {
    id: 'midnight_gold',
    label: 'Champagne Gold',
    subtitle: 'Warm cream pearl & subtle golden radiance',
    lightSwatch: 'linear-gradient(135deg, #FBF9F5 0%, #FEF7E0 55%, #ECFDF5 100%)',
    darkSwatch: 'linear-gradient(135deg, #091310 0%, #13221C 55%, #231D10 100%)',
    accentSwatch: '#D4AF37',
  },
  {
    id: 'sapphire_mist',
    label: 'Sapphire Mist',
    subtitle: 'Crisp pearl sky & deep emerald twilight',
    lightSwatch: 'linear-gradient(135deg, #F7FAFC 0%, #E0F2FE 50%, #ECFDF5 100%)',
    darkSwatch: 'linear-gradient(135deg, #061018 0%, #0A2229 55%, #0E1F33 100%)',
    accentSwatch: '#2563EB',
  },
];

const VALID_SCENE_IDS = new Set<BackgroundSceneId>(BACKGROUND_SCENES.map((s) => s.id));

export function normalizeBackgroundScene(raw?: string | null): BackgroundSceneId {
  if (raw && VALID_SCENE_IDS.has(raw as BackgroundSceneId)) {
    return raw as BackgroundSceneId;
  }
  return 'pearl_aurora';
}

export function getThemeStorageKey(userId?: string | null): string {
  const cleanUid = String(userId || '').trim();
  return cleanUid ? `${GLOBAL_THEME_STORAGE_KEY}_${cleanUid}` : GLOBAL_THEME_STORAGE_KEY;
}

export function getSceneStorageKey(userId?: string | null): string {
  const cleanUid = String(userId || '').trim();
  return cleanUid ? `${GLOBAL_SCENE_STORAGE_KEY}_${cleanUid}` : GLOBAL_SCENE_STORAGE_KEY;
}

export function hasStoredThemeForUser(userId?: string | null): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const cleanUid = String(userId || '').trim();
    if (!cleanUid) return false;
    const val = window.localStorage.getItem(getThemeStorageKey(cleanUid));
    return val === 'dark' || val === 'light';
  } catch {
    return false;
  }
}

export function hasStoredSceneForUser(userId?: string | null): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const cleanUid = String(userId || '').trim();
    if (!cleanUid) return false;
    const val = window.localStorage.getItem(getSceneStorageKey(cleanUid));
    return Boolean(val && VALID_SCENE_IDS.has(val as BackgroundSceneId));
  } catch {
    return false;
  }
}

export function readStoredTheme(userId?: string | null): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const cleanUid = String(userId || '').trim();
    if (cleanUid) {
      const userVal = window.localStorage.getItem(getThemeStorageKey(cleanUid));
      if (userVal === 'dark' || userVal === 'light') return userVal;
    }
    const globalVal = window.localStorage.getItem(GLOBAL_THEME_STORAGE_KEY);
    if (globalVal === 'dark' || globalVal === 'light') return globalVal;
  } catch {
    // Ignore storage access errors in restricted frames
  }
  return 'light';
}

export function readStoredBackgroundScene(userId?: string | null): BackgroundSceneId {
  if (typeof window === 'undefined') return 'pearl_aurora';
  try {
    const cleanUid = String(userId || '').trim();
    if (cleanUid) {
      const userVal = window.localStorage.getItem(getSceneStorageKey(cleanUid));
      if (userVal && VALID_SCENE_IDS.has(userVal as BackgroundSceneId)) {
        return userVal as BackgroundSceneId;
      }
    }
    const globalVal = window.localStorage.getItem(GLOBAL_SCENE_STORAGE_KEY);
    if (globalVal && VALID_SCENE_IDS.has(globalVal as BackgroundSceneId)) {
      return globalVal as BackgroundSceneId;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'pearl_aurora';
}

export function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const isDark = theme === 'dark';
  root.classList.toggle('dark', isDark);
  root.dataset.theme = theme;
  root.style.colorScheme = theme;

  const metaThemeColor = document.querySelector('meta[name="theme-color"]');
  if (metaThemeColor) {
    metaThemeColor.setAttribute('content', isDark ? '#071410' : '#047857');
  }
}

export function applyBackgroundSceneToDocument(scene: BackgroundSceneId): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.scene = normalizeBackgroundScene(scene);
}

export function persistTheme(theme: ThemeMode, userId?: string | null): void {
  applyThemeToDocument(theme);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GLOBAL_THEME_STORAGE_KEY, theme);
    const cleanUid = String(userId || '').trim();
    if (cleanUid) {
      window.localStorage.setItem(getThemeStorageKey(cleanUid), theme);
    }
    window.dispatchEvent(new CustomEvent<ThemeMode>(THEME_CHANGE_EVENT, { detail: theme }));
  } catch {
    // Ignore storage write failures
  }
}

export function persistBackgroundScene(scene: BackgroundSceneId, userId?: string | null): void {
  const normalized = normalizeBackgroundScene(scene);
  applyBackgroundSceneToDocument(normalized);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GLOBAL_SCENE_STORAGE_KEY, normalized);
    const cleanUid = String(userId || '').trim();
    if (cleanUid) {
      window.localStorage.setItem(getSceneStorageKey(cleanUid), normalized);
    }
    window.dispatchEvent(
      new CustomEvent<BackgroundSceneId>(SCENE_CHANGE_EVENT, { detail: normalized })
    );
  } catch {
    // Ignore storage write failures
  }
}

export function useTheme(userId?: string | null) {
  const [theme, setThemeState] = useState<ThemeMode>(() => readStoredTheme(userId));

  useEffect(() => {
    const resolved = readStoredTheme(userId);
    setThemeState(resolved);
    applyThemeToDocument(resolved);
  }, [userId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleCustomEvent = (event: Event) => {
      const custom = event as CustomEvent<ThemeMode>;
      const next = custom.detail === 'dark' ? 'dark' : 'light';
      setThemeState(next);
      applyThemeToDocument(next);
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === GLOBAL_THEME_STORAGE_KEY || event.key === getThemeStorageKey(userId)) {
        const next = readStoredTheme(userId);
        setThemeState(next);
        applyThemeToDocument(next);
      }
    };

    window.addEventListener(THEME_CHANGE_EVENT, handleCustomEvent);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, handleCustomEvent);
      window.removeEventListener('storage', handleStorage);
    };
  }, [userId]);

  const setTheme = useCallback(
    (next: ThemeMode) => {
      setThemeState(next);
      persistTheme(next, userId);
    },
    [userId]
  );

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      persistTheme(next, userId);
      return next;
    });
  }, [userId]);

  return {
    theme,
    isDark: theme === 'dark',
    setTheme,
    toggleTheme,
  };
}

export function useBackgroundScene(userId?: string | null) {
  const [scene, setSceneState] = useState<BackgroundSceneId>(() =>
    readStoredBackgroundScene(userId)
  );

  useEffect(() => {
    const resolved = readStoredBackgroundScene(userId);
    setSceneState(resolved);
    applyBackgroundSceneToDocument(resolved);
  }, [userId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleCustomEvent = (event: Event) => {
      const custom = event as CustomEvent<BackgroundSceneId>;
      const next = normalizeBackgroundScene(custom.detail);
      setSceneState(next);
      applyBackgroundSceneToDocument(next);
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === GLOBAL_SCENE_STORAGE_KEY || event.key === getSceneStorageKey(userId)) {
        const next = readStoredBackgroundScene(userId);
        setSceneState(next);
        applyBackgroundSceneToDocument(next);
      }
    };

    window.addEventListener(SCENE_CHANGE_EVENT, handleCustomEvent);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(SCENE_CHANGE_EVENT, handleCustomEvent);
      window.removeEventListener('storage', handleStorage);
    };
  }, [userId]);

  const setScene = useCallback(
    (next: BackgroundSceneId) => {
      const normalized = normalizeBackgroundScene(next);
      setSceneState(normalized);
      persistBackgroundScene(normalized, userId);
    },
    [userId]
  );

  return {
    scene,
    setScene,
    scenes: BACKGROUND_SCENES,
  };
}
