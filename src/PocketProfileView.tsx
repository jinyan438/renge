import { useEffect, useState } from "react";
import { ArrowLeft, Cake, Check, ChevronRight, Copy, Image as ImageIcon, MessageCircle, Pencil, Sparkles, Sun, UserRound, X } from "lucide-react";
import { formatPocketBirthday, pocketGenderLabel, safePocketAvatar, type PocketGender, type PocketZodiac } from "./pocketPhoneState";
import type { PocketMoment } from "./pocketMomentsState";

type PocketProfileViewProps = {
  name: string;
  nickname?: string;
  avatar: string;
  uid: string;
  gender?: PocketGender;
  age?: number;
  birthday?: string;
  zodiac?: PocketZodiac;
  signature?: string;
  isSelf: boolean;
  moments: PocketMoment[];
  onBack: () => void;
  onOpenMoments: () => void;
  onMessage?: () => void;
  onEdit?: () => void;
};

export function PocketProfileView(props: PocketProfileViewProps) {
  const [copied, setCopied] = useState(false);
  const [avatarZoom, setAvatarZoom] = useState(false);
  const displayName = props.nickname?.trim() || props.name;
  const showRealName = Boolean(props.nickname?.trim() && props.nickname.trim() !== props.name.trim());
  const avatar = safePocketAvatar(props.avatar, props.gender);
  const birthdayLabel = formatPocketBirthday(props.birthday);
  const previews = props.moments.slice(0, 4);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!avatarZoom) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAvatarZoom(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [avatarZoom]);

  const copyUid = () => {
    navigator.clipboard?.writeText(props.uid).catch(() => {});
    setCopied(true);
  };

  const chips = [
    props.gender ? { key: "gender", icon: UserRound, value: pocketGenderLabel(props.gender) } : null,
    props.age !== undefined ? { key: "age", icon: Sun, value: `${props.age}岁` } : null,
    birthdayLabel ? { key: "birthday", icon: Cake, value: birthdayLabel } : null,
    props.zodiac ? { key: "zodiac", icon: Sparkles, value: props.zodiac } : null,
  ].filter((item): item is NonNullable<typeof item> => Boolean(item));

  return (
    <div className="pocket-profile-view">
      <header className="pocket-profile-topbar">
        <button type="button" onClick={props.onBack} aria-label="返回"><ArrowLeft size={18} /></button>
        {props.onEdit ? (
          <button type="button" onClick={props.onEdit} aria-label="编辑个人资料"><Pencil size={16} /></button>
        ) : null}
      </header>

      <div className="pocket-profile-scroll pocket-scroll">
        <section className="pocket-profile-hero">
          <div className="pocket-profile-backdrop" aria-hidden="true">
            <img src={avatar} alt="" className="pocket-profile-backdrop-img" decoding="async" />
          </div>
          <button type="button" className="pocket-profile-avatar-ring" onClick={() => setAvatarZoom(true)} aria-label={`查看${displayName}的头像`}>
            <img src={avatar} alt={displayName} decoding="async" />
          </button>
          <div className="pocket-profile-identity">
            <h3>{displayName}</h3>
            {showRealName && <span className="pocket-profile-realname">{props.name}</span>}
            <button type="button" className={`pocket-profile-uid${copied ? " is-copied" : ""}`} onClick={copyUid} aria-label={`复制UID ${props.uid}`}>
              <span>UID {props.uid}</span>
              {copied ? <Check size={10} /> : <Copy size={10} />}
            </button>
          </div>
          <div className={`pocket-profile-bio${props.signature ? "" : " is-empty"}`}>
            <p>{props.signature || "暂未留下签名"}</p>
          </div>
        </section>

        <div className="pocket-profile-body">
          {chips.length > 0 && (
            <section className={`pocket-profile-meta count-${chips.length}`} aria-label="基本信息">
              {chips.map(chip => (
                <div key={chip.key} className={`pocket-profile-meta-item is-${chip.key}`}>
                  <span className="pocket-profile-meta-icon" aria-hidden="true">
                    <chip.icon size={12} strokeWidth={2} />
                  </span>
                  <span className="pocket-profile-meta-val">{chip.value}</span>
                </div>
              ))}
            </section>
          )}

          <button type="button" className={`pocket-profile-moments-card${previews.length > 0 ? " has-posts" : ""}`} onClick={props.onOpenMoments} aria-label="查看朋友圈">
            <div className="pocket-profile-moments-head">
              <span className="pocket-profile-moments-title">
                <i className="pocket-profile-moments-dot" aria-hidden="true" />
                <strong>朋友圈</strong>
              </span>
              <span className="pocket-profile-moments-more">
                {props.moments.length > 0 ? `${props.moments.length}` : "暂无动态"}
                <ChevronRight size={15} />
              </span>
            </div>
            {previews.length > 0 && (
              <div className="pocket-profile-moments-strip">
                {previews.map(post => {
                  const image = post.images[0];
                  return (
                    <span key={post.id} className="pocket-profile-moment-thumb">
                      {image ? (
                        <img src={image} alt="" loading="lazy" />
                      ) : post.text ? (
                        <small>{post.text.slice(0, 18)}</small>
                      ) : (
                        <ImageIcon size={16} />
                      )}
                    </span>
                  );
                })}
              </div>
            )}
          </button>
        </div>
      </div>

      {(props.onMessage || (props.isSelf && props.onEdit)) && (
        <div className="pocket-profile-actions">
          {props.onMessage ? (
            <button type="button" className="pocket-profile-cta" onClick={props.onMessage}>
              <MessageCircle size={16} strokeWidth={2.1} />
              发消息
            </button>
          ) : (
            <button type="button" className="pocket-profile-cta" onClick={props.onEdit}>
              <Pencil size={15} strokeWidth={2.1} />
              编辑我的资料
            </button>
          )}
        </div>
      )}

      {avatarZoom && (
        <div className="pocket-profile-lightbox" role="dialog" aria-modal="true" aria-label={`${displayName}的头像`} onClick={() => setAvatarZoom(false)}>
          <button type="button" aria-label="关闭头像预览" onClick={() => setAvatarZoom(false)}><X size={20} /></button>
          <img src={avatar} alt={displayName} onClick={event => event.stopPropagation()} />
        </div>
      )}
    </div>
  );
}
