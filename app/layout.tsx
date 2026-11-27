import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'KaamBridge',
  description: 'Zero-upfront-fee job board with encrypted chat and video interviewing.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
