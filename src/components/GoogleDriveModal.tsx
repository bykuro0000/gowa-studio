import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  
  Cloud, 
  CloudUpload, 
  DownloadCloud, 
  RefreshCw, 
  Trash2, 
  Check, 
  AlertTriangle, 
  LogOut, 
  User as UserIcon,
  HardDrive,
  FileText
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { Note } from '../types';
import type { DriveBackupFile } from '../utils/googleDrive';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

interface GoogleDriveModalProps {
  isOpen: boolean;
  onClose: () => void;
  notes: Note[];
  onRestoreNotes: (restoredNotes: Note[], mode: 'replace' | 'merge') => void;
  currentUser: User | null;
  isAuthenticated: boolean;
  onAuthSuccess: (user: User) => void;
  onLogout: () => void;
  onShowToast: (msg: string, type: 'success' | 'info' | 'error') => void;
}

export const GoogleDriveModal: React.FC<GoogleDriveModalProps> = ({
  isOpen,
  onClose,
  notes,
  onRestoreNotes,
  currentUser,
  isAuthenticated,
  onAuthSuccess,
  onLogout,
  onShowToast,
}) => {
  const [backups, setBackups] = useState<DriveBackupFile[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [confirmRestoreFile, setConfirmRestoreFile] = useState<DriveBackupFile | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [isRestoring, setIsRestoring] = useState(false);
  const [confirmDeleteFile, setConfirmDeleteFile] = useState<DriveBackupFile | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadBackups = useCallback(async () => {
    setIsLoadingList(true);
    try {
      const { listDriveBackups } = await import('../utils/googleDrive');
      const list = await listDriveBackups();
      if (!isMountedRef.current) return;
      setBackups(list);
    } catch (err: any) {
      if (!isMountedRef.current) return;
      console.error('Failed to load drive backups:', err);
      onShowToast(err.message || 'Gagal memuat daftar cadangan dari Google Drive', 'error');
    } finally {
      if (isMountedRef.current) {
        setIsLoadingList(false);
      }
    }
  }, [onShowToast]);

  useEffect(() => {
    if (isOpen && isAuthenticated) {
      loadBackups();
    }
  }, [isOpen, isAuthenticated, loadBackups]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmRestoreFile) {
          e.preventDefault();
          e.stopPropagation();
          setConfirmRestoreFile(null);
          return;
        }
        if (confirmDeleteFile) {
          e.preventDefault();
          e.stopPropagation();
          setConfirmDeleteFile(null);
          return;
        }
      }
    };
    window.addEventListener('keydown', handleEsc, true);
    return () => window.removeEventListener('keydown', handleEsc, true);
  }, [isOpen, confirmRestoreFile, confirmDeleteFile]);

  if (!isOpen) return null;

  const handleSignIn = async () => {
    setIsSigningIn(true);
    try {
      const { googleSignIn } = await import('../utils/auth');
      const res = await googleSignIn();
      if (!isMountedRef.current) return;
      onAuthSuccess(res.user);
      onShowToast(`Berhasil masuk sebagai ${res.user.displayName || res.user.email}!`, 'success');
      void loadBackups();
    } catch (err: any) {
      if (!isMountedRef.current) return;
      console.error('Google Sign In error:', err);
      onShowToast(err.message || 'Gagal masuk dengan Google.', 'error');
    } finally {
      if (isMountedRef.current) {
        setIsSigningIn(false);
      }
    }
  };

  const handleSignOut = async () => {
    try {
      const { logout } = await import('../utils/auth');
      await logout();
      if (!isMountedRef.current) return;
      onLogout();
      setBackups([]);
      onShowToast('Telah keluar dari akun Google.', 'info');
    } catch {
      if (!isMountedRef.current) return;
      onShowToast('Gagal keluar dari akun Google.', 'error');
    }
  };

  const handleUploadBackup = async () => {
    if (notes.length === 0) {
      onShowToast('Tidak ada catatan untuk dicadangkan.', 'info');
      return;
    }

    setIsUploading(true);
    try {
      const { uploadBackupToDrive } = await import('../utils/googleDrive');
      const uploaded = await uploadBackupToDrive(notes);
      if (!isMountedRef.current) return;
      onShowToast(`Berhasil mencadangkan ${notes.length} catatan ke Google Drive!`, 'success');
      setBackups((prev) => [uploaded, ...prev]);
    } catch (err: any) {
      if (!isMountedRef.current) return;
      console.error('Backup upload failed:', err);
      onShowToast(err.message || 'Gagal mencadangkan ke Google Drive.', 'error');
    } finally {
      if (isMountedRef.current) {
        setIsUploading(false);
      }
    }
  };

  const executeRestore = async () => {
    if (!confirmRestoreFile) return;
    setIsRestoring(true);
    try {
      const { downloadDriveBackup } = await import('../utils/googleDrive');
      const downloadedNotes = await downloadDriveBackup(confirmRestoreFile.id);
      if (!isMountedRef.current) return;
      onRestoreNotes(downloadedNotes, restoreMode);
      onShowToast(
        `Berhasil memulihkan ${downloadedNotes.length} catatan dari Google Drive!`,
        'success'
      );
      setConfirmRestoreFile(null);
      onClose();
    } catch (err: any) {
      if (!isMountedRef.current) return;
      onShowToast(err.message || 'Gagal memulihkan catatan dari Drive.', 'error');
    } finally {
      if (isMountedRef.current) {
        setIsRestoring(false);
      }
    }
  };

  const executeDelete = async () => {
    if (!confirmDeleteFile) return;
    setIsDeleting(true);
    try {
      const { deleteDriveBackup } = await import('../utils/googleDrive');
      await deleteDriveBackup(confirmDeleteFile.id);
      if (!isMountedRef.current) return;
      setBackups((prev) => prev.filter((b) => b.id !== confirmDeleteFile.id));
      onShowToast('Berkas cadangan di Google Drive berhasil dihapus.', 'success');
      setConfirmDeleteFile(null);
    } catch (err: any) {
      if (!isMountedRef.current) return;
      onShowToast(err.message || 'Gagal menghapus berkas di Google Drive.', 'error');
    } finally {
      if (isMountedRef.current) {
        setIsDeleting(false);
      }
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        className="sm:max-w-md p-0 overflow-hidden bg-card border-border max-h-[90vh] flex flex-col"
        id="modal-google-drive"
      >
        {/* Modal Header */}
        <DialogHeader className="px-4 py-3.5 border-b border-border bg-muted/40 flex-row items-center gap-2 space-y-0">
          <div className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
            <Cloud className="w-4 h-4" />
          </div>
          <div>
            <DialogTitle id="gdrive-modal-title" className="text-sm font-semibold text-card-foreground">
              Cadangan Google Drive
            </DialogTitle>
            <DialogDescription className="text-[11px] text-muted-foreground">
              Sinkronisasi catatan aman ke Google Drive pribadi
            </DialogDescription>
          </div>
        </DialogHeader>

        {/* Modal Body */}
        <div className="p-4 overflow-y-auto space-y-4 flex-1">
          {/* Account Status Card */}
          {!isAuthenticated ? (
            <div className="p-4 rounded-xl bg-[#16181F] border border-[#272B35] text-center">
              <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
                <HardDrive className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-semibold text-neutral-100 mb-1">Masuk dengan Akun Google</h4>
              <p className="text-xs text-zinc-400 mb-4 leading-relaxed max-w-xs mx-auto">
                Hubungkan Google Drive pribadi Anda untuk mencadangkan catatan kapan saja dan memulihkannya di perangkat lain.
              </p>

              {/* Official Google Sign In Button */}
              <button
                onClick={handleSignIn}
                disabled={isSigningIn}
                className="w-full flex items-center justify-center gap-3 px-4 py-2.5 bg-white hover:bg-zinc-100 text-zinc-800 border border-zinc-200 rounded-md font-medium text-xs shadow-xs transition-all disabled:opacity-50 cursor-pointer"
                id="btn-google-signin"
              >
                {isSigningIn ? (
                  <RefreshCw className="w-4 h-4 animate-spin text-zinc-600" />
                ) : (
                  <svg className="w-4 h-4" viewBox="0 0 48 48">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                  </svg>
                )}
                <span>{isSigningIn ? 'Menghubungkan...' : 'Sign in with Google'}</span>
              </button>
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-[#16181F] border border-[#272B35] flex items-center justify-between">
              <div className="flex items-center gap-3 min-w-0">
                {currentUser?.photoURL ? (
                  <img
                    src={currentUser.photoURL}
                    alt={currentUser.displayName || 'User'}
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-full border border-blue-500/30 shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-blue-600/10 text-blue-400 border border-blue-500/30 flex items-center justify-center shrink-0">
                    <UserIcon className="w-5 h-5" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-neutral-100 truncate">
                    {currentUser?.displayName || 'Pengguna Google'}
                  </div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    {currentUser?.email}
                  </div>
                  <div className="flex items-center gap-1 text-[10px] text-blue-400 mt-0.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                    <span>Google Drive Terhubung</span>
                  </div>
                </div>
              </div>

              <button
                onClick={handleSignOut}
                title="Keluar dari akun Google"
                className="p-1.5 text-zinc-400 hover:text-red-400 hover:bg-[#1F232C] rounded-md transition-colors shrink-0"
                id="btn-google-signout"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Backup Action Section */}
          {isAuthenticated && (
            <div className="p-3.5 rounded-xl bg-[#16181F] border border-[#272B35] space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-semibold text-zinc-200">Cadangkan Sekarang</h4>
                  <p className="text-[11px] text-zinc-400">
                    {notes.length} catatan tersimpan di browser saat ini
                  </p>
                </div>
                <button
                  onClick={handleUploadBackup}
                  disabled={isUploading || notes.length === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-[#2563EB] hover:bg-blue-600 disabled:opacity-50 text-white rounded-md text-xs font-medium transition-colors shadow-xs cursor-pointer"
                  id="btn-upload-gdrive-backup"
                >
                  {isUploading ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CloudUpload className="w-3.5 h-3.5" />
                  )}
                  <span>{isUploading ? 'Mengunggah...' : 'Unggah ke Drive'}</span>
                </button>
              </div>
            </div>
          )}

          {/* List of Backups from Google Drive */}
          {isAuthenticated && (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h4 className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5 text-blue-400" />
                  <span>Berkas Cadangan di Google Drive</span>
                </h4>
                <button
                  onClick={loadBackups}
                  disabled={isLoadingList}
                  title="Segarkan daftar cadangan"
                  className="text-zinc-400 hover:text-white p-1 rounded transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingList ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {isLoadingList ? (
                <div className="py-8 text-center text-zinc-500 text-xs flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-blue-400" />
                  <span>Memeriksa berkas di Google Drive...</span>
                </div>
              ) : backups.length > 0 ? (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {backups.map((item) => {
                    const formattedDate = new Date(item.modifiedTime).toLocaleString('id-ID', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    });

                    return (
                      <div
                        key={item.id}
                        className="p-3 bg-[#16181F] hover:bg-[#1B1E26] border border-[#272B35] rounded-lg transition-colors flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-md bg-blue-500/10 text-blue-400 flex items-center justify-center shrink-0">
                            <FileText className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-neutral-100 truncate">
                              {item.name}
                            </div>
                            <div className="text-[10px] text-zinc-400">
                              {formattedDate}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => setConfirmRestoreFile(item)}
                            title="Pulihkan catatan dari berkas ini"
                            className="flex items-center gap-1 px-2.5 py-1 bg-[#1E222B] hover:bg-zinc-800 text-zinc-300 hover:text-white border border-[#2D3340] rounded text-[11px] font-medium transition-colors"
                          >
                            <DownloadCloud className="w-3 h-3" />
                            <span>Pulihkan</span>
                          </button>
                          <button
                            onClick={() => setConfirmDeleteFile(item)}
                            title="Hapus cadangan dari Google Drive"
                            className="p-1 text-zinc-500 hover:text-red-400 hover:bg-red-500/10 rounded transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-8 text-center text-xs text-zinc-500 bg-[#16181F] rounded-xl border border-dashed border-[#272B35]">
                  <Cloud className="w-6 h-6 mx-auto text-zinc-600 mb-1.5" />
                  <p>Belum ada cadangan di Google Drive.</p>
                  <p className="text-[10px] text-zinc-600 mt-0.5">
                    Klik tombol "Unggah ke Drive" di atas untuk membuat cadangan pertama.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Confirmation Modal for Restoring Notes (MANDATORY per Workspace guidelines) */}
        {confirmRestoreFile && (
          <div className="absolute inset-0 z-20 bg-black/85 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-full max-w-sm bg-[#16181F] border border-[#272B35] rounded-xl p-4 shadow-2xl space-y-3">
              <div className="flex items-center gap-2 text-blue-400">
                <AlertTriangle className="w-5 h-5" />
                <h4 className="text-sm font-semibold text-neutral-100">Konfirmasi Pemulihan Catatan</h4>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                Anda akan memulihkan catatan dari berkas: <br />
                <strong className="text-white">{confirmRestoreFile.name}</strong>
              </p>

              {/* Mode Selection */}
              <div className="space-y-1.5 pt-1">
                <label className="text-[11px] font-semibold text-zinc-400 block">
                  Metode Pemulihan:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRestoreMode('merge')}
                    className={`px-3 py-2 rounded-lg border text-xs text-left transition-all ${
                      restoreMode === 'merge'
                        ? 'bg-blue-500/20 border-blue-500 text-blue-300 font-semibold'
                        : 'bg-[#111317] border-[#272B35] text-zinc-400 hover:text-white'
                    }`}
                  >
                    <div>Gabungkan</div>
                    <div className="text-[10px] font-normal opacity-80">Catatan di browser tetap aman</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRestoreMode('replace')}
                    className={`px-3 py-2 rounded-lg border text-xs text-left transition-all ${
                      restoreMode === 'replace'
                        ? 'bg-amber-500/20 border-amber-500 text-amber-300 font-semibold'
                        : 'bg-[#111317] border-[#272B35] text-zinc-400 hover:text-white'
                    }`}
                  >
                    <div>Ganti Semua</div>
                    <div className="text-[10px] font-normal opacity-80">Timpa seluruh catatan</div>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isRestoring}
                  onClick={() => setConfirmRestoreFile(null)}
                  className="px-3 py-1.5 text-xs text-zinc-400 hover:text-white transition-colors"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isRestoring}
                  onClick={executeRestore}
                  className="px-4 py-1.5 bg-[#2563EB] hover:bg-blue-600 text-white rounded-md text-xs font-medium flex items-center gap-1.5 shadow-xs"
                  id="btn-confirm-restore-drive"
                >
                  {isRestoring ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>{isRestoring ? 'Memproses...' : 'Ya, Pulihkan Sekarang'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Confirmation Modal for Deleting Backup from Drive */}
        {confirmDeleteFile && (
          <div className="absolute inset-0 z-20 bg-black/85 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-full max-w-sm bg-[#16181F] border border-red-500/40 rounded-xl p-4 shadow-2xl space-y-3">
              <div className="flex items-center gap-2 text-red-400">
                <AlertTriangle className="w-5 h-5" />
                <h4 className="text-sm font-semibold text-white">Hapus Berkas dari Google Drive?</h4>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                Berkas cadangan <strong className="text-white">{confirmDeleteFile.name}</strong> akan dihapus permanen dari Google Drive Anda.
              </p>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setConfirmDeleteFile(null)}
                  className="px-3 py-1.5 text-xs text-zinc-400 hover:text-white transition-colors"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={executeDelete}
                  className="px-4 py-1.5 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-md"
                  id="btn-confirm-delete-drive"
                >
                  {isDeleting ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>{isDeleting ? 'Menghapus...' : 'Hapus dari Drive'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal Footer */}
        <DialogFooter className="px-4 py-2.5 border-t border-border bg-muted/40 text-[11px] text-muted-foreground flex-row items-center justify-between sm:justify-between">
          <span>Hanya mengakses file yang dibuat oleh aplikasi ini</span>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} className="h-7 px-2 text-xs">
            Tutup
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
