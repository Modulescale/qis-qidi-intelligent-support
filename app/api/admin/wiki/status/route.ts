import { getKnowledgeStats } from '@/lib/knowledge/qidi-index';
import { PRINTER_REGISTRY } from '@/lib/printers/registry';

export async function GET() {
  const knowledge = getKnowledgeStats();
  return Response.json({
    mode: 'wiki_index', source: 'https://wiki.qidi3d.com', documents: knowledge.stats.documents,
    chunks: knowledge.stats.chunks, procedures: knowledge.stats.procedures ?? 0,
    images: knowledge.stats.images ?? 0, videos: knowledge.stats.videos ?? 0,
    failed: knowledge.stats.failed, lastSync: knowledge.generatedAt,
    printerCoverage: PRINTER_REGISTRY.map((printer) => ({
      id: printer.id, name: printer.canonicalName, namespace: printer.wikiNamespace,
      status: printer.knowledgeStatus, ...(knowledge.byPrinter[printer.id] ?? { documents: 0, chunks: 0 }),
    })),
    officialClaimsEnabled: true,
  });
}
