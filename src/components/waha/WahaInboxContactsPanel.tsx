import React, { useState, useCallback, useEffect, useMemo, useRef, useDeferredValue } from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  Check,
  CheckCheck,
  Copy,
  Eye,
  Inbox,
  Info,
  Link2,
  Loader2,
  MessageCircle,
  Paperclip,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  Shield,
  SmilePlus,
  UserCheck,
  UserPlus,
  Users,
  X,
  Pencil,
  Trash2,
  Forward,
  Sliders,
} from 'lucide-react';
import {
  WahaBase64Media,
  WahaChatMessage,
  WahaChatOverview,
  WahaContact,
  WahaGroup,
  WahaGroupParticipant,
  deleteWahaMessage,
  editWahaMessage,
  extractWahaGroupParticipants,
  forwardWahaMessageWorkaround,
  getWahaChatMessages,
  getWahaChatsOverview,
  getWahaContactAbout,
  getWahaContactProfilePic,
  getWahaContacts,
  getWahaGroupDetails,
  getWahaGroupInviteCode,
  getWahaGroups,
  isWahaAbortError,
  refreshWahaGroups,
  sendWahaMessage,
  sendWahaReaction,
  sendWahaSeen,
} from '../../utils/wahaClient';
import {
  cleanWhatsAppNumber,
  getWahaConfig,
  extractPhoneFromChatId,
  resolveWahaContactTarget,
} from '../../utils/apiConfig';
import { DynamicBlastContact } from '../../utils/blastContactParser';
import {
  WahaPanelConnectionState,
  WahaSessionGuardBanner,
  useModalEscape,
} from './WahaPanelShared';
import {
  WahaMediaAttachmentBox,
  WahaMediaAttachmentType,
  resolveWahaSendMediaType,
} from './WahaMediaAttachmentBox';
import { WahaGroupsProModal } from './WahaGroupsProModal';

const normalizePhoneNumber = (raw: string): string =>
  !raw || raw.includes('@') ? '' : cleanWhatsAppNumber(raw);

const INBOX_TIME_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  hour: '2-digit',
  minute: '2-digit',
});
const CONTACTS_SERVER_PAGE_SIZE = 200;
const CONTACTS_RENDER_PAGE_SIZE = 60;
const CHATS_FETCH_LIMIT = 40;
const PARTICIPANTS_PAGE_SIZE = 100;
const STORAGE_AUTO_SEEN_KEY = 'waha_inbox_auto_seen_v1';
const QUICK_REACTIONS = ['👍', '❤️', '😂', '🙏', '🎉', '✅'] as const;

function formatInboxTime(timestampSec?: number): string {
  if (!timestampSec) return '';
  const ms = timestampSec > 1e12 ? timestampSec : timestampSec * 1000;
  return INBOX_TIME_FORMATTER.format(new Date(ms));
}

function getInitials(label: string): string {
  const cleaned = (label || 'WA').trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return cleaned.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'WA';
}

function loadAutoSeenPreference(): boolean {
  try {
    return localStorage.getItem(STORAGE_AUTO_SEEN_KEY) === 'true';
  } catch {
    return false;
  }
}

interface ReplyTargetPreview {
  id: string;
  body: string;
  senderLabel: string;
}

interface ContactProfileInspection {
  targetId: string;
  displayName: string;
  displayPhone: string;
  isGroup: boolean;
  loading: boolean;
  about: string | null;
  aboutError?: string;
  profilePictureURL: string | null;
  picFailed?: boolean;
}

interface ChatListItemProps {
  chat: WahaChatOverview;
  isSelected: boolean;
  onSelect: (chat: WahaChatOverview) => void;
}

const ChatListItem = React.memo<ChatListItemProps>(({ chat, isSelected, onSelect }) => {
  const displayName = chat.name || extractPhoneFromChatId(chat.id);
  const unreadCount = (chat as { unreadCount?: number }).unreadCount;

  return (
    <button
      type="button"
      onClick={() => onSelect(chat)}
      className={`w-full text-left p-3 min-h-[60px] transition-colors cursor-pointer flex items-start gap-2.5 ${
        isSelected ? 'bg-[#1E222B] border-l-2 border-emerald-500' : 'hover:bg-[#16181F]'
      }`}
    >
      <div className="w-10 h-10 rounded-full bg-[#181B22] border border-[#272B35] flex items-center justify-center text-[11px] font-bold text-emerald-300 shrink-0 mt-0.5 overflow-hidden">
        {chat.picture ? (
          <img
            src={chat.picture}
            alt={displayName}
            className="w-full h-full object-cover"
            loading="lazy"
          />
        ) : (
          getInitials(displayName)
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-100 truncate">{displayName}</span>
          <span className="text-[10px] font-mono tabular-nums text-zinc-400 shrink-0">
            {formatInboxTime(chat.lastMessage?.timestamp)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] text-zinc-400 truncate flex items-center gap-1">
            {chat.lastMessage?.fromMe && (
              <CheckCheck className="w-3 h-3 text-blue-400 shrink-0" />
            )}
            <span className="truncate">
              {chat.lastMessage?.body || '[Media / Pesan Non-Teks]'}
            </span>
          </p>
          {typeof unreadCount === 'number' && unreadCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold tabular-nums shrink-0">
              {unreadCount}
            </span>
          )}
        </div>
      </div>
    </button>
  );
});

interface MessageBubbleProps {
  message: WahaChatMessage;
  senderLabel: string;
  activeReaction?: string;
  isReactionPickerOpen: boolean;
  isReacting: boolean;
  isMutating?: boolean;
  onToggleReactionPicker: (messageId: string) => void;
  onSelectReaction: (messageId: string, emoji: string) => void;
  onReplyMessage: (target: ReplyTargetPreview) => void;
  onEditMessage?: (msg: WahaChatMessage) => void;
  onDeleteMessage?: (msg: WahaChatMessage) => void;
  onForwardMessage?: (msg: WahaChatMessage) => void;
}

const MessageBubble = React.memo<MessageBubbleProps>(
  ({
    message: m,
    senderLabel,
    activeReaction,
    isReactionPickerOpen,
    isReacting,
    isMutating,
    onToggleReactionPicker,
    onSelectReaction,
    onReplyMessage,
    onEditMessage,
    onDeleteMessage,
    onForwardMessage,
  }) => {
    const previewBody = m.body || (m.hasMedia ? `[Media: ${m.media?.filename || 'Lampiran'}]` : '[Pesan]');

    return (
      <div className={`group flex flex-col ${m.fromMe ? 'items-end' : 'items-start'} gap-1`}>
        <div
          className={`relative max-w-[88%] sm:max-w-[80%] px-3 py-2 rounded-2xl text-xs whitespace-pre-wrap break-words leading-relaxed border ${
            m.fromMe
              ? 'bg-emerald-950/60 border-emerald-700/60 text-zinc-100 rounded-tr-xs'
              : 'bg-[#181B22] border-[#272B35] text-zinc-100 rounded-tl-xs'
          }`}
        >
          {m.hasMedia && (
            <div className="mb-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#13151B] border border-[#262A34] text-[10px] font-mono text-zinc-300 max-w-full">
              <Paperclip className="w-3 h-3 text-emerald-400 shrink-0" />
              <span className="truncate">{m.media?.filename || 'Lampiran Media'}</span>
            </div>
          )}
          <p>{m.body || (m.hasMedia ? '' : '[Pesan Non-Teks]')}</p>
          <div className="flex items-center justify-end gap-1.5 mt-1">
            {activeReaction && (
              <button
                type="button"
                onClick={() => onSelectReaction(m.id, activeReaction)}
                title="Klik untuk menghapus reaksi ini"
                className="px-1.5 py-0.5 rounded-full bg-[#13151B] border border-[#272B35] text-xs leading-none cursor-pointer hover:border-emerald-500"
              >
                {activeReaction}
              </button>
            )}
            {m.timestamp && (
              <span className="text-[10px] text-zinc-400 font-mono tabular-nums">
                {formatInboxTime(m.timestamp)}
              </span>
            )}
            {m.fromMe && (
              <CheckCheck
                className={`w-3 h-3 shrink-0 ${
                  m.ackName === 'READ' || m.ackName === 'PLAYED'
                    ? 'text-blue-400'
                    : 'text-zinc-400'
                }`}
              />
            )}
          </div>
        </div>

        {/* Bubble Quick Actions (Tap-friendly on Mobile, subtle hover/focus on Desktop) */}
        <div
          className={`flex flex-wrap items-center gap-1 text-[10px] transition-opacity ${
            isReactionPickerOpen
              ? 'opacity-100'
              : 'opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100'
          }`}
        >
          <button
            type="button"
            onClick={() =>
              onReplyMessage({
                id: m.id,
                body: previewBody,
                senderLabel: m.fromMe ? 'Anda' : senderLabel,
              })
            }
            className="px-2 py-1 min-h-[28px] rounded-md bg-[#16181F] hover:bg-[#1E222B] border border-[#272B35] text-zinc-300 hover:text-emerald-300 flex items-center gap-1 cursor-pointer transition-colors"
            title="Balas kutip pesan ini (replyTo)"
          >
            <Reply className="w-3 h-3" />
            <span>Balas</span>
          </button>
          <button
            type="button"
            disabled={isReacting}
            onClick={() => onToggleReactionPicker(m.id)}
            className={`px-2 py-1 min-h-[28px] rounded-md border flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50 ${
              isReactionPickerOpen
                ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300'
                : 'bg-[#16181F] hover:bg-[#1E222B] border-[#272B35] text-zinc-300 hover:text-emerald-300'
            }`}
            title="Kirim reaksi emoji ke pesan ini"
          >
            {isReacting ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <SmilePlus className="w-3 h-3" />
            )}
            <span>Reaksi</span>
          </button>
          {onForwardMessage && (
            <button
              type="button"
              disabled={isMutating}
              onClick={() => onForwardMessage(m)}
              className="px-2 py-1 min-h-[28px] rounded-md bg-[#16181F] hover:bg-[#1E222B] border border-[#272B35] text-zinc-300 hover:text-sky-300 flex items-center gap-1 cursor-pointer disabled:opacity-50"
              title="Teruskan pesan ke kontak lain (GOWS Re-send Workaround)"
            >
              <Forward className="w-3 h-3" />
              <span>Teruskan</span>
            </button>
          )}
          {m.fromMe && m.body && onEditMessage && (
            <button
              type="button"
              disabled={isMutating}
              onClick={() => onEditMessage(m)}
              className="px-2 py-1 min-h-[28px] rounded-md bg-[#16181F] hover:bg-[#1E222B] border border-[#272B35] text-zinc-300 hover:text-amber-300 flex items-center gap-1 cursor-pointer disabled:opacity-50"
              title="Edit isi pesan terkirim"
            >
              <Pencil className="w-3 h-3" />
              <span>Edit</span>
            </button>
          )}
          {onDeleteMessage && (
            <button
              type="button"
              disabled={isMutating}
              onClick={() => onDeleteMessage(m)}
              className="px-2 py-1 min-h-[28px] rounded-md bg-[#16181F] hover:bg-rose-950/60 border border-[#272B35] text-zinc-300 hover:text-rose-300 flex items-center gap-1 cursor-pointer disabled:opacity-50"
              title="Hapus pesan untuk semua"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Quick Emoji Reaction Bar */}
        {isReactionPickerOpen && (
          <div
            className="flex items-center gap-1 px-2 py-1.5 rounded-full bg-[#16181F] border border-[#272B35] shadow-lg"
            role="group"
            aria-label="Pilih reaksi emoji"
          >
            {QUICK_REACTIONS.map((emoji) => {
              const isChosen = activeReaction === emoji;
              return (
                <button
                  key={emoji}
                  type="button"
                  disabled={isReacting}
                  onClick={() => onSelectReaction(m.id, emoji)}
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-sm cursor-pointer transition-transform active:scale-90 ${
                    isChosen
                      ? 'bg-emerald-950/60 border border-emerald-700/60 scale-105'
                      : 'hover:bg-[#1E222B]'
                  }`}
                  title={isChosen ? `Hapus reaksi ${emoji}` : `Reaksi ${emoji}`}
                >
                  {emoji}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }
);

interface QuickReplyPayload {
  text: string;
  replyTo?: string;
  mediaUrl?: string;
  mediaFile?: WahaBase64Media | null;
  mediaType?: 'auto' | 'image' | 'file' | 'video' | 'voice';
}

interface QuickReplyBarProps {
  selectedChatId: string;
  isSendingReply: boolean;
  replyingTo: ReplyTargetPreview | null;
  onClearReplyTo: () => void;
  onSendReply: (payload: QuickReplyPayload) => Promise<boolean>;
  onShowToast: (msg: string, type?: 'success' | 'info' | 'error') => void;
}

const QuickReplyBar = React.memo<QuickReplyBarProps>(
  ({
    selectedChatId,
    isSendingReply,
    replyingTo,
    onClearReplyTo,
    onSendReply,
    onShowToast,
  }) => {
    const [text, setText] = useState('');
    const [showAttachment, setShowAttachment] = useState(false);
    const [mediaUrl, setMediaUrl] = useState('');
    const [mediaFile, setMediaFile] = useState<WahaBase64Media | null>(null);
    const [mediaType, setMediaType] = useState<WahaMediaAttachmentType>('image');
    const inputRef = useRef<HTMLInputElement | null>(null);

    useEffect(() => {
      setText('');
      setShowAttachment(false);
      setMediaUrl('');
      setMediaFile(null);
      setMediaType('image');
    }, [selectedChatId]);

    useEffect(() => {
      if (replyingTo) {
        inputRef.current?.focus();
      }
    }, [replyingTo]);

    const hasMediaPayload =
      showAttachment && mediaType !== 'none' && Boolean(mediaFile || mediaUrl.trim());
    const canSubmit = !isSendingReply && (Boolean(text.trim()) || hasMediaPayload);

    const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!canSubmit) return;
      const sent = await onSendReply({
        text: text.trim(),
        replyTo: replyingTo?.id,
        mediaUrl: hasMediaPayload && !mediaFile ? mediaUrl.trim() : undefined,
        mediaFile: hasMediaPayload ? mediaFile : null,
        mediaType: hasMediaPayload ? resolveWahaSendMediaType(mediaType) : undefined,
      });
      if (sent) {
        setText('');
        setMediaUrl('');
        setMediaFile(null);
        setShowAttachment(false);
        onClearReplyTo();
      }
    };

    return (
      <div className="border-t border-[#262A34] bg-[#16181F] sticky bottom-0 z-10 shrink-0">
        {/* Quote-Reply Banner */}
        {replyingTo && (
          <div className="px-3 py-2 border-b border-[#262A34] bg-[#181B22] flex items-center justify-between gap-2 text-xs">
            <div className="min-w-0 border-l-2 border-emerald-500 pl-2.5">
              <p className="text-[10px] font-semibold text-emerald-400 truncate">
                Membalas {replyingTo.senderLabel}
              </p>
              <p className="text-[11px] text-zinc-300 truncate">{replyingTo.body}</p>
            </div>
            <button
              type="button"
              onClick={onClearReplyTo}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-[#1E222B] shrink-0 cursor-pointer"
              title="Batalkan kutip balasan"
              aria-label="Batalkan kutip balasan"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Collapsible Media Attachment Picker */}
        {showAttachment && (
          <div className="p-2.5 border-b border-[#262A34] bg-[#13151B]">
            <WahaMediaAttachmentBox
              compact
              mediaUrl={mediaUrl}
              onMediaUrlChange={setMediaUrl}
              mediaFile={mediaFile}
              onMediaFileChange={setMediaFile}
              mediaType={mediaType}
              onMediaTypeChange={(next) => {
                setMediaType(next);
                if (next === 'none') {
                  setShowAttachment(false);
                }
              }}
              disabled={isSendingReply}
              onShowToast={onShowToast}
            />
          </div>
        )}

        {/* Composer Form */}
        <form onSubmit={(e) => void handleSubmit(e)} className="p-2.5 flex items-center gap-2">
          <button
            type="button"
            disabled={isSendingReply}
            onClick={() => {
              setShowAttachment((prev) => {
                const next = !prev;
                if (next && mediaType === 'none') {
                  setMediaType('image');
                }
                return next;
              });
            }}
            className={`p-2 min-h-[40px] min-w-[40px] rounded-lg border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
              showAttachment || hasMediaPayload
                ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300'
                : 'bg-[#1E222B] hover:bg-zinc-800 border-[#272B35] text-zinc-300'
            }`}
            title="Lampirkan gambar, dokumen, video, atau voice note"
            aria-label="Lampirkan media"
          >
            <Paperclip className="w-4 h-4" />
          </button>

          <input
            ref={inputRef}
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              hasMediaPayload
                ? 'Tambahkan keterangan media (opsional)...'
                : replyingTo
                ? 'Ketik balasan kutipan...'
                : 'Ketik balasan cepat...'
            }
            className="flex-1 min-w-0 px-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            disabled={!canSubmit}
            className="px-3.5 sm:px-4 py-2 min-h-[40px] rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
          >
            {isSendingReply ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">Kirim</span>
          </button>
        </form>
      </div>
    );
  }
);

interface WahaInboxContactsPanelProps {
  mode: 'contacts' | 'inbox';
  activeSession: string;
  sessionStatus?: string;
  serverOnline?: boolean;
  connectionState?: WahaPanelConnectionState;
  onNavigateTab?: (tab: 'devices' | 'settings') => void;
  onQuickSendTo: (targetChatIdOrPhone: string) => void;
  onAddContactsToBroadcast: (items: DynamicBlastContact[]) => void;
  onSaveAsNote?: (title: string, content: string, tag?: 'umum' | 'todo') => void;
  onShowToast: (msg: string, type?: 'success' | 'info' | 'error') => void;
}

export const WahaInboxContactsPanel = React.memo<WahaInboxContactsPanelProps>(({
  mode,
  activeSession,
  sessionStatus,
  serverOnline = true,
  connectionState,
  onNavigateTab,
  onQuickSendTo,
  onAddContactsToBroadcast,
  onSaveAsNote,
  onShowToast,
}) => {
  // === ALL HOOKS UNCONDITIONAL AT TOP ===

  // Contacts & Groups State
  const [subTab, setSubTab] = useState<'contacts' | 'groups'>('contacts');
  const [contacts, setContacts] = useState<WahaContact[]>([]);
  const [contactsHasMore, setContactsHasMore] = useState(false);
  const [visibleContactsLimit, setVisibleContactsLimit] = useState(CONTACTS_RENDER_PAGE_SIZE);
  const [groups, setGroups] = useState<WahaGroup[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoadingContacts, setIsLoadingContacts] = useState(false);
  const [inviteLoadingGroupId, setInviteLoadingGroupId] = useState<string | null>(null);
  const [copiedInviteGroupId, setCopiedInviteGroupId] = useState<string | null>(null);

  // Extract Group Participants Modal State
  const [inspectingGroup, setInspectingGroup] = useState<{
    group: WahaGroup;
    title: string;
    participants: WahaGroupParticipant[];
  } | null>(null);
  const [loadingGroupId, setLoadingGroupId] = useState<string | null>(null);
  const [selectedParticipantTargets, setSelectedParticipantTargets] = useState<string[]>([]);
  const [participantSearch, setParticipantSearch] = useState('');
  const [participantsVisibleLimit, setParticipantsVisibleLimit] = useState(PARTICIPANTS_PAGE_SIZE);

  // Contact Profile & Bio Inspector State (shared across Contacts & Inbox)
  const [profileInspection, setProfileInspection] = useState<ContactProfileInspection | null>(null);
  const [copiedProfilePhone, setCopiedProfilePhone] = useState(false);
  const [groupsProTarget, setGroupsProTarget] = useState<WahaGroup | null>(null);
  const [busyMsgActionId, setBusyMsgActionId] = useState<string | null>(null);

  // Inbox / Chats State
  const [chats, setChats] = useState<WahaChatOverview[]>([]);
  const [chatSearch, setChatSearch] = useState('');
  const [selectedChat, setSelectedChat] = useState<WahaChatOverview | null>(null);
  const [messages, setMessages] = useState<WahaChatMessage[]>([]);
  const [isLoadingChats, setIsLoadingChats] = useState(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [autoMarkSeen, setAutoMarkSeen] = useState<boolean>(loadAutoSeenPreference);
  const [isMarkingSeen, setIsMarkingSeen] = useState(false);
  const [replyingTo, setReplyingTo] = useState<ReplyTargetPreview | null>(null);
  const [openReactionMsgId, setOpenReactionMsgId] = useState<string | null>(null);
  const [reactingMsgId, setReactingMsgId] = useState<string | null>(null);
  const [messageReactions, setMessageReactions] = useState<Record<string, string>>({});
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const deferredSearchQuery = useDeferredValue(searchQuery);
  const deferredChatSearch = useDeferredValue(chatSearch);
  const deferredParticipantSearch = useDeferredValue(participantSearch);

  const isMountedRef = useRef(true);
  const contactsCountRef = useRef(0);
  contactsCountRef.current = contacts.length;
  const loadedContactsKeysRef = useRef<Set<string>>(new Set());
  const loadedChatsSessionRef = useRef<string | null>(null);
  const prevSessionRef = useRef<string>(activeSession);
  const contactsAbortRef = useRef<AbortController | null>(null);
  const chatsAbortRef = useRef<AbortController | null>(null);
  const threadAbortRef = useRef<AbortController | null>(null);
  const participantsAbortRef = useRef<AbortController | null>(null);
  const replyAbortRef = useRef<AbortController | null>(null);
  const profileAbortRef = useRef<AbortController | null>(null);
  const inviteAbortRef = useRef<AbortController | null>(null);
  const seenAbortRef = useRef<AbortController | null>(null);
  const inviteCopiedTimerRef = useRef<number | null>(null);
  const profileCopiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      contactsAbortRef.current?.abort();
      chatsAbortRef.current?.abort();
      threadAbortRef.current?.abort();
      participantsAbortRef.current?.abort();
      replyAbortRef.current?.abort();
      profileAbortRef.current?.abort();
      inviteAbortRef.current?.abort();
      seenAbortRef.current?.abort();
      if (inviteCopiedTimerRef.current !== null) window.clearTimeout(inviteCopiedTimerRef.current);
      if (profileCopiedTimerRef.current !== null) window.clearTimeout(profileCopiedTimerRef.current);
    };
  }, []);

  const closeInspectingGroup = useCallback(() => setInspectingGroup(null), []);
  useModalEscape(Boolean(inspectingGroup), closeInspectingGroup);

  const closeProfileInspection = useCallback(() => {
    profileAbortRef.current?.abort();
    setProfileInspection(null);
  }, []);
  useModalEscape(Boolean(profileInspection), closeProfileInspection);

  const isSessionReady = useMemo(() => {
    const isConnected =
      connectionState === 'connected' || (connectionState === undefined && serverOnline);
    if (!isConnected) return false;
    return !sessionStatus || sessionStatus === 'WORKING';
  }, [connectionState, serverOnline, sessionStatus]);

  // Clear stale directory & inbox state when activeSession switches
  useEffect(() => {
    if (prevSessionRef.current === activeSession) return;
    prevSessionRef.current = activeSession;
    contactsAbortRef.current?.abort();
    chatsAbortRef.current?.abort();
    threadAbortRef.current?.abort();
    participantsAbortRef.current?.abort();
    profileAbortRef.current?.abort();
    inviteAbortRef.current?.abort();
    seenAbortRef.current?.abort();
    loadedContactsKeysRef.current.clear();
    loadedChatsSessionRef.current = null;
    setContacts([]);
    setContactsHasMore(false);
    setGroups([]);
    setSelectedGroupIds([]);
    setInspectingGroup(null);
    setProfileInspection(null);
    setChats([]);
    setSelectedChat(null);
    setMessages([]);
    setReplyingTo(null);
    setOpenReactionMsgId(null);
    setMessageReactions({});
  }, [activeSession]);

  useEffect(() => {
    setVisibleContactsLimit(CONTACTS_RENDER_PAGE_SIZE);
  }, [deferredSearchQuery, subTab, activeSession]);

  useEffect(() => {
    setParticipantsVisibleLimit(PARTICIPANTS_PAGE_SIZE);
  }, [deferredParticipantSearch, inspectingGroup]);

  const handleToggleAutoSeen = useCallback((checked: boolean) => {
    setAutoMarkSeen(checked);
    try {
      localStorage.setItem(STORAGE_AUTO_SEEN_KEY, checked ? 'true' : 'false');
    } catch {}
  }, []);

  const loadContactsAndGroups = useCallback(
    async (refreshGroupServer = false, appendMore = false) => {
      contactsAbortRef.current?.abort();
      const controller = new AbortController();
      contactsAbortRef.current = controller;

      setIsLoadingContacts(true);
      try {
        if (subTab === 'contacts') {
          const offset = appendMore ? contactsCountRef.current : 0;
          const data = await getWahaContacts(
            activeSession,
            CONTACTS_SERVER_PAGE_SIZE,
            offset,
            undefined,
            controller.signal
          );
          if (controller.signal.aborted || !isMountedRef.current) return;
          if (appendMore) {
            setContacts((prev) => {
              const seen = new Set(prev.map((x) => x.id));
              const next = data.filter((x) => !seen.has(x.id));
              return next.length > 0 ? [...prev, ...next] : prev;
            });
          } else {
            setContacts(data);
          }
          setContactsHasMore(data.length >= CONTACTS_SERVER_PAGE_SIZE);
          loadedContactsKeysRef.current.add(`${activeSession}:contacts`);
        } else {
          if (refreshGroupServer) {
            await refreshWahaGroups(activeSession).catch(() => {});
            if (controller.signal.aborted || !isMountedRef.current) return;
          }
          const data = await getWahaGroups(activeSession, undefined, controller.signal);
          if (controller.signal.aborted || !isMountedRef.current) return;
          setGroups(data);
          loadedContactsKeysRef.current.add(`${activeSession}:groups`);
        }
      } catch (err: any) {
        if (isWahaAbortError(err) || controller.signal.aborted || !isMountedRef.current) return;
        onShowToast(err?.message || 'Gagal memuat kontak/grup dari WAHA', 'error');
      } finally {
        if (contactsAbortRef.current === controller) {
          contactsAbortRef.current = null;
          if (isMountedRef.current) setIsLoadingContacts(false);
        }
      }
    },
    [activeSession, subTab, onShowToast]
  );

  const loadChatsOverview = useCallback(async () => {
    chatsAbortRef.current?.abort();
    const controller = new AbortController();
    chatsAbortRef.current = controller;

    setIsLoadingChats(true);
    try {
      const data = await getWahaChatsOverview(
        activeSession,
        CHATS_FETCH_LIMIT,
        0,
        undefined,
        controller.signal
      );
      if (controller.signal.aborted || !isMountedRef.current) return;
      setChats(data);
      loadedChatsSessionRef.current = activeSession;
    } catch (err: any) {
      if (isWahaAbortError(err) || controller.signal.aborted || !isMountedRef.current) return;
      onShowToast(err?.message || 'Gagal memuat daftar chat dari WAHA', 'error');
    } finally {
      if (chatsAbortRef.current === controller) {
        chatsAbortRef.current = null;
        if (isMountedRef.current) setIsLoadingChats(false);
      }
    }
  }, [activeSession, onShowToast]);

  const handleMarkChatSeen = useCallback(
    async (chatId: string, latestIncomingMsgId?: string, silent = false) => {
      seenAbortRef.current?.abort();
      const controller = new AbortController();
      seenAbortRef.current = controller;

      if (!silent) setIsMarkingSeen(true);
      try {
        const res = await sendWahaSeen(
          {
            session: activeSession,
            chatId,
            messageId: latestIncomingMsgId,
          },
          undefined,
          controller.signal
        );
        if (controller.signal.aborted || !isMountedRef.current) return;
        if (res.ok) {
          setChats((prev) =>
            prev.map((c) => (c.id === chatId ? { ...c, unreadCount: 0 } : c))
          );
          if (!silent) {
            onShowToast('Percakapan ditandai telah dibaca.', 'success');
          }
        } else if (!silent) {
          onShowToast(res.error || 'Gagal menandai dibaca di WAHA.', 'error');
        }
      } finally {
        if (seenAbortRef.current === controller) {
          seenAbortRef.current = null;
          if (!silent && isMountedRef.current) setIsMarkingSeen(false);
        }
      }
    },
    [activeSession, onShowToast]
  );

  const loadThreadMessages = useCallback(
    async (chat: WahaChatOverview) => {
      threadAbortRef.current?.abort();
      const controller = new AbortController();
      threadAbortRef.current = controller;

      setSelectedChat(chat);
      setReplyingTo(null);
      setOpenReactionMsgId(null);
      setIsLoadingMessages(true);
      try {
        const list = await getWahaChatMessages(
          chat.id,
          activeSession,
          35,
          undefined,
          controller.signal
        );
        if (controller.signal.aborted || !isMountedRef.current) return;
        const sorted = [...list].sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        setMessages(sorted);

        if (autoMarkSeen) {
          const lastIncoming = [...sorted].reverse().find((m) => !m.fromMe && m.id);
          void handleMarkChatSeen(chat.id, lastIncoming?.id, true);
        }
      } catch (err: any) {
        if (isWahaAbortError(err) || controller.signal.aborted || !isMountedRef.current) return;
        setMessages([]);
        onShowToast(err?.message || 'Gagal memuat riwayat pesan chat', 'error');
      } finally {
        if (threadAbortRef.current === controller) {
          threadAbortRef.current = null;
          if (isMountedRef.current) setIsLoadingMessages(false);
        }
      }
    },
    [activeSession, autoMarkSeen, handleMarkChatSeen, onShowToast]
  );

  // Auto-fetch only when gateway + active session are WORKING, avoiding duplicate fetches on tab toggle
  useEffect(() => {
    if (!isSessionReady) return;
    if (mode === 'contacts') {
      const key = `${activeSession}:${subTab}`;
      if (!loadedContactsKeysRef.current.has(key)) {
        void loadContactsAndGroups(false, false);
      }
    } else if (loadedChatsSessionRef.current !== activeSession) {
      void loadChatsOverview();
    }
  }, [
    mode,
    subTab,
    activeSession,
    isSessionReady,
    loadContactsAndGroups,
    loadChatsOverview,
  ]);

  useEffect(() => {
    if (!isLoadingMessages && messages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [isLoadingMessages, messages.length]);

  const filteredContacts = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) =>
      `${c.name || ''} ${c.pushname || ''} ${c.number || ''} ${c.id}`
        .toLowerCase()
        .includes(q)
    );
  }, [contacts, deferredSearchQuery]);

  const visibleContacts = useMemo(
    () => filteredContacts.slice(0, visibleContactsLimit),
    [filteredContacts, visibleContactsLimit]
  );

  const filteredGroups = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) =>
      `${g.subject || ''} ${g.name || ''} ${g.id}`.toLowerCase().includes(q)
    );
  }, [groups, deferredSearchQuery]);

  const filteredChats = useMemo(() => {
    const q = deferredChatSearch.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter((chat) =>
      `${chat.name || ''} ${chat.id} ${chat.lastMessage?.body || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [chats, deferredChatSearch]);

  const filteredParticipants = useMemo(() => {
    if (!inspectingGroup) return [];
    const q = deferredParticipantSearch.trim().toLowerCase();
    if (!q) return inspectingGroup.participants;
    return inspectingGroup.participants.filter((p) =>
      `${p.displayPhone} ${p.target} ${p.role}`.toLowerCase().includes(q)
    );
  }, [inspectingGroup, deferredParticipantSearch]);

  const visibleParticipants = useMemo(
    () => filteredParticipants.slice(0, participantsVisibleLimit),
    [filteredParticipants, participantsVisibleLimit]
  );

  const contactNameByDigits = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of contacts) {
      const resolved = resolveWahaContactTarget(c.id, c.number);
      const digits = normalizePhoneNumber(resolved.target);
      const label = (c.name || c.pushname || c.shortName || '').trim();
      if (digits && label) {
        map.set(digits, label);
      }
    }
    return map;
  }, [contacts]);

  const lastIncomingMessageId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (!messages[i].fromMe && messages[i].id) return messages[i].id;
    }
    return undefined;
  }, [messages]);

  // === HANDLERS ===

  const handleInspectContactProfile = useCallback(
    async (opts: { targetId: string; displayName: string; displayPhone: string }) => {
      profileAbortRef.current?.abort();
      const controller = new AbortController();
      profileAbortRef.current = controller;

      const isGroup = opts.targetId.endsWith('@g.us');
      setCopiedProfilePhone(false);
      setProfileInspection({
        targetId: opts.targetId,
        displayName: opts.displayName,
        displayPhone: opts.displayPhone,
        isGroup,
        loading: !isGroup,
        about: null,
        profilePictureURL: null,
      });

      if (isGroup) return;

      try {
        const [aboutRes, picRes] = await Promise.all([
          getWahaContactAbout(activeSession, opts.targetId, undefined, controller.signal),
          getWahaContactProfilePic(activeSession, opts.targetId, undefined, controller.signal),
        ]);
        if (controller.signal.aborted || !isMountedRef.current) return;
        setProfileInspection((prev) =>
          prev && prev.targetId === opts.targetId
            ? {
                ...prev,
                loading: false,
                about: aboutRes.ok ? aboutRes.about || '' : null,
                aboutError: aboutRes.ok ? undefined : aboutRes.error,
                profilePictureURL: picRes.ok ? picRes.profilePictureURL || null : null,
              }
            : prev
        );
      } catch (err: any) {
        if (isWahaAbortError(err) || controller.signal.aborted || !isMountedRef.current) return;
        setProfileInspection((prev) =>
          prev
            ? {
                ...prev,
                loading: false,
                aboutError: err?.message || 'Gagal memuat profil kontak.',
              }
            : null
        );
      } finally {
        if (profileAbortRef.current === controller) {
          profileAbortRef.current = null;
        }
      }
    },
    [activeSession]
  );

  const handleCopyGroupInviteLink = useCallback(
    async (groupId: string, groupTitle: string) => {
      inviteAbortRef.current?.abort();
      const controller = new AbortController();
      inviteAbortRef.current = controller;

      setInviteLoadingGroupId(groupId);
      try {
        const res = await getWahaGroupInviteCode(activeSession, groupId, undefined, controller.signal);
        if (controller.signal.aborted || !isMountedRef.current) return;
        if (!res.ok || !res.inviteUrl) {
          onShowToast(
            res.error || 'Gagal mengambil link undangan grup (pastikan Anda admin grup).',
            'error'
          );
          return;
        }

        try {
          await navigator.clipboard.writeText(res.inviteUrl);
          setCopiedInviteGroupId(groupId);
          if (inviteCopiedTimerRef.current !== null) {
            window.clearTimeout(inviteCopiedTimerRef.current);
          }
          inviteCopiedTimerRef.current = window.setTimeout(() => {
            if (isMountedRef.current) setCopiedInviteGroupId(null);
            inviteCopiedTimerRef.current = null;
          }, 2200);
          onShowToast(`Link undangan "${groupTitle}" disalin: ${res.inviteUrl}`, 'success');
        } catch {
          onShowToast(`Link undangan "${groupTitle}": ${res.inviteUrl}`, 'info');
        }
      } finally {
        if (inviteAbortRef.current === controller) {
          inviteAbortRef.current = null;
          if (isMountedRef.current) setInviteLoadingGroupId(null);
        }
      }
    },
    [activeSession, onShowToast]
  );

  const handleExtractGroupParticipants = async (group: WahaGroup) => {
    participantsAbortRef.current?.abort();
    const controller = new AbortController();
    participantsAbortRef.current = controller;

    const title = group.subject || group.name || group.id;
    setLoadingGroupId(group.id);
    setParticipantSearch('');
    try {
      const detail = await getWahaGroupDetails(group.id, activeSession, undefined, controller.signal);
      if (controller.signal.aborted || !isMountedRef.current) return;
      const participants = extractWahaGroupParticipants(detail);
      setInspectingGroup({
        group: detail,
        title: detail.subject || detail.name || title,
        participants,
      });
      setSelectedParticipantTargets(participants.map((p) => p.target));
      if (participants.length === 0) {
        onShowToast('Grup tidak mengembalikan daftar anggota pada respon WAHA.', 'info');
      }
    } catch (err: any) {
      if (isWahaAbortError(err) || controller.signal.aborted || !isMountedRef.current) return;
      onShowToast(err?.message || 'Gagal mengambil anggota grup dari WAHA', 'error');
    } finally {
      if (participantsAbortRef.current === controller) {
        participantsAbortRef.current = null;
        if (isMountedRef.current) setLoadingGroupId(null);
      }
    }
  };

  const handlePushExtractedParticipantsToBroadcast = () => {
    if (!inspectingGroup) return;
    const chosen = inspectingGroup.participants.filter((p) =>
      selectedParticipantTargets.includes(p.target)
    );
    if (chosen.length === 0) {
      onShowToast('Pilih minimal 1 anggota grup untuk dimasukkan ke Broadcast.', 'error');
      return;
    }

    const mapped: DynamicBlastContact[] = chosen.map((p) => {
      const digits = normalizePhoneNumber(p.target);
      const resolvedName = (digits && contactNameByDigits.get(digits)) || p.displayPhone;
      return {
        id: `grp-mem-${inspectingGroup.group.id}-${p.target}`,
        name: resolvedName,
        phone: p.target,
        cleanPhone: p.target,
        category: `Anggota: ${inspectingGroup.title}`,
        variables: {
          nama: resolvedName,
          nomor: p.target,
          kategori: inspectingGroup.title,
          grup: inspectingGroup.title,
          peran: p.role,
        },
        selected: true,
        status: 'pending',
      };
    });

    setInspectingGroup(null);
    onAddContactsToBroadcast(mapped);
  };

  const handleToggleReactionPicker = useCallback((messageId: string) => {
    setOpenReactionMsgId((prev) => (prev === messageId ? null : messageId));
  }, []);

  const handleSendMessageReaction = useCallback(
    async (messageId: string, emoji: string) => {
      if (!messageId) return;
      const prevEmoji = messageReactions[messageId];
      const nextEmoji = prevEmoji === emoji ? '' : emoji;
      setReactingMsgId(messageId);
      setOpenReactionMsgId(null);
      try {
        const res = await sendWahaReaction({
          session: activeSession,
          messageId,
          reaction: nextEmoji,
        });
        if (!isMountedRef.current) return;
        if (res.ok) {
          setMessageReactions((prev) => {
            const copy = { ...prev };
            if (nextEmoji) copy[messageId] = nextEmoji;
            else delete copy[messageId];
            return copy;
          });
          onShowToast(
            nextEmoji ? `Reaksi ${nextEmoji} terkirim.` : 'Reaksi dihapus.',
            'success'
          );
        } else {
          onShowToast(res.error || 'Gagal mengirim reaksi emoji.', 'error');
        }
      } finally {
        if (isMountedRef.current) setReactingMsgId(null);
      }
    },
    [activeSession, messageReactions, onShowToast]
  );

  const handleSendQuickReply = useCallback(
    async (payload: QuickReplyPayload): Promise<boolean> => {
      if (!selectedChat) return false;
      const hasMedia = Boolean(payload.mediaFile || payload.mediaUrl?.trim());
      if (!payload.text.trim() && !hasMedia) return false;

      replyAbortRef.current?.abort();
      const controller = new AbortController();
      replyAbortRef.current = controller;

      setIsSendingReply(true);
      try {
        const res = await sendWahaMessage(
          {
            session: activeSession,
            target: selectedChat.id,
            recipientName: selectedChat.name || selectedChat.id,
            text: payload.text.trim(),
            replyTo: payload.replyTo,
            mediaUrl: !payload.mediaFile ? payload.mediaUrl : undefined,
            mediaFile: payload.mediaFile || undefined,
            mediaType: payload.mediaType,
            simulateTyping: true,
          },
          undefined,
          controller.signal
        );
        if (controller.signal.aborted || !isMountedRef.current) return false;
        if (res.success) {
          await loadThreadMessages(selectedChat);
          if (isMountedRef.current) {
            onShowToast(
              hasMedia ? 'Lampiran media terkirim di chat.' : 'Balasan terkirim.',
              'success'
            );
          }
          return true;
        }
        onShowToast(res.error || 'Gagal membalas pesan', 'error');
        return false;
      } finally {
        if (replyAbortRef.current === controller) {
          replyAbortRef.current = null;
          if (isMountedRef.current) setIsSendingReply(false);
        }
      }
    },
    [selectedChat, activeSession, loadThreadMessages, onShowToast]
  );

  const handleSaveThreadToNote = async () => {
    if (!selectedChat) return;
    const chatLabel = selectedChat.name || extractPhoneFromChatId(selectedChat.id);
    const lines = messages.map((m) => {
      const timeStr = m.timestamp
        ? formatInboxTime(m.timestamp)
        : '--:--';
      const sender = m.fromMe ? 'Saya' : chatLabel;
      const body = m.body || (m.hasMedia ? '[Lampiran Media]' : '[Pesan]');
      return `[${timeStr}] ${sender}: ${body}`;
    });
    const transcript =
      lines.length > 0
        ? lines.join('\n')
        : selectedChat.lastMessage?.body || `Chat dengan ${chatLabel} (${selectedChat.id})`;

    if (onSaveAsNote) {
      onSaveAsNote(`Chat WA: ${chatLabel}`, transcript, 'umum');
      onShowToast(`Percakapan "${chatLabel}" disimpan ke Catatan.`, 'success');
      return;
    }

    try {
      await navigator.clipboard.writeText(transcript);
      onShowToast(`Transkrip chat "${chatLabel}" disalin ke clipboard.`, 'info');
    } catch {
      onShowToast('Tidak dapat menyimpan percakapan.', 'error');
    }
  };

  /* ================= SHARED CONTACT PROFILE & BIO MODAL ================= */
  const renderProfileInspectorModal = () => {
    if (!profileInspection) return null;
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Profil Kontak ${profileInspection.displayName}`}
        className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-xs"
      >
        <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[#13151B] border border-[#262A34] shadow-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#262A34] bg-[#16181F] flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-zinc-100 flex items-center gap-2 truncate">
              <Info className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="truncate">
                {profileInspection.isGroup ? 'Info Grup WhatsApp' : 'Profil & Bio Kontak'}
              </span>
            </h4>
            <button
              type="button"
              onClick={closeProfileInspection}
              className="p-2 min-h-[36px] min-w-[36px] rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-[#1E222B] flex items-center justify-center cursor-pointer"
              aria-label="Tutup profil kontak"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 space-y-4">
            <div className="flex items-center gap-3.5">
              <div className="w-16 h-16 rounded-2xl bg-[#181B22] border border-[#272B35] flex items-center justify-center text-base font-bold text-emerald-300 shrink-0 overflow-hidden">
                {profileInspection.profilePictureURL && !profileInspection.picFailed ? (
                  <img
                    src={profileInspection.profilePictureURL}
                    alt={profileInspection.displayName}
                    onError={() =>
                      setProfileInspection((prev) => (prev ? { ...prev, picFailed: true } : null))
                    }
                    className="w-full h-full object-cover"
                  />
                ) : (
                  getInitials(profileInspection.displayName)
                )}
              </div>
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-bold text-zinc-100 truncate">
                  {profileInspection.displayName}
                </p>
                <p className="text-xs font-mono text-zinc-400 truncate">
                  {profileInspection.displayPhone}
                </p>
                <p className="text-[10px] font-mono text-zinc-500 truncate">
                  {profileInspection.targetId}
                </p>
              </div>
            </div>

            {!profileInspection.isGroup && (
              <div className="p-3 rounded-xl bg-[#16181F] border border-[#272B35] space-y-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Bio / Info WhatsApp
                </span>
                {profileInspection.loading ? (
                  <div className="flex items-center gap-2 text-xs text-zinc-400 py-1">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                    <span>Mengambil bio &amp; foto profil dari WAHA...</span>
                  </div>
                ) : profileInspection.aboutError ? (
                  <p className="text-xs text-amber-300">{profileInspection.aboutError}</p>
                ) : profileInspection.about ? (
                  <p className="text-xs text-zinc-100 whitespace-pre-wrap break-words leading-relaxed">
                    {profileInspection.about}
                  </p>
                ) : (
                  <p className="text-xs text-zinc-500 italic">
                    Bio tidak tersedia atau disembunyikan oleh pengaturan privasi kontak.
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(profileInspection.displayPhone);
                    setCopiedProfilePhone(true);
                    if (profileCopiedTimerRef.current !== null) {
                      window.clearTimeout(profileCopiedTimerRef.current);
                    }
                    profileCopiedTimerRef.current = window.setTimeout(() => {
                      if (isMountedRef.current) setCopiedProfilePhone(false);
                      profileCopiedTimerRef.current = null;
                    }, 1800);
                    onShowToast('Nomor/ID berhasil disalin.', 'success');
                  } catch {}
                }}
                className="flex-1 py-2.5 px-3 min-h-[42px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-xs font-medium text-zinc-200 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedProfilePhone ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedProfilePhone ? 'Tersalin' : 'Salin Nomor'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = profileInspection.targetId;
                  closeProfileInspection();
                  onQuickSendTo(target);
                }}
                className="flex-1 py-2.5 px-3 min-h-[42px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Kirim Pesan</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  /* ================= CONTACTS & GROUPS VIEW ================= */
  if (mode === 'contacts') {
    return (
      <div className="space-y-4 min-w-0">
        <WahaSessionGuardBanner
          connectionState={connectionState}
          serverOnline={serverOnline}
          activeSession={activeSession}
          sessionStatus={sessionStatus}
          onNavigateTab={onNavigateTab}
        />

        {/* Top Bar: Segmented Switcher & Bulk Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="grid grid-cols-2 sm:inline-flex rounded-xl bg-[#181B22] p-1 border border-[#272B35]">
            <button
              type="button"
              onClick={() => setSubTab('contacts')}
              className={`px-3 py-2 min-h-[38px] rounded-lg text-xs cursor-pointer transition-colors tabular-nums ${
                subTab === 'contacts'
                  ? 'bg-[#252934] text-zinc-100 font-semibold border border-[#272B35]'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Kontak WA ({contacts.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('groups')}
              className={`px-3 py-2 min-h-[38px] rounded-lg text-xs cursor-pointer transition-colors tabular-nums ${
                subTab === 'groups'
                  ? 'bg-[#252934] text-zinc-100 font-semibold border border-[#272B35]'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Grup WA ({groups.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isLoadingContacts}
              onClick={() => void loadContactsAndGroups(subTab === 'groups')}
              className="flex-1 sm:flex-none px-3 py-2 min-h-[40px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-xs font-medium text-zinc-200 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-emerald-400 ${isLoadingContacts ? 'animate-spin' : ''}`}
              />
              <span>Muat ({activeSession})</span>
            </button>

            {subTab === 'contacts' && filteredContacts.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const mapped: DynamicBlastContact[] = filteredContacts.map((c) => {
                    const resolved = resolveWahaContactTarget(c.id, c.number);
                    const name = c.name || c.pushname || c.shortName || resolved.display;
                    return {
                      id: `waha-${c.id}`,
                      name,
                      phone: resolved.target,
                      cleanPhone: resolved.target,
                      category: 'Kontak WAHA',
                      variables: { nama: name, nomor: resolved.target, kategori: 'Kontak WAHA' },
                      selected: true,
                      status: 'pending',
                    };
                  });
                  onAddContactsToBroadcast(mapped);
                }}
                className="flex-1 sm:flex-none px-3 py-2 min-h-[40px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors tabular-nums"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Ke Broadcast ({filteredContacts.length})</span>
              </button>
            )}

            {subTab === 'groups' && selectedGroupIds.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const chosenGroups = groups.filter((g) => selectedGroupIds.includes(g.id));
                  const mapped: DynamicBlastContact[] = chosenGroups.map((g) => {
                    const title = g.subject || g.name || g.id;
                    return {
                      id: `grp-${g.id}`,
                      name: `[Grup] ${title}`,
                      phone: g.id,
                      cleanPhone: g.id,
                      category: 'Grup WA',
                      variables: { nama: title, nomor: g.id, kategori: 'Grup WA' },
                      selected: true,
                      status: 'pending',
                    };
                  });
                  setSelectedGroupIds([]);
                  onAddContactsToBroadcast(mapped);
                }}
                className="w-full sm:w-auto px-3 py-2 min-h-[40px] rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors tabular-nums"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Masukkan {selectedGroupIds.length} Grup ke Broadcast</span>
              </button>
            )}
          </div>
        </div>

        {/* Search Input with Clear Button */}
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              subTab === 'contacts'
                ? 'Cari nama atau nomor kontak...'
                : 'Cari nama grup atau JID...'
            }
            className="w-full pl-9 pr-9 py-2.5 min-h-[42px] rounded-xl bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-zinc-400 hover:text-zinc-100 cursor-pointer"
              aria-label="Hapus pencarian"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Directory Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[520px] overflow-y-auto pr-0.5 slim-scrollbar">
          {subTab === 'contacts' ? (
            filteredContacts.length === 0 ? (
              <div className="sm:col-span-2 lg:col-span-3 p-8 rounded-xl border border-dashed border-[#262A34] bg-[#13151B] text-center text-xs text-zinc-500">
                {isLoadingContacts
                  ? 'Mengambil daftar kontak dari WAHA...'
                  : 'Belum ada kontak dimuat. Pastikan perangkat berstatus WORKING lalu klik Muat.'}
              </div>
            ) : (
              visibleContacts.map((c) => {
                const resolved = resolveWahaContactTarget(c.id, c.number);
                const label = c.name || c.pushname || c.shortName || resolved.display;
                return (
                  <div
                    key={c.id}
                    className="p-3 rounded-xl bg-[#13151B] border border-[#262A34] hover:border-[#272B35] flex flex-col justify-between gap-2.5 transition-colors min-w-0"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        void handleInspectContactProfile({
                          targetId: resolved.target,
                          displayName: label,
                          displayPhone: resolved.display,
                        })
                      }
                      className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
                      title="Lihat profil, foto & bio WhatsApp kontak ini"
                    >
                      <div className="w-9 h-9 rounded-full bg-[#181B22] border border-[#272B35] group-hover:border-emerald-500/60 flex items-center justify-center text-[11px] font-bold text-emerald-300 shrink-0 transition-colors">
                        {getInitials(label)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-zinc-100 truncate flex items-center gap-1.5">
                          {c.isMyContact && (
                            <UserCheck
                              className="w-3 h-3 text-emerald-400 shrink-0"
                              aria-label="Kontak tersimpan"
                            />
                          )}
                          <span className="truncate">{label}</span>
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-zinc-400 truncate">
                          {resolved.display}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 pt-2 border-t border-[#262A34]">
                      <button
                        type="button"
                        onClick={() =>
                          void handleInspectContactProfile({
                            targetId: resolved.target,
                            displayName: label,
                            displayPhone: resolved.display,
                          })
                        }
                        className="px-2.5 py-1.5 min-h-[36px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        title="Lihat bio & foto profil"
                      >
                        <Info className="w-3.5 h-3.5 text-blue-400" />
                        <span>Bio</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuickSendTo(resolved.target)}
                        className="flex-1 px-2.5 py-1.5 min-h-[36px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                      >
                        <Send className="w-3 h-3" />
                        <span>Kirim Pesan</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )
          ) : filteredGroups.length === 0 ? (
            <div className="sm:col-span-2 lg:col-span-3 p-8 rounded-xl border border-dashed border-[#262A34] bg-[#13151B] text-center text-xs text-zinc-500">
              {isLoadingContacts
                ? 'Mengambil daftar grup dari WAHA...'
                : 'Belum ada grup WhatsApp dimuat.'}
            </div>
          ) : (
            filteredGroups.map((g) => {
              const title = g.subject || g.name || g.id;
              const isChecked = selectedGroupIds.includes(g.id);
              const memberCount = g.size ?? g.participants?.length;
              const isCopyingInvite = inviteLoadingGroupId === g.id;
              const isInviteCopied = copiedInviteGroupId === g.id;
              return (
                <div
                  key={g.id}
                  className={`p-3 rounded-xl border flex flex-col justify-between gap-2.5 transition-colors min-w-0 ${
                    isChecked
                      ? 'bg-blue-950/60 border-blue-700/60'
                      : 'bg-[#13151B] border-[#262A34]'
                  }`}
                >
                  <label className="flex items-start gap-2.5 min-w-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() =>
                        setSelectedGroupIds((prev) =>
                          prev.includes(g.id)
                            ? prev.filter((x) => x !== g.id)
                            : [...prev, g.id]
                        )
                      }
                      className="accent-emerald-500 w-4 h-4 mt-0.5 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-zinc-100 truncate flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        <span className="truncate">{title}</span>
                      </p>
                      <p className="text-[10px] font-mono tabular-nums text-zinc-400 truncate">
                        {memberCount !== undefined ? `${memberCount} anggota · ` : ''}
                        {g.id}
                      </p>
                    </div>
                  </label>

                  <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-[#262A34]">
                    <button
                      type="button"
                      disabled={loadingGroupId !== null}
                      onClick={() => void handleExtractGroupParticipants(g)}
                      className="px-2 py-1.5 min-h-[36px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-emerald-300 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 transition-colors"
                      title="Tarik daftar nomor anggota grup (untuk Broadcast / Monitor Absensi)"
                    >
                      {loadingGroupId === g.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <UserPlus className="w-3 h-3 shrink-0" />
                      )}
                      <span className="truncate">Anggota</span>
                    </button>
                    <button
                      type="button"
                      disabled={isCopyingInvite}
                      onClick={() => void handleCopyGroupInviteLink(g.id, title)}
                      className="px-2 py-1.5 min-h-[36px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-blue-300 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 transition-colors"
                      title="Salin link undangan grup WhatsApp"
                    >
                      {isCopyingInvite ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : isInviteCopied ? (
                        <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                      ) : (
                        <Link2 className="w-3 h-3 shrink-0" />
                      )}
                      <span className="truncate">{isInviteCopied ? 'Tersalin' : 'Link Grup'}</span>
                    </button>
                    <div className="col-span-2 grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => onQuickSendTo(g.id)}
                        className="col-span-2 px-2.5 py-2 min-h-[38px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Send className="w-3 h-3 shrink-0" />
                        <span>Kirim Pesan ke Grup</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setGroupsProTarget(g)}
                        className="px-2 py-2 min-h-[38px] rounded-lg bg-violet-600/90 hover:bg-violet-500 text-white text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        title="Kelola Nama, Deskripsi, Foto, Keamanan, Join Requests & Tag (GOWS Pro)"
                      >
                        <Sliders className="w-3 h-3 shrink-0" />
                        <span>Pro</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Contact Grid Pagination & Server Load More */}
        {subTab === 'contacts' &&
          (filteredContacts.length > visibleContacts.length || contactsHasMore) && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#13151B] border border-[#262A34] text-[11px] text-zinc-400">
              <span className="tabular-nums">
                Menampilkan {visibleContacts.length} dari {filteredContacts.length} kontak dimuat
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {filteredContacts.length > visibleContacts.length && (
                  <button
                    type="button"
                    onClick={() => setVisibleContactsLimit((n) => n + CONTACTS_RENDER_PAGE_SIZE)}
                    className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 cursor-pointer"
                  >
                    Tampilkan +{CONTACTS_RENDER_PAGE_SIZE}
                  </button>
                )}
                {contactsHasMore && (
                  <button
                    type="button"
                    disabled={isLoadingContacts}
                    onClick={() => void loadContactsAndGroups(false, true)}
                    className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-emerald-300 cursor-pointer disabled:opacity-50"
                  >
                    {isLoadingContacts ? 'Memuat...' : 'Muat Lebih Banyak (+200)'}
                  </button>
                )}
              </div>
            </div>
          )}

        {/* Extract Group Participants Modal */}
        {inspectingGroup && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Anggota Grup ${inspectingGroup.title}`}
            className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-xs"
          >
            <div className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl bg-[#13151B] border border-[#262A34] shadow-2xl overflow-hidden flex flex-col max-h-[90dvh] sm:max-h-[85vh]">
              <div className="px-4 sm:px-5 py-3.5 border-b border-[#262A34] flex items-center justify-between gap-2 bg-[#16181F] shrink-0">
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-zinc-100 flex items-center gap-2 truncate">
                    <Users className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="truncate">Anggota: {inspectingGroup.title}</span>
                  </h4>
                  <p className="text-[11px] text-zinc-400 font-mono tabular-nums">
                    {inspectingGroup.participants.length} nomor ditemukan (
                    {selectedParticipantTargets.length} dipilih)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectingGroup(null)}
                  className="p-2 min-h-[36px] min-w-[36px] rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-[#1E222B] flex items-center justify-center cursor-pointer"
                  aria-label="Tutup modal anggota grup"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-4 py-2.5 bg-[#16181F] border-b border-[#262A34] space-y-2 shrink-0">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={inviteLoadingGroupId === inspectingGroup.group.id}
                    onClick={() =>
                      void handleCopyGroupInviteLink(inspectingGroup.group.id, inspectingGroup.title)
                    }
                    className="flex-1 sm:flex-none px-2.5 py-1.5 min-h-[36px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-[11px] font-medium text-blue-300 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {inviteLoadingGroupId === inspectingGroup.group.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : copiedInviteGroupId === inspectingGroup.group.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Link2 className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {copiedInviteGroupId === inspectingGroup.group.id
                        ? 'Link Tersalin'
                        : 'Salin Link Undangan'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const gid = inspectingGroup.group.id;
                      setInspectingGroup(null);
                      onQuickSendTo(gid);
                    }}
                    className="flex-1 sm:flex-none px-2.5 py-1.5 min-h-[36px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-[11px] font-medium text-emerald-300 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Kirim ke Grup</span>
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={participantSearch}
                    onChange={(e) => setParticipantSearch(e.target.value)}
                    placeholder="Cari nomor atau peran anggota..."
                    className="w-full pl-8 pr-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <div className="flex items-center gap-3 text-zinc-300">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedParticipantTargets(
                          inspectingGroup.participants.map((p) => p.target)
                        )
                      }
                      className="hover:text-zinc-100 underline cursor-pointer font-medium py-0.5"
                    >
                      Pilih Semua
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedParticipantTargets([])}
                      className="hover:text-zinc-100 underline cursor-pointer py-0.5"
                    >
                      Batal Pilih
                    </button>
                  </div>
                  <span className="text-zinc-500 font-mono text-[10px]">GET /groups/{'{id}'}</span>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-1.5 slim-scrollbar">
                {filteredParticipants.length === 0 ? (
                  <p className="text-center text-xs text-zinc-500 py-8">
                    {inspectingGroup.participants.length === 0
                      ? 'Tidak ada daftar anggota yang dapat diekstrak dari grup ini.'
                      : 'Tidak ada anggota yang cocok dengan pencarian.'}
                  </p>
                ) : (
                  <>
                    {visibleParticipants.map((p) => {
                      const checked = selectedParticipantTargets.includes(p.target);
                      const digits = normalizePhoneNumber(p.target);
                      const matchedName = digits ? contactNameByDigits.get(digits) : undefined;
                      return (
                        <label
                          key={p.target}
                          className="flex items-center justify-between gap-2 px-3 py-2.5 min-h-[42px] rounded-lg bg-[#16181F] hover:bg-[#1E222B] border border-[#272B35] cursor-pointer text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedParticipantTargets((prev) =>
                                  prev.includes(p.target)
                                    ? prev.filter((x) => x !== p.target)
                                    : [...prev, p.target]
                                )
                              }
                              className="accent-emerald-500 w-4 h-4 shrink-0"
                            />
                            <div className="min-w-0">
                              {matchedName && (
                                <p className="text-xs font-medium text-zinc-100 truncate">
                                  {matchedName}
                                </p>
                              )}
                              <span className="font-mono tabular-nums text-zinc-300 truncate block">
                                {p.displayPhone}
                              </span>
                            </div>
                          </div>
                          {p.role !== 'member' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-950/60 text-amber-300 border border-amber-700/60 text-[10px] font-semibold uppercase shrink-0">
                              <Shield className="w-2.5 h-2.5" />
                              {p.role}
                            </span>
                          )}
                        </label>
                      );
                    })}
                    {filteredParticipants.length > visibleParticipants.length && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[11px] text-zinc-400">
                        <span>
                          Menampilkan {visibleParticipants.length} dari {filteredParticipants.length} anggota
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setParticipantsVisibleLimit((n) => n + PARTICIPANTS_PAGE_SIZE)
                            }
                            className="px-2.5 py-1.5 rounded bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 cursor-pointer"
                          >
                            +{PARTICIPANTS_PAGE_SIZE} lagi
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setParticipantsVisibleLimit(filteredParticipants.length)
                            }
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

              <div className="px-4 py-3 border-t border-[#262A34] bg-[#16181F] flex flex-col gap-2 shrink-0">
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    disabled={selectedParticipantTargets.length === 0}
                    onClick={handlePushExtractedParticipantsToBroadcast}
                    className="flex-1 px-3.5 py-2.5 min-h-[42px] rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors tabular-nums"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>Ke Broadcast ({selectedParticipantTargets.length})</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {renderProfileInspectorModal()}
      </div>
    );
  }

  /* ================= INBOX / CHATS MASTER-DETAIL VIEW ================= */
  const activeChatTitle = selectedChat
    ? selectedChat.name || extractPhoneFromChatId(selectedChat.id)
    : '';

  return (
    <div className="space-y-3 min-w-0">
      <WahaSessionGuardBanner
        connectionState={connectionState}
        serverOnline={serverOnline}
        activeSession={activeSession}
        sessionStatus={sessionStatus}
        onNavigateTab={onNavigateTab}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 rounded-xl bg-[#13151B] border border-[#262A34] overflow-hidden h-[calc(100dvh-210px)] min-h-[460px] lg:h-[64vh]">
        {/* Left: Conversation List (Hidden on < lg when a chat is selected) */}
        <div
          className={`lg:col-span-5 flex-col min-h-0 lg:border-r border-[#262A34] ${
            selectedChat ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="p-3 border-b border-[#262A34] bg-[#16181F] space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-zinc-100 flex items-center gap-2 min-w-0">
                <Inbox className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="truncate">Percakapan</span>
                <span className="px-1.5 py-0.5 rounded bg-[#181B22] border border-[#272B35] font-mono text-[10px] text-zinc-300 shrink-0">
                  {activeSession}
                </span>
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <label
                  className="px-2 py-1 min-h-[34px] rounded-lg bg-[#181B22] border border-[#272B35] text-[10px] text-zinc-300 flex items-center gap-1.5 cursor-pointer select-none"
                  title="Otomatis tandai dibaca (sendSeen) saat membuka percakapan"
                >
                  <input
                    type="checkbox"
                    checked={autoMarkSeen}
                    onChange={(e) => handleToggleAutoSeen(e.target.checked)}
                    className="accent-emerald-500 w-3.5 h-3.5"
                  />
                  <span>Auto-Seen</span>
                </label>
                <button
                  type="button"
                  disabled={isLoadingChats}
                  onClick={() => void loadChatsOverview()}
                  className="p-2 min-h-[34px] min-w-[34px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 flex items-center justify-center cursor-pointer transition-colors"
                  title="Segarkan daftar chat"
                  aria-label="Segarkan daftar chat"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 text-emerald-400 ${isLoadingChats ? 'animate-spin' : ''}`}
                  />
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={chatSearch}
                onChange={(e) => setChatSearch(e.target.value)}
                placeholder="Cari nama, nomor, atau pesan..."
                className="w-full pl-9 pr-8 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
              />
              {chatSearch && (
                <button
                  type="button"
                  onClick={() => setChatSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-100 cursor-pointer"
                  aria-label="Hapus pencarian chat"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain-y divide-y divide-[#262A34] slim-scrollbar">
            {filteredChats.length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-500">
                {isLoadingChats
                  ? 'Memuat percakapan dari WAHA...'
                  : chats.length === 0
                  ? 'Belum ada riwayat chat. Pastikan perangkat berstatus WORKING.'
                  : 'Tidak ada percakapan yang cocok dengan pencarian.'}
              </div>
            ) : (
              filteredChats.map((chat) => (
                <ChatListItem
                  key={chat.id}
                  chat={chat}
                  isSelected={selectedChat?.id === chat.id}
                  onSelect={loadThreadMessages}
                />
              ))
            )}
          </div>
        </div>

        {/* Right: Active Conversation Room (Full width on < lg when selected) */}
        <div
          className={`lg:col-span-7 flex-col min-h-0 ${
            selectedChat ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!selectedChat ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-zinc-500 space-y-2.5 bg-[#0D0F14]">
              <div className="w-12 h-12 rounded-2xl bg-[#16181F] border border-[#262A34] flex items-center justify-center">
                <MessageCircle className="w-6 h-6 text-zinc-400" />
              </div>
              <p className="text-xs font-medium text-zinc-300">
                Belum ada percakapan dipilih
              </p>
              <p className="text-[11px] text-zinc-500 max-w-xs">
                Pilih percakapan untuk membaca riwayat pesan, memberi reaksi emoji, membalas kutipan, atau mengirim media.
              </p>
            </div>
          ) : (
            <>
              {/* Sticky Thread Header */}
              <div className="sticky top-0 z-10 px-3 py-2.5 border-b border-[#262A34] bg-[#16181F] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedChat(null);
                      setReplyingTo(null);
                      setOpenReactionMsgId(null);
                    }}
                    className="lg:hidden px-2.5 py-2 min-h-[38px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 text-xs font-medium flex items-center gap-1 shrink-0 cursor-pointer"
                    aria-label="Kembali ke daftar percakapan"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span className="hidden min-[400px]:inline">Kembali</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void handleInspectContactProfile({
                        targetId: selectedChat.id,
                        displayName: activeChatTitle,
                        displayPhone: extractPhoneFromChatId(selectedChat.id),
                      })
                    }
                    className="flex items-center gap-2 min-w-0 text-left cursor-pointer group"
                    title="Ketuk untuk melihat profil & bio kontak"
                  >
                    <div className="w-8 h-8 rounded-full bg-emerald-950/60 border border-emerald-700/60 flex items-center justify-center text-[11px] font-bold text-emerald-300 shrink-0 overflow-hidden">
                      {selectedChat.picture ? (
                        <img
                          src={selectedChat.picture}
                          alt={activeChatTitle}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        getInitials(activeChatTitle)
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-zinc-100 group-hover:text-emerald-300 truncate transition-colors">
                        {activeChatTitle}
                      </p>
                      <p className="text-[10px] font-mono text-zinc-400 truncate">
                        {selectedChat.id}
                      </p>
                    </div>
                  </button>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={isMarkingSeen}
                    onClick={() =>
                      void handleMarkChatSeen(selectedChat.id, lastIncomingMessageId, false)
                    }
                    className="px-2.5 py-1.5 min-h-[36px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-[11px] font-medium text-blue-300 flex items-center gap-1 cursor-pointer disabled:opacity-50 transition-colors"
                    title="Tandai semua pesan di chat ini telah dibaca (sendSeen)"
                  >
                    {isMarkingSeen ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                    <span className="hidden sm:inline">Tandai Dibaca</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveThreadToNote()}
                    className="p-2 min-h-[36px] min-w-[36px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 flex items-center justify-center cursor-pointer transition-colors"
                    title="Simpan riwayat percakapan ini ke Catatan"
                    aria-label="Simpan ke Catatan"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5 text-amber-400" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleInspectContactProfile({
                        targetId: selectedChat.id,
                        displayName: activeChatTitle,
                        displayPhone: extractPhoneFromChatId(selectedChat.id),
                      })
                    }
                    className="p-2 min-h-[36px] min-w-[36px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 flex items-center justify-center cursor-pointer transition-colors"
                    title="Lihat profil & bio kontak"
                    aria-label="Lihat profil kontak"
                  >
                    <Info className="w-3.5 h-3.5 text-emerald-400" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadThreadMessages(selectedChat)}
                    className="p-2 min-h-[36px] min-w-[36px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 flex items-center justify-center cursor-pointer transition-colors"
                    title="Muat ulang pesan"
                    aria-label="Muat ulang pesan"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoadingMessages ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Message Thread Body */}
              <div
                className="flex-1 overflow-y-auto overscroll-contain-y p-3 sm:p-3.5 space-y-2.5 bg-[#0D0F14] slim-scrollbar"
                style={{
                  backgroundImage:
                    'radial-gradient(rgba(148, 163, 184, 0.07) 1px, transparent 1px)',
                  backgroundSize: '16px 16px',
                }}
              >
                {isLoadingMessages ? (
                  <div className="flex items-center justify-center py-10 text-xs text-zinc-400 gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                    <span>Memuat riwayat pesan...</span>
                  </div>
                ) : messages.length === 0 ? (
                  <p className="text-center text-xs text-zinc-500 py-10">
                    Tidak ada pesan tersimpan pada cache perangkat untuk chat ini.
                  </p>
                ) : (
                  messages.map((m) => (
                    <MessageBubble
                      key={m.id}
                      message={m}
                      senderLabel={activeChatTitle}
                      activeReaction={messageReactions[m.id]}
                      isReactionPickerOpen={openReactionMsgId === m.id}
                      isReacting={reactingMsgId === m.id}
                      isMutating={busyMsgActionId === m.id}
                      onToggleReactionPicker={handleToggleReactionPicker}
                      onSelectReaction={(id, emoji) => void handleSendMessageReaction(id, emoji)}
                      onReplyMessage={setReplyingTo}
                      onEditMessage={async (msg) => {
                        const edited = window.prompt('Edit teks pesan ini:', msg.body || '');
                        if (edited === null || !edited.trim() || !selectedChat) return;
                        setBusyMsgActionId(msg.id);
                        try {
                          const res = await editWahaMessage(
                            activeSession,
                            selectedChat.id,
                            msg.id,
                            edited.trim()
                          );
                          if (res.ok) {
                            onShowToast('Pesan berhasil diedit.', 'success');
                            void loadThreadMessages(selectedChat);
                          } else {
                            onShowToast(res.error || 'Gagal mengedit pesan.', 'error');
                          }
                        } finally {
                          setBusyMsgActionId(null);
                        }
                      }}
                      onDeleteMessage={async (msg) => {
                        if (!selectedChat) return;
                        if (!window.confirm('Hapus pesan ini untuk semua peserta?')) return;
                        setBusyMsgActionId(msg.id);
                        try {
                          const res = await deleteWahaMessage(activeSession, selectedChat.id, msg.id);
                          if (res.ok) {
                            onShowToast('Pesan dihapus.', 'info');
                            setMessages((prev) => prev.filter((item) => item.id !== msg.id));
                          } else {
                            onShowToast(res.error || 'Gagal menghapus pesan.', 'error');
                          }
                        } finally {
                          setBusyMsgActionId(null);
                        }
                      }}
                      onForwardMessage={async (msg) => {
                        const target = window.prompt(
                          'Teruskan pesan ke nomor WA / Chat ID tujuan (contoh: 62812...):'
                        );
                        if (!target || !target.trim()) return;
                        setBusyMsgActionId(msg.id);
                        try {
                          const res = await forwardWahaMessageWorkaround({
                            session: activeSession,
                            targetChatId: target.trim(),
                            text: msg.body || '',
                            mediaUrl: msg.media?.url,
                          });
                          if (res.success) {
                            onShowToast(`Pesan diteruskan ke ${target.trim()}`, 'success');
                          } else {
                            onShowToast(res.error || 'Gagal meneruskan pesan.', 'error');
                          }
                        } finally {
                          setBusyMsgActionId(null);
                        }
                      }}
                    />
                  ))
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Sticky Quick Reply + Media + Quote-Reply Input */}
              <QuickReplyBar
                selectedChatId={selectedChat.id}
                isSendingReply={isSendingReply}
                replyingTo={replyingTo}
                onClearReplyTo={() => setReplyingTo(null)}
                onSendReply={handleSendQuickReply}
                onShowToast={onShowToast}
              />
            </>
          )}
        </div>
      </div>

      {renderProfileInspectorModal()}

      <WahaGroupsProModal
        isOpen={Boolean(groupsProTarget)}
        onClose={() => setGroupsProTarget(null)}
        config={{ ...getWahaConfig(), session: activeSession }}
        group={groupsProTarget}
        onUpdated={() => void loadContactsAndGroups(true, false)}
        onShowToast={onShowToast}
      />
    </div>
  );
});
