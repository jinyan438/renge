import type { PocketHormones } from "./pocketPhoneInner.ts";

export const POCKET_EMOTION_AXES = [
  { key: "warmth", label: "热情" },
  { key: "sensitivity", label: "敏感" },
  { key: "resilience", label: "韧性" },
  { key: "optimism", label: "乐观" },
  { key: "openness", label: "开放" },
  { key: "stubbornness", label: "嘴硬" },
] as const;

export type PocketEmotionAxis = typeof POCKET_EMOTION_AXES[number]["key"];
export type PocketEmotionPersonality = Record<PocketEmotionAxis, number>;

export const POCKET_ZODIACS = [
  "白羊座", "金牛座", "双子座", "巨蟹座", "狮子座", "处女座",
  "天秤座", "天蝎座", "射手座", "摩羯座", "水瓶座", "双鱼座",
] as const;
export type PocketZodiac = typeof POCKET_ZODIACS[number];

export const POCKET_ZODIAC_TABLE: Record<PocketZodiac, Partial<PocketEmotionPersonality>> = {
  白羊座: { warmth: 0.38, sensitivity: -0.30, resilience: 0.16, optimism: 0.32, openness: 0.26, stubbornness: -0.32 },
  金牛座: { warmth: -0.24, sensitivity: -0.16, resilience: 0.38, optimism: -0.18, openness: -0.36, stubbornness: 0.34 },
  双子座: { warmth: 0.30, sensitivity: -0.26, resilience: -0.28, optimism: 0.34, openness: 0.42, stubbornness: -0.22 },
  巨蟹座: { warmth: 0.34, sensitivity: 0.40, resilience: -0.32, optimism: -0.24, openness: -0.30, stubbornness: 0.14 },
  狮子座: { warmth: 0.36, sensitivity: -0.22, resilience: 0.24, optimism: 0.36, openness: 0.20, stubbornness: 0.36 },
  处女座: { warmth: -0.28, sensitivity: 0.34, resilience: 0.30, optimism: -0.32, openness: -0.34, stubbornness: 0.26 },
  天秤座: { warmth: 0.28, sensitivity: 0.22, resilience: -0.26, optimism: 0.22, openness: 0.32, stubbornness: -0.36 },
  天蝎座: { warmth: -0.34, sensitivity: 0.38, resilience: 0.32, optimism: -0.30, openness: -0.32, stubbornness: 0.40 },
  射手座: { warmth: 0.32, sensitivity: -0.36, resilience: -0.22, optimism: 0.42, openness: 0.38, stubbornness: -0.34 },
  摩羯座: { warmth: -0.38, sensitivity: -0.28, resilience: 0.42, optimism: -0.34, openness: -0.34, stubbornness: 0.32 },
  水瓶座: { warmth: -0.26, sensitivity: -0.34, resilience: 0.18, optimism: 0.14, openness: 0.40, stubbornness: 0.28 },
  双鱼座: { warmth: 0.26, sensitivity: 0.42, resilience: -0.36, optimism: -0.28, openness: 0.30, stubbornness: -0.26 },
};

export const POCKET_ZODIAC_COURAGE: Record<PocketZodiac, number> = {
  白羊座: 88,
  金牛座: 32,
  双子座: 72,
  巨蟹座: 18,
  狮子座: 86,
  处女座: 28,
  天秤座: 34,
  天蝎座: 78,
  射手座: 84,
  摩羯座: 68,
  水瓶座: 74,
  双鱼座: 16,
};

export const POCKET_ZODIAC_MOOD: Record<PocketZodiac, { bias: number; note: string }> = {
  白羊座: { bias: 7, note: "火气来得快，也散得快" },
  金牛座: { bias: 3, note: "不太容易被撩动" },
  双子座: { bias: 8, note: "更容易被逗笑" },
  巨蟹座: { bias: 4, note: "一句话能暖很久" },
  狮子座: { bias: 7, note: "喜欢被夸，被夸就亮" },
  处女座: { bias: 2, note: "先挑毛病再开心" },
  天秤座: { bias: 5, note: "有人陪着就舒服" },
  天蝎座: { bias: 4, note: "情绪深，压得久" },
  射手座: { bias: 9, note: "凡事都能想开一点" },
  摩羯座: { bias: 1, note: "很少大喜大悲" },
  水瓶座: { bias: 5, note: "新鲜事就能点着" },
  双鱼座: { bias: 6, note: "容易被故事带走" },
};

export type PocketProactiveLevel = 0 | 1 | 2;

export type PocketEmotionProfile = {
  personality?: Partial<PocketEmotionPersonality>;
  zodiac?: PocketZodiac;
  cycleEnabled?: boolean;
  cycleStart?: string; // MM-DD
  courage?: number; // 0~100
  sleepTime?: string; // HH:MM
  wakeTime?: string; // HH:MM
  proactiveLevel?: PocketProactiveLevel;
};

export type PocketEmotionBody = {
  stamina: number;
  sleepiness: number;
  hunger: number;
  health: number;
};

export type PocketEmotionRelation = {
  affection: number;
  trust: number;
  dependence: number;
  security: number;
  rapport: number;
};

export type PocketEmotionFear = {
  value: number;
  why: string;
  at: string;
};

export const POCKET_EMOTION_EVENT_LABELS = {
  momentLike: "朋友圈点赞",
  momentComment: "朋友圈评论",
  transferReceived: "收下转账",
  transferReturned: "退还转账",
  praise: "夸奖",
  hug: "亲近",
  miss: "想念",
  tease: "逗乐",
  worry: "关心",
  comfort: "安抚",
  proud: "自豪",
  eat: "进食",
  rest: "休息",
  goodnight: "晚安",
  late_night: "熬夜",
  ignore: "冷落",
  cold: "冷淡",
  thunder: "打雷",
  horror: "恐怖",
  night_walk: "夜路",
  scare: "惊吓",
} as const;

export type PocketEmotionEventKind = keyof typeof POCKET_EMOTION_EVENT_LABELS;

export type PocketEmotionEvent = {
  at: string;
  kind: PocketEmotionEventKind;
  intensity: number;
  why?: string;
};

export type PocketEmotionCurvePoint = {
  at: string;
  valence: number;
  arousal: number;
  inner: string;
  outer: string;
};

export type PocketEmotionState = {
  body: PocketEmotionBody;
  relation: PocketEmotionRelation;
  fear?: PocketEmotionFear;
  events: PocketEmotionEvent[];
  curve: PocketEmotionCurvePoint[];
  lastInner?: string;
  lastValence?: number;
  lastAt?: string;
  updatedAt: string;
};

export type PocketEmotionCycle = {
  day: number;
  stage: string;
  estrogen: number;
  progesterone: number;
};

export type PocketEmotionOutbound = {
  delay: number;
  speed: number;
  verbosity: number;
  urge: number;
  cling: number;
};

export type PocketEmotionProactive = {
  cap: number;
  gapMin: number;
  level: PocketProactiveLevel;
  night: boolean;
  note: string;
};

export type PocketEmotionSnapshot = {
  valence: number;
  arousal: number;
  control: number;
  intensity: number;
  inner: string;
  outer: string;
  masked: boolean;
  tone: "warm" | "calm" | "tense" | "low";
  hormones: PocketHormones;
  effectiveHormones: PocketHormones;
  elapsedMinutes: number;
  body: PocketEmotionBody;
  relation: PocketEmotionRelation;
  fear?: PocketEmotionFear;
  cycle: PocketEmotionCycle;
  outbound: PocketEmotionOutbound;
  proactive: PocketEmotionProactive;
  influences: string[];
  events: PocketEmotionEvent[];
  curve: PocketEmotionCurvePoint[];
  personality: PocketEmotionPersonality;
  courage: number;
  routine: { sleepTime: string; wakeTime: string };
  zodiac?: PocketZodiac;
  zodiacNote?: string;
};

export const POCKET_HORMONE_REST: PocketHormones = {
  dopamine: 45,
  serotonin: 52,
  endorphins: 40,
  oxytocin: 50,
  cortisol: 20,
  norepinephrine: 25,
  gaba: 55,
  sexHormones: 45,
  thyroid: 50,
};

export const POCKET_HORMONE_HALF_LIFE: PocketHormones = {
  norepinephrine: 12,
  dopamine: 35,
  endorphins: 60,
  gaba: 90,
  cortisol: 110,
  oxytocin: 180,
  serotonin: 300,
  sexHormones: 360,
  thyroid: 480,
};

export const POCKET_BODY_REST: PocketEmotionBody = {
  stamina: 68,
  sleepiness: 32,
  hunger: 25,
  health: 88,
};

export const POCKET_RELATION_REST: PocketEmotionRelation = {
  affection: 65,
  trust: 62,
  dependence: 52,
  security: 60,
  rapport: 56,
};

const FEAR_KINDS: Partial<Record<PocketEmotionEventKind, string>> = {
  horror: "看恐怖片",
  thunder: "打雷",
  night_walk: "走夜路",
  scare: "被吓到",
};
const FEAR_HALF_MIN = 90;
const FEAR_SHOW = 20;
const HABIT_WIN_MIN = 30;
const MAX_EVENTS = 40;
const MAX_CURVE = 48;
const CYCLE_LEN = 28;
const PERIOD_LEN = 5;
const DEFAULT_SLEEP = "23:30";
const DEFAULT_WAKE = "07:30";

const ZODIAC_SPANS: ReadonlyArray<[[number, number], [number, number], PocketZodiac]> = [
  [[3, 21], [4, 19], "白羊座"],
  [[4, 20], [5, 20], "金牛座"],
  [[5, 21], [6, 21], "双子座"],
  [[6, 22], [7, 22], "巨蟹座"],
  [[7, 23], [8, 22], "狮子座"],
  [[8, 23], [9, 22], "处女座"],
  [[9, 23], [10, 23], "天秤座"],
  [[10, 24], [11, 22], "天蝎座"],
  [[11, 23], [12, 21], "射手座"],
  [[12, 22], [1, 19], "摩羯座"],
  [[1, 20], [2, 18], "水瓶座"],
  [[2, 19], [3, 20], "双鱼座"],
];

// Standard circadian melatonin curve (based on 23:30 sleep, 07:30 wake).
const MEL_CURVE: readonly number[] = [
  88, 92, 94, 90, 80, 58, 28, 12,
  10, 10, 10, 10, 10, 12, 12, 12,
  12, 14, 18, 24, 32, 46, 66, 78,
];

const CLASSIFY_RULES: ReadonlyArray<[RegExp, PocketEmotionEventKind, number]> = [
  [/\[转账[:：][^\]]+\]/i, "hug", 1.0],
  [/\[位置[:：][^\]]+\]/i, "miss", 0.7],
  [/鬼片|恐怖片|鬼故事|灵异/i, "horror", 1.0],
  [/打雷|闪电|雷阵雨/i, "thunder", 0.9],
  [/一个人走|走夜路|黑漆漆/i, "night_walk", 0.8],
  [/别的女生|前女友|女同事|主播|擦边|美女/i, "cold", 0.5],
  [/晚安|睡了|我去睡|先睡/i, "goodnight", 0.8],
  [/想你|想我|抱抱|抱一下|亲亲|贴贴|黏|在一起/i, "hug", 1.0],
  [/在吗|人呢|理我|怎么不回|怎么不理/i, "miss", 0.8],
  [/可爱|好看|漂亮|喜欢你|爱你|厉害|真棒|不错|好听|好帅|温柔|聪明|谢谢|辛苦|乖/i, "praise", 1.0],
  [/累|困|烦|难受|压力|加班|心情不好|难过|emo/i, "comfort", 1.0],
  [/担心|没事吧|还好吗|别熬|早点睡|吃了吗|吃过没|多喝热水/i, "worry", 0.9],
  [/笨|闭嘴|烦死|讨厌|滚|随便你|无语/i, "cold", 0.9],
  [/哈哈|笑死|嘿嘿|hhh/i, "tease", 0.5],
  [/吃|饭|面|外卖|饿|奶茶/i, "eat", 0.7],
  [/躺|休息|眯一会|午睡/i, "rest", 0.7],
  [/还没睡|半夜|一点多|两点/i, "late_night", 0.8],
  [/厉害吧|我做的|我弄好了|成功/i, "proud", 0.9],
  [/逗|调戏|欺负/i, "tease", 0.7],
  [/吓死|吓你|背后有人/i, "scare", 0.95],
  [/horror|scary movie|ghost story|haunted/i, "horror", 1.0],
  [/thunder|lightning/i, "thunder", 0.9],
  [/walking alone|walk alone|dark street|midnight walk/i, "night_walk", 0.8],
  [/other girl|ex-girlfriend|female colleague|streamer|another woman/i, "cold", 0.5],
  [/good night|goodnight|\bgn\b|going to sleep|off to bed/i, "goodnight", 0.8],
  [/miss you|love you|hug|kiss|cuddle|hold me|thinking of you/i, "hug", 1.0],
  [/are you there|you there|why no reply|no reply|answer me/i, "miss", 0.8],
  [/cute|pretty|beautiful|awesome|well done|good job|so smart|thank you|thanks|love your/i, "praise", 1.0],
  [/tired|sleepy|annoyed|stressed|exhausted|rough day|feel bad|not okay/i, "comfort", 1.0],
  [/are you ok|you ok|worried|don't stay up|eat something|drink water|take care/i, "worry", 0.9],
  [/stupid|shut up|annoying|whatever|get lost|so dumb/i, "cold", 0.9],
  [/lol|lmao|haha|hehe/i, "tease", 0.5],
  [/\beat\b|food|dinner|lunch|hungry|meal/i, "eat", 0.7],
  [/\bnap\b|lie down|take a rest|resting/i, "rest", 0.7],
  [/still awake|late night|\d\s?am\b|can't sleep/i, "late_night", 0.8],
  [/i did it|i made it|i finished|it works/i, "proud", 0.9],
  [/tease|bully|mess with/i, "tease", 0.7],
];

const WEAK_PRAISE_WORDS = new Set(["不错", "厉害", "好听", "真棒", "乖", "成功"]);
const SUBJECT_PATTERN = /你|您|宝贝|老婆|老公|她|他|ta/i;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const round1 = (value: number) => Math.round(value * 10) / 10;
const round2 = (value: number) => Math.round(value * 100) / 100;
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

function parseClockMinutes(hhmm: string | undefined, fallback: string): number {
  const match = TIME_RE.exec(hhmm || "") || TIME_RE.exec(fallback)!;
  return Number(match[1]) * 60 + Number(match[2]);
}

function biologicalHour(date: Date, sleepTime = DEFAULT_SLEEP): number {
  // Shift real/story clock so the character's configured sleepTime maps to 23.5h.
  const sleepMins = parseClockMinutes(sleepTime, DEFAULT_SLEEP);
  const shiftHours = (23 * 60 + 30 - sleepMins) / 60;
  const rawHour = date.getHours() + date.getMinutes() / 60 + shiftHours;
  return Math.floor(((rawHour % 24) + 24) % 24);
}

export function isRoutineNight(date: Date, sleepTime = DEFAULT_SLEEP, wakeTime = DEFAULT_WAKE): boolean {
  const cur = date.getHours() * 60 + date.getMinutes();
  const sleep = parseClockMinutes(sleepTime, DEFAULT_SLEEP);
  const wake = parseClockMinutes(wakeTime, DEFAULT_WAKE);
  return sleep > wake ? (cur >= sleep || cur < wake) : (cur >= sleep && cur < wake);
}

export function zodiacFromMonthDay(month: number, day: number): PocketZodiac | undefined {
  if (!Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  for (const [[m1, d1], [m2, d2], sign] of ZODIAC_SPANS) {
    if (m1 <= m2) {
      if ((month > m1 || (month === m1 && day >= d1)) && (month < m2 || (month === m2 && day <= d2))) return sign;
    } else if (month > m1 || (month === m1 && day >= d1) || month < m2 || (month === m2 && day <= d2)) {
      return sign;
    }
  }
  return undefined;
}

export function classifyPocketEmotionEvents(
  text: string,
  maxEvents = 3,
): Array<{ kind: PocketEmotionEventKind; intensity: number; why: string; label: string }> {
  const raw = String(text || "").trim();
  if (!raw || maxEvents <= 0) return [];
  const voiceMatch = /^\[语音:\d+:([\s\S]+)\]$/.exec(raw);
  const input = voiceMatch ? voiceMatch[1].trim() : raw;
  const hasSubject = SUBJECT_PATTERN.test(input);
  const bestByKind = new Map<PocketEmotionEventKind, { kind: PocketEmotionEventKind; intensity: number; why: string }>();
  for (const [pattern, kind, weight] of CLASSIFY_RULES) {
    const match = pattern.exec(input);
    if (!match) continue;
    const rawWord = match[0];
    if (WEAK_PRAISE_WORDS.has(rawWord) && !hasSubject) continue;
    const why = rawWord.startsWith("[转账") ? "转账" : rawWord.startsWith("[位置") ? "位置" : rawWord;
    const prev = bestByKind.get(kind);
    if (!prev || weight > prev.intensity) bestByKind.set(kind, { kind, intensity: weight, why });
  }
  return [...bestByKind.values()]
    .sort((a, b) => b.intensity - a.intensity)
    .slice(0, maxEvents)
    .map(item => ({ ...item, label: POCKET_EMOTION_EVENT_LABELS[item.kind] }));
}

export function classifyPocketEmotionEvent(text: string): { kind: PocketEmotionEventKind; intensity: number; why: string; label: string } | null {
  const raw = String(text || "").trim();
  if (!raw) return null;
  // Unwrap voice card transcript so spoken content is also classified.
  const voiceMatch = /^\[语音:\d+:([\s\S]+)\]$/.exec(raw);
  const input = voiceMatch ? voiceMatch[1].trim() : raw;
  const hasSubject = SUBJECT_PATTERN.test(input);
  let best: { kind: PocketEmotionEventKind; intensity: number; why: string } | null = null;
  for (const [pattern, kind, weight] of CLASSIFY_RULES) {
    const match = pattern.exec(input);
    if (!match) continue;
    const rawWord = match[0];
    if (WEAK_PRAISE_WORDS.has(rawWord) && !hasSubject) continue;
    const why = rawWord.startsWith("[转账") ? "转账" : rawWord.startsWith("[位置") ? "位置" : rawWord;
    if (!best || weight > best.intensity) best = { kind, intensity: weight, why };
  }
  return best ? { ...best, label: POCKET_EMOTION_EVENT_LABELS[best.kind] } : null;
}

export function daysInPocketCycleMonth(month: number, year?: number): number {
  if (!Number.isInteger(month) || month < 1 || month > 12) return 31;
  if (month === 2) {
    if (year === undefined) return 29;
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function normalizePocketCycleStart(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  const match = /^(?:\d{4}-)?(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return undefined;
  const month = Number(match[1]);
  const day = Number(match[2]);
  if (!Number.isInteger(month) || month < 1 || month > 12) return undefined;
  if (!Number.isInteger(day) || day < 1 || day > daysInPocketCycleMonth(month)) return undefined;
  return `${match[1]}-${match[2]}`;
}

export function randomPocketCycleStart(random: () => number = Math.random): string {
  const dayIndex = Math.floor(clamp(random(), 0, 0.999999999) * 365);
  const date = new Date(Date.UTC(2025, 0, 1 + dayIndex));
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  return `${mm}-${dd}`;
}

export function inferZodiacFromPersonality(personalityText?: string): PocketZodiac | undefined {
  if (!personalityText) return undefined;
  const direct = POCKET_ZODIACS.find(sign => personalityText.includes(sign));
  if (direct) return direct;
  const bday = /(?:生日|出生|诞辰|生于)[^\d\n]{0,6}(?:\d{4}\s*[-/.年]\s*)?(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*[日号]?/.exec(personalityText);
  if (bday) return zodiacFromMonthDay(Number(bday[1]), Number(bday[2]));
  return undefined;
}

export function inferTraitsFromPersonalityText(personalityText?: string): {
  zodiac?: PocketZodiac;
  deltas: Partial<PocketEmotionPersonality>;
  courage?: number;
  sleepTime?: string;
  wakeTime?: string;
  proactiveLevel?: PocketProactiveLevel;
} {
  const text = personalityText || "";
  const zodiac = inferZodiacFromPersonality(text);
  const deltas: Partial<PocketEmotionPersonality> = {};
  if (/傲娇|嘴硬|口是心非|别扭|死鸭子嘴硬|刀子嘴/.test(text)) deltas.stubbornness = 0.22;
  else if (/坦率|直球|直率|藏不住话/.test(text)) deltas.stubbornness = -0.15;

  if (/热情|温柔|体贴|黏人|粘人|小太阳|热心|自来熟/.test(text)) deltas.warmth = 0.14;
  else if (/高冷|冷淡|冷漠|疏离|寡言|慢热/.test(text)) deltas.warmth = -0.14;

  if (/敏感|多疑|缺乏安全感|患得患失|爱吃醋|脆弱|玻璃心|细腻/.test(text)) deltas.sensitivity = 0.16;
  else if (/迟钝|神经大条|粗线条/.test(text)) deltas.sensitivity = -0.12;

  if (/坚强|沉稳|冷静|淡定|抗压|理智|从容/.test(text)) deltas.resilience = 0.15;
  if (/乐观|开朗|阳光|元气|豁达|爱笑/.test(text)) deltas.optimism = 0.14;
  else if (/悲观|阴郁|消极|多愁善感/.test(text)) deltas.optimism = -0.12;

  if (/好奇|古灵精怪|跳脱|脑洞|爱冒险|外向/.test(text)) deltas.openness = 0.14;
  else if (/保守|内向|社恐|怕生|认生/.test(text)) deltas.openness = -0.10;

  let courage: number | undefined;
  if (/胆小|怕黑|怕鬼|怕打雷|容易受惊/.test(text)) courage = 24;
  else if (/胆大|无畏|天不怕地不怕|勇敢/.test(text)) courage = 78;

  const nightOwl = /夜猫子|经常熬夜|昼伏夜出|通宵/.test(text);
  const earlyBird = /早睡早起|作息规律|晨跑/.test(text);
  const proactiveLevel: PocketProactiveLevel | undefined = /黏人|粘人|话痨|爱分享|缠人|热情主动|很主动|爱找人聊|离不开/.test(text)
    ? 2
    : /高冷|寡言|被动|不主动|社恐|冷淡|冷漠|疏离|慢热|内向|话少/.test(text)
      ? 0
      : /主动适中|随和|平易近人|日常相处/.test(text)
        ? 1
        : undefined;

  return {
    ...(zodiac ? { zodiac } : {}),
    deltas,
    ...(courage !== undefined ? { courage } : {}),
    ...(nightOwl ? { sleepTime: "02:00", wakeTime: "10:00" } : earlyBird ? { sleepTime: "22:30", wakeTime: "06:30" } : {}),
    ...(proactiveLevel !== undefined ? { proactiveLevel } : {}),
  };
}

function pickZodiacForTraits(
  deltas: Partial<PocketEmotionPersonality>,
  courage: number | undefined,
  random: () => number,
): PocketZodiac {
  const hasCues = Object.keys(deltas).length > 0 || courage !== undefined;
  if (!hasCues) {
    return POCKET_ZODIACS[Math.floor(clamp(random(), 0, 0.999999999) * POCKET_ZODIACS.length)];
  }
  const scored = POCKET_ZODIACS.map(sign => {
    const table = POCKET_ZODIAC_TABLE[sign];
    let score = 0;
    for (const [axis, delta] of Object.entries(deltas)) {
      if (typeof delta === "number") score += delta * (table[axis as PocketEmotionAxis] ?? 0);
    }
    if (courage !== undefined) {
      score += ((courage - 50) / 50) * ((POCKET_ZODIAC_COURAGE[sign] - 50) / 50) * 0.12;
    }
    return { sign, score };
  });
  const topScore = Math.max(...scored.map(item => item.score));
  const pool = scored.filter(item => topScore - item.score <= 0.03);
  return pool[Math.floor(clamp(random(), 0, 0.999999999) * pool.length)].sign;
}

function randomTraitJitter(random: () => number, spread = 10): number {
  return Math.floor(clamp(random(), 0, 0.999999999) * (spread * 2 + 1)) - spread;
}

export function rollPocketZodiacTraits(
  zodiac: PocketZodiac | undefined,
  personalityText?: string,
  random: () => number = Math.random,
): { personality: PocketEmotionPersonality; courage: number } {
  const base = effectivePocketPersonality(zodiac ? { zodiac } : undefined, personalityText);
  const personality = {} as PocketEmotionPersonality;
  for (const { key } of POCKET_EMOTION_AXES) {
    const basePct = Math.round(base.personality[key] * 100);
    const pct = clamp(basePct + randomTraitJitter(random, 10), 0, 100);
    personality[key] = round2(pct / 100);
  }
  const courage = clamp(Math.round(base.courage) + randomTraitJitter(random, 10), 0, 100);
  return { personality, courage };
}

export function createInitialPocketEmotionProfile(
  personalityText?: string,
  gender: "female" | "male" = "female",
  existing?: PocketEmotionProfile,
  random: () => number = Math.random,
): PocketEmotionProfile {
  const inferred = inferTraitsFromPersonalityText(personalityText);
  const zodiac = existing?.zodiac ?? inferred.zodiac ?? pickZodiacForTraits(inferred.deltas, inferred.courage, random);
  const rolled = rollPocketZodiacTraits(zodiac, personalityText, random);
  const personality: Partial<PocketEmotionPersonality> = { ...rolled.personality, ...(existing?.personality || {}) };
  const proactiveLevel: PocketProactiveLevel = existing?.proactiveLevel
    ?? inferred.proactiveLevel
    ?? (Math.floor(clamp(random(), 0, 0.999999999) * 3) as PocketProactiveLevel);
  const base: PocketEmotionProfile = {
    personality,
    zodiac,
    courage: existing?.courage ?? rolled.courage,
    ...(existing?.sleepTime ? { sleepTime: existing.sleepTime } : {}),
    ...(existing?.wakeTime ? { wakeTime: existing.wakeTime } : {}),
    proactiveLevel,
  };
  if (gender !== "male") {
    base.cycleEnabled = existing?.cycleEnabled ?? true;
    base.cycleStart = normalizePocketCycleStart(existing?.cycleStart) ?? randomPocketCycleStart(random);
  }
  return normalizePocketEmotionProfile(base) ?? { zodiac, proactiveLevel };
}

export function effectivePocketPersonality(profile?: PocketEmotionProfile, personalityText?: string): {
  personality: PocketEmotionPersonality;
  zodiac?: PocketZodiac;
  courage: number;
  sleepTime: string;
  wakeTime: string;
  proactiveLevel: PocketProactiveLevel;
} {
  const inferred = inferTraitsFromPersonalityText(personalityText);
  const zodiac = profile?.zodiac || inferred.zodiac;
  const base: PocketEmotionPersonality = {
    warmth: 0.5,
    sensitivity: 0.5,
    resilience: 0.5,
    optimism: 0.5,
    openness: 0.5,
    stubbornness: 0.5,
  };
  if (zodiac) {
    for (const [axis, delta] of Object.entries(POCKET_ZODIAC_TABLE[zodiac])) {
      base[axis as PocketEmotionAxis] = round2(clamp(base[axis as PocketEmotionAxis] + (delta || 0), 0, 1));
    }
  }
  for (const [axis, delta] of Object.entries(inferred.deltas)) {
    base[axis as PocketEmotionAxis] = round2(clamp(base[axis as PocketEmotionAxis] + (delta || 0), 0, 1));
  }
  if (profile?.personality) {
    for (const { key } of POCKET_EMOTION_AXES) {
      const value = profile.personality[key];
      if (typeof value === "number" && Number.isFinite(value)) base[key] = round2(clamp(value, 0, 1));
    }
  }
  return {
    personality: base,
    ...(zodiac ? { zodiac } : {}),
    courage: clamp(profile?.courage ?? inferred.courage ?? (zodiac ? POCKET_ZODIAC_COURAGE[zodiac] : 45), 0, 100),
    sleepTime: profile?.sleepTime && TIME_RE.test(profile.sleepTime) ? profile.sleepTime : (inferred.sleepTime || DEFAULT_SLEEP),
    wakeTime: profile?.wakeTime && TIME_RE.test(profile.wakeTime) ? profile.wakeTime : (inferred.wakeTime || DEFAULT_WAKE),
    proactiveLevel: profile?.proactiveLevel ?? inferred.proactiveLevel ?? 1,
  };
}

export function circadianBodyOffset(bioHour: number): Partial<PocketEmotionBody> {
  const h = ((bioHour % 24) + 24) % 24;
  if (h < 6) return { stamina: -22, sleepiness: 45, hunger: -5 };
  if (h < 9) return { stamina: -8, sleepiness: 12, hunger: 8 };
  if (h < 12) return { stamina: 6, sleepiness: -6, hunger: 4 };
  if (h < 14) return { stamina: -4, sleepiness: 10, hunger: 22 };
  if (h < 18) return { stamina: 4, sleepiness: 2, hunger: 0 };
  if (h < 22) return { stamina: -2, sleepiness: 6, hunger: 14 };
  return { stamina: -12, sleepiness: 22, hunger: -2 };
}

export function melatoninTarget(bioHour: number): number {
  return MEL_CURVE[((bioHour % 24) + 24) % 24] ?? 12;
}

export function computeCycleInfo(cycleStart: string | undefined, nowIso: string): PocketEmotionCycle {
  const normalized = normalizePocketCycleStart(cycleStart);
  if (!normalized) {
    return { day: 0, stage: "", estrogen: 52, progesterone: 52 };
  }
  const [startMonth, startDay] = normalized.split("-").map(Number);
  const nowDate = new Date(Number.isFinite(Date.parse(nowIso)) ? nowIso : Date.now());
  const nowYear = nowDate.getUTCFullYear();
  const nowMonth = nowDate.getUTCMonth() + 1;
  const nowDay = nowDate.getUTCDate();
  const nowDayMs = Date.UTC(nowYear, nowMonth - 1, nowDay);
  const thisYearDay = Math.min(startDay, daysInPocketCycleMonth(startMonth, nowYear));
  const anchorYear = (nowMonth > startMonth || (nowMonth === startMonth && nowDay >= thisYearDay)) ? nowYear : nowYear - 1;
  const anchorDay = Math.min(startDay, daysInPocketCycleMonth(startMonth, anchorYear));
  const startMs = Date.UTC(anchorYear, startMonth - 1, anchorDay);
  if (!Number.isFinite(startMs)) return { day: 0, stage: "", estrogen: 52, progesterone: 52 };
  const diffDays = Math.floor((nowDayMs - startMs) / 86400000);
  const day = ((diffDays % CYCLE_LEN) + CYCLE_LEN) % CYCLE_LEN + 1;
  let e = 0.28 + 0.72 * Math.exp(-(((day - 13.5) / 4.2) ** 2));
  let pr = 0.22 + 0.78 * Math.exp(-(((day - 21.0) / 4.8) ** 2));
  let stage = "经前";
  if (day <= PERIOD_LEN) {
    e *= 0.42;
    pr *= 0.45;
    stage = "经期";
  } else if (day <= 9) {
    stage = "经期后";
  } else if (day <= 15) {
    stage = "排卵前后";
  } else if (day <= 22) {
    stage = "黄体期";
  }
  return { day, stage, estrogen: round1(e * 100), progesterone: round1(pr * 100) };
}

export function createDefaultEmotionState(nowIso = new Date().toISOString(), sleepTime = DEFAULT_SLEEP): PocketEmotionState {
  const date = new Date(Number.isFinite(Date.parse(nowIso)) ? nowIso : Date.now());
  const offset = circadianBodyOffset(biologicalHour(date, sleepTime));
  return {
    body: {
      stamina: round1(clamp(POCKET_BODY_REST.stamina + (offset.stamina || 0), 0, 100)),
      sleepiness: round1(clamp(POCKET_BODY_REST.sleepiness + (offset.sleepiness || 0), 0, 100)),
      hunger: round1(clamp(POCKET_BODY_REST.hunger + (offset.hunger || 0), 0, 100)),
      health: POCKET_BODY_REST.health,
    },
    relation: { ...POCKET_RELATION_REST },
    events: [],
    curve: [],
    updatedAt: nowIso,
  };
}

export function decayEmotionState(state: PocketEmotionState, nowIso: string, sleepTime = DEFAULT_SLEEP): PocketEmotionState {
  const prevMs = Date.parse(state.updatedAt);
  const nowMs = Date.parse(nowIso);
  const mins = Number.isFinite(prevMs) && Number.isFinite(nowMs) ? Math.max(0, (nowMs - prevMs) / 60000) : 0;
  if (mins <= 0.01) return state;

  const bioHour = biologicalHour(new Date(nowMs), sleepTime);
  const offset = circadianBodyOffset(bioHour);
  const kBody = 0.5 ** (mins / 180);
  const mel = melatoninTarget(bioHour);
  const restStamina = POCKET_BODY_REST.stamina + (offset.stamina || 0);
  const restSleep = POCKET_BODY_REST.sleepiness + (offset.sleepiness || 0);
  const restHunger = POCKET_BODY_REST.hunger + (offset.hunger || 0);
  const body: PocketEmotionBody = {
    stamina: round1(clamp(restStamina + (state.body.stamina - restStamina) * kBody, 0, 100)),
    sleepiness: round1(clamp(restSleep + (state.body.sleepiness - restSleep) * kBody + (mel > 60 ? Math.min(24, mins * 0.12) : 0), 0, 100)),
    hunger: round1(clamp(restHunger + (state.body.hunger - restHunger) * kBody, 0, 100)),
    health: round1(clamp(POCKET_BODY_REST.health + (state.body.health - POCKET_BODY_REST.health) * kBody, 0, 100)),
  };

  const kRel = 0.5 ** (mins / (60 * 24 * 12));
  const relation: PocketEmotionRelation = {
    affection: round1(clamp(POCKET_RELATION_REST.affection + (state.relation.affection - POCKET_RELATION_REST.affection) * kRel, 0, 100)),
    trust: round1(clamp(POCKET_RELATION_REST.trust + (state.relation.trust - POCKET_RELATION_REST.trust) * kRel, 0, 100)),
    dependence: round1(clamp(POCKET_RELATION_REST.dependence + (state.relation.dependence - POCKET_RELATION_REST.dependence) * kRel, 0, 100)),
    security: round1(clamp(POCKET_RELATION_REST.security + (state.relation.security - POCKET_RELATION_REST.security) * kRel, 0, 100)),
    rapport: round1(clamp(POCKET_RELATION_REST.rapport + (state.relation.rapport - POCKET_RELATION_REST.rapport) * kRel, 0, 100)),
  };

  let fear: PocketEmotionFear | undefined = state.fear;
  if (fear) {
    const decayed = round1(fear.value * (0.5 ** (mins / FEAR_HALF_MIN)));
    fear = decayed >= FEAR_SHOW ? { ...fear, value: decayed } : undefined;
  }

  return {
    ...state,
    body,
    relation,
    ...(fear ? { fear } : { fear: undefined }),
    updatedAt: nowIso,
  };
}

export function computeDecayedHormoneHint(hormones: PocketHormones, elapsedMins: number, resilience = 0.5): PocketHormones {
  if (elapsedMins <= 1) return { ...hormones };
  const speed = 0.7 + clamp(resilience, 0, 1) * 0.6;
  const kHome = 1 - (0.5 ** (elapsedMins / 240));
  const next = { ...hormones };
  (Object.keys(POCKET_HORMONE_REST) as Array<keyof PocketHormones>).forEach(key => {
    const rest = POCKET_HORMONE_REST[key];
    const hl = POCKET_HORMONE_HALF_LIFE[key];
    const decayed = rest + (hormones[key] - rest) * (0.5 ** ((elapsedMins * speed) / hl));
    next[key] = round1(clamp(decayed + (rest - decayed) * kHome, 0, 100));
  });
  return next;
}

function habituationFactor(events: PocketEmotionEvent[], kind: PocketEmotionEventKind, nowMs: number): number {
  const cutoff = nowMs - HABIT_WIN_MIN * 60000;
  let count = 0;
  for (const event of events.slice(-20)) {
    if (event.kind !== kind) continue;
    const atMs = Date.parse(event.at);
    if (Number.isFinite(atMs) && atMs >= cutoff) count++;
  }
  return 0.78 ** count;
}

export function applyPocketEmotionEvent(
  state: PocketEmotionState,
  kind: PocketEmotionEventKind,
  intensity = 1.0,
  why = "",
  nowIso = new Date().toISOString(),
  profile?: PocketEmotionProfile,
  personalityText?: string,
): PocketEmotionState {
  const nowMs = Number.isFinite(Date.parse(nowIso)) ? Date.parse(nowIso) : Date.now();
  const habit = habituationFactor(state.events, kind, nowMs);
  const effectiveIntensity = clamp(intensity, 0.1, 2.0) * habit;
  const { courage } = effectivePocketPersonality(profile, personalityText);

  const relation = { ...state.relation };
  if (kind === "momentLike" || kind === "momentComment" || kind === "transferReceived" || kind === "transferReturned") {
    const delta = kind === "transferReturned" ? -effectiveIntensity : effectiveIntensity;
    relation.affection = round1(clamp(relation.affection + delta, 0, 100));
    relation.security = round1(clamp(relation.security + delta * 1.2, 0, 100));
  }
  if (kind === "tease") {
    relation.rapport = round1(clamp(relation.rapport + 1.0 * effectiveIntensity * Math.max(0.2, (100 - relation.rapport) / 30), 0, 100));
    relation.affection = round1(clamp(relation.affection + 0.6 * effectiveIntensity * Math.max(0.2, (100 - relation.affection) / 30), 0, 100));
  }
  if (kind === "praise" || kind === "hug" || kind === "comfort" || kind === "goodnight" || kind === "miss" || kind === "proud") {
    relation.affection = round1(clamp(relation.affection + 1.3 * effectiveIntensity * Math.max(0.2, (100 - relation.affection) / 30), 0, 100));
    relation.rapport = round1(clamp(relation.rapport + 0.95 * effectiveIntensity * Math.max(0.2, (100 - relation.rapport) / 30), 0, 100));
    if (kind === "hug" || kind === "miss") {
      relation.dependence = round1(clamp(relation.dependence + 0.95 * effectiveIntensity * Math.max(0.2, (100 - relation.dependence) / 30), 0, 100));
    }
  }
  if (kind === "cold" || kind === "ignore") {
    relation.security = round1(clamp(relation.security - 2.4 * effectiveIntensity, 0, 100));
    relation.trust = round1(clamp(relation.trust - 0.8 * effectiveIntensity, 0, 100));
  }
  if (kind === "comfort" || kind === "worry") {
    relation.trust = round1(clamp(relation.trust + 1.3 * effectiveIntensity * Math.max(0.2, (100 - relation.trust) / 30), 0, 100));
    relation.security = round1(clamp(relation.security + 1.5 * effectiveIntensity * Math.max(0.2, (100 - relation.security) / 30), 0, 100));
  }

  const body = { ...state.body };
  if (kind === "eat") {
    body.hunger = round1(clamp(body.hunger - 18 * effectiveIntensity, 0, 100));
    body.stamina = round1(clamp(body.stamina + 8 * effectiveIntensity, 0, 100));
  } else if (kind === "rest" || kind === "goodnight") {
    body.stamina = round1(clamp(body.stamina + 10 * effectiveIntensity, 0, 100));
    body.sleepiness = round1(clamp(body.sleepiness + (kind === "goodnight" ? 8 : -8) * effectiveIntensity, 0, 100));
  } else if (kind === "late_night") {
    body.stamina = round1(clamp(body.stamina - 8 * effectiveIntensity, 0, 100));
    body.sleepiness = round1(clamp(body.sleepiness + 12 * effectiveIntensity, 0, 100));
    body.health = round1(clamp(body.health - 1.5 * effectiveIntensity, 0, 100));
  }

  let fear = state.fear;
  const fearLabel = FEAR_KINDS[kind];
  if (fearLabel) {
    const power = (100 - courage) / 100;
    const value = round1(clamp((26 + 62 * power) * intensity, 0, 100));
    if (value >= FEAR_SHOW) fear = { value, why: fearLabel, at: nowIso };
  }

  const event: PocketEmotionEvent = {
    at: nowIso,
    kind,
    intensity: round2(intensity),
    ...(why.trim() ? { why: why.trim().slice(0, 40) } : {}),
  };

  return {
    ...state,
    body,
    relation,
    ...(fear ? { fear } : {}),
    events: [...state.events, event].slice(-MAX_EVENTS),
    updatedAt: nowIso,
  };
}

const EVENT_HORMONE_DELTAS: Record<PocketEmotionEventKind, Partial<PocketHormones>> = {
  momentLike: { dopamine: 2, oxytocin: 1.5, serotonin: 1.5 },
  momentComment: { dopamine: 3.5, oxytocin: 3, serotonin: 2.5, gaba: 1 },
  transferReceived: { dopamine: 4.5, oxytocin: 3.5, serotonin: 3.5, cortisol: -2.5 },
  transferReturned: { serotonin: -4, cortisol: 4.5, oxytocin: -3, gaba: -2.5, norepinephrine: 2.5 },
  praise: { dopamine: 4.5, serotonin: 4, oxytocin: 2.5, cortisol: -2 },
  hug: { oxytocin: 6, dopamine: 4, serotonin: 3.5, gaba: 2.5, cortisol: -3, sexHormones: 2 },
  miss: { oxytocin: 4, dopamine: 3.5, serotonin: 2 },
  tease: { dopamine: 3.5, endorphins: 3.5, gaba: 2, cortisol: -2.5 },
  worry: { oxytocin: 4, serotonin: 3.5, gaba: 2, cortisol: -3 },
  comfort: { serotonin: 5, oxytocin: 4.5, gaba: 4.5, endorphins: 2.5, cortisol: -5, norepinephrine: -3 },
  proud: { dopamine: 5, serotonin: 3.5, thyroid: 2.5, sexHormones: 1.5 },
  eat: { serotonin: 3, endorphins: 2.5, gaba: 2.5, cortisol: -2, thyroid: 2 },
  rest: { gaba: 5, endorphins: 2, cortisol: -4, norepinephrine: -4, thyroid: 2.5 },
  goodnight: { gaba: 4, serotonin: 2.5, oxytocin: 2, norepinephrine: -3.5, thyroid: -2 },
  late_night: { cortisol: 3.5, thyroid: -4.5, gaba: -2.5, serotonin: -2 },
  ignore: { cortisol: 4.5, serotonin: -4.5, oxytocin: -2.5, dopamine: -2, gaba: -2.5 },
  cold: { cortisol: 6, norepinephrine: 4.5, serotonin: -5.5, oxytocin: -4.5, gaba: -4, dopamine: -3 },
  thunder: { norepinephrine: 8, cortisol: 6.5, gaba: -5, serotonin: -3.5 },
  horror: { norepinephrine: 8, cortisol: 6.5, gaba: -5, serotonin: -3.5 },
  night_walk: { norepinephrine: 8, cortisol: 6.5, gaba: -5, serotonin: -3.5 },
  scare: { norepinephrine: 8, cortisol: 6.5, gaba: -5, serotonin: -3.5 },
};

const NEGATIVE_OR_STRESS_KINDS = new Set<PocketEmotionEventKind>([
  "transferReturned", "ignore", "cold", "late_night",
]);

export function applyEmotionEventToHormones(
  hormones: PocketHormones,
  kind: PocketEmotionEventKind,
  intensity = 1.0,
  profile?: PocketEmotionProfile,
  personalityText?: string,
): PocketHormones {
  const deltas = EVENT_HORMONE_DELTAS[kind];
  if (!deltas) return { ...hormones };
  const { personality, courage } = effectivePocketPersonality(profile, personalityText);
  const clampedIntensity = clamp(intensity, 0.1, 2.0);
  const isFear = kind in FEAR_KINDS;
  const fearScale = 0.5 + (100 - courage) / 100;
  const sensScale = 0.75 + personality.sensitivity * 0.5;
  const warmScale = 0.8 + personality.warmth * 0.4;
  const scale = isFear
    ? fearScale * clampedIntensity
    : (NEGATIVE_OR_STRESS_KINDS.has(kind) ? sensScale : warmScale * (0.85 + personality.sensitivity * 0.3)) * clampedIntensity;

  const next = { ...hormones };
  (Object.keys(deltas) as Array<keyof PocketHormones>).forEach(key => {
    const raw = deltas[key];
    if (typeof raw !== "number") return;
    next[key] = round1(clamp(next[key] + raw * scale, 0, 100));
  });
  return next;
}

export function applyEmotionEventsToHormones(
  hormones: PocketHormones,
  events: ReadonlyArray<{ kind: PocketEmotionEventKind; intensity?: number }>,
  profile?: PocketEmotionProfile,
  personalityText?: string,
): PocketHormones {
  let current = { ...hormones };
  for (const event of events) {
    current = applyEmotionEventToHormones(current, event.kind, event.intensity ?? 1.0, profile, personalityText);
  }
  return current;
}

function applyBoundedDelta(cur: number, rawDelta: number, maxStep: number): number {
  const delta = clamp(rawDelta, -maxStep, maxStep);
  let factor = 1;
  if (delta > 0 && cur > 70) factor = Math.max(0.25, (100 - cur) / 30);
  else if (delta < 0 && cur < 30) factor = Math.max(0.25, cur / 30);
  return round1(clamp(cur + delta * factor, 0, 100));
}

export function applyHormonesToEmotionState(
  state: PocketEmotionState,
  hormones: PocketHormones,
  previousHormones?: PocketHormones,
): PocketEmotionState {
  const base = previousHormones || POCKET_HORMONE_REST;
  const scale = previousHormones ? 1.0 : 0.45;
  const d = {} as PocketHormones;
  let moved = false;
  (Object.keys(POCKET_HORMONE_REST) as Array<keyof PocketHormones>).forEach(key => {
    const diff = (hormones[key] - base[key]) * scale;
    d[key] = diff;
    if (Math.abs(diff) >= 0.05) moved = true;
  });
  if (!moved) return state;

  const relation: PocketEmotionRelation = {
    affection: applyBoundedDelta(
      state.relation.affection,
      d.oxytocin * 0.22 + d.dopamine * 0.14 + d.serotonin * 0.10 - d.cortisol * 0.16,
      8,
    ),
    trust: applyBoundedDelta(
      state.relation.trust,
      d.oxytocin * 0.20 + d.serotonin * 0.18 - d.cortisol * 0.20,
      8,
    ),
    security: applyBoundedDelta(
      state.relation.security,
      d.serotonin * 0.24 + d.gaba * 0.16 + d.oxytocin * 0.10 - d.cortisol * 0.24,
      8,
    ),
    dependence: applyBoundedDelta(
      state.relation.dependence,
      d.oxytocin * 0.22 + d.dopamine * 0.10 + d.sexHormones * 0.08 - d.cortisol * 0.10,
      8,
    ),
    rapport: applyBoundedDelta(
      state.relation.rapport,
      d.oxytocin * 0.16 + d.endorphins * 0.14 + d.serotonin * 0.12 + d.gaba * 0.08 - d.cortisol * 0.14,
      8,
    ),
  };

  const body: PocketEmotionBody = {
    stamina: applyBoundedDelta(
      state.body.stamina,
      d.thyroid * 0.35 + d.endorphins * 0.20 + d.dopamine * 0.12 - d.cortisol * 0.18,
      10,
    ),
    sleepiness: applyBoundedDelta(
      state.body.sleepiness,
      -d.norepinephrine * 0.28 - d.thyroid * 0.30 - d.dopamine * 0.15 + d.gaba * 0.12,
      12,
    ),
    hunger: state.body.hunger,
    health: applyBoundedDelta(
      state.body.health,
      d.endorphins * 0.06 + d.gaba * 0.04 - d.cortisol * 0.08 + (hormones.cortisol > 70 && d.cortisol > 0 ? -0.5 : 0),
      3,
    ),
  };

  return { ...state, body, relation };
}

function nameOfEmotion(
  v: number,
  a: number,
  hormones: PocketHormones,
  body: PocketEmotionBody,
  relation: PocketEmotionRelation,
): string {
  const { cortisol: cor, oxytocin: oxy, endorphins: end, sexHormones: sex, gaba } = hormones;
  const sec = relation.security;

  if (cor > 58 && a > 72) return "炸毛";
  if (cor > 42 && v < 45) return a < 65 ? "委屈" : "生气";
  if (oxy > 75 && sec < 62 && v < 48) return "有点吃醋";
  if (oxy > 82 && v > 52) return sex > 70 ? "心跳加速" : "想黏你";
  if (v < 24 && a < 42 && oxy < 52) return "冷淡";
  if (v < 20) return a < 55 ? "失落" : "难受";
  if (end > 62 && v > 55) return "心软";
  if (oxy > 68 && v > 54) return "想你";
  if (v > 86) return "特别开心";
  if (body.sleepiness > 80 && v > 25 && a < 55) return "困到走神";
  if (v > 72) return "很开心";
  if (v > 58) return "开心";
  if (cor > 38 && v < 56) return "有点不高兴";
  if (v > 46) return "有点高兴";
  if (a > 70) return "紧张";
  if (a < 36 && gaba > 58 && v >= 40) return "安静";
  if (a < 35 && v >= 38) return "安静";
  return "平常";
}

function maskEmotion(inner: string, valence: number, personality: PocketEmotionPersonality, relation: PocketEmotionRelation): string {
  const st = personality.stubbornness;
  if (st < 0.45) return inner;
  const soft = 1.0 - (relation.security - 50) / 200;
  const hard = st * soft;

  if (inner === "委屈") return hard > 0.45 ? "别扭" : hard > 0.40 ? "没什么" : inner;
  if (inner === "失落" || inner === "生气") return hard > 0.45 ? "别扭" : inner;
  if (inner === "难受") return hard > 0.50 ? "不太舒服" : hard > 0.45 ? "别扭" : inner;
  if (inner === "炸毛") return hard > 0.50 ? "凶巴巴" : inner;
  if (inner === "有点吃醋") return hard > 0.45 ? "哼" : inner;
  if (inner === "有点不高兴") return hard > 0.45 ? "还行吧" : inner;
  if (inner === "想黏你" || inner === "心跳加速") return hard > 0.50 ? "才没有" : inner;
  if (inner === "冷淡") return hard > 0.50 ? "不想说话" : inner;
  if (inner === "怕" || inner === "有点怕") return hard > 0.45 ? "才没有怕" : inner;
  if (inner === "心软") return hard > 0.55 ? "嘴硬心软" : inner;
  if (inner === "想你" || inner === "开心" || inner === "有点高兴") {
    return valence > 68 ? inner : hard > 0.58 ? "还行" : inner;
  }
  return inner;
}

function moodTone(valence: number, arousal: number, cortisol: number): "warm" | "calm" | "tense" | "low" {
  if (cortisol >= 45 || (arousal >= 68 && valence < 52)) return "tense";
  if (valence >= 56) return "warm";
  if (valence < 38) return "low";
  return "calm";
}

// Timed messages follow the user's interval. Story jumps keep the character's natural gap.
export function pocketIdleTiming(minutes = 15) {
  const intervalMin = Math.max(1, minutes);
  const byMood = (base: number) => ({ warm: base, calm: base * 1.5, low: base * 2, tense: base * 2 });
  return { intervalMin, gaps: { 1: byMood(intervalMin * 2), 2: byMood(intervalMin) } };
}

function computeInfluences(
  hormones: PocketHormones,
  body: PocketEmotionBody,
  relation: PocketEmotionRelation,
  fear: PocketEmotionFear | undefined,
  cycle: PocketEmotionCycle,
): string[] {
  const out: string[] = [];
  if (hormones.norepinephrine >= 62) out.push(`去甲肾上腺素 ${Math.round(hormones.norepinephrine)}：神经紧绷、警觉度高，说话会更有锋芒。`);
  if (hormones.cortisol >= 45) out.push(`皮质醇 ${Math.round(hormones.cortisol)}：压力偏高，容易往坏处想或敏感防备。`);
  if (hormones.dopamine >= 65) out.push(`多巴胺 ${Math.round(hormones.dopamine)}：期待感强烈，兴致高、容易被带动。`);
  if (hormones.oxytocin >= 65) out.push(`催产素 ${Math.round(hormones.oxytocin)}：依恋感强，很想靠近或黏着对方。`);
  if (hormones.gaba <= 35) out.push(`GABA ${Math.round(hormones.gaba)}：难以真正放松，内心还悬着。`);
  if (hormones.sexHormones >= 70) out.push(`性激素 ${Math.round(hormones.sexHormones)}：自信果断或亲密吸引力明显增强。`);
  if (hormones.thyroid <= 32) out.push(`甲状腺素 ${Math.round(hormones.thyroid)}：精力偏低，反应偏慢、容易倦怠。`);
  if (body.sleepiness >= 62) out.push(`困倦 ${Math.round(body.sleepiness)}：有点犯困，回话可能变短或放慢。`);
  if (body.hunger >= 62) out.push(`饥饿 ${Math.round(body.hunger)}：有点饿，耐心下降。`);
  if (body.health <= 78) out.push(`健康 ${Math.round(body.health)}：状态有点透支，精力偏弱。`);
  if (relation.security <= 52) out.push(`安全感 ${Math.round(relation.security)}：容易患得患失，在意对方是否认真回应。`);
  if (fear && fear.value >= FEAR_SHOW) out.push(`余悸未消（${fear.why} ${Math.round(fear.value)}）：心里发毛，嘴上未必承认。`);
  if (cycle.stage === "经期" || cycle.stage === "经前") out.push(`生理周期（${cycle.stage}）：情绪起伏更敏感，需要多一点体贴。`);
  if (!out.length) out.push("各项激素与状态都处在平稳区间。");
  return out.slice(0, 4);
}

export function computePocketEmotionSnapshot(
  hormones: PocketHormones,
  emotionState?: PocketEmotionState,
  profile?: PocketEmotionProfile,
  nowIso = new Date().toISOString(),
  personalityText?: string,
  hormonesUpdatedAt?: string,
): PocketEmotionSnapshot {
  const resolved = effectivePocketPersonality(profile, personalityText);
  const { personality, zodiac, courage, sleepTime, wakeTime, proactiveLevel } = resolved;
  const baseState = emotionState ? decayEmotionState(emotionState, nowIso, sleepTime) : createDefaultEmotionState(nowIso, sleepTime);
  const zodiacMood = zodiac ? POCKET_ZODIAC_MOOD[zodiac] : undefined;
  const cycle = computeCycleInfo(profile?.cycleEnabled === false ? undefined : profile?.cycleStart, nowIso);
  const nowDate = new Date(Number.isFinite(Date.parse(nowIso)) ? nowIso : Date.now());
  const bioHour = biologicalHour(nowDate, sleepTime);
  const mel = melatoninTarget(bioHour);

  const refTimestamp = hormonesUpdatedAt || emotionState?.updatedAt;
  const refMs = refTimestamp ? Date.parse(refTimestamp) : NaN;
  const nowMs = Date.parse(nowIso);
  const elapsedMinutes = Number.isFinite(refMs) && Number.isFinite(nowMs) ? Math.max(0, Math.round((nowMs - refMs) / 60000)) : 0;
  const h = elapsedMinutes > 1 ? computeDecayedHormoneHint(hormones, elapsedMinutes, personality.resilience) : { ...hormones };

  // Map 9 hormones + body + cycle + zodiac -> 3D emotion (Valence / Arousal / Control)
  let raw =
    (h.dopamine - POCKET_HORMONE_REST.dopamine) * 0.75
    + (h.oxytocin - POCKET_HORMONE_REST.oxytocin) * 0.45
    + (h.serotonin - POCKET_HORMONE_REST.serotonin) * 0.80
    + (h.endorphins - POCKET_HORMONE_REST.endorphins) * 0.45
    + (h.gaba - POCKET_HORMONE_REST.gaba) * 0.25
    + (h.sexHormones - POCKET_HORMONE_REST.sexHormones) * 0.15
    + (h.thyroid - POCKET_HORMONE_REST.thyroid) * 0.12
    - (h.cortisol - POCKET_HORMONE_REST.cortisol) * 0.65
    - Math.max(0, baseState.body.sleepiness - 55) * 0.25
    + (baseState.relation.affection - POCKET_RELATION_REST.affection) * 0.15
    + (baseState.relation.security - POCKET_RELATION_REST.security) * 0.12
    + (baseState.relation.rapport - POCKET_RELATION_REST.rapport) * 0.08;

  const est = cycle.estrogen / 100;
  const pro = cycle.progesterone / 100;
  if (cycle.day > 0) {
    raw += (est - 0.52) * 14 - Math.max(0, pro - 0.55) * 16;
    if (cycle.stage === "经期") raw -= 4;
    else if (cycle.stage === "排卵前后") raw += 3;
  }

  const shifted = raw * 1.05 + (personality.optimism - 0.5) * 28 + (zodiacMood?.bias ?? 0) + (baseState.body.health - 88) * 0.2;
  const fearVal = baseState.fear?.value ?? 0;
  const valence = round1(clamp(50 + 45 * Math.tanh(shifted / 42) - fearVal * 0.30, 0, 100));

  const arousal = round1(clamp(
    24
    + (h.norepinephrine - POCKET_HORMONE_REST.norepinephrine) * 0.85
    + (h.cortisol - POCKET_HORMONE_REST.cortisol) * 0.35
    + (h.thyroid - POCKET_HORMONE_REST.thyroid) * 0.30
    + (h.sexHormones - POCKET_HORMONE_REST.sexHormones) * 0.18
    - (h.gaba - POCKET_HORMONE_REST.gaba) * 0.35
    - (mel - 25) * 0.22
    + fearVal * 0.35
    + (cycle.day > 0 ? (est - 0.5) * 6 + Math.max(0, pro - 0.6) * 5 : 0),
    0,
    100,
  ));

  const control = round1(clamp(
    45
    + (h.oxytocin - POCKET_HORMONE_REST.oxytocin) * 0.35
    + (h.serotonin - POCKET_HORMONE_REST.serotonin) * 0.45
    + (h.gaba - POCKET_HORMONE_REST.gaba) * 0.35
    + (h.sexHormones - POCKET_HORMONE_REST.sexHormones) * 0.20
    - (h.cortisol - POCKET_HORMONE_REST.cortisol) * 0.55
    - Math.max(0, h.norepinephrine - 35) * 0.30
    - Math.max(0, baseState.body.sleepiness - 60) * 0.20
    + (baseState.relation.security - POCKET_RELATION_REST.security) * 0.18
    + (baseState.relation.trust - POCKET_RELATION_REST.trust) * 0.12
    + (personality.resilience - 0.5) * 28,
    0,
    100,
  ));

  let candidate = nameOfEmotion(valence, arousal, h, baseState.body, baseState.relation);
  if (cycle.stage === "经前" && valence < 56 && (candidate === "有点高兴" || candidate === "平常" || candidate === "安静" || candidate === "开心")) {
    candidate = valence > 42 ? "有点不高兴" : "委屈";
  } else if (cycle.stage === "经期" && valence < 50 && (candidate === "有点高兴" || candidate === "平常" || candidate === "安静")) {
    candidate = valence < 38 ? "难受" : "有点不高兴";
  }
  if (fearVal >= 45) candidate = "怕";
  else if (fearVal >= 22 && (candidate === "开心" || candidate === "有点高兴" || candidate === "平常" || candidate === "想你" || candidate === "安静")) {
    candidate = "有点怕";
  }

  // Hysteresis: avoid jittering label on tiny oscillations within 20s
  const lastAtMs = baseState.lastAt ? Date.parse(baseState.lastAt) : 0;
  const withinWindow = Number.isFinite(lastAtMs) && Number.isFinite(nowMs) && nowMs >= lastAtMs && (nowMs - lastAtMs) < 20000;
  const inner = baseState.lastInner && candidate !== baseState.lastInner
    && baseState.lastValence !== undefined && Math.abs(valence - baseState.lastValence) < 8
    && arousal > 18 && withinWindow
    ? baseState.lastInner
    : candidate;

  const outer = maskEmotion(inner, valence, personality, baseState.relation);
  const intensity = round2(clamp(Math.abs(valence - 50) / 50 * 0.65 + arousal / 100 * 0.35, 0, 1));

  const signedValence = (valence - 50) * 2;
  const delay = round2(clamp(1.0 - (signedValence / 100) * 0.30 + (Math.max(0, -signedValence) / 100) * 0.60 + Math.max(0, baseState.body.sleepiness - 60) / 100 * 0.7, 0.5, 2.5));
  const speed = round2(clamp(1 / delay, 0.45, 1.6));
  const verbosity = round2(clamp(0.7 + (arousal / 100) * 0.45 + (signedValence / 100) * 0.30 - Math.max(0, baseState.body.sleepiness - 60) / 100 * 0.45, 0.3, 1.8));
  const urge = round2(clamp(0.45 + Math.abs(signedValence) / 100 * 0.45 + (arousal / 100) * 0.30 + (baseState.relation.dependence - 50) / 100 * 0.45 + (fearVal > 0 ? fearVal / 100 * 0.30 : 0), 0.2, 1.6));
  const cling = round2(clamp(0.35 + (h.oxytocin / 100) * 0.75 + (baseState.relation.affection - 50) / 100 * 0.30 + (fearVal > 0 ? fearVal / 100 * 0.25 : 0), 0.2, 1.5));

  const night = isRoutineNight(nowDate, sleepTime, wakeTime);
  let cap = proactiveLevel === 0 ? 0 : (valence >= 65 ? 5 : valence < 35 ? 1 : 3);
  if (proactiveLevel === 2 && cap > 0) cap += 2;
  if (cap > 0 && (inner === "想黏你" || inner === "心软" || h.oxytocin > 85)) cap += 1;
  if (cap > 0 && (inner === "冷淡" || inner === "炸毛" || inner === "难受")) cap = Math.max(0, cap - 1);
  if (cap > 0 && (cycle.stage === "经期" || cycle.stage === "经前")) cap = Math.max(1, cap - 1);
  if (cap > 0 && baseState.body.sleepiness > 70) cap = Math.max(1, cap - 1);
  let gapMin = proactiveLevel === 0 ? 0 : Math.round(clamp(150 / Math.max(0.35, urge * cling), 20, 240));
  if (inner === "想黏你" || inner === "心软") gapMin = Math.max(20, Math.round(gapMin * 0.6));
  if (inner === "冷淡" || inner === "炸毛" || inner === "难受") gapMin = Math.max(120, Math.round(gapMin * 1.4));

  const proactive: PocketEmotionProactive = {
    cap: night ? 0 : cap,
    gapMin,
    level: proactiveLevel,
    night,
    note: proactiveLevel === 0
      ? "被动守候，等你先开口"
      : night
        ? "作息入夜，不主动打扰"
        : valence >= 65
          ? "心情明朗，更想主动分享"
          : valence < 35
            ? "情绪偏低，倾向沉默回避"
            : "节奏平稳",
  };

  return {
    valence,
    arousal,
    control,
    intensity,
    inner,
    outer,
    masked: outer !== inner,
    tone: moodTone(valence, arousal, h.cortisol),
    hormones: { ...hormones },
    effectiveHormones: h,
    elapsedMinutes,
    body: baseState.body,
    relation: baseState.relation,
    ...(baseState.fear ? { fear: baseState.fear } : {}),
    cycle,
    outbound: { delay, speed, verbosity, urge, cling },
    proactive,
    influences: computeInfluences(h, baseState.body, baseState.relation, baseState.fear, cycle),
    events: baseState.events.slice(-8),
    curve: baseState.curve,
    personality,
    courage,
    routine: { sleepTime, wakeTime },
    ...(zodiac ? { zodiac, zodiacNote: zodiacMood?.note } : {}),
  };
}

export function finalizePocketEmotionTurn(
  previousState: PocketEmotionState | undefined,
  hormones: PocketHormones,
  options: {
    nowIso?: string;
    profile?: PocketEmotionProfile;
    personalityText?: string;
    incomingTexts?: string[];
    previousHormones?: PocketHormones;
    explicitEvents?: Array<{ kind: PocketEmotionEventKind; intensity?: number; why?: string }>;
    relationDelta?: Partial<PocketEmotionRelation>;
    bodyDelta?: Partial<PocketEmotionBody>;
    multiEventFromTexts?: boolean;
  } = {},
): PocketEmotionState {
  const nowIso = options.nowIso && Number.isFinite(Date.parse(options.nowIso)) ? options.nowIso : new Date().toISOString();
  const { sleepTime, personality } = effectivePocketPersonality(options.profile, options.personalityText);
  const prevMs = previousState?.updatedAt ? Date.parse(previousState.updatedAt) : NaN;
  const nowMs = Date.parse(nowIso);
  const gapHours = Number.isFinite(prevMs) && Number.isFinite(nowMs) ? (nowMs - prevMs) / 3600000 : 0;

  let next = previousState ? decayEmotionState(previousState, nowIso, sleepTime) : createDefaultEmotionState(nowIso, sleepTime);
  const beforeRelation = { ...next.relation };
  const matchedKinds = new Set<PocketEmotionEventKind>();

  // Long silence > 18h naturally nudges sensitive characters slightly before new messages apply
  if (gapHours >= 18 && personality.sensitivity >= 0.5) {
    matchedKinds.add("ignore");
    next = applyPocketEmotionEvent(next, "ignore", round2(clamp(gapHours / 36, 0.35, 0.85)), "久未联系", nowIso, options.profile, options.personalityText);
  }

  for (const text of options.incomingTexts || []) {
    const hits = options.multiEventFromTexts
      ? classifyPocketEmotionEvents(text, 3)
      : (() => {
        const hit = classifyPocketEmotionEvent(text);
        return hit ? [hit] : [];
      })();
    for (const hit of hits) {
      matchedKinds.add(hit.kind);
      next = applyPocketEmotionEvent(next, hit.kind, hit.intensity, hit.why, nowIso, options.profile, options.personalityText);
    }
  }

  for (const event of options.explicitEvents || []) {
    if (matchedKinds.has(event.kind)) continue;
    matchedKinds.add(event.kind);
    next = applyPocketEmotionEvent(next, event.kind, event.intensity ?? 1.0, event.why || "", nowIso, options.profile, options.personalityText);
  }

  next = applyHormonesToEmotionState(next, hormones, options.previousHormones);

  if (options.relationDelta) {
    const relation = { ...next.relation };
    for (const key of ["affection", "trust", "dependence", "security", "rapport"] as const) {
      const raw = options.relationDelta[key];
      if (typeof raw === "number" && Number.isFinite(raw)) {
        relation[key] = round1(clamp(relation[key] + clamp(raw, -6, 6), 0, 100));
      }
    }
    next = { ...next, relation };
  }

  // Cap combined per-turn relation change (events + hormone coupling + explicit delta) to ±10.
  const cappedRelation: PocketEmotionRelation = {
    affection: round1(clamp(beforeRelation.affection + clamp(next.relation.affection - beforeRelation.affection, -10, 10), 0, 100)),
    trust: round1(clamp(beforeRelation.trust + clamp(next.relation.trust - beforeRelation.trust, -10, 10), 0, 100)),
    dependence: round1(clamp(beforeRelation.dependence + clamp(next.relation.dependence - beforeRelation.dependence, -10, 10), 0, 100)),
    security: round1(clamp(beforeRelation.security + clamp(next.relation.security - beforeRelation.security, -10, 10), 0, 100)),
    rapport: round1(clamp(beforeRelation.rapport + clamp(next.relation.rapport - beforeRelation.rapport, -10, 10), 0, 100)),
  };
  next = { ...next, relation: cappedRelation };

  if (options.bodyDelta) {
    const body = { ...next.body };
    for (const key of ["stamina", "sleepiness", "hunger"] as const) {
      const raw = options.bodyDelta[key];
      if (typeof raw === "number" && Number.isFinite(raw)) {
        body[key] = round1(clamp(body[key] + clamp(raw, -25, 25), 0, 100));
      }
    }
    if (typeof options.bodyDelta.health === "number" && Number.isFinite(options.bodyDelta.health)) {
      body.health = round1(clamp(body.health + clamp(options.bodyDelta.health, -8, 8), 0, 100));
    }
    next = { ...next, body };
  }

  const snapshot = computePocketEmotionSnapshot(hormones, next, options.profile, nowIso, options.personalityText, nowIso);
  const point: PocketEmotionCurvePoint = {
    at: nowIso,
    valence: snapshot.valence,
    arousal: snapshot.arousal,
    inner: snapshot.inner,
    outer: snapshot.outer,
  };
  const curve = [...next.curve];
  if (curve.length && curve[curve.length - 1].at === nowIso) curve[curve.length - 1] = point;
  else curve.push(point);

  return {
    body: snapshot.body,
    relation: snapshot.relation,
    ...(snapshot.fear ? { fear: snapshot.fear } : {}),
    events: next.events.slice(-MAX_EVENTS),
    curve: curve.slice(-MAX_CURVE),
    lastInner: snapshot.inner,
    lastValence: snapshot.valence,
    lastAt: nowIso,
    updatedAt: nowIso,
  };
}

export function formatPocketEmotionPromptContext(snapshot: PocketEmotionSnapshot): string {
  const moodLine = snapshot.masked
    ? `外显表情「${snapshot.outer}」，内心真实情绪「${snapshot.inner}」（存在嘴硬/掩饰倾向）`
    : `当前情绪「${snapshot.outer}」`;
  const dims = `愉悦度 ${snapshot.valence}/100，唤醒度 ${snapshot.arousal}/100，掌控感 ${snapshot.control}/100，强度 ${Math.round(snapshot.intensity * 100)}%`;
  const bodyLine = `身体节律：体力 ${snapshot.body.stamina}、困倦 ${snapshot.body.sleepiness}、饥饿 ${snapshot.body.hunger}、健康 ${snapshot.body.health}（作息 ${snapshot.routine.sleepTime}~${snapshot.routine.wakeTime}）`;
  const relLine = `关系底色：好感 ${snapshot.relation.affection}、信任 ${snapshot.relation.trust}、安全感 ${snapshot.relation.security}、依赖 ${snapshot.relation.dependence}、默契 ${snapshot.relation.rapport}`;
  const styleHints: string[] = [
    `回速 ×${snapshot.outbound.speed}`,
    `话量 ×${snapshot.outbound.verbosity}`,
    `黏人 ×${snapshot.outbound.cling}`,
  ];
  if (snapshot.valence < 35) styleHints.push("情绪偏低，句子宜短、少用感叹号");
  else if (snapshot.arousal > 75) styleHints.push("唤醒较高，语气更急促真切");
  if (snapshot.cycle.stage) styleHints.push(`生理周期第 ${snapshot.cycle.day} 天（${snapshot.cycle.stage}）`);
  if (snapshot.fear) styleHints.push(`临时惊惧：${snapshot.fear.why}(${Math.round(snapshot.fear.value)})`);
  const recentEvents = snapshot.events.slice(-3).map(e => `${POCKET_EMOTION_EVENT_LABELS[e.kind]}${e.why ? `(${e.why})` : ""}`).join("、");
  const decayLine = snapshot.elapsedMinutes >= 10
    ? `生理代谢参考（距上次记录已过 ${snapshot.elapsedMinutes} 分钟，激素按半衰期自然回落参考值）：${JSON.stringify(snapshot.effectiveHormones)}`
    : "";

  const linkageHints: string[] = [];
  if (snapshot.body.sleepiness >= 68) linkageHints.push("犯困可适当压低甲状腺素与去甲肾上腺素");
  if (snapshot.body.stamina <= 38) linkageHints.push("体力偏低可降低活力倾向");
  if (snapshot.body.hunger >= 62) linkageHints.push("饥饿易使皮质醇略升、血清素略降");
  if (snapshot.fear) linkageHints.push(`受惊余悸(${snapshot.fear.why})倾向拉高去甲肾上腺素与皮质醇`);
  if (snapshot.cycle.stage === "经期" || snapshot.cycle.stage === "经前") linkageHints.push(`${snapshot.cycle.stage}情绪敏感，皮质醇更易波动`);
  if (snapshot.relation.security <= 48) linkageHints.push("安全感偏低，面对冷淡或不确定时更易不安");
  if (snapshot.relation.affection >= 78) linkageHints.push("好感深厚，正向回应时更易带动催产素与血清素");
  const linkageLine = linkageHints.length ? `情绪与激素联动参考：${linkageHints.join("；")}` : "";

  return [
    moodLine,
    dims,
    bodyLine,
    relLine,
    `表达节奏：${styleHints.join("；")}；主动意愿：${snapshot.proactive.note}`,
    ...(recentEvents ? [`近期情绪触因：${recentEvents}`] : []),
    ...(linkageLine ? [linkageLine] : []),
    ...(decayLine ? [decayLine] : []),
    `主导驱动：${snapshot.influences.join(" ")}`,
  ].join("\n");
}

export function normalizePocketEmotionProfile(value: unknown): PocketEmotionProfile | undefined {
  if (!isRecord(value)) return undefined;
  const personality: Partial<PocketEmotionPersonality> = {};
  if (isRecord(value.personality)) {
    for (const { key } of POCKET_EMOTION_AXES) {
      const v = value.personality[key];
      if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1) personality[key] = round2(v);
    }
  }
  const zodiac = typeof value.zodiac === "string" && (POCKET_ZODIACS as readonly string[]).includes(value.zodiac)
    ? value.zodiac as PocketZodiac
    : undefined;
  const cycleEnabled = typeof value.cycleEnabled === "boolean" ? value.cycleEnabled : undefined;
  const cycleStart = normalizePocketCycleStart(value.cycleStart);
  const courage = typeof value.courage === "number" && Number.isFinite(value.courage) && value.courage >= 0 && value.courage <= 100
    ? Math.round(value.courage)
    : undefined;
  const sleepTime = typeof value.sleepTime === "string" && TIME_RE.test(value.sleepTime.trim())
    ? value.sleepTime.trim()
    : undefined;
  const wakeTime = typeof value.wakeTime === "string" && TIME_RE.test(value.wakeTime.trim())
    ? value.wakeTime.trim()
    : undefined;
  const proactiveLevel = value.proactiveLevel === 0 || value.proactiveLevel === 1 || value.proactiveLevel === 2
    ? value.proactiveLevel
    : undefined;

  if (!Object.keys(personality).length && !zodiac && !cycleStart && cycleEnabled === undefined && courage === undefined && !sleepTime && !wakeTime && proactiveLevel === undefined) {
    return undefined;
  }
  return {
    ...(Object.keys(personality).length ? { personality } : {}),
    ...(zodiac ? { zodiac } : {}),
    ...(cycleEnabled !== undefined ? { cycleEnabled } : {}),
    ...(cycleStart ? { cycleStart } : {}),
    ...(courage !== undefined ? { courage } : {}),
    ...(sleepTime ? { sleepTime } : {}),
    ...(wakeTime ? { wakeTime } : {}),
    ...(proactiveLevel !== undefined ? { proactiveLevel } : {}),
  };
}

export function effectiveEmotionProfileForGender(
  profile: PocketEmotionProfile | undefined,
  gender?: "female" | "male",
): PocketEmotionProfile | undefined {
  if (!profile || gender !== "male") return profile;
  if (profile.cycleEnabled === undefined && profile.cycleStart === undefined) return profile;
  const { cycleEnabled: _cycleEnabled, cycleStart: _cycleStart, ...rest } = profile;
  return Object.keys(rest).length ? rest : undefined;
}

export function normalizePocketEmotionState(value: unknown): PocketEmotionState | undefined {
  if (!isRecord(value) || !isRecord(value.body) || !isRecord(value.relation)) return undefined;
  const num = (obj: Record<string, unknown>, key: string, fallback: number) => {
    const v = obj[key];
    return typeof v === "number" && Number.isFinite(v) ? round1(clamp(v, 0, 100)) : fallback;
  };
  const body: PocketEmotionBody = {
    stamina: num(value.body, "stamina", POCKET_BODY_REST.stamina),
    sleepiness: num(value.body, "sleepiness", POCKET_BODY_REST.sleepiness),
    hunger: num(value.body, "hunger", POCKET_BODY_REST.hunger),
    health: num(value.body, "health", POCKET_BODY_REST.health),
  };
  const relation: PocketEmotionRelation = {
    affection: num(value.relation, "affection", POCKET_RELATION_REST.affection),
    trust: num(value.relation, "trust", POCKET_RELATION_REST.trust),
    dependence: num(value.relation, "dependence", POCKET_RELATION_REST.dependence),
    security: num(value.relation, "security", POCKET_RELATION_REST.security),
    rapport: num(value.relation, "rapport", POCKET_RELATION_REST.rapport),
  };
  const fear = isRecord(value.fear) && typeof value.fear.value === "number" && Number.isFinite(value.fear.value) && value.fear.value >= FEAR_SHOW
    && typeof value.fear.why === "string" && value.fear.why.trim() && typeof value.fear.at === "string"
    ? { value: round1(clamp(value.fear.value, 0, 100)), why: value.fear.why.trim().slice(0, 40), at: value.fear.at }
    : undefined;
  const events: PocketEmotionEvent[] = (Array.isArray(value.events) ? value.events : []).flatMap(item => {
    if (!isRecord(item) || typeof item.at !== "string" || typeof item.kind !== "string" || !(item.kind in POCKET_EMOTION_EVENT_LABELS)) return [];
    const intensity = typeof item.intensity === "number" && Number.isFinite(item.intensity) ? round2(clamp(item.intensity, 0.1, 2.0)) : 1;
    const why = typeof item.why === "string" && item.why.trim() ? item.why.trim().slice(0, 40) : undefined;
    return [{ at: item.at, kind: item.kind as PocketEmotionEventKind, intensity, ...(why ? { why } : {}) }];
  }).slice(-MAX_EVENTS);
  const curve: PocketEmotionCurvePoint[] = (Array.isArray(value.curve) ? value.curve : []).flatMap(item => {
    if (!isRecord(item) || typeof item.at !== "string" || typeof item.valence !== "number" || typeof item.arousal !== "number"
      || typeof item.inner !== "string" || typeof item.outer !== "string") return [];
    return [{ at: item.at, valence: round1(clamp(item.valence, 0, 100)), arousal: round1(clamp(item.arousal, 0, 100)), inner: item.inner.slice(0, 20), outer: item.outer.slice(0, 20) }];
  }).slice(-MAX_CURVE);

  return {
    body,
    relation,
    ...(fear ? { fear } : {}),
    events,
    curve,
    ...(typeof value.lastInner === "string" && value.lastInner ? { lastInner: value.lastInner.slice(0, 20) } : {}),
    ...(typeof value.lastValence === "number" && Number.isFinite(value.lastValence) ? { lastValence: round1(clamp(value.lastValence, 0, 100)) } : {}),
    ...(typeof value.lastAt === "string" && value.lastAt ? { lastAt: value.lastAt } : {}),
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : "",
  };
}
