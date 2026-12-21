import React, { useEffect, useState } from 'react';
import { Command } from 'cmdk';
import {
  Search,
  FileText,
  Plus,
  ClipboardPaste,
  Download,
  Calendar,
  CheckSquare,
  HardDrive,
  Tv,
  Maximize2,
  Minimize2,
  PanelRight,
  HelpCircle,
  MessageSquare,
  Command as CmdIcon,
  X,
  Volume2,
} from 'lucide-react';
import { ViewMode } from '../types';

export interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  // Note actions
  onCreateNote?: () => void;
  onPasteClipboard?: () => void;
  onExportJson?: () => void;
  onExportTxt?: () => void;
  onOpenGoogleDrive?: () => void;
  onDownloadZip?: () => void;
  // Navigation actions
  onSwitchTab?: (tab: 'notes' | 'schedule' | 'tasks_alarms') => void;
  // Jadwal & WAHA Center
  onOpenWABlast?: () => void;
  onOpenScheduleModal?: () => void;
  // View mode
  viewMode?: ViewMode;
  onSelectViewMode?: (mode: ViewMode) => void;
  // System / Guide
  onOpenGuide?: () => void;
  onOpenTabRevolver?: () => void;
  onTestAlarmSound?: () => void;
  // Stats
  notesCount?: number;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  onClose,
  onCreateNote,
  onPasteClipboard,
  onExportJson,
  onExportTxt,
  onOpenGoogleDrive,
  onDownloadZip,
  onSwitchTab,
  onOpenWABlast,
  onOpenScheduleModal,
  viewMode,
  onSelectViewMode,
  onOpenGuide,
  onOpenTabRevolver,
  onTestAlarmSound,
  notesCount = 0
}) => {
  const [query, setQuery] = useState('');

  // Handle global keydown when open
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const executeAction = (action?: () => void) => {
    if (action) {
      action();
    }
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[99999] flex items-start justify-center pt-[10vh] sm:pt-[12vh] px-3 sm:px-4 font-sans antialiased"
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/75 backdrop-blur-md transition-opacity duration-150"
      />

      {/* Command Modal Window */}
      <div className="relative w-full max-w-[620px] rounded-2xl bg-zinc-950/95 border border-white/10 shadow-2xl shadow-black/90 backdrop-blur-2xl overflow-hidden flex flex-col text-zinc-100">
        <Command
              loop
              className="w-full flex flex-col focus:outline-none"
              value={query}
              onValueChange={setQuery}
            >
              {/* Search Bar Input */}
              <div className="flex items-center px-4 py-3.5 border-b border-white/10 gap-3 bg-zinc-900/40">
                <Search className="w-5 h-5 text-indigo-400 shrink-0" strokeWidth={1.75} />
                <Command.Input
                  autoFocus
                  placeholder="Ketik perintah atau cari fitur... (Alt+K)"
                  className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none font-medium"
                />
                <div className="flex items-center gap-1.5 shrink-0">
                  <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] font-mono text-zinc-400">
                    Esc
                  </kbd>
                  <button
                    type="button"
                    onClick={onClose}
                    className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/5 transition-colors"
                  >
                    <X className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                </div>
              </div>

              {/* Items List */}
              <Command.List className="max-h-[380px] overflow-y-auto p-2 focus:outline-none">
                <Command.Empty className="py-12 text-center text-xs text-zinc-500">
                  Tidak ada perintah atau fitur yang cocok dengan "{query}".
                </Command.Empty>

                {/* Grup 1: Tindakan Catatan Cepat */}
                <Command.Group
                  heading="Catatan & Dokumen"
                  className="px-2 py-1.5 text-[11px] font-semibold text-zinc-400 tracking-wider uppercase"
                >
                  <Command.Item
                    onSelect={() => executeAction(onCreateNote)}
                    className="flex items-center justify-between px-3 py-2.5 rounded-lg text-xs text-zinc-200 cursor-pointer transition-colors hover:bg-white/5 aria-selected:bg-white/10 aria-selected:text-white"
                  >
                    <div className="flex items-center gap-2.5">
                      <Plus className="w-4 h-4 text-emerald-400" strokeWidth={1.75} />
                      <span className="font-medium">Tulis Catatan Baru</span>
                    </div>
                    <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] font-mono text-zinc-400">
                      Baru
                    </kbd>
                  </Command.Item>

                  <Command.Item
                    onSelect={() => executeAction(onPasteClipboard)}
                    className="flex items-center justify-between px-3 py-2.5 rounded-lg text-xs text-zinc-200 cursor-pointer transition-colors hover:bg-white/5 aria-selected:bg-white/10 aria-selected:text-white"
                  >
                    <div className="flex items-center gap-2.5">
                      <ClipboardPaste className="w-4 h-4 text-sky-400" strokeWidth={1.75} />
                      <span className="font-medium">Tempel Catatan dari Clipboard</span>
                    </div>
                    <span className="text-[10px] text-zinc-500">Ctrl+V Cepat</span>
                  </Command.Item>

                  <Command.Item
                    onSelect={() => executeAction(onOpenGoogleDrive)}
                    className="flex items-center justify-between px-3 py-2.5 rounded-lg text-xs text-zinc-200 cursor-pointer transition-colors hover:bg-white/5 aria-selected:bg-white/10 aria-selected:text-white"
                  >
                    <div className="flex items-center gap-2.5">
                      <HardDrive className="w-4 h-4 text-amber-400" strokeWidth={1.75} />
                      <span className="font-medium">Sinkronisasi &amp; Cadangan Google Drive</span>
                    </div>
                    <span className="text-[10px] text-amber-400/80 font-mono">Cloud (Opsional)</span>
                  </Command.Item>

                  <Command.Item
                    onSelect={() => executeAction(onExportJson)}
                    className="flex items-center justify-between px-3 py-2.5 rounded-lg text-xs text-zinc-200 cursor-pointer transition-colors hover:bg-white/5 aria-selected:bg-white/10 aria-selected:text-white"
                  >
                    <div className="flex items-center gap-2.5">
                      <Download className="w-4 h-4 text-purple-400" strokeWidth={1.75} />
                      <span className="font-medium">Ekspor Seluruh Catatan (.JSON)</span>
                    </div>
                    <span className="text-[10px] text-zinc-500">{notesCount} Catatan</span>
                  </Command.Item>

                  <Command.Item
                    onSelect={() => executeAction(onExportTxt)}
                    className="flex items-center justify-between px-3 py-2.5 rounded-lg text-xs text-zinc-200 cursor-pointer transition-colors hover:bg-white/5 aria-selected:bg-white/10 aria-selected:text-white"
                  >
                    <div className="flex items-center gap-2.5">
                      <FileText className="w-4 h-4 text-zinc-400" strokeWidth={1.75} />
                      <span className="font-medium">Ekspor Catatan Ringkas (.TXT)</span>
                    </div>
                    <span className="text-[10px] text-zinc-500">Teks Murni</span>
                  </Command.Item>
                </Command.Group>

                {/* Grup 2: Navigasi Dashboard Utama */}
                <Command.Group
                  heading="Navigasi Menu Utama"
                  className="px-2 py-1.5 mt-2 text-[11px] font-semibold text-zinc-400 tracking-wider uppercase"
                >
                  <Command.Item
                    onSelect={() => executeAction(() => onSwitchTab?.('notes'))}
                    className="flex items-center justify-between px-3 py-2.5 rounded-lg text-xs text-zinc-200 cursor-pointer transition-colors hover:bg-white/5 aria-selected:bg-white/10 aria-selected:text-white"
                  >
                    <div className="flex items-center gap-2.5">
                      <FileText className="w-4 h-4 text-blue-400" strokeWidth={1.75} />
                      <span className="font-medium">Buka Tab Catatan Cepat</span>
                    </div>
                    <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] font-mono text-zinc-400">
                      Tab 1
                    </kbd>
                  </Command.Item>

                  <Command.Item
                    onSelect={() => executeAction(() => onSwitchTab?.('schedule'))}
                    className="flex items-center justify-between px-3 py-2.5 rounded-lg text-xs text-zinc-200 cursor-pointer transition-colors hover:bg-white/5 aria-selected:bg-white/10 aria-selected:text-white"
                  >
                    <div className="flex items-center gap-2.5">
                      <Calendar className="w-4 h-4 text-teal-400" strokeWidth={1.75} />
                      <span className="font-medium">Buka Dashboard Jadwal</span>
                    </div>
                    <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] font-mono text-zinc-400">
                      Tab 2
                    </kbd>
                  </Command.Item>

                  {onOpenScheduleModal && (
                    <Command.Item
                      onSelect={() => executeAction(onOpenScheduleModal)}
                      className="flex items-center justify-between px-3 py-2.5 rounded-lg text-xs text-zinc-200 cursor-pointer transition-colors hover:bg-white/5 aria-selected:bg-white/10 aria-selected:text-white"
                    >
                      <div className="flex items-center gap-2.5">
                        <Maximize2 className="w-4 h-4 text-teal-300" strokeWidth={1.75} />
                        <span className="font-medium">Buka Dashboard Jadwal (Modal Layar Penuh)</span>
                      </div>
                      <span className="text-[10px] text-teal-400 font-mono">Modal</span>
                    </Command.Item>
                  )}

                  <Command.Item
                    onSelect={() => executeAction(() => onSwitchTab?.('tasks_alarms'))}
                    className="flex items-center justify-between px-3 py-2.5 rounded-lg text-xs text-zinc-200 cursor-pointer transition-colors hover:bg-white/5 aria-selected:bg-white/10 aria-selected:text-white"
                  >
                    <div className="flex items-center gap-2.5">
                      <CheckSquare className="w-4 h-4 text-indigo-400" strokeWidth={1.75} />
                      <span className="font-medium">Buka Menu Tugas &amp; Alarm Pengingat</span>
                    </div>
                    <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] font-mono text-zinc-400">
                      Tab 3
                    </kbd>
                  </Command.Item>
                </Command.Group>

                {/* Grup 3: WAHA (WhatsApp HTTP API) */}
                <Command.Group
                  heading="WhatsApp Gateway (WAHA)"
                  className="px-2 py-1.5 mt-2 text-[11px] font-semibold text-zinc-400 tracking-wider uppercase"
                >
                  <Command.Item
                    onSelect={() => executeAction(onOpenWABlast)}
                    className="flex items-center justify-between px-3 py-2.5 rounded-lg text-xs text-zinc-200 cursor-pointer transition-colors hover:bg-white/5 aria-selected:bg-white/10 aria-selected:text-white"
                  >
                    <div className="flex items-center gap-2.5">
                      <MessageSquare className="w-4 h-4 text-emerald-400" strokeWidth={1.75} />
                      <span className="font-medium">Buka WhatsApp Gateway (Perangkat, Pesan, Broadcast &amp; Webhook)</span>
                    </div>
                    <span className="text-[10px] text-emerald-400 font-mono">WAHA</span>
                  </Command.Item>
                </Command.Group>

                {/* Grup 4: Mode Tampilan Layar */}
                <Command.Group
                  heading="Mode Tampilan & Tata Letak"
                  className="px-2 py-1.5 mt-2 text-[11px] font-semibold text-zinc-400 tracking-wider uppercase"
                >
                  <Command.Item
                    onSelect={() => executeAction(() => onSelectViewMode?.('expanded'))}
                    className="flex items-center justify-between px-3 py-2.5 rounded-lg text-xs text-zinc-200 cursor-pointer transition-colors hover:bg-white/5 aria-selected:bg-white/10 aria-selected:text-white"
                  >
                    <div className="flex items-center gap-2.5">
                      <Maximize2 className="w-4 h-4 text-zinc-300" strokeWidth={1.75} />
                      <span className="font-medium">Mode Layar Penuh (Fluid Responsive)</span>
                    </div>
                    {viewMode === 'expanded' && (
                      <span className="text-[10px] text-emerald-400 font-medium">● Aktif</span>
                    )}
                  </Command.Item>

                  <Command.Item
                    onSelect={() => executeAction(() => onSelectViewMode?.('sidebar'))}
                    className="flex items-center justify-between px-3 py-2.5 rounded-lg text-xs text-zinc-200 cursor-pointer transition-colors hover:bg-white/5 aria-selected:bg-white/10 aria-selected:text-white"
                  >
                    <div className="flex items-center gap-2.5">
                      <PanelRight className="w-4 h-4 text-zinc-300" strokeWidth={1.75} />
                      <span className="font-medium">Mode Bilah Samping (Side Panel 420px)</span>
                    </div>
                    {viewMode === 'sidebar' && (
                      <span className="text-[10px] text-emerald-400 font-medium">● Aktif</span>
                    )}
                  </Command.Item>

                  <Command.Item
                    onSelect={() => executeAction(() => onSelectViewMode?.('popup'))}
                    className="flex items-center justify-between px-3 py-2.5 rounded-lg text-xs text-zinc-200 cursor-pointer transition-colors hover:bg-white/5 aria-selected:bg-white/10 aria-selected:text-white"
                  >
                    <div className="flex items-center gap-2.5">
                      <Minimize2 className="w-4 h-4 text-zinc-300" strokeWidth={1.75} />
                      <span className="font-medium">Mode Jendela Popup Ekstensi (400×600 px)</span>
                    </div>
                    {viewMode === 'popup' && (
                      <span className="text-[10px] text-emerald-400 font-medium">● Aktif</span>
                    )}
                  </Command.Item>
                </Command.Group>

                {/* Grup 5: Alat & Panduan Ekstensi */}
                <Command.Group
                  heading="Alat & Panduan"
                  className="px-2 py-1.5 mt-2 text-[11px] font-semibold text-zinc-400 tracking-wider uppercase"
                >
                  {onOpenTabRevolver && (
                    <Command.Item
                      onSelect={() => executeAction(onOpenTabRevolver)}
                      className="flex items-center justify-between px-3 py-2.5 rounded-lg text-xs text-zinc-200 cursor-pointer transition-colors hover:bg-white/5 aria-selected:bg-white/10 aria-selected:text-white"
                    >
                      <div className="flex items-center gap-2.5">
                        <Tv className="w-4 h-4 text-purple-400" strokeWidth={1.75} />
                        <span className="font-medium">Seamless Fullscreen Tab Revolver (Kiosk)</span>
                      </div>
                      <kbd className="px-1.5 py-0.5 rounded bg-black/40 border border-white/10 text-[9px] font-mono text-purple-300">
                        Alt+Shift+R
                      </kbd>
                    </Command.Item>
                  )}

                  <Command.Item
                    onSelect={() => executeAction(onOpenGuide)}
                    className="flex items-center justify-between px-3 py-2.5 rounded-lg text-xs text-zinc-200 cursor-pointer transition-colors hover:bg-white/5 aria-selected:bg-white/10 aria-selected:text-white"
                  >
                    <div className="flex items-center gap-2.5">
                      <HelpCircle className="w-4 h-4 text-indigo-400" strokeWidth={1.75} />
                      <span className="font-medium">Panduan Lengkap &amp; Trik Ekstensi</span>
                    </div>
                    <span className="text-[10px] text-zinc-500">Docs</span>
                  </Command.Item>

                  <Command.Item
                    onSelect={() => executeAction(onDownloadZip)}
                    className="flex items-center justify-between px-3 py-2.5 rounded-lg text-xs text-zinc-200 cursor-pointer transition-colors hover:bg-white/5 aria-selected:bg-white/10 aria-selected:text-white"
                  >
                    <div className="flex items-center gap-2.5">
                      <Download className="w-4 h-4 text-teal-400" strokeWidth={1.75} />
                      <span className="font-medium">Unduh Paket Ekstensi Chrome (.ZIP)</span>
                    </div>
                    <span className="text-[10px] text-teal-400 font-mono">Unpacked Ready</span>
                  </Command.Item>

                  <Command.Item
                    onSelect={() => executeAction(onTestAlarmSound)}
                    className="flex items-center justify-between px-3 py-2.5 rounded-lg text-xs text-zinc-200 cursor-pointer transition-colors hover:bg-white/5 aria-selected:bg-white/10 aria-selected:text-white"
                  >
                    <div className="flex items-center gap-2.5">
                      <Volume2 className="w-4 h-4 text-amber-400" strokeWidth={1.75} />
                      <span className="font-medium">Uji Bunyi Alarm Web Audio</span>
                    </div>
                    <span className="text-[10px] text-zinc-500">Tes Speaker</span>
                  </Command.Item>
                </Command.Group>
              </Command.List>

              {/* Command Palette Navigation Footer */}
              <div className="flex items-center justify-between px-4 py-2.5 bg-zinc-900/70 border-t border-white/5 text-[11px] text-zinc-400">
                <div className="flex items-center gap-2">
                  <CmdIcon className="w-3.5 h-3.5 text-indigo-400" />
                  <span className="font-medium text-zinc-300">GoWa Studio Command Palette</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="flex items-center gap-1">
                    <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 font-mono text-[9px] text-zinc-300">↑↓</kbd> Navigasi
                  </span>
                  <span className="flex items-center gap-1">
                    <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 font-mono text-[9px] text-zinc-300">↵</kbd> Jalankan
                  </span>
                  <span className="flex items-center gap-1">
                    <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 font-mono text-[9px] text-zinc-300">Esc</kbd> Tutup
                  </span>
                </div>
              </div>
            </Command>
      </div>
    </div>
  );
};
