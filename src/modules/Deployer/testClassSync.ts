export function buildSourceKey(
  workingDir: string | null,
  sourceRevision: number,
): string | null {
  return workingDir ? `${workingDir}::${sourceRevision}` : null;
}

export function dedupeTestClasses(classes: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const cls of classes) {
    const trimmed = cls.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export function haveSameTestClasses(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  if (setA.size !== b.length) return false;
  for (const item of b) {
    if (!setA.has(item)) return false;
  }
  return true;
}

/**
 * Reconcile selected test classes when re-scanning the same working directory
 * in place (without switching workingDir / sourceRevision).
 *
 * - If no prior local scan exists (`prevScanned === null`), adopt `nextScanned`.
 * - If local test files on disk did not change, keep `current` untouched so
 *   manual additions (e.g. org classes) and manual removals are preserved.
 * - If local test files on disk changed, drop classes that disappeared from
 *   disk and append newly added local test classes.
 */
export function reconcileLocalTestClasses(
  current: string[],
  prevScanned: string[] | null,
  nextScanned: string[],
): string[] {
  const normalizedNext = dedupeTestClasses(nextScanned);
  if (prevScanned === null) {
    return normalizedNext;
  }

  const normalizedPrev = dedupeTestClasses(prevScanned);
  if (haveSameTestClasses(normalizedPrev, normalizedNext)) {
    return current;
  }

  const prevSet = new Set(normalizedPrev);
  const nextSet = new Set(normalizedNext);

  const kept = current.filter((cls) => !prevSet.has(cls) || nextSet.has(cls));
  const keptSet = new Set(kept);
  const added = normalizedNext.filter((cls) => !prevSet.has(cls) && !keptSet.has(cls));

  return [...kept, ...added];
}
