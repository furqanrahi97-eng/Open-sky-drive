import type { TaskState } from '../../shared/types.ts';

export type OrbVisualState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'working'
  | 'waiting'
  | 'completed'
  | 'error';

export function deriveOrbState(params: {
  listening: boolean;
  speaking: boolean;
  activeTaskState?: TaskState;
}): OrbVisualState {
  if (params.listening) return 'listening';
  if (params.speaking) return 'working';
  switch (params.activeTaskState) {
    case 'UNDERSTANDING':
    case 'PLANNING':
      return 'thinking';
    case 'WAITING_FOR_PERMISSION':
      return 'waiting';
    case 'EXECUTING':
    case 'VERIFYING':
      return 'working';
    case 'COMPLETED':
      return 'completed';
    case 'FAILED':
      return 'error';
    default:
      return 'idle';
  }
}

const STATE_LABELS: Record<OrbVisualState, string> = {
  idle: 'Ready for instructions',
  listening: 'Listening to microphone',
  thinking: 'Analyzing and planning',
  working: 'Executing verified steps',
  waiting: 'Awaiting your confirmation',
  completed: 'Task verified and complete',
  error: 'Execution error detected',
};

const STATE_COLORS: Record<OrbVisualState, { primary: string; secondary: string; ring: string }> = {
  idle: { primary: '#0EA5E9', secondary: '#1D4ED8', ring: 'rgba(56, 189, 248, 0.35)' },
  listening: { primary: '#38BDF8', secondary: '#0284C7', ring: 'rgba(56, 189, 248, 0.6)' },
  thinking: { primary: '#60A5FA', secondary: '#2563EB', ring: 'rgba(96, 165, 250, 0.5)' },
  working: { primary: '#0EA5E9', secondary: '#0369A1', ring: 'rgba(14, 165, 233, 0.65)' },
  waiting: { primary: '#F59E0B', secondary: '#B45309', ring: 'rgba(245, 158, 11, 0.55)' },
  completed: { primary: '#10B981', secondary: '#047857', ring: 'rgba(16, 185, 129, 0.55)' },
  error: { primary: '#EF4444', secondary: '#B91C1C', ring: 'rgba(239, 68, 68, 0.55)' },
};

export function HolographicOrb({
  state,
  compact = false,
}: {
  state: OrbVisualState;
  compact?: boolean;
}) {
  const palette = STATE_COLORS[state];
  const sizeClass = compact ? 'w-32 h-32' : 'w-48 h-48 sm:w-56 sm:h-56';
  const isActive = state === 'listening' || state === 'thinking' || state === 'working';

  return (
    <div className="flex flex-col items-center justify-center select-none">
      <div className={`relative flex items-center justify-center ${sizeClass}`}>
        <div
          className={`absolute inset-2 rounded-full transition-opacity duration-300 ${
            isActive ? 'orb-active' : 'orb-idle'
          }`}
          style={{
            background: `radial-gradient(circle at 38% 35%, ${palette.primary}55, ${palette.secondary}22 55%, transparent 72%)`,
          }}
        />
        <svg
          viewBox="0 0 220 220"
          className="w-full h-full relative z-10"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id="furquanCore" cx="40%" cy="35%" r="60%">
              <stop offset="0%" stopColor="#E0F2FE" stopOpacity="0.95" />
              <stop offset="35%" stopColor={palette.primary} stopOpacity="0.85" />
              <stop offset="75%" stopColor={palette.secondary} stopOpacity="0.55" />
              <stop offset="100%" stopColor="#050811" stopOpacity="0.1" />
            </radialGradient>
          </defs>

          <g className="orb-ring-cw" style={{ transformOrigin: '110px 110px' }}>
            <circle
              cx="110"
              cy="110"
              r="96"
              fill="none"
              stroke={palette.ring}
              strokeWidth="1.2"
              strokeDasharray="16 10 4 10"
            />
          </g>

          <g className="orb-ring-ccw" style={{ transformOrigin: '110px 110px' }}>
            <circle
              cx="110"
              cy="110"
              r="78"
              fill="none"
              stroke={palette.primary}
              strokeOpacity="0.45"
              strokeWidth="1"
              strokeDasharray="36 14"
            />
            <circle cx="188" cy="110" r="2.5" fill={palette.primary} />
            <circle cx="32" cy="110" r="2.5" fill={palette.primary} />
          </g>

          <circle
            cx="110"
            cy="110"
            r="54"
            fill="url(#furquanCore)"
            className={isActive ? 'orb-active' : 'orb-idle'}
            style={{ transformOrigin: '110px 110px' }}
          />
          <circle
            cx="110"
            cy="110"
            r="54"
            fill="none"
            stroke="#BAE6FD"
            strokeOpacity="0.35"
            strokeWidth="1"
          />
        </svg>
      </div>
      <p className="mt-3 text-sm font-medium text-slate-200 tracking-wide">
        {STATE_LABELS[state]}
      </p>
    </div>
  );
}
