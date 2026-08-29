export async function forwardToReasoningHost(path: string, body: unknown): Promise<Response | null> {
  const configured = process.env.QIS_REASONING_API_URL;
  if (!configured) return null;
  let base: URL;
  try { base = new URL(configured); } catch { return null; }
  if (base.protocol !== 'https:') return null;
  const target = new URL(path, `${base.origin}/`);
  try {
    const result = await fetch(target, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (!result.ok) return null;
    return new Response(await result.text(), { status: result.status, headers: { 'content-type': 'application/json' } });
  } catch { return null; }
}
