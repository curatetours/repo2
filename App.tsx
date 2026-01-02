import React, { useState, useCallback, useEffect } from 'react';
import { EditorStep, StudioConfig, Vector2, ArtPiece, SavedProject, Furniture } from './types';
import StudioEditor from './components/StudioEditor';
import Studio3DViewer from './components/Studio3DViewer';
import SharePage from './components/SharePage';
import { Eye, Map, ArrowRight, Upload, Loader2, X, Save, Sparkles, Zap, Layers, PencilRuler, Images, Sofa } from 'lucide-react';
import { get, set } from 'idb-keyval';
import LZString from 'lz-string';

interface AppState {
  config: StudioConfig;
  history: StudioConfig[];
  historyIndex: number;
}

const STORAGE_KEY = 'curate_tours_studio_projects_v2';
const AI_POOL_KEY = 'curate_tours_ai_pool_v1';
const ALBUM_POOL_KEY = 'curate_tours_album_pool_v1';
const SCALE = 0.05;

const DEFAULT_CONFIG: StudioConfig = {
  title: "Untitled",
  nodes: [],
  artPieces: [],
  furniture: [],
  wallHeight: 4.8,
  wallColor: '#ffffff',
  floorColor: '#f3f4f6',
  artMargin: 80,
  theme: 'BRIGHT',
  spawnPoint: { x: 400, y: 300 },
  spawnRotation: -Math.PI / 2 // Default to facing "Up" (North) in the editor
};

const calculateFloorArea = (nodes: Vector2[]) => {
  if (nodes.length < 3) return 0;
  let area = 0;
  for (let i = 0; i < nodes.length; i++) {
    const j = (i + 1) % nodes.length;
    area += nodes[i].x * nodes[j].y;
    area -= nodes[j].x * nodes[i].y;
  }
  return (Math.abs(area) / 2) * (SCALE * SCALE);
};

const isPointInPolygon = (point: Vector2, nodes: Vector2[]) => {
  if (!nodes || nodes.length < 3) return true;
  let inside = false;
  for (let i = 0, j = nodes.length - 1; i < nodes.length; j = i++) {
    const next = (i + 1) % nodes.length;
    const xi = nodes[i].x, yi = nodes[i].y;
    const xj = nodes[next].x, yj = nodes[next].y;
    const intersect = ((yi > point.y) !== (yj > point.y)) && (point.x < (xj - xi) * (point.y - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
};

const findInsidePoint = (nodes: Vector2[]): Vector2 => {
  if (nodes.length < 3) return { x: 400, y: 300 };
  const cx = nodes.reduce((acc, n) => acc + n.x, 0) / nodes.length;
  const cy = nodes.reduce((acc, n) => acc + n.y, 0) / nodes.length;
  const centroid = { x: cx, y: cy };
  if (isPointInPolygon(centroid, nodes)) return centroid;
  for (let i = 0; i < nodes.length; i++) {
    const p1 = nodes[i];
    const p2 = nodes[(i + 1) % nodes.length];
    const p3 = nodes[(i + 2) % nodes.length];
    const earCentroid = {
      x: (p1.x + p2.x + p3.x) / 3,
      y: (p1.y + p2.y + p3.y) / 3
    };
    if (isPointInPolygon(earCentroid, nodes)) return earCentroid;
  }
  return { x: nodes[0].x + 1, y: nodes[0].y + 1 };
};

const App: React.FC = () => {
  const [step, setStep] = useState<EditorStep | 'LANDING'>('LANDING');
  const [editMode, setEditMode] = useState<'NODES' | 'ART' | 'FURNISH'>('NODES');
  const [savedProjects, setSavedProjects] = useState<SavedProject[]>([]);
  const [isStorageReady, setIsStorageReady] = useState(false);
  const [resetCounter, setResetCounter] = useState(0);
  const [isPublicView, setIsPublicView] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isTourLocked, setIsTourLocked] = useState(false);
  
  const [albumPool, setAlbumPool] = useState<{id: string, url: string, aspectRatio: number}[]>([]);
  const [aiGeneratedPool, setAiGeneratedPool] = useState<{url: string, aspectRatio: number}[]>([]);

  const [state, setState] = useState<AppState>(() => {
    const fresh = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
    return {
      config: fresh,
      history: [fresh],
      historyIndex: 0
    };
  });

  const safeMergeConfig = (incoming: Partial<StudioConfig>): StudioConfig => {
    return {
      ...DEFAULT_CONFIG,
      ...incoming,
      nodes: Array.isArray(incoming.nodes) ? incoming.nodes : [],
      artPieces: Array.isArray(incoming.artPieces) ? incoming.artPieces : [],
      furniture: Array.isArray(incoming.furniture) ? incoming.furniture : [],
      spawnPoint: incoming.spawnPoint || DEFAULT_CONFIG.spawnPoint,
      title: incoming.title || DEFAULT_CONFIG.title
    };
  };

  useEffect(() => {
    const hash = window.location.hash;
    const isShared = hash.startsWith('#exhibition=') || hash.startsWith('#client=');
    if (isShared) {
      try {
        const isClientMode = hash.startsWith('#client=');
        const data = hash.replace(isClientMode ? '#client=' : '#exhibition=', '');
        let json = '';
        const decompressed = LZString.decompressFromEncodedURIComponent(data);
        if (decompressed) { json = decompressed; } else { json = decodeURIComponent(atob(data)); }
        const sharedConfig = JSON.parse(json);
        if (sharedConfig && Array.isArray(sharedConfig.nodes) && sharedConfig.nodes.length >= 3) {
          const merged = safeMergeConfig(sharedConfig);
          setState({ config: merged, history: [merged], historyIndex: 0 });
          setStep('VIEW');
          if (isClientMode) { setIsPublicView(true); }
          if (!isClientMode) { window.history.replaceState(null, '', window.location.pathname); }
        }
      } catch (e) { console.error("Failed to restore shared exhibition:", e); }
    }
  }, []);

  useEffect(() => {
    async function initStorage() {
      try {
        const stored = await get(STORAGE_KEY);
        if (stored && Array.isArray(stored)) { setSavedProjects(stored); }
        
        const storedAiPool = await get(AI_POOL_KEY);
        if (storedAiPool && Array.isArray(storedAiPool)) { setAiGeneratedPool(storedAiPool); }

        const storedAlbumPool = await get(ALBUM_POOL_KEY);
        if (storedAlbumPool && Array.isArray(storedAlbumPool)) { setAlbumPool(storedAlbumPool); }
      } catch (e) { console.error("Failed to load data from IndexedDB:", e); } finally { setIsStorageReady(true); }
    }
    initStorage();
  }, []);

  useEffect(() => {
    if (!isStorageReady) return;
    async function persistStorage() {
      try { 
        await set(STORAGE_KEY, savedProjects);
        await set(AI_POOL_KEY, aiGeneratedPool);
        await set(ALBUM_POOL_KEY, albumPool);
      } catch (e) { console.error("Failed to save data to IndexedDB:", e); }
    }
    persistStorage();
  }, [savedProjects, aiGeneratedPool, albumPool, isStorageReady]);

  const resetConfig = useCallback(() => {
    const freshConfig = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
    setState({ config: freshConfig, history: [freshConfig], historyIndex: 0 });
    setResetCounter(prev => prev + 1);
  }, []);

  const handleSaveProject = (name: string) => {
    const finalName = name || `Exhibition ${savedProjects.length + 1}`;
    const newConfig = { ...state.config, title: finalName };
    const newProject: SavedProject = {
      id: Math.random().toString(36).substr(2, 9),
      name: finalName,
      config: JSON.parse(JSON.stringify(newConfig)),
      updatedAt: Date.now()
    };
    setState(prev => ({ ...prev, config: newConfig }));
    setSavedProjects(prev => [newProject, ...prev]);
  };

  const handleSaveAndEnter = (name: string) => {
    handleSaveProject(name);
  };

  const handleImportProjects = useCallback((projects: SavedProject[]) => {
    setSavedProjects(prev => {
      const sanitized = projects.map(p => ({
        ...p,
        id: Math.random().toString(36).substr(2, 9),
        updatedAt: p.updatedAt || Date.now(),
        config: safeMergeConfig(p.config)
      }));
      return [...sanitized, ...prev];
    });
  }, []);

  const handleLoadProject = (project: SavedProject) => {
    const newConfig = safeMergeConfig(project.config);
    setState({ config: newConfig, history: [newConfig], historyIndex: 0 });
    setResetCounter(prev => prev + 1);
    setStep('BUILD');
  };

  const handleDeleteProject = (id: string) => {
    setSavedProjects(prev => prev.filter(p => p.id !== id));
  };

  const commitHistory = useCallback(() => {
    setState(prev => {
      const lastCommitted = prev.history[prev.historyIndex];
      if (JSON.stringify(lastCommitted) === JSON.stringify(prev.config)) { return prev; }
      const newHistory = prev.history.slice(0, prev.historyIndex + 1);
      newHistory.push(JSON.parse(JSON.stringify(prev.config)));
      return { ...prev, history: newHistory, historyIndex: newHistory.length - 1 };
    });
  }, []);

  const undo = useCallback(() => {
    setState(prev => {
      if (prev.historyIndex > 0) {
        const nextIndex = prev.historyIndex - 1;
        return { ...prev, config: JSON.parse(JSON.stringify(prev.history[nextIndex])), historyIndex: nextIndex };
      }
      return prev;
    });
  }, []);

  const redo = useCallback(() => {
    setState(prev => {
      if (prev.historyIndex < prev.history.length - 1) {
        const nextIndex = prev.historyIndex + 1;
        return { ...prev, config: JSON.parse(JSON.stringify(prev.history[nextIndex])), historyIndex: nextIndex };
      }
      return prev;
    });
  }, []);

  const updateNodes = useCallback((nodes: Vector2[], commit = true) => {
    setState(prev => {
      let spawnPoint = { ...prev.config.spawnPoint };
      let spawnRotation = prev.config.spawnRotation;
      
      if (nodes.length >= 3 && !isPointInPolygon(spawnPoint, nodes)) {
        spawnPoint = findInsidePoint(nodes);
        // Recalculate rotation to face the centroid of the new shape
        const cx = nodes.reduce((acc, n) => acc + n.x, 0) / nodes.length;
        const cy = nodes.reduce((acc, n) => acc + n.y, 0) / nodes.length;
        spawnRotation = Math.atan2(cy - spawnPoint.y, cx - spawnPoint.x);
      }
      
      const newConfig = {
        ...prev.config,
        nodes,
        spawnPoint,
        spawnRotation,
        artPieces: prev.config.artPieces.filter(a => a.wallIndex < nodes.length),
        furniture: prev.config.furniture.filter(f => isPointInPolygon(f.position, nodes))
      };
      if (!commit) { return { ...prev, config: newConfig }; }
      const newHistory = prev.history.slice(0, prev.historyIndex + 1);
      newHistory.push(JSON.parse(JSON.stringify(newConfig)));
      return { config: newHistory[newHistory.length - 1], history: newHistory, historyIndex: newHistory.length - 1 };
    });
  }, []);

  const updateArtPieces = useCallback((updater: ArtPiece[] | ((prev: ArtPiece[]) => ArtPiece[]), commit = true) => {
    setState(prev => {
      const newArtPieces = typeof updater === 'function' ? updater(prev.config.artPieces) : updater;
      const newConfig = { ...prev.config, artPieces: newArtPieces };
      if (!commit) { return { ...prev, config: newConfig }; }
      const newHistory = prev.history.slice(0, prev.historyIndex + 1);
      newHistory.push(JSON.parse(JSON.stringify(newConfig)));
      return { config: newHistory[newHistory.length - 1], history: newHistory, historyIndex: newHistory.length - 1 };
    });
  }, []);

  const updateFurniture = useCallback((updater: Furniture[] | ((prev: Furniture[]) => Furniture[]), commit = true) => {
    setState(prev => {
      const newFurniture = typeof updater === 'function' ? updater(prev.config.furniture) : updater;
      const newConfig = { ...prev.config, furniture: newFurniture };
      if (!commit) { return { ...prev, config: newConfig }; }
      const newHistory = prev.history.slice(0, prev.historyIndex + 1);
      newHistory.push(JSON.parse(JSON.stringify(newConfig)));
      return { config: newHistory[newHistory.length - 1], history: newHistory, historyIndex: newHistory.length - 1 };
    });
  }, []);

  const updateConfigValue = useCallback((key: keyof StudioConfig, value: any, commit = true) => {
    setState(prev => {
      const newConfig = { ...prev.config, [key]: value };
      // Fix: Correctly access 'nodes.length' on 'newConfig' which is of type StudioConfig
      if (key === 'spawnPoint' && newConfig.nodes.length >= 3) {
        if (!isPointInPolygon(value, newConfig.nodes)) { return prev; }
      }
      if (!commit) { return { ...prev, config: newConfig }; }
      const newHistory = prev.history.slice(0, prev.historyIndex + 1);
      newHistory.push(JSON.parse(JSON.stringify(newConfig)));
      return { config: newHistory[newHistory.length - 1], history: newHistory, historyIndex: newHistory.length - 1 };
    });
  }, []);

  const bulkConfigChange = useCallback((changes: Partial<StudioConfig>, commit = true) => {
    setState(prev => {
      let newConfig = { ...prev.config, ...changes };
      if (newConfig.nodes && newConfig.nodes.length >= 3 && newConfig.spawnPoint) {
         if (!isPointInPolygon(newConfig.spawnPoint, newConfig.nodes)) {
            newConfig.spawnPoint = findInsidePoint(newConfig.nodes);
         }
      }
      if (!commit) { return { ...prev, config: newConfig }; }
      const newHistory = prev.history.slice(0, prev.historyIndex + 1);
      newHistory.push(JSON.parse(JSON.stringify(newConfig)));
      return { config: newHistory[newHistory.length - 1], history: newHistory, historyIndex: newHistory.length - 1 };
    });
  }, []);

  const handleReturnToHome = () => { setIsPublicView(false); setStep('LANDING'); };
  const handleReturnToDesign = () => { setIsPublicView(false); setStep('BUILD'); };

  const handleImportFile = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.onchange = (e: any) => {
      const file = e.target.files[0];
      if (file) {
         const reader = new FileReader();
         reader.onload = (rev) => {
            try {
              const data = JSON.parse(rev.target?.result as string);
              if (Array.isArray(data)) { handleImportProjects(data); }
              else if (data && typeof data === 'object' && Array.isArray(data.nodes) && data.nodes.length >= 3) {
                let exhibitionName = data.title;
                if (!exhibitionName || exhibitionName === "Untitled") {
                  exhibitionName = window.prompt("Importing exhibition. Please provide a title for the client view:", file.name.replace(".json", "")) || "Imported Exhibition";
                }
                const merged = safeMergeConfig({ ...data, title: exhibitionName });
                setState({ config: merged, history: [merged], historyIndex: 0 });
                setIsPublicView(true);
                setStep('VIEW');
              } else { alert("The selected file is not a valid curate.tours exhibition bundle."); }
            } catch(err) { alert("Failed to parse the spatial data. Ensure the file is a valid JSON exhibition bundle."); }
         };
         reader.readAsText(file);
      }
    };
    input.click();
  };

  const exhibitionArea = calculateFloorArea(state.config.nodes);
  const isSizeValid = exhibitionArea >= 200 && exhibitionArea <= 700;
  const isExhibitionReady = state.config.nodes.length >= 3 && isSizeValid && state.config.artPieces.length > 0;

  const getButtonTooltip = () => {
    if (!isSizeValid) return "Gallery must be between 200m2 and 700m2";
    if (state.config.nodes.length < 3) return "Define floor plan nodes first";
    if (state.config.artPieces.length === 0) return "Add at least one piece of art";
    return "";
  };

  return (
    <div className="relative h-screen w-screen transition-colors duration-500 overflow-hidden flex flex-col bg-[#fafafa] text-[#0a0a0a]">
      {step === 'LANDING' ? (
        <div className="h-screen w-screen bg-[#0a0a0a] flex flex-col items-center justify-center p(8) relative overflow-hidden">
          <div className="absolute inset-0 opacity-20 pointer-events-none">
            <div className="absolute inset-0" style={{ backgroundImage: 'radial-gradient(circle, #333 1px, transparent 1px)', backgroundSize: '40px 40px' }} />
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[150%] h-[150%] animate-[spin_120s_linear_infinite]" style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,0.02) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.02) 1px, transparent 1px)', backgroundSize: '100px 100px' }} />
          </div>

          <div className="max-w-4xl w-full flex flex-col items-center text-center space-y-12 md:space-y-16 animate-in fade-in zoom-in-95 duration-1000 z-10">
            <div className="space-y-8 md:space-y-12">
              <h1 className="text-7xl md:text-9xl font-serif font-light tracking-tighter text-[#fafafa] drop-shadow-[0_10px_30px_rgba(0,0,0,0.5)]">curate.tours</h1>
              <p className="text-[10px] md:text-xs uppercase tracking-[0.5em] font-light text-[#666] flex items-center justify-center gap-4">
                <span className="w-8 h-[1px] bg-[#333]" />
                VR MEDIA GALLERY
                <span className="w-8 h-[1px] bg-[#333]" />
              </p>
            </div>
            
            <div className="flex flex-col items-center gap-6 md:gap-8 w-80">
              <div className="w-full relative group">
                <div className="absolute -inset-1 bg-gradient-to-r from-indigo-500 to-purple-600 rounded-lg blur opacity-25 group-hover:opacity-40 transition duration-1000 group-hover:duration-200"></div>
                <button 
                  onClick={() => { resetConfig(); setStep('BUILD'); }} 
                  className="relative w-full flex items-center justify-center gap-4 px-8 py-5 bg-[#0a0a0a] border border-white/10 hover:border-white transition-all duration-500 text-sm tracking-[0.3em] uppercase text-white font-bold"
                >
                  New Exhibition <Layers className="w-4 h-4 text-indigo-400" />
                </button>
              </div>

              <div className="flex flex-col items-center gap-4 w-full">
                <button onClick={handleImportFile} className="group flex items-center justify-center gap-3 text-[10px] uppercase tracking-[0.4em] text-[#444] hover:text-white transition-all duration-300 py-2 w-full">
                  <Upload className="w-3.5 h-3.5" /> Client View: Import .json
                </button>
              </div>

              {isStorageReady && savedProjects.length > 0 && (
                <div className="pt-8 border-t border-white/5 w-full flex flex-col items-center gap-5">
                  <p className="text-[9px] uppercase text-[#333] tracking-[0.4em] font-black text-center">Spatial Archive</p>
                  <div className="grid grid-cols-1 w-full gap-2">
                    {savedProjects.slice(0, 2).map(p => (
                      <button 
                        key={p.id} 
                        onClick={() => handleLoadProject(p)}
                        className="text-left p-3 rounded-lg border border-white/5 bg-white/[0.02] hover:bg-white/[0.05] hover:border-white/10 transition-all flex items-center justify-between group"
                      >
                        <div className="flex flex-col gap-1 min-w-0">
                          <span className="text-[11px] font-bold text-neutral-400 group-hover:text-white transition-colors truncate">{p.name}</span>
                          <span className="text-[8px] uppercase tracking-tighter text-neutral-600 font-mono">{new Date(p.updatedAt).toLocaleDateString()}</span>
                        </div>
                        <ArrowRight className="w-3 h-3 text-neutral-700 group-hover:text-indigo-400 group-hover:translate-x-1 transition-all flex-shrink-0" />
                      </button>
                    ))}
                    {savedProjects.length > 2 && (
                      <p className="text-[9px] text-neutral-700 uppercase tracking-widest font-bold mt-2 italic text-center">+{savedProjects.length - 2} more</p>
                    )}
                  </div>
                </div>
              )}

              {!isStorageReady && (
                <div className="flex items-center gap-3 text-[#444] animate-pulse">
                  <div className="w-1.5 h-1.5 bg-indigo-500 rounded-full" />
                  <span className="text-[9px] uppercase tracking-[0.4em]">Calibrating Studio...</span>
                </div>
              )}
            </div>
          </div>
          
          <div className="absolute bottom-12 left-12 flex flex-col gap-1 opacity-20 hidden md:flex">
            <span className="text-[9px] font-mono text-white tracking-[0.2em] uppercase">Architecture Engine v5.2</span>
            <span className="text-[9px] font-mono text-white tracking-[0.2em] uppercase">Vector Precision 0.001mm</span>
          </div>
        </div>
      ) : (
        <>
          {!isPublicView && (
            <header className={`z-50 px-4 md:px-6 flex items-center justify-between transition-all duration-500 ${
              step === 'VIEW' 
                ? 'absolute top-0 left-0 right-0 bg-black md:bg-black border-none md:border-b md:border-white/10 pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-4 md:pt-4 md:pb-4' 
                : 'relative pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-4 md:pt-4 md:pb-4 bg-black border-b border-white/10'
            }`}>
              <div className="flex items-center gap-2 md:gap-4">
                <h1 className="text-3xl md:text-4xl font-serif italic tracking-tight cursor-pointer text-white leading-none" onClick={() => setStep('LANDING')}>curate.tours</h1>
                <div className="hidden md:block w-[1px] h-4 bg-white/20 mx-1" />
                <p className="hidden lg:block text-[9px] font-light uppercase tracking-[0.4em] text-white/30 leading-none">VR MEDIA GALLERY</p>
              </div>

              {step === 'BUILD' && (
                <div className="hidden md:flex rounded-full border border-white p-1 bg-black scale-90 md:scale-100">
                  <button 
                    onClick={() => setEditMode('NODES')} 
                    className={`group px-3 md:px-6 py-1.5 md:py-2 text-[8px] md:text-[9px] uppercase tracking-[0.2em] font-black rounded-full transition-all flex items-center gap-2 ${editMode === 'NODES' ? 'bg-white text-black shadow-xl' : 'text-neutral-500 hover:text-white'}`}
                  >
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black transition-all duration-500 ${editMode === 'NODES' ? 'bg-black text-white' : (state.config.nodes.length >= 3 ? 'bg-white text-black' : 'bg-white/10 text-white/40')}`}>
                      1
                    </div>
                    <span className="hidden md:inline">Blueprint</span>
                  </button>
                  <div className="w-[1px] h-4 md:h-5 bg-white/10 self-center mx-1" />
                  <button 
                    onClick={() => setEditMode('ART')} 
                    className={`group px-3 md:px-6 py-1.5 md:py-2 text-[8px] md:text-[9px] uppercase tracking-[0.2em] font-black rounded-full transition-all flex items-center gap-2 ${editMode === 'ART' ? 'bg-white text-black shadow-xl' : 'text-neutral-500 hover:text-white'}`}
                  >
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black transition-all duration-500 ${editMode === 'ART' ? 'bg-black text-white' : (state.config.artPieces.length > 0 ? 'bg-white text-black' : 'bg-white/10 text-white/40')}`}>
                       2
                    </div>
                    <span className="hidden md:inline">Media</span>
                  </button>
                  <div className="w-[1px] h-4 md:h-5 bg-white/10 self-center mx-1" />
                  <button 
                    onClick={() => setEditMode('FURNISH')} 
                    className={`group px-3 md:px-6 py-1.5 md:py-2 text-[8px] md:text-[9px] uppercase tracking-[0.2em] font-black rounded-full transition-all flex items-center gap-2 ${editMode === 'FURNISH' ? 'bg-white text-black shadow-xl' : 'text-neutral-500 hover:text-white'}`}
                  >
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black transition-all duration-500 ${editMode === 'FURNISH' ? 'bg-black text-white' : (state.config.furniture.length > 0 ? 'bg-white text-black' : 'bg-white/10 text-white/40')}`}>
                       3
                    </div>
                    <span className="hidden md:inline">Furnish</span>
                  </button>
                </div>
              )}

              <div className="flex items-center gap-4 md:gap-8">
                {step !== 'VIEW' && (
                  <nav className="flex items-center gap-2 md:gap-4 bg-white/5 p-1 md:p-1.5 rounded-full border border-white/10">
                    <div className="relative group">
                      <div className={`absolute -inset-1 bg-gradient-to-r from-indigo-500 to-purple-600 rounded-full blur-md transition-all duration-1000 ${isExhibitionReady && !isGenerating ? 'opacity-70 animate-ready-glow' : 'opacity-0'}`}></div>
                      <button 
                        onClick={() => setStep('VIEW')} 
                        title={getButtonTooltip()} 
                        disabled={!isExhibitionReady || isGenerating} 
                        className={`relative px-4 md:px-8 py-2 md:py-2.5 rounded-full text-[8px] md:text-[10px] uppercase tracking-[0.3em] font-bold transition-all duration-500 flex items-center gap-1.5 md:gap-3 border whitespace-nowrap ${
                          isExhibitionReady 
                            ? 'bg-white text-black border-white/10 hover:bg-neutral-200 shadow-xl shadow-indigo-500/10' 
                            : 'bg-white/5 text-white/20 border-white/5 opacity-60 cursor-not-allowed border-dashed'
                        }`}
                      >
                        {isGenerating ? (
                          <><Loader2 className="w-2.5 md:w-3.5 h-2.5 md:h-3.5 animate-spin text-white/40" /><span>Processing...</span></>
                        ) : (
                          <>
                            {isExhibitionReady && <Sparkles className="w-2.5 md:w-3.5 h-2.5 md:h-3.5 animate-pulse text-indigo-400" />}
                            {!isExhibitionReady && <Eye className="w-2.5 md:w-3.5 h-2.5 md:h-3.5" />}
                            <span>LAUNCH TOUR</span>
                          </>
                        )}
                      </button>
                    </div>
                  </nav>
                )}
              </div>
            </header>
          )}
          <main className="flex-1 relative overflow-hidden flex flex-col">
            {step === 'BUILD' && (
              <StudioEditor 
                key={resetCounter} 
                config={state.config} 
                editMode={editMode}
                setEditMode={setEditMode}
                albumPool={albumPool} 
                setAlbumPool={setAlbumPool}
                aiGeneratedPool={aiGeneratedPool}
                setAiGeneratedPool={setAiGeneratedPool}
                onNodesChange={updateNodes} 
                onArtChange={updateArtPieces} 
                onFurnitureChange={updateFurniture}
                onConfigValueChange={updateConfigValue} 
                onBulkConfigChange={bulkConfigChange} 
                commitHistory={commitHistory} 
                onGeneratingChange={setIsGenerating} 
                resetConfig={resetConfig} 
                undo={undo} 
                redo={redo} 
                canUndo={state.historyIndex > 0} 
                canRedo={state.historyIndex < state.history.length - 1} 
                savedProjects={savedProjects} 
                onSaveProject={handleSaveProject} 
                onLoadProject={handleLoadProject} 
                onDeleteProject={handleDeleteProject} 
                onImportProjects={handleImportProjects} 
              />
            )}
            {step === 'VIEW' && <Studio3DViewer config={state.config} isPublicView={isPublicView} onShare={() => setStep('SHARE')} onExitPublic={handleReturnToHome} onReturnToDesign={handleReturnToDesign} onSaveAndEnter={handleSaveAndEnter} onLockStateChange={setIsTourLocked} />}
            {step === 'SHARE' && <SharePage config={state.config} onBack={() => setStep('VIEW')} />}
          </main>
        </>
      )}
    </div>
  );
};

export default App;