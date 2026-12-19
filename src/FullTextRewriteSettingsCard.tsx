import { useCallback, useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import {
  FULL_TEXT_REWRITE_PRESETS,
  FULL_TEXT_REWRITE_PRESET_LABELS,
  type FullTextRewriteProviderLike,
  type FullTextRewriteSettings,
} from "./fullTextRewriteSettings";

type JevStatusState = {
  ok: boolean;
  status: "stopped" | "downloading" | "loading" | "ready" | "error";
  downloaded: boolean;
  error: string;
};

const JEV_STATUS_LABELS: Record<JevStatusState["status"], string> = {
  stopped: "未启动",
  downloading: "下载中",
  loading: "加载中",
  ready: "已就绪",
  error: "异常",
};

export function FullTextRewriteSettingsCard({
  settings,
  providers,
  onChange,
}: {
  settings: FullTextRewriteSettings;
  providers: FullTextRewriteProviderLike[];
  onChange: (patch: Partial<FullTextRewriteSettings>) => void;
}) {
  const [jevStatus, setJevStatus] = useState<JevStatusState>({
    ok: false,
    status: "stopped",
    downloaded: false,
    error: "",
  });
  const [jevBusy, setJevBusy] = useState(false);

  const fetchJevStatus = useCallback(async () => {
    try {
      const response = await fetch("/api/rewrite/jev/status");
      if (!response.ok) return;
      const data = (await response.json()) as Partial<JevStatusState>;
      if (typeof data.status === "string") {
        setJevStatus({
          ok: Boolean(data.ok),
          status: data.status as JevStatusState["status"],
          downloaded: Boolean(data.downloaded),
          error: typeof data.error === "string" ? data.error : "",
        });
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    void fetchJevStatus();
  }, [fetchJevStatus]);

  useEffect(() => {
    if (jevStatus.status !== "downloading" && jevStatus.status !== "loading") return;
    const timer = window.setInterval(() => {
      void fetchJevStatus();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [fetchJevStatus, jevStatus.status]);

  const handleJevAction = async () => {
    if (jevBusy) return;
    setJevBusy(true);
    try {
      const action = jevStatus.status === "ready" || jevStatus.status === "loading" || jevStatus.status === "downloading"
        ? "stop"
        : "start";
      const response = await fetch(`/api/rewrite/jev/${action}`, { method: "POST" });
      const data = (await response.json().catch(() => null)) as Partial<JevStatusState> | null;
      if (data && typeof data.status === "string") {
        setJevStatus({
          ok: Boolean(data.ok),
          status: data.status as JevStatusState["status"],
          downloaded: Boolean(data.downloaded),
          error: typeof data.error === "string" ? data.error : "",
        });
      } else {
        await fetchJevStatus();
      }
    } finally {
      setJevBusy(false);
    }
  };

  const selectedProvider = providers.find((item) => item.id === settings.providerId) ?? null;
  const modelOptions = selectedProvider
    ? Array.from(
        new Set(
          [settings.modelId, selectedProvider.modelId, ...selectedProvider.models]
            .map((item) => item.trim())
            .filter(Boolean),
        ),
      )
    : [];
  const effectiveModelId =
    settings.modelId.trim() || modelOptions[0] || "";
  const isJevActive =
    jevStatus.status === "ready" ||
    jevStatus.status === "loading" ||
    jevStatus.status === "downloading";

  return (
    <article className="llm-setting-card full-text-rewrite-card">
      <div className="llm-setting-copy">
        <h3>全文重写</h3>
      </div>
      <label className="tool-toggle llm-feature-toggle">
        <input
          type="checkbox"
          aria-label="全文重写"
          checked={settings.enabled}
          onChange={(event) => onChange({ enabled: event.target.checked })}
        />
        <span>开启</span>
      </label>

      <div className="full-text-rewrite-body">
        <div className="full-text-rewrite-model-grid">
          <label className="full-text-rewrite-field">
            <span>供应商</span>
            <select
              aria-label="改文模型供应商"
              value={settings.providerId}
              onChange={(event) => {
                const nextProviderId = event.target.value;
                const nextProvider = providers.find((item) => item.id === nextProviderId);
                const nextModelId = nextProvider
                  ? nextProvider.modelId.trim() ||
                    nextProvider.models.map((item) => item.trim()).find(Boolean) ||
                    ""
                  : "";
                onChange({
                  providerId: nextProviderId,
                  modelId: nextModelId,
                  ...(nextProviderId ? { enabled: true } : {}),
                });
              }}
            >
              <option value="">选择供应商</option>
              {providers.map((provider) => (
                <option key={provider.id} value={provider.id}>
                  {provider.name || "未命名供应商"}
                </option>
              ))}
              {settings.providerId && !selectedProvider && (
                <option value={settings.providerId}>已删除供应商</option>
              )}
            </select>
          </label>

          <label className="full-text-rewrite-field">
            <span>模型</span>
            <select
              aria-label="改文模型"
              disabled={!selectedProvider}
              value={effectiveModelId}
              onChange={(event) => onChange({ modelId: event.target.value })}
            >
              {modelOptions.length === 0 && <option value="">无可用模型</option>}
              {modelOptions.map((modelId) => (
                <option key={modelId} value={modelId}>
                  {modelId}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="llm-context-mode-switch" role="tablist" aria-label="改文温度档位">
          {FULL_TEXT_REWRITE_PRESETS.map((preset) => (
            <button
              type="button"
              role="tab"
              aria-selected={settings.preset === preset}
              className={settings.preset === preset ? "active" : ""}
              key={preset}
              onClick={() => onChange({ preset })}
            >
              {FULL_TEXT_REWRITE_PRESET_LABELS[preset]}
            </button>
          ))}
        </div>

        <div className="llm-context-source-list">
          <div className="llm-context-source-row">
            <div className="full-text-rewrite-jev-title">
              <strong>jevnovel 打分</strong>
              <span className={`full-text-rewrite-badge is-${jevStatus.status}`}>
                {JEV_STATUS_LABELS[jevStatus.status]}
              </span>
            </div>
            <div className="full-text-rewrite-jev-controls">
              <button
                type="button"
                className="ghost-action full-text-rewrite-jev-btn"
                disabled={jevBusy}
                onClick={() => void handleJevAction()}
              >
                {jevBusy
                  ? "处理中..."
                  : isJevActive
                    ? "停止"
                    : "启动"}
              </button>
              <label className="tool-toggle llm-feature-toggle">
                <input
                  type="checkbox"
                  aria-label="jevnovel 打分"
                  checked={settings.useJev}
                  onChange={(event) => onChange({ useJev: event.target.checked })}
                />
                <span>{settings.useJev ? "开启" : "关闭"}</span>
              </label>
            </div>
          </div>
          {jevStatus.status === "error" && jevStatus.error && (
            <p className="full-text-rewrite-error" role="status">
              {jevStatus.error}
            </p>
          )}

          <div className="llm-context-source-row">
            <label htmlFor="full-text-rewrite-protection" className="llm-context-source-copy">
              <strong>保护前端结构</strong>
            </label>
            <label className="tool-toggle llm-feature-toggle">
              <input
                id="full-text-rewrite-protection"
                type="checkbox"
                checked={settings.protectionEnabled}
                onChange={(event) => onChange({ protectionEnabled: event.target.checked })}
              />
              <span>{settings.protectionEnabled ? "开启" : "关闭"}</span>
            </label>
          </div>
        </div>

        <details className="full-text-rewrite-instruction">
          <summary>
            <span>自定义指令</span>
            {settings.customInstruction.trim() && (
              <button
                type="button"
                className="ghost-action full-text-rewrite-reset"
                onClick={(event) => {
                  event.preventDefault();
                  onChange({ customInstruction: "" });
                }}
              >
                <RotateCcw size={13} />
                恢复默认
              </button>
            )}
          </summary>
          <textarea
            aria-label="自定义改文指令"
            rows={5}
            spellCheck={false}
            placeholder="留空使用内置指令"
            value={settings.customInstruction}
            onChange={(event) => onChange({ customInstruction: event.target.value })}
          />
        </details>
      </div>
    </article>
  );
}
