import { useCallback, useRef, useState } from 'react';
import type { z } from 'zod';
import { ApiError } from './api.ts';

/**
 * Minimal controlled-form helper: values + per-field errors,
 * validated with the same zod schema the API uses.
 */
export function useForm<T extends Record<string, unknown>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const dirty = useRef(false);

  const set = useCallback(<K extends keyof T>(key: K, value: T[K]) => {
    dirty.current = true;
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!e[key as string]) return e;
      const { [key as string]: _removed, ...rest } = e;
      return rest;
    });
  }, []);

  const patch = useCallback((p: Partial<T>) => {
    dirty.current = true;
    setValues((v) => ({ ...v, ...p }));
  }, []);

  /** Returns parsed data, or null after setting field errors. */
  const validate = useCallback(
    <S extends z.ZodType>(schema: S, data: unknown = values): z.infer<S> | null => {
      const r = schema.safeParse(data);
      if (r.success) {
        setErrors({});
        return r.data;
      }
      const errs: Record<string, string> = {};
      for (const issue of r.error.issues) {
        const k = issue.path.join('.') || '_';
        if (!errs[k]) errs[k] = issue.message;
      }
      setErrors(errs);
      return null;
    },
    [values],
  );

  const applyServerErrors = useCallback((e: unknown) => {
    if (e instanceof ApiError && Object.keys(e.fields).length) setErrors(e.fields);
  }, []);

  const reset = useCallback((next: T) => {
    dirty.current = false;
    setValues(next);
    setErrors({});
  }, []);

  return { values, errors, set, patch, validate, setErrors, applyServerErrors, reset, isDirty: () => dirty.current };
}
