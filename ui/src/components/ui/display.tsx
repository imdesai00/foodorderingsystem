import { cloneElement, useEffect, useId, useRef, useState, type ElementType, type HTMLAttributes, type ReactElement, type ReactNode } from 'react';
import type { MediaRef } from '@/lib/types';
import { assetUrl } from '@/lib/api';
import { cx } from '@/lib/format';
import { AlertIcon } from './icons';
import { Button } from './Button';

export function Card({ as, interactive, className, ...rest }: HTMLAttributes<HTMLElement> & { as?: ElementType; interactive?: boolean }) {
  const Tag = as ?? 'div';
  // Interactive cards lift off the paper with a hard ink shadow (transform + shadow only; no layout change)
  return <Tag className={cx('rounded-md border border-border bg-surface-raised', interactive && 'transition-[transform,box-shadow,border-color] duration-base ease-snap hover:border-text hover:shadow-stamp motion-safe:hover:-translate-x-0.5 motion-safe:hover:-translate-y-0.5', className)} {...rest} />;
}

export type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'error' | 'info' | 'accent';
const BADGE: Record<BadgeTone, string> = {
  neutral: 'bg-surface text-text border-border',
  primary: 'bg-primary/10 text-primary-ink border-primary/30',
  success: 'bg-success/10 text-success-ink border-success/30',
  warning: 'bg-warning/10 text-warning-ink border-warning/30',
  error: 'bg-error/10 text-error-ink border-error/30',
  info: 'bg-info/10 text-info-ink border-info/30',
  accent: 'bg-accent text-accent-foreground border-transparent',
};
export function Badge({ tone = 'neutral', className, ...rest }: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 font-mono text-[0.6875rem] font-medium uppercase leading-5 tracking-[0.08em]', BADGE[tone], className)} {...rest} />;
}

export function Avatar({ name, src, size = 40, className }: { name: string; src?: string; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
  const style = { width: size, height: size, fontSize: size * 0.4 };
  if (src && !broken) return <img src={src} alt="" width={size} height={size} onError={() => setBroken(true)} style={style} className={cx('shrink-0 rounded-full object-cover', className)} />;
  return <span aria-hidden="true" style={style} className={cx('inline-flex shrink-0 items-center justify-center rounded-full bg-secondary font-medium text-secondary-foreground', className)}>{initials || '?'}</span>;
}

export function Skeleton({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden="true" className={cx('skeleton', className)} {...rest} />;
}
export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return <div aria-hidden="true" className={cx('space-y-2', className)}>{Array.from({ length: lines }, (_, i) => <Skeleton key={i} className={cx('h-4', i === lines - 1 ? 'w-2/3' : 'w-full')} />)}</div>;
}

export function EmptyState({ icon, title, description, action, className, headingLevel = 2 }: { icon?: ReactNode; title: string; description?: string; action?: ReactNode; className?: string; /** 2 under a page title (default), 3 inside a section that already has an h2. */ headingLevel?: 2 | 3 }) {
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  return (
    <div className={cx('flex flex-col items-center gap-3 rounded-md border-2 border-dashed border-border-strong px-6 py-12 text-center', className)}>
      {icon && <div className="text-text-muted" aria-hidden="true">{icon}</div>}
      <Heading className="font-display text-3xl font-normal">{title}</Heading>
      {description && <p className="max-w-prose text-text-muted">{description}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ title = 'Something went wrong', message, onRetry, retryLabel = 'Try again', className, headingLevel = 2 }: { title?: string; message?: string; onRetry?: () => void; retryLabel?: string; headingLevel?: 2 | 3; className?: string }) {
  return (
    <div role="alert" className={cx('flex flex-col items-center gap-3 rounded-md border-2 border-error/50 bg-error/5 px-6 py-10 text-center', className)}>
      <AlertIcon size={28} className="text-error" />
      {headingLevel === 3 ? <h3 className="text-xl">{title}</h3> : <h2 className="text-xl">{title}</h2>}
      {message && <p className="max-w-prose text-text-muted">{message}</p>}
      {onRetry && <Button variant="secondary" onClick={onRetry}>{retryLabel}</Button>}
    </div>
  );
}

export interface ImageWithPlaceholderProps {
  media: Pick<MediaRef, 'url' | 'width' | 'height' | 'blurDataUrl' | 'variants' | 'alt'> | null | undefined;
  /** Overrides the media's alt text. Pass "" for purely decorative images. */
  alt?: string;
  sizes?: string;
  priority?: boolean;
  className?: string;
  imgClassName?: string;
  /** Shown when there is no image or it fails to load. */
  fallback?: ReactNode;
}

/** Responsive AVIF/WebP via srcset, explicit width/height (no layout shift), and a blurred placeholder while loading. */
export function ImageWithPlaceholder({ media, alt, sizes = '100vw', priority, className, imgClassName, fallback }: ImageWithPlaceholderProps) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => { if (ref.current?.complete && ref.current.naturalWidth > 0) setLoaded(true); }, []);
  if (!media || failed) return <div className={cx('flex items-center justify-center bg-surface text-text-muted', className)}>{fallback}</div>;

  const srcset = (fmt: string) => media.variants.filter((v) => v.format === fmt).sort((a, b) => a.width - b.width).map((v) => `${assetUrl(v.url)} ${v.width}w`).join(', ');
  const avif = srcset('avif');
  const webp = srcset('webp');
  return (
    <div className={cx('relative overflow-hidden bg-surface', className)} style={{ backgroundImage: media.blurDataUrl ? `url(${media.blurDataUrl})` : undefined, backgroundSize: 'cover' }}>
      <picture>
        {avif && <source type="image/avif" srcSet={avif} sizes={sizes} />}
        {webp && <source type="image/webp" srcSet={webp} sizes={sizes} />}
        <img
          ref={ref} src={assetUrl(media.url)} alt={alt ?? media.alt} width={media.width} height={media.height} sizes={sizes}
          loading={priority ? 'eager' : 'lazy'} decoding={priority ? 'sync' : 'async'} fetchPriority={priority ? 'high' : undefined}
          onLoad={() => setLoaded(true)} onError={() => setFailed(true)}
          className={cx('h-full w-full object-cover transition-opacity duration-500 motion-reduce:transition-none', loaded ? 'opacity-100' : 'opacity-0', imgClassName)}
        />
      </picture>
    </div>
  );
}

export function Tooltip({ content, children, delayMs = 400 }: { content: string; children: ReactElement<{ 'aria-describedby'?: string }>; delayMs?: number }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = () => { clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(true), delayMs); };
  const hide = () => { clearTimeout(timer.current); setOpen(false); };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open]);
  // The description must hang off the focusable control itself to be announced when it receives focus.
  const trigger = cloneElement(children, { 'aria-describedby': [children.props['aria-describedby'], open ? id : undefined].filter(Boolean).join(' ') || undefined });
  return (
    <span className="relative inline-flex" onMouseEnter={show} onMouseLeave={hide} onFocus={() => { clearTimeout(timer.current); setOpen(true); }} onBlur={hide}>
      {trigger}
      {open && <span id={id} role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-2 -translate-x-1/2 whitespace-nowrap rounded bg-text px-2.5 py-1.5 text-xs font-medium text-background shadow-2">{content}</span>}
    </span>
  );
}
