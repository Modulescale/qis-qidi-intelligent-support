import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { analyzeWithAgent } from '../../lib/qis/agent';
import { logAgentOperation } from '../../lib/qis/observability';
import { OpenAIReasoningProvider } from '../../lib/providers';

function sourceFiles(root: string): string[] {
  return readdirSync(root).flatMap((name) => {
    const path = join(root, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.(?:ts|tsx|js|jsx)$/.test(name) ? [path] : [];
  });
}

describe('QIS production provider safety and observability', () => {
  test('QIS-SECURITY-001: client source cannot reference AI credentials', () => {
    const clientFiles = sourceFiles('components').concat(sourceFiles('app').filter((path) => readFileSync(path, 'utf8').includes("'use client'")));
    const clientSource = clientFiles.map((path) => readFileSync(path, 'utf8')).join('\n');
    expect(clientSource).not.toMatch(/OPENAI_API_KEY|AI_GATEWAY_API_KEY|VERCEL_OIDC_TOKEN|NEXT_PUBLIC_(?:OPENAI|AI_GATEWAY)/);
    expect(clientSource).not.toMatch(/sk-[A-Za-z0-9_-]{20,}/);
  });

  test('QIS-AI-003: malformed structured output is rejected without an official procedure', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ output_text: '{"unexpected":true}' }), { status: 200 }));
    const provider = new OpenAIReasoningProvider('server-secret', 'gpt-5.4-mini', fetchMock as typeof fetch);
    const result = await analyzeWithAgent({ message: '처음 보는 증상입니다.', forcedPrinterId: 'q2' }, provider);
    expect(result.reasoningMetadata?.failureCode).toBe('invalid_output');
    expect(result.reasoningMetadata?.structuredOutputValid).toBe(false);
    expect(result.userReports?.[0].text).toBe('처음 보는 증상입니다.');
    expect(result.officialProcedure).toBeNull();
    expect(result.mode).toBe('diagnostic');
  });

  test('QIS-OBS-001: operational logs contain metadata but no user text or credential', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ output_text: '{"unexpected":true}' }), { status: 200 }));
    const response = await analyzeWithAgent({ message: 'PRIVATE USER REPORT', forcedPrinterId: 'q2' }, new OpenAIReasoningProvider('server-secret', 'gpt-5.4-mini', fetchMock as typeof fetch));
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    logAgentOperation({ requestId: 'request-1', sessionId: 'session-1', engine: 'agent', response });
    const serialized = String(info.mock.calls[0][0]);
    info.mockRestore();
    expect(serialized).toContain('qis_agent_operation');
    expect(serialized).toContain('invalid_output');
    expect(serialized).not.toContain('PRIVATE USER REPORT');
    expect(serialized).not.toContain('server-secret');
  });
});
