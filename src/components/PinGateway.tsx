import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  Lock, 
  ShieldCheck, 
  AlertCircle, 
  
  Delete, 
  Maximize2, 
  Minimize2,
  Download,
  HelpCircle,
  Unlock,
  CheckCircle2,
  Sun,
  Moon
} from 'lucide-react';
import { ViewMode } from '../types';
import {
  verifyPinWithLockout,
  getPinLockoutState,
  isUsingDefaultPin,
  syncPinFromExtensionStorage,
  setAppUnlocked,
  DEFAULT_PIN,
  PIN_MAX_FAILED_ATTEMPTS,
  PinLockoutState,
} from '../utils/pinStorage';
import {
  AppThemeMode,
  getStoredTheme,
  setStoredTheme,
  applyThemeToDocument,
  THEME_CHANGE_EVENT,
} from '../utils/theme';

interface PinGatewayProps {
  onUnlockSuccess: () => void;
  viewMode: ViewMode;
  onToggleViewMode: () => void;
  onDownloadZip: () => void;
  onOpenGuide: () => void;
}

export const PinGateway: React.FC<PinGatewayProps> = ({
  onUnlockSuccess,
  viewMode,
  onToggleViewMode,
  onDownloadZip,
  onOpenGuide,
}) => {
  const [pin, setPin] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [isShaking, setIsShaking] = useState<boolean>(false);
  const [isSuccess, setIsSuccess] = useState<boolean>(false);
  const [themeMode, setThemeMode] = useState<AppThemeMode>(() => getStoredTheme());
  const isLight = themeMode === 'light';
  const [isDefaultPinActive, setIsDefaultPinActive] = useState<boolean>(() => isUsingDefaultPin());
  const [lockoutState, setLockoutState] = useState<PinLockoutState>(() => getPinLockoutState());
  const isLocked = lockoutState.locked;

  const pinRef = useRef(pin);
  pinRef.current = pin;
  const isSuccessRef = useRef(isSuccess);
  isSuccessRef.current = isSuccess;
  const isLockedRef = useRef(isLocked);
  isLockedRef.current = isLocked;
  const unlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let active = true;
    void syncPinFromExtensionStorage().then(() => {
      if (active) {
        setIsDefaultPinActive(isUsingDefaultPin());
      }
    });
    return () => {
      active = false;
      if (unlockTimerRef.current !== null) clearTimeout(unlockTimerRef.current);
      if (shakeTimerRef.current !== null) clearTimeout(shakeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!lockoutState.locked) return;
    const timer = setInterval(() => {
      const next = getPinLockoutState();
      setLockoutState(next);
      if (!next.locked) {
        setErrorMsg('');
      }
    }, 500);
    return () => clearInterval(timer);
  }, [lockoutState.locked]);

  useEffect(() => {
    applyThemeToDocument(themeMode);
  }, [themeMode]);

  useEffect(() => {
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

  // Validate PIN when length reaches 6 digits
  const handleCheckPin = useCallback((currentPin: string) => {
    if (currentPin.length !== 6) return;

    const { valid, lockout } = verifyPinWithLockout(currentPin);
    setLockoutState(lockout);

    if (valid) {
      setIsSuccess(true);
      setErrorMsg('');
      setAppUnlocked(true);
      if (unlockTimerRef.current !== null) clearTimeout(unlockTimerRef.current);
      unlockTimerRef.current = setTimeout(() => {
        onUnlockSuccess();
      }, 400);
    } else {
      setIsShaking(true);
      if (lockout.locked) {
        const secs = Math.max(1, Math.ceil(lockout.remainingMs / 1000));
        setErrorMsg(`Terlalu banyak percobaan salah. Coba lagi dalam ${secs} detik.`);
      } else {
        const remaining = Math.max(0, PIN_MAX_FAILED_ATTEMPTS - lockout.failedAttempts);
        setErrorMsg(`PIN salah! Silakan coba lagi (sisa percobaan: ${remaining}).`);
      }
      if (shakeTimerRef.current !== null) clearTimeout(shakeTimerRef.current);
      shakeTimerRef.current = setTimeout(() => {
        setIsShaking(false);
        setPin('');
        shakeTimerRef.current = null;
      }, 600);
    }
  }, [onUnlockSuccess]);

  const handleAddDigit = useCallback((digit: string) => {
    if (isSuccessRef.current || isLockedRef.current || pinRef.current.length >= 6) return;
    setErrorMsg('');
    const newPin = pinRef.current + digit;
    pinRef.current = newPin;
    setPin(newPin);
    if (newPin.length === 6) {
      handleCheckPin(newPin);
    }
  }, [handleCheckPin]);

  const handleDeleteDigit = useCallback(() => {
    if (isSuccessRef.current || isLockedRef.current || pinRef.current.length === 0) return;
    setErrorMsg('');
    setPin((prev) => prev.slice(0, -1));
  }, []);

  const handleClearPin = useCallback(() => {
    if (isSuccessRef.current || isLockedRef.current) return;
    setErrorMsg('');
    setPin('');
  }, []);

  const handleQuickDefaultUnlock = () => {
    if (isSuccessRef.current || isLockedRef.current) return;
    setPin(DEFAULT_PIN);
    handleCheckPin(DEFAULT_PIN);
  };

  const activeErrorMsg = lockoutState.locked
    ? `Terlalu banyak percobaan salah. Coba lagi dalam ${Math.max(1, Math.ceil(lockoutState.remainingMs / 1000))} detik.`
    : errorMsg;

  // Keyboard Event Listener (bound once via refs)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }

      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleAddDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteDigit();
      } else if (e.key === 'Escape' || e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        handleClearPin();
      } else if (e.key === 'Enter' && pinRef.current.length === 6 && !isLockedRef.current) {
        e.preventDefault();
        handleCheckPin(pinRef.current);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleAddDigit, handleDeleteDigit, handleClearPin, handleCheckPin]);

  return (
    <div className="flex-1 min-h-dvh-fallback flex flex-col bg-background text-foreground overflow-y-auto overscroll-contain-y selection:bg-blue-600/30 selection:text-white">
      {/* Top Header Bar */}
      <header className="sticky top-0 z-20 bg-card/90 backdrop-blur-md border-b border-border pt-safe shrink-0">
        <div className="h-12 sm:h-14 px-2.5 sm:px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center shadow-md shadow-blue-500/20 shrink-0">
              <Lock className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <span className="font-bold text-sm tracking-tight text-foreground truncate">GoWa Studio</span>
                <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-500 border border-blue-500/20 shrink-0">
                  PIN Lock
                </span>
              </div>
              <p className="text-[10px] text-muted-foreground hidden sm:block truncate">WAHA GOWS Desktop &amp; Productivity Workspace</p>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Compact 1-Tap Theme Toggle for Mobile (< sm) */}
            <button
              type="button"
              onClick={() => handleSelectTheme(isLight ? 'dark' : 'light')}
              title={isLight ? 'Ganti ke Tampilan Gelap' : 'Ganti ke Tampilan Cerah'}
              aria-label={isLight ? 'Ganti ke Mode Gelap' : 'Ganti ke Mode Cerah'}
              className={`sm:hidden inline-flex items-center justify-center min-h-[38px] min-w-[38px] h-9 w-9 rounded-lg border transition-colors cursor-pointer active:scale-95 ${
                isLight
                  ? 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-700'
                  : 'bg-[#181B24] hover:bg-[#222836] border-[#2E3547] text-indigo-300'
              }`}
            >
              {isLight ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* 2 Pilihan Tema: Cerah / Gelap (sm+) */}
            <div
              className={`hidden sm:inline-flex items-center p-0.5 rounded-lg border text-[11px] ${
                isLight
                  ? 'bg-slate-100 border-slate-300'
                  : 'bg-[#181B24] border-[#2E3547]'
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
                <span className="hidden sm:inline">Cerah</span>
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
                <span className="hidden sm:inline">Gelap</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenGuide}
              className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 p-1.5 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-[#1A1E29] border border-transparent hover:border-[#2B3242] transition-colors cursor-pointer"
              title="Panduan Pemasangan"
              aria-label="Panduan Pemasangan"
            >
              <HelpCircle className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onDownloadZip}
              className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 p-1.5 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-[#1A1E29] border border-transparent hover:border-[#2B3242] transition-colors cursor-pointer"
              title="Download ZIP Ekstensi"
              aria-label="Download ZIP Ekstensi"
            >
              <Download className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onToggleViewMode}
              className="hidden sm:flex p-1.5 items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-[#1A1E29] border border-transparent hover:border-[#2B3242] transition-colors cursor-pointer"
              title={viewMode === 'expanded' ? 'Mode Normal' : 'Mode Layar Penuh'}
              aria-label={viewMode === 'expanded' ? 'Mode Normal' : 'Mode Layar Penuh'}
            >
              {viewMode === 'expanded' ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Lock Area */}
      <div className="flex-1 flex flex-col items-center justify-center px-4 py-5 sm:p-6 pb-safe my-auto">
        <div className="w-full max-w-sm flex flex-col items-center">
          {/* Glowing Icon Badge */}
          <div className="relative mb-5">
            <div className={`w-16 h-16 rounded-2xl flex items-center justify-center border shadow-xl transition-all duration-300 ${
              isSuccess 
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 scale-105 shadow-emerald-500/20' 
                : 'bg-blue-500/10 border-blue-500/30 text-blue-400 shadow-blue-500/10'
            }`}>
              {isSuccess ? (
                <CheckCircle2 className="w-8 h-8 animate-in zoom-in-75" />
              ) : (
                <Lock className="w-8 h-8" />
              )}
            </div>
            <div className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center">
              <ShieldCheck className="w-3 h-3 text-indigo-300" />
            </div>
          </div>

          <h1 className="text-lg sm:text-xl font-bold text-foreground text-center mb-1">
            {isSuccess ? 'Akses Diterima!' : 'Masukkan 6-Digit PIN'}
          </h1>
          <p className="text-xs text-muted-foreground text-center mb-6 max-w-xs">
            {isSuccess 
              ? 'Membuka GoWa Studio...' 
              : 'Gunakan keypad angka atau ketik langsung melalui keyboard untuk membuka aplikasi.'}
          </p>

          {/* PIN Indicators (6 Dots) */}
          <div className={`flex items-center justify-center gap-3.5 mb-6 transition-transform duration-150 ${
            isShaking ? '-translate-x-1.5' : ''
          }`}>
            {[0, 1, 2, 3, 4, 5].map((idx) => {
              const isFilled = pin.length > idx;
              return (
                <div
                  key={idx}
                  className={`w-4 h-4 rounded-full border transition-all duration-200 ${
                    isSuccess
                      ? 'bg-emerald-400 border-emerald-300 shadow-md shadow-emerald-400/50 scale-110'
                      : isFilled
                      ? 'bg-blue-500 border-blue-400 shadow-md shadow-blue-500/50 scale-110'
                      : 'bg-[#181B24] border-[#2E3547]'
                  }`}
                />
              );
            })}
          </div>

          {/* Error Message Alert */}
          {activeErrorMsg && (
            <div className="w-full mb-4 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2 animate-in fade-in duration-200">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span className="flex-1 font-medium">{activeErrorMsg}</span>
            </div>
          )}

          {/* Numeric Touch Keypad */}
          <div className="grid grid-cols-3 gap-3 sm:gap-3 w-full max-w-[276px] sm:max-w-[260px] mb-5 sm:mb-6 select-none">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => handleAddDigit(digit)}
                disabled={isSuccess || isLocked}
                className="h-14 min-h-[54px] touch-manipulation rounded-2xl bg-[#151821] hover:bg-[#1E2330] active:scale-95 border border-[#232938] hover:border-blue-500/40 text-lg font-bold text-zinc-100 flex items-center justify-center transition-all cursor-pointer shadow-sm disabled:opacity-50"
              >
                {digit}
              </button>
            ))}

            {/* Clear Button */}
            <button
              type="button"
              onClick={handleClearPin}
              disabled={isSuccess || isLocked || pin.length === 0}
              className="h-14 min-h-[54px] touch-manipulation rounded-2xl bg-[#151821] hover:bg-zinc-800 active:scale-95 border border-[#232938] text-xs font-semibold text-zinc-400 hover:text-zinc-200 flex items-center justify-center transition-all cursor-pointer shadow-sm disabled:opacity-40"
              title="Bersihkan PIN"
            >
              Clear
            </button>

            {/* Zero Button */}
            <button
              type="button"
              onClick={() => handleAddDigit('0')}
              disabled={isSuccess || isLocked}
              className="h-14 min-h-[54px] touch-manipulation rounded-2xl bg-[#151821] hover:bg-[#1E2330] active:scale-95 border border-[#232938] hover:border-blue-500/40 text-lg font-bold text-zinc-100 flex items-center justify-center transition-all cursor-pointer shadow-sm disabled:opacity-50"
            >
              0
            </button>

            {/* Backspace Button */}
            <button
              type="button"
              onClick={handleDeleteDigit}
              disabled={isSuccess || isLocked || pin.length === 0}
              className="h-14 min-h-[54px] touch-manipulation rounded-2xl bg-[#151821] hover:bg-zinc-800 active:scale-95 border border-[#232938] text-zinc-400 hover:text-zinc-200 flex items-center justify-center transition-all cursor-pointer shadow-sm disabled:opacity-40"
              title="Hapus Digit Terakhir"
              aria-label="Hapus Digit Terakhir"
            >
              <Delete className="w-5 h-5" />
            </button>
          </div>

          {/* Quick Default Unlock (hidden once user configures custom PIN) & Info */}
          <div className="w-full flex flex-col items-center gap-2 pt-2 border-t border-[#1F2432]">
            {isDefaultPinActive && (
              <button
                type="button"
                onClick={handleQuickDefaultUnlock}
                disabled={isSuccess || isLocked}
                className="min-h-[40px] sm:min-h-0 text-xs text-blue-400 hover:text-blue-300 font-medium py-2 sm:py-1 px-3.5 sm:px-3 rounded-lg hover:bg-blue-500/10 transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Unlock className="w-3.5 h-3.5" />
                <span>Gunakan PIN Default (123456)</span>
              </button>
            )}
            <p className="text-[11px] text-zinc-500 text-center">
              PIN dapat diubah kapan saja melalui menu titik tiga (⋮) setelah masuk.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
