import type { Metadata, Viewport } from 'next'
import '@fontsource-variable/nunito/wght.css'
import '@fontsource-variable/nunito/wght-italic.css'
import '@fontsource/space-mono/latin-400.css'
import '@fontsource/space-mono/latin-700.css'
import './globals.css'
import './camp.css'
import { Analytics } from '@vercel/analytics/next'

import { OfflineIdentity } from '@/components/auth/OfflineIdentity'

export const metadata: Metadata = {
  title: 'CampFire — Plan your adventure together',
  description: 'Coordinate camping trips with your crew. Smart packing lists, group chat, and weather-aware gear suggestions.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'CampFire',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#d4541e' },
    { media: '(prefers-color-scheme: dark)', color: '#e86a2e' },
  ],
}

// Inline script runs before paint — prevents dark mode flash
const darkModeScript = `
  (function() {
    try {
      var stored = localStorage.getItem('theme');
      var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      if (stored === 'dark' || (!stored && prefersDark)) {
        document.documentElement.classList.add('dark');
      }
    } catch(e) {}
  })();
`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className="h-full">
      <head>
        <link rel="apple-touch-icon" href="/icons/icon-192.png" />
        <script dangerouslySetInnerHTML={{ __html: darkModeScript }} />
      </head>
      <body className="min-h-full flex flex-col">
        <OfflineIdentity />
        {children}
        <Analytics />
      </body>
    </html>
  )
}
