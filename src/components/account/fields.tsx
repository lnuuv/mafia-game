'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { EyeIcon } from '@/components/icons';

/** Password field with a show/hide button. */
export function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  minLength,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: 'current-password' | 'new-password';
  minLength?: number;
}) {
  const t = useTranslations('account');
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        className="input pe-12"
        type={shown ? 'text' : 'password'}
        required
        minLength={minLength}
        maxLength={72}
        autoComplete={autoComplete}
        dir="ltr"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        className="absolute inset-y-0 end-0 flex w-11 items-center justify-center text-muted hover:text-gold"
        aria-label={shown ? t('hidePassword') : t('showPassword')}
        aria-pressed={shown}
        onClick={() => setShown((s) => !s)}
      >
        <EyeIcon />
      </button>
    </div>
  );
}

/** Copies text and shows "copied" for a moment. */
export function useCopy(): [string | null, (key: string, text: string) => Promise<void>] {
  const [copied, setCopied] = useState<string | null>(null);
  async function copy(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 1800);
    } catch {
      /* clipboard blocked */
    }
  }
  return [copied, copy];
}
