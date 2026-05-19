import { useParams, useNavigate, Navigate } from 'react-router-dom';
import Arena from '../components/Game/Arena';

const VALID_MODES = new Set(['ai', 'offline', 'online']);

export default function PlayPage() {
  const params = useParams();
  const navigate = useNavigate();

  if (!params.mode || !VALID_MODES.has(params.mode)) {
    return <Navigate to="/menu" replace />;
  }

  const mode = params.mode as 'ai' | 'offline' | 'online';

  // /play/ai/foo or /play/offline/bar don't make sense — drop the extra segment.
  if (mode !== 'online' && params.roomId) {
    return <Navigate to={`/play/${mode}`} replace />;
  }

  return (
    <Arena
      mode={mode}
      roomId={params.roomId}
      onExit={() => navigate(mode === 'online' ? '/lobby' : '/menu')}
    />
  );
}
