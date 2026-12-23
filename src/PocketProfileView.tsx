import { useEffect, useState } from "react";
import { ArrowLeft, Cake, Check, ChevronRight, Copy, Hash, Image as ImageIcon, MessageCircle, Pencil, Sparkles, UserRound } from "lucide-react";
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

  const copyUid = () => {
    navigator.clipboard?.writeText(props.uid).catch(() => {});
    setCopied(true);
  };

  const chips = [
    props.gender ? { key: "gender", icon: UserRound, value: pocketGenderLabel(props.gender) } : null,
    props.age !== undefined ? { key: "age", icon: Hash, value: `${props.age}岁` } : null,
    birthdayLabel ? { key: "birthday", icon: Cake, value: birthdayLabel } : null,
    props.zodiac ? { key: "zodiac", icon: Sparkles, value: props.zodiac } : null,
  ].filter((item): item is NonNullable<typeof item> => Boolean(item));

  return (
    <div className="pocket-profile-view pocket-scroll">
      <header className="pocket-profile-topbar">
        <button type="button" onClick={props.onBack} aria-label="返回"><ArrowLeft size={20} /></button>
        <strong>个人资料</strong>
        {props.onEdit ? (
          <button type="button" onClick={props.onEdit} aria-label="编辑个人资料"><Pencil size={17} /></button>
        ) : <span className="pocket-profile-topbar-spacer" />}
      </header>

      <section className="pocket-profile-hero">
        <div className="pocket-profile-banner" aria-hidden="true" />
        <div className="pocket-profile-hero-body">
          <div className="pocket-profile-avatar-ring">
            <img src={avatar} alt={displayName} decoding="async" />
          </div>
          <div className="pocket-profile-identity">
            <h3>{displayName}</h3>
            {showRealName && <span className="pocket-profile-realname">{props.name}</span>}
            <button type="button" className="pocket-profile-uid" onClick={copyUid} aria-label={`复制UID ${props.uid}`}>
              <span>UID {props.uid}</span>
              {copied ? <Check size={11} /> : <Copy size={11} />}
            </button>
          </div>
        </div>
        {chips.length > 0 && (
          <div className="pocket-profile-chips" aria-label="基本信息">
            {chips.map(chip => (
              <span key={chip.key} className={`pocket-profile-chip is-${chip.key}`}>
                <chip.icon size={12} />
                <span>{chip.value}</span>
              </span>
            ))}
          </div>
        )}
      </section>

      <section className="pocket-profile-section pocket-profile-signature">
        <div className="pocket-profile-section-head">个性简介</div>
        <p className={props.signature ? "" : "is-empty"}>{props.signature || "暂未填写个性简介"}</p>
      </section>

      <button type="button" className="pocket-profile-section pocket-profile-moments-card" onClick={props.onOpenMoments} aria-label="查看朋友圈">
        <div className="pocket-profile-moments-head">
          <strong>朋友圈</strong>
          <span>{props.moments.length > 0 ? `${props.moments.length}` : ""}<ChevronRight size={16} /></span>
        </div>
        {previews.length > 0 ? (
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
        ) : (
          <span className="pocket-profile-moments-empty">暂无可见动态</span>
        )}
      </button>

      {(props.onMessage || (props.isSelf && props.onEdit)) && (
        <div className="pocket-profile-actions">
          {props.onMessage ? (
            <button type="button" className="pocket-primary" onClick={props.onMessage}>
              <MessageCircle size={16} />
              发消息
            </button>
          ) : (
            <button type="button" className="pocket-primary" onClick={props.onEdit}>
              <Pencil size={15} />
              编辑我的资料
            </button>
          )}
        </div>
      )}
    </div>
  );
}
