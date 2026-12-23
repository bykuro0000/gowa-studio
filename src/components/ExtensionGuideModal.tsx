import React, { useState, useEffect, useRef } from 'react';
import { Check, Copy, Chrome, Download, Package, MessageSquare } from 'lucide-react';
import { copyTextToClipboard } from '../utils/clipboard';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

interface ExtensionGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  onShowToast: (msg: string, type?: 'success' | 'info' | 'error') => void;
  onDownloadZip: () => void;
}

export const ExtensionGuideModal: React.FC<ExtensionGuideModalProps> = ({
  isOpen,
  onClose,
  onShowToast,
  onDownloadZip,
}) => {
  const [copiedManifest, setCopiedManifest] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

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

  const manifestContent = `{
  "manifest_version": 3,
  "name": "GoWa Studio — WAHA GOWS & Workspace Assistant",
  "short_name": "GoWa Studio",
  "version": "1.0.1",
  "description": "Asisten produktivitas ringan (Catatan Cepat, Jadwal, Tugas & Alarm, Tab Revolver) dan Gateway WAHA GOWS Lengkap dengan 1-Klik Desktop Pairing.",
  "permissions": [
    "storage",
    "sidePanel",
    "contextMenus",
    "alarms",
    "notifications",
    "clipboardWrite"
  ],
  "optional_permissions": [
    "tabs",
    "clipboardRead"
  ],
  "commands": {
    "toggle_command_palette": {
      "suggested_key": {
        "default": "Alt+K",
        "mac": "Alt+K"
      },
      "description": "Buka Command Palette"
    },
    "toggle-rotation": {
      "suggested_key": {
        "default": "Alt+Shift+R"
      },
      "description": "Toggle Fullscreen Tab Revolver Rotation"
    },
    "_execute_action": {
      "suggested_key": {
        "default": "Alt+Shift+C",
        "mac": "Alt+Shift+C"
      },
      "description": "Buka GoWa Studio di Side Panel"
    }
  },
  "host_permissions": [
    "http://127.0.0.1/*",
    "http://localhost/*",
    "https://docs.google.com/*",
    "https://*.googleusercontent.com/*"
  ],
  "action": {
    "default_title": "Buka GoWa Studio di Side Panel",
    "default_icon": {
      "16": "icons/icon-16.png",
      "32": "icons/icon-32.png",
      "48": "icons/icon-48.png",
      "128": "icons/icon-128.png"
    }
  },
  "side_panel": {
    "default_path": "index.html?mode=sidebar"
  },
  "background": {
    "service_worker": "background.js"
  },
  "content_security_policy": {
    "extension_pages": "script-src 'self'; object-src 'self'"
  },
  "icons": {
    "16": "icons/icon-16.png",
    "32": "icons/icon-32.png",
    "48": "icons/icon-48.png",
    "128": "icons/icon-128.png"
  }
}`;

  const handleCopyManifest = async () => {
    const success = await copyTextToClipboard(manifestContent);
    if (success) {
      setCopiedManifest(true);
      onShowToast('manifest.json disalin ke clipboard!', 'success');
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedManifest(false);
        copyTimerRef.current = null;
      }, 2000);
    }
  };

  const handleDownloadManifest = () => {
    const blob = new Blob([manifestContent], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'manifest.json';
    a.click();
    URL.revokeObjectURL(url);
    onShowToast('manifest.json berhasil diunduh!', 'success');
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-lg p-0 overflow-hidden bg-card border-border max-h-[90vh] flex flex-col">
        {/* Modal Header */}
        <DialogHeader className="px-5 py-4 border-b border-border bg-muted/40 flex-row items-center gap-2.5 space-y-0">
          <div className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 text-primary flex items-center justify-center shrink-0">
            <Chrome className="w-4 h-4" />
          </div>
          <div>
            <DialogTitle id="ext-guide-title" className="text-sm font-semibold text-card-foreground">
              Cara Pasang di Google Chrome
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Panduan mudah memasang ekstensi ini di Chrome
            </DialogDescription>
          </div>
        </DialogHeader>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs text-card-foreground/90">
          {/* Direct ZIP Download Box */}
          <div className="p-3.5 bg-[#16181F] border border-[#272B35] rounded-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex-1">
              <div className="flex items-center gap-1.5 font-semibold text-neutral-100 text-xs mb-0.5">
                <Package className="w-4 h-4 text-blue-400" />
                <span>Paket Ekstensi Siap Pasang (.ZIP) - Rekomendasi</span>
              </div>
              <p className="text-[11px] text-zinc-400 leading-snug">
                Sudah lengkap terkompilasi berisi <code className="text-blue-300">manifest.json</code>, ikon resmi, dan aset siap pakai. Cukup ekstrak lalu pilih foldernya di Chrome.
              </p>
            </div>
            <button
              onClick={onDownloadZip}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#2563EB] hover:bg-blue-600 text-white font-medium text-xs rounded-md shadow-xs transition-all active:scale-95 whitespace-nowrap shrink-0"
              id="btn-download-extension-zip-modal"
            >
              <Download className="w-4 h-4" />
              <span>Unduh Paket .ZIP</span>
            </button>
          </div>

          {/* Solusi Eror File Manifes */}
          <div className="p-3 bg-[#16181F] border border-amber-500/30 rounded-lg">
            <div className="flex items-center gap-1.5 font-semibold text-amber-400 text-xs mb-1">
              <span>⚠️ Mengatasi "File manifes tidak ada atau tidak dapat dibaca"</span>
            </div>
            <p className="text-[11px] text-zinc-300 leading-relaxed">
              Jika Anda mengunduh arsip ekstensi (ekstrak folder ZIP hasil unduhan terlebih dahulu):
            </p>
            <ul className="list-disc list-inside text-[11px] text-zinc-400 mt-1 space-y-0.5">
              <li>Pilih subfolder <strong className="text-blue-300 font-mono">chrome-extension</strong> di dalamnya, ATAU</li>
              <li>Unduh langsung tombol <strong className="text-blue-300">"Unduh Paket .ZIP"</strong> di atas (langsung siap dimuat tanpa perlu compile).</li>
            </ul>
          </div>

          {/* Step 1 */}
          <div className="flex gap-3">
            <div className="w-6 h-6 rounded-full bg-[#181B22] border border-[#272B35] text-blue-400 flex items-center justify-center text-xs font-bold shrink-0">
              1
            </div>
            <div>
              <h3 className="font-semibold text-neutral-100 text-xs mb-0.5">Ekspor atau Unduh Proyek</h3>
              <p className="text-zinc-400 leading-relaxed">
                Anda dapat mengekspor kode aplikasi (.ZIP) dari repository atau folder build. File <code className="bg-[#181B22] border border-[#272B35] px-1 py-0.5 rounded font-mono text-[11px] text-blue-300">manifest.json</code> sudah otomatis tersedia di dalam folder aplikasi ini!
              </p>
            </div>
          </div>

          {/* Step 2 */}
          <div className="flex gap-3">
            <div className="w-6 h-6 rounded-full bg-[#181B22] border border-[#272B35] text-blue-400 flex items-center justify-center text-xs font-bold shrink-0">
              2
            </div>
            <div>
              <h3 className="font-semibold text-neutral-100 text-xs mb-0.5">Buka Halaman Ekstensi Chrome</h3>
              <p className="text-zinc-400 leading-relaxed">
                Buka tab baru di browser Google Chrome, lalu ketik alamat berikut di address bar:
              </p>
              <div className="mt-1.5 p-2 bg-[#111317] border border-[#272B35] rounded-md font-mono text-[11px] text-blue-300 flex items-center justify-between">
                <span>chrome://extensions</span>
                <button
                  onClick={async () => {
                    await copyTextToClipboard('chrome://extensions');
                    onShowToast('Tersalin!', 'success');
                  }}
                  className="text-zinc-400 hover:text-white text-[10px] font-sans font-medium underline"
                >
                  Salin Teks
                </button>
              </div>
            </div>
          </div>

          {/* Step 3 */}
          <div className="flex gap-3">
            <div className="w-6 h-6 rounded-full bg-[#181B22] border border-[#272B35] text-blue-400 flex items-center justify-center text-xs font-bold shrink-0">
              3
            </div>
            <div>
              <h3 className="font-semibold text-neutral-100 text-xs mb-0.5">Aktifkan Developer Mode</h3>
              <p className="text-zinc-400 leading-relaxed">
                Aktifkan tombol geser <span className="font-semibold text-white">"Mode Pengembang" (Developer mode)</span> di pojok kanan atas halaman ekstensi Chrome.
              </p>
            </div>
          </div>

          {/* Step 4 */}
          <div className="flex gap-3">
            <div className="w-6 h-6 rounded-full bg-[#181B22] border border-[#272B35] text-blue-400 flex items-center justify-center text-xs font-bold shrink-0">
              4
            </div>
            <div>
              <h3 className="font-semibold text-neutral-100 text-xs mb-0.5">Muat Ekstensi (Load unpacked)</h3>
              <p className="text-zinc-400 leading-relaxed">
                Klik tombol <span className="font-semibold text-white">"Muat yang belum dibongkar" (Load unpacked)</span> di kiri atas, lalu pilih folder build aplikasi ini (folder <code className="bg-[#181B22] border border-[#272B35] px-1 py-0.5 rounded font-mono text-[11px] text-blue-300">dist</code> atau root proyek).
              </p>
            </div>
          </div>

          {/* Step 5 */}
          <div className="flex gap-3">
            <div className="w-6 h-6 rounded-full bg-[#2563EB] text-white flex items-center justify-center text-xs font-bold shrink-0 shadow-xs">
              ✓
            </div>
            <div>
              <h3 className="font-semibold text-neutral-100 text-xs mb-0.5">Selesai! Sematkan ke Toolbar</h3>
              <p className="text-zinc-400 leading-relaxed">
                Klik ikon puzzle 🧩 di pojok kanan atas Chrome, lalu klik ikon pin di samping <strong className="text-zinc-200">GoWa Studio</strong> agar selalu siap dibuka kapan saja dengan satu klik!
              </p>
            </div>
          </div>

          {/* Dashboard Jadwal Feature Box */}
          <div className="p-3 bg-[#16181F] border border-[#272B35] rounded-lg">
            <div className="flex items-center gap-1.5 font-semibold text-neutral-100 text-xs mb-1">
              <span>📅 Dashboard Jadwal Fleksibel (Ringkas untuk Sidebar)</span>
            </div>
            <p className="text-[11px] text-zinc-300 leading-relaxed">
              Didesain khusus untuk menyederhanakan spreadsheet jadwal yang kompleks menjadi tampilan kartu ringkas yang pas di <strong>Sidebar Chrome</strong>. Susunan data rapi per kode lokasi, tanggal, jam sesi, dan pengampu/topik dengan warna pembeda otomatis, 1-klik salin jadwal ke WhatsApp, impor dari spreadsheet Google Sheets, serta kamus singkatan kustom!
            </p>
          </div>

          {/* WhatsApp Gateway (WAHA GOWS & Desktop Connector) Feature Box */}
          <div className="p-3 bg-[#16181F] border border-[#272B35] rounded-lg space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-neutral-100 text-xs">
              <MessageSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>WhatsApp Gateway (100% WAHA GOWS + Desktop Connector)</span>
            </div>
            <p className="text-[11px] text-zinc-300 leading-relaxed">
              Mendukung penuh <strong>Aplikasi Desktop GoWa Studio (Windows .exe &amp; Linux .AppImage/.deb)</strong> dengan engine native <strong>WAHA GOWS</strong> (tanpa Docker &amp; hemat RAM) serta daemon otomasi 24/7. Dari tab <strong>Desktop &amp; GOWS Hub</strong>, klik <strong>Minta Pairing 1-Klik</strong> untuk menghubungkan ekstensi Chrome ke engine lokal secara otomatis!
            </p>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Fitur GOWS lengkap: Multi-sesi QR/Pairing Code, Kirim Teks/Media/Video/Voice/Event Kalender/List Interaktif, Status/Stories, Channels, Groups Pro, Labels CRM, LID Resolver, &amp; Call Auto-Rejector.
            </p>
          </div>

          {/* New Image Clipboard & Drag-and-Drop Feature Box */}
          <div className="p-3 bg-[#16181F] border border-[#272B35] rounded-lg">
            <div className="flex items-center gap-1.5 font-semibold text-neutral-100 text-xs mb-1">
              <span>🖼️ Tempel Gambar Clipboard (Ctrl + V) & Susun Catatan (Drag & Drop)</span>
            </div>
            <ul className="list-disc list-inside text-[11px] text-zinc-300 space-y-1 leading-relaxed">
              <li><strong>Tempel Gambar (Ctrl + V):</strong> Ambil screenshot (Win+Shift+S / Cmd+Shift+4) lalu tekan <code>Ctrl+V</code> di editor catatan. Gambar otomatis dikompresi ke format WebP super ringan (~30KB–80KB) tanpa menghabiskan kuota memori!</li>
              <li><strong>Upload & Drop Foto:</strong> Anda juga bisa drag & drop file foto langsung ke kotak editor atau klik tombol <em>"Foto"</em>.</li>
              <li><strong>Zoom Gambar:</strong> Klik pada gambar di kartu catatan untuk memperbesar tampilan (Lightbox).</li>
              <li><strong>Drag & Drop Urutan:</strong> Tahan dan geser ikon titik enam (<code className="text-blue-300">⋮⋮</code>) pada catatan untuk menyusun urutan prioritas sesuai keinginan.</li>
            </ul>
          </div>

          {/* New Sidebar Feature Box */}
          <div className="p-3 bg-[#16181F] border border-[#272B35] rounded-lg">
            <div className="flex items-center gap-1.5 font-semibold text-neutral-100 text-xs mb-1">
              <span>📌 Cara Menggunakan Mode Sidebar (Chrome Side Panel)</span>
            </div>
            <p className="text-[11px] text-zinc-300 leading-relaxed">
              Ekstensi ini mendukung penuh fitur <strong>Google Chrome Side Panel</strong>:
            </p>
            <ul className="list-disc list-inside text-[11px] text-zinc-400 mt-1 space-y-1">
              <li>Buka <strong>Command Palette (Alt+K)</strong> lalu pilih <strong>Mode Bilah Samping (Side Panel)</strong>.</li>
              <li>Klik ikon <strong>Side Panel</strong> di pojok kanan atas Chrome (di samping profil), lalu pilih <strong>GoWa Studio</strong>.</li>
              <li>Atau <strong>klik kanan</strong> di halaman web mana saja lalu pilih <span className="text-zinc-200 font-medium">"Buka GoWa Studio di Sidebar"</span>. Catatan akan tetap terbuka di samping saat Anda berselancar di web!</li>
            </ul>
          </div>

          {/* Manifest Preview Accordion / Code */}
          <div className="pt-2 border-t border-[#21252D]">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-semibold text-zinc-400">File manifest.json (Manifest V3):</span>
              <div className="flex gap-2">
                <button
                  onClick={handleCopyManifest}
                  className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white"
                >
                  {copiedManifest ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedManifest ? 'Tersalin' : 'Salin JSON'}</span>
                </button>
                <button
                  onClick={handleDownloadManifest}
                  className="text-[11px] text-blue-400 hover:text-blue-300 underline"
                >
                  Unduh File
                </button>
              </div>
            </div>
            <pre className="p-2.5 bg-[#111317] text-zinc-300 border border-[#21252D] rounded-md font-mono text-[10px] leading-snug overflow-x-auto">
              {manifestContent}
            </pre>
          </div>
        </div>

        {/* Modal Footer */}
        <DialogFooter className="px-5 py-3 border-t border-border bg-muted/40">
          <Button type="button" size="sm" onClick={onClose} className="text-xs">
            Tutup Panduan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
