// Keeps the browser / phone status bar colour in step with the theme actually shown,
// including when the user forces light or dark regardless of the system setting.
const COLORS = { light: '#ffffff', dark: '#131219' } as const;

export function applyThemeColor() {
  const forced = document.documentElement.dataset.theme as 'light' | 'dark' | undefined;
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  metas.forEach((m) => {
    if (!m.dataset.scheme) m.dataset.scheme = m.media.includes('dark') ? 'dark' : 'light';
    const scheme = m.dataset.scheme as 'light' | 'dark';
    // A forced theme paints both entries with its colour, so whichever the browser picks matches.
    m.content = COLORS[forced ?? scheme];
  });
}
