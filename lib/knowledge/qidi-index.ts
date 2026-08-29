import knowledgeData from '@/data/qidi-knowledge.json';
import { getPrinterById } from '@/lib/printers/registry';
import type { DiagnosticSystem, ErrorStringEvidence, OfficialProcedure, OfficialSource } from '@/lib/qis/contracts';
import { isValidOfficialProcedure } from '@/lib/qis/contracts';

type KnowledgeChunk = {
  id: string;
  section_path: string[];
  content: string;
  knowledgeScope: 'printer_specific' | 'software' | 'filament' | 'accessory' | 'general';
};

type KnowledgeDocument = {
  id: string;
  printerId: string | null;
  printerModel: string;
  knowledgeScope: KnowledgeChunk['knowledgeScope'];
  title: string;
  url: string;
  lastSynced: string;
  chunks: KnowledgeChunk[];
  procedures?: OfficialProcedure[];
};

const index = knowledgeData as unknown as {
  generatedAt: string;
  stats: { documents: number; chunks: number; procedures?: number; images?: number; videos?: number; failed: number };
  byPrinter: Record<string, { documents: number; chunks: number }>;
  documents: KnowledgeDocument[];
};

const SYSTEM_EXPANSION: Record<DiagnosticSystem, string[]> = {
  extrusion: ['filament', 'load', 'clog', 'extruder', 'hotend', 'nozzle', '압출', '필라멘트', '막힘'],
  xy_motion: ['belt', 'tension', 'motion', 'axis', 'print quality', 'vfa', '진동', '벨트', '축'],
  print_quality: ['quality', 'surface', 'pattern', 'first layer', 'sticking', '표면', '패턴', '첫 레이어'],
};

function termsFor(text: string, symptoms: string[], system: DiagnosticSystem | null) {
  const raw = `${text} ${symptoms.join(' ')}`.toLowerCase();
  const terms = raw.split(/[^a-z0-9가-힣]+/).filter((term) => term.length >= 2);
  if (system) terms.push(...SYSTEM_EXPANSION[system]);
  return [...new Set(terms)];
}

function scoreDocument(document: KnowledgeDocument, terms: string[], exactErrors: ErrorStringEvidence[]) {
  let bestChunk: KnowledgeChunk | null = null;
  let bestScore = 0;
  const title = document.title.toLowerCase();
  for (const chunk of document.chunks) {
    const content = chunk.content.toLowerCase();
    const exactScore = exactErrors.reduce((total, error) => total + (content.includes(error.raw.toLowerCase()) ? 1000 : 0), 0);
    const score = exactScore + terms.reduce((total, term) => total + (title.includes(term) ? 4 : 0) + (content.includes(term) ? 1 : 0), 0);
    if (score > bestScore) { bestScore = score; bestChunk = chunk; }
  }
  return { score: bestScore, chunk: bestChunk };
}

function isVerifiedWikiUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'wiki.qidi3d.com';
  } catch { return false; }
}

export function retrieveOfficialSources(input: {
  printerId: string | null;
  text: string;
  symptoms: string[];
  system: DiagnosticSystem | null;
  limit?: number;
  exactErrorStrings?: ErrorStringEvidence[];
}): OfficialSource[] {
  const printer = getPrinterById(input.printerId);
  if (!printer) return [];
  const terms = termsFor(input.text, input.symptoms, input.system);
  return index.documents
    .filter((document) => document.printerId === printer.id && document.knowledgeScope === 'printer_specific')
    .map((document) => ({ document, ...scoreDocument(document, terms, input.exactErrorStrings ?? []) }))
    .filter(({ document, score, chunk }) => score > 0 && chunk && isVerifiedWikiUrl(document.url))
    .sort((a, b) => b.score - a.score)
    .slice(0, input.limit ?? 2)
    .map(({ document, chunk }) => ({
      id: document.id,
      title: document.title,
      section: chunk?.section_path.at(-1)?.replace(/^¶\s*/, '') || document.title,
      printerId: printer.id,
      printerModel: printer.canonicalName,
      url: document.url,
      excerpt: chunk?.content.split('\n').at(-1)?.slice(0, 220),
      knowledgeScope: 'printer_specific',
      classification: 'OFFICIAL_QIDI',
    }));
}

export function retrieveOfficialProcedure(input: {
  printerId: string | null;
  sourceIds: string[];
  system: DiagnosticSystem | null;
}): OfficialProcedure | null {
  if (!input.printerId) return null;
  for (const sourceId of input.sourceIds) {
    const document = index.documents.find((candidate) => candidate.id === sourceId && candidate.printerId === input.printerId);
    const procedure = document?.procedures?.find((candidate) => {
      if (!isValidOfficialProcedure(candidate)) return false;
      if (input.system !== 'extrusion') return true;
      const procedureText = `${candidate.documentTitle} ${candidate.sectionTitle} ${candidate.steps.map((step) => step.body).join(' ')}`.toLowerCase();
      return /clog|filament|extrud|hotend|nozzle|막힘|필라멘트|압출/.test(procedureText);
    }) ?? null;
    if (procedure) return procedure;
  }
  return null;
}

export function getKnowledgeStats() {
  return index;
}
