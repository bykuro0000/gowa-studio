import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  ClipboardPaste,
  Check,
  X,
  Image as ImageIcon,
  Trash2,
  Zap,
  UploadCloud,
  Plus,
} from 'lucide-react';
import { Note, NoteCategory } from '../types';
import { readTextFromClipboard } from '../utils/clipboard';
import { sanitizeString } from '../utils/security';
import { compressImageBlob, extractImageFromClipboardEvent, formatByteSize } from '../utils/imageCompressor';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

interface NoteEditorProps {
  editingNote: Note | null;
  onSave: (title: string, content: string, tag: NoteCategory, imageUrl?: string) => void;
  onCancelEdit: () => void;
  onShowToast: (message: string, type?: 'success' | 'info' | 'error') => void;
}

const CATEGORIES: { id: NoteCategory; label: string; dotColor: string }[] = [
  { id: 'umum', label: 'Umum', dotColor: 'bg-zinc-400' },
  { id: 'ide', label: 'Ide', dotColor: 'bg-amber-400' },
  { id: 'tautan', label: 'Tautan', dotColor: 'bg-blue-400' },
  { id: 'todo', label: 'Todo', dotColor: 'bg-emerald-400' },
  { id: 'kode', label: 'Kode', dotColor: 'bg-purple-400' },
];

const NoteEditorComponent: React.FC<NoteEditorProps> = ({
  editingNote,
  onSave,
  onCancelEdit,
  onShowToast,
}) => {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tag, setTag] = useState<NoteCategory>('umum');
  const [imageUrl, setImageUrl] = useState<string | undefined>(undefined);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
  const [compressionStats, setCompressionStats] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (focusTimerRef.current !== null) clearTimeout(focusTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (editingNote) {
      setTitle(editingNote.title);
      setContent(editingNote.content);
      setTag(editingNote.tag);
      setImageUrl(editingNote.imageUrl);
      setCompressionStats(null);
      setIsExpanded(true);
      if (focusTimerRef.current !== null) clearTimeout(focusTimerRef.current);
      focusTimerRef.current = setTimeout(() => {
        textareaRef.current?.focus();
        focusTimerRef.current = null;
      }, 50);
    } else {
      setTitle('');
      setContent('');
      setTag('umum');
      setImageUrl(undefined);
      setCompressionStats(null);
    }
  }, [editingNote]);

  // Handle image compression from File or Blob
  const processImageFile = useCallback(
    async (file: File | Blob) => {
      setIsCompressing(true);
      try {
        const result = await compressImageBlob(file, {
          maxWidth: 1200,
          maxHeight: 1200,
          quality: 0.82,
        });
        if (!isMountedRef.current) return;
        setImageUrl(result.dataUrl);
        setCompressionStats(
          `${formatByteSize(result.compressedSize)} (Hemat ${result.compressionRatio}%)`
        );
        setIsExpanded(true);
        onShowToast(`Gambar berhasil dikompresi ke WebP (${formatByteSize(result.compressedSize)})!`, 'success');
      } catch (err: any) {
        if (!isMountedRef.current) return;
        onShowToast(err?.message || 'Gagal memproses gambar', 'error');
      } finally {
        if (isMountedRef.current) {
          setIsCompressing(false);
        }
      }
    },
    [onShowToast]
  );

  // Clipboard paste listener: handles Ctrl+V for images as well as text
  const handleContainerPaste = useCallback(
    (e: React.ClipboardEvent) => {
      const imageFile = extractImageFromClipboardEvent(e);
      if (imageFile) {
        e.preventDefault();
        processImageFile(imageFile);
      }
    },
    [processImageFile]
  );

  // Drag and drop image files onto editor
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.types.includes('Files')) {
      setIsDraggingOver(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      const file = files[0];
      if (file.type.startsWith('image/')) {
        processImageFile(file);
      } else {
        onShowToast('File harus berupa format gambar (.png, .jpg, .webp, dll)', 'error');
      }
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processImageFile(file);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handlePasteClipboard = async () => {
    // Check if system clipboard has an image first
    if (navigator.clipboard && 'read' in navigator.clipboard) {
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imageType = item.types.find((t) => t.startsWith('image/'));
          if (imageType) {
            const blob = await item.getType(imageType);
            await processImageFile(blob);
            return;
          }
        }
      } catch {
        // Fallback to text reading below
      }
    }

    const result = await readTextFromClipboard();
    if (result.success && result.text) {
      setContent((prev) => (prev ? `${prev}\n${result.text}` : result.text));
      setIsExpanded(true);
      onShowToast('Teks berhasil ditempel dari clipboard!', 'success');
      textareaRef.current?.focus();
    } else if (result.error) {
      onShowToast(result.error, 'info');
      textareaRef.current?.focus();
    }
  };

  const handleSave = () => {
    const cleanTitle = sanitizeString(title.trim(), 200);
    const cleanContent = sanitizeString(content.trim(), 50000);

    if (!cleanContent && !cleanTitle && !imageUrl) {
      onShowToast('Catatan tidak boleh kosong (isi teks atau gambar)', 'error');
      return;
    }

    onSave(cleanTitle, cleanContent, tag, imageUrl);
    if (!editingNote) {
      setTitle('');
      setContent('');
      setTag('umum');
      setImageUrl(undefined);
      setCompressionStats(null);
      setIsExpanded(false);
    }
  };

  const handleCancelNew = () => {
    setTitle('');
    setContent('');
    setTag('umum');
    setImageUrl(undefined);
    setCompressionStats(null);
    setIsExpanded(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Ctrl + Enter or Cmd + Enter to save
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSave();
    }
    // Escape to cancel if editing or close if expanded
    if (e.key === 'Escape') {
      e.preventDefault();
      if (editingNote) {
        onCancelEdit();
      } else {
        handleCancelNew();
      }
    }
  };

  const wordsCount = useMemo(() => {
    if (!isExpanded && !editingNote) return 0;
    let count = 0;
    let inWord = false;
    for (let i = 0; i < content.length; i++) {
      const code = content.charCodeAt(i);
      const isWs = code <= 32 && (code === 32 || code === 10 || code === 13 || code === 9 || code === 12 || code === 11);
      if (!isWs) {
        if (!inWord) {
          count++;
          inWord = true;
        }
      } else {
        inWord = false;
      }
    }
    return count;
  }, [content, isExpanded, editingNote]);
  const charsCount = content.length;

  // Ringkas / Tombol "+" Saja saat tidak aktif: Muncul form hanya ketika diklik
  if (!isExpanded && !editingNote) {
    return (
      <div
        onPaste={handleContainerPaste}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className="relative p-2 sm:p-2.5 bg-[#13151A] border-b border-[#21252D] flex items-center justify-between gap-2 transition-all hover:bg-[#161820]"
        id="note-editor-compact-bar"
      >
        {/* Hidden File Input */}
        <input
          type="file"
          ref={fileInputRef}
          accept="image/*"
          className="hidden"
          onChange={handleFileInputChange}
        />

        {/* Drag & Drop Visual Overlay */}
        {isDraggingOver && (
          <div className="absolute inset-0 z-20 bg-background/90 backdrop-blur-xs flex items-center justify-center gap-2 border-2 border-dashed border-primary rounded-lg pointer-events-none">
            <UploadCloud className="w-5 h-5 text-primary animate-bounce" />
            <span className="text-xs font-semibold text-foreground">Lepaskan gambar di sini</span>
          </div>
        )}

        {/* Tombol Utama: + Tulis Catatan Baru (Muncul form ketika diklik) */}
        <button
          type="button"
          onClick={() => {
            setIsExpanded(true);
            if (focusTimerRef.current !== null) clearTimeout(focusTimerRef.current);
            focusTimerRef.current = setTimeout(() => {
              textareaRef.current?.focus();
              focusTimerRef.current = null;
            }, 60);
          }}
          className="flex-1 min-w-0 min-h-[42px] sm:min-h-[36px] flex items-center gap-2 px-3 py-2 rounded-lg bg-[#181B22] hover:bg-[#202530] text-zinc-300 hover:text-white border border-[#272B35] hover:border-zinc-500 transition-all text-xs font-medium cursor-pointer shadow-xs group select-none"
          id="btn-tulis-catatan-ringkas"
          title="Klik untuk membuka form tulis catatan baru"
        >
          <span className="w-5 h-5 rounded-md bg-blue-600/20 text-blue-400 flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition-colors shrink-0">
            <Plus className="w-3.5 h-3.5" />
          </span>
          <span className="text-zinc-400 group-hover:text-zinc-200 truncate">Tulis Catatan Baru...</span>
          <span className="ml-auto text-[10px] text-zinc-500 font-mono hidden sm:inline shrink-0">Klik untuk buka form</span>
        </button>

        {/* Quick Paste Shortcut Button */}
        <button
          type="button"
          onClick={handlePasteClipboard}
          title="Tempel langsung dari Clipboard (Ctrl+V)"
          aria-label="Tempel dari Clipboard"
          className="flex items-center justify-center gap-1.5 min-h-[42px] min-w-[42px] sm:min-h-[36px] sm:min-w-0 px-2.5 py-2 rounded-lg bg-[#181B22] hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 border border-[#272B35] text-xs transition-colors cursor-pointer shrink-0"
          id="btn-quick-paste-compact"
        >
          <ClipboardPaste className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-400 shrink-0" />
          <span className="hidden sm:inline">Tempel</span>
        </button>

        {/* Quick Foto Upload Button */}
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title="Unggah Foto / Gambar"
          aria-label="Unggah Foto atau Gambar"
          className="flex items-center justify-center gap-1.5 min-h-[42px] min-w-[42px] sm:min-h-[36px] sm:min-w-0 px-2.5 py-2 rounded-lg bg-[#181B22] hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 border border-[#272B35] text-xs transition-colors cursor-pointer shrink-0"
          id="btn-quick-photo-compact"
        >
          <ImageIcon className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-400 shrink-0" />
          <span className="hidden sm:inline">Foto</span>
        </button>
      </div>
    );
  }

  return (
    <div
      onPaste={handleContainerPaste}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative bg-card border-b transition-all p-3 sm:p-4 ${
        isDraggingOver ? 'border-primary bg-primary/10' : 'border-border'
      }`}
    >
      {/* Hidden File Input */}
      <input
        type="file"
        ref={fileInputRef}
        accept="image/*"
        className="hidden"
        onChange={handleFileInputChange}
      />

      {/* Drag & Drop Visual Overlay */}
      {isDraggingOver && (
        <div className="absolute inset-0 z-20 bg-background/90 backdrop-blur-xs flex flex-col items-center justify-center gap-2 border-2 border-dashed border-primary rounded-lg pointer-events-none">
          <UploadCloud className="w-8 h-8 text-primary animate-bounce" />
          <p className="text-sm font-semibold text-foreground">Lepaskan file gambar di sini</p>
          <p className="text-xs text-muted-foreground">Akan otomatis dikompresi ke WebP optimal</p>
        </div>
      )}

      {/* Header Bar: Tulis Catatan Baru / Sedang Mengedit Catatan */}
      <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-[#21252D] text-xs">
        <div className="flex items-center gap-1.5 font-medium text-zinc-200 select-none">
          {editingNote ? (
            <>
              <span className="w-2 h-2 rounded-full bg-blue-400"></span>
              <span className="font-semibold text-zinc-100">Sedang Mengedit Catatan</span>
            </>
          ) : (
            <>
              <span className="p-1 rounded-md bg-blue-600/20 text-blue-400 border border-blue-500/30">
                <Plus className="w-3 h-3" />
              </span>
              <span className="font-semibold text-zinc-100">Tulis Catatan Baru</span>
            </>
          )}
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={editingNote ? onCancelEdit : handleCancelNew}
          className="min-h-[36px] sm:min-h-0 sm:h-6 px-2.5 sm:px-2 gap-1 text-xs sm:text-[11px] text-muted-foreground hover:text-foreground shrink-0"
          title="Tutup form catatan (kembali ke tombol ringkas)"
        >
          <X className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
          <span>Tutup</span>
        </Button>
      </div>

      {/* Title Input */}
      <Input
        type="text"
        value={title}
        maxLength={200}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Judul catatan (opsional, maks 200 karakter)..."
        className="border-0 shadow-none focus-visible:ring-0 px-1 min-h-[40px] sm:min-h-0 sm:h-8 text-base sm:text-sm font-semibold text-card-foreground placeholder:text-muted-foreground mb-1 bg-transparent"
        id="input-note-title"
      />

      {/* Content Textarea */}
      <Textarea
        ref={textareaRef}
        value={content}
        maxLength={50000}
        onChange={(e) => setContent(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Ketik catatan cepat, tempel teks, atau tekan Ctrl+V untuk menempel gambar dari clipboard..."
        rows={4}
        className="border-0 shadow-none focus-visible:ring-0 px-1 text-base sm:text-sm text-card-foreground/90 placeholder:text-muted-foreground resize-none leading-relaxed bg-transparent min-h-[104px] sm:min-h-[96px]"
        id="textarea-note-content"
      />

      {/* Image Compression Indicator */}
      {isCompressing && (
        <div className="mt-2.5 p-2 rounded-lg bg-[#181B22] border border-blue-500/30 flex items-center gap-2 text-xs text-blue-300">
          <Zap className="w-3.5 h-3.5 animate-spin text-blue-400" />
          <span>Mengompres gambar clipboard ke format WebP ringan (~30KB-80KB)...</span>
        </div>
      )}

      {/* Attached Image Preview */}
      {imageUrl && !isCompressing && (
        <div className="mt-2.5 rounded-xl border border-[#272B35] bg-[#181B22] p-2">
          <div className="flex items-center justify-between pb-1.5 px-1 text-[11px] text-zinc-400 border-b border-[#21252D] mb-2">
            <span className="flex items-center gap-1.5 text-blue-300 font-medium">
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Gambar Terlampir (WebP)</span>
            </span>
            <div className="flex items-center gap-2">
              {compressionStats && (
                <span className="text-zinc-500 font-mono text-[10px] hidden sm:inline">{compressionStats}</span>
              )}
              <button
                type="button"
                onClick={() => {
                  setImageUrl(undefined);
                  setCompressionStats(null);
                }}
                className="text-red-400 hover:text-red-300 text-[11px] flex items-center gap-1 cursor-pointer"
                title="Hapus gambar terlampir"
              >
                <Trash2 className="w-3 h-3" />
                <span>Hapus</span>
              </button>
            </div>
          </div>

          <div className="relative max-h-48 overflow-hidden rounded-lg bg-black/40 flex items-center justify-center">
            <img
              src={imageUrl}
              alt="Lampiran Catatan"
              className="max-h-48 w-auto object-contain rounded"
            />
          </div>
        </div>
      )}

      {/* Editor Controls Bar */}
      {(isExpanded || editingNote) && (
        <div className="mt-3 pt-2.5 border-t border-[#21252D] flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-2 text-xs">
          {/* Tag Category Selector */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar snap-x py-0.5 w-full sm:w-auto max-w-full">
            <span className="text-[11px] text-muted-foreground mr-1 hidden sm:inline shrink-0">Tag:</span>
            {CATEGORIES.map((cat) => (
              <Button
                key={cat.id}
                type="button"
                variant={tag === cat.id ? 'secondary' : 'outline'}
                size="sm"
                onClick={() => setTag(cat.id)}
                className="min-h-[38px] sm:min-h-0 sm:h-7 px-2.5 sm:px-2 gap-1.5 text-xs sm:text-[11px] shrink-0 snap-start"
              >
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${cat.dotColor}`}></span>
                <span>{cat.label}</span>
              </Button>
            ))}
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-end gap-1.5 w-full sm:w-auto sm:ml-auto">
            {/* Attach Image Button */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              title="Pilih gambar dari file (atau tempel langsung dengan Ctrl+V)"
              className="min-h-[40px] sm:min-h-0 sm:h-7 px-3 sm:px-2.5 gap-1.5 sm:gap-1 text-xs"
              id="btn-upload-image"
            >
              <ImageIcon className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <span>{imageUrl ? 'Ganti Foto' : 'Foto'}</span>
            </Button>

            {/* Quick Paste from Clipboard */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handlePasteClipboard}
              title="Tempel teks atau gambar langsung dari Clipboard"
              className="min-h-[40px] sm:min-h-0 sm:h-7 px-3 sm:px-2.5 gap-1.5 sm:gap-1 text-xs"
              id="btn-paste-clipboard"
            >
              <ClipboardPaste className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <span>Tempel</span>
            </Button>

            {/* Batal Button */}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={editingNote ? onCancelEdit : handleCancelNew}
              className="min-h-[40px] sm:min-h-0 sm:h-7 px-3 sm:px-2.5 text-xs text-muted-foreground"
              title="Batal dan tutup form"
            >
              Batal
            </Button>

            {/* Save Button */}
            <Button
              type="button"
              size="sm"
              onClick={handleSave}
              className="min-h-[40px] sm:min-h-0 sm:h-7 px-4 sm:px-3.5 gap-1.5 text-xs flex-1 sm:flex-none"
              id="btn-save-note"
            >
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{editingNote ? 'Perbarui' : 'Simpan'}</span>
            </Button>
          </div>
        </div>
      )}

      {/* Mini info bar when expanded */}
      {(isExpanded || editingNote) && (
        <div className="mt-1.5 flex items-center justify-between text-[10px] text-zinc-500 px-1">
          <span>
            {wordsCount} kata • {charsCount} karakter {imageUrl && '• 📷 1 Gambar'}
          </span>
          <span className="hidden sm:inline">Ctrl+V untuk gambar • Ctrl+Enter untuk simpan</span>
        </div>
      )}
    </div>
  );
};

export const NoteEditor = React.memo(NoteEditorComponent);
