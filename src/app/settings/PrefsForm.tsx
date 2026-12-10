'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useSyncExternalStore } from 'react';
import { alertTurn, canVibrate, unlockAudio } from '@/client/feedback';
import { getNative, useNativeCapabilities } from '@/client/native';
import { say } from '@/client/narrator';
import { setPrefs, usePrefs } from '@/client/prefs';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { Segmented, Toggle } from '@/components/ui';
import { VibrateIcon, VolumeIcon } from '@/components/icons';

const subscribeNothing = () => () => undefined;

export function PrefsForm() {
  const t = useTranslations('prefs');
  const tn = useTranslations('narrator');
  const locale = useLocale() as 'ar' | 'en';
  const prefs = usePrefs();
  const vibrates = useSyncExternalStore(subscribeNothing, canVibrate, () => true);
  // Android app: the narrator uses the phone's text-to-speech voices, which may lack Arabic.
  const caps = useNativeCapabilities();
  const voiceMissing = caps?.tts?.[locale] === false;

  return (
    <div className="space-y-4">
      <section className="panel flex items-center justify-between gap-3 p-4">
        <span className="font-bold">{t('language')}</span>
        <LanguageSwitch />
      </section>

      <section className="panel space-y-1 p-4">
        <h2 className="mb-1 font-bold text-gold-light">{t('sound')}</h2>
        <Toggle label={t('mute')} checked={prefs.muted} onChange={(v) => setPrefs({ muted: v })} />
        <label className="block py-2">
          <span className="mb-2 flex justify-between text-[0.95rem]">
            {t('volume')} <span className="text-muted" dir="ltr">{Math.round(prefs.volume * 100)}%</span>
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={prefs.volume}
            disabled={prefs.muted}
            onChange={(e) => setPrefs({ volume: Number(e.target.value) })}
            className="w-full accent-[var(--color-gold)]"
          />
        </label>
        <div className="py-2">
          <Segmented
            label={t('narratorHere')}
            value={prefs.narratorHere}
            onChange={(v) => setPrefs({ narratorHere: v })}
            options={(['auto', 'on', 'off'] as const).map((v) => ({ value: v, label: t(`narratorHereOptions.${v}`) }))}
          />
          <p className="mt-1 text-xs text-muted">{t('narratorHereHint')}</p>
        </div>
        <div className="py-2">
          <Segmented
            label={t('voice')}
            value={prefs.voice}
            onChange={(v) => setPrefs({ voice: v })}
            options={(['auto', 'browser', 'server'] as const).map((v) => ({ value: v, label: t(`voiceOptions.${v}`) }))}
          />
        </div>
        {voiceMissing && (
          <div role="status" className="space-y-2 rounded-xl border border-gold/30 bg-night/60 p-3 text-sm">
            <p className="text-muted">{t('voiceMissing')}</p>
            {caps?.installVoice && (
              <button type="button" className="btn btn-outline btn-sm" onClick={() => void getNative()?.installVoice().catch(() => undefined)}>
                {t('installVoice')}
              </button>
            )}
          </div>
        )}
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={prefs.muted}
          onClick={() => {
            unlockAudio();
            void say(null, tn('night_start'), { code: '', lang: locale, clips: [], useCustomClips: false });
          }}
        >
          <VolumeIcon /> {t('testNarrator')}
        </button>
      </section>

      <section className="panel space-y-1 p-4">
        <h2 className="mb-1 font-bold text-gold-light">{t('vibration')}</h2>
        <Toggle label={t('vibration')} hint={vibrates ? undefined : t('noVibration')} checked={prefs.vibration} onChange={(v) => setPrefs({ vibration: v })} />
        <Toggle label={t('alertSound')} checked={prefs.alertSound} onChange={(v) => setPrefs({ alertSound: v })} />
        <Toggle label={t('flash')} checked={prefs.flash} onChange={(v) => setPrefs({ flash: v })} />
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => {
            unlockAudio();
            alertTurn({ vibration: true, visual: true, sound: true });
          }}
        >
          <VibrateIcon /> {t('testVibration')}
        </button>
      </section>

      <section className="panel space-y-1 p-4">
        <Toggle label={t('reducedMotion')} checked={prefs.reducedMotion} onChange={(v) => setPrefs({ reducedMotion: v })} />
        <Toggle label={t('keepAwake')} checked={prefs.keepAwake} onChange={(v) => setPrefs({ keepAwake: v })} />
      </section>
    </div>
  );
}
