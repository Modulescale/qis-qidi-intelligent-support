import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://qis-qidi-support.fluffymail0701.chatgpt.site'),
  title: 'QIS — QIDI Intelligent Support',
  description: 'QIDI 공식 기술 문서를 기반으로 프린터 문제를 단계적으로 진단하는 AI Support System',
  openGraph: {
    title: 'QIS — QIDI Intelligent Support',
    description: '증상을 이해하고 공식 QIDI 기술 문서에 근거해 단계적으로 진단합니다.',
    images: [{ url: '/brand/qis-logo.png', width: 1254, height: 1254, alt: 'QIS — QIDI Intelligent Support' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'QIS — QIDI Intelligent Support',
    description: 'QIDI 프린터를 위한 단계형 진단 지원 시스템',
    images: ['/brand/qis-logo.png'],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
