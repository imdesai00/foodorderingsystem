import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cx } from '@/lib/format';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-foreground hover:bg-primary-hover',
  secondary: 'border border-border-strong bg-surface-raised text-text hover:bg-surface',
  ghost: 'bg-transparent text-text hover:bg-surface',
  danger: 'bg-error text-background hover:opacity-90',
};
const SIZE: Record<ButtonSize, string> = {
  sm: 'min-h-[36px] px-3 text-sm gap-1.5',
  md: 'min-h-touch px-5 text-base gap-2',
  lg: 'min-h-[52px] px-7 text-lg gap-2',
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
    'inline-flex select-none items-center justify-center rounded-full font-medium transition-colors duration-150 motion-safe:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50',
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
    <button ref={ref} type={type} aria-label={label} className={cx('inline-flex items-center justify-center rounded-full transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50', VARIANT[variant], size === 'md' ? 'h-11 w-11' : 'h-9 w-9', className)} {...rest}>
      {children}
    </button>
  );
}
