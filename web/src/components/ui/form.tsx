import { AlertCircle, Search } from 'lucide-react';
import {
  forwardRef,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { SWATCHES } from '../../../../shared/constants.ts';
import { centsToInput, parseMoney } from '../../lib/format.ts';

export function Field({
  label,
  error,
  hint,
  optional,
  children,
  className,
  htmlFor,
}: {
  label?: ReactNode;
  error?: string;
  hint?: ReactNode;
  optional?: boolean;
  children: ReactNode;
  className?: string;
  htmlFor?: string;
}) {
  return (
    <div className={`field ${className ?? ''}`}>
      {label && (
        <label className="field-label" htmlFor={htmlFor}>
          {label}
          {optional && <span className="opt">facultatif</span>}
        </label>
      )}
      {children}
      {error ? (
        <div className="field-error" role="alert">
          <AlertCircle size={13} aria-hidden />
          {error}
        </div>
      ) : hint ? (
        <div className="field-hint">{hint}</div>
      ) : null}
    </div>
  );
}

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string | null | undefined;
  onChange: (v: string) => void;
  invalid?: boolean;
  inputSize?: 'sm' | 'md';
};

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ value, onChange, invalid, inputSize, className, ...rest }, ref) {
  return (
    <input
      ref={ref}
      className={`input ${inputSize === 'sm' ? 'input-sm' : ''} ${className ?? ''}`}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      aria-invalid={invalid || undefined}
      {...rest}
    />
  );
});

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & {
    value: string | null | undefined;
    onChange: (v: string) => void;
    invalid?: boolean;
    autoGrow?: boolean;
  }
>(function Textarea({ value, onChange, invalid, autoGrow, className, ...rest }, ref) {
  const inner = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    if (!autoGrow || !inner.current) return;
    const el = inner.current;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value, autoGrow]);
  return (
    <textarea
      ref={(el) => {
        inner.current = el;
        if (typeof ref === 'function') ref(el);
        else if (ref) ref.current = el;
      }}
      className={`textarea ${className ?? ''}`}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      aria-invalid={invalid || undefined}
      style={autoGrow ? { resize: 'none', overflow: 'hidden' } : undefined}
      {...rest}
    />
  );
});

export function Select<T extends string>({
  value,
  onChange,
  options,
  placeholder,
  invalid,
  size,
  className,
  ...rest
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange' | 'size'> & {
  value: T | null | undefined;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  placeholder?: string;
  invalid?: boolean;
  size?: 'sm' | 'md';
}) {
  return (
    <select
      className={`select ${size === 'sm' ? 'select-sm' : ''} ${className ?? ''}`}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value as T)}
      aria-invalid={invalid || undefined}
      {...rest}
    >
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Euro amount input: shows "1 299,50", emits cents (or null when empty). */
export function MoneyInput({
  value,
  onChange,
  invalid,
  placeholder = '0',
  id,
  size,
  allowNegative,
  ...rest
}: {
  value: number | null | undefined;
  onChange: (cents: number | null) => void;
  invalid?: boolean;
  placeholder?: string;
  id?: string;
  size?: 'sm' | 'md';
  allowNegative?: boolean;
  disabled?: boolean;
  'aria-label'?: string;
}) {
  const [text, setText] = useState(centsToInput(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(centsToInput(value));
  }, [value]);
  return (
    <div className="input-group" aria-invalid={invalid || undefined} style={size === 'sm' ? { height: 28 } : undefined}>
      <input
        id={id}
        className={`input num ${size === 'sm' ? 'input-sm' : ''}`}
        inputMode="decimal"
        value={text}
        placeholder={placeholder}
        onFocus={() => (focused.current = true)}
        onBlur={() => {
          focused.current = false;
          setText(centsToInput(value));
        }}
        onChange={(e) => {
          const raw = e.target.value.replace(/[^\d,.\s-]/g, '');
          setText(raw);
          const cents = parseMoney(raw);
          onChange(cents === null ? null : allowNegative ? cents : Math.abs(cents));
        }}
        {...rest}
      />
      <span className="input-affix">€</span>
    </div>
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
  id,
  ...rest
}: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; id?: string; 'aria-label'?: string; disabled?: boolean }) {
  const auto = useId();
  const box = (
    <input id={id ?? auto} type="checkbox" className="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} {...rest} />
  );
  if (!label) return box;
  return (
    <label className="check-row" htmlFor={id ?? auto}>
      {box}
      <span>{label}</span>
    </label>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean }) {
  return (
    <label className="check-row" style={disabled ? { opacity: 0.5 } : undefined}>
      <button type="button" role="switch" aria-checked={checked} className="switch" onClick={() => !disabled && onChange(!checked)} disabled={disabled} />
      {label && <span>{label}</span>}
    </label>
  );
}

export function ColorPicker({ value, onChange, colors = SWATCHES }: { value: string; onChange: (c: string) => void; colors?: string[] }) {
  return (
    <div className="color-dots" role="radiogroup">
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          className="color-dot"
          style={{ background: c }}
          aria-pressed={c.toLowerCase() === value.toLowerCase()}
          aria-label={`Couleur ${c}`}
          onClick={() => onChange(c)}
        />
      ))}
    </div>
  );
}

export const SearchInput = forwardRef<
  HTMLInputElement,
  { value: string; onChange: (v: string) => void; placeholder?: string; className?: string; autoFocus?: boolean; size?: 'sm' | 'md' }
>(function SearchInput({ value, onChange, placeholder = 'Rechercher…', className, autoFocus, size }, ref) {
  return (
    <div className={`search-input ${className ?? ''}`}>
      <Search aria-hidden />
      <input
        ref={ref}
        className={`input ${size === 'sm' ? 'input-sm' : ''}`}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        aria-label={placeholder}
      />
    </div>
  );
});
