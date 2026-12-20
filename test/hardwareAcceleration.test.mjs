import assert from "node:assert/strict";
import test from "node:test";
import { shouldDisableHardwareAcceleration, shouldProbeWindowsDisplays, windowsDisplayCompatibilitySwitch } from "../electron/hardware-acceleration.mjs";

test("idle and disabled virtual adapters do not force software composition on a physical screen", () => {
  const active = { ConfigManagerErrorCode: 0, CurrentHorizontalResolution: 3840, CurrentVerticalResolution: 2160 };
  const controllers = [
    { ...active, Name: "NVIDIA GeForce RTX 4090" },
    { ...active, Name: "MuMu Virtual Display Adapter", ConfigManagerErrorCode: 22 },
    { Name: "GameViewer Virtual Display Adapter", ConfigManagerErrorCode: 0, CurrentHorizontalResolution: null, CurrentVerticalResolution: null },
  ];
  assert.equal(windowsDisplayCompatibilitySwitch([]), undefined);
  assert.equal(windowsDisplayCompatibilitySwitch([controllers[0]]), undefined);
  assert.equal(windowsDisplayCompatibilitySwitch(controllers), "disable-gpu-rasterization");
  for (const Name of ["Parsec Virtual Display Adapter", "GameViewer Virtual Display Adapter", "MuMu Virtual Display Adapter", "Zako Display Adapter", "Indirect Display Device"]) {
    assert.equal(windowsDisplayCompatibilitySwitch([...controllers, { ...active, Name }]), "disable-gpu-compositing");
  }
});

test("Windows display compatibility preserves hardware acceleration and skips explicit overrides", () => {
  assert.equal(shouldProbeWindowsDisplays({ platform: "win32", env: {} }), true);
  assert.equal(shouldDisableHardwareAcceleration({ platform: "win32", env: {} }), false, "WebGL and video acceleration stay available");
  assert.equal(shouldProbeWindowsDisplays({ platform: "linux", env: {} }), false);
  for (const value of ["1", "true", "on", "0", "false", "off"]) assert.equal(shouldProbeWindowsDisplays({ platform: "win32", env: { RENGE_HARDWARE_ACCELERATION: value } }), false);
});

test("disables hardware acceleration for NVIDIA on Linux X11", () => {
  assert.equal(shouldDisableHardwareAcceleration({
    platform: "linux",
    env: { XDG_SESSION_TYPE: "x11", DISPLAY: ":1" },
    nvidiaDriverPresent: true,
  }), true);
});

test("keeps hardware acceleration on Wayland and non-NVIDIA systems", () => {
  assert.equal(shouldDisableHardwareAcceleration({
    platform: "linux",
    env: { XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-0" },
    nvidiaDriverPresent: true,
  }), false);
  assert.equal(shouldDisableHardwareAcceleration({
    platform: "linux",
    env: { XDG_SESSION_TYPE: "x11", DISPLAY: ":1" },
    nvidiaDriverPresent: false,
  }), false);
});

test("honors explicit hardware acceleration overrides", () => {
  assert.equal(shouldDisableHardwareAcceleration({
    platform: "linux",
    env: { XDG_SESSION_TYPE: "x11", RENGE_HARDWARE_ACCELERATION: "1" },
    nvidiaDriverPresent: true,
  }), false);
  assert.equal(shouldDisableHardwareAcceleration({
    platform: "win32",
    env: { RENGE_HARDWARE_ACCELERATION: "0" },
    nvidiaDriverPresent: false,
  }), true);
});
