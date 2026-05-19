import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, User, Lock, ShieldCheck, ArrowLeft, Loader2 } from 'lucide-react';
import { CyberDecorations } from '../Shared/CyberDecorations';
import { useAuth } from '../../auth/AuthContext';
import { ApiError } from '../../lib/api';

export default function Register() {
  const navigate = useNavigate();
  const { register } = useAuth();
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const trimmedEmail = email.trim();
    const trimmedUsername = username.trim();
    if (!trimmedEmail || !trimmedUsername || !password) {
      setError('Email, username, and password are required.');
      return;
    }
    if (password.length < 4) {
      setError('Password must be at least 4 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await register({ email: trimmedEmail, username: trimmedUsername, password });
      navigate('/menu', { replace: true });
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : 'Registration failed. Try again.';
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden">
      <CyberDecorations />

      <main className="w-full max-w-[480px] z-10">
        <div className="text-center mb-12">
          <h1 className="font-display text-4xl md:text-5xl font-black text-primary-container drop-shadow-[0_0_12px_#00f2ff] tracking-tighter uppercase mb-1">
            CARO GAME
          </h1>
          <p className="font-mono text-sm text-on-surface-variant tracking-widest uppercase">
            Initializing Registration Sequence
          </p>
        </div>

        <div className="glass-panel p-8 rounded-xl border border-outline-variant/30 shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 right-0 w-24 h-[1px] bg-gradient-to-l from-primary-container to-transparent opacity-50" />
          <div className="absolute top-0 right-0 h-24 w-[1px] bg-gradient-to-b from-primary-container to-transparent opacity-50" />

          <form className="space-y-8" onSubmit={handleSubmit} noValidate>
            <div className="space-y-2">
              <label htmlFor="reg-email" className="font-mono text-xs text-on-surface-variant flex items-center gap-2">
                <Mail size={14} />
                EMAIL ADDRESS
              </label>
              <input
                id="reg-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="user@gmail.com"
                className="w-full bg-surface-container/50 border-0 border-b-2 border-outline-variant py-3 px-4 text-on-surface placeholder:text-outline focus:ring-0 focus:border-primary-container outline-none transition-all duration-300 font-mono text-sm"
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="reg-username" className="font-mono text-xs text-on-surface-variant flex items-center gap-2">
                <User size={14} />
                USERNAME
              </label>
              <input
                id="reg-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="username"
                className="w-full bg-surface-container/50 border-0 border-b-2 border-outline-variant py-3 px-4 text-on-surface placeholder:text-outline focus:ring-0 focus:border-primary-container outline-none transition-all duration-300 font-mono text-sm"
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="reg-password" className="font-mono text-xs text-on-surface-variant flex items-center gap-2">
                <Lock size={14} />
                PASSWORD
              </label>
              <input
                id="reg-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-surface-container/50 border-0 border-b-2 border-outline-variant py-3 px-4 text-on-surface placeholder:text-outline focus:ring-0 focus:border-primary-container outline-none transition-all duration-300 font-mono text-sm"
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="reg-confirm" className="font-mono text-xs text-on-surface-variant flex items-center gap-2">
                <ShieldCheck size={14} />
                CONFIRM PASSWORD
              </label>
              <input
                id="reg-confirm"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-surface-container/50 border-0 border-b-2 border-outline-variant py-3 px-4 text-on-surface placeholder:text-outline focus:ring-0 focus:border-primary-container outline-none transition-all duration-300 font-mono text-sm"
              />
            </div>

            {error && (
              <p
                role="alert"
                className="font-mono text-xs text-red-400 bg-red-500/10 border border-red-500/30 px-3 py-2 rounded"
              >
                {error}
              </p>
            )}

            <div className="pt-4">
              <button
                type="submit"
                disabled={submitting}
                className="w-full bg-primary-container text-black font-display text-xl py-4 rounded-lg transition-all duration-300 font-bold tracking-tight mb-8 hover:shadow-[0_0_25px_#00f2ff] hover:-translate-y-0.5 active:translate-y-0 flex items-center justify-center gap-3 disabled:opacity-60 disabled:hover:translate-y-0 disabled:cursor-not-allowed"
              >
                {submitting ? (
                  <>
                    <Loader2 className="animate-spin" />
                    CREATING ACCOUNT…
                  </>
                ) : (
                  'REGISTER'
                )}
              </button>

              <div className="flex flex-col items-center gap-6">
                <Link
                  to="/login"
                  className="font-mono text-sm text-on-surface-variant hover:text-primary-container transition-colors flex items-center gap-2 group underline"
                >
                  <ArrowLeft size={18} className="group-hover:-translate-x-1 transition-transform" />
                  BACK TO LOGIN
                </Link>
               
              </div>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}
