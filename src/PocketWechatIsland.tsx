import { useEffect, useState } from "react";
import { isPocketGroup, pocketDisplayName, pocketSpeakerName, safePocketAvatar, type PocketConversation, type PocketMessage } from "./pocketPhoneState";
import { pocketMessagePreview } from "./pocketWechatMedia";

export function UnreadBadge({ count }: { count: number }) {
  return count > 0 ? <b className="pocket-unread" aria-label={`${count} 条未读`}>{count > 99 ? "99+" : count}</b> : null;
}

export function PocketWechatIsland({ chats, unread, onOpen }: {
  chats: PocketConversation[]; unread: number; onOpen: (chat: PocketConversation) => void;
}) {
  const [dismissed, setDismissed] = useState("");
  let latest: { chat: PocketConversation; message: PocketMessage } | undefined;
  if (unread) for (const chat of chats) {
    for (let i = chat.messages.length - 1; i >= 0; i--) {
      const message = chat.messages[i];
      if (!message.unread || message.role !== "assistant") continue;
      if (!latest || latest.message.createdAt < message.createdAt) latest = { chat, message };
      break;
    }
  }
  const key = latest?.message.id;
  useEffect(() => {
    if (!key) return;
    const timer = setTimeout(() => setDismissed(key), 5000);
    return () => clearTimeout(timer);
  }, [key]);
  if (!latest || dismissed === key) return <div className="pocket-island" aria-hidden="true"><i /></div>;
  const { chat, message } = latest;
  const preview = pocketMessagePreview(message);
  return <button type="button" className="pocket-island has-notice" aria-live="polite" onClick={() => onOpen(chat)}>
    <img alt="" src={safePocketAvatar(isPocketGroup(chat) ? message.speaker?.avatar : chat.avatar)} />
    <span><strong>{pocketDisplayName(chat)}</strong><small>{isPocketGroup(chat) ? `${pocketSpeakerName(chat, message)}：${preview}` : preview}</small></span>
    <UnreadBadge count={unread} />
  </button>;
}
