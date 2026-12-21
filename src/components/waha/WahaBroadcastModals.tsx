import React, { useState, useMemo, useDeferredValue, useEffect } from 'react';
import {
  ArrowLeft,
  ClipboardPaste,
  Loader2,
  Search,
  StickyNote,
  UserPlus,
  X,
} from 'lucide-react';
import { Note } from '../../types';
import { WahaGroup, WahaGroupParticipant } from '../../utils/wahaClient';
import { parseDelimitedContacts } from '../../utils/blastContactParser';
import { useModalEscape } from './WahaPanelShared';

const PARTICIPANTS_PAGE_SIZE = 100;
const NOTES_PICKER_PAGE_SIZE = 60;

interface GroupExtractorModalProps {
  isOpen: boolean;
  activeSession: string;
  groups: WahaGroup[];
  selectedGroup: WahaGroup | null;
  participants: WahaGroupParticipant[];
  selectedParticipantIds: Set<string>;
  isLoadingGroups: boolean;
  isLoadingMembers: boolean;
  onClose: () => void;
  onInspectGroup: (group: WahaGroup) => void;
  onToggleParticipant: (id: string, checked: boolean) => void;
  onToggleAllParticipants: () => void;
  onCommit: () => void;
}

export const GroupExtractorModal: React.FC<GroupExtractorModalProps> = React.memo(({
  isOpen,
  activeSession,
  groups,
  selectedGroup,
  participants,
  selectedParticipantIds,
  isLoadingGroups,
  isLoadingMembers,
  onClose,
  onInspectGroup,
  onToggleParticipant,
  onToggleAllParticipants,
  onCommit,
}) => {
  const [groupFilter, setGroupFilter] = useState('');
  const [visibleParticipantLimit, setVisibleParticipantLimit] = useState(PARTICIPANTS_PAGE_SIZE);
  const [mobileStep, setMobileStep] = useState<'groups' | 'members'>('groups');
  const deferredGroupFilter = useDeferredValue(groupFilter);

  useModalEscape(isOpen, onClose);

  useEffect(() => {
    setVisibleParticipantLimit(PARTICIPANTS_PAGE_SIZE);
    if (!isOpen) {
      setMobileStep('groups');
    } else if (selectedGroup) {
      setMobileStep('members');
    }
  }, [selectedGroup, isOpen]);

  const filteredGroups = useMemo(() => {
    const q = deferredGroupFilter.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) =>
      `${g.subject || ''} ${g.name || ''} ${g.id}`.toLowerCase().includes(q)
    );
  }, [groups, deferredGroupFilter]);

  const visibleParticipants = useMemo(
    () => participants.slice(0, visibleParticipantLimit),
    [participants, visibleParticipantLimit]
  );

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Ekstrak Anggota Grup WhatsApp"
    >
      <div className="w-full sm:max-w-3xl rounded-t-2xl sm:rounded-2xl bg-[#13151B] border border-[#262A34] p-4 sm:p-5 space-y-3 shadow-2xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <UserPlus className="w-4 h-4 text-emerald-400 shrink-0" />
            <h4 className="text-sm font-bold text-zinc-100 truncate">
              Ekstrak Anggota Grup WhatsApp
            </h4>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 min-h-[36px] min-w-[36px] rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-[#1E222B] flex items-center justify-center cursor-pointer"
            aria-label="Tutup modal ekstrak grup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mobile Step Switcher (< md) */}
        <div className="grid grid-cols-2 gap-1.5 md:hidden bg-[#181B22] p-1 rounded-xl border border-[#272B35] shrink-0">
          <button
            type="button"
            onClick={() => setMobileStep('groups')}
            className={`py-2 px-2.5 min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer transition-colors tabular-nums ${
              mobileStep === 'groups'
                ? 'bg-[#252934] text-zinc-100 border border-[#272B35]'
                : 'text-zinc-400'
            }`}
          >
            1. Grup ({groups.length})
          </button>
          <button
            type="button"
            disabled={!selectedGroup}
            onClick={() => setMobileStep('members')}
            className={`py-2 px-2.5 min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50 tabular-nums ${
              mobileStep === 'members'
                ? 'bg-[#252934] text-zinc-100 border border-[#272B35]'
                : 'text-zinc-400'
            }`}
          >
            2. Anggota ({participants.length})
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 min-h-0 flex-1 overflow-hidden">
          {/* Group List */}
          <div
            className={`md:col-span-5 border border-[#262A34] rounded-xl bg-[#16181F] flex-col max-h-[54dvh] md:max-h-[380px] overflow-hidden ${
              mobileStep === 'groups' ? 'flex' : 'hidden md:flex'
            }`}
          >
            <div className="p-2.5 border-b border-[#262A34] space-y-1.5 shrink-0">
              <p className="text-[11px] font-semibold text-zinc-300 px-1">
                1. Pilih Grup ({groups.length})
              </p>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={groupFilter}
                  onChange={(e) => setGroupFilter(e.target.value)}
                  placeholder="Cari nama grup..."
                  className="w-full pl-8 pr-2.5 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-1.5 space-y-1 slim-scrollbar">
              {isLoadingGroups ? (
                <div className="p-6 text-center text-xs text-zinc-400 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                  <span>Memuat daftar grup...</span>
                </div>
              ) : filteredGroups.length === 0 ? (
                <p className="p-4 text-xs text-zinc-500 text-center">
                  Tidak ada grup ditemukan pada perangkat {activeSession}.
                </p>
              ) : (
                filteredGroups.map((g) => {
                  const isActive = selectedGroup?.id === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        onInspectGroup(g);
                        setMobileStep('members');
                      }}
                      className={`w-full text-left p-2.5 min-h-[44px] rounded-lg text-xs transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-emerald-950/60 border border-emerald-700/60 text-zinc-100'
                          : 'hover:bg-[#1E222B] border border-transparent text-zinc-300'
                      }`}
                    >
                      <p className="font-semibold truncate">{g.subject || g.name || g.id}</p>
                      <p className="text-[10px] font-mono text-zinc-500 truncate">{g.id}</p>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Extracted Members */}
          <div
            className={`md:col-span-7 border border-[#262A34] rounded-xl bg-[#16181F] flex-col max-h-[54dvh] md:max-h-[380px] overflow-hidden ${
              mobileStep === 'members' ? 'flex' : 'hidden md:flex'
            }`}
          >
            <div className="p-2.5 border-b border-[#262A34] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileStep('groups')}
                  className="md:hidden p-1.5 rounded-lg bg-[#1E222B] border border-[#272B35] text-zinc-200 cursor-pointer shrink-0"
                  aria-label="Kembali ke daftar grup"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-semibold text-zinc-200 truncate">
                  2. Anggota{' '}
                  {selectedGroup
                    ? `${selectedGroup.subject || selectedGroup.name || selectedGroup.id} (${participants.length})`
                    : '(pilih grup di kiri)'}
                </span>
              </div>
              {participants.length > 0 && (
                <button
                  type="button"
                  onClick={onToggleAllParticipants}
                  className="text-[11px] text-emerald-400 hover:underline cursor-pointer shrink-0 font-medium px-1.5 py-1"
                >
                  {selectedParticipantIds.size === participants.length
                    ? 'Batal Semua'
                    : 'Pilih Semua'}
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#262A34] p-1 slim-scrollbar">
              {isLoadingMembers ? (
                <div className="p-8 text-center text-xs text-zinc-400 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                  <span>Mengambil daftar anggota grup...</span>
                </div>
              ) : participants.length === 0 ? (
                <p className="p-6 text-center text-xs text-zinc-500">
                  Pilih grup untuk melihat dan mengekstrak nomor anggotanya.
                </p>
              ) : (
                <>
                  {visibleParticipants.map((p) => (
                    <label
                      key={p.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-2.5 min-h-[42px] hover:bg-[#1E222B] rounded-lg text-xs cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={selectedParticipantIds.has(p.id)}
                          onChange={(e) => onToggleParticipant(p.id, e.target.checked)}
                          className="accent-emerald-500 w-4 h-4 shrink-0"
                        />
                        <span className="font-mono tabular-nums text-zinc-200 truncate">
                          {p.displayPhone}
                        </span>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase shrink-0 border ${
                          p.role === 'superadmin'
                            ? 'bg-amber-950/60 text-amber-300 border-amber-700/60'
                            : p.role === 'admin'
                            ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60'
                            : 'bg-[#181B22] text-zinc-400 border-[#272B35]'
                        }`}
                      >
                        {p.role}
                      </span>
                    </label>
                  ))}
                  {participants.length > visibleParticipants.length && (
                    <div className="p-2 text-center">
                      <button
                        type="button"
                        onClick={() =>
                          setVisibleParticipantLimit((prev) => prev + PARTICIPANTS_PAGE_SIZE)
                        }
                        className="px-3 py-2 min-h-[38px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-[11px] font-medium text-emerald-300 cursor-pointer tabular-nums"
                      >
                        Tampilkan lebih banyak ({visibleParticipants.length}/{participants.length})
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="p-2.5 border-t border-[#262A34] flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 bg-[#13151B] shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto px-3.5 py-2 min-h-[40px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-xs text-zinc-200 cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={selectedParticipantIds.size === 0}
                onClick={onCommit}
                className="w-full sm:w-auto px-4 py-2 min-h-[40px] rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs cursor-pointer transition-colors tabular-nums"
              >
                Tambahkan {selectedParticipantIds.size} Anggota
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

interface PasteContactsModalProps {
  isOpen: boolean;
  rawText: string;
  onChangeRawText: (text: string) => void;
  onClose: () => void;
  onImport: () => void;
}

export const PasteContactsModal: React.FC<PasteContactsModalProps> = React.memo(({
  isOpen,
  rawText,
  onChangeRawText,
  onClose,
  onImport,
}) => {
  const deferredRawText = useDeferredValue(rawText);
  useModalEscape(isOpen, onClose);

  const detectedCount = useMemo(() => {
    if (!isOpen || !deferredRawText.trim()) return 0;
    return parseDelimitedContacts(deferredRawText).contacts.length;
  }, [isOpen, deferredRawText]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Impor Tabel Kontak Excel atau CSV"
    >
      <div className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl bg-[#13151B] border border-[#262A34] p-4 sm:p-5 space-y-3 shadow-2xl max-h-[90dvh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-zinc-100 flex items-center gap-2 min-w-0">
            <ClipboardPaste className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="truncate">Impor Tabel Excel / Sheets / CSV</span>
          </h4>
          <button
            type="button"
            onClick={onClose}
            className="p-2 min-h-[36px] min-w-[36px] rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-[#1E222B] flex items-center justify-center cursor-pointer"
            aria-label="Tutup modal impor"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[11px] text-zinc-400 leading-relaxed">
          Sertakan baris judul kolom di baris pertama (misal:{' '}
          <code className="font-mono text-zinc-200">Nama</code>,{' '}
          <code className="font-mono text-zinc-200">Nomor</code>,{' '}
          <code className="font-mono text-zinc-200">Kategori</code>), lalu tempelkan datanya:
        </p>

        <textarea
          rows={7}
          value={rawText}
          onChange={(e) => onChangeRawText(e.target.value)}
          placeholder={'Nama\tNomor\tKategori\nAhmad\t081234567890\tSiswa 12A'}
          className="w-full p-3 rounded-xl bg-[#181B22] border border-[#272B35] text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
        />

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-1">
          <span className="text-[11px] text-zinc-400 tabular-nums">
            {rawText.trim()
              ? `${detectedCount} kontak valid terdeteksi`
              : 'Mendukung pemisah Tab, koma, dan titik koma'}
          </span>
          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 min-h-[40px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-xs text-zinc-200 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={onImport}
              className="px-4 py-2 min-h-[40px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs cursor-pointer transition-colors"
            >
              Impor Kontak
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});

interface NoteTemplatePickerModalProps {
  isOpen: boolean;
  notes: Note[];
  onClose: () => void;
  onSelectNote: (note: Note) => void;
}

export const NoteTemplatePickerModal: React.FC<NoteTemplatePickerModalProps> = React.memo(({
  isOpen,
  notes,
  onClose,
  onSelectNote,
}) => {
  const [query, setQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(NOTES_PICKER_PAGE_SIZE);
  const deferredQuery = useDeferredValue(query);

  useModalEscape(isOpen, onClose);

  useEffect(() => {
    if (!isOpen) {
      setVisibleLimit(NOTES_PICKER_PAGE_SIZE);
    }
  }, [isOpen]);

  const filteredNotes = useMemo(() => {
    if (!isOpen) return [];
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter((n) =>
      `${n.title || ''} ${n.content || ''}`.toLowerCase().includes(q)
    );
  }, [isOpen, notes, deferredQuery]);

  const visibleNotes = useMemo(
    () => filteredNotes.slice(0, visibleLimit),
    [filteredNotes, visibleLimit]
  );

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Ambil Teks dari Catatan"
    >
      <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[#13151B] border border-[#262A34] p-4 space-y-3 shadow-2xl max-h-[85dvh] sm:max-h-[82vh] flex flex-col">
        <div className="flex items-center justify-between shrink-0">
          <h4 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
            <StickyNote className="w-4 h-4 text-amber-400" />
            <span>Ambil Teks dari Catatan</span>
          </h4>
          <button
            type="button"
            onClick={onClose}
            className="p-2 min-h-[36px] min-w-[36px] rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-[#1E222B] flex items-center justify-center cursor-pointer"
            aria-label="Tutup pemilih catatan"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {notes.length > 0 && (
          <div className="relative shrink-0">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari judul atau isi catatan..."
              className="w-full pl-8 pr-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
        )}

        <div className="overflow-y-auto space-y-2 pr-1 slim-scrollbar">
          {filteredNotes.length === 0 ? (
            <p className="text-xs text-zinc-500 py-6 text-center">
              {notes.length === 0
                ? 'Belum ada catatan tersimpan di browser.'
                : 'Tidak ada catatan yang cocok dengan pencarian.'}
            </p>
          ) : (
            <>
              {visibleNotes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onSelectNote(n)}
                  className="w-full text-left p-3 min-h-[48px] rounded-xl bg-[#16181F] hover:bg-[#1E222B] border border-[#262A34] transition-colors cursor-pointer space-y-1"
                >
                  <p className="text-xs font-semibold text-zinc-100 truncate">
                    {n.title || 'Tanpa Judul'}
                  </p>
                  <p className="text-[11px] text-zinc-400 line-clamp-2 whitespace-pre-wrap">
                    {n.content}
                  </p>
                </button>
              ))}
              {filteredNotes.length > visibleNotes.length && (
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + NOTES_PICKER_PAGE_SIZE)}
                  className="w-full py-2.5 min-h-[40px] rounded-xl bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-[11px] font-medium text-emerald-300 cursor-pointer tabular-nums"
                >
                  Tampilkan catatan lainnya ({visibleNotes.length}/{filteredNotes.length})
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
});
