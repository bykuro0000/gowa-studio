import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarClock,
  Film,
  Image as ImageIcon,
  Loader2,
  Mic,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Type,
  Users,
} from 'lucide-react';
import { WahaConfig } from '../../utils/apiConfig';
import {
  WahaSession,
  deleteWahaStatus,
  getWahaStatusNewMessageId,
  sendWahaStatusImage,
  sendWahaStatusText,
  sendWahaStatusVideo,
  sendWahaStatusVoice,
} from '../../utils/wahaClient';
import {
  ServerScheduledPostView,
  createServerScheduledPost,
  deleteServerScheduledPost,
  listServerScheduledPosts,
} from '../../utils/desktopBridge';

export interface WahaStatusPanelProps {
  config: WahaConfig;
  sessions: WahaSession[];
  daemonAvailable: boolean;
  onShowToast: (msg: string, type?: 'success' | 'info' | 'error') => void;
}

const COLOR_PRESETS = ['#0f766e', '#1e3a8a', '#7c2d12', '#581c87', '#be123c', '#18181b'];

export const WahaStatusPanel: React.FC<WahaStatusPanelProps> = ({
  config,
  sessions,
  daemonAvailable,
  onShowToast,
}) => {
  const activeSession = config.session || sessions[0]?.name || 'default';
  const [mediaType, setMediaType] = useState<'text' | 'image' | 'video' | 'voice'>('text');
  const [text, setText] = useState('');
  const [backgroundColor, setBackgroundColor] = useState('#0f766e');
  const [font, setFont] = useState(1);
  const [mediaUrl, setMediaUrl] = useState('');
  const [contactsRaw, setContactsRaw] = useState('');
  const [customStatusId, setCustomStatusId] = useState('');
  const [deleteIdInput, setDeleteIdInput] = useState('');
  const [scheduleDatetime, setScheduleDatetime] = useState('');

  const [busy, setBusy] = useState(false);
  const [scheduledPosts, setScheduledPosts] = useState<ServerScheduledPostView[]>([]);

  const loadScheduled = useCallback(async () => {
    if (!daemonAvailable) return;
    try {
      const res = await listServerScheduledPosts();
      setScheduledPosts(res.posts.filter((p) => p.targetKind === 'status'));
    } catch {
      // ignore if daemon unavailable
    }
  }, [daemonAvailable]);

  useEffect(() => {
    void loadScheduled();
  }, [loadScheduled]);

  const parsedContacts = contactsRaw
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const handleGenerateId = async () => {
    const res = await getWahaStatusNewMessageId(activeSession, config);
    if (res.ok && res.id) {
      setCustomStatusId(res.id);
      setDeleteIdInput(res.id);
      onShowToast(`Status ID baru dibuat: ${res.id}`, 'success');
    } else {
      onShowToast(res.error || 'Gagal membuat ID Status.', 'error');
    }
  };

  const handlePostNow = async () => {
    if (mediaType === 'text' && !text.trim()) {
      onShowToast('Isi teks Status terlebih dahulu.', 'error');
      return;
    }
    if (mediaType !== 'text' && !mediaUrl.trim()) {
      onShowToast('URL publik media (gambar/video/voice) wajib diisi.', 'error');
      return;
    }

    setBusy(true);
    try {
      let res: { ok: boolean; error?: string };
      if (mediaType === 'text') {
        res = await sendWahaStatusText(
          {
            session: activeSession,
            id: customStatusId || undefined,
            text: text.trim(),
            backgroundColor,
            font,
            contacts: parsedContacts.length ? parsedContacts : undefined,
          },
          config
        );
      } else if (mediaType === 'image') {
        res = await sendWahaStatusImage(
          {
            session: activeSession,
            id: customStatusId || undefined,
            file: { url: mediaUrl.trim() },
            caption: text.trim(),
            contacts: parsedContacts.length ? parsedContacts : undefined,
          },
          config
        );
      } else if (mediaType === 'video') {
        res = await sendWahaStatusVideo(
          {
            session: activeSession,
            id: customStatusId || undefined,
            file: { url: mediaUrl.trim() },
            caption: text.trim(),
            contacts: parsedContacts.length ? parsedContacts : undefined,
          },
          config
        );
      } else {
        res = await sendWahaStatusVoice(
          {
            session: activeSession,
            id: customStatusId || undefined,
            file: { url: mediaUrl.trim() },
            backgroundColor,
            contacts: parsedContacts.length ? parsedContacts : undefined,
          },
          config
        );
      }

      if (res.ok) {
        onShowToast('Status WhatsApp berhasil diterbitkan!', 'success');
        setText('');
        setMediaUrl('');
      } else {
        onShowToast(res.error || 'Gagal menerbitkan Status.', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleScheduleDaemon = async () => {
    if (!daemonAvailable) {
      onShowToast('Aktifkan Backend Desktop 24/7 untuk menjadwalkan Status.', 'error');
      return;
    }
    const ts = scheduleDatetime ? new Date(scheduleDatetime).getTime() : Date.now() + 60000;
    if (!Number.isFinite(ts)) {
      onShowToast('Format tanggal jadwal tidak valid.', 'error');
      return;
    }
    setBusy(true);
    try {
      await createServerScheduledPost({
        targetKind: 'status',
        session: activeSession,
        mediaType,
        text: text.trim(),
        backgroundColor,
        font,
        mediaUrl: mediaUrl.trim() || undefined,
        contacts: parsedContacts.length ? parsedContacts : undefined,
        scheduledAt: ts,
      });
      onShowToast('Status WA dijadwalkan di Daemon 24/7.', 'success');
      await loadScheduled();
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal menjadwalkan Status.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePostedStatus = async () => {
    if (!deleteIdInput.trim()) {
      onShowToast('Masukkan Message ID Status yang ingin dihapus.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await deleteWahaStatus(
        activeSession,
        deleteIdInput.trim(),
        parsedContacts.length ? parsedContacts : undefined,
        config
      );
      if (res.ok) {
        onShowToast('Status WhatsApp dihapus.', 'success');
        setDeleteIdInput('');
      } else {
        onShowToast(res.error || 'Gagal menghapus Status.', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Status / Stories WhatsApp (GOWS Full Support)
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Posting Status Teks Berwarna, Gambar, Video, Voice Note, serta target audiens kontak spesifik (batch contacts[]).
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleGenerateId()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
            Pre-Generate ID Status
          </button>
        </div>

        {/* Media kind selector */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'text', label: 'Teks Warna', icon: Type },
              { id: 'image', label: 'Gambar', icon: ImageIcon },
              { id: 'video', label: 'Video', icon: Film },
              { id: 'voice', label: 'Voice Note', icon: Mic },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setMediaType(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border ${
                  mediaType === item.id
                    ? 'bg-emerald-600 text-white border-emerald-500'
                    : 'bg-zinc-50 dark:bg-zinc-950 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-3">
            {mediaType !== 'text' && (
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  URL Media Publik (HTTPS)
                </label>
                <input
                  type="url"
                  value={mediaUrl}
                  onChange={(e) => setMediaUrl(e.target.value)}
                  placeholder="https://example.com/status-media.jpg"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 font-mono"
                />
              </div>
            )}

            {mediaType !== 'voice' && (
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  {mediaType === 'text' ? 'Isi Teks Status' : 'Caption Media'}
                </label>
                <textarea
                  rows={4}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Tulis pengumuman atau cerita hari ini..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950"
                />
              </div>
            )}

            {(mediaType === 'text' || mediaType === 'voice') && (
              <div className="flex flex-wrap items-center gap-3">
                <div>
                  <div className="text-[11px] text-zinc-500 mb-1">Warna Latar</div>
                  <div className="flex items-center gap-1.5">
                    {COLOR_PRESETS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setBackgroundColor(c)}
                        style={{ backgroundColor: c }}
                        className={`w-6 h-6 rounded-full border-2 ${
                          backgroundColor === c ? 'border-white scale-110' : 'border-transparent'
                        }`}
                      />
                    ))}
                    <input
                      type="color"
                      value={backgroundColor}
                      onChange={(e) => setBackgroundColor(e.target.value)}
                      className="w-7 h-7 rounded cursor-pointer bg-transparent"
                    />
                  </div>
                </div>
                {mediaType === 'text' && (
                  <div>
                    <div className="text-[11px] text-zinc-500 mb-1">Gaya Font (0-5)</div>
                    <select
                      value={font}
                      onChange={(e) => setFont(Number(e.target.value))}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950"
                    >
                      {[0, 1, 2, 3, 4, 5].map((f) => (
                        <option key={f} value={f}>
                          Font #{f}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 mb-1">
                <Users className="w-3.5 h-3.5" />
                Filter Kontak Penerima (Opsional — kosong = semua kontak)
              </label>
              <textarea
                rows={3}
                value={contactsRaw}
                onChange={(e) => setContactsRaw(e.target.value)}
                placeholder={'6281234567890\n6289876543210'}
                className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 font-mono"
              />
            </div>

            {customStatusId && (
              <div className="text-[11px] font-mono text-emerald-400">
                ID Custom: {customStatusId}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePostNow()}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Post Status Sekarang
              </button>

              <div className="flex gap-1.5">
                <input
                  type="datetime-local"
                  value={scheduleDatetime}
                  onChange={(e) => setScheduleDatetime(e.target.value)}
                  className="flex-1 min-w-0 px-2 py-1.5 text-[11px] rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950"
                />
                <button
                  type="button"
                  disabled={busy || !daemonAvailable}
                  onClick={() => void handleScheduleDaemon()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-50"
                  title="Jadwalkan via Desktop Daemon 24/7"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Jadwal
                </button>
              </div>
            </div>

            {/* Delete status utility */}
            <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 flex gap-2">
              <input
                type="text"
                value={deleteIdInput}
                onChange={(e) => setDeleteIdInput(e.target.value)}
                placeholder="ID Status untuk dihapus (mis. true_status@...)"
                className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 font-mono"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDeletePostedStatus()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-600/90 hover:bg-rose-500 text-white disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus Status
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Scheduled Status queue */}
      {daemonAvailable && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <CalendarClock className="w-4 h-4 text-violet-400" />
              Antrean Jadwal Status 24/7 ({scheduledPosts.length})
            </div>
            <button
              type="button"
              onClick={() => void loadScheduled()}
              className="p-1.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
          {scheduledPosts.length === 0 ? (
            <div className="text-xs text-zinc-500 italic">Belum ada Status terjadwal di Daemon.</div>
          ) : (
            <div className="space-y-1.5">
              {scheduledPosts.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium truncate">
                      [{p.mediaType.toUpperCase()}] {p.text || p.mediaUrl || '(media)'}
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      Jadwal: {new Date(p.scheduledAt).toLocaleString('id-ID')} • Status: {p.status}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void deleteServerScheduledPost(p.id).then(() => loadScheduled())
                    }
                    className="p-1.5 text-rose-400 hover:bg-rose-500/10 rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
