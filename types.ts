
export interface Vector2 {
  x: number;
  y: number;
}

export type FurnitureType = 'BENCH' | 'PLINTH';

export interface Furniture {
  id: string;
  type: FurnitureType;
  position: Vector2;
  rotation: number;
  isManualRotation?: boolean;
}

export interface ArtPiece {
  id: string;
  wallIndex: number;
  wallPosition: number; // 0 to 1 along the wall segment
  url: string;
  isCustom: boolean;
  aspectRatio: number;
}

export type EditorStep = 'BUILD' | 'VIEW' | 'SHARE';
export type StudioTheme = 'BRIGHT' | 'MEDIUM' | 'DARK';

export interface StudioConfig {
  title?: string;
  nodes: Vector2[];
  artPieces: ArtPiece[];
  furniture: Furniture[];
  wallHeight: number;
  wallColor: string;
  floorColor: string;
  artMargin: number; // Single margin in cm for both top and bottom
  theme: StudioTheme;
  spawnPoint: Vector2;
  spawnRotation: number; // In radians
}

export interface SavedProject {
  id: string;
  name: string;
  config: StudioConfig;
  updatedAt: number;
}

export interface GenerationUsage {
  count: number;
  windowStart: number;
}