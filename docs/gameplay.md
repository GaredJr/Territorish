# Gameplay Notes

## Map and spawn

- Maps are square-grid based and generated from connected landmasses with water and mountain cells.
- Standard presets ship for `duel`, `standard`, and `large` map sizes.
- Spawns claim the nearest valid 9-cell land cluster around a chosen capital.

## Economy

- Interest ticks every `560ms`.
- Interest decays linearly from `7%` to `1%` across the first `107s`.
- Territory income ticks every `5.6s`.
- Optimal balance is `ownedCells * 100`; hard cap is `ownedCells * 150`.

## Combat

- Players attack with `5-100%` of their balance.
- Land attacks apply a `1.17%` tax.
- Defended cells cost `2` strength; empty cells cost `1`.
- The current engine conquers contiguous land owned by the initial defender from the targeted border cell outward.

## Boats

- Boats can launch from coastal land cells toward coastal targets.
- Launch applies a `3.125%` tax and retarget applies a `0.78%` tax.
- Boats resolve as delayed remote attacks when their ETA reaches zero.

## Win conditions

- FFA ends when only one significant player remains.
- Team modes end when one team holds all significant remaining territory.
- Peace vote is supported for modes where it is enabled in the match config.
