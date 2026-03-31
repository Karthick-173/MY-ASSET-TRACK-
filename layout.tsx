import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'My Asset Tracker — Make a own Move',
  description: 'Premium portfolio tracker for stocks, gold, MF, land & more',
  viewport: 'width=device-width, initial-scale=1, maximum-scale=1',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
