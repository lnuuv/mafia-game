import type { Metadata, Viewport } from 'next';
import { Amiri, Cairo, Cinzel } from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import { InviteNotices } from '@/components/account/InviteNotices';
import { ClientBoot } from '@/components/ClientBoot';
import { dirFor, isLocale } from '@/i18n/config';
import './globals.css';

const cairo = Cairo({ subsets: ['arabic', 'latin'], variable: '--font-cairo', display: 'swap' });
const cinzel = Cinzel({ subsets: ['latin'], weight: ['600', '700', '800'], variable: '--font-cinzel', display: 'swap' });
const amiri = Amiri({ subsets: ['arabic'], weight: ['400', '700'], variable: '--font-amiri', display: 'swap' });

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return {
    title: { default: t('title'), template: `%s · ${t('title')}` },
    description: t('description'),
    applicationName: t('title'),
    icons: {
      icon: [{ url: '/icons/icon-192.png?v=2', sizes: '192x192', type: 'image/png' }],
      apple: '/icons/apple-touch-icon.png?v=2',
    },
    appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: t('title') },
    formatDetection: { telephone: false },
  };
}

export const viewport: Viewport = {
  themeColor: '#060508',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function RootLayout({ children }: LayoutProps<'/'>) {
  const raw = await getLocale();
  const locale = isLocale(raw) ? raw : 'ar';
  return (
    <html lang={locale} dir={dirFor(locale)} className={`${cairo.variable} ${cinzel.variable} ${amiri.variable} h-full antialiased`}>
      <body className="min-h-dvh">
        <NextIntlClientProvider>
          <ClientBoot />
          {children}
          <InviteNotices />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
