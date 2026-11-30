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
  白羊座: { warmth: 0.15, resilience: 0.05, stubbornness: -0.05 },
  金牛座: { resilience: 0.12, openness: -0.08, stubbornness: 0.10 },
  双子座: { openness: 0.15, warmth: 0.10, sensitivity: -0.05 },
  巨蟹座: { sensitivity: 0.15, warmth: 0.08, resilience: -0.05 },
  狮子座: { warmth: 0.12, optimism: 0.10, stubbornness: 0.08 },
  处女座: { sensitivity: 0.08, resilience: 0.08, openness: -0.05 },
  天秤座: { warmth: 0.08, openness: 0.08, stubbornness: -0.08 },
  天蝎座: { sensitivity: 0.12, stubbornness: 0.12, resilience: 0.05 },
  射手座: { optimism: 0.15, openness: 0.12, resilience: -0.05 },
  摩羯座: { resilience: 0.15, warmth: -0.05, optimism: -0.05 },
  水瓶座: { openness: 0.15, sensitivity: -0.08, stubbornness: 0.05 },
  双鱼座: { sensitivity: 0.15, openness: 0.08, optimism: -0.05 },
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
  cycleStart?: string; // YYYY-MM-DD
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

export const POCKET_EMOTION_EVENT_GROUPS: ReadonlyArray<{ title: string; kinds: readonly PocketEmotionEventKind[] }> = [
  { title: "升温亲昵", kinds: ["praise", "hug", "miss", "tease", "worry", "comfort", "proud"] },
  { title: "日常作息", kinds: ["eat", "rest", "goodnight", "late_night"] },
  { title: "波动试探", kinds: ["ignore", "cold", "thunder", "horror", "night_walk", "scare"] },
];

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

// 17-kind stimulus matrix mapped directly onto the 9 Pocket Phone hormones.
export const POCKET_EVENT_HORMONE_DELTAS: Record<PocketEmotionEventKind, Partial<PocketHormones>> = {
  praise: { dopamine: 24, oxytocin: 14, serotonin: 8, cortisol: -8, sexHormones: 4 },
  hug: { oxytocin: 24, endorphins: 14, gaba: 12, sexHormones: 8, cortisol: -14 },
  miss: { oxytocin: 22, dopamine: 12, norepinephrine: 6 },
  tease: { dopamine: 14, norepinephrine: 16, endorphins: 8, serotonin: 4 },
  worry: { oxytocin: 16, serotonin: 10, gaba: 8, cortisol: -10 },
  comfort: { oxytocin: 24, endorphins: 14, serotonin: 12, gaba: 16, cortisol: -20, norepinephrine: -12 },
  proud: { dopamine: 28, serotonin: 12, sexHormones: 12, oxytocin: 8, thyroid: 8 },
  eat: { endorphins: 14, serotonin: 10, gaba: 8, cortisol: -6, thyroid: 6 },
  rest: { gaba: 18, serotonin: 8, cortisol: -16, norepinephrine: -12, thyroid: 4 },
  goodnight: { oxytocin: 16, gaba: 20, serotonin: 8, cortisol: -12, norepinephrine: -16, thyroid: -10 },
  late_night: { cortisol: 14, gaba: -12, thyroid: -14, serotonin: -6, endorphins: -8 },
  ignore: { cortisol: 22, oxytocin: -10, serotonin: -10, gaba: -10 },
  cold: { cortisol: 30, norepinephrine: 12, oxytocin: -14, serotonin: -12, gaba: -14 },
  thunder: { norepinephrine: 24, cortisol: 12, gaba: -14 },
  horror: { norepinephrine: 28, cortisol: 16, gaba: -16 },
  night_walk: { norepinephrine: 18, cortisol: 10, gaba: -10 },
  scare: { norepinephrine: 42, cortisol: 20, gaba: -22, serotonin: -8, endorphins: -6 },
};

const STIMULUS_MONOLOGUES: Record<PocketEmotionEventKind, string> = {
  praise: "突然被这么夸一句，嘴角有点压不住了。",
  hug: "靠得这么近，心一下子就软下来了。",
  miss: "听到这句想念，心里忽然有点发烫。",
  tease: "又故意逗我，真是拿他没办法。",
  worry: "被人惦记着的感觉，其实挺让人安心的。",
  comfort: "紧绷的那口气总算慢慢松下来了。",
  proud: "被肯定的这一刻，整个人都亮起来了。",
  eat: "吃饱喝足，连带着心情也跟着踏实了不少。",
  rest: "稍微歇了一会儿，精神缓过来了。",
  goodnight: "道过晚安了，眼皮也开始有点沉。",
  late_night: "这么晚还没睡，脑袋有点发木。",
  ignore: "半天没动静……心里难免有点空落落的。",
  cold: "这副冷冰冰的态度，真让人心里发堵。",
  thunder: "外面雷声那么响，手心都跟着攥紧了。",
  horror: "明明知道是假的，后背还是有点发凉。",
  night_walk: "周围静悄悄的，总忍不住往身后看。",
  scare: "吓我一跳！心跳到现在还没平复下来。",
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
const EVENT_SCALE = 0.62;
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

export function inferZodiacFromPersonality(personalityText?: string): PocketZodiac | undefined {
  if (!personalityText) return undefined;
  const direct = POCKET_ZODIACS.find(sign => personalityText.includes(sign));
  if (direct) return direct;
  const bday = /(?:生日|出生|诞辰)[^\d\n]{0,6}(?:\d{4}\s*[-/.年]\s*)?(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*[日号]?/.exec(personalityText);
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
  const proactiveLevel: PocketProactiveLevel | undefined = /黏人|粘人|话痨|爱分享/.test(text)
    ? 2
    : /高冷|寡言|被动|不主动/.test(text)
      ? 0
      : undefined;

  return {
    ...(zodiac ? { zodiac } : {}),
    deltas,
    ...(courage !== undefined ? { courage } : {}),
    ...(nightOwl ? { sleepTime: "02:00", wakeTime: "10:00" } : earlyBird ? { sleepTime: "22:30", wakeTime: "06:30" } : {}),
    ...(proactiveLevel !== undefined ? { proactiveLevel } : {}),
  };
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
      base[axis as PocketEmotionAxis] = clamp(base[axis as PocketEmotionAxis] + (delta || 0), 0, 1);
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
    courage: clamp(profile?.courage ?? inferred.courage ?? 45, 0, 100),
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
  if (!cycleStart || !/^\d{4}-\d{2}-\d{2}/.test(cycleStart)) {
    return { day: 0, stage: "", estrogen: 52, progesterone: 52 };
  }
  const startMs = Date.parse(`${cycleStart.slice(0, 10)}T00:00:00Z`);
  const nowDate = new Date(Number.isFinite(Date.parse(nowIso)) ? nowIso : Date.now());
  const nowDayMs = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate());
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
  if (kind === "praise" || kind === "hug" || kind === "comfort" || kind === "goodnight" || kind === "miss" || kind === "proud") {
    relation.affection = round1(clamp(relation.affection + 0.8 * effectiveIntensity * Math.max(0.15, (100 - relation.affection) / 25), 0, 100));
    relation.rapport = round1(clamp(relation.rapport + 0.6 * effectiveIntensity * Math.max(0.15, (100 - relation.rapport) / 25), 0, 100));
    if (kind === "hug" || kind === "miss") {
      relation.dependence = round1(clamp(relation.dependence + 0.6 * effectiveIntensity * Math.max(0.15, (100 - relation.dependence) / 25), 0, 100));
    }
  }
  if (kind === "cold" || kind === "ignore") {
    relation.security = round1(clamp(relation.security - 2.4 * effectiveIntensity, 0, 100));
    relation.trust = round1(clamp(relation.trust - 0.8 * effectiveIntensity, 0, 100));
  }
  if (kind === "comfort" || kind === "worry") {
    relation.trust = round1(clamp(relation.trust + 0.9 * effectiveIntensity * Math.max(0.15, (100 - relation.trust) / 25), 0, 100));
    relation.security = round1(clamp(relation.security + 1.0 * effectiveIntensity * Math.max(0.15, (100 - relation.security) / 25), 0, 100));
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

export function applyHormoneEventDelta(
  hormones: PocketHormones,
  kind: PocketEmotionEventKind,
  intensity: number,
  personality: PocketEmotionPersonality,
  habit = 1.0,
): PocketHormones {
  const next = { ...hormones };
  const deltas = POCKET_EVENT_HORMONE_DELTAS[kind];
  for (const [rawKey, dv] of Object.entries(deltas)) {
    if (typeof dv !== "number" || dv === 0) continue;
    const key = rawKey as keyof PocketHormones;
    let gain = 1.0;
    if (key === "cortisol" || key === "norepinephrine" || (key === "gaba" && dv < 0)) {
      gain = 0.65 + personality.sensitivity * 0.85;
    } else if (key === "oxytocin" || key === "dopamine" || key === "serotonin" || key === "endorphins") {
      gain = 0.7 + personality.warmth * 0.7;
    } else if (key === "sexHormones" || key === "thyroid") {
      gain = 0.75 + personality.openness * 0.55;
    }
    const cur = next[key];
    let d = dv * clamp(intensity, 0.1, 2.0) * gain * EVENT_SCALE * habit;
    // Soft saturation: slows down near 0 or 100
    d *= d > 0 ? (100 - cur) / ((100 - cur) + 22) : cur / (cur + 22);
    next[key] = round1(clamp(cur + d, 0, 100));
  }
  return next;
}

export function triggerPocketEmotionStimulus(
  current: { monologue?: string; hormones?: PocketHormones; emotion?: PocketEmotionState; updatedAt?: string } | undefined,
  kind: PocketEmotionEventKind,
  options: {
    intensity?: number;
    why?: string;
    nowIso?: string;
    profile?: PocketEmotionProfile;
    personalityText?: string;
  } = {},
): { monologue: string; hormones: PocketHormones; previousHormones?: PocketHormones; emotion: PocketEmotionState; updatedAt: string } {
  const nowIso = options.nowIso && Number.isFinite(Date.parse(options.nowIso)) ? options.nowIso : new Date().toISOString();
  const intensity = clamp(options.intensity ?? 1.0, 0.1, 2.0);
  const { personality, sleepTime } = effectivePocketPersonality(options.profile, options.personalityText);

  const prevMs = current?.updatedAt ? Date.parse(current.updatedAt) : NaN;
  const nowMs = Date.parse(nowIso);
  const elapsedMins = Number.isFinite(prevMs) && Number.isFinite(nowMs) ? Math.max(0, (nowMs - prevMs) / 60000) : 0;

  const baseHormones = current?.hormones
    ? computeDecayedHormoneHint(current.hormones, elapsedMins, personality.resilience)
    : { ...POCKET_HORMONE_REST };
  const baseEmotion = current?.emotion
    ? decayEmotionState(current.emotion, nowIso, sleepTime)
    : createDefaultEmotionState(nowIso, sleepTime);

  const habit = habituationFactor(baseEmotion.events, kind, Number.isFinite(nowMs) ? nowMs : Date.now());
  const hormones = applyHormoneEventDelta(baseHormones, kind, intensity, personality, habit);
  const afterEvent = applyPocketEmotionEvent(
    baseEmotion,
    kind,
    intensity,
    options.why || POCKET_EMOTION_EVENT_LABELS[kind],
    nowIso,
    options.profile,
    options.personalityText,
  );
  const snapshot = computePocketEmotionSnapshot(hormones, afterEvent, options.profile, nowIso, options.personalityText, nowIso);
  const point: PocketEmotionCurvePoint = {
    at: nowIso,
    valence: snapshot.valence,
    arousal: snapshot.arousal,
    inner: snapshot.inner,
    outer: snapshot.outer,
  };
  const curve = [...afterEvent.curve];
  if (curve.length && curve[curve.length - 1].at === nowIso) curve[curve.length - 1] = point;
  else curve.push(point);

  return {
    monologue: current?.monologue?.trim() || STIMULUS_MONOLOGUES[kind],
    hormones,
    ...(current?.hormones ? { previousHormones: current.hormones } : {}),
    emotion: {
      body: snapshot.body,
      relation: snapshot.relation,
      ...(snapshot.fear ? { fear: snapshot.fear } : {}),
      events: afterEvent.events.slice(-MAX_EVENTS),
      curve: curve.slice(-MAX_CURVE),
      lastInner: snapshot.inner,
      lastValence: snapshot.valence,
      lastAt: nowIso,
      updatedAt: nowIso,
    },
    updatedAt: nowIso,
  };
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

  if (body.sleepiness > 80 && v > 25) return "困到走神";
  if (cor > 58 && a > 72) return "炸毛";
  if (cor > 42 && v < 45) return a < 65 ? "委屈" : "生气";
  if (oxy > 75 && sec < 62 && v < 48) return "有点吃醋";
  if (oxy > 82 && v > 52) return sex > 70 ? "心跳加速" : "想黏你";
  if (v < 24 && a < 42 && oxy < 52) return "冷淡";
  if (v < 20) return a < 55 ? "失落" : "难受";
  if (end > 62 && v > 55) return "心软";
  if (oxy > 68 && v > 54) return "想你";
  if (v > 86) return "特别开心";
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
  const cycle = computeCycleInfo(profile?.cycleStart, nowIso);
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
    - Math.max(0, baseState.body.sleepiness - 55) * 0.25;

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
  } = {},
): PocketEmotionState {
  const nowIso = options.nowIso && Number.isFinite(Date.parse(options.nowIso)) ? options.nowIso : new Date().toISOString();
  const { sleepTime, personality } = effectivePocketPersonality(options.profile, options.personalityText);
  const prevMs = previousState?.updatedAt ? Date.parse(previousState.updatedAt) : NaN;
  const nowMs = Date.parse(nowIso);
  const gapHours = Number.isFinite(prevMs) && Number.isFinite(nowMs) ? (nowMs - prevMs) / 3600000 : 0;

  let next = previousState ? decayEmotionState(previousState, nowIso, sleepTime) : createDefaultEmotionState(nowIso, sleepTime);

  // Long silence > 18h naturally nudges sensitive characters slightly before new messages apply
  if (gapHours >= 18 && personality.sensitivity >= 0.5) {
    next = applyPocketEmotionEvent(next, "ignore", round2(clamp(gapHours / 36, 0.35, 0.85)), "久未联系", nowIso, options.profile, options.personalityText);
  }

  for (const text of options.incomingTexts || []) {
    const hit = classifyPocketEmotionEvent(text);
    if (hit) next = applyPocketEmotionEvent(next, hit.kind, hit.intensity, hit.why, nowIso, options.profile, options.personalityText);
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

  return [
    moodLine,
    dims,
    bodyLine,
    relLine,
    `表达节奏：${styleHints.join("；")}；主动意愿：${snapshot.proactive.note}`,
    ...(recentEvents ? [`近期情绪触因：${recentEvents}`] : []),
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
  const cycleStart = typeof value.cycleStart === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.cycleStart.trim())
    ? value.cycleStart.trim()
    : undefined;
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

  if (!Object.keys(personality).length && !zodiac && !cycleStart && courage === undefined && !sleepTime && !wakeTime && proactiveLevel === undefined) {
    return undefined;
  }
  return {
    ...(Object.keys(personality).length ? { personality } : {}),
    ...(zodiac ? { zodiac } : {}),
    ...(cycleStart ? { cycleStart } : {}),
    ...(courage !== undefined ? { courage } : {}),
    ...(sleepTime ? { sleepTime } : {}),
    ...(wakeTime ? { wakeTime } : {}),
    ...(proactiveLevel !== undefined ? { proactiveLevel } : {}),
  };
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
