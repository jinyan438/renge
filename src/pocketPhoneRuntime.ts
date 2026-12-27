import { characterPhoneView, commitCharacterPhoneView, syncCharacterPhoneWallets } from "./pocketCharacterPhone.ts";
import { jumpPocketCalendarClock, type PocketCalendarJump } from "./pocketCalendarState.ts";
import { changedPocketLibraryContacts, changePocketFriendLibrary, mergePocketLibraryContacts } from "./pocketFriendLibrary.ts";
import type { PocketContextSync } from "./pocketPhoneContext.ts";
import { resolvePocketGroup } from "./pocketPhoneGroup.ts";
import { ensurePocketStateUids, getPocketConversations, pocketStorageKey, type PocketGroupMember, type PocketState } from "./pocketPhoneState.ts";
import { readPocketSessionState, readRedSessionState, writePocketSessionState, writeRedSessionState } from "./pocketPhoneStorage.ts";
import { recordPocketContextDeletions } from "./pocketPhoneSync.ts";
import { ensurePocketWechatClock, stampPocketWechatTimes } from "./pocketWechatClock.ts";
import { redContextConversation } from "./pocketXiaohongshuContext.ts";
import type { RedTask } from "./pocketXiaohongshuGeneration.ts";
import type { RedState } from "./pocketXiaohongshuState.ts";

export type PocketRunningTask = {
  taskKey: string;
  ownerId: string;
  controller: AbortController;
  pendingSpeaker: PocketGroupMember | null;
  pendingActivity?: "typing" | "voice" | "playing";
  redTask?: RedTask;
};

export type PocketXiaohongshuRuntimeState = {
  generationTopic: string;
  draftTitle: string;
  draftContent: string;
  draftImages: string[];
  failure: { task: RedTask; message: string } | null;
  failedReplyIds: string[];
  contentRevision: number;
};

export type PocketGroupRoundProgress = {
  anchorMessageId: string;
  completedMemberIds: string[];
  hadReply: boolean;
  roundId?: string;
};

export type PocketSessionRuntime = {
  tasks: Map<string, PocketRunningTask>;
  visibleChat?: string;
  activeOwnerId?: string;
  lastProactiveKey?: string;
  lastIdleProactiveAt?: number;
  lastLifeStoryKey?: string;
  lastIdleLifeAt?: number;
  regenerationTargets: Map<string, string>;
  drafts: Record<string, string>;
  errors: Record<string, string>;
  groupRoundProgress: Record<string, PocketGroupRoundProgress>;
  momentFeedback: string;
  storageWarning: string;
  xhs: PocketXiaohongshuRuntimeState;
};

export type PocketRuntimeTaskContext = {
  signal: AbortSignal;
  setPendingSpeaker: (member: PocketGroupMember | null) => void;
  setPendingActivity: (activity: "typing" | "voice" | "playing" | null) => void;
};

export type PocketProactiveNotification = {
  sessionId: string;
  senderId: string;
  senderName: string;
  preview: string;
};

type RuntimeHostCallbacks = {
  syncContext: PocketContextSync;
  getUserNickname: () => string;
  notifyProactive?: (payload: PocketProactiveNotification) => void;
};

const sessionRuntimes = new Map<string, PocketSessionRuntime>();
const sessionListeners = new Map<string, Set<() => void>>();
const anyListeners = new Set<() => void>();
let runtimeHost: RuntimeHostCallbacks | null = null;

function createSessionRuntime(): PocketSessionRuntime {
  return {
    tasks: new Map(),
    regenerationTargets: new Map(),
    drafts: {},
    errors: {},
    groupRoundProgress: {},
    momentFeedback: "",
    storageWarning: "",
    xhs: {
      generationTopic: "",
      draftTitle: "",
      draftContent: "",
      draftImages: [],
      failure: null,
      failedReplyIds: [],
      contentRevision: 0,
    },
  };
}

export function registerPocketRuntimeHost(callbacks: RuntimeHostCallbacks | null) {
  runtimeHost = callbacks;
}

export function notifyPocketProactiveMessage(payload: PocketProactiveNotification) {
  runtimeHost?.notifyProactive?.(payload);
}

export function getPocketSessionRuntime(sessionId: string): PocketSessionRuntime {
  const key = sessionId || "default";
  let runtime = sessionRuntimes.get(key);
  if (!runtime) {
    runtime = createSessionRuntime();
    sessionRuntimes.set(key, runtime);
  }
  return runtime;
}

function notifyPocketRuntime(sessionId: string) {
  const key = sessionId || "default";
  const listeners = sessionListeners.get(key);
  if (listeners) {
    for (const listener of [...listeners]) listener();
  }
  for (const listener of [...anyListeners]) listener();
}

export function subscribePocketRuntime(sessionId: string, listener: () => void) {
  const key = sessionId || "default";
  let listeners = sessionListeners.get(key);
  if (!listeners) {
    listeners = new Set();
    sessionListeners.set(key, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners!.delete(listener);
    if (!listeners!.size) sessionListeners.delete(key);
  };
}

export function subscribeAnyPocketRuntime(listener: () => void) {
  anyListeners.add(listener);
  return () => {
    anyListeners.delete(listener);
  };
}

export function hasActivePocketTasks(sessionId: string): boolean {
  if (!sessionId) return false;
  return getPocketSessionRuntime(sessionId).tasks.size > 0;
}

export function setPocketRuntimeDraft(sessionId: string, contactId: string, value: string) {
  const runtime = getPocketSessionRuntime(sessionId);
  if (value) runtime.drafts = { ...runtime.drafts, [contactId]: value };
  else if (contactId in runtime.drafts) {
    const { [contactId]: _removed, ...rest } = runtime.drafts;
    runtime.drafts = rest;
  }
  notifyPocketRuntime(sessionId);
}

export function setPocketRuntimeError(sessionId: string, key: string, message: string) {
  const runtime = getPocketSessionRuntime(sessionId);
  if (runtime.errors[key] === message) return;
  if (message) runtime.errors = { ...runtime.errors, [key]: message };
  else if (key in runtime.errors) {
    const { [key]: _removed, ...rest } = runtime.errors;
    runtime.errors = rest;
  }
  notifyPocketRuntime(sessionId);
}

export function setPocketRuntimeMomentFeedback(sessionId: string, message: string) {
  const runtime = getPocketSessionRuntime(sessionId);
  if (runtime.momentFeedback === message) return;
  runtime.momentFeedback = message;
  notifyPocketRuntime(sessionId);
}

export function getPocketGroupRoundProgress(sessionId: string, groupId: string): PocketGroupRoundProgress | undefined {
  return getPocketSessionRuntime(sessionId).groupRoundProgress[groupId];
}

export function setPocketGroupRoundProgress(sessionId: string, groupId: string, progress: PocketGroupRoundProgress | null) {
  const runtime = getPocketSessionRuntime(sessionId);
  if (progress) {
    runtime.groupRoundProgress = { ...runtime.groupRoundProgress, [groupId]: progress };
  } else if (groupId in runtime.groupRoundProgress) {
    const { [groupId]: _removed, ...rest } = runtime.groupRoundProgress;
    runtime.groupRoundProgress = rest;
  }
}

export function updatePocketXhsRuntime(
  sessionId: string,
  change: (previous: PocketXiaohongshuRuntimeState) => PocketXiaohongshuRuntimeState,
) {
  const runtime = getPocketSessionRuntime(sessionId);
  const next = change(runtime.xhs);
  if (next === runtime.xhs) return;
  runtime.xhs = next;
  notifyPocketRuntime(sessionId);
}

export function runPocketTask(
  sessionId: string,
  taskKey: string,
  options: { ownerId?: string; redTask?: RedTask } = {},
  worker: (ctx: PocketRuntimeTaskContext) => Promise<void>,
): boolean {
  const runtime = getPocketSessionRuntime(sessionId);
  if (runtime.tasks.has(taskKey)) return false;
  const controller = new AbortController();
  const task: PocketRunningTask = {
    taskKey,
    ownerId: options.ownerId || "",
    controller,
    pendingSpeaker: null,
    ...(options.redTask ? { redTask: options.redTask } : {}),
  };
  runtime.tasks.set(taskKey, task);
  notifyPocketRuntime(sessionId);

  const ctx: PocketRuntimeTaskContext = {
    signal: controller.signal,
    setPendingSpeaker(member) {
      if (runtime.tasks.get(taskKey) !== task) return;
      task.pendingSpeaker = member;
      notifyPocketRuntime(sessionId);
    },
    setPendingActivity(activity) {
      if (runtime.tasks.get(taskKey) !== task) return;
      task.pendingActivity = activity || undefined;
      notifyPocketRuntime(sessionId);
    },
  };

  void (async () => {
    try {
      await worker(ctx);
    } finally {
      if (runtime.tasks.get(taskKey) === task) {
        runtime.tasks.delete(taskKey);
        notifyPocketRuntime(sessionId);
      }
    }
  })();

  return true;
}

export function abortPocketTask(sessionId: string, taskKey: string, reason?: Error) {
  const runtime = getPocketSessionRuntime(sessionId);
  const task = runtime.tasks.get(taskKey);
  if (!task) return false;
  task.controller.abort(reason);
  runtime.tasks.delete(taskKey);
  notifyPocketRuntime(sessionId);
  return true;
}

export function abortPocketTasksForOwnerSwitch(sessionId: string, reason?: Error) {
  const runtime = getPocketSessionRuntime(sessionId);
  if (!runtime.tasks.size) return;
  for (const [taskKey, task] of [...runtime.tasks.entries()]) {
    if (taskKey.startsWith("xhs:")) continue;
    task.controller.abort(reason);
    runtime.tasks.delete(taskKey);
  }
  notifyPocketRuntime(sessionId);
}

export function abortAllPocketTasks(sessionId: string, reason?: Error, filter?: (task: PocketRunningTask) => boolean) {
  const runtime = getPocketSessionRuntime(sessionId);
  let changed = false;
  for (const [taskKey, task] of [...runtime.tasks.entries()]) {
    if (filter && !filter(task)) continue;
    task.controller.abort(reason);
    runtime.tasks.delete(taskKey);
    changed = true;
  }
  if (changed) notifyPocketRuntime(sessionId);
}

export function clearPocketPhoneRuntimeSession(sessionId: string) {
  const key = sessionId || "default";
  const runtime = sessionRuntimes.get(key);
  if (runtime) {
    for (const task of runtime.tasks.values()) {
      task.controller.abort();
    }
    runtime.tasks.clear();
  }
  sessionRuntimes.delete(key);
  notifyPocketRuntime(sessionId);
}

export function commitPocketRootState(
  sessionId: string,
  change: (view: PocketState, root: PocketState) => PocketState,
  options: {
    ownerId?: string;
    userProfile: { nickname: string; bio: string; avatarImage: string };
    calendarJump?: PocketCalendarJump;
    syncContext?: PocketContextSync;
    rootTransform?: (root: PocketState) => PocketState;
  },
): { next: PocketState; syncPromise: void | Promise<void> } {
  const previous = stampPocketWechatTimes(ensurePocketWechatClock(readPocketSessionState(sessionId)));
  const owner = options.ownerId ? previous.contacts.find(contact => contact.id === options.ownerId) : undefined;
  const view = owner
    ? characterPhoneView(previous, owner.id, options.userProfile)
    : { ...previous, characterPhones: undefined };
  const changed = change(view, previous);
  const resolved = { ...changed, groups: changed.groups.map(group => resolvePocketGroup(group, changed.contacts)) };
  const merged = owner
    ? commitCharacterPhoneView(previous, owner.id, resolved)
    : { ...resolved, characterPhones: previous.characterPhones };
  const transformed = options.rootTransform ? options.rootTransform(merged) : merged;
  const timed = options.calendarJump
    ? { ...transformed, wechatClock: jumpPocketCalendarClock(previous.wechatClock!, options.calendarJump) }
    : transformed;
  const next = ensurePocketStateUids(stampPocketWechatTimes(recordPocketContextDeletions(previous, syncCharacterPhoneWallets(previous, timed))));
  const warning = writePocketSessionState(sessionId, next);
  const runtime = getPocketSessionRuntime(sessionId);
  runtime.storageWarning = warning;

  const changedContacts = changedPocketLibraryContacts(previous, next);
  if (changedContacts.length) {
    changePocketFriendLibrary(pocketStorageKey(sessionId), characters => mergePocketLibraryContacts(characters, changedContacts));
  }

  const sync = options.syncContext || runtimeHost?.syncContext;
  const fallbackNickname = next.settings.nickname.trim() || options.userProfile.nickname.trim() || runtimeHost?.getUserNickname().trim() || "小小的我";
  const syncPromise = sync
    ? sync(sessionId, getPocketConversations(previous), getPocketConversations(next), fallbackNickname, next.deletedContextMessages, options.calendarJump)
    : undefined;
  notifyPocketRuntime(sessionId);
  return { next, syncPromise };
}

export function commitRedRootState(
  sessionId: string,
  change: (previous: RedState) => RedState,
  options: { nickname: string; syncContext?: PocketContextSync } = { nickname: "" },
): RedState {
  const previous = readRedSessionState(sessionId);
  const next = change(previous);
  const warning = writeRedSessionState(sessionId, next);
  const runtime = getPocketSessionRuntime(sessionId);
  runtime.storageWarning = warning;
  const sync = options.syncContext || runtimeHost?.syncContext;
  const userNickname = options.nickname || runtimeHost?.getUserNickname().trim() || "小小的我";
  if (sync) {
    void sync(sessionId, [redContextConversation(previous)], [redContextConversation(next)], userNickname, next.deletedContextMessages);
  }
  notifyPocketRuntime(sessionId);
  return next;
}
