const DEFAULT_WORKSPACE_KEY = "default";

export function normalizeWorkspaceSessionPath(
  workspaceKey: unknown,
  workspacePath: unknown,
) {
  const key = String(workspaceKey ?? "").trim() || DEFAULT_WORKSPACE_KEY;
  if (key === DEFAULT_WORKSPACE_KEY || key.startsWith("browser:")) return undefined;

  const path = typeof workspacePath === "string" ? workspacePath.trim() : "";
  return path || key;
}

export function isDefaultWorkspaceKey(workspaceKey: unknown) {
  return String(workspaceKey ?? "").trim() === DEFAULT_WORKSPACE_KEY;
}

export function getPiSessionWorkspace(
  session: { workspaceKey: string; workspacePath?: string } | undefined,
  authorizedPath?: string,
) {
  // Only desktop folders use an absolute path as their key. A PC connection
  // can have the same path on a different machine.
  if (!session || !/^(?:[a-z]:[\\/]|\/|\\\\)/i.test(session.workspaceKey)) return undefined;
  const cwd = normalizeWorkspaceSessionPath(session.workspaceKey, session.workspacePath);
  if (!cwd) return undefined;
  return {
    kind: "electron" as const,
    cwd,
    toolsEnabled: authorizedPath === session.workspaceKey && authorizedPath === cwd,
  };
}
