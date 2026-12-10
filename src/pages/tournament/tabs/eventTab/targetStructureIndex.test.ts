import { targetStructureIndex } from './targetStructureIndex';
import { describe, expect, it } from 'vitest';

// A draw whose round robin is NOT its first structure: a qualifying elimination, then the round robin with its groups.
const structures = [
  { structureId: 'qualifying' },
  { structureId: 'rr', structures: [{ structureId: 'group-1' }, { structureId: 'group-2' }] },
  { structureId: 'playoff' },
];

describe('targetStructureIndex', () => {
  it('opens on the round robin for its container id (a line or dual navigated by containerStructureId)', () => {
    expect(targetStructureIndex(structures, 'rr')).toBe(1);
  });

  it('opens on the round robin that holds a group named by its id', () => {
    expect(targetStructureIndex(structures, 'group-2')).toBe(1);
  });

  it('opens on an elimination structure by its own id', () => {
    expect(targetStructureIndex(structures, 'playoff')).toBe(2);
  });

  it('opens on the first structure for an unknown id', () => {
    expect(targetStructureIndex(structures, 'gone', 2)).toBe(0);
  });

  it('keeps the current structure when none is requested', () => {
    expect(targetStructureIndex(structures, undefined, 2)).toBe(2);
    expect(targetStructureIndex(undefined, undefined)).toBe(0);
  });
});
