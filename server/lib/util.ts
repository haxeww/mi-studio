import { randomBytes } from 'node:crypto';

/** 16-char URL-safe random id (96 bits). */
export function newId(): string {
  return randomBytes(12).toString('base64url');
}

export function nowISO(): string {
  return new Date().toISOString();
}

export function bool(v: unknown): boolean {
  return v === 1 || v === true || v === '1';
}

export function parseJSON<T>(v: unknown, fallback: T): T {
  if (typeof v !== 'string' || !v) return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
}

/** Escapes LIKE wildcards; use with ESCAPE '\\'. */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
}

export function clientDisplayName(c: { company?: unknown; first_name?: unknown; last_name?: unknown }): string {
  const person = [c.first_name, c.last_name].filter(Boolean).join(' ');
  return (c.company as string) || person || 'Client sans nom';
}

/** SQL expression for a client's display name, given a table alias. */
export function clientNameSql(alias: string): string {
  return `COALESCE(NULLIF(${alias}.company, ''), TRIM(COALESCE(${alias}.first_name, '') || ' ' || COALESCE(${alias}.last_name, '')))`;
}
