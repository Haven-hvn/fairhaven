import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import './globals.css'
import { Providers } from '@/components/Providers'
import { Navbar } from '@/components/Navbar'

export const metadata: Metadata = {
  title: 'Imageboard',
  description: 'A fast scrolling board for shared pictures and posts. No account needed to read.',
  icons: { icon: '/icon.svg' },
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
