import type { Context } from 'hono';
import { Hono } from 'hono';
import type { z } from 'zod';
import type { User } from '../../shared/types.ts';

export type AppEnv = {
  Variables: {
    user: User;
    sessionId: string | null;
    clientId: string | null;
  };
};

export function router() {
  return new Hono<AppEnv>();
}

export type Ctx = Context<AppEnv>;

export class HttpError extends Error {
  status: number;
  fields?: Record<string, string>;
  constructor(status: number, message: string, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export const notFound = (what = 'Élément') => new HttpError(404, `${what} introuvable`);
export const forbidden = (msg = "Vous n'avez pas les droits nécessaires pour cette action") => new HttpError(403, msg);
export const badRequest = (msg: string, fields?: Record<string, string>) => new HttpError(400, msg, fields);

/** Validates a value with a schema, throwing a 422 with per-field messages. */
export function validate<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.') || '_';
    if (!fields[key]) fields[key] = issue.message;
  }
  const first = Object.values(fields)[0] ?? 'Données invalides';
  throw new HttpError(422, first, fields);
}

export async function body<S extends z.ZodType>(c: Ctx, schema: S): Promise<z.infer<S>> {
  let json: unknown;
  try {
    json = await c.req.json();
  } catch {
    throw badRequest('Corps de requête JSON invalide');
  }
  return validate(schema, json);
}
