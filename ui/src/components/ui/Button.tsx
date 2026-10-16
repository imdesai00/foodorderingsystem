import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cx } from '@/lib/format';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-foreground hover:bg-primary-hover',
  // Ink outline that inverts on hover: the receipt's "negative" state
  secondary: 'border-2 border-text bg-transparent text-text hover:bg-text hover:text-background',
  ghost: 'bg-transparent text-text hover:bg-text/[0.07]',
  danger: 'bg-error text-background hover:opacity-90',
};
const SIZE: Record<ButtonSize, string> = {
  sm: 'min-h-[36px] px-3 text-xs gap-1.5',
  md: 'min-h-touch px-5 text-sm gap-2',
  lg: 'min-h-[56px] px-7 text-base gap-2.5',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  /** Accessible text announced while loading. */
  loadingLabel?: string;
  leadingIcon?: ReactNode;
  fullWidth?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function buttonClasses(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', fullWidth = false): string {
  return cx(
    // Mono capitals: buttons speak in the ticket's voice. A press nudges the button 1px down like a key, nothing bouncy.
    'inline-flex select-none items-center justify-center rounded font-mono font-semibold uppercase tracking-[0.08em] transition-[color,background-color,transform] duration-fast ease-snap motion-safe:active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50',
    VARIANT[variant], SIZE[size], fullWidth && 'w-full',
  );
}

export function Button({ variant = 'primary', size = 'md', loading = false, loadingLabel = 'Loading', leadingIcon, fullWidth, className, children, disabled, type = 'button', ref, ...rest }: ButtonProps) {
  return (
    <button ref={ref} type={type} disabled={disabled || loading} aria-busy={loading || undefined} className={cx(buttonClasses(variant, size, fullWidth), className)} {...rest}>
      {loading ? <Spinner size={size === 'lg' ? 22 : 18} label={loadingLabel} /> : leadingIcon}
      {children}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  /** Required: an icon alone has no accessible name. */
  label: string;
  variant?: Exclude<ButtonVariant, 'primary'> | 'primary';
  size?: 'sm' | 'md';
  ref?: Ref<HTMLButtonElement>;
}
export function IconButton({ label, variant = 'ghost', size = 'md', className, children, type = 'button', ref, ...rest }: IconButtonProps) {
  return (
    <button ref={ref} type={type} aria-label={label} className={cx('inline-flex items-center justify-center rounded transition-colors duration-fast disabled:cursor-not-allowed disabled:opacity-50', VARIANT[variant], size === 'md' ? 'h-11 w-11' : 'h-9 w-9', className)} {...rest}>
      {children}
    </button>
  );
}
