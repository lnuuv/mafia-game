import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { RecentRooms } from '@/components/RecentRooms';
import { TopBar } from '@/components/TopBar';
import { GAME_MODES } from '@/engine/types';
import { BookIcon, MODE_ICONS, SlidersIcon, UsersIcon } from '@/components/icons';

function ModeIcon({ mode, className }: { mode: (typeof GAME_MODES)[number]; className?: string }) {
  const Icon = MODE_ICONS[mode];
  return <Icon className={className} />;
}

export default async function HomePage() {
  const t = await getTranslations('home');
  const tm = await getTranslations('modes');
  return (
    <>
      <TopBar />
      <main className="mx-auto max-w-5xl px-4 pb-16">
        <section className="grid items-center gap-10 py-10 md:grid-cols-[1fr_auto] md:py-16">
          <div className="stagger space-y-5 text-center md:text-start">
            <p className="text-sm font-semibold tracking-wide text-gold/90">{t('kicker')}</p>
            <h1 className="font-display text-6xl font-extrabold leading-none gold-text sm:text-7xl md:text-8xl">{t('title')}</h1>
            <p className="mx-auto max-w-md text-lg leading-relaxed text-muted md:mx-0">{t('subtitle')}</p>
            <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:justify-center md:justify-start">
              <Link href="/create" className="btn btn-gold text-lg">
                {t('create')}
              </Link>
              <Link href="/join" className="btn btn-outline text-lg">
                {t('join')}
              </Link>
            </div>
            <div className="flex flex-wrap justify-center gap-2 md:justify-start">
              <Link href="/guide" className="btn btn-ghost btn-sm">
                <BookIcon /> {t('howToPlay')}
              </Link>
              <Link href="/friends" className="btn btn-ghost btn-sm">
                <UsersIcon /> {t('friends')}
              </Link>
              <Link href="/settings" className="btn btn-ghost btn-sm">
                <SlidersIcon /> {t('settings')}
              </Link>
            </div>
          </div>
          <div className="relative mx-auto w-56 md:w-72" aria-hidden>
            <div className="absolute -inset-6 rounded-full bg-gold/10 blur-3xl" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/assets/cards/mafia_boss.svg" alt="" className="absolute top-6 w-[80%] -rotate-12 rounded-xl opacity-70 shadow-2xl ltr:-left-10 rtl:-right-10" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/assets/cards/card-back.svg" alt="" className="relative w-full rotate-3 rounded-2xl shadow-[0_30px_80px_-20px_rgb(0_0_0/0.9),0_0_0_1px_rgb(212_175_55/0.5)]" />
          </div>
        </section>

        <RecentRooms />

        <section className="mt-12">
          <h2 className="ornament mb-6 font-display text-xl">{t('modesTitle')}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {GAME_MODES.map((m) => (
              <div key={m} className="panel p-5">
                <div className="mb-2 flex items-center gap-3">
                  <ModeIcon mode={m} className="text-2xl text-gold" />
                  <div>
                    <h3 className="font-bold text-gold-light">{tm(`${m}.name`)}</h3>
                    <p className="text-xs text-muted">{tm(`${m}.short`)}</p>
                  </div>
                </div>
                <p className="text-sm leading-relaxed text-ink/85">{tm(`${m}.desc`)}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </>
  );
}
