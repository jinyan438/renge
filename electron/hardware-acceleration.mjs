const enabledValues = new Set(["1", "true", "on", "enabled"]);
const disabledValues = new Set(["0", "false", "off", "disabled"]);

export function shouldProbeWindowsDisplays({ platform = process.platform, env = process.env } = {}) {
  const override = String(env.RENGE_HARDWARE_ACCELERATION ?? "").trim().toLowerCase();
  return platform === "win32" && !enabledValues.has(override) && !disabledValues.has(override);
}

export function windowsDisplayCompatibilitySwitch(controllers = []) {
  const virtual = controllers.filter(({ Name }) =>
    /(?:virtual.*display|display.*virtual|indirect.*display|\b(?:parsec|gameviewer|zako|mumu)\b)/i.test(Name));
  if (!virtual.length) return undefined;

  // Active virtual displays can stall the window compositor. Disabled devices
  // can still report a resolution copied from the physical display.
  const active = virtual.some(({ ConfigManagerErrorCode, CurrentHorizontalResolution, CurrentVerticalResolution }) =>
    ConfigManagerErrorCode === 0 && CurrentHorizontalResolution > 0 && CurrentVerticalResolution > 0);
  // On physical screens keep GPU composition for scrolling and use software
  // rasterization to avoid a first-paint stall when tool panels appear.
  return active ? "disable-gpu-compositing" : "disable-gpu-rasterization";
}

export function shouldDisableHardwareAcceleration({
  platform = process.platform,
  env = process.env,
  nvidiaDriverPresent = false,
} = {}) {
  const override = String(env.RENGE_HARDWARE_ACCELERATION ?? "").trim().toLowerCase();
  if (enabledValues.has(override)) return false;
  if (disabledValues.has(override)) return true;

  const sessionType = String(env.XDG_SESSION_TYPE ?? "").trim().toLowerCase();
  const isX11 = sessionType === "x11"
    || (!sessionType && Boolean(env.DISPLAY) && !env.WAYLAND_DISPLAY);
  return platform === "linux" && isX11 && nvidiaDriverPresent;
}
