
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Vector2, ArtPiece, StudioConfig, SavedProject, StudioTheme, GenerationUsage, Furniture, FurnitureType } from '../types';
import { generateDefaultArt, getGenerationUsage, generateLocalDraft } from '../geminiService';
import { 
  Trash2, ImageIcon, Sparkles, Upload, X, Undo2, Redo2, Layout, 
  ChevronRight, ChevronDown, Save, Archive, Sun, Cloud, 
  Moon, Target, RotateCcw, MousePointer2,
  Download, FileUp, Library, Wand2,
  ZoomIn, ZoomOut, Maximize, Images, Plus, Loader2, CheckCircle,
  GripVertical, GripHorizontal, MousePointer,
  Flag, RefreshCcw, LayoutGrid, Zap, AlertTriangle, Timer,
  Palette, Cpu, Layers, ArrowRight, Sofa, BoxSelect, Square, PencilRuler,
  ImagePlus
} from 'lucide-react';

interface Props {
  config: StudioConfig;
  editMode: 'NODES' | 'ART' | 'FURNISH';
  setEditMode: (mode: 'NODES' | 'ART' | 'FURNISH') => void;
  albumPool: {id: string, url: string, aspectRatio: number}[];
  setAlbumPool: React.Dispatch<React.SetStateAction<{id: string, url: string, aspectRatio: number}[]>>;
  aiGeneratedPool: {url: string, aspectRatio: number}[];
  setAiGeneratedPool: React.Dispatch<React.SetStateAction<{url: string, aspectRatio: number}[]>>;
  urlPool?: {url: string, aspectRatio: number}[];
  onNodesChange: (nodes: Vector2[], commit?: boolean) => void;
  onArtChange: (updater: ArtPiece[] | ((prev: ArtPiece[]) => ArtPiece[]), commit?: boolean) => void;
  onFurnitureChange: (updater: Furniture[] | ((prev: Furniture[]) => Furniture[]), commit?: boolean) => void;
  onConfigValueChange: (key: keyof StudioConfig, value: any, commit?: boolean) => void;
  onBulkConfigChange: (changes: Partial<StudioConfig>, commit?: boolean) => void;
  commitHistory: () => void;
  onGeneratingChange?: (isGenerating: boolean) => void;
  resetConfig: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  savedProjects: SavedProject[];
  onSaveProject: (name: string) => void;
  onLoadProject: (project: SavedProject) => void;
  onDeleteProject: (id: string) => void;
  onImportProjects: (projects: SavedProject[]) => void;
}

const MAX_ARTWORKS_TOTAL = 10;
const MAX_BENCHES = 4;
const MAX_PLINTHS = 3;
const MAX_FURNITURE_TOTAL = MAX_BENCHES + MAX_PLINTHS;
const MIN_AREA = 200;
const MAX_AREA = 700;
const MIN_SPAWN_WALL_DIST = 10; 
const GEN_LIMIT = 20;

const THEMES: Record<StudioTheme, { wall: string, floor: string, label: string, icon: any }> = {
  BRIGHT: { wall: '#ffffff', floor: '#f3f4f6', label: 'Luminous', icon: Sun },
  MEDIUM: { wall: '#9ca3af', floor: '#374151', label: 'Monolith', icon: Cloud },
  DARK: { wall: '#1f1f1f', floor: '#161616', label: 'Void', icon: Moon },
};

const ASPECT_RATIOS = ["1:1", "3:4", "4:3", "9:16", "16:9"] as const;
type AspectRatioType = typeof ASPECT_RATIOS[number];

const SCALE = 0.05; 
const GRID_SIZE = 20;

// Optimized hitbox constants (scaled by zoom in logic)
const PLAYER_HIT_RADIUS = 28;
const HANDLE_HIT_RADIUS = 24;

const getDist = (p1: Vector2, p2: Vector2) => {
  if (!p1 || !p2) return Infinity;
  return Math.hypot(p1.x - p2.x, p1.y - p2.y);
};

const getDistToSegment = (p: Vector2, v: Vector2, w: Vector2) => {
  if (!p || !v || !w) return Infinity;
  const l2 = (v.x - w.x) ** 2 + (v.y - w.y) ** 2;
  if (l2 === 0) return getDist(p, v);
  let t = Math.max(0, Math.min(1, ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2));
  return getDist(p, { x: v.x + t * (w.x - v.x), y: v.y + t * (w.y - v.y) });
};

const isPolygonValid = (nodes: Vector2[]) => {
  if (nodes.length < 2) return true;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      if (getDist(nodes[i], nodes[j]) < 10) return false;
    }
  }
  if (nodes.length < 3) return true;
  for (let i = 0; i < nodes.length; i++) {
    const p1 = nodes[i];
    const p2 = nodes[(i + 1) % nodes.length];
    for (let j = 0; j < nodes.length; j++) {
      if (i === j || i === (j + 1) % nodes.length || j === (i + 1) % nodes.length) continue;
      const p3 = nodes[j];
      const p4 = nodes[(j + 1) % nodes.length];
      const ccw = (a: Vector2, b: Vector2, c: Vector2) => 
        (c.y - a.y) * (b.x - a.x) > (b.y - a.y) * (c.x - a.x);
      const intersect = ccw(p1, p3, p4) !== ccw(p2, p3, p4) && 
                        ccw(p1, p2, p3) !== ccw(p1, p2, p4);
      if (intersect) return false;
      const d = getDistToSegment(p1, p3, p4);
      if (d < 15) return false;
    }
  }
  return true;
};

const isPointInPolygon = (point: Vector2, nodes: Vector2[]) => {
  if (!point || !nodes || nodes.length < 3) return true;
  let inside = false;
  for (let i = 0, j = nodes.length - 1; i < nodes.length; j = i++) {
    const xi = nodes[i].x, yi = nodes[i].y;
    const xj = nodes[j].x, yj = nodes[j].y;
    const intersect = ((yi > point.y) !== (yj > point.y)) && (point.x < (xj - xi) * (point.y - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
};

const calculateNodesArea = (nodes: Vector2[]) => {
  if (nodes.length < 3) return 0;
  let area = 0;
  for (let i = 0; i < nodes.length; i++) {
    const j = (i + 1) % nodes.length;
    area += nodes[i].x * nodes[j].y;
    area -= nodes[j].x * nodes[i].y;
  }
  return (Math.abs(area) / 2) * (SCALE * SCALE);
};

const rotatePoints = (pts: Vector2[], angle: number, pivot: Vector2): Vector2[] => {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return pts.map(p => ({
    x: pivot.x + (p.x - pivot.x) * cos - (p.y - pivot.y) * sin,
    y: pivot.y + (p.x - pivot.x) * sin + (p.y - pivot.y) * cos
  }));
};

const StudioEditor: React.FC<Props> = ({ 
  config, editMode, setEditMode, albumPool, setAlbumPool, aiGeneratedPool, setAiGeneratedPool, onNodesChange, onArtChange, onFurnitureChange, onConfigValueChange, onBulkConfigChange, commitHistory, onGeneratingChange, resetConfig,
  undo, redo, canUndo, canRedo, savedProjects, onSaveProject, onLoadProject, onDeleteProject, onImportProjects
}) => {
  const [sidebarWidth, setSidebarWidth] = useState(420);
  const [sidebarHeight, setSidebarHeight] = useState(window.innerHeight * 0.20);
  const [isResizing, setIsResizing] = useState(false);
  const [draggingNode, setDraggingNode] = useState<number | null>(null);
  const [hoveredNode, setHoveredNode] = useState<number | null>(null);
  const [draggingArtId, setDraggingArtId] = useState<string | null>(null);
  const [hoveredArtId, setHoveredArtId] = useState<string | null>(null);
  const [draggingFurnitureId, setDraggingFurnitureId] = useState<string | null>(null);
  const [hoveredFurnitureId, setHoveredFurnitureId] = useState<string | null>(null);
  const [isDraggingSpawn, setIsDraggingSpawn] = useState(false);
  const [spawnDragOffset, setSpawnDragOffset] = useState<Vector2>({ x: 0, y: 0 });
  const [rotationDragOffset, setRotationDragOffset] = useState<number>(0);
  const [furnitureDragOffset, setFurnitureDragOffset] = useState<Vector2>({ x: 0, y: 0 });
  const [isRotatingSpawn, setIsRotatingSpawn] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [viewCenter, setViewCenter] = useState<Vector2>(config.spawnPoint);
  const [selectedArtId, setSelectedArtId] = useState<string | null>(null);
  const [selectedFurnitureId, setSelectedFurnitureId] = useState<string | null>(null);
  const [loadingArtIds, setLoadingArtIds] = useState<Set<string>>(new Set());
  const [initialLoadingCount, setInitialLoadingCount] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [hoveredWall, setHoveredWall] = useState<number | null>(null);
  const [zoom, setZoom] = useState(window.innerWidth < 768 ? 0.8 : 1.0); 
  const [svgDimensions, setSvgDimensions] = useState({ width: 0, height: 0 });
  const [ghostNodePos, setGhostNodePos] = useState<Vector2 | null>(null);
  const [ghostArtPos, setGhostArtPos] = useState<Vector2 | null>(null);
  const [ghostFurniturePos, setGhostFurniturePos] = useState<Vector2 | null>(null);
  const [isAlbumProcessing, setIsAlbumProcessing] = useState(false);
  const [isRandomGenerated, setIsRandomGenerated] = useState(false);
  const [isUploadsCollapsed, setIsUploadsCollapsed] = useState(false);
  const [isLibraryCollapsed, setIsLibraryCollapsed] = useState(false);
  const [usage, setUsage] = useState<GenerationUsage | null>(null);
  const [showLimitError, setShowLimitError] = useState(false);
  
  const [activePoolAsset, setActivePoolAsset] = useState<{url: string, aspectRatio: number, isCustom: boolean} | null>(null);
  const [activeFurnitureType, setActiveFurnitureType] = useState<FurnitureType>('BENCH');

  useEffect(() => {
    const fetchUsage = async () => setUsage(await getGenerationUsage());
    fetchUsage();
    const interval = setInterval(fetchUsage, 10000);
    return () => clearInterval(interval);
  }, []);

  const isInitialFitDone = useRef(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const albumInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { onGeneratingChange?.(loadingArtIds.size > 0 || isAlbumProcessing); }, [loadingArtIds, isAlbumProcessing, onGeneratingChange]);
  
  useEffect(() => {
    if (!isResizing) return;
    const onPointerMove = (e: PointerEvent) => {
      const isMobile = window.innerWidth < 768;
      if (isMobile) {
        const newHeight = window.innerHeight - e.clientY;
        const constrainedHeight = Math.max(150, Math.min(window.innerHeight * 0.8, newHeight));
        setSidebarHeight(constrainedHeight);
      } else {
        const newWidth = window.innerWidth - e.clientX;
        const constrainedWidth = Math.max(280, Math.min(window.innerWidth * 0.6, newWidth));
        setSidebarWidth(constrainedWidth);
      }
    };
    const onPointerUp = () => setIsResizing(false);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [isResizing]);

  useEffect(() => {
    if (!containerRef.current) return;
    const obs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setSvgDimensions({ width: entry.contentRect.width, height: entry.contentRect.height });
      }
    });
    obs.observe(containerRef.current);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (svgDimensions.width > 0 && !isInitialFitDone.current) {
      smartFit();
      isInitialFitDone.current = true;
    }
  }, [svgDimensions.width]);

  const snap = (val: number) => Math.round(val / GRID_SIZE) * GRID_SIZE;

  const viewport = useMemo(() => {
    const width = (svgDimensions.width || 1000) / zoom;
    const height = (svgDimensions.height || 1000) / zoom;
    const minX = viewCenter.x - width / 2;
    const minY = viewCenter.y - height / 2;
    return { minX, minY, width, height };
  }, [viewCenter, zoom, svgDimensions]);

  const floorArea = useMemo(() => calculateNodesArea(config.nodes), [config.nodes]);
  const isAreaValid = floorArea >= MIN_AREA && floorArea <= MAX_AREA;
  const isNodesDone = config.nodes.length >= 3 && isAreaValid;

  const smartFit = (nodesOverride?: Vector2[]) => {
    const isMobile = window.innerWidth < 768;
    const targetNodes = nodesOverride || config.nodes;
    if (targetNodes.length === 0) {
      setZoom(isMobile ? 0.8 : 1.0); 
      setViewCenter({ ...config.spawnPoint });
      return;
    }
    const paddingX = isMobile ? 60 : 100; const paddingTop = isMobile ? 180 : 160; const paddingBottom = isMobile ? 160 : 140; 
    const minXRaw = Math.min(...targetNodes.map(n => n.x)); const maxXRaw = Math.max(...targetNodes.map(n => n.x));
    const minYRaw = Math.min(...targetNodes.map(n => n.y)); const maxYRaw = Math.max(...targetNodes.map(n => n.y));
    const minX = minXRaw - paddingX; const maxX = maxXRaw + paddingX;
    const minY = minYRaw - paddingTop; const maxY = maxYRaw + paddingBottom;
    const designWidth = Math.max(1, maxX - minX); const designHeight = Math.max(1, maxY - minY);
    const targetW = svgDimensions.width || 1000; const targetH = svgDimensions.height || 1000;
    const zoomX = targetW / designWidth; const zoomY = targetH / designHeight;
    let newZoom = Math.max(0.05, Math.min(2.5, Math.min(zoomX, zoomY)));
    setZoom(newZoom);
    setViewCenter({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 });
  };

  const getPointerPos = (e: React.PointerEvent | PointerEvent | React.MouseEvent | MouseEvent): Vector2 => {
    if (!svgRef.current) return { x: 0, y: 0 };
    const rect = svgRef.current.getBoundingClientRect();
    const screenCenterX = rect.left + rect.width / 2;
    const screenCenterY = rect.top + rect.height / 2;
    const dx = (e.clientX - screenCenterX) / zoom;
    const dy = (e.clientY - screenCenterY) / zoom;
    return { x: viewCenter.x + dx, y: viewCenter.y + dy };
  };

  const getArtRandomization = (nodes: Vector2[], currentArt: ArtPiece[]): ArtPiece[] => {
    if (nodes.length < 3) return [];
    const wallIndices = Array.from({ length: nodes.length }, (_, i) => i);
    const wallsWithLength = wallIndices.map(idx => {
      const p1 = nodes[idx]; const p2 = nodes[(idx + 1) % nodes.length];
      return { idx, worldLength: getDist(p1, p2) * SCALE };
    });
    const slots: { wallIndex: number; wallPosition: number }[] = [];
    wallsWithLength.forEach(wall => {
      let numToPlace = 1;
      if (wall.worldLength >= 15.0) { numToPlace = 2; } 
      else if (wall.worldLength < 4.0) { numToPlace = 0; }
      const positions = numToPlace === 2 ? [0.3, 0.7] : [0.5];
      for (let i = 0; i < numToPlace; i++) {
        const jitter = (Math.random() - 0.5) * 0.1;
        slots.push({ wallIndex: wall.idx, wallPosition: Math.max(0.1, Math.min(0.9, positions[i] + jitter)) });
      }
    });
    const shuffledSlots = [...slots].sort(() => Math.random() - 0.5);
    const uniqueUploadsMap = new Map<string, {url: string, aspectRatio: number}>();
    albumPool.forEach(item => uniqueUploadsMap.set(item.url, item));
    const shuffledUploads = Array.from(uniqueUploadsMap.values()).sort(() => Math.random() - 0.5);
    const uniqueLibraryMap = new Map<string, {url: string, aspectRatio: number}>();
    aiGeneratedPool.forEach(item => uniqueLibraryMap.set(item.url, item));
    const shuffledLibrary = Array.from(uniqueLibraryMap.values()).sort(() => Math.random() - 0.5);
    const nextArtPieces: ArtPiece[] = [];
    const finalSlotCount = Math.min(shuffledSlots.length, MAX_ARTWORKS_TOTAL);
    for (let i = 0; i < finalSlotCount; i++) {
      const slot = shuffledSlots[i];
      const existing = currentArt[i];
      const artId = existing ? existing.id : Math.random().toString(36).substr(2, 9);
      if (shuffledUploads.length > 0) {
        const asset = shuffledUploads.shift()!;
        nextArtPieces.push({ id: artId, ...slot, url: asset.url, isCustom: true, aspectRatio: asset.aspectRatio });
      } else if (shuffledLibrary.length > 0) {
        const asset = shuffledLibrary.shift()!;
        nextArtPieces.push({ id: artId, ...slot, url: asset.url, isCustom: false, aspectRatio: asset.aspectRatio });
      } else {
        nextArtPieces.push({ id: artId, ...slot, url: generateLocalDraft(), isCustom: false, aspectRatio: 1 });
      }
    }
    return nextArtPieces;
  };

  const getFurnitureRandomization = (nodes: Vector2[], spawnPoint: Vector2, currentFurniture: Furniture[]): Furniture[] => {
    if (nodes.length < 3) return [];
    const PLINTH_WALL_DIST = 20; 
    const BENCH_WALL_CLEARANCE = 77; 
    const ITEM_CLEARANCE = 65; 
    const SPAWN_CLEARANCE = 85;
    const nextFurniture: Furniture[] = [];
    let plinthCount = 0;
    let benchCount = 0;
    const cornerIndices = Array.from({ length: nodes.length }, (_, i) => i).sort(() => Math.random() - 0.5);
    for (const i of cornerIndices) {
      if (plinthCount >= MAX_PLINTHS) break;
      const prevIdx = (i - 1 + nodes.length) % nodes.length;
      const nextIdx = (i + 1) % nodes.length;
      const prevNode = nodes[prevIdx];
      const currNode = nodes[i];
      const nextNode = nodes[nextIdx];
      const d1 = { x: currNode.x - prevNode.x, y: currNode.y - prevNode.y };
      const d2 = { x: nextNode.x - currNode.x, y: nextNode.y - currNode.y };
      const l1 = Math.sqrt(d1.x * d1.x + d1.y * d1.y);
      const l2 = Math.sqrt(d2.x * d2.x + d2.y * d2.y);
      if (l1 < 30 || l2 < 30) continue; 
      const n1 = { x: -d1.y / l1, y: d1.x / l1 };
      const n2 = { x: -d2.y / l2, y: d2.x / l2 };
      const test1 = { x: currNode.x + n1.x * 5, y: currNode.y + n1.y * 5 };
      const mult1 = isPointInPolygon(test1, nodes) ? 1 : -1;
      const inN1 = { x: n1.x * mult1, y: n1.y * mult1 };
      const test2 = { x: currNode.x + n2.x * 5, y: currNode.y + n2.y * 5 };
      const mult2 = isPointInPolygon(test2, nodes) ? 1 : -1;
      const inN2 = { x: n2.x * mult2, y: n2.y * mult2 };
      const bisectorDir = { x: inN1.x + inN2.x, y: inN1.y + inN2.y };
      const bLen = Math.sqrt(bisectorDir.x * bisectorDir.x + bisectorDir.y * bisectorDir.y);
      if (bLen < 0.1) continue; 
      const unitBisector = { x: bisectorDir.x / bLen, y: bisectorDir.y / bLen };
      const cosAlpha = unitBisector.x * inN1.x + unitBisector.y * inN1.y;
      if (cosAlpha <= 0) continue;
      const distFromCorner = PLINTH_WALL_DIST / cosAlpha;
      const pos = { x: snap(currNode.x + unitBisector.x * distFromCorner), y: snap(currNode.y + unitBisector.y * distFromCorner) };
      if (!isPointInPolygon(pos, nodes)) continue;
      if (getDist(spawnPoint, pos) < SPAWN_CLEARANCE) continue;
      if (nextFurniture.some(f => getDist(f.position, pos) < ITEM_CLEARANCE)) continue;
      const rotation = Math.atan2(unitBisector.y, unitBisector.x);
      const existing = currentFurniture.filter(f => f.type === 'PLINTH')[plinthCount];
      nextFurniture.push({ id: existing ? existing.id : Math.random().toString(36).substr(2, 9), type: 'PLINTH', position: pos, rotation: rotation, isManualRotation: false });
      plinthCount++;
    }
    const wallIndices = Array.from({ length: nodes.length }, (_, i) => i).sort(() => Math.random() - 0.5);
    let attempts = 0; const MAX_PLACEMENT_ATTEMPTS = 150;
    while (benchCount < MAX_BENCHES && attempts < MAX_PLACEMENT_ATTEMPTS) {
      attempts++;
      const wallIdx = wallIndices[attempts % wallIndices.length];
      const p1 = nodes[wallIdx]; const p2 = nodes[(wallIdx + 1) % nodes.length];
      const dx = p2.x - p1.x; const dy = p2.y - p1.y; const len = Math.sqrt(dx * dx + dy * dy);
      if (len < 60) continue; 
      const centerSpread = Math.min(0.2, 40 / len);
      const t = 0.5 + (Math.random() - 0.5) * centerSpread;
      const wallX = p1.x + t * dx; const wallY = p1.y + t * dy;
      const nx = -dy / len; const ny = dx / len;
      const testIn = { x: wallX + nx * 5, y: wallY + ny * 5 };
      const inwardMult = isPointInPolygon(testIn, nodes) ? 1 : -1;
      const pos = { x: snap(wallX + nx * inwardMult * BENCH_WALL_CLEARANCE), y: snap(wallY + ny * inwardMult * BENCH_WALL_CLEARANCE) };
      if (!isPointInPolygon(pos, nodes)) continue;
      if (getDist(spawnPoint, pos) < SPAWN_CLEARANCE) continue;
      if (nextFurniture.some(f => getDist(f.position, pos) < ITEM_CLEARANCE)) continue;
      const rotation = Math.atan2(dy, dx);
      const existing = currentFurniture.filter(f => f.type === 'BENCH')[benchCount];
      nextFurniture.push({ id: existing ? existing.id : Math.random().toString(36).substr(2, 9), type: 'BENCH', position: pos, rotation, isManualRotation: false });
      benchCount++;
    }
    return nextFurniture;
  };

  const generateRandomShape = () => {
    const centerX = snap(viewCenter.x);
    const centerY = snap(viewCenter.y);
    const pivot = { x: centerX, y: centerY };
    const archetypes = ['ORGANIC', 'WINGED', 'LINEAR', 'ZIGZAG', 'T_SHAPE', 'L_SHAPE', 'U_SHAPE', 'CROSS'];
    let bestNodes: Vector2[] = [];
    let attempts = 0;
    const MAX_ATTEMPTS = 60; 
    while (attempts < MAX_ATTEMPTS) {
      attempts++;
      const targetAreaSqM = MIN_AREA + 50 + Math.random() * (MAX_AREA - MIN_AREA - 100); 
      const chosen = archetypes[Math.floor(Math.random() * archetypes.length)];
      let draftNodes: Vector2[] = [];
      if (chosen === 'ORGANIC') {
        const numPoints = 8 + Math.floor(Math.random() * 4); 
        const angleStep = (Math.PI * 2) / numPoints;
        for (let i = 0; i < numPoints; i++) {
          const angle = i * angleStep;
          const radius = 300 + Math.random() * 100;
          const jitter = (Math.random() - 0.5) * 60;
          draftNodes.push({ x: centerX + Math.cos(angle) * (radius + jitter), y: centerY + Math.sin(angle) * (radius + jitter) });
        }
      } else if (chosen === 'T_SHAPE') {
        const w = 200, h = 100, stemW = 120, stemH = 250;
        const baseNodes = [
          { x: centerX - w, y: centerY - h }, { x: centerX + w, y: centerY - h }, { x: centerX + w, y: centerY + h },
          { x: centerX + stemW/2, y: centerY + h }, { x: centerX + stemW/2, y: centerY + h + stemH },
          { x: centerX - stemW/2, y: centerY + h + stemH }, { x: centerX - stemW/2, y: centerY + h }, { x: centerX - w, y: centerY + h },
        ];
        draftNodes = rotatePoints(baseNodes, (Math.PI / 2) * Math.floor(Math.random() * 4), pivot);
      } else if (chosen === 'L_SHAPE') {
        const w1 = 400, h1 = 150, w2 = 150, h2 = 400;
        const baseNodes = [
          { x: centerX - w1/2, y: centerY - h1/2 }, { x: centerX + w1/2 + w2, y: centerY - h1/2 },
          { x: centerX + w1/2 + w2, y: centerY - h1/2 + h2 }, { x: centerX + w1/2, y: centerY - h1/2 + h2 },
          { x: centerX + w1/2, y: centerY + h1/2 }, { x: centerX - w1/2, y: centerY + h1/2 },
        ];
        draftNodes = rotatePoints(baseNodes, (Math.PI / 2) * Math.floor(Math.random() * 4), pivot);
      } else if (chosen === 'U_SHAPE') {
        const armL = 350, armW = 150, bottomW = 550;
        const baseNodes = [
          { x: centerX - bottomW/2, y: centerY - armL }, { x: centerX - bottomW/2 + armW, y: centerY - armL },
          { x: centerX - bottomW/2 + armW, y: centerY }, { x: centerX + bottomW/2 - armW, y: centerY },
          { x: centerX + bottomW/2 - armW, y: centerY - armL }, { x: centerX + bottomW/2, y: centerY - armL },
          { x: centerX + bottomW/2, y: centerY + armW }, { x: centerX - bottomW/2, y: centerY + armW },
        ];
        draftNodes = rotatePoints(baseNodes, (Math.PI / 2) * Math.floor(Math.random() * 4), pivot);
      } else if (chosen === 'WINGED') {
        const size = 250, wing = 200;
        const baseNodes = [
          { x: centerX - size, y: centerY - size }, { x: centerX - size, y: centerY - size - wing },
          { x: centerX + size, y: centerY - size - wing }, { x: centerX + size, y: centerY - size },
          { x: centerX + size + wing, y: centerY - size }, { x: centerX + size + wing, y: centerY + size },
          { x: centerX + size, y: centerY + size }, { x: centerX + size, y: centerY + size + wing },
          { x: centerX - size, y: centerY + size + wing }, { x: centerX - size, y: centerY + size },
          { x: centerX - size - wing, y: centerY + size }, { x: centerX - size - wing, y: centerY - size },
        ];
        draftNodes = rotatePoints(baseNodes, (Math.PI / 4) * Math.floor(Math.random() * 2), pivot);
      } else if (chosen === 'CROSS') {
        const armL = 200, armW = 150;
        const baseNodes = [
          { x: centerX - armW/2, y: centerY - armW/2 - armL }, { x: centerX + armW/2, y: centerY - armW/2 - armL },
          { x: centerX + armW/2, y: centerY - armW/2 }, { x: centerX + armW/2 + armL, y: centerY - armW/2 },
          { x: centerX + armW/2 + armL, y: centerY + armW/2 }, { x: centerX + armW/2, y: centerY + armW/2 },
          { x: centerX + armW/2, y: centerY + armW/2 + armL }, { x: centerX - armW/2, y: centerY + armW/2 + armL },
          { x: centerX - armW/2, y: centerY + armW/2 }, { x: centerX - armW/2 - armL, y: centerY + armW/2 },
          { x: centerX - armW/2 - armL, y: centerY - armW/2 }, { x: centerX - armW/2, y: centerY - armW/2 },
        ];
        draftNodes = rotatePoints(baseNodes, Math.random() * Math.PI, pivot);
      } else if (chosen === 'LINEAR') {
        const length = 600, width = 200, alcove = 150;
        const baseNodes = [
          { x: centerX - width, y: centerY - length }, { x: centerX + width, y: centerY - length },
          { x: centerX + width, y: centerY - length/2 - alcove }, { x: centerX + width + alcove, y: centerY - length/2 - alcove },
          { x: centerX + width + alcove, y: centerY - length/2 + alcove }, { x: centerX + width, y: centerY - length/2 + alcove },
          { x: centerX + width, y: centerY + length }, { x: centerX - width, y: centerY + length },
          { x: centerX - width, y: centerY - length/2 + alcove }, { x: centerX - width - alcove, y: centerY - length/2 + alcove },
          { x: centerX - width - alcove, y: centerY - length/2 - alcove }, { x: centerX - width, y: centerY - length/2 - alcove },
        ];
        draftNodes = rotatePoints(baseNodes, Math.random() > 0.5 ? 0 : Math.PI / 2, pivot);
      } else {
        const points = 10; const baseNodes = [];
        for(let i=0; i<points; i++) {
          const angle = (i/points) * Math.PI * 2; const r = i % 2 === 0 ? 300 : 550;
          baseNodes.push({ x: centerX + Math.cos(angle) * r, y: centerY + Math.sin(angle) * r });
        }
        draftNodes = rotatePoints(baseNodes, Math.random() * Math.PI * 2, pivot);
      }
      const initialArea = calculateNodesArea(draftNodes);
      if (initialArea > 0) {
        const scaleFactor = Math.sqrt(targetAreaSqM / initialArea);
        const snappedNodes = draftNodes.map(n => ({
          x: snap(centerX + (n.x - centerX) * scaleFactor),
          y: snap(centerY + (n.y - centerX) * scaleFactor)
        }));
        const snappedArea = calculateNodesArea(snappedNodes);
        if (snappedArea >= MIN_AREA && snappedArea <= MAX_AREA && isPolygonValid(snappedNodes)) {
          bestNodes = snappedNodes; break; 
        }
      }
    }
    if (bestNodes.length >= 3) {
      const minX = Math.min(...bestNodes.map(n => n.x)); const maxX = Math.max(...bestNodes.map(n => n.x));
      const minY = Math.min(...bestNodes.map(n => n.y)); const maxY = Math.max(...bestNodes.map(n => n.y));
      let spawnPos = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
      let maxDistToWall = -1; let interiorPointsFound: Vector2[] = []; const gridSteps = 15;
      for (let ix = 0; ix <= gridSteps; ix++) {
        for (let iy = 0; iy <= gridSteps; iy++) {
          const testPoint = { x: minX + (maxX - minX) * (ix / gridSteps), y: minY + (maxY - minY) * (iy / gridSteps) };
          if (isPointInPolygon(testPoint, bestNodes)) {
            interiorPointsFound.push(testPoint); let minDist = Infinity;
            for (let i = 0; i < bestNodes.length; i++) {
              const d = getDistToSegment(testPoint, bestNodes[i], bestNodes[(i + 1) % bestNodes.length]);
              if (d < minDist) minDist = d;
            }
            if (minDist > maxDistToWall) { maxDistToWall = minDist; spawnPos = testPoint; }
          }
        }
      }
      const interiorCX = interiorPointsFound.length > 0 ? interiorPointsFound.reduce((acc, p) => acc + p.x, 0) / interiorPointsFound.length : bestNodes.reduce((acc, n) => acc + n.x, 0) / bestNodes.length;
      const interiorCY = interiorPointsFound.length > 0 ? interiorPointsFound.reduce((acc, p) => acc + p.y, 0) / interiorPointsFound.length : bestNodes.reduce((acc, n) => acc + n.y, 0) / bestNodes.length;
      const spawnRotation = Math.atan2(interiorCY - spawnPos.y, interiorCX - spawnPos.x);
      
      // Respect user request: do not add media or furniture if not already there.
      // If content exists, we re-randomize but cap at previous count to avoid unsolicited additions.
      const nextArt = config.artPieces.length > 0 
        ? getArtRandomization(bestNodes, config.artPieces).slice(0, config.artPieces.length) 
        : [];
      
      const nextFurniture = config.furniture.length > 0 
        ? getFurnitureRandomization(bestNodes, spawnPos, config.furniture).slice(0, config.furniture.length) 
        : [];

      setIsRandomGenerated(true);
      onBulkConfigChange({ nodes: bestNodes, spawnPoint: spawnPos, spawnRotation: spawnRotation, artPieces: nextArt, furniture: nextFurniture }, true);
      smartFit(bestNodes);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (isPanning) {
      const dx = e.movementX / zoom; const dy = e.movementY / zoom;
      setViewCenter(prev => ({ x: prev.x - dx, y: prev.y - dy })); return;
    }
    const pos = getPointerPos(e);
    const hitScale = 1 / zoom;
    const distToSpawn = getDist(config.spawnPoint, pos);
    const handleX = config.spawnPoint.x + Math.cos(config.spawnRotation) * 35;
    const handleY = config.spawnPoint.y + Math.sin(config.spawnRotation) * 35;
    const distToHandle = getDist({ x: handleX, y: handleY }, pos);
    
    let hNode: number | null = null;
    let hWall: number | null = null;
    let hArt: string | null = null;
    let hFurn: string | null = null;
    let gNodePos: Vector2 | null = null;
    let gArtPos: Vector2 | null = null;
    let gFurniturePos: Vector2 | null = null;

    if (isRotatingSpawn) {
      const currentMouseAngle = Math.atan2(pos.y - config.spawnPoint.y, pos.x - config.spawnPoint.x);
      onConfigValueChange('spawnRotation', currentMouseAngle - rotationDragOffset, false); 
      return;
    }
    
    if (isDraggingSpawn) { 
      const desiredPos = { x: pos.x - spawnDragOffset.x, y: pos.y - spawnDragOffset.y };
      if (isPointInPolygon(desiredPos, config.nodes)) {
        onConfigValueChange('spawnPoint', desiredPos, false); 
      } else {
        let minDist_slide = Infinity;
        let closestP = config.spawnPoint;
        for (let i = 0; i < config.nodes.length; i++) {
           const p1 = config.nodes[i];
           const p2 = config.nodes[(i + 1) % config.nodes.length];
           const l2 = (p1.x - p2.x) ** 2 + (p1.y - p2.y) ** 2;
           if (l2 === 0) continue;
           let t = Math.max(0, Math.min(1, ((desiredPos.x - p1.x) * (p2.x - p1.x) + (desiredPos.y - p1.y) * (p2.y - p1.y)) / l2));
           const px = p1.x + t * (p2.x - p1.x);
           const py = p1.y + t * (p2.y - p1.y);
           const d = Math.hypot(desiredPos.x - px, desiredPos.y - py);
           if (d < minDist_slide) {
             minDist_slide = d;
             closestP = { x: px, y: py };
           }
        }
        onConfigValueChange('spawnPoint', closestP, false);
      }
      return; 
    }

    if (draggingNode !== null) {
      const newNodes = [...config.nodes];
      newNodes[draggingNode] = { x: snap(pos.x), y: snap(pos.y) };
      if (isPolygonValid(newNodes)) onNodesChange(newNodes, false);
    }
    if (draggingArtId !== null) {
      let bestWallIdx_art = -1; let bestT_art = 0.5; let min_dist_art = Infinity;
      for (let i = 0; i < config.nodes.length; i++) {
        const v = config.nodes[i]; const w = config.nodes[(i + 1) % config.nodes.length];
        const l2 = (v.x - w.x) ** 2 + (v.y - w.y) ** 2; if (l2 === 0) continue;
        let t = Math.max(0, Math.min(1, ((pos.x - v.x) * (w.x - v.x) + (pos.y - v.y) * (w.y - v.y)) / l2));
        const px = v.x + t * (w.x - v.x); const py = v.y + t * (w.y - v.y);
        const d = Math.hypot(pos.x - px, pos.y - py);
        if (d < min_dist_art) { min_dist_art = d; bestWallIdx_art = i; bestT_art = t; }
      }
      if (bestWallIdx_art !== -1) { hWall = bestWallIdx_art; onArtChange(prev => prev.map(a => a.id === draggingArtId ? { ...a, wallIndex: bestWallIdx_art, wallPosition: bestT_art } : a), false); }
    }
    if (draggingFurnitureId !== null) {
       const snappedPos = { x: snap(pos.x - furnitureDragOffset.x), y: snap(pos.y - furnitureDragOffset.y) };
       if (isPointInPolygon(snappedPos, config.nodes)) {
          onFurnitureChange(prev => prev.map(f => {
            if (f.id !== draggingFurnitureId) return f;
            const updates: Partial<Furniture> = { position: snappedPos };
            if (!f.isManualRotation) {
              let bestWallIdx_internal = -1; let minDist = Infinity;
              for (let i = 0; i < config.nodes.length; i++) {
                const d = getDistToSegment(snappedPos, config.nodes[i], config.nodes[(i + 1) % config.nodes.length]);
                if (d < minDist) { minDist = d; bestWallIdx_internal = i; }
              }
              if (bestWallIdx_internal !== -1) {
                const p1 = config.nodes[bestWallIdx_internal]; const p2 = config.nodes[(bestWallIdx_internal + 1) % config.nodes.length];
                updates.rotation = Math.atan2(p2.y - p1.y, p2.x - p1.x);
              }
            }
            return { ...f, ...updates };
          }), false);
       }
       return;
    }

    if (draggingArtId === null && draggingNode === null && !isDraggingSpawn && !isRotatingSpawn) {
      const isHoveringPlayer = distToSpawn < PLAYER_HIT_RADIUS * hitScale;
      const isHoveringHandle = distToHandle < HANDLE_HIT_RADIUS * hitScale;

      if (editMode === 'NODES') {
        const nodeIdx = config.nodes.findIndex(n => getDist(n, pos) < (config.nodes.indexOf(n) === 0 ? 18 : 12) * hitScale);
        if (nodeIdx !== -1) hNode = nodeIdx; 
        else if (!isHoveringPlayer && !isHoveringHandle && !isRandomGenerated) gNodePos = { x: snap(pos.x), y: snap(pos.y) };
      }
      if (editMode === 'ART') {
        const artIdx = config.artPieces.findIndex(art => {
          const p1 = config.nodes[art.wallIndex]; const p2 = config.nodes[(art.wallIndex + 1) % config.nodes.length];
          const x = p1.x + art.wallPosition * (p2.x - p1.x); const y = p1.y + art.wallPosition * (p2.y - p1.y);
          return getDist({ x, y }, pos) < 15 * hitScale;
        });
        if (artIdx !== -1) hArt = config.artPieces[artIdx].id;
      }
      if (editMode === 'FURNISH') {
         const furnIdx = config.furniture.findIndex(f => getDist(f.position, pos) < 30 * hitScale);
         if (furnIdx !== -1) hFurn = config.furniture[furnIdx].id;
         else if (isPointInPolygon(pos, config.nodes)) gFurniturePos = { x: snap(pos.x), y: snap(pos.y) };
      }
      if (hNode === null && hArt === null && hFurn === null && !isHoveringPlayer && !isHoveringHandle) {
        let bestWallIdx_hover = -1; let bestDist_hover = 20 * hitScale; 
        for (let i = 0; i < config.nodes.length; i++) {
          const next = config.nodes[(i + 1) % config.nodes.length];
          const d = getDistToSegment(pos, config.nodes[i], next);
          if (d < bestDist_hover) { bestDist_hover = d; bestWallIdx_hover = i; }
        }
        if (bestWallIdx_hover !== -1) {
          hWall = bestWallIdx_hover;
          if (editMode === 'NODES') gNodePos = { x: snap(pos.x), y: snap(pos.y) };
          else if (editMode === 'ART') {
            const v = config.nodes[bestWallIdx_hover];
            const pNextIdx = (bestWallIdx_hover + 1) % config.nodes.length;
            const pNext = config.nodes[pNextIdx];
            if (v && pNext) {
              const l2 = (v.x - pNext.x) ** 2 + (v.y - pNext.y) ** 2;
              if (l2 > 0) {
                let t = Math.max(0, Math.min(1, ((pos.x - v.x) * (pNext.x - v.x) + (pos.y - v.y) * (pNext.y - v.y)) / l2));
                gArtPos = { x: v.x + t * (pNext.x - v.x), y: v.y + t * (pNext.y - v.y) };
              }
            }
          }
        }
      }
    }
    setHoveredNode(hNode); setHoveredWall(hWall); setHoveredArtId(hArt); setHoveredFurnitureId(hFurn); setGhostNodePos(gNodePos); setGhostArtPos(gArtPos); setGhostFurniturePos(gFurniturePos);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button === 1 || e.button === 2) { setIsPanning(true); return; }
    const pos = getPointerPos(e);
    const hitScale = 1 / zoom;
    
    const distToSpawn = getDist(config.spawnPoint, pos);
    const handleX = config.spawnPoint.x + Math.cos(config.spawnRotation) * 35;
    const handleY = config.spawnPoint.y + Math.sin(config.spawnRotation) * 35;
    const distToHandle = getDist({ x: handleX, y: handleY }, pos);

    // Prioritized interaction: Handle first for rotation
    if (distToHandle < HANDLE_HIT_RADIUS * hitScale) { 
      setIsRotatingSpawn(true); 
      const startAngle = Math.atan2(pos.y - config.spawnPoint.y, pos.x - config.spawnPoint.x);
      setRotationDragOffset(startAngle - config.spawnRotation);
      return; 
    }
    if (distToSpawn < PLAYER_HIT_RADIUS * hitScale) { 
      setIsDraggingSpawn(true); 
      setSpawnDragOffset({ x: pos.x - config.spawnPoint.x, y: pos.y - config.spawnPoint.y });
      return; 
    }
    
    if (editMode === 'NODES') {
      setIsRandomGenerated(false); 
      const nodeIdx = config.nodes.findIndex(n => getDist(n, pos) < (config.nodes.indexOf(n) === 0 ? 18 : 12) * hitScale);
      if (nodeIdx !== -1) { 
        if (e.button === 2) { 
           const nextNodes = config.nodes.filter((_, i) => i !== nodeIdx);
           if (isPolygonValid(nextNodes)) onNodesChange(nextNodes, true); return;
        }
        setDraggingNode(nodeIdx); 
      } else { 
        let bestWallIdx_click = -1; let bestDist_click = 20 * hitScale; 
        for (let i = 0; i < config.nodes.length; i++) {
          const next = config.nodes[(i + 1) % config.nodes.length];
          const d = getDistToSegment(pos, config.nodes[i], next);
          if (d < bestDist_click) { bestDist_click = d; bestWallIdx_click = i; }
        }
        if (bestWallIdx_click !== -1) {
          const newPos = { x: snap(pos.x), y: snap(pos.y) };
          const newNodes = [...config.nodes]; newNodes.splice(bestWallIdx_click + 1, 0, newPos);
          if (isPolygonValid(newNodes)) { onNodesChange(newNodes, true); setDraggingNode(bestWallIdx_click + 1); }
        } else {
          const nextNodes = [...config.nodes, { x: snap(pos.x), y: snap(pos.y) }];
          if (isPolygonValid(nextNodes)) onNodesChange(nextNodes, true); 
        }
      }
    } else if (editMode === 'ART') {
      if (!isNodesDone) return;
      const artMarkerIdx = config.artPieces.findIndex(art => {
        const p1 = config.nodes[art.wallIndex]; const p2 = config.nodes[(art.wallIndex + 1) % config.nodes.length];
        const x = p1.x + art.wallPosition * (p2.x - p1.x); const y = p1.y + art.wallPosition * (p2.y - p1.y);
        return getDist({ x, y }, pos) < 15 * hitScale;
      });
      if (artMarkerIdx !== -1) { setSelectedArtId(config.artPieces[artMarkerIdx].id); setDraggingArtId(config.artPieces[artMarkerIdx].id); return; }
      let min_dist_art_click = 40 * hitScale; let target_wall = -1; let target_t = 0;
      for (let i = 0; i < config.nodes.length; i++) {
        const next = config.nodes[(i + 1) % config.nodes.length];
        const l2 = (config.nodes[i].x - next.x) ** 2 + (config.nodes[i].y - next.y) ** 2; if (l2 === 0) continue;
        let t = Math.max(0, Math.min(1, ((pos.x - config.nodes[i].x) * (next.x - config.nodes[i].x) + (pos.y - config.nodes[i].y) * (next.y - config.nodes[i].y)) / l2));
        const px = config.nodes[i].x + t * (next.x - config.nodes[i].x); const py = config.nodes[i].y + t * (next.y - config.nodes[i].y);
        const d = getDist(pos, { x: px, y: py });
        if (d < min_dist_art_click) { min_dist_art_click = d; target_wall = i; target_t = t; }
      }
      if (target_wall !== -1) {
        if (config.artPieces.length >= MAX_ARTWORKS_TOTAL) { setShowLimitError(true); setTimeout(() => setShowLimitError(false), 3000); return; }
        const artId = Math.random().toString(36).substr(2, 9);
        if (activePoolAsset) {
          onArtChange(prev => [...prev, { id: artId, wallIndex: target_wall, wallPosition: target_t, url: activePoolAsset.url, isCustom: activePoolAsset.isCustom, aspectRatio: activePoolAsset.aspectRatio }], true);
          setSelectedArtId(artId);
        } else {
          const unusedInAlbum = albumPool.filter(p => !config.artPieces.some(a => a.url === p.url));
          const unusedInAiPool = aiGeneratedPool.filter(p => !config.artPieces.some(a => a.url === p.url));
          if (unusedInAlbum.length > 0) { const cached = unusedInAlbum[0]; onArtChange(prev => [...prev, { id: artId, wallIndex: target_wall, wallPosition: target_t, url: cached.url, isCustom: true, aspectRatio: cached.aspectRatio }], true); }
          else if (unusedInAiPool.length > 0) { const cached = unusedInAiPool[0]; onArtChange(prev => [...prev, { id: artId, wallIndex: target_wall, wallPosition: target_t, url: cached.url, isCustom: false, aspectRatio: cached.aspectRatio }], true); }
          else { onArtChange(prev => [...prev, { id: artId, wallIndex: target_wall, wallPosition: target_t, url: generateLocalDraft(), isCustom: false, aspectRatio: 1 }], true); }
          setSelectedArtId(artId);
        }
      }
    } else if (editMode === 'FURNISH') {
      if (!isNodesDone) return;
       const furnIdx = config.furniture.findIndex(f => getDist(f.position, pos) < 30 * hitScale);
       if (furnIdx !== -1) {
          setSelectedFurnitureId(config.furniture[furnIdx].id); 
          setDraggingFurnitureId(config.furniture[furnIdx].id);
          setFurnitureDragOffset({ x: pos.x - config.furniture[furnIdx].position.x, y: pos.y - config.furniture[furnIdx].position.y });
       } else if (isPointInPolygon(pos, config.nodes)) {
          if (config.furniture.length >= MAX_FURNITURE_TOTAL) return;
          const furnId = Math.random().toString(36).substr(2, 9);
          let bestWallIdx_internal = -1; let minDist_internal = Infinity;
          for (let i = 0; i < config.nodes.length; i++) {
            const d = getDistToSegment(pos, config.nodes[i], config.nodes[(i + 1) % config.nodes.length]);
            if (d < minDist_internal) { minDist_internal = d; bestWallIdx_internal = i; }
          }
          let defaultRotation = 0;
          if (bestWallIdx_internal !== -1) { const p1 = config.nodes[bestWallIdx_internal]; const p2 = config.nodes[(bestWallIdx_internal + 1) % config.nodes.length]; defaultRotation = Math.atan2(p2.y - p1.y, p2.x - p1.x); }
          onFurnitureChange(prev => [...prev, { id: furnId, type: activeFurnitureType, position: { x: snap(pos.x), y: snap(pos.y) }, rotation: defaultRotation, isManualRotation: false }], true);
          setSelectedFurnitureId(furnId); setDraggingFurnitureId(furnId); setFurnitureDragOffset({ x: 0, y: 0 });
       }
    }
  };

  const triggerGen = async (id: string, ratioStr?: AspectRatioType) => {
    try {
      setLoadingArtIds(prev => { const next = new Set(prev).add(id); if (next.size > initialLoadingCount) setInitialLoadingCount(next.size); return next; });
      const targetRatio = ratioStr || ASPECT_RATIOS[Math.floor(Math.random() * ASPECT_RATIOS.length)];
      const url = await generateDefaultArt(targetRatio);
      const img = new Image();
      img.onload = async () => {
        const ratio = img.width / img.height;
        onArtChange(prev => prev.map(a => a.id === id ? { ...a, url, isCustom: false, aspectRatio: ratio } : a), true);
        setAiGeneratedPool(prev => prev.some(p => p.url === url) ? prev : [...prev, { url, aspectRatio: ratio }]);
        setLoadingArtIds(prev => { const next = new Set(prev); next.delete(id); if (next.size === 0) setInitialLoadingCount(0); return next; });
        setUsage(await getGenerationUsage());
      };
      img.src = url;
    } catch (err: any) {
      if (err.message === "LIMIT_EXCEEDED") { setShowLimitError(true); setTimeout(() => setShowLimitError(false), 3000); }
      setLoadingArtIds(prev => { const next = new Set(prev); next.delete(id); return next; });
    }
  };

  const randomizeArt = () => onArtChange(getArtRandomization(config.nodes, config.artPieces), true);
  const randomizeFurniture = () => onFurnitureChange(getFurnitureRandomization(config.nodes, config.spawnPoint, config.furniture), true);

  const handleAlbumUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []) as File[]; if (files.length === 0) return;
    setIsAlbumProcessing(true); const newPoolItems: {id: string, url: string, aspectRatio: number}[] = [];
    for (const file of files) {
      const p = new Promise<{id: string, url: string, aspectRatio: number}>((resolve) => {
        const reader = new FileReader();
        reader.onload = (ev) => {
          const url = ev.target?.result as string; const img = new Image();
          img.onload = () => resolve({ id: Math.random().toString(36).substr(2, 9), url, aspectRatio: img.width / img.height });
          img.src = url;
        };
        reader.readAsDataURL(file);
      });
      newPoolItems.push(await p);
    }
    setAlbumPool(prev => [...newPoolItems, ...prev]); setIsAlbumProcessing(false); if (e.target) e.target.value = '';
  };

  const handlePoolSelection = (poolItem: {url: string, aspectRatio: number}, isCustom: boolean) => {
    setActivePoolAsset({ ...poolItem, isCustom });
    if (selectedArtId) { onArtChange(prev => prev.map(a => a.id === selectedArtId ? { ...a, url: poolItem.url, isCustom, aspectRatio: poolItem.aspectRatio } : a), true); }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = (e.target as HTMLInputElement).files?.[0] as File | undefined;
    if (file && selectedArtId) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const url = ev.target?.result as string; const img = new Image();
        img.onload = () => onArtChange(prev => prev.map(a => a.id === selectedArtId ? { ...a, url: url, isCustom: true, aspectRatio: img.width / img.height } : a), true);
        img.src = url;
      };
      reader.readAsDataURL(file);
    }
  };

  const handleExportProject = (project: SavedProject) => {
    const dataStr = JSON.stringify({ ...project.config, title: project.name }, null, 2);
    const dataUri = 'data:application/json;charset=utf-8,' + encodeURIComponent(dataStr);
    const linkElement = document.createElement('a'); linkElement.href = dataUri;
    linkElement.download = `${project.name.replace(/\s+/g, '_')}_config.json`; linkElement.click();
  };

  const handleExportRegistry = () => {
    if (savedProjects.length === 0) return;
    const dataStr = JSON.stringify(savedProjects, null, 2);
    const dataUri = 'data:application/json;charset=utf-8,' + encodeURIComponent(dataStr);
    const linkElement = document.createElement('a'); linkElement.href = dataUri;
    linkElement.download = `curate_tours_registry_${new Date().getTime()}.json`; linkElement.click();
  };

  const handleImportConfig = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = (e.target as HTMLInputElement).files?.[0] as File | undefined;
    if (file) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const result = ev.target?.result; if (typeof result !== 'string') return;
          const content = JSON.parse(result);
          if (Array.isArray(content)) onImportProjects(content);
          else if (content.nodes && content.artPieces) {
             const name = window.prompt("Name for this imported concept?", content.title || file.name.replace(".json", "")) || "Imported Exhibition";
             const safeContent = { ...content, furniture: Array.isArray(content.furniture) ? content.furniture : [] };
             onBulkConfigChange(safeContent, true);
             onImportProjects([{ id: Math.random().toString(36).substr(2, 9), name, config: safeContent, updatedAt: Date.now() }]);
          }
        } catch (err) { alert("Invalid config file."); }
      };
      reader.readAsText(file);
    }
    if (e.target) e.target.value = '';
  };

  const handlePointerUp = () => { 
    if (draggingNode !== null || draggingArtId !== null || draggingFurnitureId !== null || isDraggingSpawn || isRotatingSpawn || isPanning) commitHistory();
    setDraggingNode(null); setDraggingArtId(null); setDraggingFurnitureId(null); setIsDraggingSpawn(false); setIsRotatingSpawn(false); setIsPanning(false);
  };
  const handleZoom = (factor: number) => setZoom(prev => Math.max(0.05, Math.min(5, prev * factor)));
  const getCanvasCursor = () => {
    if (isResizing) return window.innerWidth < 768 ? 'row-resize' : 'col-resize';
    if (isPanning) return 'grabbing';
    if (hoveredNode !== null || hoveredArtId !== null || hoveredFurnitureId !== null || draggingArtId || draggingFurnitureId) return 'pointer';
    return 'crosshair';
  };

  const isProjectionAllowed = useMemo(() => {
    if (!ghostNodePos || config.nodes.length < 1) return true;
    if (hoveredWall !== null || hoveredNode !== null) return true; 
    const testNodes = [...config.nodes, ghostNodePos]; return isPolygonValid(testNodes);
  }, [ghostNodePos, config.nodes, hoveredWall, hoveredNode]);

  const showResetButton = (canUndo || canRedo) && (config.nodes.length > 0 || config.artPieces.length > 0 || config.furniture.length > 0);
  const isDraggingAny = draggingNode !== null || draggingArtId !== null || draggingFurnitureId !== null || isDraggingSpawn || isRotatingSpawn || isPanning;
  const totalGenerating = loadingArtIds.size;
  const generationProgress = useMemo(() => {
    if (totalGenerating === 0) return 0; if (initialLoadingCount <= 0) return 5;
    return Math.max(5, Math.min(95, ((initialLoadingCount - totalGenerating) / initialLoadingCount) * 100));
  }, [totalGenerating, initialLoadingCount]);
  const usagePercent = useMemo(() => usage ? (usage.count / GEN_LIMIT) * 100 : 0, [usage]);

  return (
    <div className={`h-full flex flex-col md:flex-row overflow-hidden transition-colors duration-500 bg-[#0f0f0f]`}>
      <style>{`
        .svg-animate { transition: transform 0.6s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.3s ease; transform-origin: center; transform-box: fill-box; will-change: transform; }
        .node-snappy { transition: all 0.4s cubic-bezier(0.4, 0, 0.2, 1); transform-origin: center; transform-box: fill-box; will-change: transform; }
        .no-transition { transition: none !important; }
        @keyframes art-marker-pulse { 0% { transform: scale(1); filter: brightness(1); } 50% { transform: scale(1.1); filter: brightness(1.2) drop-shadow(0 0 3px rgba(251, 146, 60, 0.5)); } 100% { transform: scale(1); filter: brightness(1); } }
        .art-marker-anim { animation: art-marker-pulse 2s cubic-bezier(0.4, 0, 0.2, 1) infinite; transform-origin: center; transform-box: fill-box; }
        @keyframes shimmer { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }
        .shimmer-progress { background: linear-gradient(90deg, rgba(255, 255, 255, 0.4) 25%, rgba(255, 255, 255, 0.8) 50%, rgba(255, 255, 255, 0.4) 75%); background-size: 200% 100%; animation: shimmer 2s infinite linear; }
        @keyframes spawn-breathing { 0% { stroke-opacity: 0.2; filter: brightness(1); } 50% { stroke-opacity: 0.6; filter: brightness(1.3); } 100% { stroke-opacity: 0.2; filter: brightness(1); } }
        .spawn-active-anim { animation: spawn-breathing 1.5s ease-in-out infinite; }
        @keyframes spawn-sonar { 0% { transform: scale(1); opacity: 0.7; stroke-width: 2.5; } 100% { transform: scale(4.8); opacity: 0; stroke-width: 0.5; } }
        .animate-spawn-sonar { animation: spawn-sonar 2s cubic-bezier(0, 0, 0.2, 1) infinite; transform-origin: center; transform-box: fill-box; }
        @keyframes float-up { 0% { opacity: 0; transform: translateY(10px); } 100% { opacity: 1; transform: translateY(0); } }
        .animate-float-up { animation: float-up 0.4s cubic-bezier(0.2, 0.8, 0.2, 1) forwards; }
      `}</style>
      <div ref={containerRef} style={{ cursor: getCanvasCursor(), touchAction: 'none' }} className={`flex-1 min-h-0 relative overflow-hidden transition-colors duration-500 ${editMode === 'ART' ? 'bg-[#0d0d0d]' : 'bg-[#141414]'}`}>
        <div className="flex md:hidden absolute top-1.5 left-1/2 -translate-x-1/2 z-[50] backdrop-blur-xl rounded-full border border-white/20 p-1 bg-black/60 shadow-2xl scale-95">
          <button onClick={() => setEditMode('NODES')} className={`px-4 py-2 text-[9px] uppercase tracking-[0.2em] font-black rounded-full transition-all flex items-center gap-2 ${editMode === 'NODES' ? 'bg-white text-black shadow-xl' : 'text-neutral-500'}`}><PencilRuler className="w-2.5 h-2.5" /><span>Blueprint</span></button>
          <button onClick={() => setEditMode('ART')} className={`px-4 py-2 text-[9px] uppercase tracking-[0.2em] font-black rounded-full transition-all flex items-center gap-2 ${editMode === 'ART' ? 'bg-white text-black shadow-xl' : 'text-neutral-500'}`}><Images className="w-2.5 h-2.5" /><span>Media</span></button>
          <button onClick={() => setEditMode('FURNISH')} className={`px-4 py-2 text-[9px] uppercase tracking-[0.2em] font-black rounded-full transition-all flex items-center gap-2 ${editMode === 'FURNISH' ? 'bg-white text-black shadow-xl' : 'text-neutral-500'}`}><Sofa className="w-2.5 h-2.5" /><span>Furnish</span></button>
        </div>
        <svg ref={svgRef} className="w-full h-full select-none" viewBox={`${viewport.minX} ${viewport.minY} ${viewport.width} ${viewport.height}`} onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerLeave={handlePointerUp} onContextMenu={(e) => e.preventDefault()}>
          <defs><pattern id="grid" width={GRID_SIZE} height={GRID_SIZE} patternUnits="userSpaceOnUse"><path d={`M ${GRID_SIZE} 0 L 0 0 0 ${GRID_SIZE}`} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="0.5" /></pattern></defs>
          <rect x={viewport.minX - 5000} y={viewport.minY - 5000} width="10000" height="10000" fill="url(#grid)" />
          <g>
            {config.nodes.length > 1 && (
              <g>
                <polygon points={config.nodes.map(n => `${n.x},${n.y}`).join(' ')} fill={editMode === 'NODES' ? 'rgba(255,255,255,0.03)' : 'rgba(255, 255, 255, 0.02)'} className={isDraggingAny ? 'no-transition' : 'svg-animate'} />
                {config.nodes.map((n, i) => { 
                  const next = config.nodes[(i + 1) % config.nodes.length]; 
                  const isHoveredLine = editMode === 'ART' && hoveredWall === i && hoveredNode === null && hoveredArtId === null && hoveredFurnitureId === null; 
                  const pixelDist = getDist(n, next); const midX = (n.x + next.x) / 2; const midY = (n.y + next.y) / 2; 
                  const angle = Math.atan2(next.y - n.y, next.x - n.x) * 180 / Math.PI; const dx = next.x - n.x; const dy = next.y - n.y; const len = Math.sqrt(dx * dx + dy * dy); const nx = -dy / len; const ny = dx / len; const testPoint = { x: midX + nx * 5, y: midY + ny * 5 }; const isNormalIn = isPointInPolygon(testPoint, config.nodes); const outwardMult = isNormalIn ? -1 : 1; const textDist = 25; const labelX = midX + nx * outwardMult * textDist; const labelY = midY + ny * outwardMult * textDist; 
                  return (
                    <React.Fragment key={i}>
                      <line x1={n.x} y1={n.y} x2={next.x} y2={next.y} stroke={isHoveredLine ? "#fb923c" : (editMode === 'NODES' ? "#555" : "#71717a")} strokeWidth={isHoveredLine ? "4" : "2"} strokeOpacity={isHoveredLine ? "1.0" : (editMode === 'NODES' ? "0.6" : "0.3")} className={isDraggingAny ? 'no-transition' : 'svg-animate'} />
                      {editMode === 'NODES' && pixelDist > 40 && (<text x={labelX} y={labelY} transform={`rotate(${angle > 90 || angle < -90 ? angle + 180 : angle}, ${labelX}, ${labelY})`} textAnchor="middle" dominantBaseline="middle" className={`text-[10px] font-mono fill-white/40 select-none pointer-events-none uppercase tracking-tighter`}>{(pixelDist * SCALE).toFixed(1)}m</text>)}
                    </React.Fragment>
                  ); 
                })}
              </g>
            )}
            {editMode === 'NODES' && ghostNodePos && (<g className="pointer-events-none" style={{ transform: `translate(${ghostNodePos.x}px, ${ghostNodePos.y}px)` }}><rect x={-8} y={-8} width={16} height={16} fill={isProjectionAllowed ? "#fafafa" : "#ef4444"} fillOpacity="0.4" stroke={isProjectionAllowed ? "#fafafa" : "#ef4444"} strokeWidth="2" strokeDasharray="2,2" className="animate-pulse" /></g>)}
            {config.artPieces.map(art => { 
              const p1 = config.nodes[art.wallIndex]; const p2 = config.nodes[(art.wallIndex + 1) % config.nodes.length]; 
              if (!p1 || !p2) return null; 
              const x = p1.x + art.wallPosition * (p2.x - p1.x); const y = p1.y + art.wallPosition * (p2.y - p1.y); 
              const isSelected = selectedArtId === art.id; const isHovered = hoveredArtId === art.id; const isDragging = draggingArtId === art.id; const isLoading = loadingArtIds.has(art.id); const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180 / Math.PI; const baseW = 28; const baseH = 12; const sizeMult = isSelected || isHovered || isDragging ? (isDragging ? 1.6 : 1.4) : 1.0; const w = baseW * sizeMult; const h = baseH * sizeMult;
              return (<g key={art.id} className={`cursor-pointer group ${isDraggingAny ? 'no-transition' : 'svg-animate'}`} onClick={(e) => { e.stopPropagation(); setSelectedArtId(art.id); }} style={{ transform: `translate(${x}px, ${y}px) rotate(${angle}deg)` }}><rect x={-w/2} y={-h/2} width={w} height={h} rx={3} fill={isLoading ? "#fafafa" : (editMode === 'ART' ? (isSelected || isDragging ? "#fb923c" : isHovered ? "#fdba74" : "#f97316") : "#444")} fillOpacity={editMode === 'ART' ? 1.0 : 0.4} stroke={editMode === 'ART' ? "#fff" : "rgba(255,255,255,0.15)"} strokeWidth={isDragging ? 3 : 2} className={`${editMode === 'ART' && !isDraggingAny ? 'art-marker-anim' : ''} ${isLoading ? 'animate-pulse' : ''}`} /></g>); 
            })}
            {config.furniture.map(furn => {
               const isSelected = selectedFurnitureId === furn.id; const isHovered = hoveredFurnitureId === furn.id; const isDragging = draggingFurnitureId === furn.id;
               const w = (furn.type === 'BENCH' ? 48 : 20) * (isDragging ? 1.2 : 1.0); const h = 20 * (isDragging ? 1.2 : 1.0); const fillColor = editMode === 'FURNISH' ? (isDragging || isSelected ? "#fff" : isHovered ? "#4ade80" : "#22c55e") : "#444"; const strokeColor = editMode === 'FURNISH' ? "#fff" : "rgba(255,255,255,0.15)"; const strokeWidth = isSelected || isDragging || isHovered ? 2.5 : 1.5; const fillOpacity = editMode === 'FURNISH' ? 1.0 : 0.4;
               return (<g key={furn.id} className={`${isDraggingAny ? 'no-transition' : 'svg-animate'}`} style={{ transform: `translate(${furn.position.x}px, ${furn.position.y}px) rotate(${furn.rotation * 180 / Math.PI}deg)` }} onClick={(e) => { e.stopPropagation(); setSelectedFurnitureId(furn.id); }}><rect x={-w/2} y={-h/2} width={w} height={h} rx={0} fill={fillColor} fillOpacity={fillOpacity} stroke={strokeColor} strokeWidth={strokeWidth} /></g>);
            })}
            
            {/* Player Marker (Spawn Point) - Zero-lag and precise interaction */}
            <g 
              className={`group/spawn`} 
              style={{ transform: `translate(${config.spawnPoint?.x || 0}px, ${config.spawnPoint?.y || 0}px) rotate(${(config.spawnRotation || 0) * 180 / Math.PI}deg)` }}
            >
              <path d="M 0 0 L 80 -46 A 92 92 0 0 1 80 46 Z" fill="#22c55e" fillOpacity="0.1" stroke="#22c55e" strokeWidth="1" strokeOpacity="0.3" strokeDasharray="3,3" className={isDraggingSpawn || isRotatingSpawn ? 'spawn-active-anim' : ''} />
              
              {/* Visual Body - Removed 'transition-all' to stop pick-up/drop effect */}
              <circle r={isDraggingSpawn ? 15 : 12} fill="#22c55e" stroke="#fff" strokeWidth={isDraggingSpawn ? 3 : 2} fillOpacity={isDraggingSpawn ? "0.8" : "0.4"} />
              
              {/* Tight hitbox for center grab */}
              <circle r={PLAYER_HIT_RADIUS} fill="transparent" className="cursor-move pointer-events-all" />
              
              <g transform="translate(35, 0)" className="group/handle">
                {/* Visual Handle - Removed 'transition-all' */}
                <circle r={isRotatingSpawn ? 11 : 9} fill={isRotatingSpawn ? "#22c55e" : "#fff"} stroke="#22c55e" strokeWidth={2.5} className="shadow-xl" />
                {/* Precision hitbox for rotation handle */}
                <circle r={HANDLE_HIT_RADIUS} fill="transparent" className="cursor-alias pointer-events-all" />
              </g>
            </g>

            {config.nodes.map((n, i) => { 
              const isHovered = editMode === 'NODES' && hoveredNode === i; const isDragging = editMode === 'NODES' && draggingNode === i; const isFirstMarker = i === 0 && !isRandomGenerated; const nodeSize = i === 0 && !isRandomGenerated ? 24 : 16; const finalSize = isHovered || isDragging ? nodeSize + 6 : nodeSize;
              return (<g key={i} className={`${isDraggingAny ? 'no-transition' : 'node-snappy'}`} style={{ transform: `translate(${n.x}px, ${n.y}px)` }}><rect x={-finalSize / 2} y={-finalSize / 2} width={finalSize} height={finalSize} fill={editMode === 'NODES' ? (isDragging ? "#fff" : isFirstMarker ? "#4ade80" : i % 2 === 0 ? "#60a5fa" : "#3b82f6") : "#444"} stroke={editMode === 'NODES' ? "#fff" : "rgba(255,255,255,0.15)"} strokeWidth={isHovered || isDragging || isFirstMarker ? 2.5 : 1.5} fillOpacity={editMode === 'NODES' ? 1.0 : 0.4} /></g>); 
            })}
          </g>
        </svg>
        {(editMode === 'ART' || editMode === 'FURNISH' || editMode === 'NODES') && !isNodesDone && editMode !== 'NODES' && (<div className="absolute inset-0 z-[45] flex items-center justify-center p-6 bg-black/40 backdrop-blur-[2px] pointer-events-none"><div className="max-w-md w-full p-8 border border-white/10 bg-black/90 rounded-[2.5rem] flex flex-col items-center text-center gap-6 shadow-2xl pointer-events-auto"><Layout className="w-8 h-8 text-white/80" /><div className="space-y-3"><h3 className="text-sm font-bold text-white uppercase tracking-[0.2em]">Architecture Required</h3><p className="text-xs text-neutral-400 leading-relaxed font-medium">Please finalize your floor-plan nodes and target area (200m² - 700m²) before placing media or furniture.</p></div><button onClick={() => setEditMode('NODES')} className="w-full py-4 bg-white/10 hover:bg-white/20 text-white text-[10px] uppercase tracking-[0.2em] font-black rounded-2xl transition-all border border-white/10 flex items-center justify-center gap-2 group"><ArrowRight className="w-3.5 h-3.5 group-hover:-translate-x-1 transition-transform" style={{ transform: 'rotate(180deg)' }} /> Return to Blueprint</button></div></div>)}
        <div className="absolute bottom-2 left-2 right-2 md:bottom-8 md:left-8 md:right-8 z-40 flex items-center justify-between pointer-events-none h-11 md:h-14">
          <div className="flex items-center gap-1 h-full bg-black/60 backdrop-blur-xl border border-white/10 p-1 rounded-2xl shadow-2xl pointer-events-auto"><button onClick={undo} disabled={!canUndo} className="h-full px-2.5 md:px-3 rounded-xl transition-all disabled:opacity-20 text-neutral-400 hover:text-white hover:bg-white/10"><Undo2 className="w-4 h-4" /></button><button onClick={redo} disabled={!canRedo} className="h-full px-2.5 md:px-3 rounded-xl transition-all disabled:opacity-20 text-neutral-400 hover:text-white hover:bg-white/10"><Redo2 className="w-4 h-4" /></button>{showResetButton && (<><div className="w-[1px] h-4 bg-white/10 mx-0.5 md:mx-1" /><button onClick={() => { if (editMode === 'ART') onArtChange([], true); else if (editMode === 'FURNISH') onFurnitureChange([], true); else resetConfig(); }} className="h-full px-2.5 md:px-3 rounded-xl transition-all text-neutral-400 hover:text-red-400 hover:bg-red-500/10 flex items-center justify-center group"><RefreshCcw className="w-4 h-4 group-hover:rotate-180 transition-transform duration-500" /></button></>)}</div>
          <div className="absolute left-1/2 -translate-x-1/2 h-full flex items-center pointer-events-auto">{config.nodes.length >= 3 && (<div className="h-full flex flex-col justify-center bg-black/60 backdrop-blur-md border border-white/10 px-2.5 md:px-6 rounded-2xl shadow-2xl"><span className={`text-[11px] md:text-xl font-serif italic transition-colors duration-300 ${isAreaValid ? 'text-white' : 'text-red-400 animate-pulse'}`}>{Math.round(floorArea)} <span className="text-[7px] md:text-[10px] font-sans uppercase tracking-widest opacity-40">sq/m</span></span></div>)}</div>
          <div className="flex items-center gap-0.5 md:gap-1 h-full bg-black/70 backdrop-blur-xl border border-white/10 p-1 rounded-2xl shadow-2xl pointer-events-auto"><button onClick={() => handleZoom(0.8)} className="h-full px-2.5 md:px-3 text-neutral-400 hover:text-white transition-colors rounded-xl hover:bg-white/10"><ZoomOut className="w-4 h-4 md:w-5 md:h-5" /></button><button onClick={() => smartFit()} className="h-full px-3 md:px-4 text-[9px] md:text-[10px] font-mono text-white/40 hover:text-white transition-colors rounded-xl hover:bg-white/10 flex items-center gap-1.5 md:gap-2 font-bold uppercase tracking-widest"><Maximize className="w-3.5 h-3.5" /> {Math.round(zoom * 100)}%</button><button onClick={() => handleZoom(1.25)} className="h-full px-2.5 md:px-3 text-neutral-400 hover:text-white transition-colors rounded-xl hover:bg-white/10"><ZoomIn className="w-4 h-4 md:w-5 md:h-5" /></button></div>
        </div>
        <div className="absolute top-12 md:top-4 left-2 right-2 md:left-4 md:right-4 flex flex-row items-center justify-center pointer-events-none z-20">
          <button onClick={editMode === 'NODES' ? generateRandomShape : editMode === 'FURNISH' ? randomizeFurniture : randomizeArt} disabled={(editMode === 'ART' && (totalGenerating > 0 || !isNodesDone)) || (editMode === 'FURNISH' && !isNodesDone)} className="px-4 md:px-8 py-2.5 md:py-3.5 rounded-full border border-white/10 bg-black/60 backdrop-blur-xl text-white/60 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed transition-all flex items-center gap-2 group text-[8px] md:text-[10px] uppercase tracking-[0.1em] md:tracking-[0.4em] font-black shadow-2xl pointer-events-auto">
            {editMode === 'ART' && totalGenerating > 0 ? ( <><Loader2 className="w-3.5 md:w-4.5 h-3.5 md:h-4.5 animate-spin" /><span>Syncing...</span></> ) : (
              <>{editMode === 'NODES' ? <Wand2 className="w-3.5 h-3.5" /> : editMode === 'FURNISH' ? <BoxSelect className="w-3.5 h-3.5" /> : <Layers className="w-3.5 h-3.5" />} {editMode === 'NODES' ? 'AUTO-FLOOR' : editMode === 'FURNISH' ? 'AUTO-FURNISH' : 'AUTO-CURATE'}</>
            )}
          </button>
        </div>
      </div>
      <div onPointerDown={(e) => { e.preventDefault(); setIsResizing(true); }} className={`relative z-[60] flex items-center justify-center transition-all bg-white/5 hover:bg-white/10 ${window.innerWidth < 768 ? 'h-2 w-full cursor-row-resize' : 'w-2 h-full cursor-col-resize'}`}><div className={`transition-all ${isResizing ? 'bg-white' : 'bg-neutral-800'} ${window.innerWidth < 768 ? 'w-16 h-[1.5px]' : 'h-16 w-[1.5px]'} rounded-full`} /></div>
      <div style={{ width: window.innerWidth >= 768 ? `${sidebarWidth}px` : '100%', height: window.innerWidth < 768 ? `${sidebarHeight}px` : 'auto', minHeight: window.innerWidth < 768 ? `${sidebarHeight}px` : '100%' }} className={`flex flex-col overflow-y-auto custom-scrollbar shadow-2xl text-white border-t md:border-t-0 md:border-l border-white/10 ${editMode === 'ART' ? 'bg-[#141414]' : 'bg-[#0d0d0d]'}`}>
        <div className="flex flex-col gap-6 p-6 md:p-8">
          {editMode === 'ART' && (
            <div className="space-y-8 animate-float-up">
              <section className="space-y-5">
                <div className="flex items-center justify-between p-1 rounded-lg">
                  <h3 className="text-[10px] uppercase tracking-widest font-bold flex items-center gap-2 text-white/80">
                    <Palette className="w-3.5 h-3.5 text-neutral-400" /> External Media
                  </h3>
                </div>

                {/* Primary Upload Button */}
                <button 
                  onClick={() => albumInputRef.current?.click()} 
                  className="w-full py-4 px-6 bg-white hover:bg-neutral-200 text-black rounded-2xl flex items-center justify-center gap-3 transition-all active:scale-95 shadow-xl shadow-white/5 group"
                >
                  <ImagePlus className="w-5 h-5 transition-transform group-hover:scale-110" />
                  <span className="text-[10px] uppercase tracking-[0.2em] font-black">Upload Images</span>
                </button>
                <input type="file" multiple ref={albumInputRef} className="hidden" accept="image/*" onChange={handleAlbumUpload} />

                {/* Upload Pool Grid */}
                {albumPool.length === 0 ? (
                  <div 
                    onClick={() => albumInputRef.current?.click()} 
                    className="py-12 border-2 border-dashed border-white/5 rounded-[2rem] bg-white/[0.02] flex flex-col items-center justify-center gap-4 cursor-pointer hover:border-white/20 transition-all group"
                  >
                    <div className="w-14 h-14 rounded-full bg-white/5 flex items-center justify-center group-hover:bg-white/10 transition-colors">
                      <Upload className="w-6 h-6 text-neutral-600 group-hover:text-white transition-colors" />
                    </div>
                    <div className="flex flex-col items-center gap-1">
                      <span className="text-[9px] uppercase tracking-[0.2em] text-neutral-500 font-bold group-hover:text-white/60 transition-colors">No media uploaded</span>
                      <span className="text-[8px] text-neutral-700 font-medium">Drag & drop or click to begin</span>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-4 gap-2">
                    {albumPool.slice(0, 20).map((item) => (
                      <div 
                        key={item.id} 
                        onClick={() => handlePoolSelection(item, true)} 
                        className={`aspect-square rounded-xl overflow-hidden border transition-all cursor-pointer relative group ${activePoolAsset?.url === item.url ? 'ring-2 ring-indigo-500 border-white' : 'border-white/5 hover:border-white/20'}`}
                      >
                        <img src={item.url} className="w-full h-full object-cover" />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <Plus className="w-4 h-4 text-white" />
                        </div>
                        <button 
                          onClick={(e) => { e.stopPropagation(); setAlbumPool(prev => prev.filter(p => p.id !== item.id)); }} 
                          className="absolute top-1 right-1 p-1 bg-black/60 backdrop-blur-md rounded-lg text-white/60 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="bg-white/[0.03] border border-white/5 rounded-[1.5rem] p-5 space-y-3">
                <div className="flex items-center justify-between text-[9px] uppercase tracking-widest font-black text-white/40">
                  <div className="flex items-center gap-2">
                    <Zap className={`w-3 h-3 ${usagePercent >= 100 ? 'text-red-500' : 'text-neutral-400'}`} />
                    <span>AI Quota</span>
                  </div>
                  <span>{usage ? GEN_LIMIT - usage.count : '--'} / {GEN_LIMIT}</span>
                </div>
                <div className="h-1.5 w-full bg-white/5 rounded-full overflow-hidden flex gap-0.5">
                  {Array.from({ length: GEN_LIMIT }).map((_, i) => (
                    <div key={i} className={`h-full flex-1 transition-all ${usage && i < usage.count ? 'bg-white/5' : 'bg-white/40'}`} />
                  ))}
                </div>
              </section>

              <section className="space-y-4 border-t border-white/5 pt-6">
                <div 
                  className="flex items-center justify-between cursor-pointer p-1 rounded-lg transition-colors group/header" 
                  onClick={() => setIsLibraryCollapsed(!isLibraryCollapsed)}
                >
                  <h3 className={`text-[9px] uppercase tracking-widest font-bold flex items-center gap-2 text-white/40`}>
                    <Cpu className="w-3.5 h-3.5" /> AI Generated Library {isLibraryCollapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </h3>
                  <span className="text-[8px] font-black text-white/20 uppercase tracking-tighter">{aiGeneratedPool.length} Assets</span>
                </div>
                {!isLibraryCollapsed && (
                  <div className="grid grid-cols-4 gap-2 animate-in fade-in">
                    {aiGeneratedPool.slice().reverse().slice(0, 20).map((item, i) => (
                      <div 
                        key={i} 
                        onClick={() => handlePoolSelection(item, false)} 
                        className={`aspect-square rounded-xl overflow-hidden border transition-all cursor-pointer relative group ${activePoolAsset?.url === item.url ? 'ring-2 ring-indigo-500 border-white' : 'border-white/5 hover:border-white/20'}`}
                      >
                        <img src={item.url} className="w-full h-full object-cover" />
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="space-y-4 border-t border-white/5 pt-6">
                <h3 className="text-[9px] uppercase tracking-widest font-bold text-neutral-400 flex items-center justify-between">
                  <span>In-Gallery Media ({config.artPieces.length} / {MAX_ARTWORKS_TOTAL})</span>
                </h3>
                {config.artPieces.length === 0 ? (
                  <div className="py-20 text-center border border-dashed border-white/10 rounded-[1.5rem] flex flex-col items-center gap-4">
                    <ImageIcon className="w-8 h-8 text-neutral-800" />
                    <span className="text-[9px] uppercase tracking-widest text-neutral-600 font-bold">No assets placed in 3D</span>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {config.artPieces.map((art, idx) => { 
                      const isSelected = selectedArtId === art.id; 
                      const isLoading = loadingArtIds.has(art.id); 
                      return (
                        <div key={art.id} className={`p-4 rounded-2xl border transition-all ${isSelected ? 'border-white bg-neutral-800' : 'border-white/5 bg-neutral-800/30'}`}>
                          <div className="flex items-center gap-4 cursor-pointer" onClick={() => setSelectedArtId(isSelected ? null : art.id)}>
                            <div className="w-16 h-16 bg-neutral-900 rounded-xl relative overflow-hidden flex-shrink-0 border border-white/5">
                              <img src={art.url} className={`w-full h-full object-cover ${isLoading ? 'blur-xl opacity-40' : 'opacity-100'}`} />
                              {isLoading && <div className="absolute inset-0 flex items-center justify-center"><Loader2 className="w-5 h-5 text-white animate-spin" /></div>}
                            </div>
                            <div className="flex-1 space-y-1">
                              <p className="text-sm font-bold text-neutral-200">Wall {art.wallIndex + 1}</p>
                              <span className={`text-[8px] uppercase tracking-widest font-black ${art.isCustom ? 'text-green-500/60' : 'text-indigo-500/60'}`}>
                                {art.isCustom ? 'Uploaded' : 'AI MASTERPIECE'}
                              </span>
                            </div>
                          </div>
                          {isSelected && (
                            <div className="mt-6 pt-6 border-t border-white/5 flex flex-col gap-3">
                              <div className="grid grid-cols-2 gap-2">
                                <button onClick={() => triggerGen(art.id)} disabled={isLoading || (usage?.count || 0) >= GEN_LIMIT} className="py-3 bg-white text-black text-[9px] uppercase tracking-widest font-black rounded-xl flex items-center justify-center gap-2">
                                  {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} Regenerate
                                </button>
                                <button onClick={() => fileInputRef.current?.click()} className="py-3 border border-white/20 text-white text-[9px] uppercase tracking-widest font-black rounded-xl flex items-center justify-center gap-2">
                                  <Upload className="w-3.5 h-3.5" /> Re-upload
                                </button>
                              </div>
                              <button onClick={() => onArtChange(prev => prev.filter(a => a.id !== art.id), true)} className="py-3 border border-red-500/20 text-red-400 text-[9px] uppercase tracking-widest font-black rounded-xl hover:bg-red-500/10 transition-colors">
                                Remove Slot
                              </button>
                              <input type="file" className="hidden" ref={fileInputRef} accept="image/*" onChange={handleFileUpload} />
                            </div>
                          )}
                        </div>
                      ); 
                    })}
                  </div>
                )}
              </section>
            </div>
          )}
          {editMode === 'FURNISH' && (<div className="space-y-8 animate-float-up"><section className="space-y-4"><h3 className="text-[9px] uppercase tracking-widest font-bold text-white/40 flex items-center gap-2"><Sofa className="w-3.5 h-3.5" /> Furniture Library</h3><div className="grid grid-cols-2 gap-3">{[{ type: 'BENCH', label: 'Gallery Bench', icon: Sofa }, { type: 'PLINTH', label: 'Artwork Plinth', icon: Square }].map(item => (<button key={item.type} onClick={() => setActiveFurnitureType(item.type as FurnitureType)} className={`p-6 rounded-2xl border transition-all flex flex-col items-center gap-3 ${activeFurnitureType === item.type ? 'bg-white/10 border-white text-white' : 'bg-white/5 border-white/5 text-white/40 hover:border-white/10'}`}><item.icon className="w-8 h-8" /><span className="text-[10px] font-black uppercase tracking-widest">{item.label}</span></button>))}</div></section><section className="space-y-4"><h3 className="text-[9px] uppercase tracking-widest font-bold text-neutral-400 flex items-center justify-between"><span>Floor Elements ({config.furniture.length} / {MAX_FURNITURE_TOTAL})</span></h3>{config.furniture.length === 0 ? (<div className="py-16 text-center border border-dashed border-white/10 rounded-2xl flex flex-col items-center gap-4"><BoxSelect className="w-8 h-8 text-neutral-800" /><span className="text-[9px] uppercase tracking-widest text-neutral-700 font-bold">No furniture placed</span></div>) : (<div className="space-y-2">{config.furniture.map((item, idx) => { const isSelected = selectedFurnitureId === item.id; return (<div key={item.id} onClick={() => setSelectedFurnitureId(item.id)} className={`p-4 rounded-xl border transition-all cursor-pointer flex flex-col gap-3 ${isSelected ? 'bg-white/10 border-white' : 'bg-white/5 border-white/5 hover:border-white/10'}`}><div className="flex items-center justify-between w-full"><div className="flex items-center gap-3"><div className="w-8 h-8 bg-neutral-800 rounded-lg flex items-center justify-center text-white/40">{item.type === 'BENCH' ? <Sofa className="w-4 h-4" /> : <Square className="w-4 h-4" />}</div><div><p className="text-[10px] font-bold uppercase tracking-widest text-white/90">{item.type}</p><p className="text-[8px] text-white/30 uppercase tracking-tighter">Instance #{idx+1}</p></div></div><button onClick={(e) => { e.stopPropagation(); onFurnitureChange(prev => prev.filter(f => f.id !== item.id), true); }} className="p-2 text-white/40 hover:text-red-400 transition-colors"><Trash2 className="w-4 h-4" /></button></div>{isSelected && (<div className="w-full space-y-2 pt-2 border-t border-white/10" onClick={(e) => e.stopPropagation()}><div className="flex justify-between items-center text-[9px] uppercase tracking-widest font-bold text-white/40"><span>Orientation</span><span className="text-white font-mono">{Math.round((item.rotation * 180 / Math.PI) % 360)}°</span></div><input type="range" min={-Math.PI} max={Math.PI} step={Math.PI / 32} value={item.rotation} onChange={(e) => { const val = parseFloat(e.target.value); onFurnitureChange(prev => prev.map(f => f.id === item.id ? { ...f, rotation: val, isManualRotation: true } : f), false); }} onPointerUp={() => commitHistory()} className="w-full accent-white h-6" /></div>)}</div>); })}</div>)}</section></div>)}
          {editMode === 'NODES' && (<div className="space-y-8 animate-float-up"><section className="space-y-4"><div className="flex items-center justify-between"><h3 className="text-[9px] uppercase tracking-widest font-bold text-neutral-500">Lighting Mode</h3><Target className="w-3.5 h-3.5 text-neutral-800" /></div><div className="grid grid-cols-3 gap-3">{(Object.entries(THEMES) as [StudioTheme, any][]).map(([key, theme]) => (<button key={key} onClick={() => { onConfigValueChange('theme', key, true); onConfigValueChange('wallColor', theme.wall, false); onConfigValueChange('floorColor', theme.floor, false); }} className={`flex flex-col items-center gap-3 p-4 rounded-2xl border transition-all ${config.theme === key ? 'border-white bg-white/10 text-white' : 'border-white/5 bg-neutral-900/50 text-neutral-500 hover:border-white/20'}`}>{React.createElement(theme.icon, { className: `w-5 h-5 ${config.theme === key ? 'text-white' : ''}` })}<span className="text-[9px] uppercase tracking-wider font-bold">{theme.label}</span></button>))}</div></section><section className="space-y-6"><div className="space-y-3"><div className="flex justify-between items-baseline"><span className="text-[9px] uppercase tracking-widest font-bold text-neutral-500">Architecture Height</span><span className="text-sm font-serif italic text-white">{config.wallHeight.toFixed(1)}m</span></div><input type="range" min="3" max="8" step="0.1" value={config.wallHeight} onChange={(e) => onConfigValueChange('wallHeight', parseFloat(e.target.value), false)} onPointerUp={() => commitHistory()} className="w-full accent-white h-8" /></div><div className="space-y-3"><div className="flex justify-between items-baseline"><span className="text-[9px] uppercase tracking-widest font-bold text-neutral-500">Art Clearance</span><span className="text-sm font-serif italic text-white">{config.artMargin}cm</span></div><input type="range" min="20" max="220" step="5" value={config.artMargin} onChange={(e) => onConfigValueChange('artMargin', parseInt(e.target.value), false)} onPointerUp={() => commitHistory()} className="w-full accent-white h-8" /></div></section></div>)}
          <section className="mt-auto space-y-6 pb-10">
            <div className="flex items-center justify-between"><div className="flex items-center gap-2"><Archive className="w-4 h-4 text-neutral-500" /><h3 className="text-[10px] uppercase tracking-widest font-bold text-neutral-500">Tour Archive</h3></div><div className="flex items-center gap-3"><button onClick={() => importInputRef.current?.click()} className="p-1.5 text-neutral-600 hover:text-white transition-colors"><FileUp className="w-4 h-4" /></button><button onClick={() => handleExportRegistry()} className="p-1.5 text-neutral-500 hover:text-white transition-colors"><Library className="w-4 h-4" /></button><button onClick={() => setIsSaving(true)} className="p-1.5 text-neutral-400 hover:text-white transition-colors"><Save className="w-4 h-4" /></button></div><input type="file" ref={importInputRef} accept=".json" onChange={handleImportConfig} className="hidden" /></div>
            {isSaving && (<div className="flex gap-2 animate-in fade-in"><input type="text" placeholder="Tour Name" value={projectName} autoFocus onChange={(e) => setProjectName(e.target.value)} className="flex-1 bg-neutral-900 border border-white/10 rounded-lg px-4 py-2 text-sm text-white" /><button onClick={() => { if(projectName.trim()){ onSaveProject(projectName); setProjectName(''); setIsSaving(false); } }} className="px-4 py-2 bg-white text-black text-[9px] uppercase font-black rounded-lg">Archive</button></div>)}
            <div className="space-y-2 max-h-64 overflow-y-auto custom-scrollbar pr-2">{savedProjects.map(p => (<div key={p.id} className="group relative p-4 rounded-2xl border transition-all bg-neutral-900/50 border-white/5 hover:border-white/20"><div className="flex flex-col gap-1 cursor-pointer" onClick={() => onLoadProject(p)}><span className="text-xs font-bold text-neutral-200">{p.name}</span><span className="text-[8px] text-neutral-600 uppercase tracking-tighter">{new Date(p.updatedAt).toLocaleDateString()}</span></div><div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity"><button onClick={(e) => { e.stopPropagation(); handleExportProject(p); }} className="p-2 text-neutral-500 hover:text-white"><Download className="w-4 h-4" /></button><button onClick={(e) => { e.stopPropagation(); onDeleteProject(p.id); }} className="p-2 text-neutral-500 hover:text-red-400"><Trash2 className="w-4 h-4" /></button></div></div>))}</div>
          </section>
        </div>
      </div>
    </div>
  );
};

export default StudioEditor;
