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

export type PocketEmotionProfile = {
  personality?: Partial<PocketEmotionPersonality>;
  zodiac?: PocketZodiac;
  cycleStart?: string; // YYYY-MM-DD
  courage?: number; // 0~100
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
  miss: "想念",
  tease: "逗乐",
  ignore: "冷落",
  cold: "冷淡",
  worry: "关心",
  comfort: "安抚",
  goodnight: "晚安",
  scare: "惊吓",
  proud: "自豪",
  hug: "亲近",
  late_night: "熬夜",
  eat: "进食",
  rest: "休息",
  horror: "恐怖",
  thunder: "打雷",
  night_walk: "夜路",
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
  verbosity: number;
  urge: number;
  cling: number;
};

export type PocketEmotionProactive = {
  cap: number;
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

// Circadian melatonin curve (0~23h) used to modulate sleepiness & arousal.
const MEL_CURVE: readonly number[] = [
  88, 92, 94, 90, 80, 58, 28, 12,
  10, 10, 10, 10, 10, 12, 12, 12,
  12, 14, 18, 24, 32, 46, 66, 78,
];

const CLASSIFY_RULES: ReadonlyArray<[RegExp, PocketEmotionEventKind, number]> = [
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
  [/吃|饭|面|外卖|饿/i, "eat", 0.7],
  [/躺|休息|眯一会|午睡/i, "rest", 0.7],
  [/还没睡|半夜|一点多|两点/i, "late_night", 0.8],
  [/厉害吧|我做的|我弄好了|成功/i, "proud", 0.9],
  [/逗|调戏|欺负/i, "tease", 0.7],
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

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const round1 = (value: number) => Math.round(value * 10) / 10;
const round2 = (value: number) => Math.round(value * 100) / 100;
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export function classifyPocketEmotionEvent(text: string): { kind: PocketEmotionEventKind; intensity: number; why: string; label: string } | null {
  const input = String(text || "").trim();
  if (!input) return null;
  const hasSubject = SUBJECT_PATTERN.test(input);
  let best: { kind: PocketEmotionEventKind; intensity: number; why: string } | null = null;
  for (const [pattern, kind, weight] of CLASSIFY_RULES) {
    const match = pattern.exec(input);
    if (!match) continue;
    const word = match[0];
    if (WEAK_PRAISE_WORDS.has(word) && !hasSubject) continue;
    if (!best || weight > best.intensity) best = { kind, intensity: weight, why: word };
  }
  return best ? { ...best, label: POCKET_EMOTION_EVENT_LABELS[best.kind] } : null;
}

export function inferZodiacFromPersonality(personalityText?: string): PocketZodiac | undefined {
  if (!personalityText) return undefined;
  return POCKET_ZODIACS.find(sign => personalityText.includes(sign));
}

export function effectivePocketPersonality(profile?: PocketEmotionProfile, personalityText?: string): { personality: PocketEmotionPersonality; zodiac?: PocketZodiac } {
  const zodiac = profile?.zodiac || inferZodiacFromPersonality(personalityText);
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
  if (profile?.personality) {
    for (const { key } of POCKET_EMOTION_AXES) {
      const value = profile.personality[key];
      if (typeof value === "number" && Number.isFinite(value)) base[key] = round2(clamp(value, 0, 1));
    }
  }
  return { personality: base, ...(zodiac ? { zodiac } : {}) };
}

export function circadianBodyOffset(hour: number): Partial<PocketEmotionBody> {
  const h = ((hour % 24) + 24) % 24;
  if (h < 6) return { stamina: -22, sleepiness: 45, hunger: -5 };
  if (h < 9) return { stamina: -8, sleepiness: 12, hunger: 8 };
  if (h < 12) return { stamina: 6, sleepiness: -6, hunger: 4 };
  if (h < 14) return { stamina: -4, sleepiness: 10, hunger: 22 };
  if (h < 18) return { stamina: 4, sleepiness: 2, hunger: 0 };
  if (h < 22) return { stamina: -2, sleepiness: 6, hunger: 14 };
  return { stamina: -12, sleepiness: 22, hunger: -2 };
}

export function melatoninTarget(hour: number): number {
  return MEL_CURVE[((hour % 24) + 24) % 24] ?? 12;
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

export function createDefaultEmotionState(nowIso = new Date().toISOString()): PocketEmotionState {
  const hour = new Date(Number.isFinite(Date.parse(nowIso)) ? nowIso : Date.now()).getHours();
  const offset = circadianBodyOffset(hour);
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

export function decayEmotionState(state: PocketEmotionState, nowIso: string): PocketEmotionState {
  const prevMs = Date.parse(state.updatedAt);
  const nowMs = Date.parse(nowIso);
  const mins = Number.isFinite(prevMs) && Number.isFinite(nowMs) ? Math.max(0, (nowMs - prevMs) / 60000) : 0;
  if (mins <= 0.01) return state;

  const hour = new Date(nowMs).getHours();
  const offset = circadianBodyOffset(hour);
  const kBody = 0.5 ** (mins / 180);
  const mel = melatoninTarget(hour);
  const body: PocketEmotionBody = {
    stamina: round1(clamp((POCKET_BODY_REST.stamina + (offset.stamina || 0)) + (state.body.stamina - (POCKET_BODY_REST.stamina + (offset.stamina || 0))) * kBody, 0, 100)),
    sleepiness: round1(clamp((POCKET_BODY_REST.sleepiness + (offset.sleepiness || 0)) + (state.body.sleepiness - (POCKET_BODY_REST.sleepiness + (offset.sleepiness || 0))) * kBody + (mel > 60 ? mins * 0.12 : 0), 0, 100)),
    hunger: round1(clamp((POCKET_BODY_REST.hunger + (offset.hunger || 0)) + (state.body.hunger - (POCKET_BODY_REST.hunger + (offset.hunger || 0))) * kBody, 0, 100)),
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
): PocketEmotionState {
  const nowMs = Number.isFinite(Date.parse(nowIso)) ? Date.parse(nowIso) : Date.now();
  const habit = habituationFactor(state.events, kind, nowMs);
  const effectiveIntensity = clamp(intensity, 0.1, 2.0) * habit;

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
  }

  let fear = state.fear;
  const fearLabel = FEAR_KINDS[kind];
  if (fearLabel) {
    const courage = clamp(profile?.courage ?? 45, 0, 100);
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
): PocketEmotionSnapshot {
  const baseState = emotionState ? decayEmotionState(emotionState, nowIso) : createDefaultEmotionState(nowIso);
  const { personality, zodiac } = effectivePocketPersonality(profile, personalityText);
  const zodiacMood = zodiac ? POCKET_ZODIAC_MOOD[zodiac] : undefined;
  const cycle = computeCycleInfo(profile?.cycleStart, nowIso);
  const hour = new Date(Number.isFinite(Date.parse(nowIso)) ? nowIso : Date.now()).getHours();
  const mel = melatoninTarget(hour);

  // Map 9 hormones + body + cycle + zodiac -> 3D emotion (Valence / Arousal / Control)
  let raw =
    (hormones.dopamine - POCKET_HORMONE_REST.dopamine) * 0.75
    + (hormones.oxytocin - POCKET_HORMONE_REST.oxytocin) * 0.45
    + (hormones.serotonin - POCKET_HORMONE_REST.serotonin) * 0.80
    + (hormones.endorphins - POCKET_HORMONE_REST.endorphins) * 0.45
    + (hormones.gaba - POCKET_HORMONE_REST.gaba) * 0.25
    + (hormones.sexHormones - POCKET_HORMONE_REST.sexHormones) * 0.15
    + (hormones.thyroid - POCKET_HORMONE_REST.thyroid) * 0.12
    - (hormones.cortisol - POCKET_HORMONE_REST.cortisol) * 0.65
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
    + (hormones.norepinephrine - POCKET_HORMONE_REST.norepinephrine) * 0.85
    + (hormones.cortisol - POCKET_HORMONE_REST.cortisol) * 0.35
    + (hormones.thyroid - POCKET_HORMONE_REST.thyroid) * 0.30
    + (hormones.sexHormones - POCKET_HORMONE_REST.sexHormones) * 0.18
    - (hormones.gaba - POCKET_HORMONE_REST.gaba) * 0.35
    - (mel - 25) * 0.22
    + fearVal * 0.35
    + (cycle.day > 0 ? (est - 0.5) * 6 + Math.max(0, pro - 0.6) * 5 : 0),
    0,
    100,
  ));

  const control = round1(clamp(
    45
    + (hormones.oxytocin - POCKET_HORMONE_REST.oxytocin) * 0.35
    + (hormones.serotonin - POCKET_HORMONE_REST.serotonin) * 0.45
    + (hormones.gaba - POCKET_HORMONE_REST.gaba) * 0.35
    + (hormones.sexHormones - POCKET_HORMONE_REST.sexHormones) * 0.20
    - (hormones.cortisol - POCKET_HORMONE_REST.cortisol) * 0.55
    - Math.max(0, hormones.norepinephrine - 35) * 0.30
    - Math.max(0, baseState.body.sleepiness - 60) * 0.20
    + (personality.resilience - 0.5) * 28,
    0,
    100,
  ));

  let candidate = nameOfEmotion(valence, arousal, hormones, baseState.body, baseState.relation);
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
  const nowMs = Date.parse(nowIso);
  const withinWindow = Number.isFinite(lastAtMs) && Number.isFinite(nowMs) && nowMs >= lastAtMs && (nowMs - lastAtMs) < 20000;
  const inner = baseState.lastInner && candidate !== baseState.lastInner
    && baseState.lastValence !== undefined && Math.abs(valence - baseState.lastValence) < 8
    && arousal > 18 && withinWindow
    ? baseState.lastInner
    : candidate;

  const outer = maskEmotion(inner, valence, personality, baseState.relation);
  const intensity = round2(clamp(Math.abs(valence - 50) / 50 * 0.65 + arousal / 100 * 0.35, 0, 1));

  const signedValence = (valence - 50) * 2; // -100 ~ +100
  const delay = round2(clamp(1.0 - (signedValence / 100) * 0.30 + (Math.max(0, -signedValence) / 100) * 0.60 + Math.max(0, baseState.body.sleepiness - 60) / 100 * 0.7, 0.5, 2.5));
  const verbosity = round2(clamp(0.7 + (arousal / 100) * 0.45 + (signedValence / 100) * 0.30 - Math.max(0, baseState.body.sleepiness - 60) / 100 * 0.45, 0.3, 1.8));
  const urge = round2(clamp(0.45 + Math.abs(signedValence) / 100 * 0.45 + (arousal / 100) * 0.30 + (baseState.relation.dependence - 50) / 100 * 0.45 + (fearVal > 0 ? fearVal / 100 * 0.30 : 0), 0.2, 1.6));
  const cling = round2(clamp(0.35 + (hormones.oxytocin / 100) * 0.75 + (baseState.relation.affection - 50) / 100 * 0.30 + (fearVal > 0 ? fearVal / 100 * 0.25 : 0), 0.2, 1.5));

  const night = hour >= 23 || hour < 7;
  let cap = valence >= 65 ? 5 : valence < 35 ? 1 : 3;
  if (baseState.body.sleepiness > 70) cap = Math.max(1, cap - 1);
  const proactive: PocketEmotionProactive = {
    cap: night ? 0 : cap,
    night,
    note: night ? "夜里偏静，不太主动打扰" : valence >= 65 ? "心情明朗，更想主动分享" : valence < 35 ? "情绪偏低，倾向沉默回避" : "节奏平稳",
  };

  return {
    valence,
    arousal,
    control,
    intensity,
    inner,
    outer,
    masked: outer !== inner,
    body: baseState.body,
    relation: baseState.relation,
    ...(baseState.fear ? { fear: baseState.fear } : {}),
    cycle,
    outbound: { delay, verbosity, urge, cling },
    proactive,
    influences: computeInfluences(hormones, baseState.body, baseState.relation, baseState.fear, cycle),
    events: baseState.events.slice(-8),
    curve: baseState.curve,
    personality,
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
  let next = previousState ? decayEmotionState(previousState, nowIso) : createDefaultEmotionState(nowIso);

  for (const text of options.incomingTexts || []) {
    const hit = classifyPocketEmotionEvent(text);
    if (hit) next = applyPocketEmotionEvent(next, hit.kind, hit.intensity, hit.why, nowIso, options.profile);
  }

  const snapshot = computePocketEmotionSnapshot(hormones, next, options.profile, nowIso, options.personalityText);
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
  const dims = `愉悦度 ${snapshot.valence}/100，唤醒度 ${snapshot.arousal}/100，掌控感 ${snapshot.control}/100`;
  const bodyLine = `身体节律：体力 ${snapshot.body.stamina}、困倦 ${snapshot.body.sleepiness}、饥饿 ${snapshot.body.hunger}`;
  const relLine = `关系底色：好感 ${snapshot.relation.affection}、信任 ${snapshot.relation.trust}、安全感 ${snapshot.relation.security}、依赖 ${snapshot.relation.dependence}、默契 ${snapshot.relation.rapport}`;
  const styleHints: string[] = [];
  if (snapshot.outbound.verbosity >= 1.15) styleHints.push("表达欲较强，话可稍多");
  else if (snapshot.outbound.verbosity <= 0.65) styleHints.push("话偏简短");
  if (snapshot.outbound.cling >= 0.95) styleHints.push("有亲近/黏人倾向");
  if (snapshot.cycle.stage) styleHints.push(`生理周期：${snapshot.cycle.stage}`);
  if (snapshot.fear) styleHints.push(`临时惊惧：${snapshot.fear.why}(${Math.round(snapshot.fear.value)})`);
  const recentEvents = snapshot.events.slice(-3).map(e => `${POCKET_EMOTION_EVENT_LABELS[e.kind]}${e.why ? `(${e.why})` : ""}`).join("、");
  return [
    moodLine,
    dims,
    bodyLine,
    relLine,
    ...(styleHints.length ? [`表达倾向：${styleHints.join("；")}`] : []),
    ...(recentEvents ? [`近期情绪触因：${recentEvents}`] : []),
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

  if (!Object.keys(personality).length && !zodiac && !cycleStart && courage === undefined) return undefined;
  return {
    ...(Object.keys(personality).length ? { personality } : {}),
    ...(zodiac ? { zodiac } : {}),
    ...(cycleStart ? { cycleStart } : {}),
    ...(courage !== undefined ? { courage } : {}),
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
