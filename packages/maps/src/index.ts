import { MAP_PRESETS, type MapSizePreset } from '@territorish/config';

export type TerrainType = 'land' | 'water' | 'mountain';

export interface GridPoint {
  x: number;
  y: number;
}

export interface MapCell {
  terrain: TerrainType;
  ownerId: string | null;
  isCapital: boolean;
  isSpawnLocked: boolean;
}

export interface TerrainChunk {
  chunkX: number;
  chunkY: number;
  size: number;
  cells: TerrainType[];
}

export interface MapDefinition {
  id: string;
  name: string;
  seed: number;
  width: number;
  height: number;
  preset: MapSizePreset['id'] | 'custom';
  cells: MapCell[];
}

export interface MapGeneratorOptions {
  preset?: MapSizePreset['id'];
  width?: number;
  height?: number;
  seed?: number;
  waterline?: number;
  mountainRate?: number;
  name?: string;
}

const ORTHOGONAL_DIRECTIONS: GridPoint[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state += 0x6d2b79f5;
    let result = Math.imul(state ^ (state >>> 15), 1 | state);
    result ^= result + Math.imul(result ^ (result >>> 7), 61 | result);
    return ((result ^ (result >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function pointToIndex(point: GridPoint, width: number): number {
  return point.y * width + point.x;
}

export function indexToPoint(index: number, width: number): GridPoint {
  return {
    x: index % width,
    y: Math.floor(index / width),
  };
}

export function inBounds(point: GridPoint, map: Pick<MapDefinition, 'width' | 'height'>): boolean {
  return point.x >= 0 && point.y >= 0 && point.x < map.width && point.y < map.height;
}

export function neighbors4(point: GridPoint, map: Pick<MapDefinition, 'width' | 'height'>): GridPoint[] {
  return ORTHOGONAL_DIRECTIONS.map((direction) => ({
    x: point.x + direction.x,
    y: point.y + direction.y,
  })).filter((candidate) => inBounds(candidate, map));
}

export function getCell(map: MapDefinition, point: GridPoint): MapCell {
  return map.cells[pointToIndex(point, map.width)];
}

function createCell(terrain: TerrainType): MapCell {
  return {
    terrain,
    ownerId: null,
    isCapital: false,
    isSpawnLocked: false,
  };
}

function makeConnectedLandMask(mask: boolean[], width: number, height: number): boolean[] {
  const visited = new Uint8Array(mask.length);
  let largestComponent: number[] = [];

  for (let index = 0; index < mask.length; index += 1) {
    if (!mask[index] || visited[index]) {
      continue;
    }

    const queue = [index];
    const component: number[] = [];
    visited[index] = 1;

    while (queue.length > 0) {
      const current = queue.shift()!;
      component.push(current);
      const point = indexToPoint(current, width);

      for (const neighbor of neighbors4(point, { width, height })) {
        const neighborIndex = pointToIndex(neighbor, width);
        if (!mask[neighborIndex] || visited[neighborIndex]) {
          continue;
        }

        visited[neighborIndex] = 1;
        queue.push(neighborIndex);
      }
    }

    if (component.length > largestComponent.length) {
      largestComponent = component;
    }
  }

  const connectedMask = new Array<boolean>(mask.length).fill(false);
  for (const index of largestComponent) {
    connectedMask[index] = true;
  }

  return connectedMask;
}

function createLandMask(
  width: number,
  height: number,
  rng: () => number,
  waterline: number,
): boolean[] {
  const mask = new Array<boolean>(width * height).fill(false);
  const centerX = (width - 1) / 2;
  const centerY = (height - 1) / 2;
  const radiusX = width * 0.47;
  const radiusY = height * 0.44;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const normalizedX = (x - centerX) / radiusX;
      const normalizedY = (y - centerY) / radiusY;
      const radialDistance = Math.sqrt(normalizedX ** 2 + normalizedY ** 2);
      const coastNoise =
        (Math.sin((x + rng() * 5) * 0.13) + Math.cos((y + rng() * 5) * 0.11)) * 0.06;
      const terrainNoise = rng() * 0.18 - 0.09;
      const threshold = 1 + waterline + coastNoise + terrainNoise;
      mask[y * width + x] = radialDistance < threshold;
    }
  }

  const connectedMask = makeConnectedLandMask(mask, width, height);
  const centerIndex = pointToIndex({ x: Math.floor(centerX), y: Math.floor(centerY) }, width);
  connectedMask[centerIndex] = true;
  return connectedMask;
}

function isCoastal(index: number, mask: boolean[], width: number, height: number): boolean {
  const point = indexToPoint(index, width);
  return neighbors4(point, { width, height }).some((neighbor) => !mask[pointToIndex(neighbor, width)]);
}

export function generateMap(options: MapGeneratorOptions = {}): MapDefinition {
  const preset = options.preset ? MAP_PRESETS[options.preset] : MAP_PRESETS.standard;
  const width = options.width ?? preset.width;
  const height = options.height ?? preset.height;
  const seed = options.seed ?? Math.floor(Math.random() * 1_000_000);
  const rng = createSeededRng(seed);
  const waterline = options.waterline ?? -0.03;
  const mountainRate = options.mountainRate ?? 0.08;
  const landMask = createLandMask(width, height, rng, waterline);
  const cells = new Array<MapCell>(width * height);

  for (let index = 0; index < cells.length; index += 1) {
    if (!landMask[index]) {
      cells[index] = createCell('water');
      continue;
    }

    const point = indexToPoint(index, width);
    const coast = isCoastal(index, landMask, width, height);
    const nearCenter =
      Math.abs(point.x - width / 2) < width * 0.18 && Math.abs(point.y - height / 2) < height * 0.18;
    const mountainRoll = rng();
    const terrain: TerrainType =
      !coast && !nearCenter && mountainRoll < mountainRate ? 'mountain' : 'land';

    cells[index] = createCell(terrain);
  }

  return {
    id: `map-${seed}`,
    name: options.name ?? `Territorish ${width}x${height}`,
    seed,
    width,
    height,
    preset: options.preset ?? 'standard',
    cells,
  };
}

export function validateMapDefinition(map: MapDefinition): { valid: boolean; issues: string[] } {
  const issues: string[] = [];

  if (map.cells.length !== map.width * map.height) {
    issues.push('Cell count does not match map dimensions.');
  }

  const landCells = map.cells.filter((cell) => cell.terrain === 'land').length;
  if (landCells < Math.floor(map.width * map.height * 0.2)) {
    issues.push('Map has too little land for meaningful play.');
  }

  if (!findSpawnCandidates(map, 10).length) {
    issues.push('Map does not expose valid spawn candidates.');
  }

  return {
    valid: issues.length === 0,
    issues,
  };
}

function distanceToWater(map: MapDefinition, start: GridPoint): number {
  const queue: Array<{ point: GridPoint; distance: number }> = [{ point: start, distance: 0 }];
  const visited = new Set<number>([pointToIndex(start, map.width)]);

  while (queue.length > 0) {
    const current = queue.shift()!;
    const cell = getCell(map, current.point);
    if (cell.terrain === 'water') {
      return current.distance;
    }

    for (const neighbor of neighbors4(current.point, map)) {
      const neighborIndex = pointToIndex(neighbor, map.width);
      if (visited.has(neighborIndex)) {
        continue;
      }

      visited.add(neighborIndex);
      queue.push({ point: neighbor, distance: current.distance + 1 });
    }
  }

  return Number.MAX_SAFE_INTEGER;
}

export function findSpawnCandidates(map: MapDefinition, minSpacing: number): GridPoint[] {
  const candidates: GridPoint[] = [];

  for (let y = 0; y < map.height; y += 1) {
    for (let x = 0; x < map.width; x += 1) {
      const point = { x, y };
      const cell = getCell(map, point);
      if (cell.terrain !== 'land') {
        continue;
      }

      if (distanceToWater(map, point) < 2) {
        continue;
      }

      if (candidates.some((candidate) => manhattanDistance(candidate, point) < minSpacing)) {
        continue;
      }

      candidates.push(point);
    }
  }

  return candidates;
}

export function buildTerrainChunks(map: MapDefinition, chunkSize = 16): TerrainChunk[] {
  const chunks: TerrainChunk[] = [];

  for (let chunkY = 0; chunkY < Math.ceil(map.height / chunkSize); chunkY += 1) {
    for (let chunkX = 0; chunkX < Math.ceil(map.width / chunkSize); chunkX += 1) {
      const cells: TerrainType[] = [];

      for (let offsetY = 0; offsetY < chunkSize; offsetY += 1) {
        for (let offsetX = 0; offsetX < chunkSize; offsetX += 1) {
          const x = chunkX * chunkSize + offsetX;
          const y = chunkY * chunkSize + offsetY;

          if (x >= map.width || y >= map.height) {
            cells.push('water');
            continue;
          }

          cells.push(map.cells[pointToIndex({ x, y }, map.width)].terrain);
        }
      }

      chunks.push({
        chunkX,
        chunkY,
        size: chunkSize,
        cells,
      });
    }
  }

  return chunks;
}

export function cloneMap(map: MapDefinition): MapDefinition {
  return {
    ...map,
    cells: map.cells.map((cell) => ({ ...cell })),
  };
}

export function manhattanDistance(a: GridPoint, b: GridPoint): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}
