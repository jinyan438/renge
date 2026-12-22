export const DEFAULT_REWRITE4_INSTRUCTION = `你是一位小说编辑，正在帮作者改文。下面这段小说片段是AIGC生成的劣化稿，每句末尾的【】里是jevnovel判定的“烂完了”概率（0到1，越高代表这句越烂），【NA】表示该句没有打分。请先像真人编辑一样，通读后先理清出场人物、性别代词、视角与核心设定，再从前往后逐段分析哪些地方不好、为什么、打算怎么改（聊到对话和说话人切换前先确认是谁在说、别写混代词和设定），分析要自然，不要分点；分析完之后另起一段，直接输出改写后的完整正文。

本次任务是“保持长度”档：改写后正文的字数要与输入的劣化稿相近（按去掉【】标记后的字数算，约为原文的 0.9-1.1 倍），不要明显变短或变长；如果是NSFW场景，允许进一步扩写字数以丰富细节。为了补足篇幅，可以在人设、情节、前文能够合理推断出来的地方补充环境、动作、神态、心理、感官细节；不得新增或改变情节，不得出现原文推断不出的设定、人物或事件。

保持情节走向、人物设定、性别代词和对话中的关键事实不变，无论原文好坏都要重新组织语言，不建议抄写原文，用你自己的风格改写。如果正文中有代码块、前端标签或特殊格式，请保持在合适的位置，用户可能要用，不要改动它；如果原文带有古白话、方言或外语台词，也请保持原有的语体与语种。分析时不要提参考稿、人类原作或八股库，就当没有这些东西。

原文：
`;

export const DEFAULT_REWRITE3_INSTRUCTION = `你是一位小说编辑，正在帮作者改文。下面这段小说片段是AIGC生成的劣化稿，每句末尾的【】里是jevnovel判定的“烂完了”概率（0到1，越高代表这句越烂），【NA】表示该句没有打分。请先像真人编辑一样，从前往后逐段分析哪些地方不好、为什么、打算怎么改，分析要自然，不要分点、不要markdown；分析完之后另起一段，直接输出改写后的完整正文。

本次任务是“保持长度”档：改写后正文的字数要与输入的劣化稿相近（按去掉【】标记后的字数算，约为原文的 0.9-1.1 倍），不要明显变短或变长。为了补足篇幅，可以在人设、情节、前文能够合理推断出来的地方补充环境、动作、神态、心理、感官细节；不得新增或改变情节，不得出现原文推断不出的设定、人物或事件。

保持情节走向、人物设定和主要事件不变，无论原文好坏都要重新组织语言，禁止连续照抄原文超过15字。分析时不要提参考稿、人类原作或八股库，就当没有这些东西。

原文：

`;

export const REWRITE_PRESETS = {
  low: {
    label: "低温",
    temperature: 0.88,
    min_p: 0.08,
    top_p: 1.0,
    top_k: -1,
    repetition_penalty: 1.0,
  },
  medium: {
    label: "中温",
    temperature: 1.0,
    min_p: 0.08,
    top_p: 1.0,
    top_k: -1,
    repetition_penalty: 1.0,
  },
  high: {
    label: "高温",
    temperature: 1.08,
    min_p: 0.07,
    top_p: 1.0,
    top_k: -1,
    repetition_penalty: 1.0,
  },
};

export function getRewriteSamplingPreset(preset = "medium") {
  if (typeof preset === "string" && Object.prototype.hasOwnProperty.call(REWRITE_PRESETS, preset)) {
    return REWRITE_PRESETS[preset];
  }
  return REWRITE_PRESETS.medium;
}

export const SCORE_TIER_THRESHOLDS = {
  normal: 0.2,
  cliche: 0.4,
};

export function classifyScoreTier(score) {
  if (typeof score !== "number" || !Number.isFinite(score)) return "na";
  if (score < SCORE_TIER_THRESHOLDS.normal) return "clean";
  if (score < SCORE_TIER_THRESHOLDS.cliche) return "normal";
  return "cliche";
}

export const DEFAULT_PARTIAL_REWRITE_INSTRUCTION = `你是一位小说编辑，正在帮作者做局部润色。下面这段小说片段是上下文，普通句子末尾的【】里是jevnovel判定的“烂完了”概率（0到1，越高代表这句越烂），【NA】表示该句没有打分。

请只改写被 <target id="编号" score="分数">...</target> 包裹的目标句子，其他上下文句子只用于理解人物关系、性别代词、视角、情节和语气衔接，不要修改它们，也不要在输出中重复它们。

改写要求：
1. 保持原句的关键事实、情节走向、人物设定、性别代词和对话归属不变；字数尽量接近原目标句（约 0.9-1.1 倍），并自然衔接前后文。
2. 禁止在改写后的正文中输出【】打分标记，禁止输出多余解释。
3. 必须为每一个编号严格输出一个标签，格式为：<rewrite id="编号">改写后的该句正文</rewrite>。除 <rewrite> 标签外不要输出任何正文。

原文：
`;

export function resolvePartialRewriteInstruction(customInstruction = "") {
  const custom = typeof customInstruction === "string"
    ? customInstruction.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim()
    : "";
  if (!custom) return DEFAULT_PARTIAL_REWRITE_INSTRUCTION;
  return `${DEFAULT_PARTIAL_REWRITE_INSTRUCTION.trimEnd()}\n\n附加风格要求：\n${custom}\n\n原文：\n`;
}

export function resolveRewriteInstruction(modelId = "", customInstruction = "") {
  const custom = typeof customInstruction === "string"
    ? customInstruction.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trimEnd()
    : "";
  if (custom.trim()) {
    return `${custom}\n\n`;
  }
  if (/rewrite3/i.test(String(modelId || ""))) {
    return DEFAULT_REWRITE3_INSTRUCTION;
  }
  return DEFAULT_REWRITE4_INSTRUCTION;
}
