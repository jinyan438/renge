import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Banknote, ChevronRight, CircleDollarSign, CreditCard, Gift, Heart, MoreHorizontal, QrCode, Settings, ShieldCheck, Smile, Star, Ticket, UserRound, Wallet, X } from "lucide-react";
import { DEFAULT_POCKET_USER_AVATAR, POCKET_MALE_AVATARS, pocketAvatarsForGender, safePocketAvatar, type PocketFavorite, type PocketGender } from "./pocketPhoneState";
import { formatPocketMoney, parsePocketMoney, type PocketWallet } from "./pocketWechatMedia";

export type PocketWalletPage = "me" | "service" | "wallet" | "balance" | "bills" | "favorites";
export function PocketWechatWallet({ wallet, favorites, onUnfavorite, nickname, uid, avatar, customAvatar, onAvatarChange, onOpenProfile, page, onPage, onBalance, onSettings, onMoments }: {
  wallet: PocketWallet; favorites: PocketFavorite[]; onUnfavorite: (id: string) => void; nickname: string; uid?: string; avatar: string;
  customAvatar?: string; onAvatarChange?: (avatar: string | undefined) => void; onOpenProfile?: () => void; page: PocketWalletPage;
  onPage: (page: PocketWalletPage) => void; onBalance: (amount: number) => void; onSettings: () => void; onMoments: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const [detail, setDetail] = useState("");
  const [pickingAvatar, setPickingAvatar] = useState(false);
  const [avatarGender, setAvatarGender] = useState<PocketGender>("female");
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const modalOpen = editing || !!detail || (pickingAvatar && !!onAvatarChange);
  const currentAvatar = safePocketAvatar(avatar || DEFAULT_POCKET_USER_AVATAR);
  useEffect(() => {
    if (!modalOpen) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const focusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>('button, input, [tabindex="0"]') || []);
    (editing ? inputRef.current : focusable()[0])?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setEditing(false); setDetail(""); setPickingAvatar(false); }
      const elements = focusable();
      if (event.key === "Tab" && (event.shiftKey ? document.activeElement === elements[0] : document.activeElement === elements.at(-1))) { event.preventDefault(); (event.shiftKey ? elements.at(-1) : elements[0])?.focus(); }
    };
    dialog?.addEventListener("keydown", trap);
    return () => { dialog?.removeEventListener("keydown", trap); if (previous?.isConnected) previous.focus(); };
  }, [modalOpen, editing]);
  const openAvatarPicker = () => {
    setAvatarGender(POCKET_MALE_AVATARS.includes(currentAvatar) ? "male" : "female");
    setPickingAvatar(true);
  };
  const closeModal = () => { setEditing(false); setDetail(""); setPickingAvatar(false); };
  const edit = () => { setAmount(formatPocketMoney(wallet.balance)); setError(""); setEditing(true); };
  const back = () => onPage(page === "service" || page === "favorites" ? "me" : page === "wallet" ? "service" : "wallet");
  const rows = [
    { icon: Star, name: "收藏", color: "#f3ad38", note: "" },
    { icon: CircleDollarSign, name: "朋友圈", color: "#10aeff", note: "" },
    { icon: CreditCard, name: "卡包", color: "#2782d7", note: "暂无卡券" },
    { icon: Smile, name: "表情", color: "#f7b437", note: "暂无收藏的表情" },
  ];
  return <div className={`pocket-wx-account wx-page-${page}`}>
    <div className="pocket-wx-account-content pocket-scroll" inert={modalOpen ? true : undefined}>
      {page === "me" ? <>
        <div className="pocket-wx-profile">{onAvatarChange ? <button type="button" className="pocket-wx-avatar-button" aria-label="更换头像" onClick={openAvatarPicker}><img src={currentAvatar} alt={nickname} /></button> : <img src={currentAvatar} alt={nickname} />}{onOpenProfile ? <button type="button" className="pocket-wx-profile-info" aria-label="查看个人资料" onClick={onOpenProfile}><strong>{nickname}</strong><small>{uid ? `UID：${uid}` : `微信号：${nickname}`}</small><span className="pocket-wx-status"><Smile size={11} /> 状态</span></button> : <span><strong>{nickname}</strong><small>{uid ? `UID：${uid}` : `微信号：${nickname}`}</small><span className="pocket-wx-status"><Smile size={11} /> 状态</span></span>}<QrCode size={18} /><ChevronRight size={16} /></div>
        <button className="pocket-wx-row pocket-wx-service-entry" type="button" onClick={() => onPage("service")}><Wallet size={22} color="#07c160" /><span>服务</span><ChevronRight size={17} /></button>
        <div className="pocket-wx-row-group">{rows.map(row => <button className="pocket-wx-row" type="button" key={row.name} onClick={() => row.name === "朋友圈" ? onMoments() : row.name === "收藏" ? onPage("favorites") : setDetail(row.note)}><row.icon size={22} color={row.color} /><span>{row.name}</span><ChevronRight size={17} /></button>)}</div>
        <button className="pocket-wx-row" type="button" onClick={onSettings}><Settings size={22} /><span>设置</span><ChevronRight size={17} /></button>
      </> : page === "favorites" ? <>
        <header className="pocket-wx-page-header"><button type="button" onClick={back} aria-label="返回我"><ArrowLeft size={20} /></button><strong>收藏</strong><span /></header>
        {favorites.length ? favorites.map(item => <article className="pocket-favorite" key={item.id}>
          <header><strong>{item.name}{item.name !== item.chat ? ` · ${item.chat}` : ""}</strong>
            <button type="button" aria-label="取消收藏" onClick={() => onUnfavorite(item.id)}><Star size={16} fill="currentColor" /></button>
          </header>
          {item.imageUrl && <img src={item.imageUrl} loading="lazy" alt={item.text} />}
          <p>{item.text}</p>
          <time>{Number.isFinite(Date.parse(item.createdAt)) && new Date(item.createdAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</time>
        </article>) : <div className="pocket-wx-no-bills"><Star size={34} /><p>暂无收藏</p></div>}
      </> : <>
        <header className="pocket-wx-page-header"><button type="button" onClick={back} aria-label={page === "service" ? "返回我" : "返回钱包上一级"}><ArrowLeft size={20} /></button><strong>{page === "service" ? "服务" : page === "wallet" ? "钱包" : page === "balance" ? "零钱" : "账单"}</strong><button type="button" aria-label={page === "balance" ? "修改零钱余额" : "查看账单"} onClick={page === "balance" ? edit : () => onPage("bills")}><MoreHorizontal size={22} /></button></header>
        {page === "service" ? <>
          <div className="pocket-wx-pay-card"><button type="button" onClick={() => onPage("balance")}><QrCode size={29} /><strong>收付款</strong></button><button type="button" aria-label="钱包" onClick={() => onPage("wallet")}><Wallet size={29} /><strong>钱包</strong><small>¥{formatPocketMoney(wallet.balance)}</small></button></div>
          <div className="pocket-wx-services"><h4>金融理财</h4><div>{[{ icon: CreditCard, label: "信用卡还款" }, { icon: CircleDollarSign, label: "理财通" }, { icon: ShieldCheck, label: "保险服务" }].map(item => <button type="button" key={item.label} onClick={() => setDetail(`${item.label}暂无记录`)}><item.icon size={24} /><span>{item.label}</span></button>)}</div></div>
          <div className="pocket-wx-services"><h4>生活服务</h4><div>{[{ icon: Banknote, label: "手机充值" }, { icon: Heart, label: "生活缴费" }, { icon: Ticket, label: "城市服务" }, { icon: Gift, label: "公益" }, { icon: ShieldCheck, label: "医疗健康" }, { icon: UserRound, label: "出行服务" }].map(item => <button type="button" key={item.label} onClick={() => setDetail(`${item.label}暂无记录`)}><item.icon size={24} /><span>{item.label}</span></button>)}</div></div>
        </> : page === "wallet" ? <>
          <div className="pocket-wx-wallet-list">
            <button className="pocket-wx-row" type="button" onClick={() => onPage("balance")}><CircleDollarSign size={23} color="#eba234" /><span>零钱</span><small>¥{formatPocketMoney(wallet.balance)}</small><ChevronRight size={16} /></button>
            <button className="pocket-wx-row" type="button" onClick={() => setDetail("零钱通余额 ¥0.00")}><CircleDollarSign size={23} color="#e29a34" /><span>零钱通</span><small>¥0.00</small><ChevronRight size={16} /></button>
            <button className="pocket-wx-row" type="button" onClick={() => setDetail("暂无银行卡")}><CreditCard size={23} color="#e3933c" /><span>银行卡</span><ChevronRight size={16} /></button>
          </div>
          <div className="pocket-wx-row-group"><button className="pocket-wx-row" type="button" onClick={() => setDetail("支付分 0")}><ShieldCheck size={23} color="#e5a440" /><span>支付分</span><small>0</small><ChevronRight size={16} /></button><button className="pocket-wx-row" type="button" onClick={() => setDetail("暂无亲属卡")}><Heart size={23} color="#e5a440" /><span>亲属卡</span><ChevronRight size={16} /></button></div>
          <button className="pocket-wx-row" type="button" onClick={() => onPage("bills")}><Banknote size={23} color="#e5a440" /><span>账单</span><ChevronRight size={16} /></button>
          <footer className="pocket-wx-wallet-footer"><ShieldCheck size={13} /> 微信支付</footer>
        </> : page === "balance" ? <div className="pocket-wx-balance"><span className="pocket-wx-coin">¥</span><h3>我的零钱</h3><strong aria-label="零钱余额">¥{formatPocketMoney(wallet.balance)}</strong><button className="pocket-wx-edit-balance" type="button" onClick={edit}>修改余额</button><button className="pocket-wx-bills-link" type="button" onClick={() => onPage("bills")}>查看零钱明细</button></div> : <div className="pocket-wx-bills">
          {wallet.bills.length ? [...wallet.bills].reverse().map(bill => <div className="pocket-wx-bill" key={bill.id}><span className={`pocket-wx-bill-icon kind-${bill.kind}`}><Wallet size={19} /></span><span><strong>{bill.title}</strong><small>{new Date(bill.wechatTime || bill.createdAt).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}</small></span><span><strong>{bill.amount >= 0 ? "+" : "−"}{formatPocketMoney(Math.abs(bill.amount))}</strong><small>余额 {formatPocketMoney(bill.balance)}</small></span></div>) : <div className="pocket-wx-no-bills"><Banknote size={42} /><p>暂无账单</p></div>}
        </div>}
      </>}
    </div>
    {modalOpen && <div className="pocket-wx-modal-backdrop" onClick={event => { if (event.target === event.currentTarget) closeModal(); }}>{pickingAvatar && onAvatarChange ? <div className="pocket-wx-modal pocket-wx-avatar-modal" ref={dialogRef} role="dialog" aria-modal="true" aria-label="选择头像"><header><strong>选择头像</strong><button type="button" aria-label="关闭头像选择" onClick={closeModal}><X size={18} /></button></header><div className="pocket-wx-avatar-tabs" role="group" aria-label="头像分类">{([["female", "女"], ["male", "男"]] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={avatarGender === value} className={avatarGender === value ? "is-selected" : ""} onClick={() => setAvatarGender(value)}>{label}</button>)}</div><div className="pocket-wx-avatar-grid pocket-scroll">{pocketAvatarsForGender(avatarGender).map((item, index) => <button key={item} type="button" aria-label={`选择${avatarGender === "male" ? "男" : "女"}头像${index + 1}`} aria-pressed={currentAvatar === item} className={currentAvatar === item ? "is-selected" : ""} onClick={() => { onAvatarChange(item); setPickingAvatar(false); }}><img src={item} alt="" loading="lazy" decoding="async" /></button>)}</div>{customAvatar && <button type="button" className="pocket-wx-avatar-reset" onClick={() => { onAvatarChange(undefined); setPickingAvatar(false); }}>跟随应用头像</button>}</div> : <div className="pocket-wx-modal" ref={dialogRef} role="dialog" aria-modal="true" aria-label={editing ? "修改零钱余额" : "详情"}><header><strong>{editing ? "修改零钱余额" : "详情"}</strong><button type="button" aria-label="关闭钱包弹窗" onClick={closeModal}><X size={18} /></button></header>{editing ? <form onSubmit={event => { event.preventDefault(); try { onBalance(parsePocketMoney(amount, true)); setEditing(false); } catch (cause) { setError(cause instanceof Error ? cause.message : "余额保存失败。"); } }}><label>零钱金额（元）<input ref={inputRef} inputMode="decimal" aria-label="零钱金额" value={amount} onChange={event => setAmount(event.target.value)} /></label>{error && <p role="alert">{error}</p>}<button className="pocket-wx-green-button" type="submit">保存余额</button></form> : <><p>{detail}</p><button className="pocket-wx-green-button" type="button" onClick={closeModal}>知道了</button></>}</div>}</div>}
  </div>;
}
