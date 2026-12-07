import { cookies, headers } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, type Locale } from './config';

/** Locale comes from the user's saved choice, then the browser, then Arabic. */
export default getRequestConfig(async () => {
  const saved = (await cookies()).get(LOCALE_COOKIE)?.value;
  let locale: Locale = DEFAULT_LOCALE;
  if (isLocale(saved)) {
    locale = saved;
  } else {
    const accept = (await headers()).get('accept-language') ?? '';
    const first = accept.split(',')[0]?.trim().slice(0, 2).toLowerCase();
    if (first === 'en') locale = 'en';
  }
  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
    timeZone: 'UTC',
  };
});
