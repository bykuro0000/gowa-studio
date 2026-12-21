import React, { useRef, useState, useEffect } from 'react';
import { Upload, Download, FileText } from 'lucide-react';
import { Note } from '../types';
import { exportNotesToJson, exportNotesToTxt, importNotesFromJson } from '../utils/storage';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';

interface ImportExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  notes: Note[];
  onImportSuccess: (importedNotes: Note[]) => void;
  onShowToast: (msg: string, type?: 'success' | 'info' | 'error') => void;
}

export const ImportExportModal: React.FC<ImportExportModalProps> = ({
  isOpen,
  onClose,
  notes,
  onImportSuccess,
  onShowToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    readAndImportFile(file);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const readAndImportFile = (file: File) => {
    // File size guard (max 12 MB) to allow backups with compressed images
    if (file.size > 12 * 1024 * 1024) {
      onShowToast('Ukuran file terlalu besar! Maksimal 12 MB.', 'error');
      return;
    }

    // Ensure valid json extension or mime type
    const isJsonExt = file.name.toLowerCase().endsWith('.json');
    if (!isJsonExt && file.type && !file.type.includes('json') && !file.type.includes('text')) {
      onShowToast('Format file harus berupa dokumen .json.', 'error');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      const parsedNotes = importNotesFromJson(content);
      if (parsedNotes && parsedNotes.length > 0) {
        onImportSuccess(parsedNotes);
        onShowToast(`Berhasil mengimpor dan memvalidasi ${parsedNotes.length} catatan!`, 'success');
        onClose();
      } else {
        onShowToast('Format file JSON tidak valid, rusak, atau tidak sesuai skema catatan.', 'error');
      }
    };
    reader.onerror = () => {
      onShowToast('Gagal membaca file.', 'error');
    };
    reader.readAsText(file);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      readAndImportFile(file);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md p-0 overflow-hidden bg-card border-border">
        {/* Header */}
        <DialogHeader className="px-5 py-4 border-b border-border bg-muted/40">
          <DialogTitle id="import-export-title" className="text-sm font-semibold text-card-foreground">
            Kelola Cadangan Data
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Ekspor, impor, atau pulihkan catatan browser &amp; cadangan
          </DialogDescription>
        </DialogHeader>

        {/* Content */}
        <div className="p-5 space-y-4 text-xs">
          {/* Export Section */}
          <div>
            <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block mb-2">
              Ekspor Cadangan
            </span>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  exportNotesToJson(notes);
                  onShowToast('File JSON cadangan berhasil diunduh!', 'success');
                }}
                className="h-auto justify-start gap-2 p-3 text-left"
              >
                <Download className="w-4 h-4 text-primary shrink-0" />
                <div>
                  <div className="font-semibold text-xs text-card-foreground">Ekspor JSON</div>
                  <div className="text-[10px] text-muted-foreground font-normal">Format cadangan lengkap</div>
                </div>
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  exportNotesToTxt(notes);
                  onShowToast('File Teks (.txt) berhasil diunduh!', 'success');
                }}
                className="h-auto justify-start gap-2 p-3 text-left"
              >
                <FileText className="w-4 h-4 text-primary shrink-0" />
                <div>
                  <div className="font-semibold text-xs text-card-foreground">Ekspor Teks (.txt)</div>
                  <div className="text-[10px] text-muted-foreground font-normal">Mudah dibaca langsung</div>
                </div>
              </Button>
            </div>
          </div>

          {/* Import Section */}
          <div>
            <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block mb-2">
              Impor Cadangan
            </span>
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileUpload}
              accept=".json"
              className="hidden"
            />
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-lg p-5 text-center cursor-pointer transition-colors ${
                isDragging
                  ? 'border-primary bg-primary/10'
                  : 'border-border hover:border-primary/50 bg-muted/20'
              }`}
            >
              <Upload className="w-5 h-5 mx-auto mb-1.5 text-primary" />
              <p className="font-semibold text-card-foreground text-xs">
                Klik untuk memilih file cadangan (.json)
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">atau seret file JSON ke area ini</p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <DialogFooter className="px-5 py-3 border-t border-border bg-muted/40">
          <Button type="button" size="sm" onClick={onClose} className="text-xs">
            Selesai
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
