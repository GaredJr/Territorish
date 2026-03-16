import { useEffect, useRef } from 'react';
import { Application, Graphics } from 'pixi.js';

import type { GridPoint } from '@territorish/maps';
import { pointToIndex } from '@territorish/maps';
import type { MatchEngine } from '@territorish/sim';

const playerPalette = ['#f97316', '#06b6d4', '#ef4444', '#84cc16', '#a855f7', '#facc15'];

interface PixiBoardProps {
  engine: MatchEngine;
  deltaTick: number;
  selectedCell: GridPoint | null;
  onCellSelect: (point: GridPoint) => void;
}

export function PixiBoard({ engine, deltaTick, selectedCell, onCellSelect }: PixiBoardProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const appRef = useRef<Application | null>(null);
  const graphicsRef = useRef<Graphics | null>(null);

  const map = engine.state.map;
  const cellSize = Math.max(4, Math.floor(920 / map.width));
  const width = map.width * cellSize;
  const height = map.height * cellSize;

  const drawBoard = (graphics: Graphics) => {
    graphics.clear();
    const playerIds = Object.keys(engine.state.players);
    const paletteByPlayer = new Map(
      playerIds.map((playerId, index) => [playerId, playerPalette[index % playerPalette.length]]),
    );

    for (let y = 0; y < map.height; y += 1) {
      for (let x = 0; x < map.width; x += 1) {
        const cell = map.cells[y * map.width + x];
        let fill = 0xd4a373;

        if (cell.terrain === 'water') {
          fill = 0x0f4c5c;
        } else if (cell.terrain === 'mountain') {
          fill = 0x3f3f46;
        } else if (cell.ownerId) {
          const color = paletteByPlayer.get(cell.ownerId) ?? '#d97706';
          fill = Number.parseInt(color.replace('#', ''), 16);
        }

        graphics.rect(x * cellSize, y * cellSize, cellSize, cellSize);
        graphics.fill(fill);

        if (cell.isCapital) {
          graphics.rect(x * cellSize + 1, y * cellSize + 1, cellSize - 2, cellSize - 2);
          graphics.stroke({ width: 1, color: 0xfff7ed });
        }
      }
    }

    if (selectedCell) {
      const index = pointToIndex(selectedCell, map.width);
      if (map.cells[index]) {
        graphics.rect(selectedCell.x * cellSize, selectedCell.y * cellSize, cellSize, cellSize);
        graphics.stroke({ width: 2, color: 0xffffff });
      }
    }
  };

  useEffect(() => {
    let disposed = false;
    const container = hostRef.current;
    if (!container) {
      return;
    }

    async function mount() {
      const app = new Application();
      await app.init({
        width,
        height,
        antialias: false,
        backgroundAlpha: 0,
      });

      if (disposed) {
        app.destroy();
        return;
      }

      const graphics = new Graphics();
      app.stage.addChild(graphics);
      appRef.current = app;
      graphicsRef.current = graphics;
      container.innerHTML = '';
      container.appendChild(app.canvas);
      drawBoard(graphics);
    }

    void mount();

    return () => {
      disposed = true;
      container.innerHTML = '';
      graphicsRef.current?.destroy();
      appRef.current?.destroy(true);
      graphicsRef.current = null;
      appRef.current = null;
    };
  }, [height, width]);

  useEffect(() => {
    const graphics = graphicsRef.current;
    if (!graphics) {
      return;
    }

    drawBoard(graphics);
  }, [cellSize, deltaTick, drawBoard]);

  return (
    <div
      className="board-shell"
      style={{ width, height }}
      onClick={(event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        const x = Math.floor(((event.clientX - bounds.left) / bounds.width) * map.width);
        const y = Math.floor(((event.clientY - bounds.top) / bounds.height) * map.height);
        onCellSelect({ x, y });
      }}
    >
      <div ref={hostRef} />
      <div className="board-overlay">Tick {deltaTick}</div>
    </div>
  );
}
