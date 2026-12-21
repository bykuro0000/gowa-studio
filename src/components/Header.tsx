import React, { useState, useRef } from 'react';
import { 
  FileText, 
  Search,
  Maximize2, 
  Minimize2, 
  Download, 
  Upload, 
  Trash2, 
  MoreVertical, 
  HardDrive,
  Package,
  Cloud,
  MessageSquare,
  ArrowUpRight,
  Calendar,
  ShieldCheck,
  Lock,
  Pin,
  PinOff,
  KeyRound,
  CheckSquare,
  Tv,
  Sun,
  Moon
} from 'lucide-react';

import type { User } from 'firebase/auth';
import { ViewMode } from '../types';
import type { WahaTab } from './WahaFonnteModal';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  AppThemeMode,
  getStoredTheme,
  setStoredTheme,
  applyThemeToDocument,
  THEME_CHANGE_EVENT,
} from '../utils/theme';

interface HeaderProps {
  viewMode: ViewMode;
  onToggleViewMode: () => void;
  onSelectViewMode?: (mode: ViewMode) => void;
  onOpenSidebar?: () => void;
  isSidebar?: boolean;
  notesCount: number;
  onOpenCommandPalette?: () => void;
  serverSyncStatus?: 'synced' | 'online' | 'syncing';
  currentUser?: User | null;
  onLockApp?: () => void;
  onOpenChangePin?: () => void;
  isAuthenticated?: boolean;
  onOpenGoogleDrive: () => void;
  onOpenWABlast: (initialTab?: WahaTab) => void;
  onOpenTasksAlarms?: () => void;
  onOpenTabRevolver?: () => void;
  onOpenScheduleDashboard: () => void;
  onOpenGuide: () => void;
  onDownloadZip: () => void;
  onExportJson: () => void;
  onExportTxt: () => void;
  onImportClick: () => void;
  onClearAll: () => void;
  isStickyAutoCollapse?: boolean;
  onToggleStickyAutoCollapse?: () => void;
}


const HeaderComponent: React.FC<HeaderProps> = ({
  viewMode,
  onToggleViewMode,
  onSelectViewMode,
  onOpenSidebar,
  isSidebar = false,
  notesCount,
  onOpenCommandPalette,
  serverSyncStatus = 'online',
  currentUser,
  onLockApp,
  onOpenChangePin,
  isAuthenticated = false,
  onOpenGoogleDrive,
  onOpenWABlast,
  onOpenTasksAlarms,
  onOpenTabRevolver,
  onOpenScheduleDashboard,
  onOpenGuide,
  onDownloadZip,
  onExportJson,
  onExportTxt,
  onImportClick,
  onClearAll,
  isStickyAutoCollapse = false,
  onToggleStickyAutoCollapse,
}) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [themeMode, setThemeMode] = useState<AppThemeMode>(() => getStoredTheme());
  const isLight = themeMode === 'light';
  const menuRef = useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    applyThemeToDocument(themeMode);
  }, [themeMode]);

  React.useEffect(() => {
    const handleThemeSync = (e: Event) => {
      const custom = e as CustomEvent<AppThemeMode>;
      if (custom.detail === 'light' || custom.detail === 'dark') {
        setThemeMode(custom.detail);
      } else {
        setThemeMode(getStoredTheme());
      }
    };
    window.addEventListener(THEME_CHANGE_EVENT, handleThemeSync);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, handleThemeSync);
  }, []);

  const handleSelectTheme = (mode: AppThemeMode) => {
    setThemeMode(mode);
    setStoredTheme(mode);
  };

  // Close menu on click/touch outside or Escape key
  React.useEffect(() => {
    if (!isMenuOpen) return;
    const handlePointerOutside = (event: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerOutside);
    document.addEventListener('touchstart', handlePointerOutside, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerOutside);
      document.removeEventListener('touchstart', handlePointerOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMenuOpen]);

  const syncBadge =
    serverSyncStatus === 'syncing'
      ? {
          dotClass: 'bg-amber-400 animate-pulse',
          label: 'Sync...',
          shortLabel: 'Sync',
          title: 'Menyinkronkan...',
        }
      : isAuthenticated
      ? {
          dotClass: 'bg-emerald-500',
          label: 'Cloud • Drive',
          shortLabel: 'Drive',
          title: 'Sinkronisasi Cloud Google Drive Aktif & Penyimpanan Browser',
        }
      : serverSyncStatus === 'synced'
      ? {
          dotClass: 'bg-emerald-500',
          label: 'Cloud • Server',
          shortLabel: 'Server',
          title: 'Server Sinkronisasi & Penyimpanan Browser Aktif',
        }
      : {
          dotClass: 'bg-emerald-500',
          label: 'Online • Browser',
          shortLabel: 'Online',
          title: 'Mode Online • Tersimpan Otomatis di Browser (Hubungkan Google Drive untuk Cadangan Cloud)',
        };

  return (
    <header className="sticky top-0 z-30 bg-background/95 backdrop-blur-md border-b border-border pt-safe transition-colors shrink-0">
      <div className="h-12 sm:h-14 px-2.5 sm:px-4 flex items-center justify-between gap-1.5 sm:gap-2">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
          <div className="w-7 h-7 rounded-md bg-secondary text-secondary-foreground border border-border flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4 stroke-[2.2]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <h1 className="text-sm font-semibold text-foreground tracking-tight truncate" title="GoWa Studio — WAHA GOWS Desktop &amp; Productivity Workspace">GoWa Studio</h1>
              <Badge variant="secondary" className="text-[10px] font-medium tracking-wide uppercase px-1.5 py-0 h-4 shrink-0">
                {isSidebar ? 'Sidebar' : 'GOWS'}
              </Badge>
            </div>
            <div className="flex items-center gap-1 text-[10px] sm:text-[11px] text-muted-foreground min-w-0">
              <span className="shrink-0">{notesCount} catatan</span>
              <span className="text-muted-foreground/50 shrink-0">·</span>
              <span className="flex items-center gap-1 text-[10px] min-w-0 truncate" title={syncBadge.title}>
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${syncBadge.dotClass}`} />
                <span className="sm:hidden text-muted-foreground font-mono truncate">{syncBadge.shortLabel}</span>
                <span className="hidden sm:inline text-muted-foreground font-mono truncate">{syncBadge.label}</span>
              </span>
              {isAuthenticated && (
                <>
                  <span className="hidden md:inline text-muted-foreground/50 shrink-0">·</span>
                  <span className="hidden md:inline text-primary font-medium truncate max-w-[110px]">
                    {currentUser?.displayName || 'Drive Terhubung'}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {/* Prominent 1-Tap WAHA Center Pill Button (Mobile & Desktop) */}
          <button
            type="button"
            onClick={() => onOpenWABlast('dashboard')}
            title="Buka WhatsApp Gateway (WAHA Center)"
            aria-label="Buka WAHA Center"
            id="btn-header-waha"
            className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] sm:min-h-[34px] h-9 sm:h-8 px-2 sm:px-2.5 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer shrink-0 active:scale-95 ${
              isLight
                ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-800 shadow-2xs'
                : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/35 text-emerald-300'
            }`}
          >
            <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
            </span>
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            <span>WAHA</span>
          </button>

          {/* Compact 1-Tap Theme Toggle for Mobile (< sm) */}
          <button
            type="button"
            onClick={() => handleSelectTheme(isLight ? 'dark' : 'light')}
            title={isLight ? 'Ganti ke Tampilan Gelap (Dark Mode)' : 'Ganti ke Tampilan Cerah (Light Mode)'}
            aria-label={isLight ? 'Ganti ke Mode Gelap' : 'Ganti ke Mode Cerah'}
            id="btn-header-theme-mobile"
            className={`sm:hidden inline-flex items-center justify-center min-h-[38px] min-w-[38px] h-9 w-9 rounded-lg border transition-colors cursor-pointer shrink-0 active:scale-95 ${
              isLight
                ? 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-700'
                : 'bg-[#181B22] hover:bg-[#222631] border-[#272B35] text-indigo-300'
            }`}
          >
            {isLight ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* 2 Pilihan Tema: Cerah / Gelap (Tablet & Desktop sm+) */}
          <div
            className={`hidden sm:inline-flex items-center p-0.5 rounded-lg border text-[11px] min-h-[34px] ${
              isLight
                ? 'bg-slate-100 border-slate-300'
                : 'bg-[#181B22] border-[#272B35]'
            }`}
            role="group"
            aria-label="Pilih Tampilan Cerah atau Gelap"
          >
            <button
              type="button"
              onClick={() => handleSelectTheme('light')}
              title="Tampilan Cerah (Light Mode)"
              className={`px-2 py-1 rounded-md font-semibold flex items-center gap-1 transition-all cursor-pointer ${
                isLight
                  ? 'bg-amber-400 text-slate-950 shadow-2xs'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Cerah</span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectTheme('dark')}
              title="Tampilan Gelap (Dark Mode)"
              className={`px-2 py-1 rounded-md font-semibold flex items-center gap-1 transition-all cursor-pointer ${
                !isLight
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Gelap</span>
            </button>
          </div>

          {/* Google Drive Status & Backup Button (visible on sm+; also inside More menu on mobile) */}
          <Button
            type="button"
            variant={isAuthenticated ? 'secondary' : 'ghost'}
            size="icon"
            onClick={onOpenGoogleDrive}
            title={isAuthenticated ? `Google Drive Terhubung (${currentUser?.email})` : 'Cadangkan ke Google Drive'}
            className="hidden sm:inline-flex h-8 w-8 min-h-[34px] min-w-[34px] relative"
            id="btn-header-gdrive"
          >
            {currentUser?.photoURL ? (
              <img
                src={currentUser.photoURL}
                alt=""
                referrerPolicy="no-referrer"
                className="w-4 h-4 rounded-full border border-border"
              />
            ) : (
              <Cloud className="w-4 h-4" />
            )}
            {isAuthenticated && (
              <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-primary ring-2 ring-background" />
            )}
          </Button>

          {/* Command Palette Quick Launcher */}
          {onOpenCommandPalette && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenCommandPalette}
              title="Buka Command Palette (Alt+K atau Cmd+K)"
              aria-label="Buka Pencarian Cepat"
              className="min-h-[38px] min-w-[38px] sm:min-h-[34px] sm:min-w-0 h-9 sm:h-8 px-2 gap-1.5 text-xs"
              id="btn-header-command-palette"
            >
              <Search className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-primary shrink-0" />
              <span className="hidden sm:inline font-medium text-[11px]">Command</span>
              <kbd className="hidden sm:inline-flex px-1 py-0.2 rounded bg-muted border border-border font-mono text-[9px] text-muted-foreground">
                Alt+K
              </kbd>
            </Button>
          )}

          {/* Lock App Button (visible on sm+; also inside More menu on mobile) */}
          {onLockApp && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onLockApp}
              className="hidden sm:inline-flex h-8 min-h-[34px] px-2.5 gap-1.5 text-xs"
              title="Kunci Aplikasi (Buka dengan PIN 6-Digit)"
              id="btn-header-lock"
            >
              <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span className="hidden sm:inline font-medium text-[11px]">Kunci</span>
            </Button>
          )}

          {/* 3-Dots Dropdown Menu (Command Center) */}
          <div className="relative" ref={menuRef}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setIsMenuOpen(!isMenuOpen)}
              title="Menu & Cadangan"
              aria-label="Menu & Cadangan"
              aria-expanded={isMenuOpen}
              className="min-h-[38px] min-w-[38px] sm:min-h-[34px] sm:min-w-[34px] h-9 w-9 sm:h-8 sm:w-8 relative"
              id="btn-header-menu"
            >
              <MoreVertical className="w-4 h-4" />
              {isAuthenticated && (
                <span className="sm:hidden absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-primary ring-2 ring-background" />
              )}
            </Button>

            {isMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-[min(18rem,calc(100vw-1rem))] max-h-[min(80dvh,540px)] overflow-y-auto bg-[#15171E] rounded-xl shadow-2xl border border-[#262A34] py-1.5 text-xs text-zinc-300 z-50 animate-in fade-in zoom-in-95 scrollbar-thin">
              {/* PIN Security Section */}
              <div className="px-3 py-2 bg-[#1A1D25] border-b border-[#262A34] mb-1">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3 text-emerald-400" />
                    <span>Keamanan PIN 6-Digit</span>
                  </span>
                  <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold uppercase bg-emerald-950 text-emerald-300 border border-emerald-800/50">
                    Aktif
                  </span>
                </div>
                <div className="flex items-center gap-2 mt-2">
                  {onLockApp && (
                    <button
                      onClick={() => {
                        setIsMenuOpen(false);
                        onLockApp();
                      }}
                      className="flex-1 py-1 px-2 rounded bg-[#222631] hover:bg-amber-950/50 hover:text-amber-300 text-zinc-300 text-[10px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      title="Kunci aplikasi sekarang"
                    >
                      <Lock className="w-3 h-3 text-amber-400" />
                      <span>Kunci</span>
                    </button>
                  )}
                  {onOpenChangePin && (
                    <button
                      onClick={() => {
                        setIsMenuOpen(false);
                        onOpenChangePin();
                      }}
                      className="flex-1 py-1 px-2 rounded bg-[#222631] hover:bg-blue-950/50 hover:text-blue-300 text-zinc-300 text-[10px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      title="Ubah PIN 6-Digit"
                    >
                      <KeyRound className="w-3 h-3 text-blue-400" />
                      <span>Ubah PIN</span>
                    </button>
                  )}
                </div>
              </div>
              {/* Command Palette */}
              {onOpenCommandPalette && (
                <button
                  onClick={() => {
                    setIsMenuOpen(false);
                    onOpenCommandPalette();
                  }}
                  className="w-full px-3 py-2 text-left flex items-center justify-between hover:bg-[#1F232D] text-zinc-200 font-medium transition-colors border-b border-[#262A34]/50"
                >
                  <div className="flex items-center gap-2">
                    <Search className="w-4 h-4 text-indigo-400" />
                    <div>
                      <div className="text-zinc-200">Command Palette</div>
                      <div className="text-[10px] text-zinc-400 font-normal">Aksi cepat &amp; navigasi keyboard</div>
                    </div>
                  </div>
                  <kbd className="px-1.5 py-0.5 rounded bg-black/50 border border-white/10 font-mono text-[9px] text-zinc-400">
                    Alt+K
                  </kbd>
                </button>
              )}

              {/* Google Drive Direct */}
              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  onOpenGoogleDrive();
                }}
                className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-[#1F232D] text-zinc-200 font-medium transition-colors"
              >
                <Cloud className="w-4 h-4 text-blue-400" />
                <div className="min-w-0">
                  <div className="text-zinc-200">Cadangan Google Drive</div>
                  <div className="text-[10px] text-zinc-400 font-normal">
                    {isAuthenticated ? `Terhubung: ${currentUser?.displayName || 'User'}` : 'Sinkronisasi cloud opsional'}
                  </div>
                </div>
              </button>

              {/* SATU MENU UTAMA: WhatsApp Gateway (WAHA) */}
              <div className="border-y border-[#262A34]/50 my-1 py-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onOpenWABlast('dashboard');
                  }}
                  className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-[#1F232D] text-zinc-100 rounded-lg transition-colors cursor-pointer"
                  id="btn-menu-waha-center"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-6 h-6 rounded-md bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                      <MessageSquare className="w-3.5 h-3.5 text-emerald-400" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-zinc-100 font-semibold text-xs truncate">WhatsApp Gateway</span>
                        <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-emerald-950 text-emerald-300 border border-emerald-700/60 shrink-0">
                          WAHA
                        </span>
                      </div>
                      <div className="text-[10px] text-zinc-400 font-normal truncate">
                        Perangkat QR, Kirim Pesan, Broadcast &amp; Webhook
                      </div>
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold text-emerald-300 inline-flex items-center gap-0.5 shrink-0">
                    <span>Buka</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </span>
                </button>
              </div>

              {/* Dashboard Jadwal Direct */}
              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  onOpenScheduleDashboard();
                }}
                className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-[#1F232D] text-zinc-200 font-medium transition-colors"
                id="btn-menu-schedule-dashboard"
              >
                <Calendar className="w-4 h-4 text-violet-400" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-zinc-200">Dashboard Jadwal</span>
                  </div>
                  <div className="text-[10px] text-zinc-400 font-normal">Jadwal sesi, pengampu &amp; lokasi ruang</div>
                </div>
              </button>

              {/* Seamless Fullscreen Tab Revolver (Kiosk Mode) */}
              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  if (onOpenTabRevolver) {
                    onOpenTabRevolver();
                  } else {
                    if (!document.fullscreenElement) {
                      document.documentElement.requestFullscreen().catch(() => {});
                    } else {
                      document.exitFullscreen().catch(() => {});
                    }
                  }
                }}
                className="w-full px-3 py-2 text-left flex items-center justify-between hover:bg-[#1F232D] text-zinc-200 font-medium transition-colors cursor-pointer border-t border-[#262A34]/50"
                id="btn-menu-tab-revolver"
                title="Seamless Fullscreen Tab Revolver (Kiosk Mode)"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-5 h-5 rounded-md bg-purple-500/20 text-purple-400 flex items-center justify-center shrink-0">
                    <Tv className="w-3.5 h-3.5 text-purple-400" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-zinc-100 font-semibold text-xs truncate">Tab Revolver (Kiosk)</span>
                      <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-purple-950 text-purple-300 border border-purple-700/60 shrink-0">MV3</span>
                    </div>
                    <div className="text-[10px] text-zinc-400 font-normal truncate">Rotasi Tab Layar Penuh Bebas Kedip</div>
                  </div>
                </div>
                <kbd className="px-1.5 py-0.5 rounded bg-black/50 border border-white/10 font-mono text-[9px] text-zinc-400">
                  Alt+Shift+R
                </kbd>
              </button>

              {/* Menu Tugas & Alarm Pengingat */}
              {onOpenTasksAlarms && (
                <button
                  onClick={() => {
                    setIsMenuOpen(false);
                    onOpenTasksAlarms();
                  }}
                  className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-[#1F232D] text-zinc-200 font-medium transition-colors cursor-pointer"
                  id="btn-menu-tasks-alarms"
                >
                  <CheckSquare className="w-4 h-4 text-blue-400" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-zinc-200">Tugas & Alarm Jadwal</span>
                      <span className="text-[9px] font-medium px-1 py-0.2 rounded bg-blue-950 text-blue-300 border border-blue-800/50">To-Do</span>
                    </div>
                    <div className="text-[10px] text-zinc-400 font-normal">Checklist tugas berkala &amp; alarm pengingat kustom</div>
                  </div>
                </button>
              )}


              {onToggleStickyAutoCollapse && (
                <button
                  onClick={() => {
                    setIsMenuOpen(false);
                    onToggleStickyAutoCollapse();
                  }}
                  className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-[#1F232D] text-zinc-200 font-medium transition-colors cursor-pointer"
                  id="btn-menu-sticky-toggle"
                >
                  {isStickyAutoCollapse ? (
                    <Pin className="w-4 h-4 text-amber-400" />
                  ) : (
                    <PinOff className="w-4 h-4 text-zinc-400" />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-zinc-200">
                        {isStickyAutoCollapse ? 'Pin Menu Permanen' : 'Mode Sticky Mengambang'}
                      </span>
                      <span className={`text-[9px] font-medium px-1 py-0.2 rounded ${
                        isStickyAutoCollapse ? 'bg-amber-950 text-amber-300 border border-amber-800/50' : 'bg-zinc-800 text-zinc-400'
                      }`}>
                        {isStickyAutoCollapse ? 'Aktif' : 'Hover/Touch'}
                      </span>
                    </div>
                    <div className="text-[10px] text-zinc-400 font-normal">
                      {isStickyAutoCollapse
                        ? 'Klik untuk kembalikan menu selalu tampil'
                        : 'Sembunyikan menu saat bekerja, buka via Hover/Touch/Click'}
                    </div>
                  </div>
                </button>
              )}

              <div className="my-1 border-t border-[#232732]"></div>

              {/* Mode Layar Penuh (Full Screen) Toggle */}
              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  onToggleViewMode();
                }}
                className="w-full px-3 py-2 text-left flex items-center justify-between hover:bg-[#1F232D] text-zinc-200 font-medium transition-colors cursor-pointer"
                id="btn-menu-toggle-fullscreen"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {viewMode === 'expanded' ? (
                    <Minimize2 className="w-4 h-4 text-amber-400 shrink-0" />
                  ) : (
                    <Maximize2 className="w-4 h-4 text-blue-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-zinc-200">
                      {viewMode === 'expanded' ? 'Keluar Mode Layar Penuh' : 'Mode Layar Penuh'}
                    </div>
                    <div className="text-[10px] text-zinc-400 font-normal">
                      {viewMode === 'expanded' ? 'Kembalikan ke panel standar' : 'Buka dashboard di layar / tab penuh'}
                    </div>
                  </div>
                </div>
                <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded font-semibold ${
                  viewMode === 'expanded'
                    ? 'bg-amber-950 text-amber-300 border border-amber-800/50'
                    : 'bg-zinc-800 text-zinc-400 border border-zinc-700'
                }`}>
                  {viewMode === 'expanded' ? 'Esc' : 'Full'}
                </span>
              </button>

              <div className="my-1 border-t border-[#232732]"></div>

              <div className="px-3 py-1 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">
                Cadangan &amp; Ekspor File
              </div>
              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  onExportJson();
                }}
                className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-zinc-800 text-zinc-300 hover:text-white transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-zinc-400" />
                <span>Ekspor File JSON</span>
              </button>
              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  onExportTxt();
                }}
                className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-zinc-800 text-zinc-300 hover:text-white transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-zinc-400" />
                <span>Ekspor File Teks (.txt)</span>
              </button>
              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  onImportClick();
                }}
                className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-zinc-800 text-zinc-300 hover:text-white transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-zinc-400" />
                <span>Impor Cadangan JSON</span>
              </button>

              <div className="my-1 border-t border-[#2A2A2A]"></div>

              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  onDownloadZip();
                }}
                className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-teal-950/30 text-teal-400 hover:text-teal-300 font-medium transition-colors"
                id="btn-menu-download-zip"
              >
                <Package className="w-3.5 h-3.5 text-teal-400" />
                <span>Unduh Paket Ekstensi (.ZIP)</span>
              </button>

              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  onOpenGuide();
                }}
                className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-zinc-800 text-zinc-300 hover:text-white transition-colors"
              >
                <HardDrive className="w-3.5 h-3.5 text-zinc-400" />
                <span>Cara Pasang di Chrome</span>
              </button>

              <div className="my-1 border-t border-[#2A2A2A]"></div>

              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  onClearAll();
                }}
                className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-red-950/40 text-red-400 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5 text-red-400" />
                <span>Hapus Semua Catatan</span>
              </button>
            </div>
          )}
        </div>
        </div>
      </div>
    </header>
  );
};

export const Header = React.memo(HeaderComponent);

