const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("rengeDesktop", {
  isElectron: true,
  controlDesktopWindow: (options) => ipcRenderer.invoke("desktop-window:control", options),
  onDesktopWindowState: (listener) => {
    const wrapped = (_event, state) => listener(state);
    ipcRenderer.on("desktop-window:state", wrapped);
    return () => ipcRenderer.removeListener("desktop-window:state", wrapped);
  },
  notifyConversationCompleted: (options) =>
    ipcRenderer.invoke("notification:conversation-completed", options),
  onConversationNotificationClick: (listener) => {
    const wrapped = (_event, options) => listener(options);
    ipcRenderer.on("notification:open-conversation", wrapped);
    return () => ipcRenderer.removeListener("notification:open-conversation", wrapped);
  },
  clearAppStorage: () => ipcRenderer.invoke("app-data:clear-storage"),
  showTextContextMenu: (options) => ipcRenderer.invoke("text-context-menu:show", options),
  loadDesktopProjectPositions: () => ipcRenderer.invoke("desktop-layout:load"),
  saveDesktopProjectPositions: (positions) => ipcRenderer.invoke("desktop-layout:save", positions),
  listSidebarFiles: (options) => ipcRenderer.invoke("sidebar-files:list", options),
  readSidebarTextFile: (options) => ipcRenderer.invoke("sidebar-files:read-text", options),
  readSidebarBinaryFile: (options) => ipcRenderer.invoke("sidebar-files:read-binary", options),
  mutateSidebarPath: (options) => ipcRenderer.invoke("sidebar-files:mutate", options),
  writeTemporaryTextFile: (options) => ipcRenderer.invoke("sidebar-files:write-temporary-text", options),
  writeTemporaryBinaryFile: (options) => ipcRenderer.invoke("sidebar-files:write-temporary-binary", options),
  createTemporaryDirectory: (options) => ipcRenderer.invoke("sidebar-files:create-temporary-directory", options),
  editTemporaryTextFile: (options) => ipcRenderer.invoke("sidebar-files:edit-temporary-text", options),
  deleteTemporaryPath: (options) => ipcRenderer.invoke("sidebar-files:delete-temporary-path", options),
  importTemporaryFiles: () => ipcRenderer.invoke("sidebar-files:import-temporary"),
  runSidebarFileAction: (options) => ipcRenderer.invoke("sidebar-files:system-action", options),
  selectWorkspace: () => ipcRenderer.invoke("workspace:select"),
  selectSkillFolder: () => ipcRenderer.invoke("skill:select-folder"),
  restoreWorkspace: (options) => ipcRenderer.invoke("workspace:restore", options),
  setFullAccess: (options) => ipcRenderer.invoke("workspace:set-full-access", options),
  listFiles: (options) => ipcRenderer.invoke("workspace:list", options),
  readFile: (options) => ipcRenderer.invoke("workspace:read", options),
  readBinaryFile: (options) => ipcRenderer.invoke("workspace:read-binary", options),
  readFileRange: (options) => ipcRenderer.invoke("workspace:read-range", options),
  fileInfo: (options) => ipcRenderer.invoke("workspace:info", options),
  searchFiles: (options) => ipcRenderer.invoke("workspace:search", options),
  writeFile: (options) => ipcRenderer.invoke("workspace:write", options),
  writeBinaryFile: (options) => ipcRenderer.invoke("workspace:write-binary", options),
  editFile: (options) => ipcRenderer.invoke("workspace:edit", options),
  createDirectory: (options) => ipcRenderer.invoke("workspace:mkdir", options),
  renamePath: (options) => ipcRenderer.invoke("workspace:rename", options),
  deletePath: (options) => ipcRenderer.invoke("workspace:delete", options),
  runScript: (options) => ipcRenderer.invoke("workspace:run-script", options),
  runCommand: (options) => ipcRenderer.invoke("workspace:run-command", options),
  gitStatus: () => ipcRenderer.invoke("workspace:git-status"),
  gitDiff: (options) => ipcRenderer.invoke("workspace:git-diff", options),
  detectStack: () => ipcRenderer.invoke("workspace:detect-stack"),
  searchRegex: (options) => ipcRenderer.invoke("workspace:search-regex", options),
  findSymbols: (options) => ipcRenderer.invoke("workspace:find-symbols", options),
  readPackageJson: () => ipcRenderer.invoke("workspace:package-json"),
  scanTodos: (options) => ipcRenderer.invoke("workspace:todos", options),
  listSidebarTerminals: (options) => ipcRenderer.invoke("sidebar-terminal:list", options),
  createSidebarTerminal: (options) => ipcRenderer.invoke("sidebar-terminal:create", options),
  writeSidebarTerminal: (options) => ipcRenderer.invoke("sidebar-terminal:write", options),
  resizeSidebarTerminal: (options) => ipcRenderer.invoke("sidebar-terminal:resize", options),
  readSidebarTerminal: (options) => ipcRenderer.invoke("sidebar-terminal:read", options),
  restartSidebarTerminal: (options) => ipcRenderer.invoke("sidebar-terminal:restart", options),
  closeSidebarTerminal: (options) => ipcRenderer.invoke("sidebar-terminal:close", options),
  onSidebarTerminalData: (listener) => {
    if (typeof listener !== "function") return () => undefined;
    const wrappedListener = (_event, payload) => listener(payload);
    ipcRenderer.on("sidebar-terminal:data", wrappedListener);
    return () => ipcRenderer.removeListener("sidebar-terminal:data", wrappedListener);
  },
  onSidebarTerminalExit: (listener) => {
    if (typeof listener !== "function") return () => undefined;
    const wrappedListener = (_event, payload) => listener(payload);
    ipcRenderer.on("sidebar-terminal:exit", wrappedListener);
    return () => ipcRenderer.removeListener("sidebar-terminal:exit", wrappedListener);
  },
  onSidebarTerminalRestarted: (listener) => {
    if (typeof listener !== "function") return () => undefined;
    const wrappedListener = (_event, payload) => listener(payload);
    ipcRenderer.on("sidebar-terminal:restarted", wrappedListener);
    return () => ipcRenderer.removeListener("sidebar-terminal:restarted", wrappedListener);
  },
  onSidebarTerminalCreated: (listener) => {
    if (typeof listener !== "function") return () => undefined;
    const wrappedListener = (_event, payload) => listener(payload);
    ipcRenderer.on("sidebar-terminal:created", wrappedListener);
    return () => ipcRenderer.removeListener("sidebar-terminal:created", wrappedListener);
  },
  onSidebarTerminalClosed: (listener) => {
    if (typeof listener !== "function") return () => undefined;
    const wrappedListener = (_event, payload) => listener(payload);
    ipcRenderer.on("sidebar-terminal:closed", wrappedListener);
    return () => ipcRenderer.removeListener("sidebar-terminal:closed", wrappedListener);
  },
  listSidebarBrowserDownloads: () => ipcRenderer.invoke("sidebar-browser:downloads-list"),
  runSidebarBrowserDownloadAction: (options) =>
    ipcRenderer.invoke("sidebar-browser:download-action", options),
  captureSidebarBrowserPage: (options) => ipcRenderer.invoke("sidebar-browser:capture", options),
  setSidebarBrowserDeviceEmulation: (options) =>
    ipcRenderer.invoke("sidebar-browser:device-emulation", options),
  importSidebarBrowserProfile: () => ipcRenderer.invoke("sidebar-browser:import-profile"),
  getSidebarBrowserProfile: () => ipcRenderer.invoke("sidebar-browser:profile"),
  updateSidebarBrowserProfile: (options) =>
    ipcRenderer.invoke("sidebar-browser:profile-setting", options),
  getSidebarBrowserAutofill: (options) => ipcRenderer.invoke("sidebar-browser:autofill", options),
  clearSidebarBrowserData: (options) => ipcRenderer.invoke("sidebar-browser:clear-data", options),
  runSidebarBrowserContextAction: (options) =>
    ipcRenderer.invoke("sidebar-browser:context-action", options),
  onSidebarBrowserContextMenu: (listener) => {
    if (typeof listener !== "function") return () => undefined;
    const wrappedListener = (_event, payload) => listener(payload);
    ipcRenderer.on("sidebar-browser:context-menu", wrappedListener);
    return () => ipcRenderer.removeListener("sidebar-browser:context-menu", wrappedListener);
  },
  onSidebarBrowserDownloads: (listener) => {
    if (typeof listener !== "function") return () => undefined;
    const wrappedListener = (_event, payload) => listener(payload);
    ipcRenderer.on("sidebar-browser:downloads-updated", wrappedListener);
    return () => ipcRenderer.removeListener("sidebar-browser:downloads-updated", wrappedListener);
  },
  onSidebarBrowserOpenTab: (listener) => {
    if (typeof listener !== "function") return () => undefined;
    const wrappedListener = (_event, payload) => listener(payload);
    ipcRenderer.on("sidebar-browser:open-tab", wrappedListener);
    return () => ipcRenderer.removeListener("sidebar-browser:open-tab", wrappedListener);
  },
  computerUseExecute: (options) => ipcRenderer.invoke("computer-use:execute", options),
  onComputerUseCancelled: (listener) => {
    if (typeof listener !== "function") return () => undefined;
    const wrappedListener = (_event, payload) => listener(payload);
    ipcRenderer.on("computer-use:cancelled", wrappedListener);
    return () => ipcRenderer.removeListener("computer-use:cancelled", wrappedListener);
  },
});
