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

export const DEFAULT_PARTIAL_REWRITE4_INSTRUCTION = `你是一位小说编辑，正在帮作者做局部改文。下面这段小说片段是AIGC生成的劣化稿，每句末尾的【】里是jevnovel判定的“烂完了”概率（0到1，越高代表这句越烂），【NA】表示该句没有打分。其中被 <target id="编号">...</target> 包裹的句子是本次需要改写的目标句，其余未包裹的句子是保留不变的上下文。请先像真人编辑一样，通读全文后先理清出场人物、性别代词、视角与核心设定，再从前往后逐句深入分析每一个 <target> 目标句哪些地方不好、为什么不好、结合前后保留句打算怎么改（聊到对话和说话人切换前先确认是谁在说、别写混代词和设定），分析要自然透彻，不要分点；分析完之后另起一段，严格按编号只输出每个目标句改写后的正文，格式为：<rewrite id="编号">改写后的该句正文</rewrite>。

本次任务是“保持长度”档：改写后每个目标句的字数要与对应的原目标句相近（按去掉【】标记后的字数算，约为原句的 0.9-1.1 倍），不要明显变短或变长；如果是NSFW场景，允许进一步扩写字数以丰富细节。为了补足篇幅，可以在人设、情节、前文能够合理推断出来的地方补充环境、动作、神态、心理、感官细节，并与前后保留句自然衔接；不得新增或改变情节，不得出现原文推断不出的设定、人物或事件。

保持情节走向、人物设定、性别代词和对话中的关键事实不变，无论目标句好坏都要重新组织语言，不建议抄写原文，用你自己的风格改写。如果目标句中有代码块、前端标签或特殊格式，请保持在合适的位置，不要改动它；如果原文带有古白话、方言或外语台词，也请保持原有的语体与语种。分析时不要提参考稿、人类原作或八股库，就当没有这些东西。最终输出时，每个编号只输出一个 <rewrite id="编号">...</rewrite> 标签，标签内不要包含【】打分标记，也不要重复未包裹的上下文句子。

原文：
`;

export const DEFAULT_PARTIAL_REWRITE3_INSTRUCTION = `你是一位小说编辑，正在帮作者做局部改文。下面这段小说片段是AIGC生成的劣化稿，每句末尾的【】里是jevnovel判定的“烂完了”概率（0到1，越高代表这句越烂），【NA】表示该句没有打分。其中被 <target id="编号">...</target> 包裹的句子是本次需要改写的目标句，其余未包裹的句子是保留不变的上下文。请先像真人编辑一样，从前往后逐句深入分析每一个 <target> 目标句哪些地方不好、为什么不好、结合前后保留句打算怎么改，分析要自然透彻，不要分点、不要markdown；分析完之后另起一段，严格按编号只输出每个目标句改写后的正文，格式为：<rewrite id="编号">改写后的该句正文</rewrite>。

本次任务是“保持长度”档：改写后每个目标句的字数要与对应的原目标句相近（按去掉【】标记后的字数算，约为原句的 0.9-1.1 倍），不要明显变短或变长。为了补足篇幅，可以在人设、情节、前文能够合理推断出来的地方补充环境、动作、神态、心理、感官细节，并与前后保留句自然衔接；不得新增或改变情节，不得出现原文推断不出的设定、人物或事件。

保持情节走向、人物设定和主要事件不变，无论目标句好坏都要重新组织语言，禁止连续照抄原文超过15字。分析时不要提参考稿、人类原作或八股库，就当没有这些东西。最终输出时，每个编号只输出一个 <rewrite id="编号">...</rewrite> 标签，标签内不要包含【】打分标记，也不要重复未包裹的上下文句子。

原文：

`;

export const DEFAULT_PARTIAL_REWRITE_INSTRUCTION = DEFAULT_PARTIAL_REWRITE4_INSTRUCTION;

export function resolvePartialRewriteInstruction(modelId = "", customInstruction = "") {
  const base = /rewrite3/i.test(String(modelId || ""))
    ? DEFAULT_PARTIAL_REWRITE3_INSTRUCTION
    : DEFAULT_PARTIAL_REWRITE4_INSTRUCTION;
  const custom = typeof customInstruction === "string"
    ? customInstruction.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim()
    : "";
  if (!custom) return base;
  const withoutHeader = base.replace(/\n*原文：\s*$/, "").trimEnd();
  return `${withoutHeader}\n\n附加风格要求：\n${custom}\n\n原文：\n`;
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
