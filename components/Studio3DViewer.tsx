import React, { forwardRef, Suspense, useEffect, useMemo, useRef, useState, useImperativeHandle } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, useTexture, MeshReflectorMaterial } from '@react-three/drei';
import * as ThreeLib from 'three';
import { ArtPiece, StudioConfig, StudioTheme, Vector2, Furniture, FurnitureType } from '../types';
import { CheckCircle2, Loader2, Zap, Map, Edit3, MousePointer2, Keyboard, X, Info, Settings2, LogOut } from 'lucide-react';

const Group = 'group' as any;
const Mesh = 'mesh' as any;
const BoxGeometry = 'boxGeometry' as any;
const MeshStandardMaterial = 'meshStandardMaterial' as any;
const PlaneGeometry = 'planeGeometry' as any;
const MeshBasicMaterial = 'meshBasicMaterial' as any;
const Object3D = 'object3D' as any;
const CylinderGeometry = 'cylinderGeometry' as any;
const CircleGeometry = 'circleGeometry' as any;
const SpotLight = 'spotLight' as any;
const PointLight = 'pointLight' as any;
const ShapeGeometry = 'shapeGeometry' as any;
const Color = 'color' as any;
const AmbientLight = 'ambientLight' as any;

const SCALE = 0.05;
const PLAYER_RADIUS = 0.45;

const JOYSTICK_SAFE_X = 110; 
const JOYSTICK_SAFE_Y = 110; 
const JOYSTICK_ACTIVATION_RADIUS = 100; 
const JOYSTICK_MAX_DIST = 50; 

const SENSITIVITY_MOUSE = 0.0014; 
const SENSITIVITY_DRAG = 0.0052; 
const LOOK_SMOOTHING = 5.0;      
const MOVE_SMOOTHING = 5.5;      
const MOVE_SPEED = 2.8;          
const JOYSTICK_TURN_SPEED = 1.5; 
const PITCH_LIMIT = 0.95;        

const THEME_TO_PRESET: Record<StudioTheme, any> = {
  BRIGHT: 'studio',
  MEDIUM: 'city',
  DARK: 'city',
};

const getDistToSegment = (px: number, py: number, x1: number, y1: number, x2: number, y2: number) => {
  const lineDx = x2 - x1;
  const lineDy = y2 - y1;
  const lineLenSq = lineDx * lineDx + lineDy * lineDy;
  if (lineLenSq === 0) return Math.sqrt((px - x1) ** 2 + (py - y1) ** 2);
  let t = ((px - x1) * lineDx + (py - y1) * lineDy) / lineLenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.sqrt((px - (x1 + t * lineDx)) ** 2 + (py - (y1 + t * lineDy)) ** 2);
};

const checkCollision = (px: number, pz: number, nodes: Vector2[], radius: number) => {
  if (!nodes || nodes.length < 3) return true;
  const gx = px / SCALE;
  const gy = pz / SCALE;
  let inside = false;
  for (let i = 0, j = nodes.length - 1; i < nodes.length; j = i++) {
    const xi = nodes[i].x, yi = nodes[i].y;
    const xj = nodes[j].x, yj = nodes[j].y;
    const intersect = ((yi > gy) !== (yj > gy)) && (gx < (xj - xi) * (gy - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  if (!inside) return false;
  for (let i = 0, j = nodes.length - 1; i < nodes.length; j = i++) {
    const ni = nodes[i];
    const nj = nodes[j];
    const x1 = ni.x * SCALE;
    const y1 = ni.y * SCALE;
    const x2 = nj.x * SCALE;
    const y2 = nj.y * SCALE;
    if (getDistToSegment(px, pz, x1, y1, x2, y2) < radius) return false;
  }
  return true;
};

const Wall: React.FC<{ p1: Vector2; p2: Vector2; height: number; art: ArtPiece[]; color: string; margin: number; nodes: Vector2[] }> = ({ p1, p2, height, art, color, margin, nodes }) => {
  if (!p1 || !p2) return null;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const length = Math.sqrt(dx * dx + dy * dy);
  if (length < 0.001) return null;
  const angle = Math.atan2(dy, dx);
  const center = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  const worldLength = length * SCALE;
  const worldHeight = height || 4.8;
  return (
    <Group position={[center.x * SCALE, worldHeight / 2, center.y * SCALE]} rotation={[0, -angle, 0]}>
      <Mesh receiveShadow>
        <PlaneGeometry args={[worldLength, worldHeight]} />
        <MeshStandardMaterial color={color || '#fff'} roughness={0.7} metalness={0.1} side={ThreeLib.FrontSide} />
      </Mesh>
      {art.map((piece) => (
        <Suspense key={piece.id} fallback={null}>
          <ArtPlane piece={piece} wallLength={worldLength} wallHeight={worldHeight} margin={margin} side={1} />
        </Suspense>
      ))}
    </Group>
  );
};

const ArtPlane: React.FC<{ piece: ArtPiece; wallLength: number; wallHeight: number; margin: number; side: number }> = ({ piece, wallLength, wallHeight, margin, side }) => {
  const texture = useTexture(piece.url || 'https://picsum.photos/200');
  const aspectRatio = useMemo(() => {
    const img = texture?.image as any;
    if (img && img.width && img.height) return img.width / img.height;
    return piece.aspectRatio || 1;
  }, [texture, piece.aspectRatio]);
  useEffect(() => { if (texture) { texture.colorSpace = ThreeLib.SRGBColorSpace; texture.needsUpdate = true; } }, [texture]);
  const marginInMeters = (margin || 80) / 100;
  const maxAvailableHeight = Math.max(0.1, wallHeight - (2 * marginInMeters));
  let artHeight = maxAvailableHeight;
  let artWidth = artHeight * aspectRatio;
  const maxWidth = Math.max(0.1, wallLength - 0.4);
  if (artWidth > maxWidth) {
    artWidth = maxWidth;
    artHeight = artWidth / aspectRatio;
  }
  const wallPos = piece.wallPosition ?? 0.5;
  const offsetAlongWall = (wallPos - 0.5) * wallLength;
  const artDepth = 0.12; 
  const wallThickness = 0.0; 
  const zOffset = side * ((wallThickness / 2) + (artDepth / 2) + 0.01);
  return (
    <Group position={[offsetAlongWall, 0, zOffset]} rotation={[0, side === -1 ? Math.PI : 0, 0]}>
      <Mesh castShadow>
        <BoxGeometry args={[artWidth + 0.03, artHeight + 0.03, artDepth]} />
        <MeshStandardMaterial color="#0a0a0a" metalness={0.4} roughness={0.6} />
      </Mesh>
      <Mesh position={[0, 0, (artDepth / 2) + 0.001]}>
        <PlaneGeometry args={[artWidth, artHeight]} />
        <MeshBasicMaterial map={texture} side={ThreeLib.FrontSide} toneMapped={false} />
      </Mesh>
    </Group>
  );
};

const LowPolyJug: React.FC<{ position: [number, number, number] }> = ({ position }) => (
  <Group position={position}>
    <Mesh position={[0, 0.22, 0]} castShadow>
      <CylinderGeometry args={[0.18, 0.12, 0.45, 6]} />
      <MeshStandardMaterial color="#d1d1d1" roughness={0.8} metalness={0.0} />
    </Mesh>
    <Mesh position={[0, 0.5, 0]} castShadow>
      <CylinderGeometry args={[0.08, 0.18, 0.12, 6]} />
      <MeshStandardMaterial color="#d1d1d1" roughness={0.8} metalness={0.0} />
    </Mesh>
    <Mesh position={[0, 0.58, 0]} castShadow>
      <CylinderGeometry args={[0.12, 0.08, 0.05, 6]} />
      <MeshStandardMaterial color="#d1d1d1" roughness={0.8} metalness={0.0} />
    </Mesh>
    <Mesh position={[0.2, 0.35, 0]} rotation={[0, 0, Math.PI / 12]} castShadow>
      <BoxGeometry args={[0.04, 0.35, 0.06]} />
      <MeshStandardMaterial color="#d1d1d1" roughness={0.8} metalness={0.0} />
    </Mesh>
    <Mesh position={[0.1, 0.52, 0]} rotation={[0, 0, -Math.PI / 3]} castShadow>
      <BoxGeometry args={[0.04, 0.15, 0.06]} />
      <MeshStandardMaterial color="#d1d1d1" roughness={0.8} metalness={0.0} />
    </Mesh>
  </Group>
);

const LowPolyBowl: React.FC<{ position: [number, number, number] }> = ({ position }) => (
  <Group position={position}>
    <Mesh position={[0, 0.08, 0]} castShadow>
      <CylinderGeometry args={[0.25, 0.15, 0.16, 8]} />
      <MeshStandardMaterial color="#bdbdbd" roughness={0.7} metalness={0.1} />
    </Mesh>
    <Mesh position={[0, 0.17, 0]} castShadow>
      <CylinderGeometry args={[0.28, 0.25, 0.04, 8]} />
      <MeshStandardMaterial color="#bdbdbd" roughness={0.7} metalness={0.1} />
    </Mesh>
  </Group>
);

const LowPolySculpture: React.FC<{ position: [number, number, number] }> = ({ position }) => (
  <Group position={position}>
    <Mesh position={[0, 0.2, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
      <CylinderGeometry args={[0.08, 0.08, 0.4, 4]} />
      <MeshStandardMaterial color="#e0e0e0" roughness={0.9} metalness={0.0} />
    </Mesh>
    <Mesh position={[0, 0.45, 0]} rotation={[Math.PI / 6, 0, Math.PI / 6]} castShadow>
      <BoxGeometry args={[0.15, 0.15, 0.15]} />
      <MeshStandardMaterial color="#d4d4d4" roughness={0.6} metalness={0.2} />
    </Mesh>
  </Group>
);

const FurnitureMesh: React.FC<{ item: Furniture; wallColor?: string; plinthIndex?: number }> = ({ item, wallColor, plinthIndex = 0 }) => {
  const isBench = item.type === 'BENCH';
  const isPlinth = item.type === 'PLINTH';
  const width = isBench ? 2.4 : 0.6;
  const height = isBench ? 0.45 : 1.1;
  const depth = isBench ? 0.8 : 0.6;
  const color = wallColor || '#ffffff';

  const renderPlinthDesign = () => {
    const designs = [
      <LowPolyJug position={[0, height / 2, 0]} />,
      <LowPolyBowl position={[0, height / 2, 0]} />,
      <LowPolySculpture position={[0, height / 2, 0]} />
    ];
    return designs[plinthIndex % designs.length];
  };

  return (
    <Group position={[item.position.x * SCALE, height / 2, item.position.y * SCALE]} rotation={[0, -item.rotation, 0]}>
      <Mesh castShadow receiveShadow>
        <BoxGeometry args={[width, height, depth]} />
        <MeshStandardMaterial color={color} roughness={1.0} metalness={0.0} />
      </Mesh>
      {isBench && (
        <Mesh position={[0, -height / 2 + 0.05, 0]}>
          <BoxGeometry args={[width + 0.1, 0.1, depth + 0.1]} />
          <MeshStandardMaterial color={color} roughness={1.0} metalness={0.0} />
        </Mesh>
      )}
      {isPlinth && renderPlinthDesign()}
    </Group>
  );
};

const CeilingLight: React.FC<{ position: [number, number, number], targetPosition: [number, number, number], color: string }> = ({ position, targetPosition, color }) => {
  const spotLightRef = useRef<ThreeLib.SpotLight>(null);
  const targetRef = useRef<ThreeLib.Object3D>(null);
  useEffect(() => { if (spotLightRef.current && targetRef.current) spotLightRef.current.target = targetRef.current; }, []);
  const lookAtTarget = useMemo(() => {
    const dummy = new ThreeLib.Object3D();
    dummy.position.set(position[0], position[1], position[2]);
    dummy.lookAt(targetPosition[0], targetPosition[1], targetPosition[2]);
    return dummy.quaternion;
  }, [position, targetPosition]);
  return (
    <Group position={position}>
      <Object3D ref={targetRef} position={[targetPosition[0] - position[0], targetPosition[1] - position[1], targetPosition[2] - position[2]]} />
      <Group quaternion={lookAtTarget}>
        <Mesh rotation={[Math.PI / 2, 0, 0]}>
          <CylinderGeometry args={[0.05, 0.05, 0.12, 16]} />
          <MeshStandardMaterial color={color || '#fff'} metalness={0.2} roughness={0.5} />
        </Mesh>
        <Mesh position={[0, 0, 0.061]}>
          <CircleGeometry args={[0.04, 16]} />
          <MeshStandardMaterial emissive="#fffaf0" emissiveIntensity={15} color="#fff" toneMapped={false} />
        </Mesh>
      </Group>
      <SpotLight ref={spotLightRef} intensity={120} distance={25} angle={Math.PI / 6} penumbra={0.8} color="#fffaf0" decay={2.0} castShadow={false} />
    </Group>
  );
};

const Floor: React.FC<{ shape: ThreeLib.Shape; color: string; isVoid: boolean }> = ({ shape, color, isVoid }) => (
  <Mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
    <ShapeGeometry args={[shape]} />
    <MeshReflectorMaterial
      blur={[300, 100]}
      resolution={1024} 
      mixBlur={1}
      mixStrength={isVoid ? 1.0 : 0.8} 
      roughness={isVoid ? 0.88 : 0.9} 
      depthScale={1}
      depthToBlurRatioBias={0.25}
      minDepthThreshold={0}
      maxDepthThreshold={1.4}
      color={color || '#eee'}
      metalness={isVoid ? 0.08 : 0.05} 
      mirror={isVoid ? 0.65 : 0.45} 
      side={ThreeLib.FrontSide}
    />
  </Mesh>
);

const Scene: React.FC<StudioConfig & { onReady?: () => void }> = (config) => {
  const isReadyCalled = useRef(false);
  useEffect(() => { 
    if (!isReadyCalled.current && config.nodes && config.nodes.length >= 3) {
      const timer = setTimeout(() => { config.onReady?.(); isReadyCalled.current = true; }, 400); 
      return () => clearTimeout(timer);
    }
  }, [config.onReady, config.nodes]);
  const walls = useMemo(() => {
    if (!config.nodes || config.nodes.length < 3) return null;
    return config.nodes.map((n, i) => {
      const next = config.nodes[(i + 1) % config.nodes.length];
      return <Wall key={i} p1={n} p2={next} height={config.wallHeight || 4.8} art={(config.artPieces || []).filter(a => a.wallIndex === i)} color={config.wallColor || '#fff'} margin={config.artMargin || 80} nodes={config.nodes} />;
    });
  }, [config.nodes, config.wallHeight, config.artPieces, config.wallColor, config.artMargin]);
  const shape = useMemo(() => {
    const s = new ThreeLib.Shape();
    if (config.nodes && config.nodes.length >= 3) {
      const first = config.nodes[0];
      if (first) s.moveTo(first.x * SCALE, -first.y * SCALE);
      for (let i = 1; i < config.nodes.length; i++) {
        const n = config.nodes[i];
        if (n) s.lineTo(n.x * SCALE, -n.y * SCALE);
      }
      s.closePath();
    }
    return s;
  }, [config.nodes]);

  const plinthFurniture = useMemo(() => {
    return (config.furniture || []).filter(f => f.type === 'PLINTH');
  }, [config.furniture]);

  const ceilingLights = useMemo(() => {
    if (!config.nodes || config.nodes.length < 3) return null;
    return (config.artPieces || []).map(art => {
      const p1 = config.nodes[art.wallIndex];
      const p2 = config.nodes[(art.wallIndex + 1) % config.nodes.length];
      if (!p1 || !p2) return null;
      const dx = (p2.x - p1.x);
      const dy = (p2.y - p1.y);
      const length = Math.sqrt(dx*dx + dy*dy);
      if (length < 0.001) return null;
      const wx = (p1.x + (art.wallPosition || 0.5) * dx) * SCALE;
      const wz = (p1.y + (art.wallPosition || 0.5) * dy) * SCALE;
      const normalX = -dy / length;
      const normalY = dx / length;
      const lx = wx + normalX * 1.6;
      const lz = wz + normalY * 1.6;
      return <CeilingLight key={art.id} position={[lx, (config.wallHeight || 4.8) - 0.1, lz]} targetPosition={[wx, (config.wallHeight || 4.8) / 1.7, wz]} color={config.wallColor || '#fff'} />;
    });
  }, [config.artPieces, config.nodes, config.wallHeight, config.wallColor]);
  
  const isVoid = config.theme === 'DARK';
  const envPreset = (config.theme && THEME_TO_PRESET[config.theme]) || 'studio';
  const ambientIntensity = isVoid ? 0.35 : 0.5; 
  const envIntensity = isVoid ? 0.18 : 0.2; 

  return (
    <>
      <Color attach="background" args={['#000000']} />
      <AmbientLight intensity={ambientIntensity} />
      <Floor shape={shape} color={config.floorColor || '#eee'} isVoid={isVoid} />
      <Mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, config.wallHeight || 4.8, 0]}>
        <ShapeGeometry args={[shape]} />
        <MeshStandardMaterial color={isVoid ? "#1a1a1a" : "#ffffff"} roughness={0.9} side={ThreeLib.DoubleSide} />
      </Mesh>
      {walls}
      {ceilingLights}
      {config.furniture && config.furniture.map(item => {
        const pIndex = item.type === 'PLINTH' ? plinthFurniture.findIndex(pf => pf.id === item.id) : -1;
        return (
          <FurnitureMesh 
            key={item.id} 
            item={item} 
            wallColor={config.wallColor} 
            plinthIndex={pIndex} 
          />
        );
      })}
      <ContactShadows position={[0, 0.01, 0]} opacity={isVoid ? 0.6 : 0.4} scale={100} blur={2.5} far={15} resolution={1024} color="#000" />
      <Environment preset={envPreset} environmentIntensity={envIntensity} />
    </>
  );
};

interface TouchJoystick {
  active: boolean;
  pointerId: number | null;
  startPos: { x: number, y: number };
  currentPos: { x: number, y: number };
}

interface LookState {
  active: boolean;
  pointerId: number | null;
  prevX: number;
  prevY: number;
}

interface PlayerControlsProps {
  config: StudioConfig;
  onLockChange: (locked: boolean) => void;
  onJoystickState: (joystick: TouchJoystick) => void;
  isExhibitionActive: boolean;
  onExit: () => void;
  joystickRef: React.RefObject<HTMLDivElement | null>;
  isMobileMode: boolean;
}

const PlayerControls = forwardRef<{ lock: () => void }, PlayerControlsProps>(({ config, onLockChange, onJoystickState, isExhibitionActive, onExit, joystickRef, isMobileMode }, ref) => {
  const { camera, gl } = useThree();
  const isMounted = useRef(true);
  const yaw = useRef(0);
  const pitch = useRef(0); // Defaulting to completely horizontal (0 instead of -0.3)
  const targetYaw = useRef(0);
  const targetPitch = useRef(0); // Defaulting to completely horizontal
  const move = useRef({ forward: false, backward: false, left: false, right: false, isWalkingByClick: false });
  const velocity = useRef(new ThreeLib.Vector3(0, 0, 0));
  
  const touchJoystick = useRef<TouchJoystick>({ active: false, pointerId: null, startPos: { x: 0, y: 0 }, currentPos: { x: 0, y: 0 } });
  const lookTouch = useRef<LookState>({ active: false, pointerId: null, prevX: 0, prevY: 0 });

  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);

  useEffect(() => {
    if (!config.spawnPoint) return;
    const spawnX = (config.spawnPoint.x ?? 400) * SCALE;
    const spawnZ = (config.spawnPoint.y ?? 300) * SCALE;
    const startYaw = (config.spawnRotation ?? 0) + Math.PI / 2;
    camera.position.set(spawnX, 1.7, spawnZ);
    yaw.current = targetYaw.current = startYaw;
    pitch.current = targetPitch.current = 0; // Defaulting to completely horizontal on spawn
    camera.quaternion.setFromEuler(new ThreeLib.Euler(pitch.current, yaw.current, 0, 'YXZ'));
  }, [camera, config.spawnPoint, config.spawnRotation]);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== gl.domElement) return;
      targetYaw.current -= e.movementX * SENSITIVITY_MOUSE;
      targetPitch.current -= e.movementY * SENSITIVITY_MOUSE;
      targetPitch.current = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, targetPitch.current));
    };
    
    const onPointerLockChange = () => {
      const isLocked = document.pointerLockElement === gl.domElement;
      onLockChange(isLocked);
      // Only auto-exit on unlock if we're not in a touch-friendly "mobile mode"
      if (!isLocked && isExhibitionActive && !isMobileMode) {
        onExit();
      }
    };

    const isInputFocused = () => document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;
    
    const onKeyDown = (e: KeyboardEvent) => { 
      if (!isExhibitionActive) return;
      if (isInputFocused()) return;
      const k = e.key.toLowerCase(); 
      if (k === 'escape') {
        onExit();
        return;
      }
      if (k === 'w') move.current.forward = true; 
      if (k === 's') move.current.backward = true; 
      if (k === 'a') move.current.left = true; 
      if (k === 'd') move.current.right = true; 
    };
    const onKeyUp = (e: KeyboardEvent) => { 
      const k = e.key.toLowerCase(); 
      if (k === 'w') move.current.forward = false; 
      if (k === 's') move.current.backward = false; 
      if (k === 'a') move.current.left = false; 
      if (k === 'd') move.current.right = false; 
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!isExhibitionActive) return;
      
      let centerX = JOYSTICK_SAFE_X;
      let centerY = window.innerHeight - JOYSTICK_SAFE_Y;

      if (joystickRef.current) {
        const rect = joystickRef.current.getBoundingClientRect();
        centerX = rect.left + rect.width / 2;
        centerY = rect.top + rect.height / 2;
      }
      
      const distToJoystick = Math.hypot(e.clientX - centerX, e.clientY - centerY);
      const isBottomLeftQuadrant = e.clientX < window.innerWidth / 2 && e.clientY > window.innerHeight / 2;
      
      // Attempt joystick activation
      if ((isMobileMode || e.pointerType === 'touch') && isBottomLeftQuadrant && distToJoystick < JOYSTICK_ACTIVATION_RADIUS) { 
        if (!touchJoystick.current.active) {
          touchJoystick.current = { 
            active: true, 
            pointerId: e.pointerId,
            startPos: { x: centerX, y: centerY }, 
            currentPos: { x: e.clientX, y: e.clientY } 
          };
          onJoystickState({ ...touchJoystick.current });
        }
      } else {
        // Look logic for other pointer types or positions
        if (!lookTouch.current.active) {
          lookTouch.current = { 
            active: true, 
            pointerId: e.pointerId,
            prevX: e.clientX, 
            prevY: e.clientY 
          };
        }
        
        // Mouse walking logic (desktop specific usually)
        if (e.pointerType === 'mouse' && !isMobileMode) {
           move.current.isWalkingByClick = true;
           if (document.pointerLockElement !== gl.domElement) {
              gl.domElement.requestPointerLock();
           }
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      // Update joystick if this is the active pointer
      if (touchJoystick.current.active && touchJoystick.current.pointerId === e.pointerId) { 
        touchJoystick.current.currentPos = { x: e.clientX, y: e.clientY }; 
        onJoystickState({ ...touchJoystick.current }); 
      }
      
      // Update look if this is the active look pointer and not pointer locked
      if (lookTouch.current.active && lookTouch.current.pointerId === e.pointerId && document.pointerLockElement !== gl.domElement) {
        const dx = e.clientX - lookTouch.current.prevX;
        const dy = e.clientY - lookTouch.current.prevY;
        targetYaw.current -= dx * SENSITIVITY_DRAG;
        targetPitch.current = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, targetPitch.current - dy * SENSITIVITY_DRAG));
        lookTouch.current.prevX = e.clientX;
        lookTouch.current.prevY = e.clientY;
      }
    };

    const onPointerUp = (e: PointerEvent) => { 
      if (touchJoystick.current.pointerId === e.pointerId) {
        touchJoystick.current.active = false; 
        touchJoystick.current.pointerId = null;
        onJoystickState({ ...touchJoystick.current }); 
      }
      if (lookTouch.current.pointerId === e.pointerId) {
        lookTouch.current.active = false; 
        lookTouch.current.pointerId = null;
      }
      if (e.pointerType === 'mouse') {
        move.current.isWalkingByClick = false; 
      }
    };

    window.addEventListener('keydown', onKeyDown); 
    window.addEventListener('keyup', onKeyUp);
    gl.domElement.addEventListener('pointerdown', onPointerDown); 
    window.addEventListener('pointermove', onPointerMove); 
    window.addEventListener('pointerup', onPointerUp); 
    window.addEventListener('pointercancel', onPointerUp);
    document.addEventListener('mousemove', onMouseMove); 
    document.addEventListener('pointerlockchange', onPointerLockChange);
    return () => { 
      window.removeEventListener('keydown', onKeyDown); 
      window.removeEventListener('keyup', onKeyUp);
      gl.domElement.removeEventListener('pointerdown', onPointerDown); 
      window.removeEventListener('pointermove', onPointerMove); 
      window.removeEventListener('pointerup', onPointerUp); 
      window.removeEventListener('pointercancel', onPointerUp);
      document.removeEventListener('mousemove', onMouseMove); 
      document.removeEventListener('pointerlockchange', onPointerLockChange);
    };
  }, [gl, onLockChange, onJoystickState, isExhibitionActive, onExit, joystickRef, isMobileMode]);

  useImperativeHandle(ref, () => ({
    lock: () => { if (!isMounted.current) return; gl.domElement.requestPointerLock(); }
  }), [gl]);

  useFrame((state, delta) => {
    if (!isExhibitionActive) return;
    const t = Math.min(1, delta * LOOK_SMOOTHING);
    yaw.current = ThreeLib.MathUtils.lerp(yaw.current, targetYaw.current, t);
    pitch.current = ThreeLib.MathUtils.lerp(pitch.current, targetPitch.current, t);
    camera.quaternion.setFromEuler(new ThreeLib.Euler(pitch.current, yaw.current, 0, 'YXZ'));
    
    const inputDirection = new ThreeLib.Vector3();
    if (touchJoystick.current.active) {
      const dx = touchJoystick.current.currentPos.x - touchJoystick.current.startPos.x;
      const dy = touchJoystick.current.currentPos.y - touchJoystick.current.startPos.y;
      const dist = Math.hypot(dx, dy);
      const strength = Math.min(1, dist / JOYSTICK_MAX_DIST);
      const angle = Math.atan2(dy, dx);
      targetYaw.current -= Math.cos(angle) * strength * delta * JOYSTICK_TURN_SPEED;
      inputDirection.set(0, 0, Math.sin(angle) * strength); 
    } else {
      const forwardInput = (Number(move.current.forward) || Number(move.current.isWalkingByClick));
      inputDirection.set(Number(move.current.right) - Number(move.current.left), 0, Number(move.current.backward) - forwardInput).normalize();
    }
    
    const worldTargetDir = inputDirection.clone().applyQuaternion(camera.quaternion);
    worldTargetDir.y = 0;
    worldTargetDir.normalize().multiplyScalar(MOVE_SPEED);
    velocity.current.lerp(worldTargetDir, delta * MOVE_SMOOTHING);
    
    if (velocity.current.lengthSq() > 0.0001) {
      const displacement = velocity.current.clone().multiplyScalar(delta);
      const nextX = camera.position.x + displacement.x;
      const nextZ = camera.position.z + displacement.z;
      if (checkCollision(nextX, camera.position.z, config.nodes, PLAYER_RADIUS)) { 
        camera.position.x = nextX; 
      }
      if (checkCollision(camera.position.x, nextZ, config.nodes, PLAYER_RADIUS)) { 
        camera.position.z = nextZ; 
      }
    }
    camera.position.y = 1.7; 
  });
  return null;
});

interface Props {
  config: StudioConfig;
  isPublicView: boolean;
  onShare: () => void;
  onExitPublic: () => void;
  onReturnToDesign: () => void;
  onSaveAndEnter: (name: string) => void;
  onLockStateChange?: (locked: boolean) => void;
}

const Studio3DViewer: React.FC<Props> = ({ config, isPublicView, onShare, onExitPublic, onReturnToDesign, onSaveAndEnter, onLockStateChange }) => {
  const [isExhibitionActive, setIsExhibitionActive] = useState(false);
  const [isPointerLocked, setIsPointerLocked] = useState(false);
  const [isSceneReady, setIsSceneReady] = useState(false);
  const [loadedImagesCount, setLoadedImagesCount] = useState(0);
  const [imagesToLoad, setImagesToLoad] = useState(config.artPieces.length);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [isMobileSize, setIsMobileSize] = useState(window.innerWidth < 768);
  const [exhibitionName, setExhibitionName] = useState(config.title || "Untitled");
  const [joystick, setJoystick] = useState<TouchJoystick>({ active: false, pointerId: null, startPos: { x: 0, y: 0 }, currentPos: { x: 0, y: 0 } });
  
  const playerControlsRef = useRef<{ lock: () => void }>(null);
  const joystickContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const imagesLoaded = imagesToLoad === 0 || loadedImagesCount === imagesToLoad;
  const isFullyReady = isSceneReady && imagesLoaded;
  const isTitleProvided = exhibitionName.trim().length > 0;

  // Unified mode for mobile-like interface (size-based OR input-based)
  const isMobileMode = isMobileSize || isTouchDevice;

  useEffect(() => { onLockStateChange?.(isPointerLocked); }, [isPointerLocked, onLockStateChange]);

  useEffect(() => {
    const handleResize = () => {
      setIsMobileSize(window.innerWidth < 768);
      setIsTouchDevice(('ontouchstart' in window) || (navigator.maxTouchPoints > 0));
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    
    const handlePointerDown = (e: PointerEvent) => { 
      if (e.pointerType === 'touch') setIsTouchDevice(true); 
      if (e.pointerType === 'mouse') setIsTouchDevice(false); 
    };
    window.addEventListener('pointerdown', handlePointerDown);
    
    setImagesToLoad(config.artPieces.length);
    setLoadedImagesCount(0);
    config.artPieces.forEach((art) => {
      const img = new Image(); img.src = art.url;
      img.onload = img.onerror = () => setLoadedImagesCount(prev => prev + 1);
    });
    
    return () => { 
      window.removeEventListener('pointerdown', handlePointerDown); 
      window.removeEventListener('resize', handleResize); 
    };
  }, [config.artPieces]);

  useEffect(() => {
    if (!isExhibitionActive && inputRef.current && !isMobileMode) {
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 150); 
      return () => clearTimeout(timer);
    }
  }, [isExhibitionActive, isMobileMode]);

  const handleEnter = (e: React.PointerEvent) => {
    e.preventDefault();
    if (!isTitleProvided) return;
    if (inputRef.current) inputRef.current.blur();
    onSaveAndEnter(exhibitionName.trim());
    setIsExhibitionActive(true);
    // Don't auto-lock if in mobile mode to allow interacting with the joystick via mouse/touch
    if (!isMobileMode && playerControlsRef.current && isFullyReady) {
      playerControlsRef.current.lock();
    }
  };

  const handleExit = () => {
    // Navigate back to either public home or design view immediately on exit
    if (isPublicView) {
      onExitPublic();
    } else {
      onReturnToDesign();
    }
    
    setIsExhibitionActive(false);
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
  };

  const knobOffset = useMemo(() => {
    if (!joystick.active) return { x: 0, y: 0 };
    const dx = joystick.currentPos.x - joystick.startPos.x;
    const dy = joystick.currentPos.y - joystick.startPos.y;
    const dist = Math.min(Math.hypot(dx, dy), JOYSTICK_MAX_DIST);
    const angle = Math.atan2(dy, dx);
    return { x: Math.cos(angle) * dist, y: Math.sin(angle) * dist };
  }, [joystick]);

  return (
    <div className="w-full h-full relative bg-[#000000] touch-none flex flex-col overflow-hidden">
      <div className="flex-1 relative overflow-hidden">
        <Canvas shadows={true} camera={{ fov: 60, position: [0, 1.7, 0] }} gl={{ antialias: true, toneMapping: ThreeLib.ACESFilmicToneMapping }} className="touch-none" style={{ background: '#000' }}>
          <PlayerControls 
            ref={playerControlsRef} 
            config={config} 
            onLockChange={setIsPointerLocked} 
            onJoystickState={setJoystick} 
            isExhibitionActive={isExhibitionActive} 
            onExit={handleExit} 
            joystickRef={joystickContainerRef}
            isMobileMode={isMobileMode}
          />
          <Suspense fallback={null}><Scene {...config} onReady={() => setIsSceneReady(true)} /></Suspense>
        </Canvas>

        {isExhibitionActive && isMobileMode && (
          <button 
            onClick={handleExit}
            className="absolute top-20 right-6 z-[120] w-10 h-10 bg-black/40 backdrop-blur-xl border border-white/20 rounded-full text-white/60 active:text-white active:bg-white/30 transition-all pointer-events-auto flex items-center justify-center"
            aria-label="Exit Exhibition"
          >
            <X className="w-5 h-5" />
          </button>
        )}

        <div className={`absolute top-[calc(3.5rem+env(safe-area-inset-top,0px))] md:top-24 left-6 md:left-12 z-[80] flex flex-col items-start pointer-events-none transition-all duration-700 drop-shadow-[0_10px_40px_rgba(0,0,0,1)] max-w-[70vw] ${isTitleProvided && isExhibitionActive ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-4'}`}>
          <p className="text-2xl md:text-5xl lg:text-6xl font-serif italic text-white/95 truncate text-left drop-shadow-2xl">{exhibitionName || config.title || "Untitled"}</p>
          <div className="h-[1.5px] w-16 md:w-32 bg-white/30 mt-2 md:mt-3 self-start shadow-lg" />
        </div>
        <div className={`absolute inset-0 z-[100] flex flex-col items-center justify-center bg-black/80 backdrop-blur-xl transition-all duration-700 ${isExhibitionActive ? 'opacity-0 pointer-events-none' : 'opacity-100 pointer-events-auto'}`}>
          <div className="text-center space-y-10 md:space-y-12 max-w-4xl w-full px-8 flex flex-col items-center animate-in fade-in zoom-in-95 duration-1000">
            <div className="space-y-4">
               <p className="text-[10px] uppercase tracking-[1em] text-white/60 font-black opacity-80">{isPublicView ? 'PRIVATE VIEWING' : 'VR MEDIA GALLERY'}</p>
               <h2 className={`font-serif text-white italic tracking-tighter transition-all duration-700 leading-none ${exhibitionName.length > 20 ? 'text-4xl md:text-6xl' : 'text-5xl md:text-9xl'}`}>{exhibitionName || config.title || "Unnamed Vision"}</h2>
            </div>
            <div className="w-full max-md:p-6 max-w-md bg-white/[0.03] p-8 md:p-10 rounded-[2.5rem] border border-white/5 backdrop-blur-3xl shadow-3xl flex flex-col gap-8">
              <div className="space-y-6">
                <div className="space-y-3 text-left">
                  <label className="text-[9px] uppercase tracking-[0.3em] text-white/40 font-bold flex items-center gap-2 px-1"><Edit3 className="w-3 h-3" /> Exhibition Signature</label>
                  <input ref={inputRef} type="text" autoFocus={!isPublicView && !isMobileMode} placeholder="e.g. Minimalist Echoes 2025" value={exhibitionName} onChange={(e) => setExhibitionName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && isFullyReady && isTitleProvided) handleEnter(e as any); }} className="w-full bg-white/5 border border-white/10 rounded-2xl px-5 py-4 text-white text-lg focus:outline-none focus:border-white/30 transition-all text-center placeholder:text-white/10" />
                </div>
                <div className="flex flex-col gap-4">
                  {[{ label: "Manifesting Space", done: isSceneReady }, { label: "Authenticating Art", done: imagesLoaded, status: imagesToLoad > 0 ? `${loadedImagesCount}/${imagesToLoad}` : null }].map((step, idx) => (
                    <div key={idx} className="flex items-center justify-between text-[9px] uppercase tracking-[0.2em] font-bold">
                      <span className={step.done ? 'text-white/60' : 'text-white/20'}>{step.label}</span>
                      <div className="flex items-center gap-3">
                        {step.status && !step.done && <span className="text-white/40 tabular-nums">{step.status}</span>}
                        {step.done ? <CheckCircle2 className="w-3 h-3 text-green-500" /> : <Loader2 className="w-3 h-3 animate-spin text-white/20" />}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-4">
                <div className="w-full relative group">
                  <div className={`absolute -inset-1 bg-gradient-to-r from-indigo-500 to-purple-600 rounded-lg blur opacity-25 group-hover:opacity-40 transition duration-1000 group-hover:duration-200 ${(!isFullyReady || !isTitleProvided) ? 'hidden' : ''}`}></div>
                  <button onPointerDown={handleEnter} disabled={!isFullyReady || !isTitleProvided} className="relative w-full flex items-center justify-center gap-4 px-8 py-5 bg-[#0a0a0a] border border-white/10 hover:border-white disabled:hover:border-white/10 disabled:opacity-50 transition-all duration-500 text-sm tracking-[0.3em] uppercase text-white font-bold rounded-lg">
                    Enter Exhibition <Zap className={`w-4 h-4 ${isFullyReady && isTitleProvided ? 'text-white/60' : 'text-white/10'}`} />
                  </button>
                </div>
                <button onClick={onReturnToDesign} className="w-full py-4 text-white/40 text-[9px] uppercase tracking-[0.4em] hover:text-white transition-all flex items-center justify-center gap-3 border border-white/10 rounded-xl bg-white/[0.02] hover:bg-white/[0.05]">
                  <Map className="w-3 h-3" /> Return to Design
                </button>
              </div>
            </div>
          </div>
        </div>
        {isExhibitionActive && isMobileMode && (
          <div ref={joystickContainerRef} className="absolute z-[100] transition-opacity duration-500 pointer-events-none touch-none" style={{ left: JOYSTICK_SAFE_X, bottom: JOYSTICK_SAFE_Y, width: 0, height: 0 }}>
            <div className={`absolute top-0 left-0 -translate-x-1/2 -translate-y-1/2 w-36 h-36 border-[4px] border-white/20 rounded-full bg-black/30 backdrop-blur-[8px] transition-transform duration-300 ${joystick.active ? 'scale-110 border-white/40' : 'scale-100'}`} />
            <div className="absolute top-0 left-0 w-16 h-16 bg-white rounded-full border-2 border-white shadow-2xl" style={{ transform: `translate(calc(-50% + ${knobOffset.x}px), calc(-50% + ${knobOffset.y}px))` }} />
          </div>
        )}
      </div>
      <footer className="hidden md:flex relative z-[110] bg-black border-t border-white/10 px-3 md:px-6 transition-all duration-500 items-center justify-center h-[52px] md:h-[72px] translate-y-0 opacity-100 pb-[env(safe-area-inset-bottom,0px)]">
        <div className="flex items-center gap-4 md:gap-10 animate-in fade-in slide-in-from-bottom-4 duration-1000">
          <div className="flex items-center gap-3">
            <Keyboard className="w-3.5 h-3.5 text-white/40" />
            <div className="flex items-center gap-1.5">
               <span className="text-[10px] font-black text-white/90 tracking-[0.2em] uppercase">CLICK / WASD</span>
               <span className="text-[8px] font-bold text-white/40 tracking-[0.1em] uppercase hidden md:inline">to Walk</span>
            </div>
          </div>
          <div className="w-[1px] h-4 bg-white/10" />
          <div className="flex items-center gap-3">
            <MousePointer2 className="w-3.5 h-3.5 text-white/40" />
            <div className="flex items-center gap-1.5">
               <span className="text-[10px] font-black text-white/90 tracking-[0.2em] uppercase">MOUSE</span>
               <span className="text-[8px] font-bold text-white/40 tracking-[0.1em] uppercase hidden md:inline">to Look</span>
            </div>
          </div>
          {!isMobileMode && (
            <>
              <div className="w-[1px] h-4 bg-white/10" />
              <div className="flex items-center gap-3 cursor-pointer group" onClick={handleExit}>
                <LogOut className="w-3.5 h-3.5 text-white/40 group-hover:text-red-400 transition-colors" />
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-black text-white/90 tracking-[0.2em] uppercase group-hover:text-white transition-colors">ESC</span>
                  <span className="text-[8px] font-bold text-white/40 tracking-[0.1em] uppercase hidden md:inline group-hover:text-white transition-colors">to Exit</span>
                </div>
              </div>
            </>
          )}
        </div>
      </footer>
    </div>
  );
};

export default Studio3DViewer;