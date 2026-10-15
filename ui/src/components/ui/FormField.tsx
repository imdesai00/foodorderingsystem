import { useId, type ReactNode } from 'react';
import { cx } from '@/lib/format';

export interface FieldControlProps {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
  'aria-required'?: true;
  required?: boolean;
}

export interface FormFieldProps {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  /** Visually hide the label (it stays available to screen readers). */
  hideLabel?: boolean;
  className?: string;
  children: (props: FieldControlProps) => ReactNode;
}

/** Wires a label, hint and error message to a control with correct ids and ARIA. */
export function FormField({ label, hint, error, required, hideLabel, className, children }: FormFieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className={cx('text-sm font-medium text-text', hideLabel && 'sr-only')}>
        {label}
        {required && <span aria-hidden="true" className="ml-0.5 text-error">*</span>}
      </label>
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined, 'aria-required': required ? true : undefined, required })}
      {hint && !error && <p id={hintId} className="text-sm text-text-muted">{hint}</p>}
      {error && <p id={errorId} role="alert" className="text-sm font-medium text-error">{error}</p>}
    </div>
  );
}
