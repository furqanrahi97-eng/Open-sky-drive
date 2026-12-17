import { useEffect, useRef, useState } from 'react';
import {
  FileText,
  Globe,
  Image as ImageIcon,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Play,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  ChatMessage,
  ModelConfig,
  MultimodalAttachment,
  UserPreferences,
} from '../../shared/types.ts';
import { HolographicOrb, deriveOrbState } from './HolographicOrb.tsx';

export function FloatingAssistant({
  preferences,
  configs,
  activeConfigId,
  messages,
  listening,
  speaking,
  sending,
  streamingText,
  onStartVoice,
  onStopVoice,
  onSendPrompt,
  onSelectConfig,
  onUpdatePreferences,
  onOpenDashboard,
  onNotify,
}: {
  preferences: UserPreferences;
  configs: ModelConfig[];
  activeConfigId: string;
  messages: ChatMessage[];
  listening: boolean;
  speaking: boolean;
  sending: boolean;
  streamingText: string;
  onStartVoice: () => void;
  onStopVoice: () => void;
  onSendPrompt: (
    prompt: string,
    opts?: { configId?: string; attachments?: MultimodalAttachment[] }
  ) => Promise<void>;
  onSelectConfig: (configId: string) => Promise<void>;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  onOpenDashboard: () => void;
  onNotify: (msg: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [pos, setPos] = useState({ x: preferences.floatingX || 24, y: preferences.floatingY || 24 });
  const [input, setInput] = useState('');
  const [webSearchMode, setWebSearchMode] = useState(false);
  const [attachments, setAttachments] = useState<MultimodalAttachment[]>([]);

  const dragRef = useRef<{
    dragging: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ dragging: false, moved: false, startX: 0, startY: 0, origX: 24, origY: 24 });

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setPos({
      x: Number.isFinite(preferences.floatingX) ? preferences.floatingX : 24,
      y: Number.isFinite(preferences.floatingY) ? preferences.floatingY : 24,
    });
  }, [preferences.floatingX, preferences.floatingY]);

  if (!preferences.floatingEnabled) {
    return null;
  }

  const orbPx =
    preferences.floatingSize === 'compact'
      ? 54
      : preferences.floatingSize === 'large'
      ? 78
      : 64;

  const orbState = deriveOrbState({
    listening,
    speaking,
    activeTaskState: sending ? 'EXECUTING' : undefined,
  });

  const handlePointerDown = (e: React.PointerEvent) => {
    dragRef.current = {
      dragging: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current.dragging) return;
    const dx = dragRef.current.startX - e.clientX;
    const dy = dragRef.current.startY - e.clientY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragRef.current.moved = true;
    }
    const maxW = typeof window !== 'undefined' ? window.innerWidth - orbPx - 12 : 1200;
    const maxH = typeof window !== 'undefined' ? window.innerHeight - orbPx - 12 : 800;
    const nextX = Math.max(12, Math.min(maxW, dragRef.current.origX + dx));
    const nextY = Math.max(12, Math.min(maxH, dragRef.current.origY + dy));
    setPos({ x: nextX, y: nextY });
  };

  const handlePointerUp = () => {
    if (!dragRef.current.dragging) return;
    const wasMoved = dragRef.current.moved;
    dragRef.current.dragging = false;
    if (wasMoved) {
      onUpdatePreferences({ floatingX: Math.round(pos.x), floatingY: Math.round(pos.y) });
    } else {
      setExpanded((prev) => !prev);
    }
  };

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      onNotify('Image exceeds 4 MB limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setAttachments((prev) => [
        ...prev,
        {
          name: file.name,
          mimeType: file.type || 'image/png',
          kind: 'image',
          sizeBytes: file.size,
          base64Data: base64,
        },
      ]);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleDocFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setAttachments((prev) => [
      ...prev,
      {
        name: file.name,
        mimeType: file.type || 'text/plain',
        kind: 'document',
        sizeBytes: file.size,
        textExcerpt: text.slice(0, 6000),
      },
    ]);
    e.target.value = '';
  };

  const handleSend = async (customPrompt?: string) => {
    const raw = (customPrompt ?? input).trim();
    if (!raw && attachments.length === 0) return;
    const finalPrompt =
      webSearchMode && !raw.toLowerCase().startsWith('research ')
        ? `Research ${raw.startsWith('http') ? raw : `https://en.wikipedia.org/wiki/${encodeURIComponent(raw.replace(/\s+/g, '_'))}`}`
        : raw || 'Analyze the attached file';
    if (!customPrompt) setInput('');
    const currentAttachments = [...attachments];
    setAttachments([]);
    await onSendPrompt(finalPrompt, {
      configId: activeConfigId || undefined,
      attachments: currentAttachments,
    });
  };

  const recentMessages = messages.slice(-4);
  const opacityValue = Math.max(0.55, Math.min(1, preferences.floatingOpacity || 0.94));

  return (
    <div
      className="fixed z-50"
      style={{
        right: `${pos.x}px`,
        bottom: `${pos.y}px`,
      }}
    >
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleImageFile}
      />
      <input
        ref={docInputRef}
        type="file"
        accept=".txt,.md,.json,.csv,.py,.ts,.tsx,.js,.html,.xml"
        className="hidden"
        onChange={handleDocFile}
      />

      {expanded ? (
        <div
          style={{ opacity: opacityValue }}
          className="w-[340px] sm:w-[390px] rounded-2xl border border-sky-500/40 bg-[#070D1B]/95 backdrop-blur-xl shadow-2xl shadow-sky-950/60 overflow-hidden transition-all duration-200"
        >
          {/* Floating Panel Header */}
          <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between gap-2 bg-[#0B1120]/80">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
              <span className="font-display text-xs font-semibold text-slate-100 truncate">
                FURQUAN Floating Assistant
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={() => {
                  onOpenDashboard();
                  setExpanded(false);
                }}
                title="Open full dashboard"
                className="p-1.5 rounded-lg text-slate-400 hover:text-sky-400 hover:bg-slate-800/80"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setExpanded(false)}
                title="Minimize to holographic bubble"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/80"
              >
                <Minimize2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => {
                  setExpanded(false);
                  onUpdatePreferences({ floatingEnabled: false });
                  onNotify('Floating assistant hidden. Re-enable anytime in Privacy or Setup.');
                }}
                title="Close floating assistant"
                className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-slate-800/80"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Model Switcher + Quick Tools */}
          <div className="px-3.5 py-2.5 border-b border-slate-800/70 space-y-2 bg-[#050811]/60">
            <div className="flex items-center gap-2">
              <select
                aria-label="Floating model selector"
                value={activeConfigId}
                onChange={(e) => onSelectConfig(e.target.value)}
                className="flex-1 px-2.5 py-1.5 text-[11px] rounded-lg bg-[#0B1120] border border-slate-800 text-slate-200 focus:outline-none focus:border-sky-500 truncate"
              >
                {configs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label} ({c.healthStatus})
                  </option>
                ))}
              </select>
              <button
                onClick={listening ? onStopVoice : onStartVoice}
                className={`p-2 rounded-lg text-xs transition-colors ${
                  listening
                    ? 'bg-red-600 text-white'
                    : 'bg-sky-500/15 border border-sky-500/40 text-sky-300 hover:bg-sky-500/25'
                }`}
                title={listening ? 'Stop Voice' : 'Voice Conversation'}
              >
                {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => imageInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-md border border-slate-800 bg-[#0B1120] text-slate-300 hover:border-sky-500/50"
              >
                <ImageIcon className="w-3 h-3 text-sky-400" />
                Image
              </button>
              <button
                onClick={() => docInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-md border border-slate-800 bg-[#0B1120] text-slate-300 hover:border-sky-500/50"
              >
                <FileText className="w-3 h-3 text-sky-400" />
                Document
              </button>
              <button
                onClick={() => setWebSearchMode((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-md border ${
                  webSearchMode
                    ? 'border-sky-500 bg-sky-500/20 text-sky-300'
                    : 'border-slate-800 bg-[#0B1120] text-slate-300 hover:border-sky-500/50'
                }`}
              >
                <Globe className="w-3 h-3" />
                Web Search
              </button>
              <button
                onClick={() => handleSend('List workspace files and summarize active projects')}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-md border border-slate-800 bg-[#0B1120] text-slate-300 hover:border-sky-500/50"
              >
                <Play className="w-3 h-3 text-emerald-400" />
                Start Task
              </button>
            </div>
          </div>

          {/* Compact Conversation View */}
          <div className="p-3.5 space-y-2.5 max-h-56 overflow-y-auto">
            {recentMessages.length === 0 && !streamingText ? (
              <div className="py-4 flex flex-col items-center text-center">
                <HolographicOrb state={orbState} compact />
                <p className="text-[11px] text-slate-400 mt-1">
                  Ask AI, inspect files, search the web, or start a cross-device task.
                </p>
              </div>
            ) : (
              <>
                {recentMessages.map((m) => (
                  <div
                    key={m.id}
                    className={`p-2.5 rounded-xl text-[11px] leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-sky-500/15 border border-sky-500/30 text-slate-100 ml-5'
                        : 'bg-[#050811] border border-slate-800 text-slate-200 mr-5'
                    }`}
                  >
                    <div className="text-[10px] text-slate-400 mb-0.5 font-mono">
                      {m.role === 'user' ? 'You' : m.provider || 'FURQUAN AI'}
                    </div>
                    <div className="whitespace-pre-wrap">{m.content}</div>
                  </div>
                ))}
                {streamingText && (
                  <div className="p-2.5 rounded-xl text-[11px] leading-relaxed bg-[#050811] border border-sky-500/40 text-slate-200 mr-5">
                    <div className="text-[10px] text-sky-400 mb-0.5 font-mono">Streaming...</div>
                    <div className="whitespace-pre-wrap">{streamingText}</div>
                  </div>
                )}
              </>
            )}
          </div>

          {attachments.length > 0 && (
            <div className="px-3.5 pb-1 flex flex-wrap gap-1.5">
              {attachments.map((att, idx) => (
                <span
                  key={`${att.name}-${idx}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 text-[10px] text-sky-300"
                >
                  {att.name}
                  <button
                    onClick={() => setAttachments((p) => p.filter((_, i) => i !== idx))}
                    className="text-slate-400 hover:text-white"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Input Bar */}
          <div className="p-3 border-t border-slate-800/80 flex items-center gap-2 bg-[#0B1120]/70">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSend()}
              placeholder={webSearchMode ? 'Enter URL or topic to search...' : 'Ask FURQUAN AI...'}
              className="flex-1 px-3 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-100 focus:outline-none focus:border-sky-500"
            />
            <button
              onClick={() => handleSend()}
              disabled={sending || (!input.trim() && attachments.length === 0)}
              className="p-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 disabled:opacity-50"
              aria-label="Send from floating assistant"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
      ) : (
        <button
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          style={{
            width: `${orbPx}px`,
            height: `${orbPx}px`,
            opacity: opacityValue,
          }}
          title="FURQUAN AI Floating Assistant (Drag to move, click to open)"
          className="rounded-full border border-sky-400/60 bg-[#050811]/90 backdrop-blur-md shadow-lg shadow-sky-500/25 flex items-center justify-center cursor-grab active:cursor-grabbing hover:border-sky-300 transition-transform hover:scale-105 select-none"
        >
          <svg viewBox="0 0 100 100" className="w-full h-full p-1.5" aria-hidden="true">
            <defs>
              <radialGradient id="floatingBubbleCore" cx="40%" cy="35%" r="60%">
                <stop offset="0%" stopColor="#E0F2FE" stopOpacity="0.95" />
                <stop offset="45%" stopColor="#0EA5E9" stopOpacity="0.85" />
                <stop offset="100%" stopColor="#1D4ED8" stopOpacity="0.3" />
              </radialGradient>
            </defs>
            <circle
              cx="50"
              cy="50"
              r="42"
              fill="none"
              stroke="rgba(56, 189, 248, 0.5)"
              strokeWidth="1.8"
              strokeDasharray="12 8"
              className="orb-ring-cw"
              style={{ transformOrigin: '50px 50px' }}
            />
            <circle
              cx="50"
              cy="50"
              r="28"
              fill="url(#floatingBubbleCore)"
              className={listening || sending ? 'orb-active' : 'orb-idle'}
              style={{ transformOrigin: '50px 50px' }}
            />
          </svg>
        </button>
      )}
    </div>
  );
}
