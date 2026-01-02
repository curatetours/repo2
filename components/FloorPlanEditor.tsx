
import React, { useState, useRef, useEffect } from 'react';
import { Vector2 } from '../types';
import { Trash2, MousePointer2, Plus, Info } from 'lucide-react';

interface Props {
  nodes: Vector2[];
  onNodesChange: (nodes: Vector2[]) => void;
  onNext: () => void;
}

const FloorPlanEditor: React.FC<Props> = ({ nodes, onNodesChange, onNext }) => {
  const [draggingNode, setDraggingNode] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const GRID_SIZE = 20;
  const snapToGrid = (val: number) => Math.round(val / GRID_SIZE) * GRID_SIZE;

  const getMousePos = (e: React.MouseEvent | MouseEvent): Vector2 => {
    if (!svgRef.current) return { x: 0, y: 0 };
    const rect = svgRef.current.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    const pos = getMousePos(e);
    // Check if clicking existing node
    const nodeIdx = nodes.findIndex(n => Math.hypot(n.x - pos.x, n.y - pos.y) < 10);
    if (nodeIdx !== -1) {
      setDraggingNode(nodeIdx);
    } else {
      // Add new node
      onNodesChange([...nodes, { x: snapToGrid(pos.x), y: snapToGrid(pos.y) }]);
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (draggingNode === null) return;
    const pos = getMousePos(e);
    const newNodes = [...nodes];
    newNodes[draggingNode] = { x: snapToGrid(pos.x), y: snapToGrid(pos.y) };
    onNodesChange(newNodes);
  };

  const handleMouseUp = () => setDraggingNode(null);

  const removeNode = (idx: number) => {
    onNodesChange(nodes.filter((_, i) => i !== idx));
  };

  const clear = () => onNodesChange([]);

  return (
    <div className="h-full flex flex-col md:flex-row bg-slate-900">
      <div className="flex-1 relative bg-slate-950/50 cursor-crosshair overflow-hidden border-r border-white/5">
        <svg
          ref={svgRef}
          className="w-full h-full select-none"
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
        >
          {/* Grid lines */}
          <defs>
            <pattern id="grid" width={GRID_SIZE} height={GRID_SIZE} patternUnits="userSpaceOnUse">
              <path d={`M ${GRID_SIZE} 0 L 0 0 0 ${GRID_SIZE}`} fill="none" stroke="rgba(255,255,255,0.03)" strokeWidth="0.5" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#grid)" />

          {/* Lines */}
          {nodes.length > 1 && (
            <g>
              {nodes.map((n, i) => {
                const next = nodes[(i + 1) % nodes.length];
                const isClosed = nodes.length > 2;
                if (!isClosed && i === nodes.length - 1) return null;
                return (
                  <line
                    key={i}
                    x1={n.x} y1={n.y}
                    x2={next.x} y2={next.y}
                    stroke={isClosed ? "rgba(99, 102, 241, 0.6)" : "rgba(255,255,255,0.2)"}
                    strokeWidth="3"
                    strokeDasharray={isClosed ? "0" : "5,5"}
                  />
                );
              })}
              {/* Fill area */}
              {nodes.length > 2 && (
                <polygon
                  points={nodes.map(n => `${n.x},${n.y}`).join(' ')}
                  fill="rgba(99, 102, 241, 0.1)"
                />
              )}
            </g>
          )}

          {/* Nodes */}
          {nodes.map((n, i) => (
            <circle
              key={i}
              cx={n.x} cy={n.y} r="6"
              fill={draggingNode === i ? "#fff" : "#6366f1"}
              className="transition-colors duration-150 cursor-grab active:cursor-grabbing"
              onContextMenu={(e) => {
                e.preventDefault();
                removeNode(i);
              }}
            />
          ))}
        </svg>

        <div className="absolute top-6 left-6 flex flex-col gap-2">
            <div className="px-4 py-2 bg-slate-900/80 backdrop-blur rounded-lg border border-white/10 shadow-xl">
              <h3 className="text-sm font-bold text-white mb-1">Floor Plan Editor</h3>
              <p className="text-xs text-slate-400">Click to place nodes. Drag to move. Right-click to remove.</p>
            </div>
        </div>
      </div>

      <div className="w-full md:w-80 bg-slate-900 p-6 flex flex-col gap-6">
        <div>
          <h2 className="text-lg font-bold text-white mb-2 flex items-center gap-2">
            <MousePointer2 className="w-5 h-5 text-indigo-400" />
            Geometry
          </h2>
          <p className="text-sm text-slate-400">
            Define the shape of your studio by placing at least 3 nodes to close the loop.
          </p>
        </div>

        <div className="flex-1 overflow-y-auto space-y-3">
          <div className="bg-slate-800/50 rounded-xl p-4 border border-white/5">
            <div className="flex justify-between items-center mb-4">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-widest">Nodes List</span>
              <span className="px-2 py-0.5 bg-indigo-500/20 text-indigo-400 text-[10px] font-bold rounded-full">
                {nodes.length} POINTS
              </span>
            </div>
            
            {nodes.length === 0 ? (
              <div className="py-8 text-center border-2 border-dashed border-slate-700 rounded-lg">
                 <p className="text-xs text-slate-500">No nodes added yet</p>
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-2 scrollbar-thin scrollbar-thumb-slate-700">
                {nodes.map((n, i) => (
                  <div key={i} className="flex items-center justify-between p-2 bg-slate-800 rounded-lg group">
                    <span className="text-xs text-slate-300">Point {i + 1}: <span className="text-indigo-400">{n.x}, {n.y}</span></span>
                    <button onClick={() => removeNode(i)} className="p-1 text-slate-500 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-3">
          <button
            onClick={clear}
            className="w-full flex items-center justify-center gap-2 py-3 bg-slate-800 hover:bg-slate-700 text-white text-sm font-bold rounded-xl border border-white/5 transition-colors"
          >
            <Trash2 className="w-4 h-4" /> Clear All
          </button>
          <button
            onClick={onNext}
            disabled={nodes.length < 3}
            className="w-full py-4 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-xl shadow-lg shadow-indigo-500/20 transition-all flex items-center justify-center gap-2"
          >
            Continue to Decorate <Plus className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};

export default FloorPlanEditor;
