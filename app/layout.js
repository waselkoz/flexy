import { Readex_Pro, IBM_Plex_Mono } from 'next/font/google';
import './globals.css';

// Readex Pro dessine le latin et l'arabe d'une même main : l'app reste bilingue sans mélange de styles.
const sans = Readex_Pro({ subsets: ['latin', 'arabic'], variable: '--font-sans' });
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '600'], variable: '--font-mono' });

export const metadata = {
  title: 'Flexy',
  description: 'Vente de recharges et forfaits Mobilis, Djezzy et Ooredoo',
  appleWebApp: { capable: true, title: 'Flexy', statusBarStyle: 'black-translucent' },
  icons: { icon: '/pwa-icon/192', apple: '/pwa-icon/180' },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#16133F',
};

export default function RootLayout({ children }) {
  return (
    <html lang="fr" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
