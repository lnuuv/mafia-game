import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { roomCodeSchema } from '@/lib/schemas';
import { RoomApp } from './RoomApp';

export async function generateMetadata({ params }: PageProps<'/room/[code]'>): Promise<Metadata> {
  const { code } = await params;
  const t = await getTranslations('lobby');
  return { title: `${t('title')} · ${code.toUpperCase()}`, robots: { index: false } };
}

export default async function RoomPage({ params }: PageProps<'/room/[code]'>) {
  const { code: raw } = await params;
  const parsed = roomCodeSchema.safeParse(raw);
  if (!parsed.success) notFound();
  if (parsed.data !== raw) redirect(`/room/${parsed.data}`);
  return <RoomApp code={parsed.data} />;
}
