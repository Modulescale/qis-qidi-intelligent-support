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

const SYSTEM_EXPANSION: Partial<Record<DiagnosticSystem, string[]>> = {
  extrusion: ['filament', 'load', 'clog', 'extruder', 'hotend', 'nozzle', '압출', '필라멘트', '막힘'],
  hotend: ['hotend', 'nozzle', 'temperature', 'heater', '열단', '노즐', '온도'],
  first_layer: ['first layer', 'adhesion', 'sticking', 'build plate', '첫 레이어', '안착', '접착'],
  bed_z: ['bed', 'leveling', 'z-offset', 'height', 'build plate', '베드', '레벨링', '높이'],
  xy_motion: ['belt', 'tension', 'motion', 'axis', 'print quality', 'vfa', '진동', '벨트', '축'],
  print_quality: ['quality', 'surface', 'pattern', 'first layer', 'sticking', '표면', '패턴', '첫 레이어'],
  cooling: ['cooling', 'fan', 'airflow', '냉각', '팬'],
  electronics: ['mcu', 'sensor', 'power', 'electronics', '전원', '센서'],
  firmware: ['firmware', 'klipper', 'update', '펌웨어'],
  network: ['network', 'wifi', 'ethernet', 'connection', '네트워크'],
  camera: ['camera', 'video', '카메라'],
  slicer: ['slicer', 'qidi studio', 'profile', '슬라이서'],
  qidi_box: ['qidi box', 'accessory'],
  mechanical: ['mechanical', 'screw', 'bearing', '기계', '나사'],
};

function termsFor(text: string, symptoms: string[], system: DiagnosticSystem | null) {
  const raw = `${text} ${symptoms.join(' ')}`.toLowerCase();
  const terms = raw.split(/[^a-z0-9가-힣]+/).filter((term) => term.length >= 2);
  if (system) terms.push(...(SYSTEM_EXPANSION[system] ?? []));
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
      sectionId: chunk?.id ?? `${document.id}:root`,
      printerId: printer.id,
      printerModel: printer.canonicalName,
      url: document.url,
      excerpt: chunk?.content.split('\n').at(-1)?.slice(0, 220),
      knowledgeScope: 'printer_specific',
      classification: 'OFFICIAL_QIDI',
    }));
}

export function searchQidiKnowledge(input: {
  printerId: string | null;
  query: string;
  systemHints: DiagnosticSystem[];
  exactErrorStrings?: ErrorStringEvidence[];
  limit?: number;
}) {
  const merged = new Map<string, OfficialSource>();
  const systems = input.systemHints.length ? input.systemHints : [null];
  for (const system of systems) {
    for (const source of retrieveOfficialSources({
      printerId: input.printerId,
      text: input.query,
      symptoms: [],
      system,
      exactErrorStrings: input.exactErrorStrings,
      limit: input.limit ?? 4,
    })) merged.set(source.id, source);
  }
  return [...merged.values()].slice(0, input.limit ?? 4);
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
      const procedureText = `${candidate.documentTitle} ${candidate.sectionTitle} ${candidate.steps.map((step) => step.body).join(' ')}`.toLowerCase();
      const relevantTerms = input.system ? SYSTEM_EXPANSION[input.system] ?? [] : [];
      return relevantTerms.length > 0 && relevantTerms.some((term) => procedureText.includes(term.toLowerCase()));
    }) ?? null;
    if (procedure) return procedure;
  }
  return null;
}

export function getKnowledgeStats() {
  return index;
}
