import { AlarmSoundType } from '../types';

let sharedAudioCtx: AudioContext | null = null;
let activeStopCallbacks: (() => void)[] = [];

/**
 * Returns a singleton AudioContext instance, safely resuming if suspended.
 */
export function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) return null;

  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioContextClass();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

/**
 * Returns a running AudioContext once resumed, or null when unavailable/blocked.
 */
async function ensureRunningAudioContext(): Promise<AudioContext | null> {
  const ctx = getSharedAudioContext();
  if (!ctx) return null;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return null;
    }
  }
  return ctx.state === 'closed' ? null : ctx;
}

/**
 * Stop any currently ringing alarm audio immediately
 */
export function stopCurrentAlarmSound(): void {
  const callbacks = [...activeStopCallbacks];
  activeStopCallbacks = [];
  callbacks.forEach((fn) => {
    try {
      fn();
    } catch {}
  });
}

/**
 * Play synthesized Web Audio alarm sounds (Zero external audio file dependency)
 * Uses high-performance Web Audio oscillator synthesis with zero memory leak.
 */
export function playAlarmSound(type: AlarmSoundType = 'school_bell', volume: number = 0.5): () => void {
  stopCurrentAlarmSound();

  let cancelled = false;
  let disconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let masterGain: GainNode | null = null;
  const cleanupFns: (() => void)[] = [];

  const cancelFn = () => {
    if (cancelled) return;
    cancelled = true;
    if (disconnectTimer !== null) {
      clearTimeout(disconnectTimer);
      disconnectTimer = null;
    }
    cleanupFns.forEach((fn) => {
      try {
        fn();
      } catch {}
    });
    cleanupFns.length = 0;
    if (masterGain) {
      try {
        masterGain.disconnect();
      } catch {}
      masterGain = null;
    }
    activeStopCallbacks = activeStopCallbacks.filter((fn) => fn !== cancelFn);
  };

  activeStopCallbacks.push(cancelFn);

  void (async () => {
    try {
      const ctx = await ensureRunningAudioContext();
      if (cancelled || !ctx) {
        activeStopCallbacks = activeStopCallbacks.filter((fn) => fn !== cancelFn);
        return;
      }

      const gainNode = ctx.createGain();
      masterGain = gainNode;
      const safeVolume = Math.min(Math.max(volume, 0.05), 1.0);
      const baseTime = ctx.currentTime;
      gainNode.gain.setValueAtTime(safeVolume, baseTime);
      gainNode.connect(ctx.destination);

      let maxEndOffset = 0;

      const scheduleTone = (
        freq: number,
        startTimeOffset: number,
        duration: number,
        wave: OscillatorType = 'sine',
        peakGain = 0.35
      ) => {
        const startTime = baseTime + startTimeOffset;
        const stopTime = startTime + duration;
        maxEndOffset = Math.max(maxEndOffset, startTimeOffset + duration + 0.1);

        const osc = ctx.createOscillator();
        const noteGain = ctx.createGain();

        osc.type = wave;
        osc.frequency.setValueAtTime(freq, startTime);

        noteGain.gain.setValueAtTime(0.0001, startTime);
        noteGain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.035);
        noteGain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

        osc.connect(noteGain);
        noteGain.connect(gainNode);

        osc.start(startTime);
        osc.stop(stopTime + 0.05);

        osc.onended = () => {
          try {
            osc.disconnect();
            noteGain.disconnect();
          } catch {}
        };

        cleanupFns.push(() => {
          try {
            osc.stop();
            osc.disconnect();
            noteGain.disconnect();
          } catch {}
        });
      };

      if (type === 'school_bell') {
        const notes = [
          { freq: 659.25, time: 0.0, dur: 0.7 },
          { freq: 523.25, time: 0.55, dur: 0.7 },
          { freq: 587.33, time: 1.1, dur: 0.7 },
          { freq: 392.0, time: 1.65, dur: 1.2 },
          { freq: 523.25, time: 2.7, dur: 0.7 },
          { freq: 587.33, time: 3.25, dur: 0.7 },
          { freq: 659.25, time: 3.8, dur: 0.7 },
          { freq: 523.25, time: 4.35, dur: 1.4 },
        ];

        notes.forEach((note) => {
          scheduleTone(note.freq, note.time, note.dur, 'triangle', 0.4);
        });
      } else if (type === 'digital') {
        for (let cycle = 0; cycle < 3; cycle++) {
          for (let beep = 0; beep < 3; beep++) {
            const t = cycle * 0.9 + beep * 0.15;
            scheduleTone(1046.5, t, 0.09, 'square', 0.18);
          }
        }
      } else if (type === 'chime') {
        const notes = [
          { freq: 523.25, time: 0.0, dur: 0.6 },
          { freq: 659.25, time: 0.16, dur: 0.6 },
          { freq: 783.99, time: 0.32, dur: 0.7 },
          { freq: 1046.5, time: 0.48, dur: 1.2 },
        ];

        notes.forEach((note) => {
          scheduleTone(note.freq, note.time, note.dur, 'sine', 0.35);
        });
      } else {
        const freqs = [349.23, 440.0, 523.25, 698.46];
        freqs.forEach((freq, idx) => {
          scheduleTone(freq, idx * 0.12, 1.8, 'sine', 0.25);
        });
      }

      if (maxEndOffset > 0 && !cancelled) {
        disconnectTimer = setTimeout(() => {
          cancelFn();
        }, Math.ceil(maxEndOffset * 1000) + 120);
      }
    } catch {
      cancelFn();
    }
  })();

  return cancelFn;
}

/**
 * Pleasant success chime for check-ins or completed tasks
 */
export function playSuccessChime(): void {
  void (async () => {
    try {
      const ctx = await ensureRunningAudioContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.12);

      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.36);

      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {}
      };
    } catch {}
  })();
}

/**
 * Request desktop notification permission explicitly from a user gesture.
 */
export async function requestDesktopNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    if (Notification.permission === 'granted' || Notification.permission === 'denied') {
      return Notification.permission;
    }
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

/**
 * Trigger desktop system notification if permission was already granted.
 * Does not prompt passively from background timers without a user gesture.
 */
export function sendDesktopNotification(title: string, body: string): void {
  try {
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      new Notification(title, {
        body,
        icon: './icons/icon-128.png',
      });
    }
  } catch {}
}
