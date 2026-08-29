import { retrieveOfficialSources } from '@/lib/knowledge/qidi-index';
import { validateOfficialClaims, type ErrorStringEvidence, type QISResponse } from '@/lib/qis/contracts';

export function applyExactErrorEvidence(current: QISResponse, raw: string): QISResponse {
  const exact = raw.trim();
  if (!exact) return current;
  const item: ErrorStringEvidence = { type: 'error_string', raw: exact, normalized: exact, classification: 'USER_EVIDENCE' };
  const exactErrorStrings = current.exactErrorStrings.some((entry) => entry.raw === exact)
    ? current.exactErrorStrings : [...current.exactErrorStrings, item];
  const officialSources = retrieveOfficialSources({
    printerId: current.deviceContext.printerId, text: current.retainedUserInput, symptoms: current.symptoms,
    system: current.system, exactErrorStrings,
  });
  const sourceIds = officialSources.map((source) => source.id);
  return validateOfficialClaims({
    ...current, exactErrorStrings, officialSources,
    candidates: current.candidates.map((candidate) => ({ ...candidate, sourceSupport: candidate.sourceSupport.filter((id) => sourceIds.includes(id)) })),
    evidence: current.evidence.some((entry) => entry.label === exact && entry.classification === 'USER_EVIDENCE')
      ? current.evidence : [...current.evidence, { label: exact, classification: 'USER_EVIDENCE' }],
  });
}
