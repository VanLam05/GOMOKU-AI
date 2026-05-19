import { useNavigate } from 'react-router-dom';
import { Bot, Users, Globe, Trophy, ArrowRight } from 'lucide-react';
import { cn } from '../../lib/utils';

interface GameMode {
  id: 'ai' | 'offline' | 'online' | 'rankings';
  title: string;
  desc: string;
  icon: typeof Bot;
  color: string;
  borderColor: string;
  hoverBorder: string;
  glow: string;
  bg: string;
  cta: string;
}

const gameModes: GameMode[] = [
  {
    id: 'ai',
    title: 'PLAY WITH AI',
    desc: 'Test your strategies against our advanced neural net AI modules.',
    icon: Bot,
    color: 'text-primary-container',
    borderColor: 'border-primary-container/20',
    hoverBorder: 'hover:border-primary-container',
    glow: 'group-hover:shadow-[0_0_20px_#00f2ff]',
    bg: 'group-hover:bg-primary-container/5',
    cta: 'INITIALIZE CORE',
  },
  {
    id: 'offline',
    title: 'PLAY OFFLINE',
    desc: 'Local multiplayer for intense 1v1 sessions on a single device.',
    icon: Users,
    color: 'text-secondary-container',
    borderColor: 'border-secondary-container/20',
    hoverBorder: 'hover:border-secondary-container',
    glow: 'group-hover:shadow-[0_0_20px_#ff24e4]',
    bg: 'group-hover:bg-secondary-container/5',
    cta: 'LINK SYSTEM',
  },
  {
    id: 'online',
    title: 'PLAY ONLINE',
    desc: 'Connect to the global grid and challenge masters worldwide.',
    icon: Globe,
    color: 'text-green-400',
    borderColor: 'border-green-400/20',
    hoverBorder: 'hover:border-green-400',
    glow: 'group-hover:shadow-[0_0_20px_#4ade80]',
    bg: 'group-hover:bg-green-400/5',
    cta: 'ESTABLISH UPLINK',
  },
  {
    id: 'rankings',
    title: 'VIEW RANKINGS',
    desc: 'Climb the leaderboard and claim your spot among the elite.',
    icon: Trophy,
    color: 'text-tertiary-container',
    borderColor: 'border-tertiary-container/20',
    hoverBorder: 'hover:border-tertiary-container',
    glow: 'group-hover:shadow-[0_0_20px_#fed83a]',
    bg: 'group-hover:bg-tertiary-container/5',
    cta: 'VIEW HIERARCHY',
  },
];

export default function ArenaSelection() {
  const navigate = useNavigate();

  const handleSelect = (mode: GameMode['id']) => {
    switch (mode) {
      case 'rankings':
        navigate('/leaderboard');
        break;
      case 'online':
        navigate('/lobby');
        break;
      case 'ai':
        navigate('/play/ai');
        break;
      case 'offline':
        navigate('/play/offline');
        break;
    }
  };

  return (
    <div className="space-y-12">
      <header className="space-y-2">
        <p className="text-primary-container font-mono text-xs uppercase tracking-[0.2em]">System Initialized</p>
        <h2 className="font-display text-5xl font-bold tracking-tight text-white mb-4">CHOOSE YOUR BATTLE</h2>
        <div className="h-1 w-32 bg-gradient-to-r from-primary-container to-transparent" />
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
        {gameModes.map((mode) => (
          <button
            key={mode.id}
            type="button"
            onClick={() => handleSelect(mode.id)}
            className={cn(
              'group relative h-[450px] glass-panel rounded-xl border transition-all duration-500 flex flex-col justify-end p-8 cursor-pointer overflow-hidden text-left',
              mode.borderColor,
              mode.hoverBorder,
              mode.bg,
            )}
          >
            <div className="flex flex-col relative z-10">
              <div
                className={cn(
                  'mb-8 w-16 h-16 rounded-full bg-surface-container flex items-center justify-center border border-white/5 transition-all duration-300',
                  mode.glow,
                )}
              >
                <mode.icon className={mode.color} size={32} />
              </div>
              <h3 className="font-display text-3xl font-bold text-white mb-2">{mode.title}</h3>
              <p className="text-on-surface-variant text-sm mb-6 leading-relaxed">{mode.desc}</p>

              <div
                className={cn(
                  'flex items-center gap-2 font-mono text-[10px] tracking-widest transition-all duration-300 translate-y-4 opacity-0 group-hover:translate-y-0 group-hover:opacity-100',
                  mode.color,
                )}
              >
                <span>{mode.cta}</span>
                <ArrowRight size={14} />
              </div>
            </div>
          </button>
        ))}
      </div>

    </div>
  );
}
