import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { useDesktopWindow } from "./NativeDesktopWindow";
import { ArrowLeft, BatteryFull, CalendarDays, Check, ChevronRight, Compass, Globe, Heart, Image as ImageIcon, MapPin, MessageCircle, Mic, MoreHorizontal, Phone, Plus, Search, Send, Settings, Signal, Sparkles, Square, Sun, UserRound, UserRoundPlus, Users, Wallet, Wifi, X } from "lucide-react";
import type { CharacterCard } from "./characterCardUtils";
import { PocketFriendPicker, type PocketFriendMode } from "./PocketFriendPicker";
import { availablePocketFriends, pocketFriendName, type PocketFriendContextBuilder, type PocketFriendProfile } from "./pocketFriendGeneration";
import { changedPocketLibraryContacts, changePocketFriendLibrary, loadPocketFriendLibrary, mergePocketLibraryContacts, subscribePocketFriendLibrary } from "./pocketFriendLibrary";
import type { AgentPersona } from "./types";
import { DEFAULT_POCKET_AVATAR, DEFAULT_POCKET_FEMALE_AVATAR, DEFAULT_POCKET_USER_AVATAR, ensurePocketStateUids, getPocketConversations, getPocketGenerationMode, normalizePocketAge, normalizePocketBirthday, normalizePocketSignature, POCKET_ZODIACS, pocketAvatarsForGender, pocketTotalUnread, pocketUnreadCount, resolvePocketGender, resolvePocketUid, resolvePocketUserAvatar, zodiacFromBirthday, type PocketGender, type PocketQuote, type PocketZodiac, getPocketConversationBubbles, isPocketGroup, makePocketContact, pocketDisplayName, pocketId, pocketSpeakerName, pocketStorageKey, POCKET_THEMES, resetPocketContactChat, safePocketAvatar, type PocketContact, type PocketConversation, type PocketGroup, type PocketGroupMember, type PocketMessage, type PocketSettings, type PocketState } from "./pocketPhoneState";
import { makePocketGroup, pocketGroupMember, resetPocketGroupChat, resolvePocketGroup } from "./pocketPhoneGroup";
import type { PocketContextSync, PocketConversationBuilder } from "./pocketPhoneContext";
import type { PocketRequestMessage } from "./pocketPhoneState";
import { requestPocketReply, resolvePocketModel, type PocketProvider } from "./pocketPhoneChat";
import { applyCharacterPhoneGeneration, characterPhoneGenerationPrompt, characterPhoneView, commitCharacterPhoneView, syncCharacterPhoneWallets } from "./pocketCharacterPhone";
import { applyPocketContextChanges, recordPocketContextDeletions, subscribePocketContextChanges } from "./pocketPhoneSync";
import "./pocket-phone.css";
import { PocketXiaohongshu } from "./PocketXiaohongshu";
import { getRedRoles } from "./pocketXiaohongshuGeneration";
import type { RedActor, RedNote } from "./pocketXiaohongshuState";
import { redContextConversation } from "./pocketXiaohongshuContext";
import { addRedWechatFriend, syncRedWechatNicknames } from "./pocketXiaohongshuFriend";
import { computePocketEmotionSnapshot, effectiveEmotionProfileForGender, effectivePocketPersonality, finalizePocketEmotionTurn, normalizePocketEmotionProfile, randomPocketCycleStart } from "./pocketEmotionEngine";
import { resolvePocketCurrentLifeStatus, schedulePocketLifeOnTimeAdvance, startPocketCharacterLife, type PocketLifeTrace } from "./pocketCharacterLife";
import { PocketCharacterLifeView } from "./PocketCharacterLifeView";
import { schedulePocketProactive, startPocketReply, withWechatTime as addWechatTime } from "./pocketWechatDelivery";
import { PocketWechatCallOverlay, PocketWechatCallPill } from "./PocketWechatCallView";
import { buildPocketVoiceCallMessages, createPocketCallAudio, requestPocketVoiceCallTurn, type PocketCallAudioController, type PocketVoiceCallState, type PocketVoiceCallTurnMode } from "./pocketWechatCall";
import { appendPocketAttachment, editPocketBalance, pocketAttachmentContent, pocketMessagePreview, settlePocketTransfer, type PocketAttachment, type PocketCallTranscriptEntry } from "./pocketWechatMedia";
import { changePocketBubble, describePocketBubble, pocketLastRound, readPocketChat, type PocketBubble } from "./pocketWechatActions";
import { PocketBubbleContent, PocketBubbleMenu } from "./PocketBubbleMenu";
import { PocketWechatIsland, UnreadBadge } from "./PocketWechatIsland";
import { PocketPhoneInner } from "./PocketInnerDialog";
import { PocketWechatWallet, type PocketWalletPage } from "./PocketWechatWallet";
import { PocketWechatAttachDialog, PocketWechatMessage } from "./PocketWechatAttachments";
import { ensurePocketWechatClock, pocketWechatMessageTime, pocketWechatNow, stampPocketWechatTimes } from "./pocketWechatClock";
import { subscribePocketWechatClock } from "./pocketWechatClockSync";
import { PocketCalendar } from "./PocketCalendar";
import { jumpPocketCalendarClock, type PocketCalendarJump } from "./pocketCalendarState";
import { PocketNotes } from "./PocketNotes";
import { applyPocketNotesGeneration, makePocketNote, pocketNotesConversation, pocketNotesGenerationPrompt } from "./pocketNotesState";
import { PocketBrowser } from "./PocketBrowser";
import { applyPocketBrowserGeneration, makePocketBrowserEntry, pocketBrowserConversation, pocketBrowserGenerationPrompt } from "./pocketBrowserState";
import { PocketWechatMoments } from "./PocketWechatMoments";
import { PocketPhoneSettings } from "./PocketPhoneSettings";
import { PocketProfileView } from "./PocketProfileView";
import { loadGlobalPocketPrompts, saveGlobalPocketPrompts, subscribeGlobalPocketPrompts } from "./pocketPhonePromptStorage";
import type { PocketPromptOverrides } from "./pocketPhonePrompts";
import { isPocketBreezeTtsActive, isPocketTtsReady, loadGlobalPocketTts, resolveContactTtsVoiceId, saveGlobalPocketTts, subscribeGlobalPocketTts, type PocketTtsSettings } from "./pocketTts";
import { deletePocketVoiceAudio, getPocketVoicePlaybackState, hasMemoryPocketVoiceAudio, playPocketVoiceMessage, stopPocketVoicePlayback } from "./pocketVoiceAudio";
import { addPocketMomentComment, applyPocketMomentFeedback, applyPocketMomentsGeneration, applyPocketMomentsInteraction, canSeePocketMoment, makePocketMoment, normalizePocketMoments, pocketMomentActors, pocketMomentsGenerationPrompt, pocketMomentsTask, POCKET_MOMENTS_ID, POCKET_MOMENTS_USER_ID, togglePocketMomentLike, visiblePocketMoments, type MomentDraft, type PocketMoment } from "./pocketMomentsState";
import { readPocketSessionState, readRedSessionState, subscribePocketStorageUpdates, writePocketSessionState } from "./pocketPhoneStorage";
import { abortAllPocketTasks, abortPocketTask, abortPocketTasksForOwnerSwitch, commitPocketRootState, getPocketSessionRuntime, runPocketTask, setPocketGroupRoundProgress, setPocketRuntimeDraft, setPocketRuntimeError, setPocketRuntimeMomentFeedback, subscribePocketRuntime } from "./pocketPhoneRuntime";

type PocketPhoneProps = {
  sessionId: string; personas: AgentPersona[]; characterCards: CharacterCard[];
  providers: PocketProvider[]; activeProviderId: string;
  userProfile: { nickname: string; bio: string; avatarImage: string; sendToAi?: boolean };
  onSyncContext: PocketContextSync; onBuildConversation: PocketConversationBuilder;
  onBuildFriendContext: PocketFriendContextBuilder;
  onBack: () => void; onClose: () => void;
};
type PhoneApp = "home" | "wechat" | "xiaohongshu" | "settings" | "character" | "calendar" | "notes" | "browser" | "life" | "moments" | "profile";
type ProfileTarget = { kind: "self" } | { kind: "contact"; id: string } | { kind: "member"; member: PocketGroupMember };
type WechatTab = "chats" | "contacts" | "discover" | "me";
type ContactDraft = Pick<PocketContact, "uid" | "name" | "nickname" | "avatar" | "personality" | "greeting" | "sourceLabel" | "sourceCharacterCardId" | "age" | "birthday" | "zodiac" | "signature" | "ttsVoiceId" | "indexTtsVoiceId" | "breezeTtsVoiceId"> & { gender: PocketGender };
type Confirmation = { title: string; description: string; action: () => void };

function Avatar({ avatar, name, self = false, onClick }: { avatar: string; name: string; self?: boolean; onClick?: () => void }) {
  const safeAvatar = safePocketAvatar(avatar);
  const content = <span className={`pocket-avatar${self ? " is-self" : ""}`}>
    <img src={safeAvatar} alt={name} decoding="async" onError={event => { if (event.currentTarget.getAttribute("src") !== DEFAULT_POCKET_AVATAR) event.currentTarget.src = DEFAULT_POCKET_AVATAR; }} />
  </span>;
  return onClick ? <button className="pocket-avatar-button" type="button" aria-label={`查看${name}的内心独白`} onClick={onClick}>{content}</button> : content;
}

function formatTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}

function ConversationAvatar({ conversation }: { conversation: PocketConversation }) {
  return isPocketGroup(conversation) ? <span className="pocket-group-avatar" aria-label="群头像">{conversation.members.slice(0, 4).map(member => <Avatar key={member.id} avatar={member.avatar} name={pocketDisplayName(member)} />)}</span> : <Avatar avatar={conversation.avatar} name={pocketDisplayName(conversation)} />;
}

export function PocketPhone(props: PocketPhoneProps) {
  const phoneDocument = useDesktopWindow().document;
  const storageKey = pocketStorageKey(props.sessionId);
  const [promptSettings, setPromptSettings] = useState(() => loadGlobalPocketPrompts(storageKey));
  const promptsRef = useRef(promptSettings.prompts);
  const [ttsStore, setTtsStore] = useState(() => loadGlobalPocketTts());
  const ttsRef = useRef(ttsStore.settings);
  ttsRef.current = ttsStore.settings;
  const [storageWarning, setStorageWarning] = useState("");
  const [rootState, setRootState] = useState<PocketState>(() => {
    const loaded = readPocketSessionState(props.sessionId);
    // Remove the legacy session copy only after global persistence succeeds.
    if (!promptSettings.storageWarning) delete loaded.settings.promptOverrides;
    return ensurePocketStateUids(stampPocketWechatTimes(ensurePocketWechatClock(loaded)));
  });
  const rootRef = useRef(rootState);
  const [ownerId, setOwnerId] = useState("");
  const owner = rootState.contacts.find(contact => contact.id === ownerId);
  const protagonistAvatar = resolvePocketUserAvatar(rootState.settings.avatar, props.userProfile.avatarImage);
  const userProfile = owner ? { nickname: pocketDisplayName(owner), bio: owner.personality, avatarImage: owner.avatar } : { ...props.userProfile, avatarImage: protagonistAvatar };
  const state = owner ? characterPhoneView(rootState, owner.id, props.userProfile) : { ...rootState, characterPhones: undefined };
  const stateRef = useRef(state);
  stateRef.current = state;
  const [app, setApp] = useState<PhoneApp>("home");
  const [profileTarget, setProfileTarget] = useState<ProfileTarget | null>(null);
  const [profileReturn, setProfileReturn] = useState<PhoneApp>("wechat");
  const [momentsAuthorId, setMomentsAuthorId] = useState("");
  const [momentsReturn, setMomentsReturn] = useState<PhoneApp>("wechat");
  const [tab, setTab] = useState<WechatTab>("chats");
  const [contactId, setContactId] = useState("");
  const [mePage, setMePage] = useState<PocketWalletPage>("me");
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachmentKind, setAttachmentKind] = useState<Exclude<PocketAttachment["kind"], "red_note" | "call"> | null>(null);
  const closeAttachment = useCallback(() => setAttachmentKind(null), []);
  const [activeCall, setActiveCall] = useState<PocketVoiceCallState | null>(null);
  const activeCallRef = useRef<PocketVoiceCallState | null>(null);
  activeCallRef.current = activeCall;
  const callAudioRef = useRef<PocketCallAudioController | null>(null);
  const savedCallIdsRef = useRef<Set<string>>(new Set());
  const getCallAudio = () => {
    if (!callAudioRef.current) callAudioRef.current = createPocketCallAudio();
    return callAudioRef.current;
  };
  const patchCall = (callId: string, patch: Partial<PocketVoiceCallState> | ((prev: PocketVoiceCallState) => PocketVoiceCallState)) => {
    const prev = activeCallRef.current;
    if (!prev || prev.callId !== callId) return;
    const next = typeof patch === "function" ? patch(prev) : { ...prev, ...patch };
    activeCallRef.current = next;
    setActiveCall(next);
  };
  const [redInitialNoteId, setRedInitialNoteId] = useState("");
  const clearRedInitialNote = useCallback(() => setRedInitialNoteId(""), []);
  const [query, setQuery] = useState("");
  const [, setRuntimeTick] = useState(0);
  const runtime = getPocketSessionRuntime(props.sessionId);
  const drafts = runtime.drafts;
  const errors = runtime.errors;
  const momentFeedback = runtime.momentFeedback;
  const [editor, setEditor] = useState<{ id?: string; draft: ContactDraft } | null>(null);
  const [friendMode, setFriendMode] = useState<PocketFriendMode>("manual");
  const [friendLibrary, setFriendLibrary] = useState(() => loadPocketFriendLibrary(storageKey));
  const [groupEditor, setGroupEditor] = useState<{ id?: string; name: string; memberIds: string[]; members: PocketGroupMember[] } | null>(null);
  const [editorError, setEditorError] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [innerPersonId, setInnerPersonId] = useState("");
  const [bubble, setBubble] = useState<PocketBubble | null>(null);
  const [quote, setQuote] = useState<PocketQuote | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const calendarJumpRef = useRef<(PocketCalendarJump & { forward: boolean }) | null>(null);
  const editorRef = useRef<HTMLFormElement>(null);
  const confirmationRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const conversationRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(new Date());
  const wechatNow = new Date(pocketWechatNow(rootState.wechatClock!, now.getTime()));
  const conversations = getPocketConversations(state).filter(contact => isPocketGroup(contact) || contact.app !== "moments");
  const momentCircle = pocketMomentActors(rootState, ownerId, props.userProfile);
  const activeContact = conversations.find(contact => contact.id === contactId);
  const unread = pocketTotalUnread(state);
  const activeTask = activeContact ? runtime.tasks.get(activeContact.id) : undefined;
  const receiveTitle = activeContact && { reply: "生成回复", continue: "让对方接着说", proactive: "让对方主动发消息" }[getPocketGenerationMode(activeContact)];
  const pendingSpeaker = activeTask?.pendingSpeaker || null;
  const pendingActivity = activeTask?.pendingActivity || "typing";
  const retryTarget = activeContact && runtime.regenerationTargets.get(activeContact.id);
  const retryRegeneration = !!retryTarget && retryTarget === activeContact?.messages.at(-1)?.id;
  const anyPhoneTaskRunning = Array.from(runtime.tasks.keys()).some(key => !key.startsWith("xhs:"));
  const isContactPending = (id: string) => runtime.tasks.has(id);
  const setDraft = (id: string, value: string) => setPocketRuntimeDraft(props.sessionId, id, value);
  const setError = (key: string, message: string) => setPocketRuntimeError(props.sessionId, key, message);
  const setMomentFeedback = (message: string) => setPocketRuntimeMomentFeedback(props.sessionId, message);
  const innerPerson = state.contacts.find(person => person.id === innerPersonId) || (activeContact && isPocketGroup(activeContact) ? activeContact.members.find(person => person.id === innerPersonId) : undefined);
  const callContact = activeCall ? state.contacts.find(person => person.id === activeCall.contactId) : undefined;
  const callMood = callContact && !callContact.syncedOwnerId && callContact.innerState?.hormones
    ? computePocketEmotionSnapshot(
      callContact.innerState.hormones,
      callContact.innerState.emotion,
      effectiveEmotionProfileForGender(callContact.emotionProfile, resolvePocketGender(callContact.gender, callContact.personality, callContact.avatar)),
      wechatNow.toISOString(),
      callContact.personality,
      callContact.innerState.emotion?.lastAt || callContact.innerState.updatedAt,
    )
    : undefined;
  const modalOpen = !!(editor || groupEditor || confirmation || innerPerson || attachmentKind || bubble || (activeCall && !activeCall.minimized));
  const activeContactMood = activeContact && !isPocketGroup(activeContact) && !activeContact.syncedOwnerId && activeContact.innerState?.hormones
    ? computePocketEmotionSnapshot(
      activeContact.innerState.hormones,
      activeContact.innerState.emotion,
      effectiveEmotionProfileForGender(activeContact.emotionProfile, resolvePocketGender(activeContact.gender, activeContact.personality, activeContact.avatar)),
      wechatNow.toISOString(),
      activeContact.personality,
      activeContact.innerState.emotion?.lastAt || activeContact.innerState.updatedAt,
    )
    : undefined;
  const nickname = owner ? pocketDisplayName(owner) : state.settings.nickname.trim() || props.userProfile.nickname.trim() || "小小的我";
  const selected = activeContact && bubble ? describePocketBubble(activeContact, bubble, nickname) : null;
  const favorite = !!selected && !!state.favorites?.some(item => item.id === selected.favorite.id);
  const selection = resolvePocketModel(props.providers, props.activeProviderId, state.settings.providerId, state.settings.modelId);
  const currentTheme = POCKET_THEMES.find(theme => theme.id === state.settings.theme)!;
  const canChat = !!selection.provider?.apiBaseUrl.trim() && !!selection.modelId.trim();

  function updateState(change: (previous: PocketState) => PocketState, calendarJump?: PocketCalendarJump) {
    const previous = rootRef.current;
    const changed = change(stateRef.current);
    const resolved = { ...changed, groups: changed.groups.map(group => resolvePocketGroup(group, changed.contacts)) };
    const merged = owner ? commitCharacterPhoneView(previous, owner.id, resolved) : { ...resolved, characterPhones: previous.characterPhones };
    const timed = calendarJump ? { ...merged, wechatClock: jumpPocketCalendarClock(previous.wechatClock!, calendarJump) } : merged;
    const next = ensurePocketStateUids(stampPocketWechatTimes(recordPocketContextDeletions(previous, syncCharacterPhoneWallets(previous, timed))));
    rootRef.current = next;
    stateRef.current = owner ? characterPhoneView(next, owner.id, props.userProfile) : { ...next, characterPhones: undefined };
    setRootState(next);
    setNow(new Date());
    setStorageWarning(writePocketSessionState(props.sessionId, next));
    const changedContacts = changedPocketLibraryContacts(previous, next);
    if (changedContacts.length) setFriendLibrary(changePocketFriendLibrary(storageKey, characters => mergePocketLibraryContacts(characters, changedContacts)));
    return props.onSyncContext(props.sessionId, getPocketConversations(previous), getPocketConversations(next), next.settings.nickname.trim() || props.userProfile.nickname.trim() || "小小的我", next.deletedContextMessages, calendarJump);
  }
  function jumpCalendar(time: string) {
    abortAllPocketTasks(props.sessionId, undefined, task => !task.taskKey.startsWith("xhs:"));
    const jump = calendarJumpRef.current?.time === time ? calendarJumpRef.current : {
      id: `calendar:${pocketId()}`, time, createdAt: new Date().toISOString(),
      forward: Date.parse(time) > Date.parse(pocketWechatNow(rootRef.current.wechatClock!)),
    };
    calendarJumpRef.current = jump;
    return Promise.resolve(updateState(previous => previous, jump)).then(() => {
      if (calendarJumpRef.current !== jump) return;
      calendarJumpRef.current = null;
      if (jump.forward) {
        const storyKey = JSON.stringify([jump.id, jump.time]);
        schedulePocketLifeOnTimeAdvance(
          { sessionId: props.sessionId, providers: props.providers, activeProviderId: props.activeProviderId, userProfile: props.userProfile, onBuildConversation: props.onBuildConversation },
          storyKey,
          () => schedulePocketProactive(props, storyKey),
        );
      }
    });
  }
  function updateSettings(patch: Partial<PocketSettings>) { updateState(previous => ({ ...previous, settings: { ...previous.settings, ...patch } })); }
  function updatePrompts(prompts: PocketPromptOverrides) {
    const saved = saveGlobalPocketPrompts(prompts);
    promptsRef.current = saved.prompts;
    setPromptSettings(saved);
    return saved.storageWarning;
  }
  function updateTtsSettings(next: PocketTtsSettings) {
    const saved = saveGlobalPocketTts(next);
    ttsRef.current = saved.settings;
    setTtsStore(saved);
    return saved.storageWarning;
  }
  const buildConversation: PocketConversationBuilder = (sessionId, contact, user, mode, speaker, excludedIds) => props.onBuildConversation(sessionId, contact, user, mode, speaker, excludedIds, promptsRef.current, pocketWechatNow(rootRef.current.wechatClock!));
  function updateContact(id: string, change: (contact: PocketContact) => PocketContact) {
    updateState(previous => ({ ...previous, contacts: previous.contacts.map(contact => contact.id === id ? change(contact) : contact) }));
  }
  function updateGroup(id: string, change: (group: PocketGroup) => PocketGroup) {
    updateState(previous => ({ ...previous, groups: previous.groups.map(group => group.id === id ? change(group) : group) }));
  }
  function appendMessages(id: string, messages: PocketMessage[]) {
    updateState(previous => ({ ...previous,
      contacts: previous.contacts.map(contact => contact.id === id ? { ...contact, messages: [...contact.messages, ...messages] } : contact),
      groups: previous.groups.map(group => group.id === id ? { ...group, messages: [...group.messages, ...messages] } : group),
    }));
  }
  function withWechatTime(messages: PocketRequestMessage[], clock = rootRef.current.wechatClock!): PocketRequestMessage[] {
    return addWechatTime(messages, clock, promptsRef.current);
  }
  function refreshRedNicknames() {
    try {
      const red = readRedSessionState(props.sessionId);
      const next = syncRedWechatNicknames(stateRef.current, red);
      if (next !== stateRef.current) updateState(() => next);
    } catch { /* Keep existing contacts if local storage is unavailable. */ }
  }
  function openWechat(nextTab: WechatTab = "chats") { if (!owner) refreshRedNicknames(); setMomentsAuthorId(""); setApp("wechat"); setTab(nextTab); setMePage("me"); setContactId(""); setQuery(""); }
  function openProfile(target: ProfileTarget) {
    setProfileTarget(target);
    setProfileReturn(app === "profile" ? profileReturn : app);
    setApp("profile");
  }
  function switchOwner(id: string) {
    stopPocketVoicePlayback();
    if (activeCallRef.current) {
      abortPocketTask(props.sessionId, `call:${activeCallRef.current.contactId}`);
      callAudioRef.current?.stopRingback();
      callAudioRef.current?.stopSpeech();
      activeCallRef.current = null;
      setActiveCall(null);
    }
    abortPocketTasksForOwnerSwitch(props.sessionId);
    for (const key of Object.keys(runtime.errors)) setError(key, "");
    setMomentFeedback("");
    setProfileTarget(null); setMomentsAuthorId("");
    setOwnerId(id); setContactId(""); setInnerPersonId(""); setQuery(""); setTab("chats"); setApp(id ? "home" : "character");
  }
  function openLifeTrace(trace: PocketLifeTrace) {
    if (trace.kind === "chat") {
      const target = [...stateRef.current.contacts, ...stateRef.current.groups].find(item => item.id === trace.targetId);
      if (target) openContact(target);
      else openWechat("chats");
    } else if (trace.kind === "browser") {
      setApp("browser");
    } else if (trace.kind === "note") {
      setApp("notes");
    } else if (trace.kind === "moment") {
      setMomentsAuthorId(owner?.id || "");
      setMomentsReturn("life");
      setApp("moments");
    }
  }

  function advanceCharacterLife(targetOwnerId: string) {
    startPocketCharacterLife(
      { sessionId: props.sessionId, providers: props.providers, activeProviderId: props.activeProviderId, userProfile: props.userProfile, onBuildConversation: props.onBuildConversation },
      targetOwnerId,
      { manual: true },
    );
  }

  function openContact(contact: PocketConversation) { setContactId(contact.id); setApp("wechat"); setTab("chats"); setQuery(""); }
  function openRedFriend(actor: RedActor) {
    const result = addRedWechatFriend(stateRef.current, actor);
    if (result.state !== stateRef.current) updateState(() => result.state);
    openContact(result.contact);
  }
  function addContact() { setEditorError(""); setFriendMode("manual"); setEditor({ draft: { name: "", gender: "female", avatar: DEFAULT_POCKET_FEMALE_AVATAR, personality: "", greeting: "", sourceLabel: "自定义角色" } }); }
  function editContact(contact: PocketContact) {
    setEditorError("");
    const gender = resolvePocketGender(contact.gender, contact.personality, contact.avatar);
    setEditor({ id: contact.id, draft: { uid: contact.uid, name: contact.name, nickname: contact.nickname, gender, age: contact.age, birthday: contact.birthday, zodiac: contact.zodiac ?? contact.emotionProfile?.zodiac, signature: contact.signature, ttsVoiceId: contact.ttsVoiceId, indexTtsVoiceId: contact.indexTtsVoiceId, breezeTtsVoiceId: contact.breezeTtsVoiceId, avatar: safePocketAvatar(contact.avatar, gender), personality: contact.personality, greeting: contact.greeting, sourceLabel: contact.sourceLabel, sourceCharacterCardId: contact.sourceCharacterCardId } });
  }
  function editGroup(group?: PocketGroup) {
    setEditorError(""); setEditor(null);
    setGroupEditor({ id: group?.id, name: group?.name || "", memberIds: group?.members.map(member => member.id) || [], members: group?.members || [] });
  }

  useEffect(() => {
    stopPocketVoicePlayback();
    setAttachOpen(false);
    setAttachmentKind(null);
    setBubble(null);
    setQuote(null);
  }, [contactId, app, ownerId]);
  useEffect(() => { if (quote) composerRef.current?.focus(); }, [quote]);
  useLayoutEffect(() => {
    // Electron renders the phone in the chat portal, separate from the timer's home window.
    let minimized = false;
    const syncVisibility = () => {
      runtime.activeOwnerId = ownerId || undefined;
      runtime.visibleChat = app === "wechat" && contactId && !modalOpen && !minimized && !phoneDocument.hidden ? `${ownerId}:${contactId}` : undefined;
      const chat = [...stateRef.current.contacts, ...stateRef.current.groups].find(item => item.id === contactId);
      if (runtime.visibleChat && chat && pocketUnreadCount(chat)) updateState(view => readPocketChat(view, contactId));
    };
    syncVisibility();
    phoneDocument.addEventListener("visibilitychange", syncVisibility);
    const unsubscribe = window.rengeDesktop?.onDesktopWindowState?.(state => {
      if (state.id !== "chat" || state.minimized === undefined) return;
      minimized = state.minimized;
      syncVisibility();
    });
    return () => {
      runtime.activeOwnerId = undefined;
      runtime.visibleChat = undefined;
      phoneDocument.removeEventListener("visibilitychange", syncVisibility);
      unsubscribe?.();
    };
  }, [runtime, app, contactId, ownerId, modalOpen, phoneDocument]);
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    if (!activeCall || activeCall.phase !== "connected" || !activeCall.connectedAt) return;
    const connectedAt = activeCall.connectedAt;
    const callId = activeCall.callId;
    const timer = setInterval(() => {
      patchCall(callId, { durationSeconds: Math.max(0, Math.floor((Date.now() - connectedAt) / 1000)) });
    }, 1000);
    return () => clearInterval(timer);
  }, [activeCall?.callId, activeCall?.phase, activeCall?.connectedAt]);
  useEffect(() => {
    return () => {
      stopPocketVoicePlayback();
      const current = activeCallRef.current;
      if (current) abortPocketTask(props.sessionId, `call:${current.contactId}`);
      callAudioRef.current?.dispose();
      callAudioRef.current = null;
    };
  }, [props.sessionId]);
  useEffect(() => subscribePocketRuntime(props.sessionId, () => setRuntimeTick(tick => tick + 1)), [props.sessionId]);
  useEffect(() => subscribePocketStorageUpdates(detail => {
    if (detail.kind !== "phone" || detail.sessionId !== props.sessionId || detail.state === rootRef.current) return;
    const next = stampPocketWechatTimes(ensurePocketWechatClock(detail.state));
    rootRef.current = next;
    stateRef.current = owner ? characterPhoneView(next, owner.id, props.userProfile) : { ...next, characterPhones: undefined };
    setRootState(next);
    setNow(new Date());
    setStorageWarning(runtime.storageWarning);
  }), [props.sessionId, ownerId]);
  useEffect(() => subscribePocketFriendLibrary(setFriendLibrary), []);
  useEffect(() => subscribeGlobalPocketPrompts(settings => {
    abortAllPocketTasks(props.sessionId, undefined, task => !task.taskKey.startsWith("xhs:"));
    promptsRef.current = settings.prompts;
    setPromptSettings(settings);
  }), [props.sessionId]);
  useEffect(() => subscribeGlobalPocketTts(next => {
    ttsRef.current = next.settings;
    setTtsStore(next);
  }), []);
  useEffect(() => subscribePocketWechatClock(props.sessionId, (clock, warning) => {
    const next = stampPocketWechatTimes({ ...rootRef.current, wechatClock: clock });
    rootRef.current = next;
    stateRef.current = owner ? characterPhoneView(next, owner.id, props.userProfile) : { ...next, characterPhones: undefined };
    setRootState(next); setNow(new Date()); setStorageWarning(warning);
  }), [props.sessionId, ownerId]);
  useEffect(() => subscribePocketContextChanges(props.sessionId, (changes, warning) => {
    for (const change of changes) {
      if (runtime.tasks.has(change.contactId)) abortPocketTask(props.sessionId, change.contactId);
    }
    const previous = rootRef.current;
    const next = applyPocketContextChanges(previous, changes);
    if (next === previous) return;
    rootRef.current = next;
    stateRef.current = owner ? characterPhoneView(next, owner.id, props.userProfile) : { ...next, characterPhones: undefined };
    setRootState(next);
    setStorageWarning(warning);
  }), [props.sessionId, ownerId]);
  useEffect(() => {
    const warning = writePocketSessionState(props.sessionId, rootRef.current, {
      notifyAppData: false,
      warningMessage: "手机存储空间不足或不可用，微信时间暂未保存。请保留当前页面。",
    });
    if (warning) setStorageWarning(warning);
    props.onSyncContext(props.sessionId, null, getPocketConversations(rootRef.current), nickname, rootRef.current.deletedContextMessages);
    try {
      const redState = readRedSessionState(props.sessionId);
      props.onSyncContext(props.sessionId, null, [redContextConversation(redState)], nickname, redState.deletedContextMessages);
      const next = syncRedWechatNicknames(stateRef.current, redState);
      if (next !== stateRef.current) updateState(() => next);
    } catch { /* Keep existing main context when local phone storage is unavailable. */ }
  }, []);
  useEffect(() => { const node = conversationRef.current; if (node) node.scrollTop = node.scrollHeight; }, [contactId, activeContact?.messages.length, !!activeTask, errors[contactId], attachOpen]);
  useEffect(() => {
    const dialog = innerPerson ? innerRef.current : confirmation ? confirmationRef.current : editor || groupEditor ? editorRef.current : null;
    if (!dialog) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusables = () => Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input, textarea, select, [tabindex="0"]'));
    if (confirmation || innerPerson) focusables()[0]?.focus();
    const trapFocus = (event: Event) => {
      if (!(event instanceof KeyboardEvent)) return;
      if (event.key === "Escape") { event.preventDefault(); if (innerPerson) setInnerPersonId(""); else if (confirmation) setConfirmation(null); else { setEditor(null); setGroupEditor(null); } }
      if (event.key !== "Tab") return;
      const elements = focusables();
      const first = elements[0]; const last = elements.at(-1);
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) { event.preventDefault(); first?.focus(); }
    };
    dialog.addEventListener("keydown", trapFocus);
    return () => { dialog.removeEventListener("keydown", trapFocus); if (previousFocus?.isConnected) previousFocus.focus(); };
  }, [!!editor, !!groupEditor, !!confirmation, innerPersonId]);

  function importCharacter(value: string) {
    if (!editor || !value) return;
    const libraryCharacter = friendLibrary.characters.find(item => `library:${item.id}` === value);
    const persona = props.personas.find(item => `persona:${item.id}` === value);
    const draft = libraryCharacter ? (() => {
      const gender = resolvePocketGender(libraryCharacter.gender, libraryCharacter.personality, libraryCharacter.avatar);
      return {
        name: libraryCharacter.name, nickname: libraryCharacter.nickname, gender, age: libraryCharacter.age, birthday: libraryCharacter.birthday, zodiac: libraryCharacter.zodiac, signature: libraryCharacter.signature, avatar: safePocketAvatar(libraryCharacter.avatar, gender), sourceLabel: "来自角色库", sourceCharacterCardId: libraryCharacter.sourceCharacterCardId,
        personality: libraryCharacter.personality, greeting: libraryCharacter.greeting,
      };
    })() : persona ? (() => {
      const personality = [persona.description, ...persona.entryTypes.flatMap(type => type.entries.filter(entry => entry.enabled).map(entry => `${type.name} · ${entry.key}：${entry.value}`))].filter(Boolean).join("\n");
      const gender = resolvePocketGender(undefined, personality, persona.avatarImage);
      return {
        name: persona.name, gender, avatar: safePocketAvatar(persona.avatarImage, gender), sourceLabel: "来自人格", sourceCharacterCardId: undefined,
        personality, greeting: "",
      };
    })() : null;
    if (draft) setEditor({ ...editor, draft });
  }

  function addSelectedFriends(profiles: PocketFriendProfile[]) {
    try {
      const fresh = availablePocketFriends(profiles, stateRef.current.contacts, [nickname, props.userProfile.nickname]);
      if (!fresh.length) throw new Error("所选角色已经添加，请选择其他朋友。");
      const contacts = fresh.map(profile => resetPocketContactChat(makePocketContact(profile), nickname));
      updateState(previous => ({ ...previous, contacts: [...previous.contacts, ...contacts] }));
      setEditor(null); setEditorError("");
      if (contacts.length === 1) openContact(contacts[0]); else { setContactId(""); setTab("contacts"); }
    } catch (error) { setEditorError(error instanceof Error ? error.message : "联系人没有保存成功。"); }
  }

  function saveContact(event: FormEvent) {
    event.preventDefault();
    if (!editor) return;
    try {
      const validated = makePocketContact(editor.draft);
      if (owner && stateRef.current.contacts.some(contact => contact.syncedOwnerId && [validated.name, validated.nickname].filter(Boolean).some(name => name?.normalize("NFKC").trim().toLocaleLowerCase() === contact.name.normalize("NFKC").trim().toLocaleLowerCase()))) throw new Error("与你的聊天已同步，请直接打开同步联系人。");
      if (editor.id) {
        const previous = stateRef.current.contacts.find(contact => contact.id === editor.id);
        const roleChanged = previous && (previous.name !== validated.name || previous.nickname !== validated.nickname || previous.gender !== validated.gender || previous.personality !== validated.personality || previous.sourceCharacterCardId !== validated.sourceCharacterCardId);
        // Any reply in flight for this contact or a group containing this contact carries the old role.
        if (roleChanged) {
          for (const conversation of getPocketConversations(stateRef.current)) {
            if (runtime.tasks.has(conversation.id) && (conversation.id === editor.id || isPocketGroup(conversation) && conversation.members.some(member => member.id === editor.id))) {
              abortPocketTask(props.sessionId, conversation.id);
            }
          }
        }
        updateContact(editor.id, contact => {
          let emotionProfile = effectiveEmotionProfileForGender(contact.emotionProfile, validated.gender);
          if (previous?.gender === "male" && validated.gender === "female" && emotionProfile?.cycleEnabled === undefined && !emotionProfile?.cycleStart) {
            emotionProfile = { ...emotionProfile, cycleEnabled: true, cycleStart: randomPocketCycleStart() };
          }
          const birthday = normalizePocketBirthday(editor.draft.birthday);
          const zodiac = editor.draft.zodiac ?? zodiacFromBirthday(birthday);
          if (zodiac && emotionProfile) emotionProfile = { ...emotionProfile, zodiac };
          else if (zodiac) emotionProfile = { zodiac };
          const age = normalizePocketAge(editor.draft.age);
          const signature = normalizePocketSignature(editor.draft.signature);
          const ttsVoiceId = editor.draft.ttsVoiceId?.trim() || undefined;
          const indexTtsVoiceId = editor.draft.indexTtsVoiceId?.trim() || undefined;
          const breezeTtsVoiceId = editor.draft.breezeTtsVoiceId?.trim() || undefined;
          return {
            ...contact, ...editor.draft,
            uid: contact.uid || validated.uid,
            name: validated.name, nickname: validated.nickname, gender: validated.gender,
            age, birthday, zodiac, signature, ttsVoiceId, indexTtsVoiceId, breezeTtsVoiceId,
            personality: validated.personality, avatar: validated.avatar, greeting: validated.greeting, emotionProfile,
          };
        });
      }
      else {
        if (stateRef.current.contacts.some(person => pocketFriendName(person.name) === pocketFriendName(validated.name))) throw new Error("这位同名朋友已经在通讯录里了。");
        const contact = resetPocketContactChat(validated, nickname);
        updateState(previous => ({ ...previous, contacts: [...previous.contacts, contact] }));
        openContact(contact);
      }
      setEditor(null);
    } catch (error) { setEditorError(error instanceof Error ? error.message : "联系人没有保存成功。"); }
  }

  function sendMessage() {
    const contact = getPocketConversations(stateRef.current).find(item => item.id === contactId);
    if (!contact) return;
    const content = (drafts[contact.id] || "").trim();
    if (!content) { void generateReply(); return; }
    appendMessages(contact.id, [{ id: pocketId(), role: "user", content, createdAt: new Date().toISOString(), ...(quote ? { quote } : {}) }]);
    setQuote(null);
    setDraft(contact.id, "");
    setError(contact.id, "");
  }

  async function generateCharacterWechat(contactsOnly = false) {
    if (!owner) return;
    const taskKey = `generate:${owner.id}`;
    const view = stateRef.current;
    const targetOwner = owner;
    const activeNickname = nickname;
    const activeUserProfile = props.userProfile;
    const activeProvider = selection.provider;
    const activeModelId = selection.modelId;
    const activePrompts = promptsRef.current;
    const task: PocketContact = { ...targetOwner, id: contactsOnly ? `generate-contacts:${targetOwner.id}` : taskKey, phoneOwner: targetOwner, messages: [], greeting: "", contextCharacterCardIds: targetOwner.sourceCharacterCardId ? [targetOwner.sourceCharacterCardId] : [] };
    const context = withWechatTime(buildConversation(props.sessionId, task, { nickname: activeNickname, bio: targetOwner.personality }, "reply"));
    const promptBody = characterPhoneGenerationPrompt(targetOwner, view, activeUserProfile, contactsOnly, activePrompts);
    setError("generation", "");
    runPocketTask(props.sessionId, taskKey, { ownerId: targetOwner.id }, async ({ signal }) => {
      const timeout = setTimeout(() => abortPocketTask(props.sessionId, taskKey, new Error("生成等待超时，请重试。")), 120000);
      try {
        const raw = await requestPocketReply(activeProvider, activeModelId, [...context, { role: "user", content: promptBody }], signal, 8192);
        if (signal.aborted) return;
        // Validate the complete response before changing storage or shared history.
        commitPocketRootState(props.sessionId, (latestView, latestRoot) =>
          applyCharacterPhoneGeneration(latestView, raw, [activeUserProfile.nickname, latestRoot.settings.nickname], targetOwner, contactsOnly),
        { ownerId: targetOwner.id, userProfile: activeUserProfile });
      } catch (error) {
        if (!signal.aborted || signal.reason instanceof Error && signal.reason.name !== "AbortError") {
          setError("generation", error instanceof Error ? error.message : "生成失败，请重试。");
        }
      } finally {
        clearTimeout(timeout);
      }
    });
  }

  function saveNote(id: string | undefined, title: string, body: string) {
    const note = makePocketNote(title, body, pocketWechatNow(rootRef.current.wechatClock!));
    updateState(previous => {
      const notes = previous.notes || [];
      if (id && !notes.some(note => note.id === id)) throw new Error("这条便签已被删除，请返回列表。");
      return { ...previous, notes: id ? notes.map(saved => saved.id === id ? { ...saved, title: note.title, body: note.body } : saved) : [...notes, note] };
    });
  }

  async function generateCharacterNotes() {
    if (!owner) return;
    const targetOwner = owner;
    const task = pocketNotesConversation(targetOwner, stateRef.current.notes || []);
    const activeUserProfile = props.userProfile;
    const activeProvider = selection.provider;
    const activeModelId = selection.modelId;
    const activePrompts = promptsRef.current;
    const realUser = { nickname: rootRef.current.settings.nickname.trim() || activeUserProfile.nickname, bio: activeUserProfile.bio };
    const context = withWechatTime(buildConversation(props.sessionId, task, realUser, "reply"));
    const promptBody = pocketNotesGenerationPrompt(targetOwner, stateRef.current.notes || [], realUser, activePrompts);
    setError("notes", "");
    runPocketTask(props.sessionId, task.id, { ownerId: targetOwner.id }, async ({ signal }) => {
      const timeout = setTimeout(() => abortPocketTask(props.sessionId, task.id, new Error("生成等待超时，请重试。")), 120000);
      try {
        const raw = await requestPocketReply(activeProvider, activeModelId, [...context, { role: "user", content: promptBody }], signal, 6144);
        if (signal.aborted) return;
        commitPocketRootState(props.sessionId, (latestView, latestRoot) => ({
          ...latestView,
          notes: applyPocketNotesGeneration(latestView.notes || [], raw, pocketWechatNow(latestRoot.wechatClock!)),
        }), { ownerId: targetOwner.id, userProfile: activeUserProfile });
      } catch (error) {
        if (!signal.aborted || signal.reason instanceof Error && signal.reason.name !== "AbortError") {
          setError("notes", error instanceof Error ? error.message : "便签生成失败，请重试。");
        }
      } finally {
        clearTimeout(timeout);
      }
    });
  }

  function addBrowserEntry(queryText: string, noteText: string) {
    const entry = makePocketBrowserEntry(queryText, noteText, pocketWechatNow(rootRef.current.wechatClock!));
    updateState(previous => ({ ...previous, browserHistory: [...previous.browserHistory || [], entry] }));
  }

  async function generateCharacterBrowser() {
    if (!owner) return;
    const targetOwner = owner;
    const task = pocketBrowserConversation(targetOwner, stateRef.current.browserHistory || []);
    const activeUserProfile = props.userProfile;
    const activeProvider = selection.provider;
    const activeModelId = selection.modelId;
    const activePrompts = promptsRef.current;
    const realUser = { nickname: rootRef.current.settings.nickname.trim() || activeUserProfile.nickname, bio: activeUserProfile.bio };
    const context = withWechatTime(buildConversation(props.sessionId, task, realUser, "reply"));
    const promptBody = pocketBrowserGenerationPrompt(targetOwner, stateRef.current.browserHistory || [], realUser, activePrompts);
    setError("browser", "");
    runPocketTask(props.sessionId, task.id, { ownerId: targetOwner.id }, async ({ signal }) => {
      const timeout = setTimeout(() => abortPocketTask(props.sessionId, task.id, new Error("生成等待超时，请重试。")), 120000);
      try {
        const raw = await requestPocketReply(activeProvider, activeModelId, [...context, { role: "user", content: promptBody }], signal, 4096);
        if (signal.aborted) return;
        commitPocketRootState(props.sessionId, (latestView, latestRoot) => ({
          ...latestView,
          browserHistory: applyPocketBrowserGeneration(latestView.browserHistory || [], raw, pocketWechatNow(latestRoot.wechatClock!)),
        }), { ownerId: targetOwner.id, userProfile: activeUserProfile });
      } catch (error) {
        if (!signal.aborted || signal.reason instanceof Error && signal.reason.name !== "AbortError") {
          setError("browser", error instanceof Error ? error.message : "搜索记录生成失败，请重试。");
        }
      } finally {
        clearTimeout(timeout);
      }
    });
  }

  function forwardRedNoteToWechat(targetId: string, sharedNote: RedNote) {
    const excerpt = (sharedNote.content || sharedNote.coverText || "").replace(/\s+/g, " ").trim().slice(0, 120);
    updateState(previous => appendPocketAttachment(previous, targetId, {
      kind: "red_note",
      noteId: sharedNote.id,
      title: sharedNote.title,
      author: sharedNote.author,
      excerpt,
      ...(sharedNote.images[0] ? { coverUrl: sharedNote.images[0] } : {}),
    }));
  }

  function openRedNoteFromWechat(targetNoteId: string) {
    if (owner) return;
    setRedInitialNoteId(targetNoteId);
    setApp("xiaohongshu");
  }

  function updateMoment(id: string, change: (post: PocketMoment) => PocketMoment) {
    updateState(previous => {
      const post = previous.moments?.find(post => post.id === id);
      const circle = pocketMomentActors(rootRef.current, ownerId, props.userProfile);
      if (!post || !canSeePocketMoment(post, circle.viewer.id)) throw new Error("这条动态已删除或不可见，请刷新列表。");
      const changed = change(post);
      const next = { ...previous, moments: previous.moments!.map(item => item.id === id ? changed : item) };
      return ownerId ? next : applyPocketMomentFeedback(next, post, changed);
    });
  }
  function publishMoment(draft: MomentDraft, id?: string) {
    const circle = pocketMomentActors(rootRef.current, ownerId, props.userProfile);
    const post = makePocketMoment(circle.viewer, draft, circle.friends, pocketWechatNow(rootRef.current.wechatClock!));
    if (id) updateMoment(id, saved => {
      if (saved.author.id !== circle.viewer.id) throw new Error("只能编辑自己的朋友圈。");
      return normalizePocketMoments([{ ...saved, text: post.text, pic: post.pic, images: post.images, location: post.location, visibility: post.visibility, visibleTo: post.visibleTo, audienceIds: post.audienceIds, audiencePeople: post.audiencePeople }])[0];
    });
    else updateState(previous => ({ ...previous, moments: [...previous.moments || [], post] }));
    setMomentFeedback(id ? "朋友圈已保存。" : "朋友圈已发表。");
  }
  async function generateMoments(kind: "feed" | "self" | "interact" | "reply", postId?: string) {
    if (runtime.tasks.has(POCKET_MOMENTS_ID)) return;
    const currentOwnerId = ownerId;
    const activeUserProfile = props.userProfile;
    const activeProvider = selection.provider;
    const activeModelId = selection.modelId;
    const activePrompts = promptsRef.current;
    const circle = pocketMomentActors(rootRef.current, currentOwnerId, activeUserProfile);
    const target = postId ? stateRef.current.moments?.find(post => post.id === postId) : undefined;
    const actors = [circle.viewer, ...circle.friends];
    const eligible = (kind === "self" ? [circle.viewer] : target ? actors.filter(actor => canSeePocketMoment(target, actor.id) && (kind !== "reply" || actor.id === target.author.id)) : circle.friends).filter(actor => actor.id !== POCKET_MOMENTS_USER_ID);
    setError("moments", ""); setMomentFeedback("");
    if (!eligible.length || postId && !target) { setError("moments", target ? "这条动态暂时没有可以互动的好友。" : "先添加或生成一位微信好友，再刷新朋友圈。"); return; }
    const task = pocketMomentsTask(circle.viewer, actors, eligible.map(actor => actor.id));
    const realUser = { nickname: rootRef.current.settings.nickname.trim() || activeUserProfile.nickname, bio: activeUserProfile.bio };
    const context = withWechatTime(buildConversation(props.sessionId, task, realUser, "reply"));
    const visible = visiblePocketMoments(stateRef.current.moments || [], circle.viewer, circle.friends).filter(post => eligible.every(actor => canSeePocketMoment(post, actor.id)));
    const mainPrompt = pocketMomentsGenerationPrompt(circle.viewer, circle.friends, visible, kind === "self", target, kind === "reply", activePrompts);
    const friendActors = circle.friends.filter(actor => actor.id !== POCKET_MOMENTS_USER_ID);
    const friendPromptRequest = kind === "self" && friendActors.length ? (() => {
      // The owner's private background must not reach their contacts.
      const friendTask = pocketMomentsTask(circle.viewer, actors, friendActors.map(actor => actor.id));
      const friendContext = withWechatTime(buildConversation(props.sessionId, friendTask, realUser, "reply"));
      const friendVisible = visiblePocketMoments(stateRef.current.moments || [], circle.viewer, circle.friends).filter(post => friendActors.every(actor => canSeePocketMoment(post, actor.id)));
      return [...friendContext, { role: "user" as const, content: pocketMomentsGenerationPrompt(circle.viewer, circle.friends, friendVisible, false, undefined, false, activePrompts) }];
    })() : null;

    runPocketTask(props.sessionId, POCKET_MOMENTS_ID, { ownerId: currentOwnerId }, async ({ signal }) => {
      const timeout = setTimeout(() => abortPocketTask(props.sessionId, POCKET_MOMENTS_ID, new Error("生成等待超时，请重试。")), 120000);
      try {
        const raw = await requestPocketReply(activeProvider, activeModelId, [...context, { role: "user", content: mainPrompt }], signal, 6144);
        if (signal.aborted) return;
        let friendRaw: string | undefined;
        if (friendPromptRequest) {
          friendRaw = await requestPocketReply(activeProvider, activeModelId, friendPromptRequest, signal, 6144);
          if (signal.aborted) return;
        }
        let addedCount = 0;
        commitPocketRootState(props.sessionId, (latestView, latestRoot) => {
          const nowIso = pocketWechatNow(latestRoot.wechatClock!);
          const currentCircle = pocketMomentActors(latestRoot, currentOwnerId, activeUserProfile);
          if (target) {
            const latestTarget = latestView.moments?.find(post => post.id === target.id);
            if (!latestTarget || !canSeePocketMoment(latestTarget, currentCircle.viewer.id)) throw new Error("这条动态已删除或不可见，请刷新列表。");
            const updatedTarget = applyPocketMomentsInteraction(latestTarget, raw, eligible.filter(actor => [currentCircle.viewer, ...currentCircle.friends].some(current => current.id === actor.id)), nowIso);
            return { ...latestView, moments: latestView.moments!.map(post => post.id === target.id ? updatedTarget : post) };
          }
          const before = latestView.moments || [];
          let moments = applyPocketMomentsGeneration(before, raw, currentCircle.viewer, currentCircle.friends, nowIso, kind === "self");
          if (friendRaw !== undefined) moments = applyPocketMomentsGeneration(moments, friendRaw, currentCircle.viewer, currentCircle.friends, nowIso);
          addedCount = moments.length - before.length;
          return { ...latestView, moments };
        }, { ownerId: currentOwnerId, userProfile: activeUserProfile });
        setMomentFeedback(target ? "好友互动已更新。" : addedCount > 0 ? `新增 ${addedCount} 条朋友圈。` : "这次没有新增动态。");
      } catch (error) {
        if (!signal.aborted || signal.reason instanceof Error && signal.reason.name !== "AbortError") {
          setError("moments", error instanceof Error ? error.message : "朋友圈生成失败，请重试。");
        }
      } finally {
        clearTimeout(timeout);
      }
    });
  }

  function generateReply(regenerate = false) {
    const contact = getPocketConversations(stateRef.current).find(item => item.id === contactId);
    if (contact) startPocketReply(props, contact, { ownerId, prompts: promptsRef.current, regenerate });
  }

  function persistCallRecord(
    call: PocketVoiceCallState,
    status: "completed" | "cancelled" | "ended_by_peer",
    durationSeconds: number,
    transcript: PocketCallTranscriptEntry[],
  ) {
    if (savedCallIdsRef.current.has(call.callId)) return;
    savedCallIdsRef.current.add(call.callId);
    const contact = stateRef.current.contacts.find(item => item.id === call.contactId);
    if (!contact) return;
    const id = pocketId();
    const attachment: Extract<PocketAttachment, { kind: "call" }> = {
      kind: "call",
      status,
      durationSeconds: Math.max(0, Math.floor(durationSeconds)),
      callerName: nickname,
      calleeName: pocketDisplayName(contact),
      transcript: transcript.map(({ role, text, createdAt }) => ({ role, text, createdAt })),
    };
    const message: PocketMessage = {
      id,
      role: "user",
      content: pocketAttachmentContent(attachment, id),
      attachment,
      createdAt: new Date().toISOString(),
    };
    commitPocketRootState(props.sessionId, view => ({
      ...view,
      contacts: view.contacts.map(item => item.id === call.contactId ? { ...item, messages: [...item.messages, message] } : item),
    }), { ownerId: call.ownerId, userProfile: props.userProfile });
  }

  function runVoiceCallTurn(callId: string, mode: PocketVoiceCallTurnMode, transcriptSnapshot: PocketCallTranscriptEntry[]) {
    const call = activeCallRef.current;
    if (!call || call.callId !== callId) return;
    const contact = stateRef.current.contacts.find(item => item.id === call.contactId);
    if (!contact) return;
    const activeOwnerId = call.ownerId;
    const activeUserProfile = props.userProfile;
    const activePrompts = promptsRef.current;
    const activeProvider = selection.provider;
    const activeModelId = selection.modelId;
    const startedMs = Date.now();
    const taskKey = `call:${contact.id}`;
    const durationSeconds = call.connectedAt ? Math.max(0, Math.floor((Date.now() - call.connectedAt) / 1000)) : 0;

    if (!activeProvider?.apiBaseUrl.trim() || !activeModelId.trim()) {
      getCallAudio().stopRingback();
      patchCall(callId, { busy: false, error: "先到手机设置选择聊天模型，就可以给 TA 打电话啦。", pendingMode: mode });
      return;
    }

    patchCall(callId, { busy: true, error: "", pendingMode: mode });
    abortPocketTask(props.sessionId, taskKey);

    const userPub = rootRef.current.settings.userProfile;
    const userPromptInfo = owner ? {
      nickname: pocketDisplayName(owner),
      bio: owner.personality,
      uid: resolvePocketUid(owner.id, owner.uid),
      gender: resolvePocketGender(owner.gender, owner.personality, owner.avatar),
      age: owner.age,
      birthday: owner.birthday,
      zodiac: owner.zodiac ?? owner.emotionProfile?.zodiac,
      signature: owner.signature,
    } : {
      nickname: rootRef.current.settings.nickname.trim() || activeUserProfile.nickname.trim() || "小小的我",
      bio: activeUserProfile.bio,
      sendAppBio: activeUserProfile.sendToAi,
      uid: resolvePocketUid("pocket:real-user", userPub?.uid),
      gender: userPub?.gender,
      age: userPub?.age,
      birthday: userPub?.birthday,
      zodiac: userPub?.zodiac ?? zodiacFromBirthday(userPub?.birthday),
      signature: userPub?.signature,
    };

    const nowIso = pocketWechatNow(rootRef.current.wechatClock!);
    const breezeVocalTags = call.ttsEnabled && isPocketBreezeTtsActive(ttsRef.current, resolveContactTtsVoiceId(contact, ttsRef.current));
    const baseMessages = withWechatTime(buildConversation(props.sessionId, contact, userPromptInfo, "continue"));
    const requestMessages = buildPocketVoiceCallMessages(baseMessages, transcriptSnapshot, {
      userName: userPromptInfo.nickname,
      charName: pocketDisplayName(contact),
      mode,
      durationSeconds,
      nowIso,
      previousInnerState: contact.innerState,
      prompts: activePrompts,
      breezeVocalTags,
    });

    runPocketTask(props.sessionId, taskKey, { ownerId: activeOwnerId }, async ({ signal }) => {
      const timeout = setTimeout(() => abortPocketTask(props.sessionId, taskKey, new Error("对方暂时没接通，请重试。")), 120000);
      try {
        const turn = await requestPocketVoiceCallTurn(
          activeProvider,
          activeModelId,
          requestMessages,
          signal,
          contact.innerState,
          activePrompts,
          { breezeVocalTags },
        );
        clearTimeout(timeout);
        if (signal.aborted || activeCallRef.current?.callId !== callId) return;

        if (mode === "pickup") {
          const waitMs = Math.max(0, 650 - (Date.now() - startedMs));
          if (waitMs > 0) {
            await new Promise<void>(resolve => {
              const t = setTimeout(resolve, waitMs);
              signal.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
            });
          }
          if (signal.aborted || activeCallRef.current?.callId !== callId) return;
        }

        const nowTime = new Date().toISOString();
        const actorGender = resolvePocketGender(contact.gender, contact.personality, contact.avatar);
        const latestNowIso = pocketWechatNow(rootRef.current.wechatClock!);
        const updatedInnerState = {
          ...turn.innerState,
          emotion: finalizePocketEmotionTurn(contact.innerState?.emotion, turn.innerState.hormones, {
            nowIso: latestNowIso,
            profile: effectiveEmotionProfileForGender(contact.emotionProfile, actorGender),
            personalityText: contact.personality,
            previousHormones: contact.innerState?.monologue ? contact.innerState.hormones : undefined,
            relationDelta: turn.emotionUpdate?.relationDelta,
            bodyDelta: turn.emotionUpdate?.bodyDelta,
            fear: turn.emotionUpdate?.fear,
            trigger: turn.emotionUpdate?.trigger,
          }),
        };

        commitPocketRootState(props.sessionId, view => ({
          ...view,
          contacts: view.contacts.map(item => item.id === contact.id ? {
            ...item,
            innerState: updatedInnerState,
            innerHistory: [
              ...(item.innerHistory || []),
              {
                id: pocketId(),
                content: updatedInnerState.monologue,
                createdAt: updatedInnerState.updatedAt,
                wechatTime: latestNowIso,
                speaker: { id: item.id, name: pocketDisplayName(item), avatar: item.avatar },
              },
            ],
          } : item),
        }), { ownerId: activeOwnerId, userProfile: activeUserProfile });

        const latestCall = activeCallRef.current;
        if (!latestCall || latestCall.callId !== callId) return;
        const audio = getCallAudio();
        const entryId = pocketId();
        let peerCommitted = false;

        const commitPeerTurn = (extraPatch?: Partial<PocketVoiceCallState>, playHangupNow = true) => {
          if (peerCommitted) return;
          const current = activeCallRef.current;
          if (!current || current.callId !== callId) return;
          peerCommitted = true;
          const nextTranscript = [...current.transcript, { id: entryId, role: "assistant" as const, text: turn.speech, createdAt: nowTime }];
          const connectedAt = current.connectedAt ?? Date.now();
          const nextDuration = Math.max(0, Math.floor((Date.now() - connectedAt) / 1000));
          if (mode === "pickup") {
            audio.stopRingback();
            audio.playConnectTone(current.speaker);
          }
          if (turn.hangUp) {
            if (playHangupNow) audio.playHangupTone(current.speaker);
            patchCall(callId, {
              ...extraPatch,
              phase: "ended",
              endedReason: "peer",
              busy: false,
              error: "",
              connectedAt,
              durationSeconds: nextDuration,
              transcript: nextTranscript,
              pendingMode: undefined,
            });
            persistCallRecord(current, "ended_by_peer", nextDuration, nextTranscript);
          } else {
            patchCall(callId, {
              ...extraPatch,
              phase: "connected",
              busy: false,
              error: "",
              connectedAt,
              durationSeconds: nextDuration,
              transcript: nextTranscript,
              pendingMode: undefined,
            });
          }
        };

        const currentTts = ttsRef.current;
        const preferredVoiceId = resolveContactTtsVoiceId(contact, currentTts);
        const waitForTts = latestCall.ttsEnabled && isPocketTtsReady(currentTts, preferredVoiceId);

        if (!waitForTts) {
          commitPeerTurn();
          if (latestCall.ttsEnabled) {
            audio.speak(turn.speech, actorGender);
          }
          return;
        }

        patchCall(callId, { ttsStatus: "loading", ttsError: "" });
        const result = await audio.speakTts(turn.speech, currentTts, preferredVoiceId, {
          signal,
          onStatus(status, error) {
            patchCall(callId, {
              ttsStatus: status,
              ttsError: status === "error" ? (error || "语音合成失败。") : "",
            });
          },
          onPlayStart() {
            commitPeerTurn({ ttsStatus: "playing", ttsError: "" }, false);
          },
          onPlayEnd() {
            if (turn.hangUp) {
              const latest = activeCallRef.current;
              if (latest && latest.callId === callId) audio.playHangupTone(latest.speaker);
            }
          },
        });
        if (result === "error") {
          commitPeerTurn();
        } else if (result === "aborted" && !signal.aborted && activeCallRef.current?.callId === callId && !activeCallRef.current.ttsEnabled) {
          commitPeerTurn({ ttsStatus: "idle", ttsError: "" });
        }
      } catch (error) {
        if (activeCallRef.current?.callId !== callId) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        if (!signal.aborted || signal.reason instanceof Error && signal.reason.name !== "AbortError") {
          getCallAudio().stopRingback();
          patchCall(callId, {
            busy: false,
            error: error instanceof Error ? error.message : "暂时没有接通，请重试。",
          });
        }
      } finally {
        clearTimeout(timeout);
      }
    });
  }

  function speakVoiceCallText(callId: string, text: string, contact: PocketContact, actorGender: PocketGender) {
    const audio = getCallAudio();
    const currentTts = ttsRef.current;
    const preferredVoiceId = resolveContactTtsVoiceId(contact, currentTts);
    if (isPocketTtsReady(currentTts, preferredVoiceId)) {
      void audio.speakTts(text, currentTts, preferredVoiceId, {
        onStatus(status, error) {
          patchCall(callId, {
            ttsStatus: status,
            ttsError: status === "error" ? (error || "语音合成失败。") : "",
          });
        },
      });
    } else {
      patchCall(callId, { ttsStatus: "idle", ttsError: "" });
      audio.speak(text, actorGender);
    }
  }

  function startVoiceCall(contact: PocketContact) {
    stopPocketVoicePlayback();
    if (activeCallRef.current && activeCallRef.current.contactId === contact.id && activeCallRef.current.phase !== "ended") {
      patchCall(activeCallRef.current.callId, { minimized: false });
      return;
    }
    if (activeCallRef.current) {
      hangUpVoiceCall();
    }
    abortPocketTask(props.sessionId, contact.id);
    const callId = pocketId();
    const autoTts = isPocketTtsReady(ttsRef.current, resolveContactTtsVoiceId(contact, ttsRef.current));
    const call: PocketVoiceCallState = {
      callId,
      contactId: contact.id,
      ownerId,
      phase: "dialing",
      startedAt: new Date().toISOString(),
      durationSeconds: 0,
      muted: false,
      speaker: false,
      ttsEnabled: autoTts,
      ttsStatus: "idle",
      ttsError: "",
      minimized: false,
      busy: true,
      error: "",
      transcript: [],
      pendingMode: "pickup",
    };
    activeCallRef.current = call;
    setActiveCall(call);
    if (canChat) getCallAudio().startRingback(false);
    runVoiceCallTurn(callId, "pickup", []);
  }

  function sendVoiceCallUtterance(text: string) {
    const call = activeCallRef.current;
    if (!call || call.phase !== "connected" || call.busy) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    getCallAudio().stopSpeech();
    const entry = { id: pocketId(), role: "user" as const, text: trimmed, createdAt: new Date().toISOString() };
    const nextTranscript = [...call.transcript, entry];
    patchCall(call.callId, { muted: false, transcript: nextTranscript, error: "", ttsStatus: "idle", ttsError: "" });
    runVoiceCallTurn(call.callId, "reply", nextTranscript);
  }

  function nudgeVoiceCallSilence() {
    const call = activeCallRef.current;
    if (!call || call.phase !== "connected" || call.busy) return;
    runVoiceCallTurn(call.callId, "silence", call.transcript);
  }

  function stopVoiceCallTurn() {
    const call = activeCallRef.current;
    if (!call) return;
    abortPocketTask(props.sessionId, `call:${call.contactId}`);
    getCallAudio().stopRingback();
    getCallAudio().stopSpeech();
    patchCall(call.callId, { busy: false, ttsStatus: "idle", ttsError: "" });
  }

  function retryVoiceCallTurn() {
    const call = activeCallRef.current;
    if (!call || call.phase === "ended") return;
    const mode = call.pendingMode || (call.phase === "dialing" ? "pickup" : call.transcript.at(-1)?.role === "user" ? "reply" : "silence");
    if (mode === "pickup" && canChat) getCallAudio().startRingback(call.speaker);
    runVoiceCallTurn(call.callId, mode, call.transcript);
  }

  function hangUpVoiceCall() {
    const call = activeCallRef.current;
    if (!call) return;
    abortPocketTask(props.sessionId, `call:${call.contactId}`);
    const audio = getCallAudio();
    audio.stopRingback();
    audio.stopSpeech();
    if (call.phase !== "ended") {
      audio.playHangupTone(call.speaker);
      const isCancelled = call.phase === "dialing";
      const duration = isCancelled || !call.connectedAt ? 0 : Math.max(0, Math.floor((Date.now() - call.connectedAt) / 1000));
      persistCallRecord(call, isCancelled ? "cancelled" : "completed", duration, call.transcript);
    }
    activeCallRef.current = null;
    setActiveCall(null);
  }

  function settleTransfer(messageId: string, action: "received" | "returned") {
    try {
      updateState(previous => settlePocketTransfer(previous, contactId, messageId, action, "user"));
      setError(contactId, "");
    } catch (cause) { setError(contactId, cause instanceof Error ? cause.message : "转账处理失败。"); }
  }
  function toggleVoice(messageId: string) {
    const update = <T extends PocketConversation>(conversation: T): T => conversation.id === contactId ? { ...conversation, messages: conversation.messages.map(message => message.id === messageId && message.attachment?.kind === "voice" ? { ...message, attachment: { ...message.attachment, shown: !message.attachment.shown } } : message) } : conversation;
    updateState(previous => ({ ...previous, contacts: previous.contacts.map(update), groups: previous.groups.map(update) }));
  }
  function updateVoiceAttachmentMeta(
    conversationId: string,
    messageId: string,
    patch: { seconds?: number; waveform?: number[]; hasAudio?: boolean; unplayed?: boolean | undefined },
  ) {
    updateState(previous => {
      const update = <T extends PocketConversation>(conversation: T): T => conversation.id !== conversationId ? conversation : {
        ...conversation,
        messages: conversation.messages.map(entry => {
          if (entry.id !== messageId || entry.attachment?.kind !== "voice") return entry;
          const next = { ...entry.attachment };
          if (typeof patch.seconds === "number") next.seconds = Math.max(1, Math.min(60, Math.round(patch.seconds)));
          if (patch.waveform?.length) next.waveform = patch.waveform;
          if (patch.hasAudio === true) next.hasAudio = true;
          if ("unplayed" in patch) {
            if (patch.unplayed) next.unplayed = true;
            else delete next.unplayed;
          }
          return { ...entry, attachment: next, content: pocketAttachmentContent(next, entry.id) };
        }),
      };
      return { ...previous, contacts: previous.contacts.map(update), groups: previous.groups.map(update) };
    });
  }
  function isVoicePlayable(message: PocketMessage, conversation: PocketConversation): boolean {
    if (message.attachment?.kind !== "voice" || message.role === "user") return false;
    if (message.attachment.hasAudio || hasMemoryPocketVoiceAudio(message.id)) return true;
    const speakerId = message.speaker?.id || (!isPocketGroup(conversation) ? conversation.id : "");
    const speakerContact = state.contacts.find(c => c.id === speakerId)
      || (isPocketGroup(conversation) ? conversation.members.find(m => m.id === speakerId) : conversation);
    return isPocketTtsReady(ttsStore.settings, resolveContactTtsVoiceId(speakerContact, ttsStore.settings));
  }
  function handleVoicePlay(message: PocketMessage, conversation: PocketConversation) {
    if (message.attachment?.kind !== "voice") return;
    if (message.role === "user") {
      toggleVoice(message.id);
      return;
    }
    const playback = getPocketVoicePlaybackState();
    if (playback.messageId === message.id && (playback.status === "playing" || playback.status === "loading")) {
      stopPocketVoicePlayback();
      return;
    }
    const speakerId = message.speaker?.id || (!isPocketGroup(conversation) ? conversation.id : "");
    const speakerContact = stateRef.current.contacts.find(c => c.id === speakerId)
      || (isPocketGroup(conversation) ? conversation.members.find(m => m.id === speakerId) : conversation);
    const preferredVoiceId = resolveContactTtsVoiceId(speakerContact, ttsRef.current);
    const ttsReady = isPocketTtsReady(ttsRef.current, preferredVoiceId);
    const hasAudio = Boolean(message.attachment.hasAudio || hasMemoryPocketVoiceAudio(message.id));
    if (!hasAudio && !ttsReady) {
      toggleVoice(message.id);
      return;
    }
    callAudioRef.current?.stopSpeech();
    const text = message.attachment.text;
    const durationHint = message.attachment.seconds;
    const hadUnplayed = Boolean(message.attachment.unplayed);
    void playPocketVoiceMessage(message.id, {
      text,
      durationHint,
      tts: ttsReady ? ttsRef.current : undefined,
      preferredVoiceId,
      onSynthesized: ({ seconds, waveform }) => {
        updateVoiceAttachmentMeta(conversation.id, message.id, { seconds, waveform, hasAudio: true });
      },
      onPlayStart: () => {
        if (hadUnplayed) updateVoiceAttachmentMeta(conversation.id, message.id, { unplayed: undefined });
      },
    }).then(result => {
      if (result === "aborted" && !ttsReady && !hasAudio) {
        toggleVoice(message.id);
      }
    });
  }

  const searchedContacts = conversations.filter(contact => [contact.name, pocketDisplayName(contact)].some(name => name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())));
  const listedContacts = [...searchedContacts].sort((a, b) => tab === "contacts" ? pocketDisplayName(a).localeCompare(pocketDisplayName(b), "zh-CN") : (b.messages.at(-1)?.createdAt || b.createdAt).localeCompare(a.messages.at(-1)?.createdAt || a.createdAt));
  const draft = activeContact ? drafts[activeContact.id] || "" : "";
  const patchDraft = (patch: Partial<ContactDraft>) => setEditor(previous => previous ? { ...previous, draft: { ...previous.draft, ...patch } } : null);
  const switchDraftGender = (gender: PocketGender) => setEditor(previous => previous ? { ...previous, draft: { ...previous.draft, gender, avatar: safePocketAvatar(previous.draft.avatar, gender) } } : null);
  const groupChoices = groupEditor ? [...state.contacts.map(pocketGroupMember), ...groupEditor.members.filter(member => !state.contacts.some(contact => contact.id === member.id))] : [];
  function saveGroup(event: FormEvent) {
    event.preventDefault(); if (!groupEditor) return;
    try {
      const members = groupEditor.memberIds.map(id => groupChoices.find(member => member.id === id)).filter((member): member is PocketGroupMember => !!member);
      const validated = makePocketGroup(groupEditor.name, members, nickname);
      if (groupEditor.id) updateGroup(groupEditor.id, group => ({ ...group, name: validated.name, members: validated.members }));
      else { updateState(previous => ({ ...previous, groups: [...previous.groups, validated] })); openContact(validated); }
      setGroupEditor(null);
    } catch (error) { setEditorError(error instanceof Error ? error.message : "群聊没有保存成功。"); }
  }

  const currentUserUid = owner ? resolvePocketUid(owner.id, owner.uid) : resolvePocketUid("pocket:real-user", rootState.settings.userProfile?.uid);
  const resolvedProfile = (() => {
    if (!profileTarget) return null;
    if (profileTarget.kind === "self") {
      if (owner) {
        return {
          name: owner.name, nickname: owner.nickname, avatar: owner.avatar, uid: resolvePocketUid(owner.id, owner.uid),
          gender: resolvePocketGender(owner.gender, owner.personality, owner.avatar),
          age: owner.age, birthday: owner.birthday, zodiac: owner.zodiac ?? owner.emotionProfile?.zodiac, signature: owner.signature,
          isSelf: true, momentAuthorId: owner.id, contact: undefined as PocketContact | undefined,
        };
      }
      const up = rootState.settings.userProfile;
      return {
        name: nickname, nickname: rootState.settings.nickname || undefined, avatar: userProfile.avatarImage, uid: resolvePocketUid("pocket:real-user", up?.uid),
        gender: up?.gender, age: up?.age, birthday: up?.birthday, zodiac: up?.zodiac ?? zodiacFromBirthday(up?.birthday), signature: up?.signature,
        isSelf: true, momentAuthorId: POCKET_MOMENTS_USER_ID, contact: undefined as PocketContact | undefined,
      };
    }
    if (profileTarget.kind === "contact") {
      const target = state.contacts.find(item => item.id === profileTarget.id);
      if (!target) return null;
      return {
        name: target.name, nickname: target.nickname, avatar: target.avatar,
        uid: target.syncedOwnerId ? resolvePocketUid("pocket:real-user", rootState.settings.userProfile?.uid) : resolvePocketUid(target.id, target.uid),
        gender: target.syncedOwnerId ? rootState.settings.userProfile?.gender : resolvePocketGender(target.gender, target.personality, target.avatar),
        age: target.age, birthday: target.birthday, zodiac: target.zodiac ?? target.emotionProfile?.zodiac, signature: target.signature,
        isSelf: false, momentAuthorId: target.syncedOwnerId ? POCKET_MOMENTS_USER_ID : target.id, contact: target,
      };
    }
    const member = state.contacts.find(item => item.id === profileTarget.member.id) || profileTarget.member;
    const matchContact = state.contacts.find(item => item.id === member.id);
    return {
      name: member.name, nickname: member.nickname, avatar: member.avatar, uid: resolvePocketUid(member.id, member.uid),
      gender: resolvePocketGender(member.gender, member.personality, member.avatar),
      age: member.age, birthday: member.birthday, zodiac: member.zodiac ?? member.emotionProfile?.zodiac, signature: member.signature,
      isSelf: false, momentAuthorId: member.id, contact: matchContact,
    };
  })();

  return <section className="pocket-panel" aria-label="口袋手机">
    <header className="pocket-panel-header">
      <button type="button" onClick={props.onBack} aria-label="返回右侧工具"><ArrowLeft size={17} /></button>
      <span><strong>{owner ? `${pocketDisplayName(owner)}的手机` : "口袋手机"}</strong></span>
      <button type="button" onClick={props.onClose} aria-label="关闭手机模块"><X size={17} /></button>
    </header>
    <div className="pocket-stage">
      <div className={`pocket-device theme-${state.settings.theme}${state.settings.largeText ? " large-text" : ""}`} style={{ "--pocket-swatch": currentTheme.color } as CSSProperties}>
        <div className="pocket-side-button" aria-hidden="true" />
        <div className={`pocket-screen app-${app}${activeCall && !activeCall.minimized ? " has-voice-call" : ""}`}>
          <div className="pocket-status"><span>{formatTime(wechatNow.toISOString())}</span><PocketWechatIsland chats={conversations} unread={modalOpen ? 0 : unread} onOpen={openContact} /><span aria-label="信号良好，电量充足"><Signal size={12} /><Wifi size={12} /><BatteryFull size={17} /></span></div>
          {(storageWarning || promptSettings.storageWarning || friendLibrary.storageWarning || ttsStore.storageWarning) && <div className="pocket-storage-warning" role="alert">{[storageWarning, promptSettings.storageWarning, friendLibrary.storageWarning, ttsStore.storageWarning].filter(Boolean).join(" ")}</div>}
          <div className="pocket-content" key={app} inert={modalOpen}>
            {app === "home" ? <div className="pocket-home">
              {owner && <button className="pocket-owner-back" type="button" onClick={() => switchOwner("")}><ArrowLeft size={16} />选择其他角色</button>}
              <div className="pocket-home-date"><span>{wechatNow.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" })}</span><strong>{formatTime(wechatNow.toISOString())}</strong></div>
              <div className="pocket-app-grid">
                <button className="pocket-app-icon" type="button" onClick={() => openWechat()} aria-label="打开微信" aria-description={unread ? `${unread} 条未读` : undefined}><span className="pocket-icon-wechat"><MessageCircle size={33} strokeWidth={2.3} fill="white" /><MessageCircle className="pocket-chat-icon-small" size={23} fill="#d8f4dc" /><UnreadBadge count={unread} /></span><strong>微信</strong></button>
                {owner && <button className="pocket-app-icon" type="button" onClick={() => setApp("notes")} aria-label="打开便签"><span className="pocket-icon-notes" /><strong>便签</strong></button>}
                {owner && <button className="pocket-app-icon" type="button" onClick={() => setApp("browser")} aria-label="打开浏览器"><span className="pocket-icon-browser"><Globe size={32} /></span><strong>浏览器</strong></button>}
                {owner && <button className="pocket-app-icon" type="button" onClick={() => setApp("life")} aria-label="打开日常"><span className="pocket-icon-life"><Sun size={32} /></span><strong>日常</strong></button>}
                {!owner && <button className="pocket-app-icon" type="button" onClick={() => setApp("xiaohongshu")} aria-label="打开小红书"><span className="pocket-icon-xiaohongshu"><b>小红书</b></span><strong>小红书</strong></button>}
                {!owner && <button className="pocket-app-icon" type="button" onClick={() => setApp("character")} aria-label="打开ta的手机"><span className="pocket-icon-character"><UserRound size={33} /></span><strong>ta 的手机</strong></button>}
                <button className="pocket-app-icon" type="button" onClick={() => setApp("calendar")} aria-label="打开日历"><span className="pocket-icon-calendar"><CalendarDays size={33} /></span><strong>日历</strong></button>
                <button className="pocket-app-icon" type="button" onClick={() => setApp("settings")} aria-label="打开手机设置"><span className="pocket-icon-settings"><Settings size={34} strokeWidth={1.7} /></span><strong>设置</strong></button>
              </div>
            </div> : app === "profile" && resolvedProfile ? <PocketProfileView
              name={resolvedProfile.name}
              nickname={resolvedProfile.nickname}
              avatar={resolvedProfile.avatar}
              uid={resolvedProfile.uid}
              gender={resolvedProfile.gender}
              age={resolvedProfile.age}
              birthday={resolvedProfile.birthday}
              zodiac={resolvedProfile.zodiac}
              signature={resolvedProfile.signature}
              isSelf={resolvedProfile.isSelf}
              moments={visiblePocketMoments(state.moments || [], momentCircle.viewer, momentCircle.friends, resolvedProfile.momentAuthorId)}
              onBack={() => setApp(profileReturn)}
              onOpenMoments={() => { setMomentsAuthorId(resolvedProfile.momentAuthorId); setMomentsReturn("profile"); setApp("moments"); }}
              onMessage={resolvedProfile.contact ? () => openContact(resolvedProfile.contact!) : undefined}
              onEdit={resolvedProfile.isSelf && !owner ? () => setApp("settings") : resolvedProfile.contact && !resolvedProfile.contact.syncedOwnerId ? () => editContact(resolvedProfile.contact!) : undefined}
            /> : app === "moments" ? <PocketWechatMoments viewer={momentCircle.viewer} friends={momentCircle.friends} posts={state.moments || []} cover={state.momentCovers?.[momentCircle.viewer.id] || ""} initialAuthorId={momentsAuthorId} busy={anyPhoneTaskRunning} pending={isContactPending(POCKET_MOMENTS_ID)} error={errors.moments || ""} feedback={momentFeedback}
              onPublish={publishMoment} onLike={id => updateMoment(id, post => togglePocketMomentLike(post, momentCircle.viewer, pocketWechatNow(rootRef.current.wechatClock!)))}
              onComment={(id, text, replyTo) => updateMoment(id, post => addPocketMomentComment(post, momentCircle.viewer, text, pocketWechatNow(rootRef.current.wechatClock!), replyTo))}
              onDelete={id => setConfirmation({ title: "删除这条朋友圈？", description: "动态及其点赞、评论和对应会话记录将同步删除。", action: () => { abortPocketTask(props.sessionId, POCKET_MOMENTS_ID); updateState(previous => ({ ...previous, moments: (previous.moments || []).filter(post => post.id !== id) })); } })}
              onDeleteComment={(id, commentId) => updateMoment(id, post => ({ ...post, comments: post.comments.filter(comment => comment.id !== commentId || comment.person.id !== momentCircle.viewer.id && post.author.id !== momentCircle.viewer.id) }))}
              onGenerate={(kind, id) => void generateMoments(kind, id)} onCancel={() => abortPocketTask(props.sessionId, POCKET_MOMENTS_ID)}
              onClear={ids => setConfirmation({ title: "清空当前朋友圈？", description: "当前列表中的动态及对应会话记录将删除。", action: () => { abortPocketTask(props.sessionId, POCKET_MOMENTS_ID); updateState(previous => ({ ...previous, moments: (previous.moments || []).filter(post => !ids.includes(post.id)) })); } })}
              onCover={url => updateState(previous => ({ ...previous, momentCovers: { ...previous.momentCovers, [momentCircle.viewer.id]: url } }))} onExit={() => { setMomentsAuthorId(""); if (momentsReturn === "profile" && profileTarget) { setApp("profile"); } else if (momentsReturn === "life") { setApp("life"); } else { setApp("wechat"); setContactId(""); } setMomentsReturn("wechat"); }}
            /> : app === "notes" && owner ? <PocketNotes notes={state.notes || []} pending={isContactPending(`notes:${owner.id}`)} busy={anyPhoneTaskRunning} error={errors.notes || ""} onGenerate={() => void generateCharacterNotes()} onCancel={() => abortPocketTask(props.sessionId, `notes:${owner.id}`)} onSave={saveNote} onDelete={id => setConfirmation({ title: "删除这条便签？", description: "便签及当前会话中的对应记录将删除。", action: () => { updateState(previous => ({ ...previous, notes: (previous.notes || []).filter(note => note.id !== id) })); } })} onExit={() => setApp("home")} /> : app === "browser" && owner ? <PocketBrowser ownerName={pocketDisplayName(owner)} entries={state.browserHistory || []} pending={isContactPending(`browser:${owner.id}`)} busy={anyPhoneTaskRunning} error={errors.browser || ""} onGenerate={() => void generateCharacterBrowser()} onCancel={() => abortPocketTask(props.sessionId, `browser:${owner.id}`)} onAdd={addBrowserEntry} onDelete={id => updateState(previous => ({ ...previous, browserHistory: (previous.browserHistory || []).filter(entry => entry.id !== id) }))} onClear={() => setConfirmation({ title: "清空浏览器搜索记录？", description: "该角色的所有搜索历史及当前会话中的对应记录将删除。", action: () => { abortPocketTask(props.sessionId, `browser:${owner.id}`); updateState(previous => ({ ...previous, browserHistory: [] })); } })} onExit={() => setApp("home")} /> : app === "life" && owner ? (() => {
              const ownerGender = resolvePocketGender(owner.gender, owner.personality, owner.avatar);
              const ownerRoutine = effectivePocketPersonality(effectiveEmotionProfileForGender(owner.emotionProfile, ownerGender), owner.personality);
              return <PocketCharacterLifeView
                life={state.life}
                nowIso={wechatNow.toISOString()}
                sleepTime={ownerRoutine.sleepTime}
                wakeTime={ownerRoutine.wakeTime}
                lifeAuto={!!rootState.settings.lifeAuto}
                pending={isContactPending(`life:${owner.id}`)}
                busy={anyPhoneTaskRunning}
                error={errors[`life:${owner.id}`] || ""}
                onToggleAuto={() => updateSettings({ lifeAuto: !rootState.settings.lifeAuto })}
                onGenerate={() => advanceCharacterLife(owner.id)}
                onCancel={() => abortPocketTask(props.sessionId, `life:${owner.id}`)}
                onDeleteEpisode={id => updateState(previous => previous.life ? { ...previous, life: { ...previous.life, episodes: previous.life.episodes.filter(item => item.id !== id) } } : previous)}
                onClear={() => setConfirmation({ title: "清空日常记录？", description: "该角色的作息表、侧剧情及当前会话中的对应记录将删除。", action: () => { abortPocketTask(props.sessionId, `life:${owner.id}`); updateState(previous => ({ ...previous, life: undefined })); } })}
                onOpenTrace={openLifeTrace}
                onExit={() => setApp("home")}
              />;
            })() : app === "calendar" ? <PocketCalendar now={wechatNow.toISOString()} onJump={jumpCalendar} onExit={() => setApp("home")} /> : app === "character" ? <div className="pocket-list-body pocket-scroll">
              <div className="pocket-app-heading">
                <button type="button" onClick={() => setApp("home")} aria-label="返回手机桌面"><ArrowLeft size={19} /></button>
                <h2 style={{ flex: 1 }}>ta 的手机</h2>
                {rootState.contacts.length > 0 && (
                  <button
                    type="button"
                    aria-label="推进角色动态"
                    title="推进角色动态"
                    disabled={anyPhoneTaskRunning}
                    onClick={() => advanceCharacterLife(rootState.contacts[0].id)}
                  >
                    <Sparkles size={18} />
                  </button>
                )}
              </div>
              {rootState.contacts.map(contact => {
                const cGender = resolvePocketGender(contact.gender, contact.personality, contact.avatar);
                const cProfile = effectiveEmotionProfileForGender(contact.emotionProfile, cGender);
                const cRoutine = effectivePocketPersonality(cProfile, contact.personality);
                const mood = contact.innerState?.hormones
                  ? computePocketEmotionSnapshot(contact.innerState.hormones, contact.innerState.emotion, cProfile, wechatNow.toISOString(), contact.personality, contact.innerState.emotion?.lastAt || contact.innerState.updatedAt)
                  : undefined;
                const live = resolvePocketCurrentLifeStatus(rootState.characterPhones?.[contact.id]?.life, wechatNow.toISOString(), cRoutine.sleepTime, cRoutine.wakeTime);
                return <button className="pocket-contact-row" type="button" key={contact.id} onClick={() => switchOwner(contact.id)} aria-label={`查看${pocketDisplayName(contact)}的手机`}><Avatar avatar={contact.avatar} name={pocketDisplayName(contact)} /><span><strong>{pocketDisplayName(contact)}</strong>{(mood || live) && <span className="pocket-owner-meta">{mood && <small className="pocket-owner-mood">{mood.outer}</small>}{live && <small className="pocket-owner-live"><MapPin size={10} />{live.location ? `${live.location} · ` : ""}{live.status}</small>}</span>}</span><ChevronRight size={16} /></button>;
              })}
              {!rootState.contacts.length && <div className="pocket-empty"><p>先在你的微信通讯录添加一位角色。</p><button className="pocket-primary" type="button" onClick={() => { openWechat("contacts"); addContact(); }}>添加手机主人</button></div>}
            </div> : app === "xiaohongshu" ? <PocketXiaohongshu sessionId={props.sessionId} nickname={nickname} bio={props.userProfile.bio} avatar={userProfile.avatarImage} roles={getRedRoles(state.contacts, props.personas)} provider={selection.provider} modelId={selection.modelId} promptOverrides={promptSettings.prompts} wechatTargets={[...state.contacts.map(item => ({ id: item.id, name: pocketDisplayName(item), avatar: item.avatar })), ...state.groups.map(item => ({ id: item.id, name: item.name, avatar: item.members[0]?.avatar || DEFAULT_POCKET_AVATAR, isGroup: true }))]} initialNoteId={redInitialNoteId} onClearInitialNote={clearRedInitialNote} onForwardToWechat={forwardRedNoteToWechat} onBuildConversation={buildConversation} onSyncContext={props.onSyncContext} onMessage={openRedFriend} onSettings={() => setApp("settings")} onExit={() => setApp("home")} /> : app === "settings" ? <PocketPhoneSettings key={props.sessionId} settings={state.settings} promptOverrides={promptSettings.prompts} ttsSettings={ttsStore.settings} nickname={nickname} userUid={currentUserUid} owner={!!owner} providers={props.providers} provider={selection.provider} modelId={selection.modelId} canChat={canChat} onChange={updateSettings} onPromptChange={updatePrompts} onTtsChange={updateTtsSettings} onExit={() => setApp("home")} /> : <div className="pocket-wechat">
              {(activeContact || tab !== "me") && <header className={`pocket-wechat-header${owner && !activeContact && tab !== "discover" ? " has-character-actions" : ""}`}>
                <button type="button" onClick={() => activeContact ? setContactId("") : setApp("home")} aria-label={activeContact ? "返回微信列表" : "返回手机桌面"}><ArrowLeft size={19} /></button>
                {activeContact && !isPocketGroup(activeContact) && <Avatar avatar={activeContact.avatar} name={pocketDisplayName(activeContact)} onClick={() => setInnerPersonId(activeContact.id)} />}
                <span>{activeContact && !isPocketGroup(activeContact) ? (
                  <button type="button" className="pocket-header-name" aria-label={`查看${pocketDisplayName(activeContact)}的个人资料`} onClick={() => openProfile({ kind: "contact", id: activeContact.id })}>
                    <strong>{pocketDisplayName(activeContact)}</strong>
                  </button>
                ) : (
                  <strong>{(activeContact ? pocketDisplayName(activeContact) : "") || (tab === "discover" ? "发现" : tab === "contacts" ? "通讯录" : owner ? `${pocketDisplayName(owner)}的微信` : "微信")}{activeContact && isPocketGroup(activeContact) && <em> ({activeContact.members.length + 1})</em>}</strong>
                )}{activeContact && isContactPending(activeContact.id) && pendingActivity !== "playing" ? <small>{pendingActivity === "voice" ? (pendingSpeaker ? `${pocketDisplayName(pendingSpeaker)}正在讲话…` : "正在讲话…") : (pendingSpeaker ? `${pocketDisplayName(pendingSpeaker)}正在输入…` : "对方正在输入…")}</small> : activeContactMood ? <small className={`pocket-header-mood is-${activeContactMood.tone}`} onClick={() => setInnerPersonId(activeContact!.id)}><i />{activeContactMood.outer}</small> : null}</span>
                {owner && !activeContact && tab !== "discover" && <>
                  <button type="button" disabled={isContactPending(`generate:${owner.id}`)} aria-label="生成联系人" title="生成联系人和群聊" aria-busy={isContactPending(`generate:${owner.id}`)} onClick={() => void generateCharacterWechat(true)}><UserRoundPlus size={20} /></button>
                  <button type="button" disabled={isContactPending(`generate:${owner.id}`)} aria-label="生成聊天记录" title={isContactPending(`generate:${owner.id}`) ? "正在生成…" : "生成私聊和群聊记录"} aria-busy={isContactPending(`generate:${owner.id}`)} onClick={() => void generateCharacterWechat()}><Sparkles size={20} /></button>
                </>}
                {!activeContact && tab !== "discover" && <button type="button" onClick={() => editGroup()} aria-label="发起群聊" title="发起群聊"><Users size={20} /></button>}
                {activeContact && !isPocketGroup(activeContact) && <button type="button" className="pocket-wechat-call-btn" onClick={() => startVoiceCall(activeContact)} aria-label="语音通话" title="语音通话"><Phone size={18} /></button>}
                {(activeContact || tab !== "discover") && <button type="button" onClick={() => activeContact ? isPocketGroup(activeContact) ? editGroup(activeContact) : editContact(activeContact) : addContact()} disabled={!!activeContact && !isPocketGroup(activeContact) && !!activeContact.syncedOwnerId} title={activeContact && !isPocketGroup(activeContact) && activeContact.syncedOwnerId ? "用户资料与聊天跟随你的手机同步" : undefined} aria-label={activeContact ? isPocketGroup(activeContact) ? "群聊设置" : "编辑联系人" : "添加联系人"}>{activeContact ? <MoreHorizontal size={22} /> : <Plus size={22} />}</button>}
              </header>}
              {owner && !activeContact && tab !== "me" && errors.generation && <p className="pocket-generation-error" role="alert">{errors.generation}</p>}
              {activeContact ? <>
                {isPocketGroup(activeContact) && <div className="pocket-group-people">{activeContact.members.map(member => <span key={member.id} className="pocket-group-person"><Avatar avatar={member.avatar} name={pocketDisplayName(member)} onClick={() => setInnerPersonId(member.id)} /><button type="button" className="pocket-group-person-name" aria-label={`查看${pocketDisplayName(member)}的个人资料`} onClick={() => openProfile({ kind: "member", member })}>{pocketDisplayName(member)}</button></span>)}</div>}
                <div className="pocket-conversation pocket-scroll" ref={conversationRef} role="log" aria-label={`${pocketDisplayName(activeContact)}的聊天记录`} aria-live="polite">
                  {activeContact.messages.map((message, index) => <div key={message.id} className="pocket-message-group" data-message-id={message.id}>
                    {(index === 0 || Math.abs(Date.parse(pocketWechatMessageTime(message)) - Date.parse(pocketWechatMessageTime(activeContact.messages[index - 1]))) > 300000) && <time className="pocket-message-time">{new Date(pocketWechatMessageTime(message)).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" })} {formatTime(pocketWechatMessageTime(message))}</time>}
                    {getPocketConversationBubbles(activeContact, message).map((content, segmentIndex) => (
                      <div key={segmentIndex} className={`pocket-message ${message.role}${message.recalled ? " is-recalled" : ""}`}>
                        {!message.recalled && <Avatar
                          avatar={message.role === "user" ? userProfile.avatarImage || DEFAULT_POCKET_USER_AVATAR : isPocketGroup(activeContact) ? message.speaker?.avatar || DEFAULT_POCKET_AVATAR : activeContact.avatar}
                          name={message.role === "user" ? nickname : pocketSpeakerName(activeContact, message)}
                          self={message.role === "user"}
                          onClick={message.role === "assistant" ? () => setInnerPersonId(isPocketGroup(activeContact) ? message.speaker!.id : activeContact.id) : undefined}
                        />}
                        <div className="pocket-message-body">
                          {isPocketGroup(activeContact) && message.role === "assistant" && <button className="pocket-speaker-name" type="button" title={`@${pocketSpeakerName(activeContact, message)}`} onClick={() => setDraft(activeContact.id, `${drafts[activeContact.id] || ""}@${pocketSpeakerName(activeContact, message)} `)}>{pocketSpeakerName(activeContact, message)}</button>}
                          <PocketBubbleContent onOpen={() => setBubble({ message, index: segmentIndex })}>
                            <PocketWechatMessage message={{ ...message, content }} onVoice={() => toggleVoice(message.id)} onVoicePlay={() => handleVoicePlay(message, activeContact)} voicePlayable={isVoicePlayable(message, activeContact)} onTransfer={action => settleTransfer(message.id, action)} onOpenRedNote={!owner ? openRedNoteFromWechat : undefined} />
                            {message.quote && segmentIndex === 0 && <div className="pocket-quote">{message.quote.name}：{message.quote.text}</div>}
                          </PocketBubbleContent>
                        </div>
                      </div>
                    ))}
                  </div>)}
                  {isContactPending(activeContact.id) && pendingActivity !== "playing" && <div className="pocket-message assistant"><Avatar avatar={isPocketGroup(activeContact) ? pendingSpeaker?.avatar || DEFAULT_POCKET_AVATAR : activeContact.avatar} name={pendingSpeaker ? pocketDisplayName(pendingSpeaker) : pocketDisplayName(activeContact)} onClick={() => setInnerPersonId(pendingSpeaker?.id || activeContact.id)} />{pendingActivity === "voice" ? <div className="pocket-typing is-voice" aria-label="对方正在讲话"><i /><i /><i /><i /><i /></div> : <div className="pocket-typing" aria-label="对方正在输入"><i /><i /><i /></div>}</div>}
                  {errors[activeContact.id] && <div className="pocket-chat-error" role="alert"><span>{errors[activeContact.id]}</span><div>{canChat && <button type="button" disabled={isContactPending(activeContact.id)} onClick={() => generateReply(retryRegeneration)}>重试回复</button>}<button type="button" onClick={() => setApp("settings")}>手机设置</button></div></div>}
                  {!canChat && !errors[activeContact.id] && <button className="pocket-model-hint" type="button" onClick={() => setApp("settings")}>选一个聊天模型，收到 TA 的回复 <ChevronRight size={14} /></button>}
                </div>
                {attachOpen && <div className="pocket-wx-attach-panel" aria-label="聊天附件">{([{ kind: "transfer", label: "转账", icon: Wallet }, { kind: "image", label: "图片", icon: ImageIcon }, { kind: "voice", label: "语音", icon: Mic }, { kind: "location", label: "位置", icon: MapPin }] as const).map(item => <button type="button" key={item.kind} onClick={() => setAttachmentKind(item.kind)}><span><item.icon size={25} strokeWidth={1.7} /></span><small>{item.label}</small></button>)}</div>}
                {quote && <div className="pocket-quote is-draft"><span>{quote.name}：{quote.text}</span><button type="button" aria-label="取消引用" onClick={() => setQuote(null)}><X size={14} /></button></div>}
                <form className="pocket-composer" onSubmit={event => { event.preventDefault(); sendMessage(); }}>
                  <textarea ref={composerRef} rows={1} aria-label={`给${pocketDisplayName(activeContact)}发消息`} placeholder="发消息…" value={draft}
                    onChange={event => setDraft(activeContact.id, event.target.value)}
                    onKeyDown={event => {
                      if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); sendMessage(); }
                    }} />
                  <button className="pocket-attach-toggle" type="button" aria-label="更多聊天功能" aria-expanded={attachOpen} onClick={() => setAttachOpen(!attachOpen)}><Plus size={23} /></button>
                  {activeTask && !draft.trim() ? (
                    <button type="button" aria-label="停止回复" onClick={event => {
                      event.preventDefault(); abortPocketTask(props.sessionId, activeContact.id); setError(activeContact.id, "已停止等待，可以重试回复。");
                    }}><Square size={15} fill="currentColor" /></button>
                  ) : (
                    <button className={`pocket-send${draft.trim() ? "" : " is-receive"}`} type="submit" aria-label="发送消息"
                      aria-description={draft.trim() ? undefined : "收回复"}
                      title={draft.trim() ? "发送消息" : receiveTitle}>
                      {draft.trim() ? <Send size={17} /> : "收回复"}
                    </button>
                  )}
                </form>
              </> : <>
                {tab === "discover" ? <div className="pocket-list-body pocket-scroll"><button className="pocket-moments-discover" type="button" onClick={() => { setMomentsAuthorId(""); setMomentsReturn("wechat"); setApp("moments"); }}><span aria-hidden="true" /><strong>朋友圈</strong><ChevronRight size={16} /></button></div> : tab === "me" ? <PocketWechatWallet wallet={state.wallet} favorites={state.favorites || []} onUnfavorite={id => updateState(view => ({ ...view, favorites: view.favorites?.filter(item => item.id !== id) }))} nickname={nickname} uid={currentUserUid} avatar={userProfile.avatarImage} customAvatar={!owner ? rootState.settings.avatar : undefined} onAvatarChange={!owner ? nextAvatar => updateState(previous => {
                  const settings = { ...previous.settings };
                  if (nextAvatar) settings.avatar = nextAvatar;
                  else delete settings.avatar;
                  return { ...previous, settings };
                }) : undefined} onOpenProfile={() => openProfile({ kind: "self" })} page={mePage} onPage={setMePage} onBalance={amount => updateState(previous => editPocketBalance(previous, amount))} onSettings={() => setApp("settings")} onMoments={() => { setMomentsAuthorId(""); setMomentsReturn("wechat"); setApp("moments"); }} /> : <div className="pocket-list-body pocket-scroll">
                  <label className="pocket-search"><Search size={15} /><input aria-label="搜索联系人" placeholder="搜索" value={query} onChange={event => setQuery(event.target.value)} /></label>
                  {tab === "contacts" && <button className="pocket-new-friend" type="button" onClick={addContact}><span><Plus size={21} /></span><strong>新的朋友</strong><small>添加</small><ChevronRight size={15} /></button>}
                  {!!listedContacts.length && <div className="pocket-list-label">{tab === "contacts" ? `我的朋友 · ${listedContacts.length}` : "最近的聊天"}</div>}
                  {listedContacts.map(contact => <button className="pocket-contact-row" type="button" key={contact.id} onClick={() => openContact(contact)}><span className="pocket-contact-icon"><ConversationAvatar conversation={contact} /><UnreadBadge count={pocketUnreadCount(contact)} /></span><span><strong>{pocketDisplayName(contact)}</strong>{(isContactPending(contact.id) || tab !== "contacts" || isPocketGroup(contact)) && <small>{isContactPending(contact.id) && runtime.tasks.get(contact.id)?.pendingActivity !== "playing" ? (runtime.tasks.get(contact.id)?.pendingActivity === "voice" ? "对方正在讲话…" : "对方正在输入…") : tab === "contacts" && isPocketGroup(contact) ? `${contact.members.length + 1} 位群成员` : contact.messages.at(-1) ? `${isPocketGroup(contact) && contact.messages.at(-1)?.speaker ? `${pocketSpeakerName(contact, contact.messages.at(-1)!)}：` : ""}${pocketMessagePreview(contact.messages.at(-1)!)}` : "轻轻打个招呼吧 ♡"}</small>}</span><time>{tab === "contacts" ? <ChevronRight size={14} /> : formatTime(contact.messages.at(-1) ? pocketWechatMessageTime(contact.messages.at(-1)!) : "")}</time></button>)}
                  {!listedContacts.length && <div className="pocket-empty">{query ? <span>还没有找到这位朋友</span> : <button className="pocket-primary" type="button" onClick={addContact}><Plus size={16} /> 添加第一位朋友</button>}</div>}
                </div>}
                {(tab !== "me" || mePage === "me") && <nav className="pocket-wechat-tabs" aria-label="微信导航">{([{ id: "chats", label: "微信", icon: MessageCircle }, { id: "contacts", label: "通讯录", icon: Users }, { id: "discover", label: "发现", icon: Compass }, { id: "me", label: "我", icon: UserRound }] as const).map(item => <button type="button" key={item.id} className={tab === item.id ? "is-active" : ""} aria-current={tab === item.id ? "page" : undefined} onClick={() => { setTab(item.id); setMePage("me"); setQuery(""); }}><item.icon size={21} />{item.id === "chats" && <UnreadBadge count={unread} />}<span>{item.label}</span></button>)}</nav>}
              </>}
            </div>}
          </div>
          <button type="button" className="pocket-home-indicator" inert={modalOpen} onClick={() => setApp("home")} aria-label="回到手机桌面"><span /></button>
          {editor && <div className="pocket-sheet-backdrop"><form ref={editorRef} className="pocket-sheet pocket-scroll" inert={confirmation ? true : undefined} role="dialog" aria-modal="true" aria-labelledby="pocket-editor-title" onSubmit={saveContact}><header><div><h3 id="pocket-editor-title">{editor.id ? "朋友的小档案" : "认识一位新朋友"}</h3></div><button type="button" aria-label="关闭联系人编辑" onClick={() => setEditor(null)}><X size={18} /></button></header>
            {!editor.id && <PocketFriendPicker mode={friendMode} onMode={mode => { setFriendMode(mode); setEditorError(""); }} sessionId={props.sessionId} cards={props.characterCards} existing={state.contacts} excludedNames={[nickname, props.userProfile.nickname]} provider={selection.provider} modelId={selection.modelId} buildContext={props.onBuildFriendContext} library={friendLibrary} onAdd={addSelectedFriends} onDelete={character => setConfirmation({ title: `从角色库删除${character.name}？`, description: "各会话已有的联系人和聊天会保留，删除后不能再从角色库导入这份人设。", action: () => setFriendLibrary(changePocketFriendLibrary(storageKey, characters => characters.filter(person => person.id !== character.id))) })} />}
            {(editor.id || friendMode === "manual") && <>
            {!editor.id && <label className="pocket-field">从已有角色导入<select defaultValue="" onChange={event => importCharacter(event.target.value)}><option value="">自己创建一个角色</option><optgroup label="角色库">{friendLibrary.characters.map(person => <option key={person.id} value={`library:${person.id}`} disabled={state.contacts.some(contact => pocketFriendName(contact.name) === pocketFriendName(person.name))}>{person.name}</option>)}</optgroup><optgroup label="人格">{props.personas.map(persona => <option key={persona.id} value={`persona:${persona.id}`}>{persona.name}</option>)}</optgroup></select></label>}
            <div className="pocket-field">性别<div className="pocket-gender-picker" role="group" aria-label="性别">{([ ["female", "女"], ["male", "男"] ] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={editor.draft.gender === value} className={editor.draft.gender === value ? "is-selected" : ""} onClick={() => switchDraftGender(value)}>{label}</button>)}</div></div>
            <div className="pocket-editor-avatar"><Avatar avatar={editor.draft.avatar} name={editor.draft.name} /><span>选一枚可爱的头像</span></div><div className="pocket-avatar-picker">{pocketAvatarsForGender(editor.draft.gender).map((avatar, index) => <button type="button" key={avatar} aria-label={`选择头像${index + 1}`} aria-pressed={editor.draft.avatar === avatar} className={editor.draft.avatar === avatar ? "is-selected" : ""} onClick={() => patchDraft({ avatar })}><img src={avatar} alt="" loading="lazy" decoding="async" /></button>)}</div>
            <label className="pocket-field">朋友的名字<input autoFocus required maxLength={30} placeholder="比如：奶糖、月岛、你的专属角色" value={editor.draft.name} onChange={event => patchDraft({ name: event.target.value })} /></label>
            <label className="pocket-field">昵称<input maxLength={30} value={editor.draft.nickname || ""} onChange={event => patchDraft({ nickname: event.target.value })} /></label>
            {editor.id && editor.draft.uid && <div className="pocket-field-uid"><span>UID</span><code>{editor.draft.uid}</code></div>}
            <div className="pocket-field-grid">
              <label className="pocket-field">年龄<input inputMode="numeric" placeholder="可选" value={editor.draft.age !== undefined ? String(editor.draft.age) : ""} onChange={event => patchDraft({ age: event.target.value.trim() ? normalizePocketAge(event.target.value) : undefined })} /></label>
              <label className="pocket-field">生日<input placeholder="05-14" value={editor.draft.birthday || ""} onChange={event => {
                const raw = event.target.value;
                const parsed = normalizePocketBirthday(raw);
                patchDraft({ birthday: raw || undefined, ...(parsed ? { zodiac: zodiacFromBirthday(parsed) ?? editor.draft.zodiac } : {}) });
              }} /></label>
            </div>
            <label className="pocket-field">星座<select value={editor.draft.zodiac || ""} onChange={event => patchDraft({ zodiac: (event.target.value || undefined) as PocketZodiac | undefined })}><option value="">自动/未设</option>{POCKET_ZODIACS.map(sign => <option key={sign} value={sign}>{sign}</option>)}</select></label>
            <label className="pocket-field">个性简介 <span>公开显示</span><textarea rows={2} maxLength={200} placeholder="角色想公开的个性简介或签名" value={editor.draft.signature || ""} onChange={event => patchDraft({ signature: event.target.value || undefined })} /></label>
            {(() => {
              const ttsProvider = ttsStore.settings.provider;
              const voiceOptions = ttsProvider === "indextts"
                ? ttsStore.settings.indexTtsVoices
                : ttsProvider === "breeze"
                  ? ttsStore.settings.breezeVoices
                  : ttsStore.settings.voices;
              if (!voiceOptions.length) return null;
              const selectedVoice = ttsProvider === "indextts"
                ? editor.draft.indexTtsVoiceId
                : ttsProvider === "breeze"
                  ? editor.draft.breezeTtsVoiceId
                  : editor.draft.ttsVoiceId;
              return (
                <label className="pocket-field">语音音色
                  <select
                    value={selectedVoice || ""}
                    onChange={event => {
                      const val = event.target.value || undefined;
                      patchDraft(ttsProvider === "indextts"
                        ? { indexTtsVoiceId: val }
                        : ttsProvider === "breeze"
                          ? { breezeTtsVoiceId: val }
                          : { ttsVoiceId: val });
                    }}
                  >
                    <option value="">跟随默认音色</option>
                    {voiceOptions.map(voice => (
                      <option key={voice.id} value={voice.id}>{voice.name}</option>
                    ))}
                  </select>
                </label>
              );
            })()}
            <label className="pocket-field">角色设定 <span>性格、身份，以及你们的关系</span><textarea required rows={4} placeholder="TA 是谁？说话是什么语气？和你有什么关系？越具体，聊天就越有角色的感觉。" value={editor.draft.personality} onChange={event => patchDraft({ personality: event.target.value })} /></label>
            <label className="pocket-field">第一句招呼 <span>可选</span><textarea rows={2} placeholder="嗨，今天有没有想我呀？" value={editor.draft.greeting} onChange={event => patchDraft({ greeting: event.target.value })} /></label>
            <button type="submit" className="pocket-primary"><Heart size={16} />{editor.id ? "保存小档案" : "添加到通讯录"}</button>
            </>}
            {editorError && <p className="pocket-editor-error" role="alert">{editorError}</p>}
            {editor.id && <div className="pocket-contact-actions"><button type="button" disabled={isContactPending(editor.id)} onClick={() => { const id = editor.id!; setConfirmation({ title: "清空这段聊天？", description: "联系人会保留，微信及当前会话中的对应记录将清空，无法恢复。", action: () => { updateContact(id, contact => resetPocketContactChat(contact, nickname)); setError(id, ""); setEditor(null); } }); }}>清空聊天</button><button type="button" disabled={isContactPending(editor.id)} onClick={() => { const id = editor.id!; setConfirmation({ title: "删除这位联系人？", description: "这位朋友和你们的聊天记录将从手机及当前会话中删除。", action: () => { if (activeCallRef.current?.contactId === id) { abortPocketTask(props.sessionId, `call:${id}`); callAudioRef.current?.stopRingback(); callAudioRef.current?.stopSpeech(); activeCallRef.current = null; setActiveCall(null); } updateState(previous => ({ ...previous, contacts: previous.contacts.filter(contact => contact.id !== id) })); setContactId(""); setEditor(null); } }); }}>删除联系人</button></div>}
          </form></div>}
          {groupEditor && <div className="pocket-sheet-backdrop"><form ref={editorRef} className="pocket-sheet pocket-scroll" inert={confirmation ? true : undefined} role="dialog" aria-modal="true" aria-labelledby="pocket-group-title" onSubmit={saveGroup}>
            <header><h3 id="pocket-group-title">{groupEditor.id ? "群聊设置" : "发起群聊"}</h3><button type="button" aria-label="关闭群聊设置" onClick={() => setGroupEditor(null)}><X size={18} /></button></header>
            <label className="pocket-field">群名称<input autoFocus maxLength={30} placeholder="群名称" value={groupEditor.name} onChange={event => setGroupEditor(previous => previous ? { ...previous, name: event.target.value } : null)} /></label>
            <div className="pocket-group-label">群成员 ({groupEditor.memberIds.length + 1})</div>
            <div className="pocket-member-self"><input type="checkbox" checked disabled aria-label={nickname} /><Avatar avatar={userProfile.avatarImage || DEFAULT_POCKET_USER_AVATAR} name={nickname} self /><strong>{nickname}</strong><span>我</span></div>
            <div className="pocket-group-picker">{groupChoices.map(member => <label key={member.id} className="pocket-member-choice"><input type="checkbox" checked={groupEditor.memberIds.includes(member.id)} onChange={event => { const checked = event.target.checked; setGroupEditor(previous => previous ? { ...previous, memberIds: checked ? [...previous.memberIds, member.id] : previous.memberIds.filter(id => id !== member.id) } : null); }} /><Avatar avatar={member.avatar} name={pocketDisplayName(member)} /><strong>{pocketDisplayName(member)}</strong></label>)}</div>
            {!groupChoices.length && <button type="button" className="pocket-new-friend" onClick={() => { setGroupEditor(null); addContact(); }}><Plus size={17} /> 添加联系人</button>}
            {editorError && <p className="pocket-editor-error" role="alert">{editorError}</p>}
            <button type="submit" className="pocket-primary" disabled={!!groupEditor.id && isContactPending(groupEditor.id)}><Users size={16} />{groupEditor.id ? "保存群聊" : "创建群聊"}</button>
            {groupEditor.id && <div className="pocket-contact-actions"><button type="button" disabled={isContactPending(groupEditor.id)} onClick={() => { const id = groupEditor.id!; setConfirmation({ title: "清空群聊记录？", description: "群成员会保留，群聊及当前会话中的对应记录将清空，无法恢复。", action: () => { updateGroup(id, resetPocketGroupChat); setError(id, ""); setGroupEditor(null); } }); }}>清空聊天</button><button type="button" disabled={isContactPending(groupEditor.id)} onClick={() => { const id = groupEditor.id!; setConfirmation({ title: "解散这个群聊？", description: "群聊和对应记录将从手机及当前会话中删除。", action: () => { updateState(previous => ({ ...previous, groups: previous.groups.filter(group => group.id !== id) })); setContactId(""); setGroupEditor(null); } }); }}>解散群聊</button></div>}
          </form></div>}
          {attachmentKind && activeContact && <PocketWechatAttachDialog key={`${activeContact.id}:${attachmentKind}`} kind={attachmentKind} conversation={activeContact} balance={state.wallet.balance} onClose={closeAttachment} onSend={attachment => { updateState(previous => appendPocketAttachment(previous, activeContact.id, attachment)); setAttachOpen(false); setError(activeContact.id, ""); }} />}
          {bubble && activeContact && selected && <PocketBubbleMenu
            message={bubble.message} content={selected.content} busy={!!activeTask} favorite={favorite}
            onClose={() => setBubble(null)}
            onQuote={() => { setQuote(selected.quote); setBubble(null); }}
            onFavorite={() => {
              updateState(view => ({ ...view, favorites: favorite ? view.favorites?.filter(item => item.id !== selected.favorite.id) : [selected.favorite, ...view.favorites || []] }));
              setBubble(null);
            }}
            onRegenerate={pocketLastRound(activeContact)?.messageIds.has(bubble.message.id) ? () => { if (bubble.message.attachment?.kind === "voice") void deletePocketVoiceAudio(bubble.message.id); setBubble(null); generateReply(true); } : undefined}
            onChange={change => {
              if ((change.kind === "delete" || change.kind === "recall") && bubble.message.attachment?.kind === "voice") {
                void deletePocketVoiceAudio(bubble.message.id);
              }
              setPocketGroupRoundProgress(props.sessionId, contactId, null);
              updateState(view => changePocketBubble(view, contactId, bubble, change));
              if (quote?.id === bubble.message.id) setQuote(null);
              setBubble(null);
            }}
          />}
          {activeCall && callContact && activeCall.minimized && (
            <PocketWechatCallPill
              call={activeCall}
              contactName={pocketDisplayName(callContact)}
              contactAvatar={callContact.avatar}
              onRestore={() => patchCall(activeCall.callId, { minimized: false })}
            />
          )}
          {activeCall && callContact && !activeCall.minimized && (
            <PocketWechatCallOverlay
              call={activeCall}
              contactName={pocketDisplayName(callContact)}
              contactAvatar={callContact.avatar}
              moodLabel={callMood?.outer}
              moodTone={callMood?.tone}
              canChat={canChat}
              onMinimize={() => patchCall(activeCall.callId, { minimized: true })}
              onToggleMute={() => patchCall(activeCall.callId, prev => ({ ...prev, muted: !prev.muted }))}
              onToggleSpeaker={() => {
                const next = !activeCall.speaker;
                getCallAudio().setSpeaker(next);
                patchCall(activeCall.callId, { speaker: next });
              }}
              onToggleTts={() => {
                const next = !activeCall.ttsEnabled;
                if (!next) getCallAudio().stopSpeech();
                patchCall(activeCall.callId, { ttsEnabled: next, ttsStatus: "idle", ttsError: "" });
              }}
              onHangUp={hangUpVoiceCall}
              onSend={sendVoiceCallUtterance}
              onNudgeSilence={nudgeVoiceCallSilence}
              onStopTurn={stopVoiceCallTurn}
              onRetry={retryVoiceCallTurn}
              onRetryTts={() => {
                const lastLine = [...activeCall.transcript].reverse().find(entry => entry.role === "assistant");
                if (!lastLine) return;
                speakVoiceCallText(
                  activeCall.callId,
                  lastLine.text,
                  callContact,
                  resolvePocketGender(callContact.gender, callContact.personality, callContact.avatar),
                );
              }}
              onOpenSettings={() => {
                patchCall(activeCall.callId, { minimized: true });
                setApp("settings");
              }}
              onInspectInner={() => setInnerPersonId(callContact.id)}
              onCloseEnded={hangUpVoiceCall}
            />
          )}
          {innerPerson && <PocketPhoneInner
            person={innerPerson}
            history={[...state.contacts, ...state.groups].flatMap(chat => (chat.innerHistory || [])
              .filter(entry => entry.speaker.id === innerPerson.id)
              .map(entry => ({ ...entry, group: isPocketGroup(chat) ? chat.name : undefined })))
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))}
            dialogRef={innerRef}
            nowIso={state.wechatClock ? pocketWechatNow(state.wechatClock) : undefined}
            life={owner ? undefined : rootState.characterPhones?.[innerPerson.id]?.life}
            onUpdateProfile={!("syncedOwnerId" in innerPerson && innerPerson.syncedOwnerId) ? profile => {
              const innerGender = resolvePocketGender(innerPerson.gender, innerPerson.personality, innerPerson.avatar);
              const normalized = effectiveEmotionProfileForGender(normalizePocketEmotionProfile(profile), innerGender);
              updateState(previous => ({
                ...previous,
                contacts: previous.contacts.map(contact => contact.id === innerPerson.id ? { ...contact, ...(normalized ? { emotionProfile: normalized } : { emotionProfile: undefined }) } : contact),
                groups: previous.groups.map(group => ({
                  ...group,
                  members: group.members.map(member => member.id === innerPerson.id ? { ...member, ...(normalized ? { emotionProfile: normalized } : { emotionProfile: undefined }) } : member),
                })),
              }));
            } : undefined}
            onClose={() => setInnerPersonId("")}
          />}
          {confirmation && <div className="pocket-confirm-backdrop"><div ref={confirmationRef} className="pocket-confirm" role="alertdialog" aria-modal="true" aria-labelledby="pocket-confirm-title"><Heart size={25} /><h3 id="pocket-confirm-title">{confirmation.title}</h3><p>{confirmation.description}</p><div><button type="button" onClick={() => setConfirmation(null)}>再想想</button><button type="button" onClick={() => { confirmation.action(); setConfirmation(null); }}>确认</button></div></div></div>}
        </div>
      </div>
    </div>
    <footer className="pocket-panel-footer"><Heart size={10} /><span>小小的屏幕，装下大大的喜欢</span><Heart size={10} /></footer>
  </section>;
}
