import { applyPocketInteraction } from "./pocketPhoneInner.ts";
import { pocketWechatNow } from "./pocketWechatClock.ts";
import { renderPocketPrompt, type PocketPromptOverrides } from "./pocketPhonePrompts.ts";
import { buildBreezeVoiceBarTagHint, estimatePocketVoiceSeconds } from "./pocketTts.ts";
import type { PocketConversation, PocketGroupMember, PocketMessage, PocketState } from "./pocketPhoneState";

export type PocketCallTranscriptEntry = { role: "user" | "assistant"; text: string; createdAt: string };
export type PocketAttachment =
  | { kind: "transfer"; amount: number; note: string; status: "pending" | "received" | "returned"; recipientId?: string; recipientName?: string }
  | { kind: "image"; description: string; url?: string }
  | { kind: "location"; name: string; address: string }
  | { kind: "voice"; text: string; seconds: number; shown?: boolean; waveform?: number[]; hasAudio?: boolean; unplayed?: boolean }
  | { kind: "red_note"; noteId: string; title: string; author: string; excerpt: string; coverUrl?: string }
  | { kind: "call"; status: "completed" | "cancelled" | "ended_by_peer"; durationSeconds: number; callerName?: string; calleeName?: string; transcript: PocketCallTranscriptEntry[] };
export function formatPocketCallDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}
export type PocketWalletEntry = { id: string; kind: "edit" | "send" | "receive" | "refund"; amount: number; balance: number; title: string; createdAt: string; wechatTime?: string };
export type PocketWallet = { balance: number; bills: PocketWalletEntry[] };
const MAX_MONEY = 999999999.99;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const money = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_MONEY;
export const roundPocketMoney = (value: number) => Math.round(value * 100) / 100;
export const formatPocketMoney = (value: number) => value.toFixed(2);

export function parsePocketMoney(value: string, allowZero = false) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim())) throw new Error("请输入有效金额，最多两位小数。");
  const amount = Number(value.trim());
  if (!money(amount) || (!allowZero && amount === 0)) throw new Error(allowZero ? "金额需在 0 至 999999999.99 元之间。" : "转账金额必须大于 0，且不超过 999999999.99 元。");
  return roundPocketMoney(amount);
}

export function normalizePocketWallet(value: unknown): PocketWallet {
  if (!object(value)) return { balance: 0, bills: [] };
  const ids = new Set<string>();
  const bills: PocketWalletEntry[] = (Array.isArray(value.bills) ? value.bills : []).flatMap(entry => {
    if (!object(entry) || typeof entry.id !== "string" || !entry.id || ids.has(entry.id) || !["edit", "send", "receive", "refund"].includes(String(entry.kind)) || typeof entry.amount !== "number" || !money(Math.abs(entry.amount)) || !money(entry.balance) || typeof entry.title !== "string" || typeof entry.createdAt !== "string") return [];
    ids.add(entry.id);
    return [{ id: entry.id, kind: entry.kind as PocketWalletEntry["kind"], amount: roundPocketMoney(entry.amount), balance: roundPocketMoney(entry.balance), title: entry.title.slice(0, 100), createdAt: entry.createdAt,
      ...(typeof entry.wechatTime === "string" && Number.isFinite(Date.parse(entry.wechatTime)) ? { wechatTime: entry.wechatTime } : {}),
    }];
  });
  return { balance: money(value.balance) ? roundPocketMoney(value.balance) : 0, bills };
}

export function safePocketImageUrl(value: unknown) {
  return typeof value === "string" && /^(?:data:image\/(?:png|jpeg|webp|gif);base64,|\/api\/app-data\/assets\/|https?:\/\/)/i.test(value) ? value : undefined;
}
export function normalizePocketAttachment(value: unknown): PocketAttachment | undefined {
  if (!object(value)) return;
  if (value.kind === "transfer" && money(value.amount) && roundPocketMoney(value.amount) > 0 && ["pending", "received", "returned"].includes(String(value.status))) return {
    kind: "transfer", amount: roundPocketMoney(value.amount), note: typeof value.note === "string" ? value.note.slice(0, 100) : "", status: value.status as "pending" | "received" | "returned",
    ...(typeof value.recipientId === "string" ? { recipientId: value.recipientId } : {}), ...(typeof value.recipientName === "string" ? { recipientName: value.recipientName.slice(0, 30) } : {}),
  };
  if (value.kind === "image" && typeof value.description === "string" && value.description.trim()) return { kind: "image", description: value.description.trim().slice(0, 2000), ...(safePocketImageUrl(value.url) ? { url: safePocketImageUrl(value.url) } : {}) };
  if (value.kind === "location" && typeof value.name === "string" && value.name.trim()) return { kind: "location", name: value.name.trim().slice(0, 80), address: typeof value.address === "string" ? value.address.trim().slice(0, 200) : "" };
  if (value.kind === "voice" && typeof value.text === "string" && value.text.trim() && typeof value.seconds === "number" && Number.isInteger(value.seconds) && value.seconds >= 1 && value.seconds <= 60) {
    const waveform = Array.isArray(value.waveform) && value.waveform.length >= 6
      ? value.waveform.slice(0, 28).flatMap(item =>
        typeof item === "number" && Number.isFinite(item)
          ? [Math.max(10, Math.min(100, Math.round(item)))]
          : [],
      )
      : undefined;
    return {
      kind: "voice",
      text: value.text.trim().slice(0, 2000),
      seconds: value.seconds,
      ...(value.shown === true ? { shown: true } : {}),
      ...(waveform && waveform.length >= 6 ? { waveform } : {}),
      ...(value.hasAudio === true ? { hasAudio: true } : {}),
      ...(value.unplayed === true ? { unplayed: true } : {}),
    };
  }
  if (value.kind === "red_note" && typeof value.title === "string" && value.title.trim()) return {
    kind: "red_note",
    noteId: typeof value.noteId === "string" ? value.noteId.trim().slice(0, 100) : "",
    title: value.title.trim().slice(0, 80),
    author: typeof value.author === "string" && value.author.trim() ? value.author.trim().slice(0, 30) : "小红书用户",
    excerpt: typeof value.excerpt === "string" ? value.excerpt.trim().slice(0, 400) : "",
    ...(safePocketImageUrl(value.coverUrl) ? { coverUrl: safePocketImageUrl(value.coverUrl) } : {}),
  };
  if (value.kind === "call" && ["completed", "cancelled", "ended_by_peer"].includes(String(value.status)) && typeof value.durationSeconds === "number" && Number.isFinite(value.durationSeconds)) {
    const durationSeconds = Math.max(0, Math.min(86400, Math.floor(value.durationSeconds)));
    const transcript: PocketCallTranscriptEntry[] = (Array.isArray(value.transcript) ? value.transcript : []).slice(0, 200).flatMap(entry => {
      if (!object(entry) || !["user", "assistant"].includes(String(entry.role)) || typeof entry.text !== "string" || !entry.text.trim()) return [];
      return [{
        role: entry.role as "user" | "assistant",
        text: entry.text.trim().slice(0, 2000),
        createdAt: typeof entry.createdAt === "string" ? entry.createdAt : "",
      }];
    });
    const callerName = typeof value.callerName === "string" && value.callerName.trim() ? value.callerName.trim().slice(0, 30) : undefined;
    const calleeName = typeof value.calleeName === "string" && value.calleeName.trim() ? value.calleeName.trim().slice(0, 30) : undefined;
    return {
      kind: "call",
      status: value.status as "completed" | "cancelled" | "ended_by_peer",
      durationSeconds,
      ...(callerName ? { callerName } : {}),
      ...(calleeName ? { calleeName } : {}),
      transcript,
    };
  }
}

export function pocketAttachmentContent(attachment: PocketAttachment, id: string) {
  if (attachment.kind === "image") return `[图片：${attachment.description}]`;
  if (attachment.kind === "voice") return `[语音 ${attachment.seconds}秒：${attachment.text}]`;
  if (attachment.kind === "location") return `[位置：${attachment.name}${attachment.address ? ` · ${attachment.address}` : ""}]`;
  if (attachment.kind === "red_note") return `[小红书分享：《${attachment.title}》 · 作者：${attachment.author}${attachment.excerpt ? ` · ${attachment.excerpt}` : ""}]`;
  if (attachment.kind === "call") {
    if (attachment.status === "cancelled") return "[微信语音通话 · 已取消]";
    const header = `[微信语音通话 · 时长 ${formatPocketCallDuration(attachment.durationSeconds)}${attachment.status === "ended_by_peer" ? " · 对方已挂断" : ""}]`;
    if (!attachment.transcript.length) return header;
    const lines = attachment.transcript.map(entry => `${entry.role === "user" ? (attachment.callerName || "我") : (attachment.calleeName || "对方")}：${entry.text}`);
    return `${header}\n${lines.join("\n")}`;
  }
  return `[微信转账 ¥${formatPocketMoney(attachment.amount)}${attachment.note ? ` · ${attachment.note}` : ""}${attachment.recipientName ? ` · 收款人：${attachment.recipientName}` : ""} · ${attachment.status === "received" ? "已收款" : attachment.status === "returned" ? "已退还" : "待收款"} · 编号：${id}]`;
}
export function pocketMessagePreview(message: PocketMessage) {
  if (!message.attachment) return message.content;
  if (message.attachment.kind === "location") return `[位置] ${message.attachment.name}`;
  if (message.attachment.kind === "red_note") return `[小红书] ${message.attachment.title}`;
  if (message.attachment.kind === "call") return message.attachment.status === "cancelled" ? "[语音通话] 已取消" : `[语音通话] ${formatPocketCallDuration(message.attachment.durationSeconds)}`;
  return message.attachment.kind === "transfer" ? `[转账] ¥${formatPocketMoney(message.attachment.amount)}` : message.attachment.kind === "image" ? "[图片]" : `[语音] ${message.attachment.seconds}秒`;
}

function walletChange(wallet: PocketWallet, id: string, amount: number, kind: PocketWalletEntry["kind"], title: string): PocketWallet {
  if (wallet.bills.some(bill => bill.id === id)) return wallet;
  const balance = roundPocketMoney(wallet.balance + amount);
  if (!money(balance)) throw new Error(balance < 0 ? "零钱余额不足，请先在「我 → 服务 → 钱包 → 零钱」修改余额。" : "零钱余额已超过可保存的最大金额。");
  return { balance, bills: [...wallet.bills, { id, amount, balance, kind, title, createdAt: new Date().toISOString() }] };
}
export function editPocketBalance(state: PocketState, amount: number): PocketState {
  if (!money(amount)) throw new Error("零钱金额无效。");
  return { ...state, wallet: walletChange(state.wallet, crypto.randomUUID(), roundPocketMoney(amount - state.wallet.balance), "edit", "修改零钱余额") };
}
export function appendPocketAttachment(state: PocketState, conversationId: string, attachment: PocketAttachment): PocketState {
  const conversation = [...state.contacts, ...state.groups].find(item => item.id === conversationId);
  if (!conversation) return state;
  const valid = normalizePocketAttachment(attachment);
  if (!valid) throw new Error("请检查消息内容。");
  const id = crypto.randomUUID();
  const message: PocketMessage = { id, role: "user", content: pocketAttachmentContent(valid, id), attachment: valid, createdAt: new Date().toISOString() };
  const wallet = valid.kind === "transfer" ? walletChange(state.wallet, `send:${id}`, -valid.amount, "send", `转账给${valid.recipientName || conversation.name}`) : state.wallet;
  return { ...state, wallet, contacts: state.contacts.map(item => item.id === conversationId ? { ...item, messages: [...item.messages, message] } : item), groups: state.groups.map(item => item.id === conversationId ? { ...item, messages: [...item.messages, message] } : item) };
}

// Settle only an existing pending card. Receipt IDs make repeated actions harmless.
export function settlePocketTransfer(state: PocketState, conversationId: string, messageId: string, action: "received" | "returned", actor: "user" | "assistant", speakerId?: string): PocketState {
  const conversation = [...state.contacts, ...state.groups].find(item => item.id === conversationId);
  const message = conversation?.messages.find(item => item.id === messageId);
  const attachment = message?.attachment;
  if (!message || attachment?.kind !== "transfer" || attachment.status !== "pending" || message.role === actor || actor === "assistant" && attachment.recipientId && attachment.recipientId !== (speakerId || conversationId)) return state;
  const updated: PocketAttachment = { ...attachment, status: action };
  const amount = actor === "user" && action === "received" || actor === "assistant" && action === "returned" ? attachment.amount : 0;
  const wallet = amount ? walletChange(state.wallet, `${action}:${messageId}`, amount, action === "returned" ? "refund" : "receive", action === "returned" ? "转账退还" : `收到${message.speaker?.name || conversation!.name}的转账`) : state.wallet;
  const receipt: PocketMessage[] = actor === "user" ? [{ id: crypto.randomUUID(), role: "user", content: `[${action === "received" ? "已收款" : "已退还转账"} ¥${formatPocketMoney(attachment.amount)} · 编号：${messageId}]`, createdAt: new Date().toISOString() }] : [];
  const update = <T extends PocketConversation>(item: T): T => item.id === conversationId ? { ...item, messages: [...item.messages.map(entry => entry.id === messageId ? { ...entry, attachment: updated, content: pocketAttachmentContent(updated, messageId) } : entry), ...receipt] } : item;
  const next = { ...state, wallet, contacts: state.contacts.map(update), groups: state.groups.map(update) };
  if (actor !== "user") return next;
  const time = state.wechatClock ? pocketWechatNow(state.wechatClock) : receipt[0].createdAt;
  return applyPocketInteraction(next, message.speaker?.id || conversationId, action === "received" ? "transferReceived" : "transferReturned", time);
}

// Preserve yuyuan's standalone tokens inside the existing validated texts array.
export function pocketReplyMessages(texts: string[], createdAt: string, replyContextMessageId: string, speaker?: PocketGroupMember): PocketMessage[] {
  const entries = !speaker && texts.every(text => !/^[\[【](转账|图片|语音|位置|收款|退还)[:：]/.test(text)) ? [texts.join("\n")] : texts;
  return entries.map(content => {
    const id = crypto.randomUUID();
    let attachment: PocketAttachment | undefined;
    const transfer = content.match(/^[\[【]转账[:：](\d+(?:\.\d{1,2})?)(?:[:：]([^\]】]*))?[\]】]$/);
    const image = content.match(/^[\[【]图片[:：]([\s\S]+)[\]】]$/);
    const voice = content.match(/^[\[【]语音\s*[:：]\s*(?:(\d{1,3})\s*(?:秒|s|S|"|''|″)?\s*[:：]\s*)?([\s\S]+)[\]】]$/);
    const location = content.match(/^[\[【]位置[:：]([^:：\]】\r\n]+)(?:[:：]([^\]】]*))?[\]】]$/);
    if (transfer) { try { attachment = { kind: "transfer", amount: parsePocketMoney(transfer[1]), note: (transfer[2] || "").slice(0, 100), status: "pending" }; } catch { /* Invalid tokens remain ordinary text. */ } }
    if (image) attachment = normalizePocketAttachment({ kind: "image", description: image[1] });
    if (voice) {
      const voiceText = voice[2].trim();
      const parsedSec = voice[1] ? Number(voice[1]) : 0;
      const seconds = parsedSec >= 1 ? Math.min(60, parsedSec) : estimatePocketVoiceSeconds(voiceText);
      attachment = normalizePocketAttachment({ kind: "voice", seconds, text: voiceText });
    }
    if (location) attachment = normalizePocketAttachment({ kind: "location", name: location[1], address: location[2] });
    return { id, role: "assistant", generated: true, content: attachment ? pocketAttachmentContent(attachment, id) : content, createdAt, replyContextMessageId, ...(attachment ? { attachment } : {}), ...(speaker ? { speaker: { id: speaker.id, name: speaker.nickname || speaker.name, avatar: speaker.avatar } } : {}) };
  });
}
export function applyPocketTransferReplies(state: PocketState, conversationId: string, replies: PocketMessage[]): PocketState {
  let next = state;
  for (const reply of replies) {
    const action = reply.content.match(/^[\[【](收款|退还)[:：]([\w-]+)[\]】]$/);
    if (!action) continue;
    const settled = settlePocketTransfer(next, conversationId, action[2], action[1] === "收款" ? "received" : "returned", "assistant", reply.speaker?.id);
    if (settled === next) { reply.content = "这笔转账已处理或不属于我。"; continue; }
    next = settled;
    reply.content = action[1] === "收款" ? "[已收款]" : "[转账已退还]";
  }
  return next;
}

export function pocketMediaPrompt(
  conversation: PocketConversation,
  speakerId?: string,
  prompts?: PocketPromptOverrides,
  options?: { ttsReady?: boolean; breezeVocalTags?: boolean },
) {
  const pending = conversation.messages.filter(message => message.role === "user" && message.attachment?.kind === "transfer" && message.attachment.status === "pending" && (!message.attachment.recipientId || message.attachment.recipientId === (speakerId || conversation.id)));
  const parts = [
    renderPocketPrompt("wechat.media", prompts, { transfers: pending.length ? `待你处理的用户转账编号：${JSON.stringify(pending.map(message => ({ id: message.id, content: message.content })))}。愿意收款则在 texts 单独发送 [收款:准确编号]，拒收则发送 [退还:准确编号]；仅实际输出此码才会改变收款状态。` : "没有需要你处理的用户转账，不要编造收款或退还编号。" }),
  ];
  if (options?.ttsReady) {
    parts.push("【语音播报已开启】你发出的 [语音:...] 语音条会被对方真实听见声音；只要当下想亲口说、语气有起伏或更适合开口表达，都可以自然主动发语音条，不必等对方开口要。");
  }
  if (options?.breezeVocalTags) {
    parts.push(buildBreezeVoiceBarTagHint());
  }
  return parts.join("\n");
}
