'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useAccount } from '@/client/account';
import { UserIcon } from '@/components/icons';

/** Top-bar link to the account page: the username when signed in. */
export function AccountButton() {
  const t = useTranslations('account');
  const { status, account } = useAccount();
  if (status === 'unknown') return <span className="inline-block w-9" aria-hidden />;
  return (
    <Link href="/account" className="btn btn-ghost btn-sm max-w-[10rem]" aria-label={account ? t('title') : t('signIn')}>
      <UserIcon />
      <span className="truncate">{account ? account.username : t('signIn')}</span>
    </Link>
  );
}
