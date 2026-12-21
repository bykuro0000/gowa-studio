export type AppThemeMode = 'light' | 'dark';

const STORAGE_KEY_THEME = 'catatan_app_theme_v1';
export const THEME_CHANGE_EVENT = 'catatan-theme-change';

export function getStoredTheme(): AppThemeMode {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_THEME);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage access failures in restricted frames
  }
  return 'dark';
}

export function applyThemeToDocument(theme: AppThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'light') {
    root.classList.add('theme-light');
    root.classList.remove('theme-dark');
  } else {
    root.classList.add('theme-dark');
    root.classList.remove('theme-light');
  }
}

export function setStoredTheme(theme: AppThemeMode): void {
  try {
    localStorage.setItem(STORAGE_KEY_THEME, theme);
  } catch {
    // Ignore storage quota/privacy failures
  }
  applyThemeToDocument(theme);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<AppThemeMode>(THEME_CHANGE_EVENT, { detail: theme }));
  }
}

// Immediately apply stored theme on module load so initial render is always consistent
if (typeof document !== 'undefined') {
  applyThemeToDocument(getStoredTheme());
}
