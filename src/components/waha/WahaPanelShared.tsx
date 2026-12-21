import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  AlertTriangle,
  CheckCheck,
  FileText,
  Film,
  Image as ImageIcon,
  KeyRound,
  Mic,
  Paperclip,
  Shuffle,
  WifiOff,
} from 'lucide-react';
import { WahaBase64Media } from '../../utils/wahaClient';

const PREVIEW_TIME_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * Formats WAHA server uptime duration (ms or seconds) into a concise Indonesian label.
 */
export function formatWahaUptime(rawUptime?: number): string | null {
  if (typeof rawUptime !== 'number' || !Number.isFinite(rawUptime) || rawUptime <= 0) {
    return null;
  }
  // WAHA /api/server/status typically returns uptime in milliseconds,
  // but small integer values (< 1e6 and > 0) might be seconds on older builds;
  // handle ms cleanly when >= 1000.
  const totalSec = rawUptime >= 1000 ? Math.floor(rawUptime / 1000) : Math.floor(rawUptime);
  if (totalSec < 60) return `${totalSec} dtk`;
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);

  if (days > 0) return `${days}h ${hours}j`;
  if (hours > 0) return `${hours}j ${minutes}m`;
  return `${minutes} mnt`;
}

/**
 * Closes a nested WAHA sub-modal on Escape before parent modal handles Escape.
 */
export function useModalEscape(isOpen: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen]);
}

export type WahaPanelConnectionState =
  | 'checking'
  | 'connected'
  | 'auth_required'
  | 'offline';

interface WahaSessionGuardBannerProps {
  connectionState?: WahaPanelConnectionState;
  serverOnline?: boolean;
  activeSession: string;
  sessionStatus?: string;
  onNavigateTab?: (tab: 'devices' | 'settings') => void;
}

export const WahaSessionGuardBanner: React.FC<WahaSessionGuardBannerProps> = React.memo(({
  connectionState,
  serverOnline,
  activeSession,
  sessionStatus,
  onNavigateTab,
}) => {
  if (connectionState === 'auth_required') {
    return (
      <div className="p-3 rounded-xl bg-amber-950/60 border border-amber-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
        <div className="flex items-start sm:items-center gap-2.5 text-amber-200 min-w-0">
          <KeyRound className="w-4 h-4 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
          <span className="leading-snug break-words">
            Server WAHA membutuhkan <code className="font-mono font-semibold">X-Api-Key</code> yang valid. Masukkan API Key di bar koneksi atas atau menu Pengaturan.
          </span>
        </div>
        {onNavigateTab && (
          <button
            type="button"
            onClick={() => onNavigateTab('settings')}
            className="w-full sm:w-auto min-h-[38px] px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs shrink-0 cursor-pointer transition-colors"
          >
            Pengaturan API
          </button>
        )}
      </div>
    );
  }

  const isOffline =
    connectionState === 'offline' ||
    (connectionState === undefined && serverOnline === false);

  if (isOffline) {
    return (
      <div className="p-3 rounded-xl bg-rose-950/80 border border-rose-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
        <div className="flex items-start sm:items-center gap-2.5 text-rose-200 min-w-0">
          <WifiOff className="w-4 h-4 text-rose-400 shrink-0 mt-0.5 sm:mt-0" />
          <span className="leading-snug break-words">
            Server WAHA tidak dapat dihubungi. Periksa URL server atau konfigurasi CORS.
          </span>
        </div>
        {onNavigateTab && (
          <button
            type="button"
            onClick={() => onNavigateTab('settings')}
            className="w-full sm:w-auto min-h-[38px] px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs shrink-0 cursor-pointer transition-colors"
          >
            Pengaturan Server
          </button>
        )}
      </div>
    );
  }

  if (connectionState === 'checking') {
    return null;
  }

  if (sessionStatus && sessionStatus !== 'WORKING') {
    return (
      <div className="p-3 rounded-xl bg-amber-950/60 border border-amber-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
        <div className="flex items-start sm:items-center gap-2.5 text-amber-200 min-w-0">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
          <span className="leading-snug break-words">
            Perangkat <code className="font-mono font-semibold">{activeSession}</code> berstatus{' '}
            <code className="font-mono font-semibold">{sessionStatus}</code> (perlu{' '}
            <code className="font-mono">WORKING</code> agar pengiriman dan sinkronisasi berjalan).
          </span>
        </div>
        {onNavigateTab && (
          <button
            type="button"
            onClick={() => onNavigateTab('devices')}
            className="w-full sm:w-auto min-h-[38px] px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs shrink-0 cursor-pointer transition-colors"
          >
            Buka Perangkat &amp; QR
          </button>
        )}
      </div>
    );
  }

  return null;
});

export type WahaPreviewMediaType = 'auto' | 'image' | 'file' | 'video' | 'voice';

interface WhatsAppPreviewBubbleProps {
  recipientLabel: string;
  renderedText: string;
  hasSpintax?: boolean;
  onShuffleSpintax?: () => void;
  mediaUrl?: string;
  mediaFile?: WahaBase64Media | null;
  mediaType?: WahaPreviewMediaType;
  isTyping?: boolean;
  compact?: boolean;
  subtitle?: string;
}

function getInitials(label: string): string {
  const cleaned = (label || 'WA').trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return cleaned.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'WA';
}

function looksLikeImageUrl(url: string, mediaType?: WahaPreviewMediaType): boolean {
  if (mediaType === 'image') return true;
  if (mediaType === 'file' || mediaType === 'video' || mediaType === 'voice') return false;
  const clean = url.split('?')[0].split('#')[0].toLowerCase();
  return /\.(jpg|jpeg|png|webp|gif|bmp)$/i.test(clean);
}

function looksLikeVideoUrl(url: string, mediaType?: WahaPreviewMediaType): boolean {
  if (mediaType === 'video') return true;
  if (mediaType && mediaType !== 'auto') return false;
  const clean = url.split('?')[0].split('#')[0].toLowerCase();
  return /\.(mp4|mov|webm|mkv|m4v|3gp)$/i.test(clean);
}

function looksLikeVoiceUrl(url: string, mediaType?: WahaPreviewMediaType): boolean {
  if (mediaType === 'voice') return true;
  if (mediaType && mediaType !== 'auto') return false;
  const clean = url.split('?')[0].split('#')[0].toLowerCase();
  return /\.(ogg|opus|mp3|wav|m4a|aac)$/i.test(clean);
}

export const WhatsAppPreviewBubble: React.FC<WhatsAppPreviewBubbleProps> = React.memo(({
  recipientLabel,
  renderedText,
  hasSpintax = false,
  onShuffleSpintax,
  mediaUrl,
  mediaFile,
  mediaType = 'auto',
  isTyping = false,
  compact = false,
  subtitle,
}) => {
  const [urlImageFailed, setUrlImageFailed] = useState(false);

  useEffect(() => {
    setUrlImageFailed(false);
  }, [mediaUrl]);

  const trimmedUrl = (mediaUrl || '').trim();
  const hasValidUrl = Boolean(!mediaFile && /^https?:\/\//i.test(trimmedUrl));
  const showUrlAsImage =
    hasValidUrl && looksLikeImageUrl(trimmedUrl, mediaType) && !urlImageFailed;
  const urlBasename = hasValidUrl
    ? trimmedUrl.split('?')[0].split('#')[0].split('/').pop() || 'lampiran'
    : '';

  const nowTime = useMemo(() => PREVIEW_TIME_FORMATTER.format(new Date()), [renderedText]);

  return (
    <div className="rounded-xl bg-[#13151B] border border-[#262A34] overflow-hidden">
      {/* WhatsApp Contact Header */}
      <div className="px-3.5 py-2.5 bg-[#16181F] border-b border-[#262A34] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-full bg-emerald-950/60 border border-emerald-700/60 flex items-center justify-center text-[11px] font-bold text-emerald-300 shrink-0">
            {getInitials(recipientLabel)}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-zinc-100 truncate">
              {recipientLabel || 'Penerima WhatsApp'}
            </p>
            <p className="text-[10px] text-zinc-400 truncate">
              {isTyping ? (
                <span className="text-emerald-400 font-medium">sedang mengetik...</span>
              ) : (
                subtitle || 'Pratinjau Pesan WhatsApp'
              )}
            </p>
          </div>
        </div>

        {hasSpintax && onShuffleSpintax && (
          <button
            type="button"
            onClick={onShuffleSpintax}
            className="px-2.5 py-1 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-[11px] font-medium text-zinc-200 flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
            title="Acak variasi teks dari format {A|B}"
          >
            <Shuffle className="w-3 h-3 text-emerald-400" />
            <span>Acak Variasi</span>
          </button>
        )}
      </div>

      {/* Chat Canvas */}
      <div
        className={`${compact ? 'p-3' : 'p-4'} bg-[#0D0F14] flex justify-end`}
        style={{
          backgroundImage:
            'radial-gradient(rgba(148, 163, 184, 0.08) 1px, transparent 1px)',
          backgroundSize: '16px 16px',
        }}
      >
        <div
          className={`${
            compact ? 'max-w-full min-w-[140px]' : 'max-w-[90%] min-w-[165px]'
          } min-w-0 rounded-2xl rounded-tr-xs bg-emerald-950/60 border border-emerald-700/60 px-3 py-2.5 space-y-2`}
        >
          {/* Base64 File Attachment Preview */}
          {mediaFile && (
            <div className="rounded-lg overflow-hidden border border-emerald-700/60 bg-[#13151B]">
              {mediaFile.mimetype.startsWith('image/') &&
              mediaType !== 'file' &&
              mediaType !== 'video' &&
              mediaType !== 'voice' ? (
                <img
                  src={`data:${mediaFile.mimetype};base64,${mediaFile.data}`}
                  alt={mediaFile.filename}
                  className="w-full max-h-44 object-cover"
                />
              ) : mediaType === 'video' || mediaFile.mimetype.startsWith('video/') ? (
                <div className="p-2.5 flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#181B22] border border-[#272B35] flex items-center justify-center shrink-0">
                    <Film className="w-4 h-4 text-blue-400" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-mono text-zinc-100 truncate">
                      {mediaFile.filename}
                    </p>
                    <p className="text-[10px] text-zinc-400 tabular-nums">
                      Video
                      {mediaFile.sizeBytes
                        ? ` · ${Math.max(1, Math.round(mediaFile.sizeBytes / 1024))} KB`
                        : ''}
                    </p>
                  </div>
                </div>
              ) : mediaType === 'voice' || mediaFile.mimetype.startsWith('audio/') ? (
                <div className="p-2.5 flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#181B22] border border-[#272B35] flex items-center justify-center shrink-0">
                    <Mic className="w-4 h-4 text-emerald-400" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-mono text-zinc-100 truncate">
                      {mediaFile.filename}
                    </p>
                    <p className="text-[10px] text-zinc-400 tabular-nums">
                      Voice Note / Audio
                      {mediaFile.sizeBytes
                        ? ` · ${Math.max(1, Math.round(mediaFile.sizeBytes / 1024))} KB`
                        : ''}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="p-2.5 flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#181B22] border border-[#272B35] flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4 text-emerald-400" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-mono text-zinc-100 truncate">
                      {mediaFile.filename}
                    </p>
                    <p className="text-[10px] text-zinc-400 tabular-nums">
                      {mediaFile.sizeBytes
                        ? `${Math.max(1, Math.round(mediaFile.sizeBytes / 1024))} KB`
                        : 'Dokumen'}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* URL Media Preview */}
          {hasValidUrl && (
            <div className="rounded-lg overflow-hidden border border-emerald-700/60 bg-[#13151B]">
              {showUrlAsImage ? (
                <img
                  src={trimmedUrl}
                  alt={urlBasename}
                  onError={() => setUrlImageFailed(true)}
                  className="w-full max-h-44 object-cover"
                />
              ) : (
                <div className="p-2.5 flex items-center gap-2">
                  {looksLikeVideoUrl(trimmedUrl, mediaType) ? (
                    <Film className="w-4 h-4 text-blue-400 shrink-0" />
                  ) : looksLikeVoiceUrl(trimmedUrl, mediaType) ? (
                    <Mic className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : looksLikeImageUrl(trimmedUrl, mediaType) ? (
                    <ImageIcon className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <Paperclip className="w-4 h-4 text-emerald-400 shrink-0" />
                  )}
                  <span className="text-[11px] font-mono text-zinc-200 truncate">
                    {urlBasename}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Message Body */}
          {renderedText.trim() ? (
            <p className="text-xs text-zinc-100 whitespace-pre-wrap break-words leading-relaxed">
              {renderedText}
            </p>
          ) : (
            <p className="text-xs text-zinc-400 italic">
              Ketik isi pesan untuk melihat pratinjau di sini...
            </p>
          )}

          {/* Timestamp & Double Check */}
          <div className="flex items-center justify-end gap-1 pt-0.5">
            <span className="text-[10px] text-zinc-400 font-mono tabular-nums">
              {nowTime}
            </span>
            <CheckCheck className="w-3.5 h-3.5 text-blue-400 shrink-0" />
          </div>
        </div>
      </div>
    </div>
  );
});
