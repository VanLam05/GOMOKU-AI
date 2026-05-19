import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { User, Lock, ArrowRight, Gamepad2, Globe, Fingerprint, Loader2 } from 'lucide-react';
import { CyberDecorations, BackgroundImage } from '../Shared/CyberDecorations';
import { useAuth } from '../../auth/AuthContext';
import { ApiError } from '../../lib/api';

interface LocationState {
  from?: { pathname?: string };
}

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fromPath =
    (location.state as LocationState | null)?.from?.pathname ?? '/menu';

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!identifier.trim() || !password) {
      setError('Do not leave any fields empty.');
      return;
    }
    setSubmitting(true);
    try {
      await login(identifier.trim(), password);
      navigate(fromPath, { replace: true });
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : 'Unable to reach the grid. Try again.';
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden">
      <CyberDecorations />
      <BackgroundImage
        src="https://lh3.googleusercontent.com/aida-public/AB6AXuC5ikYjVYXFuFNZUKgRYxwiumzd1UA0s7ZCuTj8CJOCzcfEeL65vqrlEFgETdN9t02sMClc2u3t221V_lmzDWiLIRZQRyZ6QAWhpsgDVw5lq6x34opYmp3A-aVx593zMbmox1gg2d4QeuKhTziPNPlK4aUCpBRmctYT3eaP-Dstmj3j7NtB9mmBzvRjkZSQH7alJWFfmJ64mT6xXPn7QKqfneuqPEjHToxVYZzUkddR3hsFnhJiSN2La3o3-Y-2UQCjPOftAArf1Q0"
        alt="Cybernetic control room"
      />

      <main className="relative z-20 w-full max-w-[480px]">
        <div className="glass-panel p-8 md:p-12 rounded-xl relative overflow-hidden">
          <div className="text-center mb-12">
            <h1 className="font-display text-4xl md:text-5xl font-black text-primary-container tracking-tighter neon-text-cyan mb-1">
              CARO GAME
            </h1>
            <p className="font-mono text-xs text-on-surface-variant tracking-[0.2em] uppercase">
              Tactical Neural Interface
            </p>
          </div>

          <form className="space-y-8" onSubmit={handleSubmit} noValidate>
            <div className="space-y-2">
              <label htmlFor="login-id" className="font-mono text-sm text-primary-container/80 flex items-center gap-2">
                <User size={16} />
                EMAIL / USERNAME
              </label>
              <div className="relative group">
                <input
                  id="login-id"
                  type="text"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Enter your email / username"
                  className="w-full bg-surface-container/50 border-b-2 border-outline-variant focus:border-primary-container transition-all duration-300 text-on-surface py-3 px-1 font-sans placeholder:text-outline-variant outline-none"
                />
                <div className="absolute bottom-0 left-0 h-[2px] w-0 bg-primary-container group-focus-within:w-full transition-all duration-500 shadow-[0_0_8px_#00f2ff]" />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <label htmlFor="login-password" className="font-mono text-sm text-primary-container/80 flex items-center gap-2">
                  <Lock size={16} />
                  PASSWORD
                </label>
              </div>
              <div className="relative group">
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-surface-container/50 border-b-2 border-outline-variant focus:border-primary-container transition-all duration-300 text-on-surface py-3 px-1 font-sans placeholder:text-outline-variant outline-none"
                />
                <div className="absolute bottom-0 left-0 h-[2px] w-0 bg-primary-container group-focus-within:w-full transition-all duration-500 shadow-[0_0_8px_#00f2ff]" />
              </div>
            </div>

            {error && (
              <p
                role="alert"
                className="font-mono text-xs text-red-400 bg-red-500/10 border border-red-500/30 px-3 py-2 rounded"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-4 bg-primary-container text-black font-display text-xl font-bold rounded-lg hover:scale-[1.02] active:scale-95 transition-all duration-200 shadow-[0_0_20px_rgba(0,242,255,0.4)] hover:shadow-[0_0_35px_rgba(0,242,255,0.6)] group flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:scale-100"
            >
              {submitting ? (
                <>
                  <Loader2 className="animate-spin" />
                  CONNECTING…
                </>
              ) : (
                <>
                  LOGIN
                  <ArrowRight className="group-hover:translate-x-1 transition-transform" />
                </>
              )}
            </button>
          </form>

          <div className="mt-12 text-center space-y-6">

            <div className="flex justify-center gap-6">
              {[Gamepad2, Globe, Fingerprint].map((Icon, i) => (
                <button
                  key={i}
                  type="button"
                  disabled
                  title="External providers coming soon"
                  className="p-3 glass-panel rounded-full hover:bg-primary-container/10 transition-colors border-outline-variant/50 border group disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Icon className="text-on-surface group-hover:text-primary-container transition-colors" size={20} />
                </button>
              ))}
            </div>

            <p className="font-sans text-sm text-on-surface-variant">
              You don't have an account?
              <Link
                to="/register"
                className="text-secondary-container hover:text-secondary-fixed font-bold transition-colors ml-2 hover:underline"
              >
                Register new account
              </Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
