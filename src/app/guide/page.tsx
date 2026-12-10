import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { CardThumb, FactionBadge } from '@/components/RoleCard';
import { TopBar } from '@/components/TopBar';
import { ROLE_REGISTRY } from '@/engine/roles/registry';
import { CARD_IDS, GAME_MODES, STATUS_IDS } from '@/engine/types';
import { CardsIcon, DaggerIcon, STATUS_ICONS, TownIcon } from '@/components/icons';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('guide');
  return { title: t('title') };
}

const FLOW = ['reveal', 'night', 'morning', 'discussion', 'accusation', 'defense', 'voting', 'end'] as const;
function StatusIcon({ id }: { id: (typeof STATUS_IDS)[number] }) {
  const Icon = STATUS_ICONS[id];
  return <Icon className="mt-0.5 text-xl text-gold" />;
}

export default async function GuidePage() {
  const t = await getTranslations('guide');
  const tm = await getTranslations('modes');
  const tr = await getTranslations('roles');
  const ts = await getTranslations('statuses');
  return (
    <>
      <TopBar back="/" />
      <main className="mx-auto max-w-3xl space-y-10 px-4 pb-20 pt-6">
        <header className="space-y-3">
          <h1 className="font-display text-4xl font-bold gold-text">{t('title')}</h1>
          <p className="text-lg leading-relaxed text-ink/90">{t('intro')}</p>
        </header>

        <section className="panel space-y-2 p-5">
          <h2 className="font-display text-2xl text-gold-light">{t('goalTitle')}</h2>
          <p className="flex items-start gap-2">
            <TownIcon className="mt-1 text-gold" /> <span>{t('goalTown')}</span>
          </p>
          <p className="flex items-start gap-2">
            <DaggerIcon className="mt-1 text-blood-light" /> <span>{t('goalMafia')}</span>
          </p>
          <p className="flex items-start gap-2">
            <CardsIcon className="mt-1 text-dusk" /> <span>{t('goalIndependent')}</span>
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="ornament font-display text-2xl">{t('flowTitle')}</h2>
          <ol className="space-y-2">
            {FLOW.map((k, i) => (
              <li key={k} className="flex gap-3 rounded-xl border border-white/8 bg-white/[0.03] p-3">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-gold/15 text-sm font-bold text-gold-light">{i + 1}</span>
                <span className="leading-relaxed">{t(`flow.${k}`)}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="space-y-3">
          <h2 className="ornament font-display text-2xl">{t('modesTitle')}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {GAME_MODES.map((m) => (
              <div key={m} className="panel p-4">
                <h3 className="font-bold text-gold-light">{tm(`${m}.name`)}</h3>
                <p className="mb-1 text-xs text-muted">{tm(`${m}.short`)}</p>
                <p className="text-sm leading-relaxed">{tm(`${m}.desc`)}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-3" id="roles">
          <h2 className="ornament font-display text-2xl">{t('rolesTitle')}</h2>
          <p className="text-sm text-muted">{t('rolesHint')}</p>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {CARD_IDS.map((id) => (
              <li key={id}>
                <Link href={`/guide/${id}`} className="group block space-y-2 rounded-xl p-1 transition hover:bg-white/5 focus-visible:bg-white/5">
                  <CardThumb card={id} className="w-full transition group-hover:-translate-y-1" />
                  <p className="text-center font-semibold">{tr(`${id}.name`)}</p>
                  <div className="flex justify-center">{id !== 'lovers' && <FactionBadge faction={ROLE_REGISTRY[id].defaultFaction} />}</div>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="ornament font-display text-2xl">{t('statusesTitle')}</h2>
          <p className="text-sm text-muted">{t('statusesIntro')}</p>
          <ul className="space-y-2">
            {STATUS_IDS.map((s) => (
              <li key={s} className="panel flex gap-3 p-3">
                <StatusIcon id={s} />
                <div>
                  <p className="font-bold">{ts(`${s}.name`)}</p>
                  <p className="text-sm text-ink/85">{ts(`${s}.desc`)}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="grid gap-3 sm:grid-cols-3">
          {(['voting', 'death', 'fair'] as const).map((k) => (
            <div key={k} className="panel p-4">
              <h2 className="mb-1 font-bold text-gold-light">{t(`${k}Title`)}</h2>
              <p className="text-sm leading-relaxed">{t(k)}</p>
            </div>
          ))}
        </section>

        <div className="flex justify-center">
          <Link href="/create" className="btn btn-gold">
            {(await getTranslations('home'))('create')}
          </Link>
        </div>
      </main>
    </>
  );
}
