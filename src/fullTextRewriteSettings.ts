export type FullTextRewritePreset = "low" | "medium" | "high";

export type FullTextRewriteSettings = {
  enabled: boolean;
  providerId: string;
  modelId: string;
  preset: FullTextRewritePreset;
  useJev: boolean;
  protectionEnabled: boolean;
  customInstruction: string;
};

export type FullTextRewriteProviderLike = {
  id: string;
  name: string;
  apiType: "chat-completions" | "responses";
  apiBaseUrl: string;
  apiKey: string;
  modelId: string;
  models: string[];
};

export const FULL_TEXT_REWRITE_PRESETS: FullTextRewritePreset[] = ["low", "medium", "high"];

export const FULL_TEXT_REWRITE_PRESET_LABELS: Record<FullTextRewritePreset, string> = {
  low: "低温",
  medium: "中温",
  high: "高温",
};

export const DEFAULT_FULL_TEXT_REWRITE_SETTINGS: FullTextRewriteSettings = {
  enabled: false,
  providerId: "",
  modelId: "",
  preset: "medium",
  useJev: true,
  protectionEnabled: true,
  customInstruction: "",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function normalizeFullTextRewritePreset(value: unknown): FullTextRewritePreset {
  if (value === "low" || value === "medium" || value === "high") return value;
  return "medium";
}

export function normalizeFullTextRewriteSettings(raw: unknown): FullTextRewriteSettings {
  if (!isRecord(raw)) {
    return { ...DEFAULT_FULL_TEXT_REWRITE_SETTINGS };
  }
  return {
    enabled: raw.enabled === true,
    providerId: typeof raw.providerId === "string" ? raw.providerId.trim() : "",
    modelId: typeof raw.modelId === "string" ? raw.modelId.trim() : "",
    preset: normalizeFullTextRewritePreset(raw.preset),
    useJev: raw.useJev !== false,
    protectionEnabled: raw.protectionEnabled !== false,
    customInstruction: typeof raw.customInstruction === "string" ? raw.customInstruction : "",
  };
}

export function resolveFullTextRewriteTarget<T extends FullTextRewriteProviderLike>(
  settings: FullTextRewriteSettings,
  providers: T[],
): { provider: T | null; modelId: string; ready: boolean; reason: string } {
  const providerId = settings.providerId.trim();
  if (!providerId) {
    return { provider: null, modelId: "", ready: false, reason: "未选择改文模型供应商" };
  }
  const provider = providers.find((item) => item.id === providerId) ?? null;
  if (!provider) {
    return { provider: null, modelId: "", ready: false, reason: "所选供应商不存在" };
  }
  if (!provider.apiBaseUrl.trim()) {
    return { provider, modelId: "", ready: false, reason: "供应商未配置 API 地址" };
  }
  const fallbackModelId =
    provider.modelId.trim() || provider.models.map((item) => item.trim()).find(Boolean) || "";
  const modelId = settings.modelId.trim() || fallbackModelId;
  if (!modelId) {
    return { provider, modelId: "", ready: false, reason: "未选择改文模型" };
  }
  return { provider, modelId, ready: true, reason: "" };
}
