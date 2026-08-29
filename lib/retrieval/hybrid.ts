export interface RetrievalQuery { text: string; printerModel: string; component?: string; exactError?: string; }
export interface RetrievalHit { id: string; documentId: string; sectionId: string; printerModel: string; content: string; sourceUrl: string; keywordRank?: number; vectorRank?: number; exactMatch?: boolean; }

export function reciprocalRankFusion(groups: RetrievalHit[][], k = 60): RetrievalHit[] {
  const scores = new Map<string, { hit: RetrievalHit; score: number }>();
  for (const group of groups) group.forEach((hit, index) => {
    const current = scores.get(hit.id) ?? { hit, score: 0 };
    current.score += 1 / (k + index + 1); scores.set(hit.id, current);
  });
  return [...scores.values()].sort((a, b) => b.score - a.score).map(({ hit }) => hit);
}

export function enforcePrinterBoundary(query: RetrievalQuery, hits: RetrievalHit[]): RetrievalHit[] {
  return hits.filter((hit) => hit.printerModel === query.printerModel);
}

export function validateEvidence(hits: RetrievalHit[]): RetrievalHit[] {
  return hits.filter((hit) => Boolean(hit.sourceUrl && hit.documentId && hit.sectionId));
}

export function rankRetrievalHits(query: RetrievalQuery, hits: RetrievalHit[]): RetrievalHit[] {
  const bounded = validateEvidence(enforcePrinterBoundary(query, hits));
  if (!query.exactError?.trim()) return bounded;
  const exact = query.exactError.toLowerCase();
  const exactMatches: RetrievalHit[] = [];
  const fallback: RetrievalHit[] = [];
  for (const hit of bounded) {
    if (hit.content.toLowerCase().includes(exact)) exactMatches.push({ ...hit, exactMatch: true });
    else fallback.push({ ...hit, exactMatch: false });
  }
  return [...exactMatches, ...fallback];
}
