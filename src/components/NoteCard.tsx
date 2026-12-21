import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Copy,
  Check,
  Pin,
  Trash2,
  Edit3,
  ExternalLink,
  Clock,
  GripVertical,
  ChevronUp,
  ChevronDown,
  
} from 'lucide-react';
import { Note, NoteCategory, DropPosition } from '../types';
import { formatTimeAgo } from '../utils/storage';
import { copyTextToClipboard } from '../utils/clipboard';
import { extractSafeUrls, isSafeUrl } from '../utils/security';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

interface NoteCardProps {
  note: Note;
  index: number;
  totalNotes: number;
  isDragging?: boolean;
  dropPosition?: DropPosition | null;
  onTogglePin: (id: string) => void;
  onEdit: (note: Note) => void;
  onDelete: (id: string) => void;
  onShowToast: (message: string, type?: 'success' | 'info' | 'error') => void;
  onDragStart?: (e: React.DragEvent<HTMLDivElement>, id: string) => void;
  onDragOver?: (e: React.DragEvent<HTMLDivElement>, id: string) => void;
  onDragLeave?: (e: React.DragEvent<HTMLDivElement>, id: string) => void;
  onDrop?: (e: React.DragEvent<HTMLDivElement>, id: string) => void;
  onDragEnd?: (e: React.DragEvent<HTMLDivElement>) => void;
  onMoveUp?: (id: string) => void;
  onMoveDown?: (id: string) => void;
}

const TAG_CONFIG: Record<NoteCategory, { label: string; bg: string; text: string; dot: string }> = {
  umum: { label: 'Umum', bg: 'bg-zinc-800/80 border border-zinc-700/60', text: 'text-zinc-300', dot: 'bg-zinc-400' },
  ide: { label: 'Ide', bg: 'bg-amber-500/10 border border-amber-500/20', text: 'text-amber-300', dot: 'bg-amber-400' },
  tautan: { label: 'Tautan', bg: 'bg-blue-500/10 border border-blue-500/20', text: 'text-blue-300', dot: 'bg-blue-400' },
  todo: { label: 'Todo', bg: 'bg-emerald-500/10 border border-emerald-500/20', text: 'text-emerald-300', dot: 'bg-emerald-400' },
  kode: { label: 'Kode', bg: 'bg-purple-500/10 border border-purple-500/20', text: 'text-purple-300', dot: 'bg-purple-400' },
};

const NoteCardComponent: React.FC<NoteCardProps> = ({
  note,
  index,
  totalNotes,
  isDragging = false,
  dropPosition = null,
  onTogglePin,
  onEdit,
  onDelete,
  onShowToast,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
  onMoveUp,
  onMoveDown,
}) => {
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isImageOpen, setIsImageOpen] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const safeImageUrl = useMemo(() => {
    if (!note.imageUrl) return undefined;
    if (note.imageUrl.startsWith('data:image/') || isSafeUrl(note.imageUrl)) {
      return note.imageUrl;
    }
    return undefined;
  }, [note.imageUrl]);

  // Extract only safe http / https links from content
  const safeUrls = useMemo(() => extractSafeUrls(note.content), [note.content]);

  const handleOpenSafeUrl = (url: string, e: React.MouseEvent) => {
    e.preventDefault();
    if (!isSafeUrl(url)) {
      onShowToast('Tautan tidak aman atau menggunakan protokol berbahaya.', 'error');
      return;
    }
    try {
      if ((window as any).chrome?.tabs?.create) {
        (window as any).chrome.tabs.create({ url });
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const handleCopy = async () => {
    // If has title and content, copy both or just content
    const textToCopy = note.title ? `${note.title}\n\n${note.content}` : note.content;
    const success = await copyTextToClipboard(textToCopy);
    if (success) {
      setCopied(true);
      onShowToast('Catatan disalin ke clipboard!', 'success');
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    } else {
      onShowToast('Gagal menyalin catatan.', 'error');
    }
  };

  const tagStyle = TAG_CONFIG[note.tag] || TAG_CONFIG.umum;

  return (
    <Card
      draggable={true}
      onDragStart={(e) => onDragStart?.(e, note.id)}
      onDragOver={(e) => onDragOver?.(e, note.id)}
      onDragLeave={(e) => onDragLeave?.(e, note.id)}
      onDrop={(e) => onDrop?.(e, note.id)}
      onDragEnd={(e) => onDragEnd?.(e)}
      className={`group relative rounded-xl transition-all duration-150 p-3.5 select-text min-w-0 overflow-hidden ${
        isDragging
          ? 'opacity-40 border-dashed border-primary scale-[0.98] ring-1 ring-primary/30 shadow-xl'
          : note.isPinned
          ? 'bg-card border-border/90 shadow-sm hover:border-primary/40'
          : 'bg-card/85 border-border hover:border-border/80 hover:bg-card'
      }`}
      id={`note-card-${note.id}`}
    >
      {/* Drop Target Visual Line Indicator */}
      {dropPosition === 'before' && (
        <div className="absolute -top-1 left-2 right-2 h-0.5 bg-blue-500 z-30 pointer-events-none transition-all" />
      )}
      {dropPosition === 'after' && (
        <div className="absolute -bottom-1 left-2 right-2 h-0.5 bg-blue-500 z-30 pointer-events-none transition-all" />
      )}

      {/* Top row: Drag Handle, Title, and Action Controls */}
      <div className="flex items-start justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          {/* Drag Handle */}
          <div
            title="Klik dan tahan untuk mengubah urutan (Drag & Drop)"
            className="cursor-grab active:cursor-grabbing p-1 -ml-1 text-muted-foreground hover:text-foreground hover:bg-accent rounded-md transition-colors shrink-0 flex items-center justify-center"
            id={`drag-handle-${note.id}`}
          >
            <GripVertical className="w-3.5 h-3.5" />
          </div>

          <div className="flex-1 min-w-0">
            {note.title ? (
              <h3 className="text-sm font-semibold text-card-foreground tracking-tight leading-snug break-words">
                {note.title}
              </h3>
            ) : (
              <p className="text-[11px] font-medium text-muted-foreground italic">Tanpa Judul</p>
            )}
          </div>
        </div>

        {/* Reorder Buttons & Pin Button */}
        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          {/* Micro Up / Down Buttons for Keyboard / Touch Reordering */}
          <div className="flex items-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity mr-0.5 sm:mr-1">
            <button
              type="button"
              disabled={index === 0}
              onClick={() => onMoveUp?.(note.id)}
              title="Pindah catatan ke atas"
              aria-label="Pindah catatan ke atas"
              className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 p-1 flex items-center justify-center rounded text-muted-foreground hover:text-foreground disabled:opacity-20 disabled:hover:text-muted-foreground hover:bg-accent transition-colors cursor-pointer"
            >
              <ChevronUp className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            </button>
            <button
              type="button"
              disabled={index === totalNotes - 1}
              onClick={() => onMoveDown?.(note.id)}
              title="Pindah catatan ke bawah"
              aria-label="Pindah catatan ke bawah"
              className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 p-1 flex items-center justify-center rounded text-muted-foreground hover:text-foreground disabled:opacity-20 disabled:hover:text-muted-foreground hover:bg-accent transition-colors cursor-pointer"
            >
              <ChevronDown className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            </button>
          </div>

          {/* Pin Button */}
          <button
            type="button"
            onClick={() => onTogglePin(note.id)}
            title={note.isPinned ? 'Lepas Sematan' : 'Sematkan ke atas'}
            aria-label={note.isPinned ? 'Lepas Sematan' : 'Sematkan ke atas'}
            className={`min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 p-1.5 sm:p-1 flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
              note.isPinned
                ? 'text-blue-400 bg-blue-950/40 border border-blue-800/40 hover:bg-blue-900/40'
                : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800 opacity-75 group-hover:opacity-100'
            }`}
            id={`btn-pin-${note.id}`}
          >
            <Pin className={`w-3.5 h-3.5 ${note.isPinned ? 'fill-blue-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* Note Content */}
      <div className="text-xs text-card-foreground/90 whitespace-pre-wrap break-words leading-relaxed font-sans mb-2.5 max-h-56 overflow-y-auto pr-1">
        {note.content}
      </div>

      {/* Attached compressed image */}
      {safeImageUrl && (
        <div className="mb-2.5">
          <button
            type="button"
            onClick={() => setIsImageOpen(true)}
            className="block rounded-lg overflow-hidden border border-[#272B35] hover:border-blue-500/60 transition-colors cursor-zoom-in bg-[#0F1116]"
            title="Klik untuk memperbesar gambar"
          >
            <img
              src={safeImageUrl}
              alt={note.title ? `Lampiran ${note.title}` : 'Lampiran gambar catatan'}
              loading="lazy"
              className="max-h-44 w-auto max-w-full object-contain"
            />
          </button>
        </div>
      )}

      {isImageOpen && safeImageUrl && (
        <Dialog open={isImageOpen} onOpenChange={setIsImageOpen}>
          <DialogContent className="max-w-3xl p-2 bg-card border-border">
            <DialogTitle className="sr-only">Pratinjau gambar catatan</DialogTitle>
            <img
              src={safeImageUrl}
              alt={note.title ? `Lampiran ${note.title}` : 'Lampiran gambar catatan'}
              className="max-h-[85vh] w-full rounded-lg object-contain"
            />
          </DialogContent>
        </Dialog>
      )}

      {/* Safe clickable links preview */}
      {safeUrls.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2.5">
          {safeUrls.slice(0, 3).map((url, idx) => (
            <a
              key={idx}
              href={url}
              onClick={(e) => handleOpenSafeUrl(url, e)}
              target="_blank"
              rel="noopener noreferrer"
              title={`Buka tautan aman: ${url}`}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/20 text-blue-300 hover:text-blue-200 text-[10px] font-mono transition-colors max-w-full truncate"
            >
              <ExternalLink className="w-2.5 h-2.5 shrink-0" />
              <span className="truncate">{url.replace(/^https?:\/\//i, '').replace(/\/$/, '')}</span>
            </a>
          ))}
        </div>
      )}

      {/* Footer: Metadata & Actions */}
      <div className="pt-2 border-t border-border flex flex-wrap items-center justify-between gap-2 text-xs">
        {/* Unboxed Metadata with Typographic Separators */}
        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground min-w-0">
          <Badge variant="outline" className={`px-1.5 py-0 h-5 text-[10px] font-medium shrink-0 ${tagStyle.bg} ${tagStyle.text}`}>
            {tagStyle.label}
          </Badge>
          <span aria-hidden="true" className="text-muted-foreground/50">·</span>
          <span className="text-[10px] text-zinc-400 flex items-center gap-1 truncate" title={new Date(note.updatedAt).toLocaleString('id-ID')}>
            <Clock className="w-2.5 h-2.5 text-zinc-500 shrink-0" />
            <span>{formatTimeAgo(note.updatedAt)}</span>
          </span>
          {typeof note.order === 'number' && (
            <>
              <span aria-hidden="true" className="text-zinc-600">·</span>
              <span className="text-[10px] text-zinc-600 font-mono shrink-0" title="Urutan posisi">
                #{index + 1}
              </span>
            </>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-1 ml-auto shrink-0">
          {/* Quick Copy Button */}
          <Button
            type="button"
            variant={copied ? 'secondary' : 'outline'}
            size="sm"
            onClick={handleCopy}
            title="Salin isi catatan"
            className="min-h-[38px] sm:min-h-0 sm:h-7 px-3 sm:px-2.5 gap-1.5 sm:gap-1 text-xs sm:text-[11px]"
            id={`btn-copy-${note.id}`}
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                <span>Tersalin</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                <span>Salin</span>
              </>
            )}
          </Button>

          {/* Edit Button */}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => onEdit(note)}
            title="Edit catatan"
            aria-label="Edit catatan"
            className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 text-muted-foreground hover:text-foreground"
            id={`btn-edit-${note.id}`}
          >
            <Edit3 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
          </Button>

          {/* Delete Button with Confirmation */}
          {confirmDelete ? (
            <div className="flex items-center gap-1 bg-destructive/15 p-0.5 rounded-lg border border-destructive/40">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => onDelete(note.id)}
                className="min-h-[34px] sm:min-h-0 sm:h-6 px-2.5 sm:px-2 text-[11px] sm:text-[10px]"
              >
                Hapus
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirmDelete(false)}
                className="min-h-[34px] sm:min-h-0 sm:h-6 px-2 sm:px-1.5 text-[11px] sm:text-[10px]"
              >
                Batal
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setConfirmDelete(true)}
              title="Hapus catatan"
              aria-label="Hapus catatan"
              className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
              id={`btn-delete-${note.id}`}
            >
              <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
};

export const NoteCard = React.memo(NoteCardComponent, (prev, next) => {
  const prevIsLast = prev.index === prev.totalNotes - 1;
  const nextIsLast = next.index === next.totalNotes - 1;
  return (
    prev.note === next.note &&
    prev.index === next.index &&
    prevIsLast === nextIsLast &&
    prev.isDragging === next.isDragging &&
    prev.dropPosition === next.dropPosition &&
    prev.onTogglePin === next.onTogglePin &&
    prev.onEdit === next.onEdit &&
    prev.onDelete === next.onDelete &&
    prev.onShowToast === next.onShowToast &&
    prev.onDragStart === next.onDragStart &&
    prev.onDragOver === next.onDragOver &&
    prev.onDragLeave === next.onDragLeave &&
    prev.onDrop === next.onDrop &&
    prev.onDragEnd === next.onDragEnd &&
    prev.onMoveUp === next.onMoveUp &&
    prev.onMoveDown === next.onMoveDown
  );
});
