import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookUser,
  CalendarCheck,
  Hash,
  Loader2,
  PhoneOff,
  Plus,
  Radio,
  RefreshCw,
  Save,
  Tag,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { WahaConfig } from '../../utils/apiConfig';
import {
  WahaLabel,
  WahaLidEntry,
  WahaSession,
  connectWahaWebSocket,
  createWahaLabel,
  deleteWahaLabel,
  getWahaChatLabels,
  getWahaLidsCount,
  listWahaChatsByLabel,
  listWahaLabels,
  listWahaLids,
  resolveWahaLidToPhone,
  resolveWahaPhoneToLid,
  setWahaChatLabels,
  upsertWahaContact,
} from '../../utils/wahaClient';
import {
  ServerCallRejectConfigView,
  ServerCrmTrackerView,
  getServerCallReject,
  getServerCrmTracker,
  saveServerCallReject,
} from '../../utils/desktopBridge';

export interface WahaCrmTrackerPanelProps {
  config: WahaConfig;
  sessions: WahaSession[];
  daemonAvailable: boolean;
  onShowToast: (msg: string, type?: 'success' | 'info' | 'error') => void;
}

export const WahaCrmTrackerPanel: React.FC<WahaCrmTrackerPanelProps> = ({
  config,
  sessions,
  daemonAvailable,
  onShowToast,
}) => {
  const activeSession = config.session || sessions[0]?.name || 'default';
  const [subTab, setSubTab] = useState<'labels' | 'calls' | 'tracker' | 'lids'>('labels');

  // Labels CRM state
  const [labels, setLabels] = useState<WahaLabel[]>([]);
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColorHex, setNewLabelColorHex] = useState('#10b981');
  const [assignChatId, setAssignChatId] = useState('');
  const [selectedLabelIds, setSelectedLabelIds] = useState<string[]>([]);
  const [chatsByLabel, setChatsByLabel] = useState<any[]>([]);
  const [labelsLoading, setLabelsLoading] = useState(false);

  // Call Auto-Rejector state
  const [callConfig, setCallConfig] = useState<ServerCallRejectConfigView>({
    enabled: false,
    session: '',
    autoReplyText:
      'Maaf, nomor ini tidak menerima panggilan langsung. Silakan kirim pesan teks.',
    whitelistPhones: [],
    allowVideoCalls: false,
    rejectedCount: 0,
  });
  const [whitelistRaw, setWhitelistRaw] = useState('');

  // CRM Tracker + WebSocket state
  const [tracker, setTracker] = useState<ServerCrmTrackerView | null>(null);
  const [wsStatus, setWsStatus] = useState<'connecting' | 'open' | 'closed' | 'error'>('closed');
  const [wsLiveEvents, setWsLiveEvents] = useState<Array<{ event: string; ts: string; detail: string }>>([]);
  const [wsEnabled, setWsEnabled] = useState(false);

  // LIDs & Contact Upsert state
  const [lids, setLids] = useState<WahaLidEntry[]>([]);
  const [lidsCount, setLidsCount] = useState<number>(0);
  const [lidLookupInput, setLidLookupInput] = useState('');
  const [lidLookupResult, setLidLookupResult] = useState<WahaLidEntry | null>(null);
  const [upsertChatId, setUpsertChatId] = useState('');
  const [upsertFirstName, setUpsertFirstName] = useState('');
  const [upsertLastName, setUpsertLastName] = useState('');

  const loadLabels = useCallback(async () => {
    setLabelsLoading(true);
    try {
      const list = await listWahaLabels(activeSession, config);
      setLabels(list);
    } catch {
      // ignore if engine unsupported
    } finally {
      setLabelsLoading(false);
    }
  }, [activeSession, config]);

  const loadDaemonCrmData = useCallback(async () => {
    if (!daemonAvailable) return;
    try {
      const [callRes, trkRes] = await Promise.allSettled([
        getServerCallReject(),
        getServerCrmTracker(),
      ]);
      if (callRes.status === 'fulfilled') {
        setCallConfig(callRes.value.config);
        setWhitelistRaw((callRes.value.config.whitelistPhones || []).join('\n'));
      }
      if (trkRes.status === 'fulfilled') {
        setTracker(trkRes.value.tracker);
      }
    } catch {
      // ignore
    }
  }, [daemonAvailable]);

  const loadLids = useCallback(async () => {
    try {
      const [entries, total] = await Promise.all([
        listWahaLids(activeSession, 50, 0, config),
        getWahaLidsCount(activeSession, config),
      ]);
      setLids(entries);
      setLidsCount(total);
    } catch {
      // ignore
    }
  }, [activeSession, config]);

  useEffect(() => {
    if (subTab === 'labels') void loadLabels();
    if (subTab === 'calls' || subTab === 'tracker') void loadDaemonCrmData();
    if (subTab === 'lids') void loadLids();
  }, [subTab, loadLabels, loadDaemonCrmData, loadLids]);

  useEffect(() => {
    if (!wsEnabled) {
      setWsStatus('closed');
      return;
    }
    const handle = connectWahaWebSocket(
      {
        session: activeSession,
        events: ['*'],
        onStatusChange: setWsStatus,
        onEvent: (evt) => {
          setWsLiveEvents((prev) => [
            {
              event: evt.event,
              ts: new Date().toLocaleTimeString('id-ID'),
              detail: JSON.stringify(evt.payload || {}).slice(0, 140),
            },
            ...prev.slice(0, 39),
          ]);
        },
      },
      config
    );
    return () => handle.close();
  }, [wsEnabled, activeSession, config]);

  const handleCreateLabel = async () => {
    if (!newLabelName.trim()) return;
    try {
      await createWahaLabel(
        activeSession,
        { name: newLabelName.trim(), colorHex: newLabelColorHex },
        config
      );
      setNewLabelName('');
      onShowToast('Label berhasil dibuat.', 'success');
      void loadLabels();
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal membuat label.', 'error');
    }
  };

  const handleAssignChatLabels = async () => {
    if (!assignChatId.trim()) {
      onShowToast('Masukkan Chat ID atau nomor HP target.', 'error');
      return;
    }
    try {
      await setWahaChatLabels(activeSession, assignChatId.trim(), selectedLabelIds, config);
      onShowToast('Label chat berhasil diperbarui.', 'success');
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal menetapkan label ke chat.', 'error');
    }
  };

  const handleLoadChatLabels = async () => {
    if (!assignChatId.trim()) return;
    try {
      const current = await getWahaChatLabels(activeSession, assignChatId.trim(), config);
      setSelectedLabelIds(current.map((l) => l.id));
      onShowToast(`Ditemukan ${current.length} label pada chat tersebut.`, 'info');
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal membaca label chat.', 'error');
    }
  };

  const handleSaveCallReject = async () => {
    if (!daemonAvailable) {
      onShowToast('Butuh Backend Desktop 24/7 untuk menyimpan Call Auto-Rejector.', 'error');
      return;
    }
    try {
      const whitelist = whitelistRaw
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await saveServerCallReject({
        ...callConfig,
        whitelistPhones: whitelist,
      });
      setCallConfig(res.config);
      onShowToast('Pengaturan Call Auto-Rejector 24/7 tersimpan!', 'success');
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal menyimpan pengaturan Call Rejector.', 'error');
    }
  };

  const handleResolveLidOrPhone = async () => {
    const q = lidLookupInput.trim();
    if (!q) return;
    try {
      const entry = q.includes('@lid') || q.length > 14
        ? await resolveWahaLidToPhone(activeSession, q, config)
        : await resolveWahaPhoneToLid(activeSession, q, config);
      setLidLookupResult(entry);
    } catch (err: any) {
      onShowToast(err?.message || 'LID/Nomor tidak ditemukan dalam cache WAHA.', 'error');
    }
  };

  const handleUpsertContact = async () => {
    if (!upsertChatId.trim() || !upsertFirstName.trim()) {
      onShowToast('Nomor/Chat ID dan Nama Depan wajib diisi.', 'error');
      return;
    }
    const res = await upsertWahaContact(
      activeSession,
      upsertChatId.trim(),
      { firstName: upsertFirstName.trim(), lastName: upsertLastName.trim() || undefined },
      config
    );
    if (res.ok) {
      onShowToast('Kontak disimpan ke WhatsApp!', 'success');
      setUpsertChatId('');
      setUpsertFirstName('');
      setUpsertLastName('');
    } else {
      onShowToast(res.error || 'Gagal menyimpan kontak.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'labels', label: 'Labels CRM', icon: Tag },
            { id: 'calls', label: 'Call Auto-Rejector 24/7', icon: PhoneOff },
            { id: 'tracker', label: 'Live Poll / Event / WS', icon: BarChart3 },
            { id: 'lids', label: 'LIDs & Simpan Kontak', icon: BookUser },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border ${
                subTab === tab.id
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 1. Labels CRM */}
      {subTab === 'labels' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Daftar Label WA / CRM
              </h4>
              <button type="button" onClick={() => void loadLabels()} className="p-1 rounded">
                <RefreshCw className={`w-3.5 h-3.5 ${labelsLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newLabelName}
                onChange={(e) => setNewLabelName(e.target.value)}
                placeholder="Nama label baru (mis. Lunas, Prospek)"
                className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950"
              />
              <input
                type="color"
                value={newLabelColorHex}
                onChange={(e) => setNewLabelColorHex(e.target.value)}
                className="w-8 h-8 rounded cursor-pointer bg-transparent"
              />
              <button
                type="button"
                onClick={() => void handleCreateLabel()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                Buat
              </button>
            </div>

            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {labels.map((lbl) => (
                <div
                  key={lbl.id}
                  className="flex items-center justify-between gap-2 p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: lbl.colorHex || '#10b981' }}
                    />
                    <span className="font-medium">{lbl.name}</span>
                    <span className="text-[11px] font-mono text-zinc-500">#{lbl.id}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        void listWahaChatsByLabel(activeSession, lbl.id, config).then(setChatsByLabel)
                      }
                      className="text-[11px] text-sky-400 hover:underline px-1.5"
                    >
                      Lihat Chat
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void deleteWahaLabel(activeSession, lbl.id, config).then(() => loadLabels())
                      }
                      className="p-1 text-rose-400 hover:bg-rose-500/10 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {labels.length === 0 && (
                <div className="text-xs text-zinc-500 italic">Belum ada label tersedia.</div>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Tempel Label ke Chat
            </h4>
            <div className="flex gap-2">
              <input
                type="text"
                value={assignChatId}
                onChange={(e) => setAssignChatId(e.target.value)}
                placeholder="Nomor HP / Chat ID (628123...)"
                className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 font-mono"
              />
              <button
                type="button"
                onClick={() => void handleLoadChatLabels()}
                className="px-2.5 py-1.5 rounded-lg text-xs border border-zinc-200 dark:border-zinc-700"
              >
                Cek
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {labels.map((lbl) => {
                const selected = selectedLabelIds.includes(lbl.id);
                return (
                  <button
                    key={lbl.id}
                    type="button"
                    onClick={() =>
                      setSelectedLabelIds((prev) =>
                        selected ? prev.filter((x) => x !== lbl.id) : [...prev, lbl.id]
                      )
                    }
                    className={`px-2.5 py-1 rounded-full text-xs border ${
                      selected
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-zinc-50 dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800'
                    }`}
                  >
                    {lbl.name}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => void handleAssignChatLabels()}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
            >
              Simpan Label Chat
            </button>

            {chatsByLabel.length > 0 && (
              <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-1 max-h-32 overflow-y-auto">
                <div className="text-[11px] font-medium text-zinc-500">
                  Chat dengan label terpilih ({chatsByLabel.length}):
                </div>
                {chatsByLabel.map((c, idx) => (
                  <div key={idx} className="text-xs font-mono text-zinc-300">
                    {c.id?._serialized || c.id || JSON.stringify(c)}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. Call Auto-Rejector 24/7 */}
      {subTab === 'calls' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Pengaturan Auto-Reject Panggilan Masuk (Daemon 24/7)
              </h4>
              <span className="text-xs font-mono text-emerald-400">
                Ditolak: {callConfig.rejectedCount}
              </span>
            </div>

            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={callConfig.enabled}
                onChange={(e) => setCallConfig({ ...callConfig, enabled: e.target.checked })}
              />
              <span className="font-medium">Aktifkan Penolakan Panggilan Otomatis (call.received)</span>
            </label>

            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={callConfig.allowVideoCalls}
                onChange={(e) =>
                  setCallConfig({ ...callConfig, allowVideoCalls: e.target.checked })
                }
              />
              <span>Izinkan Panggilan Video (hanya tolak Voice Call)</span>
            </label>

            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">
                Filter Sesi Tertentu (kosong = semua sesi)
              </label>
              <input
                type="text"
                value={callConfig.session || ''}
                onChange={(e) => setCallConfig({ ...callConfig, session: e.target.value })}
                placeholder="default"
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">
                Pesan Balasan Otomatis Setelah Menolak
              </label>
              <textarea
                rows={3}
                value={callConfig.autoReplyText}
                onChange={(e) => setCallConfig({ ...callConfig, autoReplyText: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950"
              />
            </div>

            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">
                Whitelist Nomor (tidak ditolak, pisah baris/koma)
              </label>
              <textarea
                rows={2}
                value={whitelistRaw}
                onChange={(e) => setWhitelistRaw(e.target.value)}
                placeholder="6281234567890"
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 font-mono"
              />
            </div>

            <button
              type="button"
              disabled={!daemonAvailable}
              onClick={() => void handleSaveCallReject()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              Simpan Aturan Call Rejector
            </button>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Riwayat Panggilan Masuk
            </h4>
            <div className="space-y-1.5 max-h-72 overflow-y-auto text-xs">
              {(tracker?.callLogs || []).length === 0 ? (
                <div className="text-zinc-500 italic">Belum ada log panggilan masuk.</div>
              ) : (
                tracker?.callLogs.map((c) => (
                  <div
                    key={c.id}
                    className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center justify-between"
                  >
                    <div>
                      <div className="font-mono font-medium">{c.from}</div>
                      <div className="text-[11px] text-zinc-500">
                        {new Date(c.timestamp).toLocaleString('id-ID')} • {c.isVideo ? 'Video' : 'Voice'}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-zinc-800 text-[11px]">
                      {c.action}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. Live Poll / Event RSVP / WebSocket Stream */}
      {subTab === 'tracker' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Radio
                className={`w-4 h-4 ${
                  wsStatus === 'open' ? 'text-emerald-400 animate-pulse' : 'text-zinc-400'
                }`}
              />
              <div>
                <div className="text-xs font-semibold">
                  Real-Time WAHA WebSocket Stream ({wsStatus.toUpperCase()})
                </div>
                <div className="text-[11px] text-zinc-500">
                  Pantau event pesan, poll.vote, event.response, call.received secara instan dari GOWS /ws.
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadDaemonCrmData()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-zinc-200 dark:border-zinc-700"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh Tracker
              </button>
              <button
                type="button"
                onClick={() => setWsEnabled((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                  wsEnabled
                    ? 'bg-rose-600 text-white'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                {wsEnabled ? 'Putuskan WebSocket' : 'Hubungkan WebSocket Live'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <BarChart3 className="w-4 h-4 text-emerald-400" />
                Suara Polling Masuk ({tracker?.pollVotes.length ?? 0})
              </div>
              <div className="space-y-1.5 max-h-56 overflow-y-auto text-xs">
                {(tracker?.pollVotes || []).map((pv) => (
                  <div key={pv.id} className="p-2 rounded border border-zinc-200 dark:border-zinc-800">
                    <div className="font-mono text-[11px] text-zinc-400">{pv.voterChatId}</div>
                    <div className="font-medium mt-0.5">
                      Memilih: {pv.selectedOptions.join(', ') || '(kosong)'}
                    </div>
                  </div>
                ))}
                {(tracker?.pollVotes || []).length === 0 && (
                  <div className="text-zinc-500 italic">Belum ada data suara polling masuk.</div>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <CalendarCheck className="w-4 h-4 text-violet-400" />
                RSVP Calendar Event ({tracker?.eventResponses.length ?? 0})
              </div>
              <div className="space-y-1.5 max-h-56 overflow-y-auto text-xs">
                {(tracker?.eventResponses || []).map((ev) => (
                  <div key={ev.id} className="p-2 rounded border border-zinc-200 dark:border-zinc-800">
                    <div className="font-mono text-[11px] text-zinc-400">{ev.participantId}</div>
                    <div className="font-medium mt-0.5">Respons: {ev.response}</div>
                  </div>
                ))}
                {(tracker?.eventResponses || []).length === 0 && (
                  <div className="text-zinc-500 italic">Belum ada respons Calendar Event masuk.</div>
                )}
              </div>
            </div>
          </div>

          {wsLiveEvents.length > 0 && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px] max-h-44 overflow-y-auto space-y-1">
              {wsLiveEvents.map((e, i) => (
                <div key={i}>
                  <span className="text-zinc-500">{e.ts} </span>
                  <span className="text-emerald-400">[{e.event}] </span>
                  <span className="text-zinc-300">{e.detail}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 4. LIDs & Upsert Contact */}
      {subTab === 'lids' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Hash className="w-4 h-4 text-sky-400" />
                LID ↔ Nomor Telepon Resolver (Total LID: {lidsCount})
              </div>
              <button type="button" onClick={() => void loadLids()} className="p-1 rounded">
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={lidLookupInput}
                onChange={(e) => setLidLookupInput(e.target.value)}
                placeholder="Masukkan 123456@lid atau 6281234567890"
                className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 font-mono"
              />
              <button
                type="button"
                onClick={() => void handleResolveLidOrPhone()}
                className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-medium"
              >
                Resolve
              </button>
            </div>
            {lidLookupResult && (
              <div className="p-2.5 rounded-lg bg-sky-500/10 border border-sky-500/25 text-xs font-mono space-y-1">
                <div>LID: {lidLookupResult.lid}</div>
                <div>PN: {lidLookupResult.pn || '(tidak tersedia)'}</div>
              </div>
            )}
            <div className="space-y-1 max-h-48 overflow-y-auto text-[11px] font-mono">
              {lids.map((item, idx) => (
                <div
                  key={idx}
                  className="flex justify-between p-1.5 rounded bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800"
                >
                  <span>{item.lid}</span>
                  <span className="text-emerald-400">{item.pn || '-'}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <UserPlus className="w-4 h-4 text-emerald-400" />
              Simpan / Perbarui Kontak ke WhatsApp (PUT /contacts)
            </div>
            <input
              type="text"
              value={upsertChatId}
              onChange={(e) => setUpsertChatId(e.target.value)}
              placeholder="Nomor HP / Chat ID (6281234567890)"
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 font-mono"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={upsertFirstName}
                onChange={(e) => setUpsertFirstName(e.target.value)}
                placeholder="Nama Depan"
                className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950"
              />
              <input
                type="text"
                value={upsertLastName}
                onChange={(e) => setUpsertLastName(e.target.value)}
                placeholder="Nama Belakang (opsional)"
                className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleUpsertContact()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
            >
              <Save className="w-3.5 h-3.5" />
              Simpan ke Buku Kontak WA
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
