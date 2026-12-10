/**
 * Which of a draw's structures the event view opens on for a requested structureId.
 *
 * A round robin is one structure (its container) holding its groups; a group has no entry of its own, so a
 * request naming a group (a matchUp hydrated with its group's `structureId`) opens on the round robin that holds
 * it. No request keeps `currentIndex`; an unknown one opens on the first structure.
 *
 * Pure.
 */
interface IndexableStructure {
  structureId?: string;
  structures?: { structureId?: string }[];
}

export function targetStructureIndex(
  structures: IndexableStructure[] | undefined,
  targetStructureId: string | undefined,
  currentIndex = 0,
): number {
  if (!targetStructureId) return currentIndex;
  const index = (structures ?? []).findIndex(
    (s) =>
      s.structureId === targetStructureId || !!s.structures?.some((group) => group.structureId === targetStructureId),
  );
  return index === -1 ? 0 : index;
}
