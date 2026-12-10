'use client';

import { useRouter } from 'next/navigation';
import { useLocale } from 'next-intl';
import { useTransition } from 'react';
import { LOCALE_COOKIE, type Locale } from '@/i18n/config';
import { cx } from './ui';
import { GlobeIcon } from '@/components/icons';

export function setLocaleCookie(locale: Locale): void {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
}

/** Arabic / English switch. Re-renders server components with the new locale. */
export function LanguageSwitch({ onChange, className }: { onChange?: (l: Locale) => void; className?: string }) {
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [pending, start] = useTransition();
  const next: Locale = locale === 'ar' ? 'en' : 'ar';
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        setLocaleCookie(next);
        document.documentElement.lang = next;
        document.documentElement.dir = next === 'ar' ? 'rtl' : 'ltr';
        onChange?.(next);
        start(() => router.refresh());
      }}
      className={cx('btn btn-ghost btn-sm', className)}
      lang={next}
      aria-label={next === 'ar' ? 'التبديل إلى العربية' : 'Switch to English'}
    >
      <GlobeIcon />
      {next === 'ar' ? 'العربية' : 'English'}
    </button>
  );
}
