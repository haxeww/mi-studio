import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Lock, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { loginSchema, setupSchema } from '../../../shared/schemas.ts';
import type { AuthState } from '../../../shared/types.ts';
import { ApiError, http } from '../lib/api.ts';
import { authErrorMessage, supabase } from '../lib/supabase.ts';
import { useForm } from '../lib/use-form.ts';
import { Button } from '../components/ui/button.tsx';
import { Callout } from '../components/ui/display.tsx';
import { Field, Input } from '../components/ui/form.tsx';

function AuthFrame({ title, lede, children, foot }: { title: string; lede: string; children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="auth">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="brand-mark" style={{ width: 34, height: 34, borderRadius: 10, fontSize: 15 }}>
            MI
          </span>
          <div className="brand-name" style={{ fontSize: 18 }}>
            MI Design<span className="dot-accent">.</span>
          </div>
        </div>
        <h1 className="auth-title">{title}</h1>
        <p className="auth-lede">{lede}</p>
        {children}
      </div>
      {foot && <div className="auth-foot">{foot}</div>}
    </div>
  );
}

/** Signs in with Supabase Auth, then lets the API check the account belongs to the studio. */
async function signIn(email: string, password: string): Promise<AuthState> {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  try {
    return await http.post<AuthState>('/auth/signed-in');
  } catch (err) {
    await supabase.auth.signOut({ scope: 'local' });
    if (err instanceof ApiError && err.status === 401) throw new ApiError("Ce compte n'a pas accès à l'espace du studio", 401);
    throw err;
  }
}

export function LoginScreen() {
  const qc = useQueryClient();
  const f = useForm({ email: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const data = f.validate(loginSchema);
    if (!data) return;
    setBusy(true);
    setError(null);
    try {
      qc.setQueryData(['auth'], await signIn(data.email, data.password));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthFrame
      title="Bon retour"
      lede="Connectez-vous à l'espace de travail du studio."
      foot={
        <span className="row gap-2">
          <Lock size={13} aria-hidden /> Accès réservé à l'équipe MI Design
        </span>
      }
    >
      <form onSubmit={submit} className="col gap-4">
        {error && <Callout tone="bad">{error}</Callout>}
        <Field label="E-mail" error={f.errors.email} htmlFor="login-email">
          <Input id="login-email" type="email" autoComplete="username" value={f.values.email} onChange={(v) => f.set('email', v)} invalid={!!f.errors.email} autoFocus />
        </Field>
        <Field label="Mot de passe" error={f.errors.password} htmlFor="login-pw">
          <Input id="login-pw" type="password" autoComplete="current-password" value={f.values.password} onChange={(v) => f.set('password', v)} invalid={!!f.errors.password} />
        </Field>
        <Button type="submit" variant="primary" size="lg" block loading={busy} iconRight={ArrowRight}>
          Se connecter
        </Button>
      </form>
    </AuthFrame>
  );
}

export function SetupScreen() {
  const qc = useQueryClient();
  const f = useForm({ name: '', email: '', password: '', confirm: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const data = f.validate(setupSchema);
    if (!data) return;
    if (f.values.password !== f.values.confirm) {
      f.setErrors({ confirm: 'Les mots de passe ne correspondent pas' });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await http.post('/auth/setup', data);
      qc.setQueryData(['auth'], await signIn(data.email, data.password));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthFrame
      title="Bienvenue"
      lede="Créez le compte administrateur du studio. Vous pourrez ensuite inviter votre associé depuis les paramètres."
      foot={
        <span className="row gap-2">
          <ShieldCheck size={13} aria-hidden /> Mot de passe haché par Supabase Auth, jamais stocké en clair
        </span>
      }
    >
      <form onSubmit={submit} className="col gap-4">
        {error && <Callout tone="bad">{error}</Callout>}
        <Field label="Votre nom" error={f.errors.name} htmlFor="setup-name">
          <Input id="setup-name" value={f.values.name} onChange={(v) => f.set('name', v)} invalid={!!f.errors.name} autoFocus autoComplete="name" />
        </Field>
        <Field label="E-mail" error={f.errors.email} htmlFor="setup-email">
          <Input id="setup-email" type="email" value={f.values.email} onChange={(v) => f.set('email', v)} invalid={!!f.errors.email} autoComplete="username" />
        </Field>
        <div className="form-grid">
          <Field label="Mot de passe" error={f.errors.password} hint="10 caractères minimum" htmlFor="setup-pw">
            <Input id="setup-pw" type="password" value={f.values.password} onChange={(v) => f.set('password', v)} invalid={!!f.errors.password} autoComplete="new-password" />
          </Field>
          <Field label="Confirmation" error={f.errors.confirm} htmlFor="setup-pw2">
            <Input id="setup-pw2" type="password" value={f.values.confirm} onChange={(v) => f.set('confirm', v)} invalid={!!f.errors.confirm} autoComplete="new-password" />
          </Field>
        </div>
        <Button type="submit" variant="primary" size="lg" block loading={busy} iconRight={ArrowRight}>
          Créer l'espace du studio
        </Button>
      </form>
    </AuthFrame>
  );
}
