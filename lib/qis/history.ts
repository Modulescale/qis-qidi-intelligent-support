export function appendSnapshotToTimeline<T>(history: T[], cursor: number, snapshot: T) {
  const split = Math.max(0, cursor + 1);
  const activePast = history.slice(0, split);
  const archivedFuture = history.slice(split);
  return { active: [...activePast, snapshot], archivedFuture, branched: archivedFuture.length > 0 };
}
