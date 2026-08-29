import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'QIS — QIDI Intelligent Support',
  description: 'QIDI 공식 기술 문서를 기반으로 프린터 문제를 단계적으로 진단하는 AI Support System',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
