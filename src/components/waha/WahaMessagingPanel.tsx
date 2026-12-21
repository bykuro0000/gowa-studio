import React, { useState, useRef, useMemo, useEffect, useCallback, useDeferredValue } from 'react';
import {
  BarChart3,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Clock,
  Contact,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  LocateFixed,
  MapPin,
  MessageSquareText,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SearchCheck,
  Send,
  SlidersHorizontal,
  Square,
  StickyNote,
  Terminal,
  Trash2,
  UserPlus,
  Users,
  X,
  XCircle,
  Calendar,
  ListOrdered,
  Server,
} from 'lucide-react';
import { Note } from '../../types';
import {
  WahaBase64Media,
  WahaGroup,
  WahaGroupParticipant,
  WahaScheduledJob,
  WahaSendResult,
  checkWahaNumberExists,
  extractWahaGroupParticipants,
  getWahaContacts,
  getWahaGroupDetails,
  getWahaGroups,
  isWahaAbortError,
  sendWahaContactVcard,
  sendWahaEventMessage,
  sendWahaListMessage,
  sendWahaLocation,
  sendWahaMessage,
  sendWahaPoll,
  sendWahaTyping,
  sleepAbortable,
} from '../../utils/wahaClient';
import { createServerBroadcast } from '../../utils/desktopBridge';
import {
  cleanWhatsAppNumber,
  formatWahaChatId,
  resolveWahaContactTarget,
} from '../../utils/apiConfig';
import {
  buildProtectedWhatsAppMessage,
  calculateJitterDelay,
  extractVariablesFromTemplate,
} from '../../utils/spintaxEngine';
import {
  DynamicBlastContact,
  exportBlastResultsToCSV,
  parseDelimitedContacts,
} from '../../utils/blastContactParser';
import {
  WahaPanelConnectionState,
  WahaPreviewMediaType,
  WahaSessionGuardBanner,
  WhatsAppPreviewBubble,
} from './WahaPanelShared';
import {
  WahaMediaAttachmentBox,
  WahaMediaAttachmentType,
  resolveWahaSendMediaType,
} from './WahaMediaAttachmentBox';
import {
  GroupExtractorModal,
  NoteTemplatePickerModal,
  PasteContactsModal,
} from './WahaBroadcastModals';

const SCHEDULE_MEDIA_WARN_BYTES = 350 * 1024;
const BROADCAST_PAGE_SIZE = 60;
const MIN_POLL_OPTIONS = 2;
const MAX_POLL_OPTIONS = 12;

type WahaComposerKind = 'text_media' | 'location' | 'poll' | 'vcard' | 'event' | 'list';

interface LocationDraft {
  latitude: string;
  longitude: string;
  title: string;
}

interface PollDraft {
  question: string;
  options: string[];
  multipleAnswers: boolean;
}

interface VcardDraft {
  fullName: string;
  phoneNumber: string;
  organization: string;
}

interface EventDraft {
  name: string;
  description: string;
  startTimeLocal: string;
  locationName: string;
  extraGuestsAllowed: boolean;
}

interface ListDraft {
  title: string;
  description: string;
  footer: string;
  button: string;
  rowsRaw: string;
}

const DEFAULT_LOCATION_DRAFT: LocationDraft = {
  latitude: '',
  longitude: '',
  title: '',
};

const DEFAULT_POLL_DRAFT: PollDraft = {
  question: '',
  options: ['', ''],
  multipleAnswers: false,
};

const DEFAULT_VCARD_DRAFT: VcardDraft = {
  fullName: '',
  phoneNumber: '',
  organization: '',
};

const DEFAULT_EVENT_DRAFT: EventDraft = {
  name: '',
  description: '',
  startTimeLocal: '',
  locationName: '',
  extraGuestsAllowed: true,
};

const DEFAULT_LIST_DRAFT: ListDraft = {
  title: 'Daftar Pilihan',
  description: 'Silakan pilih salah satu opsi di bawah ini:',
  footer: 'GoWa Studio WAHA GOWS',
  button: 'Lihat Pilihan',
  rowsRaw: 'Informasi Jadwal\nKonsultasi Admin\nLaporan Absensi',
};

const COMPOSER_KIND_OPTIONS: Array<{
  id: WahaComposerKind;
  label: string;
  shortLabel: string;
  endpoint: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'text_media',
    label: 'Pesan & Media',
    shortLabel: 'Teks / Media',
    endpoint: 'sendText / Media',
    icon: MessageSquareText,
  },
  {
    id: 'location',
    label: 'Lokasi GPS',
    shortLabel: 'Lokasi GPS',
    endpoint: 'sendLocation',
    icon: MapPin,
  },
  {
    id: 'poll',
    label: 'Polling',
    shortLabel: 'Polling',
    endpoint: 'sendPoll',
    icon: BarChart3,
  },
  {
    id: 'vcard',
    label: 'Kartu Kontak',
    shortLabel: 'vCard',
    endpoint: 'sendContactVcard',
    icon: Contact,
  },
  {
    id: 'event',
    label: 'Event Kalender (GOWS)',
    shortLabel: 'Event GOWS',
    endpoint: 'events',
    icon: Calendar,
  },
  {
    id: 'list',
    label: 'Menu List Interaktif',
    shortLabel: 'List Menu',
    endpoint: 'sendList',
    icon: ListOrdered,
  },
];

function toBubblePreviewMediaType(t: WahaMediaAttachmentType): WahaPreviewMediaType {
  return t === 'none' ? 'auto' : t;
}

function parseCoordinatePair(draft: LocationDraft): {
  valid: boolean;
  lat: number;
  lng: number;
  error?: string;
} {
  const latRaw = draft.latitude.trim().replace(',', '.');
  const lngRaw = draft.longitude.trim().replace(',', '.');
  if (!latRaw || !lngRaw) {
    return { valid: false, lat: NaN, lng: NaN, error: 'Latitude dan Longitude lokasi wajib diisi.' };
  }
  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return { valid: false, lat: NaN, lng: NaN, error: 'Latitude harus berupa angka antara -90 hingga 90.' };
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    return { valid: false, lat: NaN, lng: NaN, error: 'Longitude harus berupa angka antara -180 hingga 180.' };
  }
  return { valid: true, lat, lng };
}

function validatePollDraft(draft: PollDraft): {
  valid: boolean;
  cleanQuestion: string;
  cleanOptions: string[];
  error?: string;
} {
  const cleanQuestion = draft.question.trim();
  const cleanOptions = draft.options.map((o) => o.trim()).filter(Boolean);
  if (!cleanQuestion) {
    return { valid: false, cleanQuestion, cleanOptions, error: 'Pertanyaan polling wajib diisi.' };
  }
  if (cleanOptions.length < MIN_POLL_OPTIONS) {
    return {
      valid: false,
      cleanQuestion,
      cleanOptions,
      error: `Polling memerlukan minimal ${MIN_POLL_OPTIONS} pilihan jawaban yang terisi.`,
    };
  }
  if (cleanOptions.length > MAX_POLL_OPTIONS) {
    return {
      valid: false,
      cleanQuestion,
      cleanOptions,
      error: `Maksimal ${MAX_POLL_OPTIONS} pilihan jawaban per polling.`,
    };
  }
  return { valid: true, cleanQuestion, cleanOptions };
}

function validateVcardDraft(draft: VcardDraft): {
  valid: boolean;
  fullName: string;
  phoneNumber: string;
  organization: string;
  error?: string;
} {
  const fullName = draft.fullName.trim();
  const phoneNumber = draft.phoneNumber.trim();
  const organization = draft.organization.trim();
  const digits = cleanWhatsAppNumber(phoneNumber);
  if (!fullName) {
    return {
      valid: false,
      fullName,
      phoneNumber,
      organization,
      error: 'Nama lengkap kartu kontak wajib diisi.',
    };
  }
  if (!digits || digits.length < 8) {
    return {
      valid: false,
      fullName,
      phoneNumber,
      organization,
      error: 'Nomor WhatsApp pada kartu kontak tidak valid (minimal 8 digit).',
    };
  }
  return { valid: true, fullName, phoneNumber, organization };
}

function validateEventDraft(draft: EventDraft): {
  valid: boolean;
  startTimeUnix: number;
  error?: string;
} {
  if (!draft.name.trim()) {
    return { valid: false, startTimeUnix: 0, error: 'Judul Event Kalender wajib diisi.' };
  }
  const ms = draft.startTimeLocal
    ? new Date(draft.startTimeLocal).getTime()
    : Date.now() + 3600000;
  if (!Number.isFinite(ms)) {
    return { valid: false, startTimeUnix: 0, error: 'Waktu mulai Event tidak valid.' };
  }
  return { valid: true, startTimeUnix: Math.floor(ms / 1000) };
}

function validateListDraft(draft: ListDraft): {
  valid: boolean;
  rows: Array<{ title: string; rowId: string }>;
  error?: string;
} {
  if (!draft.title.trim() || !draft.button.trim()) {
    return { valid: false, rows: [], error: 'Judul List & label tombol wajib diisi.' };
  }
  const rows = draft.rowsRaw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 10)
    .map((title, i) => ({ title, rowId: `row_${i + 1}` }));
  if (rows.length === 0) {
    return { valid: false, rows: [], error: 'Isi minimal 1 baris opsi menu list.' };
  }
  return { valid: true, rows };
}

function buildRichPreviewText(
  kind: WahaComposerKind,
  textPreview: string,
  mediaType: WahaMediaAttachmentType,
  mediaFile: WahaBase64Media | null,
  mediaUrl: string,
  location: LocationDraft,
  poll: PollDraft,
  vcard: VcardDraft,
  eventDraft?: EventDraft,
  listDraft?: ListDraft
): string {
  if (kind === 'event') {
    const title = eventDraft?.name.trim() || 'Nama Event Kalender';
    const loc = eventDraft?.locationName.trim();
    const desc = eventDraft?.description.trim();
    return `📅 Event WhatsApp (GOWS)\n${title}${loc ? `\n📍 ${loc}` : ''}${desc ? `\n${desc}` : ''}`;
  }
  if (kind === 'list') {
    const title = listDraft?.title.trim() || 'Menu Pilihan';
    const desc = listDraft?.description.trim() || '';
    const btn = listDraft?.button.trim() || 'Buka Menu';
    return `📋 ${title}\n${desc}\n[ ☰ ${btn} ]`;
  }
  if (kind === 'location') {
    const title = location.title.trim() || 'Lokasi GPS';
    const coords =
      location.latitude.trim() && location.longitude.trim()
        ? `${location.latitude.trim()}, ${location.longitude.trim()}`
        : 'Koordinat belum diisi';
    return `📍 ${title}\nKoordinat: ${coords}`;
  }
  if (kind === 'poll') {
    const q = poll.question.trim() || 'Pertanyaan polling belum diisi...';
    const opts = poll.options.map((o) => o.trim()).filter(Boolean);
    const optionLines =
      opts.length > 0
        ? opts.map((o) => `${poll.multipleAnswers ? '☐' : '○'} ${o}`).join('\n')
        : '○ Pilihan 1\n○ Pilihan 2';
    return `📊 Polling WhatsApp${poll.multipleAnswers ? ' (Banyak Pilihan)' : ''}\n${q}\n\n${optionLines}`;
  }
  if (kind === 'vcard') {
    const name = vcard.fullName.trim() || 'Nama Kontak';
    const phone = vcard.phoneNumber.trim() || '+62812...';
    const org = vcard.organization.trim();
    return `👤 Kartu Kontak (vCard)\n${name}\n${phone}${org ? `\n🏢 ${org}` : ''}`;
  }
  if (textPreview.trim()) return textPreview;
  if (mediaType === 'voice') {
    return `🎙️ Voice Note${mediaFile ? ` (${mediaFile.filename})` : mediaUrl.trim() ? ' (URL Audio)' : ''}`;
  }
  if (mediaType === 'video') {
    return `🎬 Video${mediaFile ? ` (${mediaFile.filename})` : mediaUrl.trim() ? ' (URL Video)' : ''}`;
  }
  return textPreview;
}

interface ComposerKindSelectorProps {
  value: WahaComposerKind;
  onChange: (next: WahaComposerKind) => void;
  disabled?: boolean;
}

const ComposerKindSelector = React.memo<ComposerKindSelectorProps>(
  ({ value, onChange, disabled }) => (
    <div
      className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#181B22] border border-[#272B35]"
      role="tablist"
      aria-label="Pilih tipe pesan WAHA"
    >
      {COMPOSER_KIND_OPTIONS.map((opt) => {
        const Icon = opt.icon;
        const isActive = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            disabled={disabled}
            onClick={() => onChange(opt.id)}
            className={`px-2.5 py-2 min-h-[40px] rounded-lg text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 ${
              isActive
                ? 'bg-[#252934] text-zinc-100 font-semibold border border-[#272B35]'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-[#1E222B] border border-transparent'
            }`}
            title={`${opt.label} (${opt.endpoint})`}
          >
            <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-emerald-400' : ''}`} />
            <span className="truncate">{opt.shortLabel}</span>
          </button>
        );
      })}
    </div>
  )
);

const EventComposerFields: React.FC<{
  value: EventDraft;
  onChange: React.Dispatch<React.SetStateAction<EventDraft>>;
  disabled?: boolean;
}> = ({ value, onChange, disabled }) => (
  <div className="p-3.5 rounded-xl bg-[#16181F] border border-[#272B35] space-y-2.5 text-xs">
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
        <Calendar className="w-4 h-4 text-emerald-400 shrink-0" />
        <span>Calendar Event RSVP (Eksklusif Engine GOWS)</span>
      </div>
      <span className="px-1.5 py-0.5 rounded bg-[#181B22] border border-[#272B35] font-mono text-[10px] text-zinc-400">
        /api/{'{session}'}/events
      </span>
    </div>
    <input
      type="text"
      disabled={disabled}
      value={value.name}
      onChange={(e) => onChange((prev) => ({ ...prev, name: e.target.value }))}
      placeholder="Judul Event (mis. Pertemuan Wali Murid)"
      className="w-full px-3 py-2 rounded-lg bg-[#181B22] border border-[#272B35] text-zinc-100 placeholder:text-zinc-500"
    />
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      <input
        type="datetime-local"
        disabled={disabled}
        value={value.startTimeLocal}
        onChange={(e) => onChange((prev) => ({ ...prev, startTimeLocal: e.target.value }))}
        className="w-full px-3 py-2 rounded-lg bg-[#181B22] border border-[#272B35] text-zinc-100"
      />
      <input
        type="text"
        disabled={disabled}
        value={value.locationName}
        onChange={(e) => onChange((prev) => ({ ...prev, locationName: e.target.value }))}
        placeholder="Lokasi (opsional, mis. Zoom / Aula)"
        className="w-full px-3 py-2 rounded-lg bg-[#181B22] border border-[#272B35] text-zinc-100 placeholder:text-zinc-500"
      />
    </div>
    <textarea
      rows={2}
      disabled={disabled}
      value={value.description}
      onChange={(e) => onChange((prev) => ({ ...prev, description: e.target.value }))}
      placeholder="Deskripsi acara (opsional)"
      className="w-full px-3 py-2 rounded-lg bg-[#181B22] border border-[#272B35] text-zinc-100 placeholder:text-zinc-500"
    />
    <label className="inline-flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer">
      <input
        type="checkbox"
        disabled={disabled}
        checked={value.extraGuestsAllowed}
        onChange={(e) => onChange((prev) => ({ ...prev, extraGuestsAllowed: e.target.checked }))}
      />
      <span>Izinkan peserta mengajak tamu tambahan (RSVP +1)</span>
    </label>
  </div>
);

const ListComposerFields: React.FC<{
  value: ListDraft;
  onChange: React.Dispatch<React.SetStateAction<ListDraft>>;
  disabled?: boolean;
}> = ({ value, onChange, disabled }) => (
  <div className="p-3.5 rounded-xl bg-[#16181F] border border-[#272B35] space-y-2.5 text-xs">
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
        <ListOrdered className="w-4 h-4 text-emerald-400 shrink-0" />
        <span>Menu List Interaktif WhatsApp</span>
      </div>
      <span className="px-1.5 py-0.5 rounded bg-[#181B22] border border-[#272B35] font-mono text-[10px] text-zinc-400">
        /api/sendList
      </span>
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      <input
        type="text"
        disabled={disabled}
        value={value.title}
        onChange={(e) => onChange((prev) => ({ ...prev, title: e.target.value }))}
        placeholder="Judul Menu"
        className="w-full px-3 py-2 rounded-lg bg-[#181B22] border border-[#272B35] text-zinc-100"
      />
      <input
        type="text"
        disabled={disabled}
        value={value.button}
        onChange={(e) => onChange((prev) => ({ ...prev, button: e.target.value }))}
        placeholder="Label Tombol (mis. Buka Menu)"
        className="w-full px-3 py-2 rounded-lg bg-[#181B22] border border-[#272B35] text-zinc-100"
      />
    </div>
    <input
      type="text"
      disabled={disabled}
      value={value.description}
      onChange={(e) => onChange((prev) => ({ ...prev, description: e.target.value }))}
      placeholder="Deskripsi pesan menu"
      className="w-full px-3 py-2 rounded-lg bg-[#181B22] border border-[#272B35] text-zinc-100"
    />
    <textarea
      rows={3}
      disabled={disabled}
      value={value.rowsRaw}
      onChange={(e) => onChange((prev) => ({ ...prev, rowsRaw: e.target.value }))}
      placeholder={'Baris opsi (1 item per baris)\nCek Jadwal\nHubungi Admin'}
      className="w-full px-3 py-2 rounded-lg bg-[#181B22] border border-[#272B35] text-zinc-100 font-mono"
    />
  </div>
);

interface LocationComposerFieldsProps {
  value: LocationDraft;
  onChange: React.Dispatch<React.SetStateAction<LocationDraft>>;
  disabled?: boolean;
  isLocating: boolean;
  onUseDeviceLocation: () => void;
  supportsVariables?: boolean;
}

const LocationComposerFields = React.memo<LocationComposerFieldsProps>(
  ({ value, onChange, disabled, isLocating, onUseDeviceLocation, supportsVariables }) => {
    const parsed = parseCoordinatePair(value);
    return (
      <div className="p-3.5 rounded-xl bg-[#16181F] border border-[#272B35] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
            <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Pin Lokasi GPS</span>
            <span className="px-1.5 py-0.5 rounded bg-[#181B22] border border-[#272B35] font-mono text-[10px] text-zinc-400">
              /api/sendLocation
            </span>
          </div>
          <button
            type="button"
            disabled={disabled || isLocating}
            onClick={onUseDeviceLocation}
            className="w-full sm:w-auto px-3 py-2 min-h-[40px] rounded-lg bg-emerald-950/60 hover:bg-[#1E222B] border border-emerald-700/60 text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
          >
            {isLocating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <LocateFixed className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>Gunakan Lokasi Perangkat</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-zinc-300 block">Latitude</label>
            <input
              type="text"
              inputMode="decimal"
              disabled={disabled}
              value={value.latitude}
              onChange={(e) => onChange((prev) => ({ ...prev, latitude: e.target.value }))}
              placeholder="-6.200000"
              className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 font-mono tabular-nums focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-zinc-300 block">Longitude</label>
            <input
              type="text"
              inputMode="decimal"
              disabled={disabled}
              value={value.longitude}
              onChange={(e) => onChange((prev) => ({ ...prev, longitude: e.target.value }))}
              placeholder="106.816666"
              className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 font-mono tabular-nums focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-zinc-300 block">
            Nama / Judul Lokasi (opsional)
          </label>
          <input
            type="text"
            disabled={disabled}
            value={value.title}
            onChange={(e) => onChange((prev) => ({ ...prev, title: e.target.value }))}
              placeholder={
                supportsVariables
                  ? 'Contoh: Lokasi Pertemuan {{kategori}}'
                  : 'Contoh: Kantor Utama / Ruang Meeting'
              }
            className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
          />
        </div>

        {parsed.valid && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-emerald-950/60 border border-emerald-700/60 text-[11px] text-emerald-300">
            <span className="font-mono tabular-nums">
              Koordinat valid: {parsed.lat.toFixed(6)}, {parsed.lng.toFixed(6)}
            </span>
            <a
              href={`https://maps.google.com/?q=${parsed.lat},${parsed.lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline font-semibold"
            >
              <span>Cek di Maps</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}
      </div>
    );
  }
);

interface PollComposerFieldsProps {
  value: PollDraft;
  onChange: React.Dispatch<React.SetStateAction<PollDraft>>;
  disabled?: boolean;
  supportsVariables?: boolean;
}

const PollComposerFields = React.memo<PollComposerFieldsProps>(
  ({ value, onChange, disabled, supportsVariables }) => {
    const canAddOption = value.options.length < MAX_POLL_OPTIONS;
    const canRemoveOption = value.options.length > MIN_POLL_OPTIONS;

    const handleOptionChange = (index: number, nextVal: string) => {
      onChange((prev) => ({
        ...prev,
        options: prev.options.map((opt, idx) => (idx === index ? nextVal : opt)),
      }));
    };

    const handleAddOption = () => {
      if (!canAddOption) return;
      onChange((prev) => ({
        ...prev,
        options: [...prev.options, ''],
      }));
    };

    const handleRemoveOption = (index: number) => {
      if (!canRemoveOption) return;
      onChange((prev) => ({
        ...prev,
        options: prev.options.filter((_, idx) => idx !== index),
      }));
    };

    return (
      <div className="p-3.5 rounded-xl bg-[#16181F] border border-[#272B35] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
            <BarChart3 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Polling Interaktif WhatsApp</span>
          </div>
          <span className="px-1.5 py-0.5 rounded bg-[#181B22] border border-[#272B35] font-mono text-[10px] text-zinc-400">
            /api/sendPoll
          </span>
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-zinc-300 block">Pertanyaan Polling</label>
          <input
            type="text"
            disabled={disabled}
            value={value.question}
            onChange={(e) => onChange((prev) => ({ ...prev, question: e.target.value }))}
            placeholder={
              supportsVariables
                ? 'Contoh: Halo {{nama}}, jadwal pertemuan mana yang sesuai?'
                : 'Contoh: Jadwal pertemuan mana yang paling sesuai?'
            }
            className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[11px] font-medium text-zinc-300 tabular-nums">
              Pilihan Jawaban ({value.options.length}/{MAX_POLL_OPTIONS})
            </label>
            <span className="text-[10px] text-zinc-400">Min. {MIN_POLL_OPTIONS} opsi</span>
          </div>

          <div className="space-y-2">
            {value.options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <span className="w-6 text-center text-[11px] font-mono text-zinc-400 shrink-0 tabular-nums">
                  {idx + 1}.
                </span>
                <input
                  type="text"
                  disabled={disabled}
                  value={opt}
                  onChange={(e) => handleOptionChange(idx, e.target.value)}
                  placeholder={`Pilihan jawaban ${idx + 1}`}
                  className="flex-1 min-w-0 px-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  disabled={disabled || !canRemoveOption}
                  onClick={() => handleRemoveOption(idx)}
                  className="p-2 min-h-[40px] min-w-[40px] rounded-lg bg-[#181B22] hover:bg-rose-950/80 border border-[#272B35] text-zinc-400 hover:text-rose-300 disabled:opacity-35 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                  title="Hapus pilihan ini"
                  aria-label={`Hapus pilihan ${idx + 1}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
            <button
              type="button"
              disabled={disabled || !canAddOption}
              onClick={handleAddOption}
              className="w-full sm:w-auto px-3 py-2 min-h-[40px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] disabled:opacity-50 text-xs font-medium text-emerald-300 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Pilihan ({value.options.length}/{MAX_POLL_OPTIONS})</span>
            </button>

            <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer min-h-[36px]">
              <input
                type="checkbox"
                disabled={disabled}
                checked={value.multipleAnswers}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, multipleAnswers: e.target.checked }))
                }
                className="accent-emerald-500 w-4 h-4 shrink-0"
              />
              <span>Izinkan Banyak Pilihan</span>
            </label>
          </div>
        </div>
      </div>
    );
  }
);

interface VcardComposerFieldsProps {
  value: VcardDraft;
  onChange: React.Dispatch<React.SetStateAction<VcardDraft>>;
  disabled?: boolean;
}

const VcardComposerFields = React.memo<VcardComposerFieldsProps>(
  ({ value, onChange, disabled }) => (
    <div className="p-3.5 rounded-xl bg-[#16181F] border border-[#272B35] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
          <Contact className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Kartu Kontak WhatsApp (vCard)</span>
        </div>
        <span className="px-1.5 py-0.5 rounded bg-[#181B22] border border-[#272B35] font-mono text-[10px] text-zinc-400">
          /api/sendContactVcard
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-zinc-300 block">Nama Lengkap</label>
          <input
            type="text"
            disabled={disabled}
            value={value.fullName}
            onChange={(e) => onChange((prev) => ({ ...prev, fullName: e.target.value }))}
            placeholder="Contoh: Admin Layanan Akademik"
            className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
          />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-zinc-300 block">Nomor WhatsApp</label>
          <input
            type="tel"
            disabled={disabled}
            value={value.phoneNumber}
            onChange={(e) => onChange((prev) => ({ ...prev, phoneNumber: e.target.value }))}
            placeholder="081234567890 atau +62812..."
            className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 font-mono focus:outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      <div className="space-y-1">
        <label className="text-[11px] font-medium text-zinc-300 block">
          Organisasi / Instansi (opsional)
        </label>
        <input
          type="text"
          disabled={disabled}
          value={value.organization}
          onChange={(e) => onChange((prev) => ({ ...prev, organization: e.target.value }))}
          placeholder="Contoh: GoWa Studio / Divisi Operasional"
          className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
        />
      </div>
    </div>
  )
);

interface BroadcastContactRowProps {
  contact: DynamicBlastContact;
  isBroadcasting: boolean;
  onToggleSelect: (id: string, checked: boolean) => void;
  onRemove: (id: string) => void;
}

function getContactStatusBadgeClass(status: DynamicBlastContact['status']): string {
  if (status === 'sent') return 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60';
  if (status === 'failed') return 'bg-rose-950/80 text-rose-300 border-rose-700/60';
  if (status === 'processing') return 'bg-amber-950/60 text-amber-300 border-amber-700/60';
  return 'bg-[#181B22] text-zinc-400 border-[#272B35]';
}

const BroadcastContactRow = React.memo<BroadcastContactRowProps>(
  ({ contact: c, isBroadcasting, onToggleSelect, onRemove }) => (
    <tr className="hover:bg-[#1E222B]">
      <td className="p-2.5">
        <input
          type="checkbox"
          checked={c.selected}
          onChange={(e) => onToggleSelect(c.id, e.target.checked)}
          className="accent-emerald-500 w-4 h-4"
        />
      </td>
      <td className="p-2.5 font-medium text-zinc-100 truncate max-w-[140px]">{c.name}</td>
      <td
        className="p-2.5 font-mono tabular-nums text-[11px] text-zinc-300 truncate max-w-[150px]"
        title={c.cleanPhone}
      >
        {c.phone || c.cleanPhone}
      </td>
      <td className="p-2.5 text-[11px] text-zinc-400 truncate max-w-[110px]">
        {c.category}
      </td>
      <td className="p-2.5">
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${getContactStatusBadgeClass(
            c.status
          )}`}
          title={c.error || undefined}
        >
          {c.status}
        </span>
      </td>
      <td className="p-2 text-right">
        <button
          type="button"
          disabled={isBroadcasting}
          onClick={() => onRemove(c.id)}
          className="p-1.5 rounded text-zinc-500 hover:text-rose-400 hover:bg-rose-950/80 disabled:opacity-40 cursor-pointer"
          title="Hapus target ini"
          aria-label={`Hapus ${c.name}`}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </td>
    </tr>
  )
);

const BroadcastContactCard = React.memo<BroadcastContactRowProps>(
  ({ contact: c, isBroadcasting, onToggleSelect, onRemove }) => (
    <div className="p-3 bg-[#16181F] hover:bg-[#1E222B] transition-colors flex items-start gap-2.5">
      <input
        type="checkbox"
        checked={c.selected}
        onChange={(e) => onToggleSelect(c.id, e.target.checked)}
        aria-label={`Pilih ${c.name}`}
        className="accent-emerald-500 w-4 h-4 mt-1 shrink-0"
      />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-semibold text-zinc-100 truncate">{c.name}</p>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border shrink-0 ${getContactStatusBadgeClass(
              c.status
            )}`}
            title={c.error || undefined}
          >
            {c.status}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="font-mono tabular-nums text-zinc-300 truncate max-w-full">
            {c.phone || c.cleanPhone}
          </span>
          {c.category && (
            <span className="px-1.5 py-0.5 rounded bg-[#181B22] border border-[#272B35] text-[10px] text-zinc-400 truncate max-w-[140px]">
              {c.category}
            </span>
          )}
        </div>
        {c.error && (
          <p className="text-[10px] text-rose-300 break-words leading-snug">{c.error}</p>
        )}
      </div>
      <button
        type="button"
        disabled={isBroadcasting}
        onClick={() => onRemove(c.id)}
        className="p-2 min-h-[38px] min-w-[38px] rounded-lg bg-[#181B22] hover:bg-rose-950/80 border border-[#272B35] text-zinc-400 hover:text-rose-300 disabled:opacity-40 flex items-center justify-center shrink-0 cursor-pointer"
        title="Hapus target ini"
        aria-label={`Hapus ${c.name}`}
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  )
);

function getDefaultScheduleInputValue(): string {
  const d = new Date(Date.now() + 10 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function formatCountdownLabel(scheduledAt: number, nowMs: number): string {
  const diffSec = Math.round((scheduledAt - nowMs) / 1000);
  if (diffSec <= 0) return 'Jatuh tempo sekarang';
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  if (days > 0) return `${days}h ${hours}j lagi`;
  if (hours > 0) return `${hours}j ${mins}m lagi`;
  if (mins > 0) return `${mins} menit lagi`;
  return `${diffSec} detik lagi`;
}

function hasSpintaxSyntax(text: string): boolean {
  return /\{[^{}]*\|[^{}]*\}/.test(text);
}

const JOB_STATUS_META: Record<
  WahaScheduledJob['status'],
  { label: string; badgeClass: string }
> = {
  pending: {
    label: 'Menunggu',
    badgeClass: 'bg-amber-950/60 text-amber-300 border-amber-700/60',
  },
  running: {
    label: 'Berjalan',
    badgeClass: 'bg-blue-950/60 text-blue-300 border-blue-700/60',
  },
  completed: {
    label: 'Selesai',
    badgeClass: 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60',
  },
  failed: {
    label: 'Gagal',
    badgeClass: 'bg-rose-950/80 text-rose-300 border-rose-700/60',
  },
  cancelled: {
    label: 'Dibatalkan',
    badgeClass: 'bg-[#181B22] text-zinc-400 border-[#272B35]',
  },
};

interface WahaMessagingPanelProps {
  mode: 'send' | 'broadcast';
  activeSession: string;
  sessionStatus?: string;
  serverOnline?: boolean;
  connectionState?: WahaPanelConnectionState;
  daemonAvailable?: boolean;
  notes: Note[];
  singleTargetPrefill?: string;
  broadcastTemplatePrefill?: { text: string; nonce: number } | null;
  broadcastContacts: DynamicBlastContact[];
  onUpdateBroadcastContacts: React.Dispatch<React.SetStateAction<DynamicBlastContact[]>>;
  scheduledJobs: WahaScheduledJob[];
  onScheduleJob: (
    job: Omit<WahaScheduledJob, 'id' | 'createdAt' | 'status' | 'sentCount' | 'failedCount'>
  ) => void;
  onRunScheduledJobNow: (jobId: string) => void;
  onCancelScheduledJob: (jobId: string) => void;
  onDeleteScheduledJob: (jobId: string) => void;
  onNavigateTab?: (tab: 'devices' | 'settings') => void;
  onRefreshLogs: () => void;
  onShowToast: (msg: string, type?: 'success' | 'info' | 'error') => void;
}

export const WahaMessagingPanel = React.memo<WahaMessagingPanelProps>(({
  mode,
  activeSession,
  sessionStatus,
  serverOnline,
  connectionState,
  daemonAvailable = false,
  notes,
  singleTargetPrefill,
  broadcastTemplatePrefill,
  broadcastContacts,
  onUpdateBroadcastContacts,
  scheduledJobs,
  onScheduleJob,
  onRunScheduledJobNow,
  onCancelScheduledJob,
  onDeleteScheduledJob,
  onNavigateTab,
  onRefreshLogs,
  onShowToast,
}) => {
  // === ALL HOOKS UNCONDITIONAL AT TOP ===

  // Single Send state
  const [singleKind, setSingleKind] = useState<WahaComposerKind>('text_media');
  const [singleTarget, setSingleTarget] = useState(singleTargetPrefill || '');
  const [singleText, setSingleText] = useState(
    '{Halo|Selamat {{sapaan}}} Kak, pesan ini dikirim melalui WhatsApp Gateway.'
  );
  const [singleMediaUrl, setSingleMediaUrl] = useState('');
  const [singleMediaFile, setSingleMediaFile] = useState<WahaBase64Media | null>(null);
  const [singleMediaType, setSingleMediaType] = useState<WahaMediaAttachmentType>('none');
  const [singleLocation, setSingleLocation] = useState<LocationDraft>(DEFAULT_LOCATION_DRAFT);
  const [singlePoll, setSinglePoll] = useState<PollDraft>(DEFAULT_POLL_DRAFT);
  const [singleVcard, setSingleVcard] = useState<VcardDraft>(DEFAULT_VCARD_DRAFT);
  const [singleEvent, setSingleEvent] = useState<EventDraft>(DEFAULT_EVENT_DRAFT);
  const [singleList, setSingleList] = useState<ListDraft>(DEFAULT_LIST_DRAFT);
  const [isLocatingSingle, setIsLocatingSingle] = useState(false);

  const [simulateTyping, setSimulateTyping] = useState(true);
  const [enableLinkPreview, setEnableLinkPreview] = useState(true);
  const [isCheckingNumber, setIsCheckingNumber] = useState(false);
  const [checkResult, setCheckResult] = useState<{
    checkedPhone: string;
    exists: boolean;
    chatId?: string;
  } | null>(null);
  const [isSendingSingle, setIsSendingSingle] = useState(false);
  const [lastSingleResponse, setLastSingleResponse] = useState<string>('');
  const [isResponseOpen, setIsResponseOpen] = useState(false);
  const [copiedResponse, setCopiedResponse] = useState(false);
  const [singleScheduleAt, setSingleScheduleAt] = useState<string>(() =>
    getDefaultScheduleInputValue()
  );
  const [isSingleScheduleOpen, setIsSingleScheduleOpen] = useState(false);
  const [previewSeed, setPreviewSeed] = useState(0);

  // Broadcast state
  const [broadcastKind, setBroadcastKind] = useState<WahaComposerKind>('text_media');
  const [broadcastTemplate, setBroadcastTemplate] = useState(
    () =>
      broadcastTemplatePrefill?.text ||
      '{Halo|Selamat {{sapaan}}} {{nama}},\n\nBerikut informasi terbaru untuk {{kategori}}.'
  );
  const lastAppliedBroadcastTemplateNonceRef = useRef<number | null>(
    broadcastTemplatePrefill?.text ? broadcastTemplatePrefill.nonce : null
  );
  const [broadcastMediaUrl, setBroadcastMediaUrl] = useState('');
  const [broadcastMediaFile, setBroadcastMediaFile] = useState<WahaBase64Media | null>(null);
  const [broadcastMediaType, setBroadcastMediaType] = useState<WahaMediaAttachmentType>('none');
  const [broadcastLocation, setBroadcastLocation] = useState<LocationDraft>(DEFAULT_LOCATION_DRAFT);
  const [broadcastPoll, setBroadcastPoll] = useState<PollDraft>(DEFAULT_POLL_DRAFT);
  const [broadcastVcard, setBroadcastVcard] = useState<VcardDraft>(DEFAULT_VCARD_DRAFT);
  const [broadcastEvent, setBroadcastEvent] = useState<EventDraft>(DEFAULT_EVENT_DRAFT);
  const [broadcastList, setBroadcastList] = useState<ListDraft>(DEFAULT_LIST_DRAFT);
  const [isQueuingDaemon, setIsQueuingDaemon] = useState(false);
  const [isLocatingBroadcast, setIsLocatingBroadcast] = useState(false);
  const [broadcastSimulateTyping, setBroadcastSimulateTyping] = useState(true);
  const [broadcastLinkPreview, setBroadcastLinkPreview] = useState(true);

  const [minDelaySec, setMinDelaySec] = useState(4);
  const [maxDelaySec, setMaxDelaySec] = useState(9);
  const [batchPauseEvery, setBatchPauseEvery] = useState(20);
  const [batchCooldownSec, setBatchCooldownSec] = useState(25);
  const [verifyBeforeSend, setVerifyBeforeSend] = useState(false);
  const [enableSpintax, setEnableSpintax] = useState(true);
  const [enableSalt, setEnableSalt] = useState(true);

  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [targetFilter, setTargetFilter] = useState('');
  const [isPasteModalOpen, setIsPasteModalOpen] = useState(false);
  const [rawPasteText, setRawPasteText] = useState('');
  const [isImportingWaha, setIsImportingWaha] = useState(false);

  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [broadcastProgress, setBroadcastProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const stopFlagRef = useRef(false);
  const pauseFlagRef = useRef(false);
  const singleTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const broadcastTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Broadcast Schedule UI state
  const [broadcastScheduleTitle, setBroadcastScheduleTitle] = useState('');
  const [broadcastScheduleAt, setBroadcastScheduleAt] = useState<string>(() =>
    getDefaultScheduleInputValue()
  );
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  // Group Participants Extractor modal state
  const [isGroupExtractOpen, setIsGroupExtractOpen] = useState(false);
  const [extractorGroups, setExtractorGroups] = useState<WahaGroup[]>([]);
  const [selectedGroupForExtract, setSelectedGroupForExtract] = useState<WahaGroup | null>(null);
  const [extractedParticipants, setExtractedParticipants] = useState<WahaGroupParticipant[]>([]);
  const [selectedParticipantIds, setSelectedParticipantIds] = useState<Set<string>>(new Set());
  const [isLoadingGroupsList, setIsLoadingGroupsList] = useState(false);
  const [isLoadingGroupMembers, setIsLoadingGroupMembers] = useState(false);

  // Shared Note Picker Drawer
  const [isNotePickerOpen, setIsNotePickerOpen] = useState(false);
  const [broadcastVisibleLimit, setBroadcastVisibleLimit] = useState(BROADCAST_PAGE_SIZE);
  const deferredTargetFilter = useDeferredValue(targetFilter);

  const isMountedRef = useRef(true);
  const broadcastContactsRef = useRef(broadcastContacts);
  broadcastContactsRef.current = broadcastContacts;
  const checkAbortRef = useRef<AbortController | null>(null);
  const singleSendAbortRef = useRef<AbortController | null>(null);
  const importAbortRef = useRef<AbortController | null>(null);
  const groupListAbortRef = useRef<AbortController | null>(null);
  const groupMembersAbortRef = useRef<AbortController | null>(null);
  const broadcastAbortRef = useRef<AbortController | null>(null);
  const copyResponseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stopFlagRef.current = true;
      pauseFlagRef.current = false;
      checkAbortRef.current?.abort();
      singleSendAbortRef.current?.abort();
      importAbortRef.current?.abort();
      groupListAbortRef.current?.abort();
      groupMembersAbortRef.current?.abort();
      broadcastAbortRef.current?.abort();
      if (copyResponseTimerRef.current !== null) {
        window.clearTimeout(copyResponseTimerRef.current);
        copyResponseTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    setBroadcastVisibleLimit(BROADCAST_PAGE_SIZE);
  }, [deferredTargetFilter]);

  useEffect(() => {
    if (mode !== 'broadcast') return;
    const currentTs = new Date(broadcastScheduleAt).getTime();
    if (Number.isNaN(currentTs) || currentTs < Date.now() + 60000) {
      setBroadcastScheduleAt(getDefaultScheduleInputValue());
    }
  }, [mode, broadcastScheduleAt]);

  useEffect(() => {
    if (singleTargetPrefill) {
      setSingleTarget(singleTargetPrefill);
      setCheckResult(null);
    }
  }, [singleTargetPrefill]);

  useEffect(() => {
    if (
      broadcastTemplatePrefill?.text &&
      lastAppliedBroadcastTemplateNonceRef.current !== broadcastTemplatePrefill.nonce
    ) {
      lastAppliedBroadcastTemplateNonceRef.current = broadcastTemplatePrefill.nonce;
      setBroadcastTemplate(broadcastTemplatePrefill.text);
      setBroadcastKind('text_media');
    }
  }, [broadcastTemplatePrefill]);

  useEffect(() => {
    const hasPending = scheduledJobs.some(
      (j) => j.status === 'pending' || j.status === 'running'
    );
    if (!hasPending) return;
    const timer = window.setInterval(() => setNowTick(Date.now()), 10000);
    return () => window.clearInterval(timer);
  }, [scheduledJobs]);

  const detectedVariables = useMemo(
    () => extractVariablesFromTemplate(broadcastTemplate),
    [broadcastTemplate]
  );

  const availableVariableChips = useMemo(() => {
    const base = ['nama', 'nomor', 'kategori', 'sapaan', 'tanggal'];
    const merged = new Set<string>(base);
    detectedVariables.forEach((v) => merged.add(v));
    const sampleContact = broadcastContacts[0];
    if (sampleContact?.variables) {
      Object.keys(sampleContact.variables).forEach((k) => merged.add(k));
    }
    return Array.from(merged).slice(0, 10);
  }, [detectedVariables, broadcastContacts]);

  const singleRenderedPreview = useMemo(() => {
    void previewSeed;
    const textPreview = buildProtectedWhatsAppMessage(
      singleText,
      { nama: singleTarget.trim() || 'Pelanggan' },
      { enableSpintax: true, enableZeroWidthSalt: false }
    );
    return buildRichPreviewText(
      singleKind,
      textPreview,
      singleMediaType,
      singleMediaFile,
      singleMediaUrl,
      singleLocation,
      singlePoll,
      singleVcard,
      singleEvent,
      singleList
    );
  }, [
    singleKind,
    singleText,
    singleTarget,
    singleMediaType,
    singleMediaFile,
    singleMediaUrl,
    singleLocation,
    singlePoll,
    singleVcard,
    singleEvent,
    singleList,
    previewSeed,
  ]);

  const firstBroadcastTarget = useMemo(
    () => broadcastContacts.find((c) => c.selected) || broadcastContacts[0] || null,
    [broadcastContacts]
  );

  const broadcastRenderedPreview = useMemo(() => {
    void previewSeed;
    const sampleVars = firstBroadcastTarget?.variables || {
      nama: 'Budi Santoso',
      nomor: '081234567890',
      kategori: 'Pelanggan',
    };
    const textPreview = buildProtectedWhatsAppMessage(broadcastTemplate, sampleVars, {
      enableSpintax,
      enableZeroWidthSalt: false,
    });
    const renderedLoc: LocationDraft =
      broadcastKind === 'location'
        ? {
            ...broadcastLocation,
            title: broadcastLocation.title
              ? buildProtectedWhatsAppMessage(broadcastLocation.title, sampleVars, {
                  enableSpintax,
                  enableZeroWidthSalt: false,
                })
              : '',
          }
        : broadcastLocation;
    const renderedPoll: PollDraft =
      broadcastKind === 'poll'
        ? {
            ...broadcastPoll,
            question: broadcastPoll.question
              ? buildProtectedWhatsAppMessage(broadcastPoll.question, sampleVars, {
                  enableSpintax,
                  enableZeroWidthSalt: false,
                })
              : '',
          }
        : broadcastPoll;

    return buildRichPreviewText(
      broadcastKind,
      textPreview,
      broadcastMediaType,
      broadcastMediaFile,
      broadcastMediaUrl,
      renderedLoc,
      renderedPoll,
      broadcastVcard,
      broadcastEvent,
      broadcastList
    );
  }, [
    broadcastKind,
    broadcastTemplate,
    broadcastMediaType,
    broadcastMediaFile,
    broadcastMediaUrl,
    broadcastLocation,
    broadcastPoll,
    broadcastVcard,
    broadcastEvent,
    broadcastList,
    firstBroadcastTarget,
    enableSpintax,
    previewSeed,
  ]);

  const filteredBroadcastContacts = useMemo(() => {
    const q = deferredTargetFilter.trim().toLowerCase();
    if (!q) return broadcastContacts;
    return broadcastContacts.filter((c) =>
      `${c.name} ${c.phone} ${c.cleanPhone} ${c.category || ''} ${c.status}`
        .toLowerCase()
        .includes(q)
    );
  }, [broadcastContacts, deferredTargetFilter]);

  const visibleBroadcastContacts = useMemo(
    () => filteredBroadcastContacts.slice(0, broadcastVisibleLimit),
    [filteredBroadcastContacts, broadcastVisibleLimit]
  );

  const handleToggleContactSelect = useCallback(
    (id: string, checked: boolean) => {
      onUpdateBroadcastContacts((prev) =>
        prev.map((x) => (x.id === id ? { ...x, selected: checked } : x))
      );
    },
    [onUpdateBroadcastContacts]
  );

  const handleRemoveContact = useCallback(
    (id: string) => {
      onUpdateBroadcastContacts((prev) => prev.filter((x) => x.id !== id));
    },
    [onUpdateBroadcastContacts]
  );

  const resolvedSingleChatId = useMemo(() => {
    const raw = singleTarget.trim();
    if (!raw) return '';
    return formatWahaChatId(raw);
  }, [singleTarget]);

  // === HANDLERS ===

  const handleFetchDeviceLocation = useCallback(
    (target: 'single' | 'broadcast') => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        onShowToast('Browser ini tidak mendukung Geolocation GPS.', 'error');
        return;
      }

      const setBusy = target === 'single' ? setIsLocatingSingle : setIsLocatingBroadcast;
      const setLoc = target === 'single' ? setSingleLocation : setBroadcastLocation;
      setBusy(true);

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (!isMountedRef.current) return;
          const lat = pos.coords.latitude.toFixed(6);
          const lng = pos.coords.longitude.toFixed(6);
          setLoc((prev) => ({
            ...prev,
            latitude: lat,
            longitude: lng,
            title: prev.title || 'Lokasi Perangkat Saat Ini',
          }));
          setBusy(false);
          onShowToast(`Lokasi perangkat berhasil diambil (${lat}, ${lng}).`, 'success');
        },
        (err) => {
          if (!isMountedRef.current) return;
          setBusy(false);
          const msg =
            err.code === err.PERMISSION_DENIED
              ? 'Izin lokasi GPS ditolak browser. Aktifkan izin lokasi atau isi koordinat manual.'
              : err.code === err.TIMEOUT
              ? 'Waktu pencarian lokasi GPS habis. Coba lagi atau isi koordinat manual.'
              : 'Tidak dapat memperoleh lokasi GPS perangkat saat ini.';
          onShowToast(msg, 'error');
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
      );
    },
    [onShowToast]
  );

  const insertSnippetIntoEditor = (target: 'single' | 'broadcast', snippet: string) => {
    const el = target === 'single' ? singleTextareaRef.current : broadcastTextareaRef.current;
    const current = target === 'single' ? singleText : broadcastTemplate;
    const setter = target === 'single' ? setSingleText : setBroadcastTemplate;

    if (!el) {
      setter(current ? `${current}${current.endsWith(' ') ? '' : ' '}${snippet}` : snippet);
      return;
    }

    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const next = current.slice(0, start) + snippet + current.slice(end);
    setter(next);

    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + snippet.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const handleCheckSingleNumber = async () => {
    if (!singleTarget.trim()) return;
    checkAbortRef.current?.abort();
    const controller = new AbortController();
    checkAbortRef.current = controller;

    setIsCheckingNumber(true);
    setCheckResult(null);
    try {
      const res = await checkWahaNumberExists(
        singleTarget,
        activeSession,
        undefined,
        controller.signal
      );
      if (controller.signal.aborted || !isMountedRef.current) return;
      setCheckResult({
        checkedPhone: res.cleanPhone,
        exists: res.numberExists,
        chatId: res.chatId,
      });
      onShowToast(
        res.numberExists
          ? `Nomor ${res.cleanPhone} terdaftar aktif di WhatsApp.`
          : `Nomor ${res.cleanPhone} tidak terdaftar di WhatsApp.`,
        res.numberExists ? 'success' : 'error'
      );
    } catch (err: any) {
      if (isWahaAbortError(err) || controller.signal.aborted || !isMountedRef.current) return;
      onShowToast(err?.message || 'Gagal memeriksa nomor di WAHA', 'error');
    } finally {
      if (checkAbortRef.current === controller) {
        checkAbortRef.current = null;
        if (isMountedRef.current) setIsCheckingNumber(false);
      }
    }
  };

  const simulateBriefTyping = async (
    target: string,
    shouldType: boolean,
    signal: AbortSignal
  ): Promise<boolean> => {
    if (!shouldType) return true;
    const chatId = formatWahaChatId(target);
    try {
      await sendWahaTyping(activeSession, chatId, true);
      const completed = await sleepAbortable(650, signal);
      void sendWahaTyping(activeSession, chatId, false);
      return completed;
    } catch {
      return !signal.aborted;
    }
  };

  const handleSendSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetTrimmed = singleTarget.trim();
    if (!targetTrimmed) {
      onShowToast('Isi nomor WA atau Chat ID tujuan terlebih dahulu.', 'error');
      return;
    }

    if (singleKind === 'text_media') {
      const hasAttachment = singleMediaType !== 'none' && Boolean(singleMediaUrl.trim() || singleMediaFile);
      if (!singleText.trim() && !hasAttachment) {
        onShowToast('Pesan, URL lampiran, atau upload file tidak boleh kosong.', 'error');
        return;
      }
    } else if (singleKind === 'location') {
      const locCheck = parseCoordinatePair(singleLocation);
      if (!locCheck.valid) {
        onShowToast(locCheck.error || 'Koordinat lokasi tidak valid.', 'error');
        return;
      }
    } else if (singleKind === 'poll') {
      const pollCheck = validatePollDraft(singlePoll);
      if (!pollCheck.valid) {
        onShowToast(pollCheck.error || 'Isian polling belum lengkap.', 'error');
        return;
      }
    } else if (singleKind === 'vcard') {
      const vcCheck = validateVcardDraft(singleVcard);
      if (!vcCheck.valid) {
        onShowToast(vcCheck.error || 'Isian kartu kontak belum lengkap.', 'error');
        return;
      }
    } else if (singleKind === 'event') {
      const evCheck = validateEventDraft(singleEvent);
      if (!evCheck.valid) {
        onShowToast(evCheck.error || 'Judul Event belum diisi.', 'error');
        return;
      }
    } else if (singleKind === 'list') {
      const lsCheck = validateListDraft(singleList);
      if (!lsCheck.valid) {
        onShowToast(lsCheck.error || 'Isian menu list belum lengkap.', 'error');
        return;
      }
    }

    singleSendAbortRef.current?.abort();
    const controller = new AbortController();
    singleSendAbortRef.current = controller;

    setIsSendingSingle(true);
    setLastSingleResponse('');
    try {
      let result: WahaSendResult;

      if (singleKind === 'text_media') {
        const finalMsg = buildProtectedWhatsAppMessage(
          singleText,
          { nama: targetTrimmed },
          { enableSpintax: true, enableZeroWidthSalt: false }
        );
        const allowMedia = singleMediaType !== 'none';
        result = await sendWahaMessage(
          {
            session: activeSession,
            target: targetTrimmed,
            text: finalMsg,
            mediaUrl:
              allowMedia && !singleMediaFile && singleMediaUrl.trim()
                ? singleMediaUrl.trim()
                : undefined,
            mediaFile: allowMedia ? singleMediaFile || undefined : undefined,
            mediaType: resolveWahaSendMediaType(singleMediaType),
            linkPreview: enableLinkPreview,
            simulateTyping,
          },
          undefined,
          controller.signal
        );
      } else if (singleKind === 'location') {
        const loc = parseCoordinatePair(singleLocation);
        const typedOk = await simulateBriefTyping(targetTrimmed, simulateTyping, controller.signal);
        if (!typedOk) return;
        result = await sendWahaLocation(
          {
            session: activeSession,
            phone: targetTrimmed,
            latitude: loc.lat,
            longitude: loc.lng,
            title: singleLocation.title.trim() || undefined,
          },
          undefined,
          controller.signal
        );
      } else if (singleKind === 'poll') {
        const poll = validatePollDraft(singlePoll);
        const typedOk = await simulateBriefTyping(targetTrimmed, simulateTyping, controller.signal);
        if (!typedOk) return;
        result = await sendWahaPoll(
          {
            session: activeSession,
            phone: targetTrimmed,
            name: poll.cleanQuestion,
            options: poll.cleanOptions,
            multipleAnswers: singlePoll.multipleAnswers,
          },
          undefined,
          controller.signal
        );
      } else if (singleKind === 'event') {
        const ev = validateEventDraft(singleEvent);
        const typedOk = await simulateBriefTyping(targetTrimmed, simulateTyping, controller.signal);
        if (!typedOk) return;
        result = await sendWahaEventMessage(
          {
            session: activeSession,
            to: targetTrimmed,
            event: {
              name: singleEvent.name.trim(),
              description: singleEvent.description.trim() || undefined,
              startTime: ev.startTimeUnix,
              location: singleEvent.locationName.trim()
                ? { name: singleEvent.locationName.trim() }
                : undefined,
              extraGuestsAllowed: singleEvent.extraGuestsAllowed,
            },
          },
          undefined,
          controller.signal
        );
      } else if (singleKind === 'list') {
        const ls = validateListDraft(singleList);
        const typedOk = await simulateBriefTyping(targetTrimmed, simulateTyping, controller.signal);
        if (!typedOk) return;
        result = await sendWahaListMessage(
          {
            session: activeSession,
            to: targetTrimmed,
            message: {
              title: singleList.title.trim(),
              description: singleList.description.trim(),
              footer: singleList.footer.trim() || undefined,
              button: singleList.button.trim(),
              sections: [{ title: singleList.title.trim(), rows: ls.rows }],
            },
          },
          undefined,
          controller.signal
        );
      } else {
        const vc = validateVcardDraft(singleVcard);
        const typedOk = await simulateBriefTyping(targetTrimmed, simulateTyping, controller.signal);
        if (!typedOk) return;
        result = await sendWahaContactVcard(
          {
            session: activeSession,
            phone: targetTrimmed,
            contacts: [
              {
                fullName: vc.fullName,
                phoneNumber: vc.phoneNumber,
                organization: vc.organization || undefined,
              },
            ],
          },
          undefined,
          controller.signal
        );
      }

      if (controller.signal.aborted || !isMountedRef.current) return;

      onRefreshLogs();
      setLastSingleResponse(JSON.stringify(result.raw || result, null, 2));
      setIsResponseOpen(true);

      if (result.success) {
        const kindLabel =
          singleKind === 'location'
            ? 'Lokasi GPS'
            : singleKind === 'poll'
            ? 'Polling'
            : singleKind === 'vcard'
            ? 'Kartu Kontak'
            : singleKind === 'event'
            ? 'Calendar Event'
            : singleKind === 'list'
            ? 'Menu List'
            : 'Pesan';
        onShowToast(`${kindLabel} terkirim ke ${result.chatId}.`, 'success');
      } else {
        onShowToast(result.error || 'Gagal mengirim pesan via WAHA', 'error');
      }
    } finally {
      if (singleSendAbortRef.current === controller) {
        singleSendAbortRef.current = null;
        if (isMountedRef.current) setIsSendingSingle(false);
      }
    }
  };

  const handleScheduleSingle = () => {
    if (singleKind !== 'text_media') {
      onShowToast(
        'Penjadwalan mendukung tipe Pesan & Media (Teks, Gambar, Dokumen, Video, Voice Note).',
        'info'
      );
      return;
    }
    if (!singleTarget.trim()) {
      onShowToast('Isi nomor WA atau Chat ID tujuan sebelum menjadwalkan.', 'error');
      return;
    }
    const allowMedia = singleMediaType !== 'none';
    if (!singleText.trim() && !(allowMedia && (singleMediaUrl.trim() || singleMediaFile))) {
      onShowToast('Pesan atau lampiran tidak boleh kosong.', 'error');
      return;
    }
    const ts = new Date(singleScheduleAt).getTime();
    if (Number.isNaN(ts) || ts < Date.now() - 30000) {
      onShowToast('Pilih tanggal dan jam jadwal yang valid di masa depan.', 'error');
      return;
    }
    if (allowMedia && singleMediaFile?.sizeBytes && singleMediaFile.sizeBytes > SCHEDULE_MEDIA_WARN_BYTES) {
      onShowToast(
        'Lampiran file >350 KB tidak bisa disimpan di jadwal browser. Gunakan URL media publik atau file lebih kecil.',
        'error'
      );
      return;
    }

    onScheduleJob({
      kind: 'single',
      session: activeSession,
      title: `Kirim ke ${singleTarget.trim()}`,
      scheduledAt: ts,
      targets: [
        {
          id: `single-${Date.now()}`,
          name: singleTarget.trim(),
          target: singleTarget.trim(),
        },
      ],
      messageTemplate: singleText,
      mediaUrl:
        allowMedia && !singleMediaFile && singleMediaUrl.trim()
          ? singleMediaUrl.trim()
          : undefined,
      mediaFile: allowMedia ? singleMediaFile || undefined : undefined,
      mediaType: resolveWahaSendMediaType(singleMediaType),
      enableSpintax: true,
      enableSalt: false,
      simulateTyping,
      minDelaySec: 3,
      maxDelaySec: 5,
    });
    setSingleScheduleAt(getDefaultScheduleInputValue());
    setIsSingleScheduleOpen(false);
  };

  const handleAddManualContact = () => {
    const trimmed = manualPhone.trim();
    const normalizedManual = trimmed.replace(
      /@(G\.US|C\.US|LID|NEWSLETTER|S\.WHATSAPP\.NET)$/i,
      (m) => m.toLowerCase()
    );
    const resolved = normalizedManual.includes('@')
      ? resolveWahaContactTarget(normalizedManual, normalizedManual)
      : {
          target: cleanWhatsAppNumber(normalizedManual),
          display: cleanWhatsAppNumber(normalizedManual),
        };
    if (!resolved.target || (!normalizedManual.includes('@') && resolved.target.length < 8)) {
      onShowToast('Nomor WhatsApp atau Chat ID tidak valid.', 'error');
      return;
    }
    const name = manualName.trim() || `Kontak ${resolved.display.slice(-4)}`;
    const newEntry: DynamicBlastContact = {
      id: `cnt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      phone: resolved.display,
      cleanPhone: resolved.target,
      category: 'Manual',
      variables: { nama: name, nomor: resolved.display, kategori: 'Manual' },
      selected: true,
      status: 'pending',
    };
    onUpdateBroadcastContacts((prev) => [newEntry, ...prev]);
    setManualName('');
    setManualPhone('');
  };

  const handleProcessPaste = () => {
    const parsed = parseDelimitedContacts(rawPasteText);
    if (parsed.contacts.length === 0) {
      onShowToast('Tidak ada baris kontak valid ditemukan.', 'error');
      return;
    }
    onUpdateBroadcastContacts((prev) => [...prev, ...parsed.contacts]);
    setRawPasteText('');
    setIsPasteModalOpen(false);
    onShowToast(`${parsed.contacts.length} kontak berhasil diimpor.`, 'success');
  };

  const handleImportFromWaha = async (kind: 'contacts' | 'groups') => {
    importAbortRef.current?.abort();
    const controller = new AbortController();
    importAbortRef.current = controller;

    setIsImportingWaha(true);
    try {
      if (kind === 'contacts') {
        const list = await getWahaContacts(activeSession, 150, 0, undefined, controller.signal);
        if (controller.signal.aborted || !isMountedRef.current) return;
        const mapped: DynamicBlastContact[] = list
          .filter((c) => !c.isGroup && !c.isMe)
          .map((c): DynamicBlastContact => {
            const { target, display } = resolveWahaContactTarget(c.id, c.number);
            const name = c.name || c.pushname || c.shortName || display;
            return {
              id: `waha-${c.id}`,
              name,
              phone: display,
              cleanPhone: target,
              category: 'Kontak WA',
              variables: { nama: name, nomor: display, kategori: 'Kontak WA' },
              selected: false,
              status: 'pending',
            };
          })
          .filter((item) => Boolean(item.cleanPhone));

        if (mapped.length === 0) {
          onShowToast('Kontak WAHA kosong atau perangkat belum berstatus WORKING.', 'info');
          return;
        }
        const existingBefore = new Set(broadcastContactsRef.current.map((x) => x.cleanPhone));
        const newlyAdded = mapped.filter((m) => !existingBefore.has(m.cleanPhone)).length;
        onUpdateBroadcastContacts((prev) => {
          const existingIds = new Set(prev.map((x) => x.cleanPhone));
          const unique = mapped.filter((m) => !existingIds.has(m.cleanPhone));
          return unique.length > 0 ? [...prev, ...unique] : prev;
        });
        onShowToast(
          newlyAdded > 0
            ? `${newlyAdded} kontak baru dimuat. Centang target yang ingin dikirim.`
            : `Semua ${mapped.length} kontak sudah ada di daftar target.`,
          'success'
        );
      } else {
        const groups = await getWahaGroups(activeSession, undefined, controller.signal);
        if (controller.signal.aborted || !isMountedRef.current) return;
        const mapped: DynamicBlastContact[] = groups.map((g) => {
          const name = g.subject || g.name || g.id;
          return {
            id: `grp-${g.id}`,
            name: `[Grup] ${name}`,
            phone: g.id,
            cleanPhone: g.id,
            category: 'Grup WA',
            variables: { nama: name, nomor: g.id, kategori: 'Grup WA' },
            selected: false,
            status: 'pending',
          };
        });
        const existingBefore = new Set(broadcastContactsRef.current.map((x) => x.cleanPhone));
        const newlyAdded = mapped.filter((m) => !existingBefore.has(m.cleanPhone)).length;
        onUpdateBroadcastContacts((prev) => {
          const existingIds = new Set(prev.map((x) => x.cleanPhone));
          const unique = mapped.filter((m) => !existingIds.has(m.cleanPhone));
          return unique.length > 0 ? [...prev, ...unique] : prev;
        });
        onShowToast(
          newlyAdded > 0
            ? `${newlyAdded} Grup WA baru dimuat ke daftar target.`
            : `Semua ${mapped.length} Grup WA sudah ada di daftar target.`,
          'success'
        );
      }
    } catch (err: any) {
      if (isWahaAbortError(err) || controller.signal.aborted || !isMountedRef.current) return;
      onShowToast(err?.message || 'Gagal mengambil data dari WAHA', 'error');
    } finally {
      if (importAbortRef.current === controller) {
        importAbortRef.current = null;
        if (isMountedRef.current) setIsImportingWaha(false);
      }
    }
  };

  const handleOpenGroupExtractor = async () => {
    groupListAbortRef.current?.abort();
    const controller = new AbortController();
    groupListAbortRef.current = controller;

    setIsGroupExtractOpen(true);
    setSelectedGroupForExtract(null);
    setExtractedParticipants([]);
    setSelectedParticipantIds(new Set());
    setIsLoadingGroupsList(true);
    try {
      const list = await getWahaGroups(activeSession, undefined, controller.signal);
      if (controller.signal.aborted || !isMountedRef.current) return;
      setExtractorGroups(list);
    } catch (err: any) {
      if (isWahaAbortError(err) || controller.signal.aborted || !isMountedRef.current) return;
      onShowToast(err?.message || 'Gagal memuat daftar grup WAHA', 'error');
    } finally {
      if (groupListAbortRef.current === controller) {
        groupListAbortRef.current = null;
        if (isMountedRef.current) setIsLoadingGroupsList(false);
      }
    }
  };

  const handleInspectGroupMembers = async (group: WahaGroup) => {
    groupMembersAbortRef.current?.abort();
    const controller = new AbortController();
    groupMembersAbortRef.current = controller;

    setSelectedGroupForExtract(group);
    setExtractedParticipants([]);
    setSelectedParticipantIds(new Set());
    setIsLoadingGroupMembers(true);
    try {
      const details = await getWahaGroupDetails(group.id, activeSession, undefined, controller.signal);
      if (controller.signal.aborted || !isMountedRef.current) return;
      const participants = extractWahaGroupParticipants(details);
      setExtractedParticipants(participants);
      setSelectedParticipantIds(new Set(participants.map((p) => p.id)));
      if (participants.length === 0) {
        onShowToast('Daftar anggota grup kosong atau tidak tersedia pada driver ini.', 'info');
      }
    } catch (err: any) {
      if (isWahaAbortError(err) || controller.signal.aborted || !isMountedRef.current) return;
      onShowToast(err?.message || 'Gagal menarik anggota grup', 'error');
    } finally {
      if (groupMembersAbortRef.current === controller) {
        groupMembersAbortRef.current = null;
        if (isMountedRef.current) setIsLoadingGroupMembers(false);
      }
    }
  };

  const handleCommitExtractedMembers = () => {
    if (!selectedGroupForExtract) return;
    const chosen = extractedParticipants.filter((p) => selectedParticipantIds.has(p.id));
    if (chosen.length === 0) {
      onShowToast('Pilih minimal 1 anggota grup untuk ditambahkan.', 'error');
      return;
    }
    const groupTitle = selectedGroupForExtract.subject || selectedGroupForExtract.name || 'Grup WA';
    const mapped: DynamicBlastContact[] = chosen.map((p) => ({
      id: `member-${selectedGroupForExtract.id}-${p.id}`,
      name: `${p.displayPhone} (${p.role === 'member' ? 'Anggota' : p.role})`,
      phone: p.displayPhone,
      cleanPhone: p.target,
      category: `Anggota: ${groupTitle}`,
      variables: {
        nama: p.displayPhone,
        nomor: p.displayPhone,
        kategori: groupTitle,
        peran: p.role,
      },
      selected: true,
      status: 'pending',
    }));

    const existingCurrent = new Set(broadcastContactsRef.current.map((x) => x.cleanPhone));
    const addedCount = mapped.filter((m) => !existingCurrent.has(m.cleanPhone)).length;
    onUpdateBroadcastContacts((prev) => {
      const existing = new Set(prev.map((x) => x.cleanPhone));
      const fresh = mapped.filter((m) => !existing.has(m.cleanPhone));
      return fresh.length > 0 ? [...prev, ...fresh] : prev;
    });
    setIsGroupExtractOpen(false);
    onShowToast(
      `${addedCount} anggota unik dari "${groupTitle}" ditambahkan ke antrean broadcast.`,
      'success'
    );
  };

  const validateBroadcastPayload = (): boolean => {
    if (broadcastKind === 'text_media') {
      const allowMedia = broadcastMediaType !== 'none';
      if (!broadcastTemplate.trim() && !(allowMedia && (broadcastMediaUrl.trim() || broadcastMediaFile))) {
        onShowToast('Template pesan atau lampiran media tidak boleh kosong.', 'error');
        return false;
      }
      return true;
    }
    if (broadcastKind === 'location') {
      const loc = parseCoordinatePair(broadcastLocation);
      if (!loc.valid) {
        onShowToast(loc.error || 'Koordinat lokasi broadcast tidak valid.', 'error');
        return false;
      }
      return true;
    }
    if (broadcastKind === 'poll') {
      const poll = validatePollDraft(broadcastPoll);
      if (!poll.valid) {
        onShowToast(poll.error || 'Isian polling broadcast belum lengkap.', 'error');
        return false;
      }
      return true;
    }
    if (broadcastKind === 'event') {
      const ev = validateEventDraft(broadcastEvent);
      if (!ev.valid) {
        onShowToast(ev.error || 'Judul Event belum lengkap.', 'error');
        return false;
      }
      return true;
    }
    if (broadcastKind === 'list') {
      const ls = validateListDraft(broadcastList);
      if (!ls.valid) {
        onShowToast(ls.error || 'Isian menu list belum lengkap.', 'error');
        return false;
      }
      return true;
    }
    const vc = validateVcardDraft(broadcastVcard);
    if (!vc.valid) {
      onShowToast(vc.error || 'Isian kartu kontak broadcast belum lengkap.', 'error');
      return false;
    }
    return true;
  };

  const handleQueueDaemonBroadcast = async () => {
    if (!validateBroadcastPayload()) return;
    const queue = broadcastContacts.filter((c) => c.selected);
    if (queue.length === 0) {
      onShowToast('Pilih minimal 1 kontak tujuan untuk antrean Daemon 24/7.', 'error');
      return;
    }
    setIsQueuingDaemon(true);
    try {
      const messageType =
        broadcastKind === 'text_media'
          ? broadcastMediaType === 'none'
            ? 'text'
            : broadcastMediaType === 'auto'
            ? 'file'
            : broadcastMediaType
          : broadcastKind;
      const ev = broadcastKind === 'event' ? validateEventDraft(broadcastEvent) : null;
      const ls = broadcastKind === 'list' ? validateListDraft(broadcastList) : null;
      const loc = broadcastKind === 'location' ? parseCoordinatePair(broadcastLocation) : null;
      const pl = broadcastKind === 'poll' ? validatePollDraft(broadcastPoll) : null;
      const vc = broadcastKind === 'vcard' ? validateVcardDraft(broadcastVcard) : null;

      await createServerBroadcast({
        title: broadcastScheduleTitle.trim() || `Broadcast ${queue.length} Kontak (${broadcastKind})`,
        session: activeSession,
        messageType,
        template: broadcastTemplate,
        mediaUrl: broadcastMediaUrl.trim() || undefined,
        location: loc?.valid
          ? { latitude: loc.lat, longitude: loc.lng, title: broadcastLocation.title }
          : undefined,
        poll: pl?.valid
          ? {
              name: pl.cleanQuestion,
              options: pl.cleanOptions,
              multipleAnswers: broadcastPoll.multipleAnswers,
            }
          : undefined,
        vcard: vc?.valid
          ? {
              fullName: vc.fullName,
              phoneNumber: vc.phoneNumber,
              organization: vc.organization,
            }
          : undefined,
        eventPayload: ev?.valid
          ? {
              name: broadcastEvent.name.trim(),
              description: broadcastEvent.description.trim() || undefined,
              startTime: ev.startTimeUnix,
              locationName: broadcastEvent.locationName.trim() || undefined,
              extraGuestsAllowed: broadcastEvent.extraGuestsAllowed,
            }
          : undefined,
        listPayload: ls?.valid
          ? {
              title: broadcastList.title.trim(),
              description: broadcastList.description.trim(),
              footer: broadcastList.footer.trim() || undefined,
              button: broadcastList.button.trim(),
              sections: [{ title: broadcastList.title.trim(), rows: ls.rows }],
            }
          : undefined,
        recipients: queue.map((c) => ({
          target: c.cleanPhone,
          name: c.name,
          variables: c.variables,
        })),
        delayMinMs: Math.max(1000, minDelaySec * 1000),
        delayMaxMs: Math.max(1500, maxDelaySec * 1000),
        batchBreakEvery: batchPauseEvery,
        batchBreakMs: Math.max(5000, batchCooldownSec * 1000),
      });
      onShowToast(
        `${queue.length} target diantrekan ke Desktop Daemon 24/7 (proteksi Timelock 463 aktif)!`,
        'success'
      );
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal mengantrekan ke Desktop Daemon.', 'error');
    } finally {
      setIsQueuingDaemon(false);
    }
  };

  const runBroadcastQueue = async (queue: DynamicBlastContact[], label: string) => {
    if (queue.length === 0) return;

    broadcastAbortRef.current?.abort();
    const controller = new AbortController();
    broadcastAbortRef.current = controller;

    stopFlagRef.current = false;
    pauseFlagRef.current = false;
    setIsBroadcasting(true);
    setIsPaused(false);
    setBroadcastProgress({ done: 0, total: queue.length });

    const activeKind = broadcastKind;
    const allowMedia = broadcastMediaType !== 'none';
    const parsedLoc = activeKind === 'location' ? parseCoordinatePair(broadcastLocation) : null;
    const parsedPoll = activeKind === 'poll' ? validatePollDraft(broadcastPoll) : null;
    const parsedVcard = activeKind === 'vcard' ? validateVcardDraft(broadcastVcard) : null;
    const parsedEvent = activeKind === 'event' ? validateEventDraft(broadcastEvent) : null;
    const parsedList = activeKind === 'list' ? validateListDraft(broadcastList) : null;

    let sentInBatch = 0;

    try {
      for (let i = 0; i < queue.length; i++) {
        if (stopFlagRef.current || controller.signal.aborted || !isMountedRef.current) break;

        while (pauseFlagRef.current && !stopFlagRef.current && !controller.signal.aborted) {
          const slept = await sleepAbortable(400, controller.signal);
          if (!slept) break;
        }
        if (stopFlagRef.current || controller.signal.aborted || !isMountedRef.current) break;

        const contact = queue[i];
        onUpdateBroadcastContacts((prev) =>
          prev.map((c) =>
            c.id === contact.id ? { ...c, status: 'processing', error: undefined } : c
          )
        );

        if (
          verifyBeforeSend &&
          !/@(g\.us|lid|newsletter)$/i.test(contact.cleanPhone)
        ) {
          try {
            const chk = await checkWahaNumberExists(
              contact.cleanPhone,
              activeSession,
              undefined,
              controller.signal
            );
            if (stopFlagRef.current || controller.signal.aborted || !isMountedRef.current) {
              onUpdateBroadcastContacts((prev) =>
                prev.map((c) =>
                  c.id === contact.id && c.status === 'processing' ? { ...c, status: 'pending' } : c
                )
              );
              break;
            }
            if (!chk.numberExists) {
              onUpdateBroadcastContacts((prev) =>
                prev.map((c) =>
                  c.id === contact.id
                    ? { ...c, status: 'skipped', error: 'Nomor tidak terdaftar di WhatsApp' }
                    : c
                )
              );
              setBroadcastProgress({ done: i + 1, total: queue.length });
              continue;
            }
          } catch (err) {
            if (isWahaAbortError(err) || controller.signal.aborted || !isMountedRef.current) {
              onUpdateBroadcastContacts((prev) =>
                prev.map((c) =>
                  c.id === contact.id && c.status === 'processing' ? { ...c, status: 'pending' } : c
                )
              );
              break;
            }
          }
        }

        let res: WahaSendResult;
        if (activeKind === 'text_media') {
          const finalMsg = buildProtectedWhatsAppMessage(broadcastTemplate, contact.variables, {
            enableSpintax,
            enableZeroWidthSalt: enableSalt,
          });
          res = await sendWahaMessage(
            {
              session: activeSession,
              target: contact.cleanPhone,
              recipientName: contact.name,
              text: finalMsg,
              mediaUrl:
                allowMedia && !broadcastMediaFile && broadcastMediaUrl.trim()
                  ? broadcastMediaUrl.trim()
                  : undefined,
              mediaFile: allowMedia ? broadcastMediaFile || undefined : undefined,
              mediaType: resolveWahaSendMediaType(broadcastMediaType),
              linkPreview: broadcastLinkPreview,
              simulateTyping: broadcastSimulateTyping,
            },
            undefined,
            controller.signal
          );
        } else if (activeKind === 'location' && parsedLoc?.valid) {
          const typedOk = await simulateBriefTyping(
            contact.cleanPhone,
            broadcastSimulateTyping,
            controller.signal
          );
          if (!typedOk) {
            onUpdateBroadcastContacts((prev) =>
              prev.map((c) =>
                c.id === contact.id && c.status === 'processing' ? { ...c, status: 'pending' } : c
              )
            );
            break;
          }
          const renderedTitle = broadcastLocation.title.trim()
            ? buildProtectedWhatsAppMessage(broadcastLocation.title, contact.variables, {
                enableSpintax,
                enableZeroWidthSalt: false,
              })
            : undefined;
          res = await sendWahaLocation(
            {
              session: activeSession,
              phone: contact.cleanPhone,
              latitude: parsedLoc.lat,
              longitude: parsedLoc.lng,
              title: renderedTitle,
            },
            undefined,
            controller.signal
          );
        } else if (activeKind === 'poll' && parsedPoll?.valid) {
          const typedOk = await simulateBriefTyping(
            contact.cleanPhone,
            broadcastSimulateTyping,
            controller.signal
          );
          if (!typedOk) {
            onUpdateBroadcastContacts((prev) =>
              prev.map((c) =>
                c.id === contact.id && c.status === 'processing' ? { ...c, status: 'pending' } : c
              )
            );
            break;
          }
          const renderedQuestion = buildProtectedWhatsAppMessage(
            parsedPoll.cleanQuestion,
            contact.variables,
            { enableSpintax, enableZeroWidthSalt: false }
          );
          const renderedOptions = parsedPoll.cleanOptions.map((opt) =>
            buildProtectedWhatsAppMessage(opt, contact.variables, {
              enableSpintax,
              enableZeroWidthSalt: false,
            })
          );
          res = await sendWahaPoll(
            {
              session: activeSession,
              phone: contact.cleanPhone,
              name: renderedQuestion,
              options: renderedOptions,
              multipleAnswers: broadcastPoll.multipleAnswers,
            },
            undefined,
            controller.signal
          );
        } else if (activeKind === 'vcard' && parsedVcard?.valid) {
          const typedOk = await simulateBriefTyping(
            contact.cleanPhone,
            broadcastSimulateTyping,
            controller.signal
          );
          if (!typedOk) {
            onUpdateBroadcastContacts((prev) =>
              prev.map((c) =>
                c.id === contact.id && c.status === 'processing' ? { ...c, status: 'pending' } : c
              )
            );
            break;
          }
          res = await sendWahaContactVcard(
            {
              session: activeSession,
              phone: contact.cleanPhone,
              contacts: [
                {
                  fullName: parsedVcard.fullName,
                  phoneNumber: parsedVcard.phoneNumber,
                  organization: parsedVcard.organization || undefined,
                },
              ],
            },
            undefined,
            controller.signal
          );
        } else if (activeKind === 'event' && parsedEvent?.valid) {
          const typedOk = await simulateBriefTyping(
            contact.cleanPhone,
            broadcastSimulateTyping,
            controller.signal
          );
          if (!typedOk) {
            onUpdateBroadcastContacts((prev) =>
              prev.map((c) =>
                c.id === contact.id && c.status === 'processing' ? { ...c, status: 'pending' } : c
              )
            );
            break;
          }
          res = await sendWahaEventMessage(
            {
              session: activeSession,
              to: contact.cleanPhone,
              event: {
                name: buildProtectedWhatsAppMessage(broadcastEvent.name, contact.variables, {
                  enableSpintax,
                  enableZeroWidthSalt: false,
                }),
                description: broadcastEvent.description.trim()
                  ? buildProtectedWhatsAppMessage(
                      broadcastEvent.description,
                      contact.variables,
                      { enableSpintax, enableZeroWidthSalt: false }
                    )
                  : undefined,
                startTime: parsedEvent.startTimeUnix,
                location: broadcastEvent.locationName.trim()
                  ? { name: broadcastEvent.locationName.trim() }
                  : undefined,
                extraGuestsAllowed: broadcastEvent.extraGuestsAllowed,
              },
            },
            undefined,
            controller.signal
          );
        } else if (activeKind === 'list' && parsedList?.valid) {
          const typedOk = await simulateBriefTyping(
            contact.cleanPhone,
            broadcastSimulateTyping,
            controller.signal
          );
          if (!typedOk) {
            onUpdateBroadcastContacts((prev) =>
              prev.map((c) =>
                c.id === contact.id && c.status === 'processing' ? { ...c, status: 'pending' } : c
              )
            );
            break;
          }
          res = await sendWahaListMessage(
            {
              session: activeSession,
              to: contact.cleanPhone,
              message: {
                title: broadcastList.title.trim(),
                description: buildProtectedWhatsAppMessage(
                  broadcastList.description,
                  contact.variables,
                  { enableSpintax, enableZeroWidthSalt: false }
                ),
                footer: broadcastList.footer.trim() || undefined,
                button: broadcastList.button.trim(),
                sections: [{ title: broadcastList.title.trim(), rows: parsedList.rows }],
              },
            },
            undefined,
            controller.signal
          );
        } else {
          res = {
            success: false,
            chatId: formatWahaChatId(contact.cleanPhone),
            error: 'Payload pesan broadcast tidak valid.',
          };
        }

        if (!res.success && (stopFlagRef.current || controller.signal.aborted)) {
          onUpdateBroadcastContacts((prev) =>
            prev.map((c) =>
              c.id === contact.id && c.status === 'processing' ? { ...c, status: 'pending' } : c
            )
          );
          break;
        }

        if (!isMountedRef.current) break;

        onRefreshLogs();

        onUpdateBroadcastContacts((prev) =>
          prev.map((c) =>
            c.id === contact.id
              ? {
                  ...c,
                  status: res.success ? 'sent' : 'failed',
                  sentAt: res.success ? Date.now() : undefined,
                  error: res.error,
                }
              : c
          )
        );

        setBroadcastProgress({ done: i + 1, total: queue.length });
        sentInBatch++;

        if (i < queue.length - 1 && !stopFlagRef.current && !controller.signal.aborted) {
          if (batchPauseEvery > 0 && sentInBatch >= batchPauseEvery) {
            sentInBatch = 0;
            onShowToast(`Jeda antar-batch (${batchCooldownSec} detik)...`, 'info');
            const slept = await sleepAbortable(batchCooldownSec * 1000, controller.signal);
            if (!slept) break;
          } else {
            const waitMs = calculateJitterDelay(minDelaySec, maxDelaySec);
            const slept = await sleepAbortable(waitMs, controller.signal);
            if (!slept) break;
          }
        }
      }
    } finally {
      if (broadcastAbortRef.current === controller) {
        broadcastAbortRef.current = null;
      }
      if (isMountedRef.current) {
        setIsBroadcasting(false);
        setIsPaused(false);
        setBroadcastProgress(null);
        onShowToast(
          stopFlagRef.current ? `${label} dihentikan.` : `${label} selesai diproses.`,
          'success'
        );
      }
    }
  };

  const handleStartBroadcast = async () => {
    const queue = broadcastContacts.filter((c) => c.selected && c.status !== 'sent');
    if (queue.length === 0) {
      onShowToast('Centang minimal 1 kontak berstatus PENDING/FAILED untuk dikirim.', 'error');
      return;
    }
    if (!validateBroadcastPayload()) return;
    await runBroadcastQueue(queue, 'Pengiriman broadcast');
  };

  const handleRetryFailed = async () => {
    const failedQueue = broadcastContacts.filter((c) => c.status === 'failed');
    if (failedQueue.length === 0) {
      onShowToast('Tidak ada target berstatus gagal untuk diulang.', 'info');
      return;
    }
    if (!validateBroadcastPayload()) return;
    await runBroadcastQueue(failedQueue, `Ulangi ${failedQueue.length} target gagal`);
  };

  const handleScheduleBroadcast = () => {
    if (broadcastKind !== 'text_media') {
      onShowToast(
        'Penjadwalan mendukung tipe Pesan & Media (Teks, Gambar, Dokumen, Video, Voice Note).',
        'info'
      );
      return;
    }
    const queue = broadcastContacts.filter((c) => c.selected && c.status !== 'sent');
    if (queue.length === 0) {
      onShowToast('Centang minimal 1 kontak target sebelum menjadwalkan broadcast.', 'error');
      return;
    }
    const allowMedia = broadcastMediaType !== 'none';
    if (!broadcastTemplate.trim() && !(allowMedia && (broadcastMediaUrl.trim() || broadcastMediaFile))) {
      onShowToast('Template pesan atau lampiran media tidak boleh kosong.', 'error');
      return;
    }
    const ts = new Date(broadcastScheduleAt).getTime();
    if (Number.isNaN(ts) || ts < Date.now() - 30000) {
      onShowToast('Pilih tanggal dan jam jadwal yang valid di masa depan.', 'error');
      return;
    }
    if (allowMedia && broadcastMediaFile?.sizeBytes && broadcastMediaFile.sizeBytes > SCHEDULE_MEDIA_WARN_BYTES) {
      onShowToast(
        'Lampiran file >350 KB tidak bisa disimpan di jadwal browser. Gunakan URL media publik atau file lebih kecil.',
        'error'
      );
      return;
    }

    onScheduleJob({
      kind: 'broadcast',
      session: activeSession,
      title: broadcastScheduleTitle.trim() || `Broadcast (${queue.length} target)`,
      scheduledAt: ts,
      targets: queue.map((c) => ({
        id: c.id,
        name: c.name,
        target: c.cleanPhone,
        variables: c.variables,
      })),
      messageTemplate: broadcastTemplate,
      mediaUrl:
        allowMedia && !broadcastMediaFile && broadcastMediaUrl.trim()
          ? broadcastMediaUrl.trim()
          : undefined,
      mediaFile: allowMedia ? broadcastMediaFile || undefined : undefined,
      mediaType: resolveWahaSendMediaType(broadcastMediaType),
      enableSpintax,
      enableSalt,
      simulateTyping: broadcastSimulateTyping,
      minDelaySec,
      maxDelaySec,
    });
    setBroadcastScheduleTitle('');
    setBroadcastScheduleAt(getDefaultScheduleInputValue());
  };

  const applyNoteContent = (note: Note) => {
    const snippet = `${note.title}\n${note.content}`.trim();
    if (mode === 'send') {
      setSingleKind('text_media');
      setSingleText(snippet);
    } else {
      setBroadcastKind('text_media');
      setBroadcastTemplate(snippet);
    }
    setIsNotePickerOpen(false);
    onShowToast('Isi catatan disalin ke editor pesan.', 'success');
  };

  const { selectedCount, sentCount, failedCount, allSelected } = useMemo(() => {
    let selected = 0;
    let sent = 0;
    let failed = 0;
    for (let i = 0; i < broadcastContacts.length; i++) {
      const c = broadcastContacts[i];
      if (c.selected) selected++;
      if (c.status === 'sent') sent++;
      else if (c.status === 'failed') failed++;
    }
    return {
      selectedCount: selected,
      sentCount: sent,
      failedCount: failed,
      allSelected: broadcastContacts.length > 0 && selected === broadcastContacts.length,
    };
  }, [broadcastContacts]);

  const activeSingleEndpointLabel =
    singleKind === 'location'
      ? 'POST /api/sendLocation'
      : singleKind === 'poll'
      ? 'POST /api/sendPoll'
      : singleKind === 'vcard'
      ? 'POST /api/sendContactVcard'
      : singleMediaType === 'image'
      ? 'POST /api/sendImage'
      : singleMediaType === 'video'
      ? 'POST /api/sendVideo'
      : singleMediaType === 'voice'
      ? 'POST /api/sendVoice'
      : singleMediaType === 'file'
      ? 'POST /api/sendFile'
      : 'POST /api/sendText';

  return (
    <div className="space-y-4 min-w-0">
      <WahaSessionGuardBanner
        connectionState={connectionState}
        serverOnline={serverOnline}
        activeSession={activeSession}
        sessionStatus={sessionStatus}
        onNavigateTab={onNavigateTab}
      />

      {mode === 'send' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start min-w-0">
          {/* Left Composer */}
          <form
            onSubmit={(e) => void handleSendSingle(e)}
            className="lg:col-span-7 space-y-4 p-3.5 sm:p-4 rounded-xl bg-[#13151B] border border-[#262A34] min-w-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#262A34]">
              <div className="flex items-center gap-2 min-w-0">
                <Send className="w-4 h-4 text-emerald-400 shrink-0" />
                <h3 className="text-sm font-bold text-zinc-100 truncate">Kirim Pesan Tunggal</h3>
                <span className="px-2 py-0.5 rounded-md bg-[#181B22] border border-[#272B35] font-mono text-[10px] text-zinc-300 shrink-0">
                  {activeSession}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsNotePickerOpen(true)}
                className="px-2.5 py-2 min-h-[36px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-[11px] font-medium text-zinc-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <StickyNote className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Ambil dari Catatan</span>
              </button>
            </div>

            {/* Recipient Field */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-300 block">
                Nomor WhatsApp / Chat ID Tujuan
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={singleTarget}
                  onChange={(e) => {
                    setSingleTarget(e.target.value);
                    setCheckResult(null);
                  }}
                  placeholder="081234567890 atau 62812...@c.us / ...@g.us"
                  className="flex-1 min-w-0 px-3 py-2 min-h-[42px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 font-mono"
                />
                <button
                  type="button"
                  disabled={isCheckingNumber || !singleTarget.trim()}
                  onClick={() => void handleCheckSingleNumber()}
                  className="w-full sm:w-auto px-3.5 py-2 min-h-[42px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] disabled:opacity-50 text-xs font-medium text-zinc-200 flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                  title="Periksa status registrasi WhatsApp nomor ini"
                >
                  {isCheckingNumber ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                  ) : (
                    <SearchCheck className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  <span>Cek Nomor</span>
                </button>
              </div>
              {checkResult && (
                <div
                  className={`text-[11px] flex items-center gap-1.5 px-2.5 py-2 rounded-lg border ${
                    checkResult.exists
                      ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300'
                      : 'bg-rose-950/80 border-rose-700/60 text-rose-300'
                  }`}
                >
                  {checkResult.exists ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="font-mono break-all">
                    {checkResult.exists
                      ? `Terdaftar di WhatsApp (${checkResult.chatId || checkResult.checkedPhone})`
                      : `Nomor ${checkResult.checkedPhone} tidak terdaftar di WhatsApp`}
                  </span>
                </div>
              )}
            </div>

            {/* Message Type Selector */}
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-300 block">Tipe Pesan WAHA</span>
              <ComposerKindSelector
                value={singleKind}
                onChange={setSingleKind}
                disabled={isSendingSingle}
              />
            </div>

            {/* Dynamic Composer Fields per Type */}
            {singleKind === 'text_media' && (
              <>
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-medium text-zinc-300">
                      {singleMediaType === 'voice'
                        ? 'Catatan Internal (Voice Note tidak memakai caption)'
                        : 'Isi Pesan / Keterangan Media'}
                    </label>
                    <span className="text-[11px] text-zinc-400 tabular-nums">
                      {singleText.length} karakter
                    </span>
                  </div>
                  <textarea
                    ref={singleTextareaRef}
                    rows={5}
                    value={singleText}
                    onChange={(e) => setSingleText(e.target.value)}
                    placeholder="Tulis isi pesan di sini..."
                    className="w-full p-3 rounded-xl bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 leading-relaxed resize-y"
                  />
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="text-zinc-400">Sisipkan cepat:</span>
                    {[
                      { label: '{Halo|Hai}', value: '{Halo|Hai}' },
                      { label: '{{sapaan}}', value: '{{sapaan}}' },
                      { label: '{{tanggal}}', value: '{{tanggal}}' },
                      { label: '{{jam}}', value: '{{jam}}' },
                    ].map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        onClick={() => insertSnippetIntoEditor('single', chip.value)}
                        className="px-2.5 py-1 min-h-[30px] rounded-md bg-[#181B22] hover:bg-[#1E222B] border border-[#272B35] font-mono text-emerald-300 cursor-pointer transition-colors"
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                </div>

                <WahaMediaAttachmentBox
                  mediaUrl={singleMediaUrl}
                  onMediaUrlChange={setSingleMediaUrl}
                  mediaFile={singleMediaFile}
                  onMediaFileChange={setSingleMediaFile}
                  mediaType={singleMediaType}
                  onMediaTypeChange={setSingleMediaType}
                  disabled={isSendingSingle}
                  onShowToast={onShowToast}
                />
              </>
            )}

            {singleKind === 'location' && (
              <LocationComposerFields
                value={singleLocation}
                onChange={setSingleLocation}
                disabled={isSendingSingle}
                isLocating={isLocatingSingle}
                onUseDeviceLocation={() => handleFetchDeviceLocation('single')}
              />
            )}

            {singleKind === 'poll' && (
              <PollComposerFields
                value={singlePoll}
                onChange={setSinglePoll}
                disabled={isSendingSingle}
              />
            )}

            {singleKind === 'vcard' && (
              <VcardComposerFields
                value={singleVcard}
                onChange={setSingleVcard}
                disabled={isSendingSingle}
              />
            )}

            {singleKind === 'event' && (
              <EventComposerFields
                value={singleEvent}
                onChange={setSingleEvent}
                disabled={isSendingSingle}
              />
            )}

            {singleKind === 'list' && (
              <ListComposerFields
                value={singleList}
                onChange={setSingleList}
                disabled={isSendingSingle}
              />
            )}

            {/* Delivery Options */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-300">
              <label className="flex items-center gap-2 cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked={simulateTyping}
                  onChange={(e) => setSimulateTyping(e.target.checked)}
                  className="accent-emerald-500 w-4 h-4 shrink-0"
                />
                <span>Simulasi Mengetik (sendWahaTyping)</span>
              </label>
              {singleKind === 'text_media' && (
                <label className="flex items-center gap-2 cursor-pointer min-h-[36px]">
                  <input
                    type="checkbox"
                    checked={enableLinkPreview}
                    onChange={(e) => setEnableLinkPreview(e.target.checked)}
                    className="accent-emerald-500 w-4 h-4 shrink-0"
                  />
                  <span>Pratinjau Tautan (Link Preview)</span>
                </label>
              )}
            </div>

            {/* Footer Send + Schedule */}
            <div className="pt-2.5 border-t border-[#262A34] space-y-2.5">
              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="submit"
                  disabled={isSendingSingle}
                  className="w-full sm:flex-1 py-2.5 px-4 min-h-[44px] rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  {isSendingSingle ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>
                    {isSendingSingle
                      ? 'Mengirim...'
                      : singleKind === 'location'
                      ? 'Kirim Lokasi GPS Sekarang'
                      : singleKind === 'poll'
                      ? 'Kirim Polling Sekarang'
                      : singleKind === 'vcard'
                      ? 'Kirim Kartu Kontak Sekarang'
                      : 'Kirim Pesan Sekarang'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={singleKind !== 'text_media'}
                  onClick={() =>
                    setIsSingleScheduleOpen((v) => {
                      const next = !v;
                      if (next) {
                        const currentTs = new Date(singleScheduleAt).getTime();
                        if (Number.isNaN(currentTs) || currentTs < Date.now() + 60000) {
                          setSingleScheduleAt(getDefaultScheduleInputValue());
                        }
                      }
                      return next;
                    })
                  }
                  className="w-full sm:w-auto px-4 py-2.5 min-h-[44px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] disabled:opacity-45 text-xs font-medium text-zinc-200 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  title={
                    singleKind !== 'text_media'
                      ? 'Penjadwalan hanya tersedia untuk tipe Pesan & Media'
                      : 'Jadwalkan pengiriman pesan'
                  }
                >
                  <CalendarClock className="w-4 h-4 text-blue-400" />
                  <span>Jadwalkan</span>
                </button>
              </div>

              {isSingleScheduleOpen && singleKind === 'text_media' && (
                <div className="p-3 rounded-xl bg-[#16181F] border border-[#272B35] space-y-2">
                  <label className="text-[11px] font-semibold text-zinc-200 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-blue-400" />
                    <span>Pilih Tanggal &amp; Jam Pengiriman</span>
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="datetime-local"
                      value={singleScheduleAt}
                      onChange={(e) => setSingleScheduleAt(e.target.value)}
                      className="flex-1 min-w-0 px-2.5 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={handleScheduleSingle}
                      className="w-full sm:w-auto px-4 py-2 min-h-[40px] rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <CalendarClock className="w-3.5 h-3.5" />
                      <span>Masukkan ke Antrean</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </form>

          {/* Right Live WhatsApp Preview & Recipient Summary */}
          <div className="lg:col-span-5 space-y-3 min-w-0">
            <WhatsAppPreviewBubble
              recipientLabel={singleTarget.trim() || 'Penerima WhatsApp'}
              renderedText={singleRenderedPreview}
              hasSpintax={singleKind === 'text_media' && hasSpintaxSyntax(singleText)}
              onShuffleSpintax={() => setPreviewSeed((n) => n + 1)}
              mediaUrl={
                singleKind === 'text_media' && singleMediaType !== 'none'
                  ? singleMediaUrl
                  : undefined
              }
              mediaFile={
                singleKind === 'text_media' && singleMediaType !== 'none'
                  ? singleMediaFile
                  : null
              }
              mediaType={toBubblePreviewMediaType(singleMediaType)}
              isTyping={simulateTyping}
              subtitle={
                resolvedSingleChatId
                  ? `Chat ID: ${resolvedSingleChatId}`
                  : activeSingleEndpointLabel
              }
            />

            {/* Recipient & Delivery Summary Card */}
            <div className="p-3.5 rounded-xl bg-[#13151B] border border-[#262A34] space-y-2 text-xs">
              <p className="text-[11px] font-semibold text-zinc-300 uppercase tracking-wider">
                Ringkasan Pengiriman
              </p>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="p-2.5 rounded-lg bg-[#16181F] border border-[#272B35] min-w-0">
                  <span className="text-zinc-400 block text-[10px]">Perangkat Pengirim</span>
                  <span className="font-mono font-semibold text-zinc-100 truncate block">
                    {activeSession}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-[#16181F] border border-[#272B35] min-w-0">
                  <span className="text-zinc-400 block text-[10px]">Endpoint WAHA</span>
                  <span className="font-mono font-semibold text-emerald-300 truncate block">
                    {activeSingleEndpointLabel.replace(/^POST\s+/, '')}
                  </span>
                </div>
              </div>
            </div>

            {/* Collapsible Last API Response */}
            <div className="rounded-xl bg-[#13151B] border border-[#262A34] overflow-hidden">
              <button
                type="button"
                onClick={() => setIsResponseOpen((v) => !v)}
                className="w-full px-3.5 py-2.5 min-h-[42px] flex items-center justify-between gap-2 text-xs font-semibold text-zinc-200 hover:bg-[#1E222B] cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Terminal className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Respon API Terakhir</span>
                </span>
                <div className="flex items-center gap-2">
                  {lastSingleResponse && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-950/60 border border-emerald-700/60 text-emerald-300 text-[10px] font-medium">
                      Tersedia
                    </span>
                  )}
                  {isResponseOpen ? (
                    <ChevronUp className="w-4 h-4 text-zinc-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-zinc-400" />
                  )}
                </div>
              </button>
              {isResponseOpen && (
                <div className="p-3 border-t border-[#262A34] bg-[#16181F] space-y-2">
                  {lastSingleResponse && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(lastSingleResponse);
                            setCopiedResponse(true);
                            if (copyResponseTimerRef.current !== null) {
                              window.clearTimeout(copyResponseTimerRef.current);
                            }
                            copyResponseTimerRef.current = window.setTimeout(() => {
                              if (isMountedRef.current) setCopiedResponse(false);
                              copyResponseTimerRef.current = null;
                            }, 1600);
                          } catch {}
                        }}
                        className="px-2.5 py-1.5 rounded bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-[10px] text-zinc-200 flex items-center gap-1 cursor-pointer"
                      >
                        {copiedResponse ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedResponse ? 'Tersalin' : 'Salin JSON'}</span>
                      </button>
                    </div>
                  )}
                  <pre className="p-2.5 rounded-lg bg-[#181B22] border border-[#272B35] text-[11px] font-mono text-emerald-300 overflow-x-auto max-h-48 slim-scrollbar">
                    {lastSingleResponse || '// Belum ada pengiriman di sesi ini'}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* ================= BROADCAST MODE ================= */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start min-w-0">
          {/* Left: Target Audience Table & Mobile Cards */}
          <div className="xl:col-span-7 space-y-3 p-3.5 sm:p-4 rounded-xl bg-[#13151B] border border-[#262A34] min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#262A34]">
              <div className="flex flex-wrap items-center gap-2">
                <Users className="w-4 h-4 text-emerald-400 shrink-0" />
                <h3 className="text-sm font-bold text-zinc-100">Target Broadcast</h3>
                <div className="flex items-center gap-1.5 text-[10px] font-semibold tabular-nums">
                  <span className="px-2 py-0.5 rounded-full bg-[#181B22] border border-[#272B35] text-zinc-200">
                    {selectedCount}/{broadcastContacts.length} dipilih
                  </span>
                  {sentCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-950/60 border border-emerald-700/60 text-emerald-300">
                      {sentCount} terkirim
                    </span>
                  )}
                  {failedCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-rose-950/80 border border-rose-700/60 text-rose-300">
                      {failedCount} gagal
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
                <button
                  type="button"
                  disabled={isImportingWaha}
                  onClick={() => void handleImportFromWaha('contacts')}
                  className="px-2.5 py-2 min-h-[36px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-[11px] text-zinc-200 flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <RefreshCw className={`w-3 h-3 text-emerald-400 ${isImportingWaha ? 'animate-spin' : ''}`} />
                  <span>Kontak WA</span>
                </button>
                <button
                  type="button"
                  disabled={isImportingWaha}
                  onClick={() => void handleImportFromWaha('groups')}
                  className="px-2.5 py-2 min-h-[36px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-[11px] text-zinc-200 flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Users className="w-3 h-3 text-blue-400" />
                  <span>Grup WA</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleOpenGroupExtractor()}
                  className="px-2.5 py-2 min-h-[36px] rounded-lg bg-blue-950/60 hover:bg-[#1E222B] border border-blue-700/60 text-[11px] text-blue-300 font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                  title="Tarik nomor anggota dari dalam Grup WhatsApp"
                >
                  <UserPlus className="w-3 h-3" />
                  <span>Anggota Grup</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsPasteModalOpen(true)}
                  className="px-2.5 py-2 min-h-[36px] rounded-lg bg-emerald-950/60 hover:bg-[#1E222B] border border-emerald-700/60 text-[11px] text-emerald-300 font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <ClipboardPaste className="w-3 h-3" />
                  <span>Excel/CSV</span>
                </button>
                {broadcastContacts.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => exportBlastResultsToCSV(broadcastContacts)}
                      className="px-2.5 py-2 min-h-[36px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-[11px] text-zinc-200 flex items-center gap-1 cursor-pointer transition-colors"
                      title="Ekspor hasil broadcast ke CSV"
                    >
                      <Download className="w-3 h-3" />
                      <span>CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateBroadcastContacts([])}
                      className="p-2 min-h-[36px] min-w-[36px] rounded-lg bg-rose-950/80 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-700/60 flex items-center justify-center cursor-pointer transition-colors"
                      title="Kosongkan daftar target"
                      aria-label="Kosongkan daftar target"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Quick Add Manual Row */}
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                placeholder="Nama kontak"
                className="flex-1 min-w-0 px-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
              />
              <input
                type="text"
                value={manualPhone}
                onChange={(e) => setManualPhone(e.target.value)}
                placeholder="08123456789 / @g.us / @lid"
                className="flex-1 min-w-0 px-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 font-mono focus:outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={handleAddManualContact}
                className="w-full sm:w-auto px-3.5 py-2 min-h-[40px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-xs font-medium text-zinc-100 flex items-center justify-center gap-1 shrink-0 cursor-pointer transition-colors"
              >
                <Plus className="w-3.5 h-3.5 text-emerald-400" />
                <span>Tambah</span>
              </button>
            </div>

            {broadcastContacts.length > 0 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={targetFilter}
                  onChange={(e) => setTargetFilter(e.target.value)}
                  placeholder="Saring nama, nomor, kategori, atau status..."
                  className="w-full pl-9 pr-9 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                />
                {targetFilter && (
                  <button
                    type="button"
                    onClick={() => setTargetFilter('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-100 cursor-pointer"
                    aria-label="Hapus filter"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Target Queue: Mobile Cards (< sm) + Desktop Table (>= sm) */}
            <div className="border border-[#262A34] rounded-xl overflow-hidden bg-[#16181F] max-h-[400px] overflow-y-auto slim-scrollbar">
              {broadcastContacts.length === 0 ? (
                <div className="p-8 text-center text-xs text-zinc-400 space-y-1.5">
                  <Users className="w-7 h-7 text-zinc-500 mx-auto" />
                  <p className="text-zinc-200 font-semibold">Daftar target masih kosong</p>
                  <p>
                    Tambahkan nomor manual di atas, tempel dari <strong>Excel/CSV</strong>, tarik{' '}
                    <strong>Anggota Grup</strong>, atau muat dari <strong>Kontak WA</strong>.
                  </p>
                </div>
              ) : filteredBroadcastContacts.length === 0 ? (
                <div className="p-6 text-center text-xs text-zinc-500">
                  Tidak ada target yang cocok dengan pencarian.
                </div>
              ) : (
                <>
                  {/* Mobile Touch Cards (< sm) */}
                  <div className="sm:hidden">
                    <div className="px-3 py-2.5 bg-[#181B22] border-b border-[#262A34] sticky top-0 z-10 flex items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-xs font-semibold text-zinc-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allSelected}
                          onChange={(e) =>
                            onUpdateBroadcastContacts((prev) =>
                              prev.map((c) => ({ ...c, selected: e.target.checked }))
                            )
                          }
                          className="accent-emerald-500 w-4 h-4"
                        />
                        <span>Pilih Semua ({broadcastContacts.length})</span>
                      </label>
                      <span className="text-[11px] text-zinc-400 tabular-nums">
                        {selectedCount} dipilih
                      </span>
                    </div>
                    <div className="divide-y divide-[#262A34]">
                      {visibleBroadcastContacts.map((c) => (
                        <BroadcastContactCard
                          key={c.id}
                          contact={c}
                          isBroadcasting={isBroadcasting}
                          onToggleSelect={handleToggleContactSelect}
                          onRemove={handleRemoveContact}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Desktop Table (>= sm) */}
                  <div className="hidden sm:block overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-[#181B22] text-[11px] text-zinc-400 sticky top-0 border-b border-[#262A34]">
                        <tr>
                          <th className="p-2.5 w-8">
                            <input
                              type="checkbox"
                              checked={allSelected}
                              onChange={(e) =>
                                onUpdateBroadcastContacts((prev) =>
                                  prev.map((c) => ({ ...c, selected: e.target.checked }))
                                )
                              }
                              className="accent-emerald-500 w-4 h-4"
                              aria-label="Pilih semua target"
                            />
                          </th>
                          <th className="p-2.5 font-semibold">Nama</th>
                          <th className="p-2.5 font-semibold">Tujuan</th>
                          <th className="p-2.5 font-semibold">Kategori</th>
                          <th className="p-2.5 font-semibold">Status</th>
                          <th className="p-2.5 w-8 text-right" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#262A34]">
                        {visibleBroadcastContacts.map((c) => (
                          <BroadcastContactRow
                            key={c.id}
                            contact={c}
                            isBroadcasting={isBroadcasting}
                            onToggleSelect={handleToggleContactSelect}
                            onRemove={handleRemoveContact}
                          />
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {filteredBroadcastContacts.length > visibleBroadcastContacts.length && (
                    <div className="px-3 py-2.5 bg-[#181B22] border-t border-[#262A34] flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                      <span className="tabular-nums">
                        Menampilkan {visibleBroadcastContacts.length} dari {filteredBroadcastContacts.length} target
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setBroadcastVisibleLimit((n) => n + BROADCAST_PAGE_SIZE)}
                          className="px-2.5 py-1.5 rounded bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 cursor-pointer"
                        >
                          +{BROADCAST_PAGE_SIZE} lagi
                        </button>
                        <button
                          type="button"
                          onClick={() => setBroadcastVisibleLimit(filteredBroadcastContacts.length)}
                          className="px-2.5 py-1.5 rounded bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 cursor-pointer"
                        >
                          Semua
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Right: Campaign Composer, Preview & Delay Config */}
          <div className="xl:col-span-5 space-y-3.5 p-3.5 sm:p-4 rounded-xl bg-[#13151B] border border-[#262A34] min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#262A34]">
              <h3 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Pesan Broadcast &amp; Jeda</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsNotePickerOpen(true)}
                className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-[11px] font-medium text-zinc-200 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <StickyNote className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Dari Catatan</span>
              </button>
            </div>

            {/* Broadcast Message Type Selector */}
            <ComposerKindSelector
              value={broadcastKind}
              onChange={setBroadcastKind}
              disabled={isBroadcasting}
            />

            {broadcastKind === 'text_media' && (
              <>
                <div className="space-y-2">
                  <textarea
                    ref={broadcastTextareaRef}
                    rows={4}
                    disabled={isBroadcasting}
                    value={broadcastTemplate}
                    onChange={(e) => setBroadcastTemplate(e.target.value)}
                    placeholder="Tulis template pesan dengan variabel {{nama}} dan variasi {Halo|Hai}..."
                    className="w-full p-3 rounded-xl bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 leading-relaxed resize-y"
                  />

                  {/* Variable Chips */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="text-zinc-400">Variabel:</span>
                    {availableVariableChips.map((v) => {
                      const isUsed = detectedVariables.includes(v);
                      return (
                        <button
                          key={v}
                          type="button"
                          disabled={isBroadcasting}
                          onClick={() => insertSnippetIntoEditor('broadcast', `{{${v}}}`)}
                          className={`px-2 py-1 min-h-[28px] rounded-md font-mono border cursor-pointer transition-colors ${
                            isUsed
                              ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60'
                              : 'bg-[#181B22] hover:bg-[#1E222B] text-zinc-300 border-[#272B35]'
                          }`}
                          title={`Sisipkan variabel {{${v}}}`}
                        >
                          {`{{${v}}}`}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <WahaMediaAttachmentBox
                  mediaUrl={broadcastMediaUrl}
                  onMediaUrlChange={setBroadcastMediaUrl}
                  mediaFile={broadcastMediaFile}
                  onMediaFileChange={setBroadcastMediaFile}
                  mediaType={broadcastMediaType}
                  onMediaTypeChange={setBroadcastMediaType}
                  disabled={isBroadcasting}
                  onShowToast={onShowToast}
                />
              </>
            )}

            {broadcastKind === 'location' && (
              <LocationComposerFields
                value={broadcastLocation}
                onChange={setBroadcastLocation}
                disabled={isBroadcasting}
                isLocating={isLocatingBroadcast}
                onUseDeviceLocation={() => handleFetchDeviceLocation('broadcast')}
                supportsVariables
              />
            )}

            {broadcastKind === 'poll' && (
              <PollComposerFields
                value={broadcastPoll}
                onChange={setBroadcastPoll}
                disabled={isBroadcasting}
                supportsVariables
              />
            )}

            {broadcastKind === 'vcard' && (
              <VcardComposerFields
                value={broadcastVcard}
                onChange={setBroadcastVcard}
                disabled={isBroadcasting}
              />
            )}

            {broadcastKind === 'event' && (
              <EventComposerFields
                value={broadcastEvent}
                onChange={setBroadcastEvent}
                disabled={isBroadcasting}
              />
            )}

            {broadcastKind === 'list' && (
              <ListComposerFields
                value={broadcastList}
                onChange={setBroadcastList}
                disabled={isBroadcasting}
              />
            )}

            {/* Mini WhatsApp Bubble Preview for First Target */}
            <WhatsAppPreviewBubble
              compact
              recipientLabel={
                firstBroadcastTarget ? firstBroadcastTarget.name : 'Contoh: Budi Santoso'
              }
              subtitle={
                firstBroadcastTarget
                  ? `Pratinjau target pertama (${firstBroadcastTarget.phone})`
                  : 'Pratinjau contoh penerima'
              }
              renderedText={broadcastRenderedPreview}
              hasSpintax={
                broadcastKind === 'text_media' &&
                enableSpintax &&
                hasSpintaxSyntax(broadcastTemplate)
              }
              onShuffleSpintax={() => setPreviewSeed((n) => n + 1)}
              mediaUrl={
                broadcastKind === 'text_media' && broadcastMediaType !== 'none'
                  ? broadcastMediaUrl
                  : undefined
              }
              mediaFile={
                broadcastKind === 'text_media' && broadcastMediaType !== 'none'
                  ? broadcastMediaFile
                  : null
              }
              mediaType={toBubblePreviewMediaType(broadcastMediaType)}
              isTyping={broadcastSimulateTyping}
            />

            {/* Pengaturan Jeda Pengiriman */}
            <div className="p-3 rounded-xl bg-[#16181F] border border-[#272B35] space-y-2.5 text-xs">
              <p className="text-[11px] font-semibold text-zinc-300">
                Pengaturan Jeda &amp; Proteksi Anti-Ban
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[10px] text-zinc-400 block mb-1">
                    Jeda Minimum (detik)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={minDelaySec}
                    onChange={(e) => setMinDelaySec(Math.max(1, Number(e.target.value) || 3))}
                    className="w-full px-2.5 py-2 min-h-[38px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-zinc-400 block mb-1">
                    Jeda Maksimum (detik)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={maxDelaySec}
                    onChange={(e) =>
                      setMaxDelaySec(Math.max(minDelaySec, Number(e.target.value) || 8))
                    }
                    className="w-full px-2.5 py-2 min-h-[38px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-zinc-400 block mb-1">
                    Istirahat Tiap (pesan)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={200}
                    value={batchPauseEvery}
                    onChange={(e) => setBatchPauseEvery(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-2.5 py-2 min-h-[38px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-zinc-400 block mb-1">
                    Durasi Istirahat (detik)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    value={batchCooldownSec}
                    onChange={(e) =>
                      setBatchCooldownSec(Math.max(5, Number(e.target.value) || 20))
                    }
                    className="w-full px-2.5 py-2 min-h-[38px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1 text-[11px] text-zinc-300">
                <label className="flex items-center gap-1.5 cursor-pointer min-h-[32px]">
                  <input
                    type="checkbox"
                    checked={broadcastSimulateTyping}
                    onChange={(e) => setBroadcastSimulateTyping(e.target.checked)}
                    className="accent-emerald-500 w-4 h-4 shrink-0"
                  />
                  <span>Simulasi Mengetik</span>
                </label>
                {broadcastKind === 'text_media' && (
                  <>
                    <label className="flex items-center gap-1.5 cursor-pointer min-h-[32px]">
                      <input
                        type="checkbox"
                        checked={broadcastLinkPreview}
                        onChange={(e) => setBroadcastLinkPreview(e.target.checked)}
                        className="accent-emerald-500 w-4 h-4 shrink-0"
                      />
                      <span>Link Preview</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer min-h-[32px]">
                      <input
                        type="checkbox"
                        checked={enableSpintax}
                        onChange={(e) => setEnableSpintax(e.target.checked)}
                        className="accent-emerald-500 w-4 h-4 shrink-0"
                      />
                      <span>Variasi Teks ({'{A|B}'})</span>
                    </label>
                    <label
                      className="flex items-center gap-1.5 cursor-pointer min-h-[32px]"
                      title="Menambah karakter tak terlihat di akhir pesan agar tidak identik"
                    >
                      <input
                        type="checkbox"
                        checked={enableSalt}
                        onChange={(e) => setEnableSalt(e.target.checked)}
                        className="accent-emerald-500 w-4 h-4 shrink-0"
                      />
                      <span>Karakter Unik</span>
                    </label>
                  </>
                )}
                <label className="flex items-center gap-1.5 cursor-pointer min-h-[32px]">
                  <input
                    type="checkbox"
                    checked={verifyBeforeSend}
                    onChange={(e) => setVerifyBeforeSend(e.target.checked)}
                    className="accent-emerald-500 w-4 h-4 shrink-0"
                  />
                  <span>Verifikasi Nomor WA</span>
                </label>
              </div>
            </div>

            {broadcastProgress && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-300 tabular-nums">
                  <span>{isPaused ? 'Pengiriman dijeda' : 'Mengirim broadcast...'}</span>
                  <span className="font-mono">
                    {broadcastProgress.done}/{broadcastProgress.total}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#181B22] border border-[#272B35] overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all"
                    style={{
                      width: `${Math.round(
                        (broadcastProgress.done / Math.max(1, broadcastProgress.total)) * 100
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-col sm:flex-row gap-2">
              {!isBroadcasting ? (
                <>
                  <button
                    type="button"
                    onClick={() => void handleStartBroadcast()}
                    className="w-full sm:flex-1 py-2.5 px-4 min-h-[44px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors tabular-nums"
                  >
                    <Play className="w-4 h-4 shrink-0" />
                    <span>
                      Mulai Broadcast{' '}
                      {broadcastKind === 'location'
                        ? 'Lokasi'
                        : broadcastKind === 'poll'
                        ? 'Polling'
                        : broadcastKind === 'vcard'
                        ? 'vCard'
                        : broadcastKind === 'event'
                        ? 'Acara'
                        : broadcastKind === 'list'
                        ? 'Menu List'
                        : ''}{' '}
                      ({selectedCount})
                    </span>
                  </button>
                  {daemonAvailable && (
                    <button
                      type="button"
                      disabled={isQueuingDaemon}
                      onClick={() => void handleQueueDaemonBroadcast()}
                      title="Serahkan pengiriman ke Daemon 24/7 di komputer lokal agar tetap berjalan meski tab browser ditutup"
                      className="w-full sm:w-auto px-3.5 py-2.5 min-h-[44px] rounded-lg bg-indigo-600/90 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors tabular-nums"
                    >
                      {isQueuingDaemon ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <Server className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>Antrekan Daemon 24/7</span>
                    </button>
                  )}
                  {failedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleRetryFailed()}
                      className="w-full sm:w-auto px-3.5 py-2.5 min-h-[44px] rounded-lg bg-rose-950/80 hover:bg-rose-600 border border-rose-700/60 text-rose-300 hover:text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors tabular-nums"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Ulangi Gagal ({failedCount})</span>
                    </button>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      pauseFlagRef.current = !pauseFlagRef.current;
                      setIsPaused(pauseFlagRef.current);
                    }}
                    className="w-full sm:flex-1 py-2.5 min-h-[44px] rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                    <span>{isPaused ? 'Lanjutkan' : 'Jeda'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stopFlagRef.current = true;
                      pauseFlagRef.current = false;
                      setIsPaused(false);
                      broadcastAbortRef.current?.abort();
                    }}
                    className="w-full sm:w-auto px-4 py-2.5 min-h-[44px] rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Square className="w-4 h-4" />
                    <span>Stop</span>
                  </button>
                </>
              )}
            </div>

            {/* Jadwal Pengiriman Broadcast */}
            <div className="p-3 rounded-xl bg-[#16181F] border border-[#272B35] space-y-2">
              <span className="text-[11px] font-semibold text-zinc-200 flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-blue-400" />
                <span>Jadwalkan Pengiriman Broadcast</span>
              </span>
              {broadcastKind !== 'text_media' ? (
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  Penjadwalan otomatis mendukung tipe <strong>Pesan &amp; Media</strong>. Untuk mengirim{' '}
                  <strong>
                    {broadcastKind === 'location'
                      ? 'Lokasi GPS'
                      : broadcastKind === 'poll'
                      ? 'Polling'
                      : 'Kartu Kontak vCard'}
                  </strong>
                  , gunakan tombol <strong>Mulai Broadcast</strong> di atas.
                </p>
              ) : (
                <>
                  <input
                    type="text"
                    value={broadcastScheduleTitle}
                    onChange={(e) => setBroadcastScheduleTitle(e.target.value)}
                    placeholder="Nama kampanye (opsional, misal: Info Jadwal Ujian)"
                    className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                  />
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="datetime-local"
                      value={broadcastScheduleAt}
                      onChange={(e) => setBroadcastScheduleAt(e.target.value)}
                      className="flex-1 min-w-0 px-2.5 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      disabled={isBroadcasting}
                      onClick={handleScheduleBroadcast}
                      className="w-full sm:w-auto px-3.5 py-2 min-h-[40px] rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors tabular-nums"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>Jadwalkan ({selectedCount})</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Scheduled Queue List (Shared Antrean Terjadwal) */}
      <div className="p-3.5 sm:p-4 rounded-xl bg-[#13151B] border border-[#262A34] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold text-zinc-100 flex items-center gap-2 tabular-nums">
            <CalendarClock className="w-4 h-4 text-blue-400" />
            <span>Antrean Terjadwal ({scheduledJobs.length})</span>
          </h4>
          <span className="text-[11px] text-zinc-400">
            Dikirim otomatis di latar belakang sesuai jadwal saat aplikasi terbuka.
          </span>
        </div>

        {scheduledJobs.length === 0 ? (
          <p className="text-xs text-zinc-500 py-2">
            Belum ada pesan atau broadcast terjadwal. Gunakan tombol Jadwalkan di atas untuk menambah antrean.
          </p>
        ) : (
          <div className="space-y-2 max-h-64 overflow-y-auto pr-1 slim-scrollbar">
            {scheduledJobs.map((job) => {
              const meta = JOB_STATUS_META[job.status] || JOB_STATUS_META.pending;
              return (
                <div
                  key={job.id}
                  className="p-3 rounded-xl bg-[#16181F] border border-[#272B35] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-zinc-100 truncate">{job.title}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-[#181B22] border border-[#272B35] font-mono text-[10px] text-zinc-300 tabular-nums">
                        {job.targets.length} target · {job.session}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400 font-mono tabular-nums break-words">
                      Jadwal: {new Date(job.scheduledAt).toLocaleString('id-ID')}
                      {job.status === 'pending' && (
                        <span className="text-blue-300 ml-2">
                          ({formatCountdownLabel(job.scheduledAt, nowTick)})
                        </span>
                      )}
                      {(job.sentCount > 0 || job.failedCount > 0) && (
                        <span className="ml-2 text-emerald-300">
                          · {job.sentCount} terkirim, {job.failedCount} gagal
                        </span>
                      )}
                    </p>
                    {job.lastError && (
                      <p className="text-[11px] text-rose-300 break-words">{job.lastError}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {job.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => onRunScheduledJobNow(job.id)}
                        className="flex-1 sm:flex-none px-3 py-2 min-h-[36px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer transition-colors"
                      >
                        Kirim Sekarang
                      </button>
                    )}
                    {(job.status === 'pending' || job.status === 'running') && (
                      <button
                        type="button"
                        onClick={() => onCancelScheduledJob(job.id)}
                        className="px-3 py-2 min-h-[36px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 text-[11px] cursor-pointer transition-colors"
                      >
                        Batalkan
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteScheduledJob(job.id)}
                      className="p-2 min-h-[36px] min-w-[36px] rounded-lg bg-rose-950/80 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-700/60 flex items-center justify-center cursor-pointer transition-colors"
                      title="Hapus jadwal"
                      aria-label={`Hapus jadwal ${job.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Extracted Modals */}
      <GroupExtractorModal
        isOpen={isGroupExtractOpen}
        activeSession={activeSession}
        groups={extractorGroups}
        selectedGroup={selectedGroupForExtract}
        participants={extractedParticipants}
        selectedParticipantIds={selectedParticipantIds}
        isLoadingGroups={isLoadingGroupsList}
        isLoadingMembers={isLoadingGroupMembers}
        onClose={() => {
          groupListAbortRef.current?.abort();
          groupMembersAbortRef.current?.abort();
          setIsGroupExtractOpen(false);
        }}
        onInspectGroup={(g) => void handleInspectGroupMembers(g)}
        onToggleParticipant={(id, checked) =>
          setSelectedParticipantIds((prev) => {
            const next = new Set(prev);
            if (checked) next.add(id);
            else next.delete(id);
            return next;
          })
        }
        onToggleAllParticipants={() => {
          if (selectedParticipantIds.size === extractedParticipants.length) {
            setSelectedParticipantIds(new Set());
          } else {
            setSelectedParticipantIds(new Set(extractedParticipants.map((p) => p.id)));
          }
        }}
        onCommit={handleCommitExtractedMembers}
      />

      <PasteContactsModal
        isOpen={isPasteModalOpen}
        rawText={rawPasteText}
        onChangeRawText={setRawPasteText}
        onClose={() => setIsPasteModalOpen(false)}
        onImport={handleProcessPaste}
      />

      <NoteTemplatePickerModal
        isOpen={isNotePickerOpen}
        notes={notes}
        onClose={() => setIsNotePickerOpen(false)}
        onSelectNote={applyNoteContent}
      />
    </div>
  );
});
