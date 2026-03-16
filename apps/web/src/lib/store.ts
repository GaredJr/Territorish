import { create } from 'zustand';

import type { GridPoint } from '@territorish/maps';
import { getCell } from '@territorish/maps';
import { createOfflineSandboxMatch, type FeedMessage, type MatchEngine, type ServerDelta } from '@territorish/sim';

import type { GuestSessionResponse } from '@territorish/protocol';

interface AppStore {
  displayName: string;
  session: GuestSessionResponse | null;
  humanPlayerId: string;
  engine: MatchEngine | null;
  delta: ServerDelta | null;
  feed: FeedMessage[];
  selectedCell: GridPoint | null;
  intervalId: number | null;
  isRunning: boolean;
  setDisplayName: (value: string) => void;
  setSession: (session: GuestSessionResponse) => void;
  startSandbox: () => void;
  pauseSandbox: () => void;
  resumeSandbox: () => void;
  stepSandbox: () => void;
  setSelectedCell: (point: GridPoint | null) => void;
  commandFromCell: (point: GridPoint) => void;
}

function syncSnapshot(engine: MatchEngine) {
  const delta = engine.consumeDelta();
  return {
    delta,
    feed: [...engine.state.feed].slice(-12).reverse(),
  };
}

export const useAppStore = create<AppStore>((set, get) => ({
  displayName: 'Commander',
  session: null,
  humanPlayerId: 'player-1',
  engine: null,
  delta: null,
  feed: [],
  selectedCell: null,
  intervalId: null,
  isRunning: false,
  setDisplayName: (value) => set({ displayName: value }),
  setSession: (session) =>
    set({
      session,
      humanPlayerId: session.player.id,
    }),
  startSandbox: () => {
    const existingInterval = get().intervalId;
    if (existingInterval) {
      window.clearInterval(existingInterval);
    }

    const session = get().session;
    const engine = createOfflineSandboxMatch({
      id: session?.player.id ?? 'player-1',
      displayName: session?.player.displayName ?? get().displayName,
    });
    const intervalId = window.setInterval(() => {
      const currentEngine = get().engine;
      if (!currentEngine) {
        return;
      }

      currentEngine.step();
      set(syncSnapshot(currentEngine));
    }, 200);

    set({
      engine,
      selectedCell: null,
      intervalId,
      isRunning: true,
      ...syncSnapshot(engine),
    });
  },
  pauseSandbox: () => {
    const intervalId = get().intervalId;
    if (intervalId) {
      window.clearInterval(intervalId);
    }
    set({
      intervalId: null,
      isRunning: false,
    });
  },
  resumeSandbox: () => {
    const engine = get().engine;
    if (!engine || get().intervalId) {
      return;
    }

    const intervalId = window.setInterval(() => {
      const currentEngine = get().engine;
      if (!currentEngine) {
        return;
      }

      currentEngine.step();
      set(syncSnapshot(currentEngine));
    }, 200);

    set({
      intervalId,
      isRunning: true,
    });
  },
  stepSandbox: () => {
    const engine = get().engine;
    if (!engine) {
      return;
    }

    engine.step();
    set(syncSnapshot(engine));
  },
  setSelectedCell: (point) => set({ selectedCell: point }),
  commandFromCell: (point) => {
    const engine = get().engine;
    if (!engine) {
      return;
    }

    const humanId = get().humanPlayerId;
    if (engine.state.phase === 'spawn') {
      engine.queueCommand({
        type: 'match.spawn_select',
        playerId: humanId,
        point,
      });
      return;
    }

    const selectedCell = get().selectedCell;
    const cell = getCell(engine.state.map, point);
    if (!selectedCell && cell.ownerId === humanId) {
      set({ selectedCell: point });
      return;
    }

    if (selectedCell) {
      const selected = getCell(engine.state.map, selectedCell);
      if (selected.ownerId === humanId && cell.ownerId !== humanId) {
        engine.queueCommand({
          type: 'match.attack',
          playerId: humanId,
          from: selectedCell,
          to: point,
          percentage: 0.45,
        });
      }

      if (cell.ownerId === humanId) {
        set({ selectedCell: point });
        return;
      }
    }

    set({ selectedCell: null });
  },
}));
