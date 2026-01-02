
import React, { useState } from 'react';
import { StudioConfig, ArtPiece } from '../types';
import { generateDefaultArt } from '../geminiService';
// Added Info to the imports from lucide-react
import { Plus, Trash2, Upload, Sparkles, Image as ImageIcon, CheckCircle2, Info } from 'lucide-react';

interface Props {
  config: StudioConfig;
  onArtChange: (art: ArtPiece[]) => void;
  onNext: () => void;
}

const ArtConfigurator: React.FC<Props> = ({ config, onArtChange, onNext }) => {
  const [loadingArtId, setLoadingArtId] = useState<string | null>(null);

  const addArtSlot = (wallIndex: number) => {
    const newArt: ArtPiece = {
      id: Math.random().toString(36).substr(2, 9),
      wallIndex,
      wallPosition: 0.5,
      url: 'https://picsum.photos/400/400', // temporary placeholder
      isCustom: false,
      aspectRatio: 1
    };
    onArtChange([...config.artPieces, newArt]);
    // Automatically generate AI art for it
    handleGenerateAI(newArt.id);
  };

  const removeArt = (id: string) => {
    onArtChange(config.artPieces.filter(a => a.id !== id));
  };

  const handleGenerateAI = async (id: string) => {
    setLoadingArtId(id);
    const url = await generateDefaultArt();
    onArtChange(config.artPieces.map(a => a.id === id ? { ...a, url, isCustom: false } : a));
    setLoadingArtId(null);
  };

  const handleFileUpload = (id: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const url = ev.target?.result as string;
        onArtChange(config.artPieces.map(a => a.id === id ? { ...a, url, isCustom: true } : a));
      };
      reader.readAsDataURL(file);
    }
  };

  return (
    <div className="h-full flex flex-col md:flex-row bg-slate-900">
      <div className="flex-1 bg-slate-950 p-6 flex flex-col border-r border-white/5 overflow-hidden">
        <div className="mb-6">
          <h2 className="text-xl font-bold text-white mb-1 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-indigo-400" />
            Curate Your Studio
          </h2>
          <p className="text-sm text-slate-400">Select a wall segment to add an art piece, then customize its content.</p>
        </div>

        <div className="flex-1 overflow-y-auto space-y-4 pr-2 custom-scrollbar">
          {config.nodes.map((_, i) => {
            const wallArt = config.artPieces.filter(a => a.wallIndex === i);
            return (
              <div key={i} className="bg-slate-900 rounded-2xl border border-white/5 overflow-hidden">
                <div className="bg-slate-800/50 px-4 py-3 flex items-center justify-between">
                  <span className="text-xs font-bold text-indigo-400 uppercase tracking-widest">Wall Segment {i + 1}</span>
                  <button
                    onClick={() => addArtSlot(i)}
                    className="flex items-center gap-1 px-3 py-1 bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-bold rounded-full transition-colors"
                  >
                    <Plus className="w-3 h-3" /> ADD ART
                  </button>
                </div>
                <div className="p-4 flex flex-wrap gap-4">
                  {wallArt.length === 0 ? (
                    <div className="w-full py-6 text-center text-slate-600 text-xs italic">
                      No art pieces on this wall.
                    </div>
                  ) : (
                    wallArt.map(art => (
                      <div key={art.id} className="relative w-32 group">
                        <div className="aspect-square bg-slate-800 rounded-lg overflow-hidden border border-white/10 shadow-lg relative">
                          <img src={art.url} className={`w-full h-full object-cover transition-opacity ${loadingArtId === art.id ? 'opacity-20' : 'opacity-100'}`} alt="Art" />
                          {loadingArtId === art.id && (
                            <div className="absolute inset-0 flex items-center justify-center">
                              <div className="w-6 h-6 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
                            </div>
                          )}
                          <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                            <button onClick={() => removeArt(art.id)} className="p-1.5 bg-red-500 rounded-lg text-white hover:bg-red-400 transition-colors">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                        <div className="mt-2 space-y-1">
                          <button
                            onClick={() => handleGenerateAI(art.id)}
                            className="w-full flex items-center justify-center gap-1 py-1 text-[10px] bg-slate-800 hover:bg-slate-700 text-indigo-300 rounded border border-indigo-500/30 transition-colors"
                          >
                            <Sparkles className="w-3 h-3" /> AI Regened
                          </button>
                          <label className="w-full flex items-center justify-center gap-1 py-1 text-[10px] bg-slate-800 hover:bg-slate-700 text-slate-300 rounded border border-white/10 cursor-pointer transition-colors">
                            <Upload className="w-3 h-3" /> Upload
                            <input type="file" className="hidden" accept="image/*" onChange={(e) => handleFileUpload(art.id, e)} />
                          </label>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="w-full md:w-80 bg-slate-900 p-6 flex flex-col gap-6">
        <div>
          <h2 className="text-lg font-bold text-white mb-2 flex items-center gap-2">
             <ImageIcon className="w-5 h-5 text-indigo-400" />
             Gallery Preview
          </h2>
          <p className="text-sm text-slate-400">
            Total artwork count: <span className="text-white font-bold">{config.artPieces.length}</span>
          </p>
        </div>

        <div className="flex-1 overflow-y-auto space-y-4 pr-2">
          {config.artPieces.length === 0 && (
            <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl text-amber-200 text-xs">
              <Info className="w-4 h-4 mb-2" />
              Your studio is looking a bit empty! Try adding some art pieces to the walls.
            </div>
          )}
          {config.artPieces.map((art, idx) => (
            <div key={art.id} className="p-3 bg-slate-800/50 rounded-xl border border-white/5 flex items-center gap-3">
              <img src={art.url} className="w-12 h-12 rounded-lg object-cover bg-slate-700" alt="Preview" />
              <div className="flex-1 min-w-0">
                <p className="text-[10px] text-slate-500 uppercase font-bold tracking-widest">Slot {idx + 1}</p>
                <p className="text-xs text-slate-300 truncate">Wall {art.wallIndex + 1} Segment</p>
              </div>
              {art.isCustom && <CheckCircle2 className="w-4 h-4 text-green-400" />}
            </div>
          ))}
        </div>

        <button
          onClick={onNext}
          className="w-full py-4 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl shadow-lg shadow-indigo-500/20 transition-all flex items-center justify-center gap-2"
        >
          Enter 3D Experience <CheckCircle2 className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

export default ArtConfigurator;
