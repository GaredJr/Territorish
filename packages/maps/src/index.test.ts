import { describe, expect, it } from 'vitest';

import { findSpawnCandidates, generateMap, validateMapDefinition } from './index';

describe('map generation', () => {
  it('creates a valid standard map with spawn candidates', () => {
    const map = generateMap({ preset: 'standard', seed: 42 });
    const validation = validateMapDefinition(map);

    expect(validation.valid).toBe(true);
    expect(findSpawnCandidates(map, 10).length).toBeGreaterThan(0);
  });
});
