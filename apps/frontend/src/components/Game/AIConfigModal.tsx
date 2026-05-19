import { useState } from 'react';
import { Bot, X, Zap, ChevronRight, Info } from 'lucide-react';
import { cn } from '../../lib/utils';

interface AIConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStart: (difficulty: string, firstMove: 'user' | 'ai') => void;
}

export default function AIConfigModal({ isOpen, onClose, onStart }: AIConfigModalProps) {
  const [difficulty, setDifficulty] = useState('easy');
  const [firstMove, setFirstMove] = useState<'user' | 'ai'>('user');

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-surface-dim/80 backdrop-blur-sm">
      <div 
        className="glass-panel w-full max-w-lg rounded-xl overflow-hidden shadow-[0_0_50px_rgba(0,0,0,0.8)] border-t border-l border-white/20 animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-8 py-5 border-b border-outline-variant/20 flex justify-between items-center bg-surface-container-high/30">
          <div className="flex items-center gap-4">
            <div className="p-2 bg-primary-container/10 rounded-lg border border-primary-container/30">
              <Bot className="text-primary-container" size={24} />
            </div>
            <h2 className="font-display text-2xl font-black text-white tracking-tight uppercase">AI MATCH CONFIG</h2>
          </div>
          <button 
            onClick={onClose}
            className="p-2 text-on-surface-variant hover:text-white transition-colors hover:bg-white/5 rounded-lg"
          >
            <X size={24} />
          </button>
        </div>

        {/* Content */}
        <div className="p-8 space-y-10">
          {/* Difficulty */}
          <div className="space-y-6">
            <h3 className="font-mono text-xs text-on-surface-variant uppercase tracking-[0.2em] font-bold">System Difficulty</h3>
            <div className="grid grid-cols-3 gap-4">
              {[
                { id: 'easy', label: 'Easy', color: '#00FF88', progress: 'w-1/3' },
                { id: 'medium', label: 'Medium', color: '#fed83a', progress: 'w-2/3' },
                { id: 'hard', label: 'Hard', color: '#ff24e4', progress: 'w-full' }
              ].map((diff) => (
                <button
                  key={diff.id}
                  onClick={() => setDifficulty(diff.id)}
                  className={cn(
                    "relative p-4 rounded-xl border border-outline-variant/30 transition-all duration-300 text-center flex flex-col items-center gap-4 group",
                    difficulty === diff.id ? "border-primary-container/50 bg-primary-container/5 shadow-[0_0_20px_rgba(0,242,255,0.1)]" : "hover:bg-white/5"
                  )}
                >
                  <span className={cn(
                    "font-display text-lg font-bold tracking-tight",
                    difficulty === diff.id ? "text-primary-container" : "text-on-surface-variant"
                  )}>
                    {diff.label}
                  </span>
                  
                  <div className="h-1 w-full bg-surface-variant/50 rounded-full overflow-hidden">
                    <div className={cn("h-full transition-all duration-700 ease-out", diff.progress)} style={{ backgroundColor: diff.color, boxShadow: `0 0 10px ${diff.color}` }} />
                  </div>
                  
                  {difficulty === diff.id && (
                    <div className="absolute inset-0 border border-primary-container/30 rounded-xl animate-pulse" />
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* First Move */}
          <div className="space-y-6">
            <h3 className="font-mono text-xs text-on-surface-variant uppercase tracking-[0.2em] font-bold">First Move</h3>
            <div className="flex gap-10">
              <label className="flex items-center gap-4 cursor-pointer group">
                <div 
                  className={cn(
                    "relative w-7 h-7 border-2 rounded-full flex items-center justify-center transition-all group-hover:scale-110",
                    firstMove === 'user' ? "border-primary-container" : "border-outline group-hover:border-primary-container/50"
                  )}
                  onClick={() => setFirstMove('user')}
                >
                  <div className={cn(
                    "w-3.5 h-3.5 bg-primary-container rounded-full shadow-[0_0_12px_#00f2ff] transition-transform",
                    firstMove === 'user' ? "scale-100" : "scale-0"
                  )} />
                </div>
                <span className={cn("font-display text-xl font-bold transition-colors", firstMove === 'user' ? "text-primary-container" : "text-on-surface-variant hover:text-on-surface")}>Me (X)</span>
              </label>

              <label className="flex items-center gap-4 cursor-pointer group">
                <div 
                  className={cn(
                    "relative w-7 h-7 border-2 rounded-full flex items-center justify-center transition-all group-hover:scale-110",
                    firstMove === 'ai' ? "border-secondary-container" : "border-outline group-hover:border-secondary-container/50"
                  )}
                  onClick={() => setFirstMove('ai')}
                >
                  <div className={cn(
                    "w-3.5 h-3.5 bg-secondary-container rounded-full shadow-[0_0_12px_#ff24e4] transition-transform",
                    firstMove === 'ai' ? "scale-100" : "scale-0"
                  )} />
                </div>
                <span className={cn("font-display text-xl font-bold transition-colors", firstMove === 'ai' ? "text-secondary-container" : "text-on-surface-variant hover:text-on-surface")}>AI (O)</span>
              </label>
            </div>
          </div>

          {/* Tips */}
          <div className="p-4 bg-surface-container-high/50 rounded-xl border border-outline-variant/20 flex gap-4">
            <div className="bg-on-surface-variant/10 p-2 rounded-lg h-fit">
              <Info className="text-on-surface-variant" size={18} />
            </div>
            <p className="font-sans text-xs text-on-surface-variant leading-relaxed">
              Standard <span className="text-primary-container font-mono">15x15</span> Caro rules. The AI mode uses <span className="text-primary-container italic">Minimax and Reinforcement Learning</span> combined with advanced Heuristic analysis to automatically analyze and optimize tactical moves.
            </p>
          </div>

          {/* Action */}
          <div className="pt-2">
            <button 
              onClick={() => onStart(difficulty, firstMove)}
              className="w-full py-5 bg-primary-container text-black font-display text-xl font-black rounded-lg uppercase tracking-widest shadow-[0_0_40px_rgba(0,242,255,0.4)] hover:shadow-[0_0_60px_rgba(0,242,255,0.6)] hover:scale-[1.02] active:scale-[0.98] transition-all duration-300 relative overflow-hidden group flex items-center justify-center gap-4"
            >
              <Zap className="fill-current group-hover:animate-pulse" size={24} />
              START MATCH
              <ChevronRight className="group-hover:translate-x-1 transition-transform" size={28} />
            </button>
            <p className="text-center mt-6 font-mono text-[9px] text-on-surface-variant/40 uppercase tracking-[0.5em]">
              CARO GAME  // CHOOSE YOUR BATTLE
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
