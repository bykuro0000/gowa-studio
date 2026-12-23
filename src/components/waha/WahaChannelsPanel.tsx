import React, { useCallback, useEffect, useState } from 'react';
import {
  BellOff,
  Compass,
  Copy,
  Eye,
  Loader2,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  UserCheck,
  UserMinus,
  Volume2,
} from 'lucide-react';
import { WahaConfig } from '../../utils/apiConfig';
import {
  WahaChannelSummary,
  WahaSession,
  createWahaChannel,
  followWahaChannel,
  listWahaChannels,
  muteWahaChannel,
  previewWahaChannelMessages,
  searchWahaChannelsByText,
  searchWahaChannelsByView,
  sendWahaMessage,
  unfollowWahaChannel,
  unmuteWahaChannel,
} from '../../utils/wahaClient';
import { createServerScheduledPost } from '../../utils/desktopBridge';

export interface WahaChannelsPanelProps {
  config: WahaConfig;
  sessions: WahaSession[];
  daemonAvailable: boolean;
  onShowToast: (msg: string, type?: 'success' | 'info' | 'error') => void;
}

export const WahaChannelsPanel: React.FC<WahaChannelsPanelProps> = ({
  config,
  sessions,
  daemonAvailable,
  onShowToast,
}) => {
  const activeSession = config.session || sessions[0]?.name || 'default';
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'OWNER' | 'ADMIN' | 'SUBSCRIBER'>('ALL');
  const [channels, setChannels] = useState<WahaChannelSummary[]>([]);
  const [loading, setLoading] = useState(false);

  // Create channel state
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPicture, setNewPicture] = useState('');

  // Composer state
  const [selectedChannelId, setSelectedChannelId] = useState('');
  const [postText, setPostText] = useState('');
  const [postMediaUrl, setPostMediaUrl] = useState('');
  const [postScheduleAt, setPostScheduleAt] = useState('');
  const [previewMsgs, setPreviewMsgs] = useState<any[] | null>(null);

  // Directory Search
  const [searchQuery, setSearchQuery] = useState('');
  const [directoryResults, setDirectoryResults] = useState<WahaChannelSummary[]>([]);
  const [searchingDir, setSearchingDir] = useState(false);

  const loadChannels = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listWahaChannels(
        activeSession,
        roleFilter === 'ALL' ? undefined : roleFilter,
        config
      );
      setChannels(list);
      if (!selectedChannelId && list.length > 0) {
        setSelectedChannelId(list[0].id);
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal memuat daftar Channel WhatsApp.', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeSession, roleFilter, config, selectedChannelId, onShowToast]);

  useEffect(() => {
    void loadChannels();
  }, [loadChannels]);

  const handleCreateChannel = async () => {
    if (!newName.trim()) {
      onShowToast('Nama Channel wajib diisi.', 'error');
      return;
    }
    const res = await createWahaChannel(
      activeSession,
      {
        name: newName.trim(),
        description: newDesc.trim() || undefined,
        picture: newPicture.trim() ? { url: newPicture.trim() } : undefined,
      },
      config
    );
    if (res.ok) {
      onShowToast(`Channel "${newName}" berhasil dibuat!`, 'success');
      setNewName('');
      setNewDesc('');
      setNewPicture('');
      setShowCreate(false);
      void loadChannels();
    } else {
      onShowToast(res.error || 'Gagal membuat channel.', 'error');
    }
  };

  const handleSendToChannel = async () => {
    if (!selectedChannelId.trim()) {
      onShowToast('Pilih atau masukkan ID Channel (@newsletter) tujuan.', 'error');
      return;
    }
    if (!postText.trim() && !postMediaUrl.trim()) {
      onShowToast('Isi pesan atau URL media terlebih dahulu.', 'error');
      return;
    }
    const res = await sendWahaMessage(
      {
        session: activeSession,
        target: selectedChannelId.trim(),
        text: postText.trim(),
        mediaUrl: postMediaUrl.trim() || undefined,
      },
      config
    );
    if (res.success) {
      onShowToast('Pesan berhasil diposting ke Channel!', 'success');
      setPostText('');
      setPostMediaUrl('');
    } else {
      onShowToast(res.error || 'Gagal memposting ke Channel.', 'error');
    }
  };

  const handleScheduleChannelPost = async () => {
    if (!daemonAvailable) {
      onShowToast('Aktifkan Desktop Daemon 24/7 untuk menjadwalkan post Channel.', 'error');
      return;
    }
    const channelId = selectedChannelId.trim();
    if (!channelId) {
      onShowToast('Pilih atau masukkan ID Channel (@newsletter) tujuan terlebih dahulu.', 'error');
      return;
    }
    if (!postText.trim() && !postMediaUrl.trim()) {
      onShowToast('Isi pesan atau URL media terlebih dahulu sebelum menjadwalkan.', 'error');
      return;
    }
    const ts = postScheduleAt ? new Date(postScheduleAt).getTime() : Date.now() + 60000;
    if (!Number.isFinite(ts) || ts <= 0) {
      onShowToast('Format waktu jadwal tidak valid.', 'error');
      return;
    }
    try {
      await createServerScheduledPost({
        targetKind: 'channel',
        session: activeSession,
        channelId,
        mediaType: postMediaUrl.trim() ? 'image' : 'text',
        text: postText.trim(),
        mediaUrl: postMediaUrl.trim() || undefined,
        scheduledAt: ts,
      });
      onShowToast('Post Channel dijadwalkan di Daemon 24/7!', 'success');
      setPostText('');
      setPostMediaUrl('');
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal menjadwalkan post Channel di Daemon 24/7.', 'error');
    }
  };

  const handlePreview = async (id: string) => {
    try {
      const msgs = await previewWahaChannelMessages(activeSession, id, 15, config);
      setPreviewMsgs(msgs);
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal memuat pratinjau pesan channel.', 'error');
    }
  };

  const handleSearchDirectory = async (mode: 'text' | 'recommended') => {
    setSearchingDir(true);
    try {
      if (mode === 'text' && searchQuery.trim()) {
        const res = await searchWahaChannelsByText(
          activeSession,
          { text: searchQuery.trim(), limit: 15 },
          config
        );
        setDirectoryResults(res.channels);
      } else {
        const res = await searchWahaChannelsByView(
          activeSession,
          { view: 'RECOMMENDED', countries: ['ID'], limit: 15 },
          config
        );
        setDirectoryResults(res.channels);
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal mencari direktori channel.', 'error');
    } finally {
      setSearchingDir(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-emerald-500/15 text-emerald-500">
              <Radio className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold">WhatsApp Channels / Newsletter (GOWS)</h3>
              <p className="text-xs text-zinc-500">
                Kelola Channel pribadi, posting teks/media, follow/mute, hingga eksplor direktori channel global.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              <Plus className="w-3.5 h-3.5" />
              Buat Channel
            </button>
            <button
              type="button"
              onClick={() => void loadChannels()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-zinc-200 dark:border-zinc-700"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {showCreate && (
          <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 grid grid-cols-1 md:grid-cols-3 gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nama Channel baru"
              className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950"
            />
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Deskripsi singkat"
              className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950"
            />
            <div className="flex gap-2">
              <input
                type="url"
                value={newPicture}
                onChange={(e) => setNewPicture(e.target.value)}
                placeholder="URL ikon channel (opsional)"
                className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950"
              />
              <button
                type="button"
                onClick={() => void handleCreateChannel()}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium"
              >
                Simpan
              </button>
            </div>
          </div>
        )}

        {/* Role filter */}
        <div className="flex flex-wrap gap-1.5">
          {(['ALL', 'OWNER', 'ADMIN', 'SUBSCRIBER'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRoleFilter(r)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                roleFilter === r
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : 'bg-zinc-50 dark:bg-zinc-950 text-zinc-500 border-zinc-200 dark:border-zinc-800'
              }`}
            >
              {r}
            </button>
          ))}
        </div>

        {/* Channels list */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-64 overflow-y-auto">
          {channels.length === 0 ? (
            <div className="text-xs text-zinc-500 italic col-span-2 py-4 text-center">
              Tidak ada Channel ditemukan untuk filter ini.
            </div>
          ) : (
            channels.map((ch) => (
              <div
                key={ch.id}
                onClick={() => setSelectedChannelId(ch.id)}
                className={`p-3 rounded-lg border cursor-pointer transition ${
                  selectedChannelId === ch.id
                    ? 'border-emerald-500 bg-emerald-500/10'
                    : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{ch.name}</div>
                    <div className="text-[11px] font-mono text-zinc-500 truncate">{ch.id}</div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      Role: {ch.role || '-'} • {ch.subscribersCount ?? 0} pengikut
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(ch.id);
                        onShowToast('ID Channel disalin.', 'success');
                      }}
                      className="p-1 rounded hover:bg-zinc-800"
                      title="Salin ID Channel"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePreview(ch.id)}
                      className="p-1 rounded hover:bg-zinc-800"
                      title="Preview Pesan"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void (ch.muted
                          ? unmuteWahaChannel(activeSession, ch.id, config)
                          : muteWahaChannel(activeSession, ch.id, config)
                        ).then(() => loadChannels())
                      }
                      className="p-1 rounded hover:bg-zinc-800"
                      title={ch.muted ? 'Bunyikan' : 'Bisukan'}
                    >
                      {ch.muted ? <Volume2 className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                    </button>
                    {ch.role === 'SUBSCRIBER' && (
                      <button
                        type="button"
                        onClick={() =>
                          void unfollowWahaChannel(activeSession, ch.id, config).then(() =>
                            loadChannels()
                          )
                        }
                        className="p-1 rounded hover:bg-rose-500/20 text-rose-400"
                        title="Unfollow"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Composer & Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Posting Konten ke Channel
          </h4>
          <input
            type="text"
            value={selectedChannelId}
            onChange={(e) => setSelectedChannelId(e.target.value)}
            placeholder="ID Channel (mis. 1234567890@newsletter)"
            className="w-full px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 font-mono"
          />
          <input
            type="url"
            value={postMediaUrl}
            onChange={(e) => setPostMediaUrl(e.target.value)}
            placeholder="URL Gambar/Video opsional (https://...)"
            className="w-full px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 font-mono"
          />
          <textarea
            rows={3}
            value={postText}
            onChange={(e) => setPostText(e.target.value)}
            placeholder="Tulis update untuk pengikut Channel..."
            className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleSendToChannel()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              <Send className="w-3.5 h-3.5" />
              Posting Sekarang
            </button>
            <input
              type="datetime-local"
              value={postScheduleAt}
              onChange={(e) => setPostScheduleAt(e.target.value)}
              className="px-2 py-1 text-[11px] rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950"
            />
            <button
              type="button"
              disabled={!daemonAvailable}
              onClick={() => void handleScheduleChannelPost()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-50"
            >
              Jadwalkan 24/7
            </button>
          </div>
          {previewMsgs && (
            <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-1 max-h-36 overflow-y-auto">
              <div className="text-[11px] font-medium text-zinc-500">Pratinjau Pesan Terbaru:</div>
              {previewMsgs.map((m, i) => (
                <div key={i} className="text-xs p-2 rounded bg-zinc-950/60 border border-zinc-800">
                  {m.body || m.text || m.caption || JSON.stringify(m).slice(0, 120)}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Directory search */}
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-sky-400" />
            <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Direktori Pencarian Channel Global
            </h4>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama channel (mis. Teknologi, Berita)..."
              className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950"
            />
            <button
              type="button"
              disabled={searchingDir}
              onClick={() => void handleSearchDirectory('text')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white"
            >
              {searchingDir ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              Cari
            </button>
            <button
              type="button"
              disabled={searchingDir}
              onClick={() => void handleSearchDirectory('recommended')}
              className="px-2.5 py-1.5 rounded-lg text-xs border border-zinc-200 dark:border-zinc-700"
            >
              Rekomendasi ID
            </button>
          </div>
          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            {directoryResults.map((ch) => (
              <div
                key={ch.id}
                className="flex items-center justify-between gap-2 p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold truncate">{ch.name}</div>
                  <div className="text-[11px] text-zinc-500 truncate">{ch.id}</div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void followWahaChannel(activeSession, ch.id, config).then((r) => {
                      onShowToast(
                        r.ok ? `Berhasil follow ${ch.name}` : r.error || 'Gagal follow',
                        r.ok ? 'success' : 'error'
                      );
                      if (r.ok) void loadChannels();
                    })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px]"
                >
                  <UserCheck className="w-3 h-3" />
                  Follow
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
