import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { CyberDecorations } from '../components/Shared/CyberDecorations';

export default function NotFoundPage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden">
      <CyberDecorations />
      <main className="glass-panel relative z-10 p-12 rounded-xl text-center max-w-md">
        <p className="font-mono text-xs text-primary-container tracking-[0.3em] uppercase">Error 404</p>
        <h1 className="font-display text-5xl font-black text-white mt-2 mb-4">SIGNAL LOST</h1>
        <p className="text-on-surface-variant font-sans text-sm mb-8">
          The route you requested does not exist on the grid.
        </p>
        <Link
          to="/menu"
          className="inline-flex items-center gap-2 bg-primary-container text-black font-display font-bold px-6 py-3 rounded-lg hover:shadow-[0_0_15px_#00f2ff] transition-all"
        >
          <ArrowLeft size={16} /> RETURN TO HUB
        </Link>
      </main>
    </div>
  );
}
