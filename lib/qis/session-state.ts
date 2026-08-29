import type { ErrorStringEvidence, QISResponse } from './contracts';

export type ImageAttachment = {
  id: string;
  type: 'image';
  name: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  previewUrl: string;
  storageRef: string;
};

export type QISMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  attachmentIds: string[];
};

export type SnapshotState = {
  messages: QISMessage[];
  attachments: ImageAttachment[];
  response: QISResponse | null;
  procedureStep: number;
  attempts: number;
  answeredQuestions: string[];
  exactErrorStrings: ErrorStringEvidence[];
  kind: string;
};

export type DiagnosticSnapshot = SnapshotState & {
  localId: string;
  persistedId: string | null;
  branchId: string;
  parentLocalId: string | null;
  createdAt: string;
};

export type SessionViewState = SnapshotState & {
  sessionId: string;
  view: 'landing' | 'workspace';
};

export function createEmptySessionState(sessionId: string): SessionViewState {
  return {
    sessionId,
    view: 'landing',
    messages: [],
    attachments: [],
    response: null,
    procedureStep: 0,
    attempts: 0,
    answeredQuestions: [],
    exactErrorStrings: [],
    kind: 'new_session',
  };
}

export function showHome<T extends SessionViewState>(state: T): T {
  return { ...state, view: 'landing' };
}

export function resumeSession<T extends SessionViewState>(state: T): T {
  return { ...state, view: state.response ? 'workspace' : 'landing' };
}

export function restoreSnapshotState(snapshot: DiagnosticSnapshot): SnapshotState {
  const exactErrorStrings = snapshot.exactErrorStrings ?? snapshot.response?.exactErrorStrings ?? [];
  return {
    messages: snapshot.messages.map((message) => ({ ...message, attachmentIds: message.attachmentIds ?? [] })),
    attachments: snapshot.attachments ?? [],
    response: snapshot.response ? { ...snapshot.response, exactErrorStrings } : null,
    procedureStep: snapshot.procedureStep,
    attempts: snapshot.attempts,
    answeredQuestions: snapshot.answeredQuestions ?? [],
    exactErrorStrings,
    kind: snapshot.kind,
  };
}

export function resolveHistoryIndex(history: DiagnosticSnapshot[], currentLocalId: string | null): number {
  if (!history.length) return -1;
  const found = currentLocalId ? history.findIndex((item) => item.localId === currentLocalId) : -1;
  return found >= 0 ? found : history.length - 1;
}
