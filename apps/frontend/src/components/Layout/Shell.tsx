import type { ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Home,
  Swords,
  Trophy,
  Award,
  Settings as SettingsIcon,
  LogOut,
  User,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { useAuth } from '../../auth/AuthContext';

interface ShellProps {
  children: ReactNode;
}

const menuItems = [
  { to: '/menu', label: 'Home', icon: Home },
  { to: '/lobby', label: 'Lobby', icon: Swords },
  { to: '/ranked', label: 'Ranked', icon: Trophy },
  { to: '/leaderboard', label: 'Leaderboard', icon: Award },
  { to: '/profile', label: 'Profile', icon: User },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
];

export default function Shell({ children }: ShellProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const profileLink = user?.username
    ? `/profile/${encodeURIComponent(user.username)}`
    : '/menu';

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen flex text-on-surface">
      <aside className="fixed left-0 top-0 h-full w-64 glass-panel border-r border-outline-variant/30 flex flex-col py-8 px-4 z-40">
        <div className="mb-12">
          <Link to="/menu" className="block">
            <h1 className="font-display text-2xl font-bold text-primary-container tracking-tighter drop-shadow-[0_0_8px_#00f2ff]">
              CARO GAME
            </h1>
          </Link>
        </div>

        <nav className="flex-1 space-y-2">
          {menuItems.map((item) => {
            const target = item.to === '/profile' ? profileLink : item.to;
            return (
              <NavLink
                key={item.to}
                to={target}
                className={({ isActive }) =>
                  cn(
                    'w-full flex items-center gap-4 py-3 px-4 transition-all duration-300 rounded group',
                    isActive
                      ? 'text-primary-container bg-primary-container/10 border-r-2 border-primary-container'
                      : 'text-on-surface-variant hover:text-primary-container hover:bg-surface-variant/50',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <item.icon
                      size={20}
                      className={
                        isActive
                          ? 'text-primary-container'
                          : 'text-on-surface-variant group-hover:text-primary-container transition-colors'
                      }
                    />
                    <span className="font-display font-medium">{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="pt-8 border-t border-outline-variant/20">
          <Link to={profileLink} className="flex items-center gap-3 mb-8 px-4">
            <div className="relative w-12 h-12 rounded-full border-2 border-primary-container/50 overflow-hidden bg-surface-container shadow-[0_0_10px_rgba(0,242,255,0.2)] flex items-center justify-center font-display font-bold text-primary-container">
              {user?.avatar_url ? (
                <img
                  src={user.avatar_url}
                  alt={user.username ?? 'avatar'}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : user?.username ? (
                user.username.slice(0, 2).toUpperCase()
              ) : (
                '??'
              )}
            </div>
            <div className="min-w-0">
              <p className="font-bold text-primary-container tracking-tight text-sm truncate">
                {user?.username ?? 'GUEST'}
              </p>
              <p className="text-[10px] font-mono text-on-surface-variant uppercase">
                ELO: {user?.rating ?? '—'}
              </p>
            </div>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-4 py-3 px-4 text-on-surface-variant hover:text-red-400 transition-all duration-300 group"
          >
            <LogOut size={20} className="group-hover:translate-x-1 transition-transform" />
            <span className="font-display font-medium">Logout</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 ml-64 min-h-screen relative overflow-hidden bg-[radial-gradient(circle_at_50%_0%,rgba(0,242,255,0.05),transparent)]">
        <main className="p-12 relative z-10 no-scrollbar">{children}</main>

        <div className="fixed -top-40 -right-40 w-96 h-96 bg-primary-container/5 rounded-full blur-[100px] pointer-events-none" />
        <div className="fixed bottom-40 -left-40 w-96 h-96 bg-secondary-container/5 rounded-full blur-[100px] pointer-events-none" />
      </div>
    </div>
  );
}
