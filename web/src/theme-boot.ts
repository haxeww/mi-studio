// Applies the stored theme before React mounts to avoid a flash.
import { applyThemeColor } from './lib/theme-color.ts';

try {
  const t = localStorage.getItem('mi-theme');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
} catch {
  /* storage unavailable */
}
applyThemeColor();
