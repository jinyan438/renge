import type { TavernScriptExportSnapshots } from "./tavernScriptExports";

// Keep callbacks in their own realm. A card can unsubscribe synchronously,
// even if its host script hasn't returned the disposer yet.
const subscriptions = new WeakMap<HTMLIFrameElement, Set<() => void>>();

export function disconnectHtmlPreviewScripts(frame: HTMLIFrameElement) {
  subscriptions.get(frame)?.forEach(dispose => dispose());
  subscriptions.delete(frame);
}

export async function subscribeHtmlPreviewScript(
  frame: HTMLIFrameElement,
  port: MessagePort,
  subscribe: (notify: (...args: unknown[]) => void) => Promise<unknown>,
  snapshot: () => TavernScriptExportSnapshots,
) {
  const active = subscriptions.get(frame) ?? new Set<() => void>();
  subscriptions.set(frame, active);
  let unsubscribe: unknown;
  const stop = () => {
    if (typeof unsubscribe !== "function") return;
    try { unsubscribe(); } catch (error) { console.warn("酒馆脚本取消订阅失败", error); }
  };
  const dispose = () => {
    if (!active.delete(dispose)) return;
    port.close();
    stop();
  };
  active.add(dispose);
  port.onmessage = dispose;
  try {
    unsubscribe = await subscribe((...args) => {
      if (!active.has(dispose)) return;
      try { port.postMessage({ args, scriptExports: snapshot() }); }
      catch (error) { console.warn("酒馆脚本事件无法传递到预览", error); }
    });
    if (!active.has(dispose)) stop();
  } catch (error) {
    dispose();
    throw error;
  }
}

function installHtmlPreviewScriptExports(
  snapshot: { scriptExports?: TavernScriptExportSnapshots },
  request: (operation: string, data: Record<string, unknown>, transfer?: Transferable[]) => Promise<unknown>,
  clone: <T>(value: T) => T,
) {
  const facades = new Map<string, object>();
  const install = () => {
    Object.keys(snapshot.scriptExports ?? {}).forEach(name => {
      if (facades.has(name)) return;
      const facade = new Proxy({}, {
        get(_target, property) {
          if (typeof property !== "string" || property === "then") return undefined;
          const current = snapshot.scriptExports?.[name];
          if (!current) return undefined;
          if (Object.prototype.hasOwnProperty.call(current.values, property)) return clone(current.values[property]);
          if (!Object.prototype.hasOwnProperty.call(current.methods, property)) return undefined;
          return (...args: unknown[]) => {
            if (property === "subscribe" && args.length === 1 && typeof args[0] === "function") {
              const callback = args[0];
              const { port1, port2 } = new MessageChannel();
              port1.onmessage = ({ data }) => {
                Object.assign(snapshot.scriptExports ??= {}, data.scriptExports);
                callback(...data.args);
              };
              void request("scriptExport", { name, method: property }, [port2]).catch(error => {
                port1.close();
                console.error(error);
              });
              return () => {
                port1.postMessage("unsubscribe");
                port1.close();
              };
            }
            const cached = snapshot.scriptExports?.[name]?.methods[property]?.find(read => JSON.stringify(read.args) === JSON.stringify(args));
            if (cached) return clone(cached.value);
            return request("scriptExport", { name, method: property, args: clone(args) }).then(raw => {
              const response = raw as { result?: unknown; scriptExports?: TavernScriptExportSnapshots };
              if (response.scriptExports) snapshot.scriptExports = response.scriptExports;
              install();
              return clone(response.result);
            });
          };
        },
      });
      facades.set(name, facade);
      Object.defineProperty(window, name, { configurable: true, get: () => snapshot.scriptExports?.[name] ? facade : undefined });
    });
  };
  install();
  let pending: Promise<void> | undefined;
  return {
    refresh: () => {
      if (!Object.keys(snapshot.scriptExports ?? {}).length) return Promise.resolve();
      return pending ??= request("scriptExportSnapshots", {}).then(raw => {
        snapshot.scriptExports = raw as TavernScriptExportSnapshots;
        install();
      }).finally(() => { pending = undefined; });
    },
  };
}

export const HTML_PREVIEW_SCRIPT_EXPORTS_SOURCE =
  `((__name) => (${installHtmlPreviewScriptExports.toString()}))((target, value) => Object.defineProperty(target, "name", { value, configurable: true }))`;
