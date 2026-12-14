import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import './globals.css'
import { Providers } from '@/components/Providers'
import { Navbar } from '@/components/Navbar'

export const viewport: Viewport = {
  themeColor: '#eef2ff',
}

export const metadata: Metadata = {
  metadataBase: new URL('https://fairhaven.pinme.dev'),
  title: 'Imageboard',
  description: 'A fast scrolling board for shared pictures and posts. No account needed to read.',
  icons: { icon: '/icon.svg' },
  manifest: '/manifest.webmanifest',
  openGraph: {
    title: 'Imageboard',
    description: 'A fast scrolling board for shared pictures and posts. No account needed to read.',
    images: ['/og.png'],
  },
  twitter: { card: 'summary_large_image', images: ['/og.png'] },
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="daybreak" suppressHydrationWarning>
      <body>
        <Providers>
          <a className="skip-link" href="#content">
            Skip to posts
          </a>
          <div className="container" id="content" tabIndex={-1}>
            <Navbar />
            {children}
          </div>
        </Providers>
      </body>
    </html>
  )
}
