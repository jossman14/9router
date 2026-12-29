export default function manifest() {
  return {
    name: 'Setrum',
    short_name: 'Setrum',
    description: 'Token AI prabayar: isi dulu, pakai lewat satu kunci API.',
    start_url: '/',
    display: 'standalone',
    background_color: '#ffcc0a',
    theme_color: '#17181c',
    orientation: 'portrait-primary',
    icons: [
      {
        src: '/icons/icon-192.svg',
        sizes: '192x192',
        type: 'image/svg+xml',
      },
      {
        src: '/icons/icon-512.svg',
        sizes: '512x512',
        type: 'image/svg+xml',
      },
      {
        src: '/icons/icon-512.svg',
        sizes: '512x512',
        type: 'image/svg+xml',
        purpose: 'maskable',
      },
    ],
  }
}
