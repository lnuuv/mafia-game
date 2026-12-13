'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { setAccount } from '@/client/account';
import { api, errorCode } from '@/client/api';
import { PasswordInput } from '@/components/account/fields';
import { ErrorNote, Spinner } from '@/components/ui';
import { CheckIcon, MailIcon } from '@/components/icons';
import { PASSWORD_MIN, safeNext, type AccountView } from '@/lib/account';

/** Step 1: email → a 6-digit code is sent. Step 2: code + new password → signed in. */
export function ForgotForm({ initialEmail, next }: { initialEmail: string; next?: string }) {
  const t = useTranslations('forgot');
  const ta = useTranslations('account');
  const tc = useTranslations('common');
  const router = useRouter();
  const id = useId();
  const [step, setStep] = useState<'email' | 'code' | 'done'>('email');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/api/account/password/forgot', { method: 'POST', json: { email: email.trim() } });
      setStep('code');
    } catch (err) {
      setError(errorCode(err));
    } finally {
      setBusy(false);
    }
  }

  async function reset(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ account: AccountView }>('/api/account/password/reset', {
        method: 'POST',
        json: { email: email.trim(), code, password },
      });
      setAccount(res.account);
      setStep('done');
    } catch (err) {
      setError(errorCode(err));
    } finally {
      setBusy(false);
    }
  }

  if (step === 'done') {
    return (
      <div className="panel panel-strong space-y-4 p-5 text-center">
        <CheckIcon className="text-4xl text-gold" />
        <p className="leading-relaxed">{t('done')}</p>
        <button type="button" className="btn btn-gold w-full" onClick={() => router.replace(safeNext(next) ?? '/account')}>
          {tc('continue')}
        </button>
      </div>
    );
  }

  if (step === 'email') {
    return (
      <form onSubmit={sendCode} className="panel panel-strong space-y-4 p-5">
        <p className="text-sm leading-relaxed text-muted">{t('intro')}</p>
        <div>
          <label htmlFor={`${id}-email`} className="label">
            {ta('email')}
          </label>
          <input
            id={`${id}-email`}
            className="input"
            type="email"
            required
            autoComplete="email"
            inputMode="email"
            dir="ltr"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <ErrorNote code={error} />
        <button type="submit" className="btn btn-gold w-full" disabled={busy}>
          {busy ? <Spinner /> : <MailIcon />}
          {busy ? t('sending') : t('send')}
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={reset} className="panel panel-strong space-y-4 p-5">
      <p className="text-sm leading-relaxed text-muted">{t('sent', { email: email.trim() })}</p>
      <div>
        <label htmlFor={`${id}-code`} className="label">
          {t('code')}
        </label>
        <input
          id={`${id}-code`}
          className="input text-center font-mono text-3xl tracking-[0.4em]"
          required
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6,10}"
          maxLength={10}
          dir="ltr"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 10))}
        />
      </div>
      <div>
        <label htmlFor={`${id}-password`} className="label">
          {t('newPassword')}
        </label>
        <PasswordInput id={`${id}-password`} value={password} onChange={setPassword} autoComplete="new-password" minLength={PASSWORD_MIN} />
        <p className="mt-1.5 text-xs text-muted">{ta('passwordHint')}</p>
      </div>
      <ErrorNote code={error} />
      <button type="submit" className="btn btn-gold w-full" disabled={busy || code.length < 6}>
        {busy && <Spinner />}
        {busy ? t('saving') : t('save')}
      </button>
      <div className="flex justify-between gap-2 text-sm">
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void sendCode()}>
          {t('resend')}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={busy}
          onClick={() => {
            setStep('email');
            setCode('');
            setError(null);
          }}
        >
          {t('otherEmail')}
        </button>
      </div>
    </form>
  );
}
