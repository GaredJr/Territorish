import { describe, expect, it } from 'vitest';

import { MatchEngine, calculateInterestRate } from './index';

describe('simulation', () => {
  it('decays interest over time', () => {
    expect(calculateInterestRate(0)).toBeGreaterThan(calculateInterestRate(107_000));
  });

  it('produces deterministic replay hashes for identical commands', () => {
    const players = [
      { id: 'p1', displayName: 'One' },
      { id: 'p2', displayName: 'Two' },
    ];

    const first = new MatchEngine({ mode: 'duel', players, seed: 7 });
    const second = new MatchEngine({ mode: 'duel', players, seed: 7 });

    for (let tick = 0; tick < 20; tick += 1) {
      first.step();
      second.step();
    }

    expect(first.getReplaySnapshot().hash).toBe(second.getReplaySnapshot().hash);
  });
});
