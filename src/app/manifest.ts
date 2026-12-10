import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Mafia — مافيا',
    short_name: 'Mafia',
    description: 'A multiplayer Mafia party game — لعبة مافيا جماعية',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#060508',
    theme_color: '#060508',
    icons: [
      { src: '/icons/icon-192.png?v=2', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png?v=2', sizes: '512x512', type: 'image/png' },
      { src: '/icons/icon-512.png?v=2', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
