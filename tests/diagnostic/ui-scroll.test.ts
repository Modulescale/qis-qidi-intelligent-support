import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

const css = readFileSync('app/globals.css', 'utf8');
const app = readFileSync('components/qis-app.tsx', 'utf8');

describe('QIS viewport scroll containment regressions', () => {
  test('QIS-UI-SCROLL-001: conversation owns remaining height and keeps Guided Check above a fixed composer', () => {
    expect(css).toMatch(/\.workspace\s*\{[^}]*height:\s*100dvh[^}]*min-height:\s*0[^}]*overflow:\s*hidden/);
    expect(css).toMatch(/\.message-list\s*\{[^}]*flex:\s*1 1 auto[^}]*min-height:\s*0[^}]*overflow-y:\s*auto[^}]*overscroll-behavior:\s*contain/);
    expect(css).toMatch(/\.compact-composer\s*\{[^}]*flex:\s*0 0 auto/);
    expect(app).toContain('messageListRef');
    expect(app).toContain('list.scrollTo({ top: list.scrollHeight');
  });

  test('QIS-UI-SCROLL-002: diagnosis scrolls inside the fixed workspace', () => {
    expect(css).toMatch(/\.diagnosis-panel\s*\{[^}]*min-height:\s*0[^}]*overflow-y:\s*auto/);
    expect(css).toMatch(/\.workspace-grid\s*\{[^}]*min-height:\s*0[^}]*overflow:\s*hidden/);
  });

  test('QIS-UI-SCROLL-003: repair columns are independently height-contained', () => {
    expect(css).toMatch(/\.chat-panel\s*\{[^}]*min-height:\s*0[^}]*overflow:\s*hidden/);
    expect(css).toMatch(/\.procedure-panel\s*\{[^}]*min-height:\s*0[^}]*overflow-y:\s*auto/);
    expect(css).toMatch(/\.workspace-grid\.with-procedure\s*\{[^}]*grid-template-columns:/);
  });
});
