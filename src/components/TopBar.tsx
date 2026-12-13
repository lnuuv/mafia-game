import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { AccountButton } from './account/AccountButton';
import { LanguageSwitch } from './LanguageSwitch';
import { ArrowBackIcon } from '@/components/icons';

/** Header for the non-game pages. */
export async function TopBar({ back }: { back?: string }) {
  const t = await getTranslations('common');
  return (
    <header className="sticky top-0 z-30 border-b border-gold/10 bg-night/80 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
        <div className="flex items-center gap-2">
          {back && (
            <Link href={back} className="btn btn-ghost btn-sm" aria-label={t('back')}>
              <ArrowBackIcon />
              <span className="hidden sm:inline">{t('back')}</span>
            </Link>
          )}
          <Link href="/" className="font-display text-lg font-bold gold-text">
            {t('appName')}
          </Link>
        </div>
        <div className="flex items-center gap-1">
          <AccountButton />
          <LanguageSwitch />
        </div>
      </div>
    </header>
  );
}
