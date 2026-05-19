import { useCallback, useRef, useState } from 'react';
import { Shield, Image as ImageIcon, Edit, Loader2 } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';

function initials(name: string | null | undefined): string {
  if (!name) return '??';
  return name.slice(0, 2).toUpperCase();
}

// Resize an image File to a square JPEG of the given size (default 256px).
async function resizeImage(file: File, size = 256, quality = 0.85): Promise<string> {
  const dataUrl: string = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
  const img: HTMLImageElement = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error('Could not decode image'));
    i.src = dataUrl;
  });

  // Center-crop to a square then scale to `size`.
  const minSide = Math.min(img.width, img.height);
  const sx = (img.width - minSide) / 2;
  const sy = (img.height - minSide) / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported');
  ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
  return canvas.toDataURL('image/jpeg', quality);
}

export default function Settings() {
  const { user, refresh } = useAuth();

  // ── Avatar ──
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [avatarMessage, setAvatarMessage] = useState<string | null>(null);

  const handleAvatarPick = () => {
    fileInputRef.current?.click();
  };

  const handleAvatarChange = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      // Reset the value so the same file can be picked again later.
      event.target.value = '';
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        setAvatarError('Please select an image file (PNG, JPEG, WebP, GIF).');
        return;
      }
      setAvatarError(null);
      setAvatarMessage(null);
      setAvatarUploading(true);
      try {
        const dataUrl = await resizeImage(file, 256, 0.85);
        await api.post<{ ok: boolean; avatar_url: string | null }>(
          '/api/account/avatar',
          { avatar: dataUrl },
        );
        await refresh();
        setAvatarMessage('Avatar updated.');
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'Could not upload avatar.';
        setAvatarError(msg);
      } finally {
        setAvatarUploading(false);
      }
    },
    [refresh],
  );

  // ── Change password ──
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwSubmitting, setPwSubmitting] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwMessage, setPwMessage] = useState<string | null>(null);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwMessage(null);
    if (!oldPw || !newPw) {
      setPwError('Please fill in both password fields.');
      return;
    }
    if (newPw.length < 4) {
      setPwError('New password must be at least 4 characters.');
      return;
    }
    if (newPw !== confirmPw) {
      setPwError('Confirmation does not match the new password.');
      return;
    }
    setPwSubmitting(true);
    try {
      await api.post<{ ok: boolean }>('/api/account/change-password', {
        old_password: oldPw,
        new_password: newPw,
      });
      setOldPw('');
      setNewPw('');
      setConfirmPw('');
      setPwMessage('Password updated. Use the new one next time you log in.');
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Could not change password.';
      setPwError(msg);
    } finally {
      setPwSubmitting(false);
    }
  };

  const avatarSrc = user?.avatar_url || null;

  return (
    <div className="space-y-12">
      <header className="space-y-2">
        <h1 className="font-display text-5xl font-black text-primary-container tracking-tighter shadow-sm mb-4">
          SETTINGS
        </h1>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
        {/* Avatar */}
        <section className="glass-panel p-8 rounded-xl relative overflow-hidden group">
            <div className="absolute -top-12 -right-12 w-32 h-32 bg-primary-container/5 rounded-full blur-[60px] group-hover:bg-primary-container/10 transition-colors" />
            <div className="flex items-center gap-3 mb-8">
              <ImageIcon className="text-primary-container" size={24} />
              <h2 className="font-display text-xl font-bold text-white tracking-widest uppercase">
                Profile Avatar
              </h2>
            </div>

            <div className="flex flex-col items-center">
              <button
                type="button"
                onClick={handleAvatarPick}
                disabled={avatarUploading}
                className="relative mb-10 group/avatar cursor-pointer disabled:cursor-wait"
                aria-label="Change avatar"
              >
                <div className="w-36 h-36 rounded-full border-4 border-primary-container p-1 shadow-[0_0_20px_rgba(0,242,255,0.3)] transition-all group-hover/avatar:shadow-[0_0_35px_rgba(0,242,255,0.5)]">
                  {avatarSrc ? (
                    <img
                      src={avatarSrc}
                      alt="Current avatar"
                      className="w-full h-full rounded-full object-cover bg-surface-container/50 filter saturate-[1.1] contrast-[1.1]"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-full h-full rounded-full bg-surface-container/70 flex items-center justify-center font-display text-3xl font-bold text-primary-container">
                      {initials(user?.username)}
                    </div>
                  )}
                </div>
                <div className="absolute bottom-1 right-1 bg-secondary-container p-3 rounded-full shadow-2xl scale-100 group-hover/avatar:scale-110 transition-transform">
                  {avatarUploading ? (
                    <Loader2 className="text-white animate-spin" size={16} />
                  ) : (
                    <Edit className="text-white" size={16} />
                  )}
                </div>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={handleAvatarChange}
              />

              <button
                type="button"
                onClick={handleAvatarPick}
                disabled={avatarUploading}
                className="w-full py-4 bg-surface-variant hover:bg-primary-container hover:text-black transition-all duration-500 font-mono text-xs font-bold tracking-[0.3em] rounded-lg border border-outline-variant/30 uppercase disabled:opacity-50"
              >
                {avatarUploading ? 'UPLOADING…' : 'CHANGE AVATAR'}
              </button>

              {avatarError && (
                <p className="mt-4 text-xs text-red-400 font-mono uppercase tracking-widest text-center">
                  {avatarError}
                </p>
              )}
              {avatarMessage && (
                <p className="mt-4 text-xs text-primary-container font-mono uppercase tracking-widest text-center">
                  {avatarMessage}
                </p>
              )}
            </div>
        </section>

        {/* Change password */}
        <section className="glass-panel p-8 rounded-xl">
            <div className="flex items-center gap-3 mb-8">
              <Shield className="text-secondary-fixed-dim" size={24} />
              <h2 className="font-display text-xl font-bold text-white tracking-widest uppercase">
                Change Password
              </h2>
            </div>

            <form className="space-y-6" onSubmit={handleChangePassword}>
              <div className="space-y-2">
                <label className="font-mono text-[10px] text-on-surface-variant uppercase tracking-[0.2em] px-1">
                  Old Password
                </label>
                <input
                  type="password"
                  value={oldPw}
                  onChange={(e) => setOldPw(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  className="w-full bg-surface-container border-b-2 border-outline-variant focus:border-primary-container shadow-inner p-3 text-on-surface outline-none transition-all duration-300 font-mono"
                />
              </div>
              <div className="space-y-2">
                <label className="font-mono text-[10px] text-on-surface-variant uppercase tracking-[0.2em] px-1">
                  New Password
                </label>
                <input
                  type="password"
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="new-password"
                  className="w-full bg-surface-container border-b-2 border-outline-variant focus:border-primary-container shadow-inner p-3 text-on-surface outline-none transition-all duration-300 font-mono"
                />
              </div>
              <div className="space-y-2">
                <label className="font-mono text-[10px] text-on-surface-variant uppercase tracking-[0.2em] px-1">
                  Confirm Password
                </label>
                <input
                  type="password"
                  value={confirmPw}
                  onChange={(e) => setConfirmPw(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="new-password"
                  className="w-full bg-surface-container border-b-2 border-outline-variant focus:border-primary-container shadow-inner p-3 text-on-surface outline-none transition-all duration-300 font-mono"
                />
              </div>

              {pwError && (
                <p className="text-xs text-red-400 font-mono uppercase tracking-widest">
                  {pwError}
                </p>
              )}
              {pwMessage && (
                <p className="text-xs text-primary-container font-mono uppercase tracking-widest">
                  {pwMessage}
                </p>
              )}

              <button
                type="submit"
                disabled={pwSubmitting}
                className="w-full py-4 mt-4 border border-secondary-container text-secondary-fixed-dim hover:bg-secondary-container/10 transition-all font-mono text-xs font-bold tracking-[0.2em] rounded-lg uppercase shadow-[0_0_15px_rgba(255,0,229,0.1)] disabled:opacity-50 disabled:cursor-wait inline-flex items-center justify-center gap-2"
              >
                {pwSubmitting && <Loader2 className="animate-spin" size={14} />}
                {pwSubmitting ? 'UPDATING…' : 'UPDATE SECURITY'}
              </button>
            </form>
        </section>
      </div>
    </div>
  );
}
