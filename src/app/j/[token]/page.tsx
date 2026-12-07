import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { TopBar } from '@/components/TopBar';
import { InviteJoin } from './InviteJoin';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('invite');
  return { title: t('title'), robots: { index: false } };
}

export default async function InvitePage({ params }: PageProps<'/j/[token]'>) {
  const { token } = await params;
  return (
    <>
      <TopBar back="/" />
      <InviteJoin token={token} />
    </>
  );
}
