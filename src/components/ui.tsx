'use client';

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useBackHandler } from '@/client/native';
import { ChevronDownIcon } from '@/components/icons';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-hidden
      className={cx('inline-block size-5 animate-spin rounded-full border-2 border-gold/30 border-t-gold', className)}
    />
  );
}

export function FullScreenLoader({ label }: { label: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 text-muted">
      <Spinner className="size-8" />
      <p>{label}</p>
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className={cx('flex cursor-pointer items-start justify-between gap-4 py-2.5', disabled && 'cursor-default opacity-60')}>
      <span className="min-w-0">
        <span className="block text-[0.95rem] leading-snug">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-muted">{hint}</span>}
      </span>
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input
          id={id}
          type="checkbox"
          role="switch"
          className="peer sr-only"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="h-7 w-12 rounded-full border border-gold/30 bg-black/40 transition-colors peer-checked:border-gold peer-checked:bg-gold/35 peer-focus-visible:ring-2 peer-focus-visible:ring-gold-light" />
        <span className="absolute top-1 size-5 rounded-full bg-muted shadow transition-all start-1 peer-checked:bg-gold-light peer-checked:start-6" />
      </span>
    </label>
  );
}

export function Stepper({
  value,
  onChange,
  min,
  max,
  step = 1,
  label,
  disabled,
  format,
}: {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  label?: ReactNode;
  disabled?: boolean;
  format?: (v: number) => string;
}) {
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      {label && <span className="min-w-0 text-[0.95rem] leading-snug">{label}</span>}
      <div className="flex shrink-0 items-center gap-1 rounded-xl border border-gold/25 bg-black/30 p-1">
        <button
          type="button"
          className="grid size-9 place-items-center rounded-lg text-xl text-gold-light hover:bg-gold/10 disabled:opacity-30"
          disabled={disabled || value <= min}
          onClick={() => onChange(clamp(value - step))}
          aria-label="−"
        >
          −
        </button>
        <span className="min-w-10 text-center font-bold tabular-nums" aria-live="polite">
          {format ? format(value) : value}
        </span>
        <button
          type="button"
          className="grid size-9 place-items-center rounded-lg text-xl text-gold-light hover:bg-gold/10 disabled:opacity-30"
          disabled={disabled || value >= max}
          onClick={() => onChange(clamp(value + step))}
          aria-label="+"
        >
          +
        </button>
      </div>
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  disabled,
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  label?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <div className="py-2">
      {label && <div className="mb-2 text-[0.95rem] leading-snug">{label}</div>}
      <div role="radiogroup" className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={cx(
              'rounded-lg border px-3 py-2 text-sm font-semibold transition-colors',
              o.value === value
                ? 'border-gold bg-gold/20 text-gold-light'
                : 'border-white/10 bg-white/[0.03] text-muted hover:border-gold/40 hover:text-ink',
              disabled && 'pointer-events-none opacity-60',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Section({
  title,
  children,
  defaultOpen = false,
  badge,
}: {
  title: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  badge?: ReactNode;
}) {
  return (
    <details className="group panel overflow-hidden" open={defaultOpen}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 font-bold text-gold-light [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2">
          {title}
          {badge}
        </span>
        <ChevronDownIcon className="text-gold transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-gold/10 px-4 pb-4 pt-1">{children}</div>
    </details>
  );
}

export function Modal({ open, onClose, children, labelledBy }: { open: boolean; onClose: () => void; children: ReactNode; labelledBy?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  // Android app: the back button closes the dialog, like Escape.
  useBackHandler(open, () => {
    onClose();
    return true;
  });
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="m-auto w-[min(92vw,28rem)] rounded-2xl border border-gold/40 bg-coal p-0 text-ink shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-sm"
    >
      {open && <div className="p-5">{children}</div>}
    </dialog>
  );
}

/** Promise-based confirmation dialog. */
export function useConfirm(): [(message: string, opts?: { danger?: boolean; confirmLabel?: string }) => Promise<boolean>, ReactNode] {
  const t = useTranslations('common');
  const [state, setState] = useState<{ message: string; danger?: boolean; confirmLabel?: string; resolve: (v: boolean) => void } | null>(null);
  const id = useId();
  const confirm = useCallback(
    (message: string, opts?: { danger?: boolean; confirmLabel?: string }) =>
      new Promise<boolean>((resolve) => setState({ message, ...opts, resolve })),
    [],
  );
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  const dialog = (
    <Modal open={state !== null} onClose={() => close(false)} labelledBy={id}>
      <p id={id} className="mb-5 text-lg leading-relaxed">
        {state?.message}
      </p>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={() => close(false)}>
          {t('cancel')}
        </button>
        <button type="button" className={cx('btn', state?.danger ? 'btn-danger' : 'btn-gold')} onClick={() => close(true)} autoFocus>
          {state?.confirmLabel ?? t('confirm')}
        </button>
      </div>
    </Modal>
  );
  return [confirm, dialog];
}

export function ErrorNote({ code }: { code: string | null }) {
  const t = useTranslations('errors');
  if (!code) return null;
  return (
    <p role="alert" className="rounded-xl border border-blood/40 bg-blood/10 px-3 py-2 text-sm text-blood-light">
      {t.has(code) ? t(code) : t('SERVER_ERROR')}
    </p>
  );
}

export function useCountdown(endsAt: number | null, offset: number, paused: boolean, pausedRemainingMs: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt || paused) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [endsAt, paused]);
  if (paused) return pausedRemainingMs;
  if (!endsAt) return null;
  return Math.max(0, endsAt - (now + offset));
}

export function formatClock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function Countdown({
  endsAt,
  durationMs,
  offset,
  paused,
  pausedRemainingMs,
  large,
}: {
  endsAt: number | null;
  durationMs: number | null;
  offset: number;
  paused: boolean;
  pausedRemainingMs: number | null;
  large?: boolean;
}) {
  const remaining = useCountdown(endsAt, offset, paused, pausedRemainingMs);
  if (remaining === null) return null;
  const pct = durationMs ? Math.max(0, Math.min(1, remaining / durationMs)) : 1;
  const urgent = remaining < 10_000;
  const size = large ? 128 : 56;
  const r = size / 2 - 5;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }} aria-label={formatClock(remaining)} role="timer">
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(212 175 55 / 0.15)" strokeWidth={large ? 6 : 4} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={urgent ? 'var(--color-blood-light)' : 'var(--color-gold)'}
          strokeWidth={large ? 6 : 4}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          style={{ transition: 'stroke-dashoffset 0.25s linear' }}
        />
      </svg>
      <span className={cx('absolute font-bold tabular-nums', large ? 'text-3xl' : 'text-sm', urgent ? 'text-blood-light' : 'text-gold-light', paused && 'opacity-60')}>
        {formatClock(remaining)}
      </span>
    </div>
  );
}
