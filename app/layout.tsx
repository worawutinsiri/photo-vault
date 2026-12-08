import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import 'photoswipe/style.css';
import './globals.css';
import { AppShell } from '@/components/AppShell';

export const metadata: Metadata = {
  title: 'Photo Vault',
  description: 'คลังรูปส่วนตัว เข้ารหัสทุกรูป',
  applicationName: 'Photo Vault',
  appleWebApp: { capable: true, title: 'Vault', statusBarStyle: 'black-translucent' },
  formatDetection: { telephone: false, email: false, address: false },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#000000',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="th">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
