import registryData from '@/data/printer-registry.json';

export type PrinterKnowledgeStatus = 'indexed' | 'partial' | 'pending';
export type PrinterGeneration = 'current' | 'previous';

export interface PrinterRegistryEntry {
  id: string;
  manufacturer: 'QIDI';
  canonicalName: string;
  wikiNamespace: string;
  wikiNamespaces: string[];
  aliases: string[];
  generation: PrinterGeneration;
  wikiAvailable: boolean;
  knowledgeStatus: PrinterKnowledgeStatus;
  enabled: boolean;
}

export const PRINTER_REGISTRY = registryData.printers as PrinterRegistryEntry[];

function normalized(value: string) {
  return value.toLowerCase().replace(/qidi/g, '').replace(/[^a-z0-9]/g, '');
}

export function getPrinterById(id: string | null | undefined) {
  return PRINTER_REGISTRY.find((printer) => printer.id === id) ?? null;
}

export function resolvePrinter(value: string | null | undefined) {
  if (!value) return null;
  const needle = normalized(value);
  if (!needle) return null;
  return PRINTER_REGISTRY.find((printer) =>
    [printer.id, printer.canonicalName, printer.wikiNamespace, ...printer.aliases]
      .some((candidate) => normalized(candidate) === needle),
  ) ?? null;
}

export function extractPrinterFromText(value: string) {
  const compact = normalized(value);
  return PRINTER_REGISTRY
    .flatMap((printer) => [printer.canonicalName, ...printer.aliases].map((alias) => ({ printer, alias: normalized(alias) })))
    .filter(({ alias }) => alias.length >= 2 && compact.includes(alias))
    .sort((a, b) => b.alias.length - a.alias.length)[0]?.printer ?? null;
}

export function searchPrinters(query: string) {
  const needle = normalized(query);
  return PRINTER_REGISTRY.filter((printer) => printer.enabled).filter((printer) => {
    if (!needle) return true;
    return [printer.canonicalName, printer.wikiNamespace, ...printer.aliases]
      .some((candidate) => normalized(candidate).includes(needle));
  });
}

export function knowledgeStatusLabel(status: PrinterKnowledgeStatus) {
  if (status === 'indexed') return 'Wiki 연결됨';
  if (status === 'partial') return '부분 연결';
  return '인덱싱 중';
}
