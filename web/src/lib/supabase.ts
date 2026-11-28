// Supabase client (Auth and Realtime only: all data goes through our API).
// URL and publishable key come from wrangler.jsonc at build time (see vite.config.ts).
import { createClient, type Session } from '@supabase/supabase-js';

export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL as string, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

let current: Session | null = null;

/**
 * The API authenticates with the access token. Plain GET navigations (<img>, <iframe>, links)
 * cannot send headers, so the token is mirrored in a cookie scoped to /api.
 */
function mirror(session: Session | null) {
  current = session;
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = session
    ? `mi_at=${session.access_token}; Path=/api; Max-Age=${Math.max(60, (session.expires_at ?? 0) - Math.floor(Date.now() / 1000))}; SameSite=Strict${secure}`
    : `mi_at=; Path=/api; Max-Age=0; SameSite=Strict${secure}`;
}

const ready = supabase.auth.getSession().then(({ data }) => mirror(data.session));
supabase.auth.onAuthStateChange((_event, session) => mirror(session));

/** A valid access token (refreshed when close to expiry), or null when signed out. */
export async function accessToken(): Promise<string | null> {
  await ready;
  if (current && (current.expires_at ?? 0) * 1000 - Date.now() > 30_000) return current.access_token;
  const { data } = await supabase.auth.getSession();
  mirror(data.session);
  return data.session?.access_token ?? null;
}

export function currentUserId(): string | null {
  return current?.user.id ?? null;
}

const AUTH_ERRORS: [RegExp, string][] = [
  [/invalid login credentials/i, 'E-mail ou mot de passe incorrect'],
  [/email not confirmed/i, "Ce compte n'est pas encore confirmé"],
  [/banned/i, 'Ce compte est désactivé'],
  [/rate limit|too many/i, 'Trop de tentatives. Réessayez dans quelques minutes.'],
];

export function authErrorMessage(err: unknown): string {
  const message = (err as { message?: string })?.message ?? '';
  for (const [re, fr] of AUTH_ERRORS) if (re.test(message)) return fr;
  if ((err as { status?: number })?.status === 0 || /fetch/i.test(message)) return 'Connexion au serveur impossible. Vérifiez votre réseau.';
  return 'Connexion impossible';
}
