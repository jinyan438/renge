import { applyPocketContextChanges } from "./pocketPhoneSync";
import { getPocketPendingMessages, getPocketConversationBubbles, isPocketGroup, pocketDisplayName, pocketSpeakerName, type PocketConversation, type PocketFavorite, type PocketMessage, type PocketState } from "./pocketPhoneState";
import { pocketMessagePreview } from "./pocketWechatMedia";

export type PocketBubble = { message: PocketMessage; index: number };

export function describePocketBubble(chat: PocketConversation, { message, index }: PocketBubble, nickname: string) {
  const content = getPocketConversationBubbles(chat, message)[index];
  const name = message.role === "user" ? nickname : pocketSpeakerName(chat, message);
  const text = message.attachment ? pocketMessagePreview(message) : content;
  const favorite: PocketFavorite = {
    id: JSON.stringify([chat.id, message.id, index]), name, chat: pocketDisplayName(chat),
    ...(message.attachment?.kind === "image" && message.attachment.url ? { imageUrl: message.attachment.url } : {}),
    text: message.attachment?.kind === "transfer" ? text : message.attachment ? message.content : content, createdAt: message.wechatTime || message.createdAt,
  };
  return { content, favorite, quote: { id: message.id, name, text: text.slice(0, 240) } };
}

export function isTransferRecord(message: PocketMessage) {
  return message.attachment?.kind === "transfer" || /^\[(已收款|已退还转账|转账已退还)(?:\]| ¥)/.test(message.content);
}

export type PocketBubbleChange = { kind: "edit"; text: string } | { kind: "delete" | "recall" };

export function changePocketBubble(state: PocketState, chatId: string, bubble: PocketBubble, change: PocketBubbleChange): PocketState {
  const chat = [...state.contacts, ...state.groups].find(item => item.id === chatId);
  const message = chat?.messages.find(item => item.id === bubble.message.id);
  if (!chat || !message || message.content !== bubble.message.content) return state;
  if (message.attachment?.kind === "transfer" && message.attachment.status === "pending") return state;
  if (change.kind === "recall" && (message.role !== "user" || message.recalled || isTransferRecord(message) || message.attachment?.kind === "call")) return state;
  if (change.kind === "edit" && (!change.text.trim() || message.attachment || message.recalled || isTransferRecord(message))) return state;

  const parts = getPocketConversationBubbles(chat, message);
  if (!parts[bubble.index]) return state;
  if (change.kind === "delete" && parts.length === 1) {
    // Use the same cursor repair as a deletion from the shared timeline.
    return applyPocketContextChanges(state, [{ contactId: chatId, messageId: message.id, content: null }]);
  }
  if (change.kind === "delete") parts.splice(bubble.index, 1);
  else parts[bubble.index] = change.kind === "edit" ? change.text.trim() : "[撤回了一条消息]";
  const replacement: PocketMessage = change.kind === "recall"
    ? { ...message, content: parts.join("\n"), recalled: parts.length === 1 ? true : undefined, quote: undefined, attachment: undefined }
    : { ...message, content: parts.join("\n") };
  const update = <T extends PocketConversation>(item: T): T => item.id !== chatId ? item : {
    ...item, messages: item.messages.map(entry => {
      if (entry.id === message.id) return replacement;
      if (change.kind === "recall" && entry.quote?.id === message.id) return { ...entry, quote: undefined };
      return entry;
    }),
  };
  return { ...state, contacts: state.contacts.map(update), groups: state.groups.map(update) };
}

// Rebuild the pre-reply context without deleting the saved round until its
// replacement has passed validation. Legacy turns only had a reply cursor.
export function pocketLastRound(chat: PocketConversation) {
  const last = chat.messages.at(-1);
  if (!last || last.role !== "assistant" || !last.generated || last.recalled) return;
  const messages = chat.messages.filter(message => {
    if (message.role !== "assistant" || !message.generated) return false;
    if (last.roundId) return last.roundId === message.roundId;
    if (last.replyContextMessageId === undefined) return message.id === last.id;
    return !message.roundId && message.replyContextMessageId === last.replyContextMessageId;
  });
  if (messages.some(isTransferRecord)) return;
  const entries = (chat.innerHistory || []).filter(entry => last.roundId
    ? last.roundId === entry.roundId
    : messages.some(message => message.createdAt === entry.createdAt && (!message.speaker || message.speaker.id === entry.speaker.id)));
  const messageIds = new Set(messages.map(message => message.id));
  const innerIds = new Set(entries.map(entry => entry.id));
  // Messages sent during generation were never part of the original request.
  const pendingIds = new Set(getPocketPendingMessages(chat).map(message => message.id));
  const remaining = chat.messages.filter(message => !messageIds.has(message.id) && !pendingIds.has(message.id));
  const previous = remaining.slice().reverse().find(message => message.role === "assistant");
  const context = {
    ...chat, messages: remaining, innerHistory: chat.innerHistory?.filter(entry => !innerIds.has(entry.id)),
    ...(isPocketGroup(chat) ? { replyContextMessageId: previous?.replyContextMessageId || "" } : {}),
  };
  return { context, messageIds, innerIds, excluded: [...messageIds, ...pendingIds, ...entries.map(entry => `inner:${entry.id}`)] };
}

export function replacePocketRound(state: PocketState, chatId: string, round: NonNullable<ReturnType<typeof pocketLastRound>>): PocketState {
  const update = <T extends PocketConversation>(chat: T): T => chat.id !== chatId ? chat : {
    ...chat,
    messages: chat.messages.filter(message => !round.messageIds.has(message.id)),
    innerHistory: chat.innerHistory?.filter(entry => !round.innerIds.has(entry.id)),
    ...(isPocketGroup(chat) && isPocketGroup(round.context) ? { replyContextMessageId: round.context.replyContextMessageId } : {}),
  };
  return { ...state, contacts: state.contacts.map(update), groups: state.groups.map(update) };
}

export function readPocketChat(state: PocketState, chatId: string) {
  const update = <T extends PocketConversation>(chat: T): T => chat.id !== chatId ? chat : {
    ...chat, messages: chat.messages.map(message => message.unread ? { ...message, unread: undefined } : message),
  };
  return { ...state, contacts: state.contacts.map(update), groups: state.groups.map(update) };
}
