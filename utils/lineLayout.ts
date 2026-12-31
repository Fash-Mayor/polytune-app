import type { LineKind } from "../types/lyrics";

export const ALL_LINE_KINDS: LineKind[] = ["o", "r", "tr"];
export const DEFAULT_LINE_LAYOUT: LineKind[] = ["o", "tr"];

/**
 * Returns all 3 lyric layers ordered for display in Settings and Share Card
 * previews: preserves the user's active order while placing any inactive layer
 * at its default slot (`Original -> Romanised -> Translation`).
 */
export function mergeDisplayLineOrder(
  activeLayout: readonly LineKind[],
): LineKind[] {
  const result: LineKind[] = [...activeLayout];
  for (const kind of ALL_LINE_KINDS) {
    if (!result.includes(kind)) {
      const insertAt = Math.min(ALL_LINE_KINDS.indexOf(kind), result.length);
      result.splice(insertAt, 0, kind);
    }
  }
  return result;
}

/**
 * Inserts a newly enabled layer at its default relative position without
 * jumping rows around in the layout list.
 */
export function insertLineKindAtDefault(
  activeLayout: readonly LineKind[],
  kind: LineKind,
): LineKind[] {
  if (activeLayout.includes(kind)) {
    return [...activeLayout];
  }
  const merged = mergeDisplayLineOrder(activeLayout);
  return merged.filter((k) => k === kind || activeLayout.includes(k));
}
