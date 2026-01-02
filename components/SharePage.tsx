
import React, { useState } from 'react';
import { StudioConfig } from '../types';
import { ArrowLeft, Download, ShieldCheck, Mail, Send, Package, Sparkles, Type, AlertCircle } from 'lucide-react';

interface Props {
  config: StudioConfig;
  onBack: () => void;
}

const SharePage: React.FC<Props> = ({ config, onBack }) => {
  const initialTitle = config.title === "Untitled" ? '' : (config.title || '');
  const [exhibitionTitle, setExhibitionTitle] = useState(initialTitle);
  const isTitleValid = exhibitionTitle.trim().length > 0 && exhibitionTitle.trim() !== "Untitled";

  const handleDownloadPackage = () => {
    if (!isTitleValid) return;
    const finalConfig = { ...config, title: exhibitionTitle.trim() };
    const dataStr = JSON.stringify(finalConfig, null, 2);
    const dataUri = 'data:application/json;charset=utf-8,' + encodeURIComponent(dataStr);
    const fileName = exhibitionTitle.trim().toLowerCase().replace(/\s+/g, '_');
    const exportFileDefaultName = `curate_tours_${fileName}_package_${new Date().getTime()}.json`;
    const linkElement = document.createElement('a');
    linkElement.setAttribute('href', dataUri);
    linkElement.setAttribute('download', exportFileDefaultName);
    linkElement.click();
  };

  return (
    <div className="h-full w-full bg-[#0a0a0a] text-[#fafafa] flex flex-col items-center justify-center p-8 overflow-y-auto custom-scrollbar">
      <div className="max-w-4xl w-full flex flex-col gap-16 py-12 animate-in fade-in slide-in-from-bottom-4 duration-700">
        
        <header className="flex flex-col gap-8">
           <button 
             onClick={onBack}
             className="w-fit flex items-center gap-3 text-[10px] uppercase tracking-[0.4em] text-[#666] hover:text-white transition-colors"
           >
             <ArrowLeft className="w-3 h-3" /> Return to Curation
           </button>
           <div className="space-y-4">
              <h2 className="text-6xl md:text-8xl font-serif italic tracking-tighter text-white">Export Exhibition</h2>
              <p className="text-[11px] uppercase tracking-[0.6em] text-indigo-400 font-bold">Saved Tours Archive System v5.0</p>
           </div>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
           <section className="flex flex-col gap-10 bg-white/5 p-10 rounded-3xl border border-white/5">
              <div className="space-y-6">
                 <div className="space-y-4">
                   <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 flex items-center justify-center">
                      <Package className="w-6 h-6 text-indigo-400" />
                   </div>
                   <h3 className="text-xs uppercase tracking-widest font-bold text-white flex items-center gap-2">
                      Spatial Bundle Generator
                   </h3>
                 </div>

                 <div className="space-y-3">
                    <label className="text-[9px] uppercase tracking-[0.2em] text-[#666] font-bold flex items-center gap-2">
                      <Type className="w-3 h-3" /> Exhibition Title <span className="text-indigo-500">*</span>
                    </label>
                    <input 
                      type="text" 
                      value={exhibitionTitle}
                      onChange={(e) => setExhibitionTitle(e.target.value)}
                      placeholder="e.g. Modernist Visions 2025"
                      className={`w-full bg-white/5 border rounded-xl px-4 py-4 text-base focus:outline-none transition-all placeholder:text-white/10 ${
                        !isTitleValid ? 'border-amber-500/30' : 'border-white/10 focus:border-indigo-500/50'
                      }`}
                    />
                    {!isTitleValid && (
                      <p className="flex items-center gap-2 text-[10px] text-amber-500/60 italic font-medium">
                        <AlertCircle className="w-3 h-3" /> 
                        {exhibitionTitle.trim() === "Untitled" ? "Please provide a more descriptive name" : "Title is required for export"}
                      </p>
                    )}
                 </div>
              </div>

              <div className="flex flex-col gap-4 pt-4">
                 <button 
                   onClick={handleDownloadPackage}
                   disabled={!isTitleValid}
                   className={`group w-full py-6 px-6 text-[11px] uppercase tracking-[0.3em] font-bold rounded-2xl flex flex-col items-center justify-center transition-all shadow-2xl ${
                     isTitleValid 
                       ? 'bg-indigo-600 text-white hover:bg-indigo-500 hover:scale-[1.01] active:scale-95 shadow-indigo-500/20' 
                       : 'bg-white/5 text-white/20 cursor-not-allowed border border-white/5 shadow-none opacity-50'
                   }`}
                 >
                   <div className="flex flex-col items-center gap-1.5">
                     <span className="flex items-center justify-center gap-3 whitespace-nowrap text-sm">
                       Download Spatial Bundle <Download className={`w-4 h-4 ${isTitleValid ? 'animate-bounce' : ''}`} />
                     </span>
                     <span className="text-[9px] opacity-40 font-normal normal-case tracking-normal italic text-center max-w-[240px] leading-tight">
                       Includes architecture and full AI artwork metadata
                     </span>
                   </div>
                 </button>
                 
                 <div className="p-6 border border-dashed border-white/10 rounded-2xl bg-white/0 flex items-center gap-4">
                    <Sparkles className="w-5 h-5 text-indigo-400/50" />
                    <p className="text-[9px] text-neutral-500 leading-relaxed font-medium">
                      The title provided above identifies the exhibition in your saved tours and is displayed to all clients upon entry.
                    </p>
                 </div>
              </div>
           </section>

           <section className="flex flex-col justify-between py-6 gap-8">
              <div className="space-y-10">
                 <div className="flex gap-6 items-start">
                    <div className="p-4 rounded-2xl bg-white/5 border border-white/5">
                       <ShieldCheck className="w-6 h-6 text-indigo-400" />
                    </div>
                    <div className="space-y-1">
                       <h4 className="text-sm font-bold tracking-tight text-white">Zero-Loss Distribution</h4>
                       <p className="text-[10px] text-[#666] leading-relaxed">Spatial bundles ensure your curation is preserved exactly as intended, including custom AI textures and lighting parameters.</p>
                    </div>
                 </div>

                 <div className="flex gap-6 items-start">
                    <div className="p-4 rounded-2xl bg-white/5 border border-white/5">
                       <Send className="w-6 h-6 text-indigo-400" />
                    </div>
                    <div className="space-y-1">
                       <h4 className="text-sm font-bold tracking-tight text-white">Collaboration Workflow</h4>
                       <p className="text-[10px] text-[#666] leading-relaxed">Recipients simply drag and drop this bundle onto the curate.tours landing page to enter the private gallery instantly.</p>
                    </div>
                 </div>
              </div>

              <div className="p-8 border border-white/5 bg-white/[0.02] rounded-3xl space-y-4">
                 <div className="flex items-center gap-2 text-white/40">
                    <Mail className="w-3.5 h-3.5" />
                    <span className="text-[9px] uppercase tracking-widest font-bold">Private Previewing</span>
                 </div>
                 <p className="text-[10px] text-neutral-500 leading-relaxed italic">The title you provide above acts as the identifying signature for this spatial experience in all saved tours.</p>
              </div>
           </section>
        </div>

        <footer className="pt-16 border-t border-white/5 flex items-center justify-between text-[#333]">
           <span className="text-[9px] uppercase tracking-[0.4em] font-bold">© curate.tours Spatial Systems</span>
           <span className="text-[9px] uppercase tracking-[0.4em] font-bold">Bundle Signature: {Math.random().toString(36).substr(2, 12).toUpperCase()}</span>
        </footer>

      </div>
    </div>
  );
};

export default SharePage;
