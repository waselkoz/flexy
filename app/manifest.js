// Rend l'app installable sur l'écran d'accueil, en plein écran comme une app native.
export default function manifest() {
  return {
    name: 'Flexy revendeur',
    short_name: 'Flexy',
    description: 'Vente de recharges et forfaits Mobilis, Djezzy et Ooredoo',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#16133F',
    theme_color: '#16133F',
    lang: 'fr',
    icons: [
      { src: '/pwa-icon/192', sizes: '192x192', type: 'image/png' },
      { src: '/pwa-icon/512', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/pwa-icon/512', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
