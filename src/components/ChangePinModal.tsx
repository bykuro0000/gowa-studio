import React, { useState, useEffect } from 'react';
import { 
  
  KeyRound, 
  
  
  AlertCircle, 
  Eye, 
  EyeOff, 
  RotateCcw,
  Check
} from 'lucide-react';
import { verifyPin, saveStoredPin, resetPinToDefault, DEFAULT_PIN } from '../utils/pinStorage';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';

interface ChangePinModalProps {
  isOpen: boolean;
  onClose: () => void;
  onShowToast: (message: string, type: 'success' | 'error' | 'info') => void;
}

export const ChangePinModal: React.FC<ChangePinModalProps> = ({
  isOpen,
  onClose,
  onShowToast,
}) => {
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPins, setShowPins] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setOldPin('');
      setNewPin('');
      setConfirmPin('');
      setErrorMsg('');
      setShowResetConfirm(false);
      setShowPins(false);
      return;
    }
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

  const handleNumericInput = (val: string, setter: (v: string) => void) => {
    // Keep only numbers up to 6 digits
    const cleaned = val.replace(/\D/g, '').slice(0, 6);
    setter(cleaned);
    setErrorMsg('');
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (oldPin.length !== 6) {
      setErrorMsg('PIN Lama harus terdiri dari 6 digit angka.');
      return;
    }

    if (!verifyPin(oldPin)) {
      setErrorMsg('PIN Lama yang Anda masukkan salah.');
      return;
    }

    if (newPin.length !== 6) {
      setErrorMsg('PIN Baru harus terdiri dari 6 digit angka.');
      return;
    }

    if (newPin !== confirmPin) {
      setErrorMsg('Konfirmasi PIN Baru tidak cocok dengan PIN Baru.');
      return;
    }

    if (newPin === oldPin) {
      setErrorMsg('PIN Baru tidak boleh sama dengan PIN Lama.');
      return;
    }

    const saved = saveStoredPin(newPin, oldPin);
    if (saved) {
      onShowToast('PIN 6 digit berhasil diperbarui!', 'success');
      onClose();
    } else {
      setErrorMsg('Gagal menyimpan PIN baru ke penyimpanan browser.');
    }
  };

  const handleResetToDefault = () => {
    resetPinToDefault(oldPin.length === 6 && verifyPin(oldPin) ? oldPin : undefined);
    onShowToast(`PIN berhasil direset ke default (${DEFAULT_PIN}).`, 'info');
    setShowResetConfirm(false);
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md p-0 overflow-hidden bg-card border-border">
        {/* Modal Header */}
        <DialogHeader className="px-5 py-4 border-b border-border bg-muted/40 flex-row items-center gap-2.5 space-y-0">
          <div className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
            <KeyRound className="w-4 h-4" />
          </div>
          <div>
            <DialogTitle className="text-sm font-bold text-card-foreground">Ubah PIN 6-Digit</DialogTitle>
            <DialogDescription className="text-[11px] text-muted-foreground">
              Pengaturan kode keamanan aplikasi
            </DialogDescription>
          </div>
        </DialogHeader>

        {/* Modal Body */}
        <form onSubmit={handleSave} className="p-5 flex flex-col gap-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowPins(!showPins)}
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground gap-1.5"
            >
              {showPins ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showPins ? 'Sembunyikan Angka' : 'Tampilkan Angka'}</span>
            </Button>
          </div>

          {/* Old PIN Input */}
          <div>
            <label className="block text-xs font-semibold text-card-foreground mb-1.5">
              PIN Lama (6 Digit)
            </label>
            <div className="relative">
              <Input
                type={showPins ? 'text' : 'password'}
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                value={oldPin}
                onChange={(e) => handleNumericInput(e.target.value, setOldPin)}
                placeholder="Masukkan PIN saat ini (cth: 123456)"
                className="h-11 pr-12 rounded-xl font-mono tracking-widest"
                autoFocus
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-mono text-muted-foreground">
                {oldPin.length}/6
              </span>
            </div>
          </div>

          {/* New PIN Input */}
          <div>
            <label className="block text-xs font-semibold text-card-foreground mb-1.5">
              PIN Baru (6 Digit)
            </label>
            <div className="relative">
              <Input
                type={showPins ? 'text' : 'password'}
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                value={newPin}
                onChange={(e) => handleNumericInput(e.target.value, setNewPin)}
                placeholder="Masukkan 6 digit angka baru"
                className="h-11 pr-12 rounded-xl font-mono tracking-widest"
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-mono text-muted-foreground">
                {newPin.length}/6
              </span>
            </div>
          </div>

          {/* Confirm PIN Input */}
          <div>
            <label className="block text-xs font-semibold text-card-foreground mb-1.5">
              Konfirmasi PIN Baru (6 Digit)
            </label>
            <div className="relative">
              <Input
                type={showPins ? 'text' : 'password'}
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                value={confirmPin}
                onChange={(e) => handleNumericInput(e.target.value, setConfirmPin)}
                placeholder="Ulangi 6 digit angka baru"
                className="h-11 pr-12 rounded-xl font-mono tracking-widest"
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-mono text-muted-foreground">
                {confirmPin.length}/6
              </span>
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2 pt-2">
            <Button
              type="submit"
              disabled={oldPin.length !== 6 || newPin.length !== 6 || confirmPin.length !== 6}
              className="flex-1 h-10 rounded-xl font-semibold text-xs gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>Simpan PIN Baru</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="h-10 px-4 rounded-xl text-xs"
            >
              Batal
            </Button>
          </div>

          {/* Danger zone / Reset to default */}
          <Separator />
          <div className="flex flex-col gap-2">
            {showResetConfirm ? (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 flex flex-col gap-2 animate-in fade-in">
                <span className="text-xs text-amber-500 dark:text-amber-300 font-medium">
                  Yakin ingin mereset PIN ke default (123456)?
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleResetToDefault}
                    className="flex-1 bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold"
                  >
                    Ya, Reset ke 123456
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setShowResetConfirm(false)}
                    className="text-xs"
                  >
                    Batal
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowResetConfirm(true)}
                className="text-xs text-muted-foreground hover:text-amber-500 gap-1.5 self-start px-2"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset PIN ke Default (123456)</span>
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
