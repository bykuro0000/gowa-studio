import React, { useEffect } from 'react';
import { Bell, BellOff, Clock, Volume2, CheckCircle2, Coffee, BookOpen, LogOut } from 'lucide-react';
import { CustomAlarm, TaskItem } from '../types';

interface AlarmRingingModalProps {
  isOpen: boolean;
  activeAlarm: CustomAlarm | null;
  activeTaskReminder: TaskItem | null;
  onDismiss: () => void;
  onSnooze: (minutes?: number) => void;
}

export const AlarmRingingModal: React.FC<AlarmRingingModalProps> = ({
  isOpen,
  activeAlarm,
  activeTaskReminder,
  onDismiss,
  onSnooze,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onDismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onDismiss]);

  if (!isOpen || (!activeAlarm && !activeTaskReminder)) return null;

  const isAlarm = !!activeAlarm;
  const title = isAlarm ? activeAlarm.title : activeTaskReminder?.title;
  const notes = isAlarm ? activeAlarm.notes : activeTaskReminder?.description;
  const time = isAlarm ? activeAlarm.time : activeTaskReminder?.dueTime || 'Sekarang';

  const getCategoryBadge = () => {
    if (!isAlarm) {
      return (
        <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-950/80 text-blue-300 border border-blue-800/60 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-blue-400" />
          <span>Pengingat Tugas / Task</span>
        </span>
      );
    }

    switch (activeAlarm.category) {
      case 'masuk_kelas':
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-950/80 text-emerald-300 border border-emerald-800/60 flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5 text-emerald-400" />
            <span>Bel Masuk Kelas</span>
          </span>
        );
      case 'istirahat':
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-950/80 text-amber-300 border border-amber-800/60 flex items-center gap-1.5">
            <Coffee className="w-3.5 h-3.5 text-amber-400" />
            <span>Waktu Istirahat</span>
          </span>
        );
      case 'pulang':
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-purple-950/80 text-purple-300 border border-purple-800/60 flex items-center gap-1.5">
            <LogOut className="w-3.5 h-3.5 text-purple-400" />
            <span>Pengingat Selesai Sesi</span>
          </span>
        );
      default:
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-950/80 text-blue-300 border border-blue-800/60 flex items-center gap-1.5">
            <Bell className="w-3.5 h-3.5 text-blue-400" />
            <span>Pengingat Waktu</span>
          </span>
        );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div 
        className="w-full max-w-md bg-[#13151A] border-2 border-amber-500/80 rounded-2xl shadow-2xl shadow-amber-500/20 overflow-hidden text-neutral-100 animate-in zoom-in-95 duration-200"
        role="dialog"
        aria-modal="true"
        aria-labelledby="alarm-modal-title"
      >
        {/* Animated Warning Stripe Banner */}
        <div className="h-2 bg-gradient-to-r from-amber-500 via-emerald-400 to-amber-500 animate-pulse" />

        <div className="p-6 text-center space-y-5">
          {/* Pulsing Bell Icon */}
          <div className="relative inline-flex items-center justify-center">
            <div className="w-20 h-20 rounded-full bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 animate-bounce">
              <Bell className="w-10 h-10 text-amber-400" />
            </div>
            <div className="absolute -inset-2 rounded-full border border-amber-400/40 animate-ping opacity-75" />
          </div>

          {/* Time & Category */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-center gap-2">
              <Clock className="w-4 h-4 text-zinc-400" />
              <span className="font-mono text-2xl font-bold text-amber-300 tracking-wider">
                {time} WIB
              </span>
            </div>
            <div className="flex items-center justify-center">
              {getCategoryBadge()}
            </div>
          </div>

          {/* Title & Notes */}
          <div className="space-y-2 bg-[#181B22] p-4 rounded-xl border border-[#272B35]">
            <h3 id="alarm-modal-title" className="text-lg font-bold text-neutral-100">
              {title}
            </h3>
            {notes && (
              <p className="text-xs text-zinc-400 leading-relaxed">
                {notes}
              </p>
            )}
            <div className="pt-2 flex items-center justify-center gap-2 text-[11px] text-emerald-400 font-medium">
              <Volume2 className="w-3.5 h-3.5" />
              <span>Notifikasi aktif • Tekan Esc untuk matikan</span>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-2 gap-3 pt-2">
            <button
              type="button"
              onClick={() => onSnooze(5)}
              className="px-4 py-2.5 rounded-xl bg-[#1E222B] hover:bg-[#252934] border border-[#2B303B] text-zinc-200 font-medium text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Clock className="w-4 h-4 text-zinc-400" />
              <span>Tunda 5 Menit</span>
            </button>

            <button
              type="button"
              onClick={onDismiss}
              className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs flex items-center justify-center gap-2 transition-all shadow-lg shadow-amber-950/60 cursor-pointer active:scale-95"
            >
              <BellOff className="w-4 h-4" />
              <span>Matikan Alarm</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
