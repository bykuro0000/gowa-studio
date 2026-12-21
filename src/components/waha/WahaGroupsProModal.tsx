import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  Loader2,
  RefreshCw,
  Shield,
  Tag,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { WahaConfig } from '../../utils/apiConfig';
import {
  WahaGroup,
  WahaGroupJoinRequest,
  approveWahaGroupJoinRequests,
  deleteWahaGroupPicture,
  getWahaGroupInviteCode,
  listWahaGroupJoinRequests,
  rejectWahaGroupJoinRequests,
  revokeWahaGroupInviteCode,
  setWahaGroupDescription,
  setWahaGroupInfoAdminOnly,
  setWahaGroupMemberTag,
  setWahaGroupMessagesAdminOnly,
  setWahaGroupPicture,
  setWahaGroupSubject,
} from '../../utils/wahaClient';

export interface WahaGroupsProModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: WahaConfig;
  group: WahaGroup | null;
  onUpdated?: () => void;
  onShowToast: (msg: string, type?: 'success' | 'info' | 'error') => void;
}

export const WahaGroupsProModal: React.FC<WahaGroupsProModalProps> = ({
  isOpen,
  onClose,
  config,
  group,
  onUpdated,
  onShowToast,
}) => {
  const session = config.session || 'default';
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [pictureUrl, setPictureUrl] = useState('');
  const [infoAdminOnly, setInfoAdminOnly] = useState(false);
  const [messagesAdminOnly, setMessagesAdminOnly] = useState(false);
  const [inviteUrl, setInviteUrl] = useState('');
  const [joinRequests, setJoinRequests] = useState<WahaGroupJoinRequest[]>([]);
  const [tagParticipant, setTagParticipant] = useState('');
  const [tagValue, setTagValue] = useState('');
  const [busy, setBusy] = useState(false);

  const loadProDetails = useCallback(async () => {
    if (!group?.id) return;
    setSubject(group.subject || group.name || '');
    setDescription(group.description || (group.groupMetadata as any)?.desc || '');
    try {
      const [inv, reqs] = await Promise.allSettled([
        getWahaGroupInviteCode(session, group.id, config),
        listWahaGroupJoinRequests(session, group.id, config),
      ]);
      if (inv.status === 'fulfilled' && inv.value.ok) {
        setInviteUrl(inv.value.inviteUrl || '');
      }
      if (reqs.status === 'fulfilled') {
        setJoinRequests(reqs.value);
      }
    } catch {
      // ignore non-admin errors
    }
  }, [group, session, config]);

  useEffect(() => {
    if (isOpen && group) {
      void loadProDetails();
    }
  }, [isOpen, group, loadProDetails]);

  if (!isOpen || !group) return null;

  const runAction = async (fn: () => Promise<void>, successMsg: string) => {
    setBusy(true);
    try {
      await fn();
      onShowToast(successMsg, 'success');
      onUpdated?.();
    } catch (err: any) {
      onShowToast(err?.message || 'Operasi grup gagal.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Users className="w-5 h-5 text-emerald-500 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold truncate">
                Groups Pro Management (GOWS)
              </h3>
              <p className="text-[11px] font-mono text-zinc-500 truncate">{group.id}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-zinc-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Subject & Description */}
        <div className="space-y-2.5">
          <div className="flex gap-2">
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Nama Grup"
              className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAction(
                  () => setWahaGroupSubject(session, group.id, subject.trim(), config),
                  'Nama grup diperbarui.'
                )
              }
              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium"
            >
              Ubah Nama
            </button>
          </div>

          <div className="flex gap-2 items-start">
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Deskripsi Grup"
              className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAction(
                  () => setWahaGroupDescription(session, group.id, description, config),
                  'Deskripsi grup diperbarui.'
                )
              }
              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium"
            >
              Ubah Deskripsi
            </button>
          </div>

          {/* Group Picture */}
          <div className="flex gap-2">
            <input
              type="url"
              value={pictureUrl}
              onChange={(e) => setPictureUrl(e.target.value)}
              placeholder="URL Foto Grup (https://...)"
              className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 font-mono"
            />
            <button
              type="button"
              disabled={busy || !pictureUrl.trim()}
              onClick={() =>
                void runAction(
                  () => setWahaGroupPicture(session, group.id, { url: pictureUrl.trim() }, config),
                  'Foto grup diperbarui.'
                )
              }
              className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-medium disabled:opacity-50"
            >
              Set Foto
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAction(
                  () => deleteWahaGroupPicture(session, group.id, config),
                  'Foto grup dihapus.'
                )
              }
              className="p-1.5 rounded-lg bg-rose-600/80 text-white"
              title="Hapus Foto Grup"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Security Settings */}
        <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Shield className="w-4 h-4 text-amber-400" />
            Pengaturan Keamanan Grup
          </div>
          <div className="flex flex-wrap gap-4 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={infoAdminOnly}
                onChange={(e) => {
                  const val = e.target.checked;
                  setInfoAdminOnly(val);
                  void runAction(
                    () => setWahaGroupInfoAdminOnly(session, group.id, val, config),
                    `Edit info grup: ${val ? 'Hanya Admin' : 'Semua Anggota'}`
                  );
                }}
              />
              Edit Info Grup Hanya Admin
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={messagesAdminOnly}
                onChange={(e) => {
                  const val = e.target.checked;
                  setMessagesAdminOnly(val);
                  void runAction(
                    () => setWahaGroupMessagesAdminOnly(session, group.id, val, config),
                    `Kirim pesan: ${val ? 'Hanya Admin' : 'Semua Anggota'}`
                  );
                }}
              />
              Kirim Pesan Hanya Admin (Mute Grup)
            </label>
          </div>
        </div>

        {/* Invite link + revoke */}
        <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="inline-flex items-center gap-1.5">
              <Link2 className="w-4 h-4 text-emerald-400" />
              Link Undangan Grup
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAction(async () => {
                  await revokeWahaGroupInviteCode(session, group.id, config);
                  await loadProDetails();
                }, 'Link undangan lama dicabut & link baru dibuat.')
              }
              className="inline-flex items-center gap-1 text-[11px] text-amber-400 hover:underline"
            >
              <RefreshCw className="w-3 h-3" />
              Reset / Cabut Link
            </button>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              readOnly
              value={inviteUrl || '(Khusus admin grup)'}
              className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 font-mono"
            />
            {inviteUrl && (
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(inviteUrl);
                  onShowToast('Link undangan disalin.', 'success');
                }}
                className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Member Tag v2 (GOWS) */}
        <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <Tag className="w-4 h-4 text-violet-400" />
            Tag Label Anggota Grup (GOWS v2/tags)
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={tagParticipant}
              onChange={(e) => setTagParticipant(e.target.value)}
              placeholder="JID / Nomor Anggota (62812...@c.us)"
              className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 font-mono"
            />
            <input
              type="text"
              value={tagValue}
              onChange={(e) => setTagValue(e.target.value)}
              placeholder="Tag (mis. Ketua Kelas)"
              className="w-40 px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950"
            />
            <button
              type="button"
              disabled={busy || !tagParticipant.trim()}
              onClick={() =>
                void runAction(
                  () =>
                    setWahaGroupMemberTag(
                      session,
                      group.id,
                      tagParticipant.trim(),
                      tagValue.trim(),
                      config
                    ),
                  'Tag anggota diperbarui!'
                )
              }
              className="px-3 py-1.5 rounded-lg bg-violet-600 text-white text-xs font-medium disabled:opacity-50"
            >
              Pasang Tag
            </button>
          </div>
        </div>

        {/* Join Requests */}
        <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="inline-flex items-center gap-1.5">
              <UserPlus className="w-4 h-4 text-sky-400" />
              Permintaan Bergabung Pending ({joinRequests.length})
            </span>
            <button type="button" onClick={() => void loadProDetails()} className="p-1">
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            </button>
          </div>
          {joinRequests.length === 0 ? (
            <div className="text-xs text-zinc-500 italic">Tidak ada permintaan bergabung pending.</div>
          ) : (
            <div className="space-y-1.5 max-h-36 overflow-y-auto">
              {joinRequests.map((req, idx) => {
                const jid = req.jid || req.participant || req.id || '';
                return (
                  <div
                    key={idx}
                    className="flex items-center justify-between p-2 rounded-lg bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 text-xs"
                  >
                    <span className="font-mono">{jid}</span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(async () => {
                            await approveWahaGroupJoinRequests(session, group.id, [jid], config);
                            await loadProDetails();
                          }, `Menyetujui ${jid}`)
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 text-white text-[11px]"
                      >
                        <Check className="w-3 h-3" />
                        Terima
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(async () => {
                            await rejectWahaGroupJoinRequests(session, group.id, [jid], config);
                            await loadProDetails();
                          }, `Menolak ${jid}`)
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-600 text-white text-[11px]"
                      >
                        <X className="w-3 h-3" />
                        Tolak
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
