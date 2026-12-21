import React, { useEffect, useRef } from 'react';
import {
  Ban,
  FileText,
  Film,
  Image as ImageIcon,
  Mic,
  Paperclip,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { WahaBase64Media, readFileAsWahaBase64 } from '../../utils/wahaClient';

const MAX_BASE64_BYTES = 8 * 1024 * 1024;

export type WahaMediaAttachmentType = 'none' | 'auto' | 'image' | 'file' | 'video' | 'voice';

export function resolveWahaSendMediaType(
  mediaType: WahaMediaAttachmentType
): 'auto' | 'image' | 'file' | 'video' | 'voice' {
  return mediaType === 'none' ? 'auto' : mediaType;
}

function getAcceptForMediaType(mediaType: WahaMediaAttachmentType): string {
  switch (mediaType) {
    case 'image':
      return 'image/*';
    case 'video':
      return '.mp4,.mov,.webm,video/mp4,video/quicktime,video/webm';
    case 'voice':
      return '.ogg,.mp3,.m4a,.wav,.opus,audio/*';
    case 'file':
      return '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.zip,.rar';
    default:
      return 'image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip,.mp4,.mov,.webm,.ogg,.mp3,.m4a,.wav,.opus';
  }
}

function getPlaceholderForMediaType(mediaType: WahaMediaAttachmentType): string {
  switch (mediaType) {
    case 'image':
      return 'URL publik gambar (https://.../poster.jpg)';
    case 'video':
      return 'URL publik video MP4/MOV/WebM (https://.../video.mp4)';
    case 'voice':
      return 'URL publik audio OGG/OPUS/MP3 (https://.../suara.ogg)';
    case 'file':
      return 'URL publik dokumen PDF/Office (https://.../berkas.pdf)';
    default:
      return 'Tempel URL publik (https://.../gambar.jpg, video.mp4, suara.ogg, atau file.pdf)';
  }
}

function detectUploadedMediaType(
  mimetype: string,
  filename: string
): 'image' | 'file' | 'video' | 'voice' {
  const mime = (mimetype || '').toLowerCase();
  const ext = (filename.split('.').pop() || '').toLowerCase();
  if (mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) {
    return 'image';
  }
  if (mime.startsWith('video/') || ['mp4', 'mov', 'webm', 'mkv', 'm4v'].includes(ext)) {
    return 'video';
  }
  if (mime.startsWith('audio/') || ['ogg', 'opus', 'mp3', 'm4a', 'wav', 'aac'].includes(ext)) {
    return 'voice';
  }
  return 'file';
}

const MEDIA_TYPE_OPTIONS: Array<{
  id: Exclude<WahaMediaAttachmentType, 'auto'>;
  label: string;
  shortLabel: string;
  endpointHint: string;
}> = [
  { id: 'none', label: 'Tanpa Media', shortLabel: 'Teks Saja', endpointHint: 'sendText' },
  { id: 'image', label: 'Gambar', shortLabel: 'Gambar', endpointHint: 'sendImage' },
  { id: 'file', label: 'Dokumen', shortLabel: 'Dokumen', endpointHint: 'sendFile' },
  { id: 'video', label: 'Video', shortLabel: 'Video', endpointHint: 'sendVideo' },
  { id: 'voice', label: 'Voice Note', shortLabel: 'Voice', endpointHint: 'sendVoice' },
];

export interface WahaMediaAttachmentBoxProps {
  mediaUrl: string;
  onMediaUrlChange: (value: string) => void;
  mediaFile: WahaBase64Media | null;
  onMediaFileChange: (file: WahaBase64Media | null) => void;
  mediaType: WahaMediaAttachmentType;
  onMediaTypeChange: (value: WahaMediaAttachmentType) => void;
  disabled?: boolean;
  compact?: boolean;
  onShowToast: (msg: string, type?: 'success' | 'info' | 'error') => void;
}

export const WahaMediaAttachmentBox: React.FC<WahaMediaAttachmentBoxProps> = React.memo(
  ({
    mediaUrl,
    onMediaUrlChange,
    mediaFile,
    onMediaFileChange,
    mediaType,
    onMediaTypeChange,
    disabled,
    compact = false,
    onShowToast,
  }) => {
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const isMountedRef = useRef(true);

    useEffect(() => {
      isMountedRef.current = true;
      return () => {
        isMountedRef.current = false;
      };
    }, []);

    const handleSelectType = (nextType: Exclude<WahaMediaAttachmentType, 'auto'>) => {
      if (disabled) return;
      onMediaTypeChange(nextType);
      if (nextType === 'none') {
        onMediaFileChange(null);
        onMediaUrlChange('');
      }
    };

    const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;

      if (file.size > MAX_BASE64_BYTES) {
        onShowToast(
          'Ukuran file melebihi 8 MB. Gunakan URL publik agar pengiriman lebih stabil.',
          'error'
        );
        return;
      }

      try {
        const encoded = await readFileAsWahaBase64(file);
        if (!isMountedRef.current) return;
        const detected = detectUploadedMediaType(encoded.mimetype, encoded.filename);
        onMediaFileChange(encoded);
        onMediaUrlChange('');
        // Respect explicit video/voice/file/image choice if compatible, else auto-select detected type
        if (mediaType === 'none' || mediaType === 'auto') {
          onMediaTypeChange(detected);
        } else if (mediaType === 'image' && detected !== 'image') {
          onMediaTypeChange(detected);
        } else if (mediaType === 'video' && detected !== 'video') {
          onMediaTypeChange(detected);
        } else if (mediaType === 'voice' && detected !== 'voice') {
          onMediaTypeChange(detected);
        }
        onShowToast(`Lampiran "${encoded.filename}" siap dikirim.`, 'success');
      } catch (err: any) {
        if (!isMountedRef.current) return;
        onShowToast(err?.message || 'Gagal membaca file lampiran', 'error');
      }
    };

    const hasMedia = Boolean(mediaFile || mediaUrl.trim());
    const showInputSection = mediaType !== 'none' || hasMedia;
    const isFileImage = Boolean(mediaFile?.mimetype.startsWith('image/'));
    const isFileVideo = Boolean(
      mediaFile &&
        (mediaFile.mimetype.startsWith('video/') ||
          /\.(mp4|mov|webm)$/i.test(mediaFile.filename))
    );
    const isFileAudio = Boolean(
      mediaFile &&
        (mediaFile.mimetype.startsWith('audio/') ||
          /\.(ogg|opus|mp3|m4a|wav)$/i.test(mediaFile.filename))
    );

    const renderTypeIcon = (id: Exclude<WahaMediaAttachmentType, 'auto'>) => {
      switch (id) {
        case 'none':
          return <Ban className="w-3.5 h-3.5 shrink-0" />;
        case 'image':
          return <ImageIcon className="w-3.5 h-3.5 shrink-0" />;
        case 'file':
          return <FileText className="w-3.5 h-3.5 shrink-0" />;
        case 'video':
          return <Film className="w-3.5 h-3.5 shrink-0" />;
        case 'voice':
          return <Mic className="w-3.5 h-3.5 shrink-0" />;
      }
    };

    return (
      <div
        className={`${
          compact ? 'p-2.5' : 'p-3'
        } rounded-xl bg-[#16181F] border border-[#272B35] space-y-2.5 min-w-0`}
      >
        {/* Header & Type Pills */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-zinc-200 flex items-center gap-1.5">
              <Paperclip className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Lampiran Media WAHA</span>
            </span>
            {mediaType !== 'none' && (
              <span className="px-2 py-0.5 rounded bg-[#181B22] border border-[#272B35] font-mono text-[10px] text-zinc-400">
                {mediaType === 'auto'
                  ? 'auto'
                  : mediaType === 'image'
                  ? '/api/sendImage'
                  : mediaType === 'video'
                  ? '/api/sendVideo'
                  : mediaType === 'voice'
                  ? '/api/sendVoice'
                  : '/api/sendFile'}
              </span>
            )}
          </div>

          {/* Touch-friendly Media Type Selector */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {MEDIA_TYPE_OPTIONS.map((opt) => {
              const isSelected =
                mediaType === opt.id || (mediaType === 'auto' && opt.id === 'none' && !hasMedia);
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleSelectType(opt.id)}
                  className={`px-2.5 py-2 min-h-[36px] sm:min-h-[34px] rounded-lg border text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-50 ${
                    isSelected
                      ? opt.id === 'none'
                        ? 'bg-[#252934] border-emerald-500/60 text-zinc-100 font-semibold'
                        : 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300 font-semibold'
                      : 'bg-[#181B22] hover:bg-[#1E222B] border-[#272B35] text-zinc-300'
                  }`}
                  title={`${opt.label} (${opt.endpointHint})`}
                >
                  {renderTypeIcon(opt.id)}
                  <span>{compact ? opt.shortLabel : opt.label}</span>
                </button>
              );
            })}
            {mediaType === 'auto' && hasMedia && (
              <span className="px-2 py-1 rounded-lg bg-blue-950/60 border border-blue-700/60 text-blue-300 text-[10px] font-semibold inline-flex items-center gap-1 shrink-0">
                <Sparkles className="w-3 h-3" />
                <span>Otomatis</span>
              </span>
            )}
          </div>
        </div>

        {/* File Upload + URL Input when a media type is active */}
        {showInputSection && (
          <div className="space-y-2 pt-1 border-t border-[#262A34]">
            {mediaFile ? (
              <div className="p-2.5 rounded-lg bg-emerald-950/60 border border-emerald-700/60 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {isFileImage ? (
                      <img
                        src={`data:${mediaFile.mimetype};base64,${mediaFile.data}`}
                        alt={mediaFile.filename}
                        className="w-10 h-10 rounded-lg object-cover border border-[#272B35] shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-[#181B22] border border-[#272B35] flex items-center justify-center shrink-0">
                        {isFileVideo ? (
                          <Film className="w-4 h-4 text-blue-400" />
                        ) : isFileAudio ? (
                          <Mic className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <FileText className="w-4 h-4 text-emerald-400" />
                        )}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] font-medium text-zinc-100 truncate">
                        {mediaFile.filename}
                      </p>
                      <p className="text-[10px] text-zinc-400 tabular-nums truncate">
                        {mediaFile.mimetype} ·{' '}
                        {mediaFile.sizeBytes
                          ? `${Math.max(1, Math.round(mediaFile.sizeBytes / 1024))} KB`
                          : 'Base64'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onMediaFileChange(null)}
                    className="p-2 min-h-[36px] min-w-[36px] rounded-lg bg-[#181B22] hover:bg-rose-950/80 text-zinc-400 hover:text-rose-300 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                    title="Hapus file lampiran"
                    aria-label="Hapus file lampiran"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {isFileAudio && (
                  <audio
                    controls
                    src={`data:${mediaFile.mimetype};base64,${mediaFile.data}`}
                    className="w-full h-8"
                  />
                )}
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex items-center flex-1 min-w-0">
                  {mediaType === 'video' ? (
                    <Film className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 pointer-events-none" />
                  ) : mediaType === 'voice' ? (
                    <Mic className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 pointer-events-none" />
                  ) : mediaType === 'file' ? (
                    <FileText className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 pointer-events-none" />
                  ) : (
                    <ImageIcon className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 pointer-events-none" />
                  )}
                  <input
                    type="url"
                    disabled={disabled}
                    value={mediaUrl}
                    onChange={(e) => onMediaUrlChange(e.target.value)}
                    placeholder={getPlaceholderForMediaType(mediaType)}
                    className="w-full pl-8 pr-8 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 font-mono"
                  />
                  {mediaUrl && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onMediaUrlChange('')}
                      className="absolute right-2 p-1 rounded text-zinc-400 hover:text-zinc-100 cursor-pointer"
                      title="Kosongkan URL"
                      aria-label="Kosongkan URL media"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-2 min-h-[40px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] disabled:opacity-50 text-xs font-semibold text-emerald-300 flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                >
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {mediaType === 'video'
                      ? 'Pilih Video'
                      : mediaType === 'voice'
                      ? 'Pilih Audio'
                      : mediaType === 'image'
                      ? 'Pilih Gambar'
                      : 'Upload File'}
                  </span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={getAcceptForMediaType(mediaType)}
                  onChange={(e) => void handleFilePicked(e)}
                  className="hidden"
                />
              </div>
            )}

            {!compact && (mediaType === 'video' || mediaType === 'voice') && (
              <p className="text-[10px] text-zinc-400 leading-relaxed">
                {mediaType === 'video'
                  ? 'Mendukung .mp4, .mov, .webm (maks 8 MB untuk upload langsung, atau URL publik). Engine GOWS + FFmpeg otomatis mengoptimalkan video & menyediakan fallback /api/sendFile.'
                  : 'Mendukung .ogg, .opus, .mp3, .m4a, .wav sebagai Voice Note (PTT). Engine GOWS + FFmpeg otomatis mengonversi audio non-OPUS menjadi voice note asli.'}
              </p>
            )}
          </div>
        )}
      </div>
    );
  }
);
