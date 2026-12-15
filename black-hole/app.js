/* Gargantua black hole — UI, camera, orbit controls and WebGL2 renderer. */
(function () {
  "use strict";

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) =>
    Array.from((root || document).querySelectorAll(selector));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rad = (deg) => (deg * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;
  const TAU = Math.PI * 2;

  function nearestAngle(current, target) {
    return target + Math.round((current - target) / TAU) * TAU;
  }

  const STORAGE_KEY = "gargantua-black-hole-v1";
  const AUTO_ORBIT_RATE = 0.022; // radians / second
  const FOV_PORTRAIT_ASPECT = 1.1;
  const FOV_PORTRAIT_MAX = 1.9;
  const BLOOM_LEVELS = 5;
  const NOISE_SIZE = 64;
  const STAR_CUBE_SIZE = 1024;

  const QUALITY = {
    smooth: {
      label: "流畅",
      scale: 0.62,
      budget: 1000000,
      steps: 100,
      stepScale: 0.105,
    },
    balanced: {
      label: "均衡",
      scale: 0.82,
      budget: 2300000,
      steps: 150,
      stepScale: 0.085,
    },
    ultra: {
      label: "极致",
      scale: 1.0,
      budget: 4600000,
      steps: 225,
      stepScale: 0.066,
    },
  };

  const PARAM_DEFS = {
    lensing: {
      label: "引力透镜",
      min: 0,
      max: 1.6,
      step: 0.01,
      digits: 2,
      suffix: "×",
      hint: "1.00 为史瓦西度规",
    },
    photonRing: {
      label: "光子环辉光",
      min: 0,
      max: 2,
      step: 0.01,
      digits: 2,
      suffix: "×",
    },
    diskBrightness: {
      label: "盘面亮度",
      min: 0.2,
      max: 2,
      step: 0.01,
      digits: 2,
      suffix: "×",
    },
    temperature: {
      label: "盘面色温",
      min: 2200,
      max: 16000,
      step: 100,
      digits: 0,
      suffix: " K",
      extraClass: "control--temp",
    },
    innerRadius: {
      label: "盘面内缘",
      min: 1.8,
      max: 6.0,
      step: 0.05,
      digits: 2,
      suffix: " Rs",
    },
    outerRadius: {
      label: "盘面外缘",
      min: 6.5,
      max: 22.0,
      step: 0.1,
      digits: 1,
      suffix: " Rs",
    },
    turbulence: {
      label: "湍流细节",
      min: 0,
      max: 1.8,
      step: 0.01,
      digits: 2,
      suffix: "×",
    },
    flowSpeed: {
      label: "盘面流速",
      min: 0,
      max: 2.5,
      step: 0.01,
      digits: 2,
      suffix: "×",
    },
    doppler: {
      label: "多普勒集束",
      min: 0,
      max: 1,
      step: 0.01,
      digits: 2,
      suffix: "",
    },
    distance: {
      label: "相机距离",
      min: 6,
      max: 32,
      step: 0.1,
      digits: 1,
      suffix: " Rs",
    },
    fov: { label: "视场角", min: 28, max: 85, step: 1, digits: 0, suffix: "°" },
    elevation: {
      label: "观测仰角",
      min: -60,
      max: 85,
      step: 0.5,
      digits: 1,
      suffix: "°",
    },
    starlight: {
      label: "背景星光",
      min: 0,
      max: 2.5,
      step: 0.01,
      digits: 2,
      suffix: "×",
    },
    exposure: {
      label: "曝光",
      min: 0.5,
      max: 2.5,
      step: 0.01,
      digits: 2,
      suffix: "",
    },
    bloom: {
      label: "辉光扩散",
      min: 0,
      max: 2,
      step: 0.02,
      digits: 2,
      suffix: "×",
    },
  };

  const GROUPS = [
    {
      index: "01",
      title: "时空曲率",
      en: "SPACETIME",
      controls: [{ key: "lensing" }, { key: "photonRing" }],
    },
    {
      index: "02",
      title: "吸积盘",
      en: "ACCRETION DISK",
      controls: [
        { key: "diskBrightness" },
        { key: "temperature" },
        { key: "innerRadius" },
        { key: "outerRadius" },
        { key: "turbulence" },
        { key: "flowSpeed" },
        { key: "doppler" },
      ],
    },
    {
      index: "03",
      title: "观测视角",
      en: "OBSERVATION",
      controls: [
        { key: "distance" },
        { key: "fov" },
        { key: "elevation" },
        { key: "starlight" },
        { type: "toggle" },
      ],
    },
    {
      index: "04",
      title: "成像",
      en: "IMAGING",
      controls: [{ key: "exposure" }, { key: "bloom" }, { type: "quality" }],
    },
  ];

  const PRESETS = {
    gargantua: {
      name: "卡冈图雅",
      en: "GARGANTUA",
      tag: "暖金 · 近侧视",
      swatch: "#ffb15a",
      yaw: 0,
      params: {
        lensing: 1.0,
        photonRing: 1.0,
        diskBrightness: 1.0,
        temperature: 4400,
        innerRadius: 2.6,
        outerRadius: 13.0,
        turbulence: 1.0,
        flowSpeed: 1.0,
        doppler: 0.25,
        distance: 18.0,
        fov: 48,
        elevation: 7.0,
        starlight: 1.0,
        exposure: 1.0,
        bloom: 1.0,
      },
    },
    hellfire: {
      name: "白炽",
      en: "HELLFIRE",
      tag: "炽白 · 强透镜",
      swatch: "#ffe1ba",
      yaw: 0.65,
      params: {
        lensing: 1.3,
        photonRing: 1.35,
        diskBrightness: 1.22,
        temperature: 7200,
        innerRadius: 2.35,
        outerRadius: 15.5,
        turbulence: 1.25,
        flowSpeed: 1.35,
        doppler: 0.45,
        distance: 17.5,
        fov: 52,
        elevation: 10.5,
        starlight: 0.9,
        exposure: 1.08,
        bloom: 1.2,
      },
    },
    azure: {
      name: "幽蓝",
      en: "BLUE GIANT",
      tag: "冷色 · 俯视",
      swatch: "#8fc4ff",
      yaw: -0.55,
      params: {
        lensing: 1.12,
        photonRing: 1.2,
        diskBrightness: 1.06,
        temperature: 12500,
        innerRadius: 2.2,
        outerRadius: 11.5,
        turbulence: 1.08,
        flowSpeed: 1.55,
        doppler: 0.35,
        distance: 16.5,
        fov: 48,
        elevation: 24.0,
        starlight: 1.12,
        exposure: 1.0,
        bloom: 1.12,
      },
    },
    sagittarius: {
      name: "银心",
      en: "SGR A*",
      tag: "暗金 · 小盘广角",
      swatch: "#d98a4a",
      yaw: 0.4,
      params: {
        lensing: 0.92,
        photonRing: 0.85,
        diskBrightness: 0.9,
        temperature: 3200,
        innerRadius: 3.0,
        outerRadius: 8.5,
        turbulence: 1.35,
        flowSpeed: 0.72,
        doppler: 0.75,
        distance: 12.5,
        fov: 56,
        elevation: 31.0,
        starlight: 1.3,
        exposure: 0.95,
        bloom: 0.84,
      },
    },
  };

  const PRESET_ORDER = ["gargantua", "hellfire", "azure", "sagittarius"];

  const state = {
    params: Object.assign({}, PRESETS.gargantua.params),
    quality: "balanced",
    autoOrbit: true,
    paused: false,
    preset: "gargantua",
    yawTarget: PRESETS.gargantua.yaw,
    cam: {
      yaw: PRESETS.gargantua.yaw,
      pitch: rad(PRESETS.gargantua.params.elevation),
      dist: PRESETS.gargantua.params.distance,
      fov: PRESETS.gargantua.params.fov,
    },
    camAnimating: false,
    inertiaYaw: 0,
    inertiaPitch: 0,
    velYaw: 0,
    velPitch: 0,
    lastRotateTime: 0,
    flowTime: 0,
    simTime: 0,
    dragging: false,
    dragMode: null,
    pointers: new Map(),
    pinchStartDist: 1,
    pinchStartRadius: 18,
    uiHidden: false,
    isMobile: false,
    mobilePanelOpen: false,
    shift: 0,
    shiftTarget: 0,
    cssW: 1,
    cssH: 1,
    rw: 0,
    rh: 0,
    ready: false,
    contextLost: false,
    useHdr: false,
    gl: null,
    canvas: null,
    stage: null,
    panel: null,
    ui: null,
    scrim: null,
    panelToggle: null,
    panelClose: null,
    restoreBtn: null,
    toastEl: null,
    programs: null,
    uniforms: null,
    vao: null,
    starTex: null,
    noiseTex: null,
    scene: null,
    bloom: [],
    rangeEls: {},
    valueEls: {},
    qualityBtns: [],
    autoOrbitEl: null,
    presetBtns: [],
    statDistance: null,
    statElevation: null,
    statResolution: null,
    statFps: null,
    btnPause: null,
    btnFullscreen: null,
    saveTimer: null,
    toastTimer: null,
    statsAccum: 0,
    frames: 0,
    fpsAccum: 0,
    fpsSmooth: 60,
    lastTime: 0,
    firstFrame: true,
    reducedMotion: false,
  };

  /* ---------------------------------------------------------------------
     DOM construction
     --------------------------------------------------------------------- */
  function buildPresets() {
    const grid = $("#presetGrid");
    grid.innerHTML = PRESET_ORDER.map((key) => {
      const p = PRESETS[key];
      return `<button type="button" class="preset-card" data-preset="${key}" style="--swatch:${p.swatch}" aria-pressed="false" title="${p.name} · ${p.tag}">
        <span class="preset-en">${p.en}</span>
        <span class="preset-name">${p.name}</span>
        <span class="preset-meta">${p.tag}</span>
      </button>`;
    }).join("");
    state.presetBtns = $$(".preset-card", grid);
  }

  function rangeMarkup(key) {
    const def = PARAM_DEFS[key];
    return `<div class="control ${def.extraClass || ""}">
      <div class="control-head">
        <label class="control-label" for="ctl-${key}">${def.label}${def.hint ? `<span class="control-hint">${def.hint}</span>` : ""}</label>
        <output class="control-value" id="val-${key}" for="ctl-${key}"></output>
      </div>
      <input class="range" type="range" id="ctl-${key}" data-param="${key}"
        min="${def.min}" max="${def.max}" step="${def.step}" value="${state.params[key]}" />
    </div>`;
  }

  function buildGroups() {
    const host = $("#controlGroups");
    const html = GROUPS.map((group) => {
      const controls = group.controls
        .map((control) => {
          if (control.key) return rangeMarkup(control.key);
          if (control.type === "toggle") {
            return `<label class="toggle-row" for="ctl-autoOrbit">
            <span class="toggle-text">
              <span class="toggle-title">自动环绕</span>
              <span class="toggle-desc">缓慢绕行，观察吸积盘背面与透镜弧</span>
            </span>
            <input class="toggle-input" type="checkbox" id="ctl-autoOrbit" />
            <span class="toggle-ui" aria-hidden="true"></span>
          </label>`;
          }
          if (control.type === "quality") {
            return `<div class="control">
            <div class="control-head">
              <span class="control-label" id="qualityLabel">渲染质量</span>
              <span class="control-value" style="color:var(--text-faint)">步数 / 像素预算</span>
            </div>
            <div class="segmented" role="group" aria-labelledby="qualityLabel">
              <button type="button" data-quality="smooth">流畅</button>
              <button type="button" data-quality="balanced">均衡</button>
              <button type="button" data-quality="ultra">极致</button>
            </div>
          </div>`;
          }
          return "";
        })
        .join("");
      return `<section class="panel-section">
        <div class="section-head">
          <div class="section-title"><span class="section-index">${group.index}</span><h3>${group.title}</h3></div>
          <span class="section-en">${group.en}</span>
        </div>
        <div class="controls">${controls}</div>
      </section>`;
    }).join("");
    host.innerHTML = html;

    state.rangeEls = {};
    state.valueEls = {};
    for (const key of Object.keys(PARAM_DEFS)) {
      state.rangeEls[key] = $(`#ctl-${key}`);
      state.valueEls[key] = $(`#val-${key}`);
    }
    state.qualityBtns = $$("#controlGroups [data-quality]");
    state.autoOrbitEl = $("#ctl-autoOrbit");
  }

  function cacheElements() {
    state.glCanvas = $("#gl");
    state.canvas = state.glCanvas;
    state.stage = $("#stage");
    state.panel = $("#panel");
    state.panelBody = $("#panelBody");
    state.panelToggle = $("#panelToggle");
    state.panelClose = $("#panelClose");
    state.scrim = $("#scrim");
    state.ui = $("#ui");
    state.restoreBtn = $("#btnShowUI");
    state.toastEl = $("#toast");
    state.btnPause = $("#btnPause");
    state.btnFullscreen = $("#btnFullscreen");
    state.statDistance = $("#statDistance");
    state.statElevation = $("#statElevation");
    state.statResolution = $("#statResolution");
    state.statFps = $("#statFps");
    state.presetGrid = $("#presetGrid");
    state.controlGroups = $("#controlGroups");
    state.reducedMotion = !!(
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  /* ---------------------------------------------------------------------
     UI synchronisation
     --------------------------------------------------------------------- */
  function formatValue(key, value) {
    const def = PARAM_DEFS[key];
    let text = value.toFixed(def.digits) + def.suffix;
    text = text.replace("-", "−");
    return text;
  }

  function setControlDisplay(key) {
    const def = PARAM_DEFS[key];
    const input = state.rangeEls[key];
    const output = state.valueEls[key];
    if (!input) return;
    const value = state.params[key];
    input.value = String(value);
    if (output) output.textContent = formatValue(key, value);
    const pct = clamp((value - def.min) / (def.max - def.min), 0, 1) * 100;
    input.style.setProperty("--fill", pct.toFixed(2) + "%");
  }

  function setPresetActive(key) {
    for (const btn of state.presetBtns) {
      const active = btn.dataset.preset === key;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    }
  }

  function updateQualityUI() {
    for (const btn of state.qualityBtns) {
      const active = btn.dataset.quality === state.quality;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    }
  }

  function updatePauseButton() {
    const btn = state.btnPause;
    if (!btn) return;
    btn.classList.toggle("is-paused", state.paused);
    const label = state.paused ? "恢复时间（空格）" : "冻结时间（空格）";
    btn.setAttribute("aria-label", state.paused ? "恢复时间" : "冻结时间");
    btn.setAttribute("title", label);
  }

  function updateFullscreenUI() {
    const btn = state.btnFullscreen;
    if (!btn) return;
    const active = !!document.fullscreenElement;
    btn.classList.toggle("is-fullscreen", active);
    btn.setAttribute("aria-label", active ? "退出全屏" : "全屏");
    btn.setAttribute("title", active ? "退出全屏" : "全屏");
  }

  function syncAllControls() {
    for (const key of Object.keys(PARAM_DEFS)) setControlDisplay(key);
    if (state.autoOrbitEl) state.autoOrbitEl.checked = state.autoOrbit;
    updateQualityUI();
    setPresetActive(state.preset);
    updatePauseButton();
  }

  function showToast(message) {
    const el = state.toastEl;
    if (!el) return;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    el.textContent = message;
    el.classList.add("is-visible");
    state.toastTimer = setTimeout(() => {
      el.classList.remove("is-visible");
      state.toastTimer = null;
    }, 1900);
  }

  /* ---------------------------------------------------------------------
     Persistence
     --------------------------------------------------------------------- */
  function scheduleSave() {
    if (state.saveTimer) clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(saveNow, 280);
  }

  function saveNow() {
    state.saveTimer = null;
    try {
      const payload = {
        version: 1,
        params: state.params,
        quality: state.quality,
        autoOrbit: state.autoOrbit,
        paused: state.paused,
        preset: state.preset,
        yaw: state.yawTarget,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (err) {
      /* localStorage may be unavailable (private mode / sandboxed file://). */
    }
  }

  function loadSavedState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || data.version !== 1) return;

      if (data.params && typeof data.params === "object") {
        for (const key of Object.keys(PARAM_DEFS)) {
          const v = Number(data.params[key]);
          if (Number.isFinite(v)) {
            const def = PARAM_DEFS[key];
            state.params[key] = clamp(v, def.min, def.max);
          }
        }
        if (state.params.outerRadius < state.params.innerRadius + 2.5) {
          state.params.outerRadius = Math.min(
            PARAM_DEFS.outerRadius.max,
            state.params.innerRadius + 2.5,
          );
        }
        if (state.params.innerRadius > state.params.outerRadius - 2.5) {
          state.params.innerRadius = Math.max(
            PARAM_DEFS.innerRadius.min,
            state.params.outerRadius - 2.5,
          );
        }
      }
      if (QUALITY[data.quality]) state.quality = data.quality;
      if (typeof data.autoOrbit === "boolean") state.autoOrbit = data.autoOrbit;
      if (typeof data.paused === "boolean") state.paused = data.paused;
      if (data.preset === "custom" || PRESETS[data.preset])
        state.preset = data.preset;
      if (Number.isFinite(Number(data.yaw))) state.yawTarget = Number(data.yaw);

      state.cam.yaw = state.yawTarget;
      state.cam.pitch = rad(state.params.elevation);
      state.cam.dist = state.params.distance;
      state.cam.fov = state.params.fov;
    } catch (err) {
      /* Ignore malformed local state and continue with defaults. */
    }
  }

  /* ---------------------------------------------------------------------
     Parameter & preset actions
     --------------------------------------------------------------------- */
  function applyPreset(key, animate) {
    const p = PRESETS[key];
    if (!p) return;
    state.params = Object.assign({}, p.params);
    state.preset = key;
    state.inertiaYaw = 0;
    state.inertiaPitch = 0;
    state.velYaw = 0;
    state.velPitch = 0;
    state.yawTarget = nearestAngle(state.cam.yaw, p.yaw);

    if (animate) {
      state.camAnimating = true;
    } else {
      state.camAnimating = false;
      state.cam.yaw = state.yawTarget;
      state.cam.pitch = rad(state.params.elevation);
      state.cam.dist = state.params.distance;
      state.cam.fov = state.params.fov;
    }

    syncAllControls();
    scheduleSave();
  }

  function setCustomPreset() {
    if (state.preset === "custom") return;
    state.preset = "custom";
    setPresetActive("custom");
  }

  function resetAll() {
    state.quality = "balanced";
    state.autoOrbit = true;
    state.paused = false;
    applyPreset("gargantua", true);
    if (state.ready) resizeViewport(false);
    syncAllControls();
    scheduleSave();
    showToast("已恢复卡冈图雅默认设置");
  }

  function resetView(notify) {
    const p = PRESETS[state.preset] || PRESETS.gargantua;
    state.yawTarget = nearestAngle(state.cam.yaw, p.yaw);
    state.params.elevation = p.params.elevation;
    state.params.distance = p.params.distance;
    state.params.fov = p.params.fov;
    state.inertiaYaw = 0;
    state.inertiaPitch = 0;
    state.velYaw = 0;
    state.velPitch = 0;
    state.camAnimating = true;
    syncAllControls();
    scheduleSave();
    if (notify) showToast("视角已复位");
  }

  function handleParamInput(key, rawValue, fromUI) {
    const def = PARAM_DEFS[key];
    if (!def) return;
    const value = clamp(Number(rawValue), def.min, def.max);
    if (!Number.isFinite(value)) return;

    state.params[key] = value;

    // Keep at least 2.5 Rs between the inner and outer disk edges.
    if (key === "innerRadius" && state.params.outerRadius < value + 2.5) {
      state.params.outerRadius = Math.min(
        PARAM_DEFS.outerRadius.max,
        value + 2.5,
      );
      setControlDisplay("outerRadius");
    }
    if (key === "outerRadius" && state.params.innerRadius > value - 2.5) {
      state.params.innerRadius = Math.max(
        PARAM_DEFS.innerRadius.min,
        value - 2.5,
      );
      setControlDisplay("innerRadius");
    }
    setControlDisplay(key);

    if (key === "distance" || key === "fov" || key === "elevation") {
      state.camAnimating = false;
      state.inertiaYaw = 0;
      state.inertiaPitch = 0;
    }
    if (fromUI) setCustomPreset();
    scheduleSave();
  }

  function setDistanceTarget(value) {
    state.params.distance = clamp(
      value,
      PARAM_DEFS.distance.min,
      PARAM_DEFS.distance.max,
    );
    state.camAnimating = false;
    setControlDisplay("distance");
    scheduleSave();
  }

  function setElevationFromPitch(pitchRad, syncSlider) {
    const next = clamp(
      deg(pitchRad),
      PARAM_DEFS.elevation.min,
      PARAM_DEFS.elevation.max,
    );
    state.params.elevation = next;
    if (syncSlider) setControlDisplay("elevation");
  }

  function setQuality(quality) {
    if (!QUALITY[quality] || state.quality === quality) return;
    state.quality = quality;
    updateQualityUI();
    if (state.ready) resizeViewport(false);
    scheduleSave();
    showToast("渲染质量 · " + QUALITY[quality].label);
  }

  function togglePaused(notify) {
    state.paused = !state.paused;
    updatePauseButton();
    scheduleSave();
    if (notify)
      showToast(state.paused ? "时间已冻结 · 仍可拖拽观察" : "时间恢复流动");
  }

  function computeShiftTarget() {
    if (state.uiHidden || state.isMobile || !state.panel) return 0;
    const w = Math.max(1, state.cssW || window.innerWidth || 1);
    return state.panel.getBoundingClientRect().width / w;
  }

  function updateShiftTarget(snap) {
    state.shiftTarget = computeShiftTarget();
    if (snap) state.shift = state.shiftTarget;
  }

  function applyPanelState() {
    const drawerOpen =
      state.isMobile && state.mobilePanelOpen && !state.uiHidden;
    if (state.panel) {
      state.panel.classList.toggle("is-open", drawerOpen);
      state.panel.inert =
        state.uiHidden || (state.isMobile && !state.mobilePanelOpen);
      state.panel.setAttribute(
        "aria-hidden",
        state.isMobile && !drawerOpen ? "true" : "false",
      );
    }
    if (state.ui) state.ui.inert = state.uiHidden;
    if (state.scrim) state.scrim.classList.toggle("is-open", drawerOpen);
    document.body.classList.toggle("panel-open", drawerOpen);
    if (state.panelToggle) {
      state.panelToggle.setAttribute("aria-expanded", String(drawerOpen));
      state.panelToggle.tabIndex =
        state.isMobile && !drawerOpen && !state.uiHidden ? 0 : -1;
    }
  }

  function setMobilePanelOpen(open) {
    if (!state.isMobile) return;
    if (open) {
      state.mobilePanelOpen = true;
      applyPanelState();
      updateShiftTarget(false);
      if (state.panelClose) state.panelClose.focus({ preventScroll: true });
    } else {
      state.mobilePanelOpen = false;
      if (
        state.panel &&
        state.panel.contains(document.activeElement) &&
        state.panelToggle
      ) {
        state.panelToggle.focus({ preventScroll: true });
      }
      applyPanelState();
      updateShiftTarget(false);
    }
  }

  function setUiHidden(hidden) {
    if (state.uiHidden === hidden) return;
    state.uiHidden = hidden;
    if (hidden) state.mobilePanelOpen = false;
    document.body.classList.toggle("ui-hidden", hidden);
    if (state.restoreBtn) state.restoreBtn.hidden = !hidden;
    applyPanelState();
    updateShiftTarget(false);
    if (hidden) {
      if (state.restoreBtn) state.restoreBtn.focus({ preventScroll: true });
    } else {
      const target = state.isMobile ? state.panelToggle : $("#btnHideUI");
      if (target) target.focus({ preventScroll: true });
    }
  }

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch (err) {
      showToast("当前环境不支持全屏");
    }
  }

  function timestamp() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  }

  function saveImage() {
    if (!state.ready || !state.scene) {
      showToast("渲染尚未就绪");
      return;
    }
    // Re-render immediately so the drawing buffer is valid for capture.
    drawScene();
    const filename = `gargantua-${timestamp()}.png`;
    try {
      state.canvas.toBlob((blob) => {
        if (!blob) {
          showToast("保存失败，请重试");
          return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2500);
        showToast("已保存当前画面（PNG）");
      }, "image/png");
    } catch (err) {
      showToast("当前浏览器不支持导出画面");
    }
  }

  /* ---------------------------------------------------------------------
     Camera update
     --------------------------------------------------------------------- */
  function updateCamera(dt) {
    const minPitch = rad(PARAM_DEFS.elevation.min);
    const maxPitch = rad(PARAM_DEFS.elevation.max);
    const hadInertia =
      Math.abs(state.inertiaYaw) > 0.001 ||
      Math.abs(state.inertiaPitch) > 0.001;

    if (!state.dragging && hadInertia) {
      state.yawTarget += state.inertiaYaw * dt;
      const nextPitch = clamp(
        rad(state.params.elevation) + state.inertiaPitch * dt,
        minPitch,
        maxPitch,
      );
      state.params.elevation = clamp(
        deg(nextPitch),
        PARAM_DEFS.elevation.min,
        PARAM_DEFS.elevation.max,
      );
      setControlDisplay("elevation");

      const decay = Math.exp(-dt * 3.2);
      state.inertiaYaw *= decay;
      state.inertiaPitch *= decay;
      if (Math.abs(state.inertiaYaw) < 0.002) state.inertiaYaw = 0;
      if (Math.abs(state.inertiaPitch) < 0.002) state.inertiaPitch = 0;
      if (state.inertiaYaw === 0 && state.inertiaPitch === 0) scheduleSave();
    }

    if (
      state.autoOrbit &&
      !state.paused &&
      !state.dragging &&
      !state.camAnimating
    ) {
      state.yawTarget += dt * AUTO_ORBIT_RATE * (state.reducedMotion ? 0.4 : 1);
    }

    const targetPitch = rad(state.params.elevation);
    const targetDist = state.params.distance;
    const targetFov = state.params.fov;
    const followRate = state.camAnimating ? 3.2 : state.dragging ? 17 : 11;
    const k = 1 - Math.exp(-dt * followRate);

    state.cam.yaw += (state.yawTarget - state.cam.yaw) * k;
    state.cam.pitch += (targetPitch - state.cam.pitch) * k;
    state.cam.dist += (targetDist - state.cam.dist) * k;
    state.cam.fov += (targetFov - state.cam.fov) * k;

    if (state.camAnimating) {
      const settled =
        Math.abs(state.yawTarget - state.cam.yaw) < 0.006 &&
        Math.abs(targetPitch - state.cam.pitch) < 0.004 &&
        Math.abs(targetDist - state.cam.dist) < 0.06 &&
        Math.abs(targetFov - state.cam.fov) < 0.06;
      if (settled) state.camAnimating = false;
    }
  }

  /* ---------------------------------------------------------------------
     Canvas interaction
     --------------------------------------------------------------------- */
  function onPointerDown(e) {
    if (!state.ready) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    const canvas = state.canvas;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (err) {
      /* ignore */
    }

    const now = performance.now();
    state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: now });
    state.camAnimating = false;
    state.inertiaYaw = 0;
    state.inertiaPitch = 0;

    if (state.pointers.size === 1) {
      state.dragging = true;
      state.dragMode = "rotate";
      state.velYaw = 0;
      state.velPitch = 0;
      state.lastRotateTime = now;
      canvas.classList.add("is-dragging");
    } else if (state.pointers.size === 2) {
      state.dragging = true;
      state.dragMode = "pinch";
      const pts = Array.from(state.pointers.values());
      state.pinchStartDist =
        Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      state.pinchStartRadius = state.params.distance;
      state.velYaw = 0;
      state.velPitch = 0;
    }
  }

  function onPointerMove(e) {
    const p = state.pointers.get(e.pointerId);
    if (!p) return;
    const now = performance.now();
    const prevX = p.x;
    const prevY = p.y;
    const prevT = p.t || now;
    p.x = e.clientX;
    p.y = e.clientY;
    p.t = now;

    if (state.dragMode === "rotate" && state.pointers.size === 1) {
      const dx = e.clientX - prevX;
      const dy = e.clientY - prevY;
      if (dx === 0 && dy === 0) return;

      const dt = Math.max((now - prevT) / 1000, 0.001);
      const yawDelta = -dx * 0.0052;
      const pitchDelta = dy * 0.004;
      state.yawTarget += yawDelta;

      const nextPitch = clamp(
        rad(state.params.elevation) + pitchDelta,
        rad(PARAM_DEFS.elevation.min),
        rad(PARAM_DEFS.elevation.max),
      );
      setElevationFromPitch(nextPitch, true);

      const instYaw = clamp(yawDelta / dt, -6, 6);
      const instPitch = clamp(pitchDelta / dt, -4, 4);
      state.velYaw = lerp(state.velYaw, instYaw, 0.35);
      state.velPitch = lerp(state.velPitch, instPitch, 0.35);
      state.lastRotateTime = now;
      scheduleSave();
    } else if (state.dragMode === "pinch" && state.pointers.size >= 2) {
      const pts = Array.from(state.pointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      setDistanceTarget(state.pinchStartRadius * (state.pinchStartDist / dist));
    }
  }

  function onPointerUp(e) {
    if (!state.pointers.has(e.pointerId)) return;
    const now = performance.now();
    const wasRotating = state.dragMode === "rotate";
    state.pointers.delete(e.pointerId);
    try {
      state.canvas.releasePointerCapture(e.pointerId);
    } catch (err) {
      /* ignore */
    }

    if (state.pointers.size === 0) {
      state.dragging = false;
      state.dragMode = null;
      state.canvas.classList.remove("is-dragging");

      if (wasRotating && now - state.lastRotateTime < 100) {
        state.inertiaYaw = clamp(state.velYaw, -3.2, 3.2);
        state.inertiaPitch = clamp(state.velPitch, -2.0, 2.0);
      } else {
        state.inertiaYaw = 0;
        state.inertiaPitch = 0;
      }
      scheduleSave();
    } else if (state.pointers.size === 1) {
      // One finger lifted after a pinch: continue rotating with the other.
      state.dragMode = "rotate";
      const rest = state.pointers.values().next().value;
      if (rest) rest.t = now;
      state.velYaw = 0;
      state.velPitch = 0;
      state.lastRotateTime = 0;
    }
  }

  function onWheel(e) {
    if (!state.ready) return;
    e.preventDefault();
    let delta = e.deltaY;
    if (e.deltaMode === 1) delta *= 16;
    else if (e.deltaMode === 2) delta *= 400;
    const factor = Math.exp(clamp(delta, -240, 240) * 0.0011);
    state.camAnimating = false;
    state.inertiaYaw = 0;
    state.inertiaPitch = 0;
    setDistanceTarget(state.params.distance * factor);
  }

  /* ---------------------------------------------------------------------
     Event binding
     --------------------------------------------------------------------- */
  function bindUI() {
    state.presetGrid.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-preset]");
      if (btn) applyPreset(btn.dataset.preset, true);
    });

    state.panelBody.addEventListener("click", (e) => {
      const qualityBtn = e.target.closest("[data-quality]");
      if (qualityBtn) {
        setQuality(qualityBtn.dataset.quality);
        return;
      }
      if (e.target.closest("#btnResetAll")) {
        resetAll();
        return;
      }
      if (e.target.closest("#panelClose")) closeMobilePanel();
    });

    state.panelBody.addEventListener("input", (e) => {
      const el = e.target;
      if (el && el.matches && el.matches("input.range")) {
        handleParamInput(el.dataset.param, parseFloat(el.value), true);
      }
    });

    state.panelBody.addEventListener("change", (e) => {
      const el = e.target;
      if (el && el.id === "ctl-autoOrbit") {
        state.autoOrbit = el.checked;
        scheduleSave();
      }
    });

    state.panelToggle.addEventListener("click", () => setMobilePanelOpen(true));
    state.scrim.addEventListener("click", () => setMobilePanelOpen(false));
    state.restoreBtn.addEventListener("click", () => setUiHidden(false));
    $("#btnHideUI").addEventListener("click", () => setUiHidden(true));
    state.btnPause.addEventListener("click", () => togglePaused(true));
    $("#btnResetView").addEventListener("click", () => resetView(true));
    $("#btnSave").addEventListener("click", saveImage);
    state.btnFullscreen.addEventListener("click", toggleFullscreen);
    document.addEventListener("fullscreenchange", updateFullscreenUI);
  }

  function bindCanvas() {
    const canvas = state.canvas;
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("dblclick", (e) => {
      e.preventDefault();
      resetView(true);
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      state.contextLost = true;
      showFatalError(
        new Error(
          "WebGL 上下文丢失（显卡驱动重置或显存不足）。刷新页面即可重新初始化。",
        ),
      );
    });
  }

  function isFormField(target) {
    if (!target || !target.tagName) return false;
    const tag = target.tagName;
    return (
      tag === "INPUT" ||
      tag === "SELECT" ||
      tag === "TEXTAREA" ||
      target.isContentEditable === true
    );
  }

  function bindKeyboard() {
    window.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key;
      const target = e.target;
      const tag = target && target.tagName;

      if (key === "Escape") {
        if (state.uiHidden) {
          setUiHidden(false);
        } else if (state.isMobile && state.mobilePanelOpen) {
          closeMobilePanel();
        }
        return;
      }

      if (isFormField(target)) return;
      if (tag === "BUTTON" && (key === " " || key === "Enter")) return;

      if (key === " " || e.code === "Space") {
        e.preventDefault();
        togglePaused(true);
        return;
      }
      if (key === "r" || key === "R") {
        e.preventDefault();
        resetView(true);
        return;
      }
      if (key === "h" || key === "H") {
        e.preventDefault();
        setUiHidden(!state.uiHidden);
        return;
      }
      if (key === "f" || key === "F") {
        e.preventDefault();
        toggleFullscreen();
        return;
      }
      if (key === "ArrowLeft" || key === "ArrowRight") {
        e.preventDefault();
        state.yawTarget += key === "ArrowLeft" ? -0.14 : 0.14;
        state.camAnimating = false;
        state.inertiaYaw = 0;
        state.inertiaPitch = 0;
        scheduleSave();
        return;
      }
      if (key === "ArrowUp" || key === "ArrowDown") {
        e.preventDefault();
        const delta = key === "ArrowUp" ? 0.09 : -0.09;
        state.camAnimating = false;
        state.inertiaYaw = 0;
        state.inertiaPitch = 0;
        const nextPitch = clamp(
          rad(state.params.elevation) + delta,
          rad(PARAM_DEFS.elevation.min),
          rad(PARAM_DEFS.elevation.max),
        );
        setElevationFromPitch(nextPitch, true);
        scheduleSave();
        return;
      }
      if (key === "+" || key === "=") {
        e.preventDefault();
        state.inertiaYaw = 0;
        state.inertiaPitch = 0;
        setDistanceTarget(state.params.distance * 0.9);
        return;
      }
      if (key === "-" || key === "_") {
        e.preventDefault();
        state.inertiaYaw = 0;
        state.inertiaPitch = 0;
        setDistanceTarget(state.params.distance * 1.1);
      }
    });
  }

  function closeMobilePanel() {
    setMobilePanelOpen(false);
  }

  /* ---------------------------------------------------------------------
     WebGL helpers
     --------------------------------------------------------------------- */
  function showFatalError(error) {
    state.contextLost = true;
    const box = $("#errorBox");
    const loader = $("#loader");
    if (loader) loader.classList.add("is-done");
    if (box) box.hidden = false;
    const message =
      error && error.message ? String(error.message) : String(error);
    const msgEl = $("#errorMessage");
    const detailEl = $("#errorDetail");
    if (msgEl) msgEl.textContent = message.slice(0, 320);
    if (detailEl)
      detailEl.textContent =
        error && error.detail ? String(error.detail).slice(0, 2600) : "";
    console.error("[Gargantua]", error);
  }

  function compileShader(gl, type, source, label) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || "unknown shader compile error";
      gl.deleteShader(shader);
      const err = new Error(label + " 编译失败：" + log.split("\n")[0]);
      err.detail = log;
      throw err;
    }
    return shader;
  }

  function createProgram(gl, vertexSource, fragmentSource, label) {
    const vs = compileShader(
      gl,
      gl.VERTEX_SHADER,
      vertexSource,
      label + " vertex",
    );
    const fs = compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      fragmentSource,
      label + " fragment",
    );
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) || "unknown program link error";
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      const err = new Error(label + " 链接失败：" + log.split("\n")[0]);
      err.detail = log;
      throw err;
    }
    gl.detachShader(program, vs);
    gl.detachShader(program, fs);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return program;
  }

  function collectUniforms(gl, program, names) {
    const result = {};
    for (const name of names)
      result[name] = gl.getUniformLocation(program, name);
    return result;
  }

  function initPrograms(gl) {
    const S = window.BH_SHADERS;
    if (!S) throw new Error("着色器脚本未加载（shaders.js）");
    const programs = {
      star: createProgram(gl, S.VERT, S.STAR_FRAG, "星空生成器"),
      scene: createProgram(gl, S.VERT, S.SCENE_FRAG, "测地线场景"),
      prefilter: createProgram(gl, S.VERT, S.PREFILTER_FRAG, "辉光提取"),
      downsample: createProgram(gl, S.VERT, S.DOWNSAMPLE_FRAG, "辉光降采样"),
      upsample: createProgram(gl, S.VERT, S.UPSAMPLE_FRAG, "辉光升采样"),
      composite: createProgram(gl, S.VERT, S.COMPOSITE_FRAG, "最终合成"),
    };
    const uniforms = {
      star: collectUniforms(gl, programs.star, ["uSize", "uFace"]),
      scene: collectUniforms(gl, programs.scene, [
        "uResolution",
        "uStars",
        "uNoise",
        "uCamPos",
        "uCamRight",
        "uCamUp",
        "uCamForward",
        "uTanHalfFov",
        "uShift",
        "uFlowTime",
        "uSimTime",
        "uLensing",
        "uPhotonRing",
        "uInner",
        "uOuter",
        "uDiskBrightness",
        "uTemperature",
        "uTurbulence",
        "uDoppler",
        "uBacklight",
        "uSteps",
        "uStepScale",
      ]),
      prefilter: collectUniforms(gl, programs.prefilter, [
        "uTexture",
        "uTexel",
        "uThreshold",
        "uKnee",
      ]),
      downsample: collectUniforms(gl, programs.downsample, [
        "uTexture",
        "uTexel",
      ]),
      upsample: collectUniforms(gl, programs.upsample, ["uTexture", "uTexel"]),
      composite: collectUniforms(gl, programs.composite, [
        "uScene",
        "uBloom",
        "uExposure",
        "uBloomStrength",
        "uVignette",
        "uGrain",
        "uTime",
        "uShift",
      ]),
    };
    state.programs = programs;
    state.uniforms = uniforms;
  }

  /* ---------------------------------------------------------------------
     Tileable 3D noise volume (64³ RGBA8), generated on the CPU at startup.
     R: broad clouds  G: filaments  B: fine grain  A: haze / dust lanes
     --------------------------------------------------------------------- */
  function hashInt(x, y, z, seed) {
    let h =
      Math.imul(x | 0, 0x27d4eb2d) ^
      Math.imul(y | 0, 0x165667b1) ^
      Math.imul(z | 0, 0x9e3779b1) ^
      Math.imul(seed | 0, 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }

  function buildLattice(period, seed) {
    const n = period * period * period;
    const lat = new Float32Array(n);
    let idx = 0;
    for (let z = 0; z < period; z++) {
      for (let y = 0; y < period; y++) {
        for (let x = 0; x < period; x++) {
          lat[idx++] = hashInt(x, y, z, seed);
        }
      }
    }
    return lat;
  }

  function sampleLattice(lat, p, x, y, z) {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const z0 = Math.floor(z);
    let tx = x - x0;
    let ty = y - y0;
    let tz = z - z0;
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    tz = tz * tz * (3 - 2 * tz);

    const xa = x0 % p;
    const xb = (xa + 1) % p;
    const ya = y0 % p;
    const yb = (ya + 1) % p;
    const za = z0 % p;
    const zb = (za + 1) % p;

    const p2 = p * p;
    const z0p = za * p2;
    const z1p = zb * p2;
    const y0p = ya * p;
    const y1p = yb * p;

    const c000 = lat[z0p + y0p + xa];
    const c100 = lat[z0p + y0p + xb];
    const c010 = lat[z0p + y1p + xa];
    const c110 = lat[z0p + y1p + xb];
    const c001 = lat[z1p + y0p + xa];
    const c101 = lat[z1p + y0p + xb];
    const c011 = lat[z1p + y1p + xa];
    const c111 = lat[z1p + y1p + xb];

    const x00 = c000 + (c100 - c000) * tx;
    const x10 = c010 + (c110 - c010) * tx;
    const x01 = c001 + (c101 - c001) * tx;
    const x11 = c011 + (c111 - c011) * tx;
    const y0v = x00 + (x10 - x00) * ty;
    const y1v = x01 + (x11 - x01) * ty;
    return y0v + (y1v - y0v) * tz;
  }

  function buildNoiseVolume(size) {
    const channels = [
      { base: 3, octaves: 4, persistence: 0.55, seed: 11, contrast: 1.55 },
      { base: 5, octaves: 3, persistence: 0.56, seed: 29, contrast: 1.68 },
      { base: 8, octaves: 3, persistence: 0.5, seed: 47, contrast: 1.8 },
      { base: 4, octaves: 3, persistence: 0.6, seed: 71, contrast: 1.45 },
    ];
    const count = size * size * size;
    const out = new Uint8Array(count * 4);

    for (let c = 0; c < channels.length; c++) {
      const ch = channels[c];
      const raw = new Float32Array(count);
      let ampSum = 0;
      let amp = 1;

      for (let o = 0; o < ch.octaves; o++) {
        const period = ch.base << o;
        const lattice = buildLattice(period, ch.seed + o * 101);
        const step = period / size;
        let idx = 0;
        for (let z = 0; z < size; z++) {
          const fz = (z + 0.5) * step;
          for (let y = 0; y < size; y++) {
            const fy = (y + 0.5) * step;
            for (let x = 0; x < size; x++) {
              raw[idx++] +=
                sampleLattice(lattice, period, (x + 0.5) * step, fy, fz) * amp;
            }
          }
        }
        ampSum += amp;
        amp *= ch.persistence;
      }

      let mean = 0;
      for (let i = 0; i < count; i++) {
        raw[i] /= ampSum;
        mean += raw[i];
      }
      mean /= count;

      let variance = 0;
      for (let i = 0; i < count; i++) {
        const d = raw[i] - mean;
        variance += d * d;
      }
      variance /= count;
      const std = Math.sqrt(variance) || 1;
      const gain = (0.225 * ch.contrast) / std;

      for (let i = 0; i < count; i++) {
        const mapped = clamp(0.5 + (raw[i] - mean) * gain, 0, 1);
        out[i * 4 + c] = Math.round(mapped * 255);
      }
    }
    return out;
  }

  function createNoiseTexture(gl) {
    const bytes = buildNoiseVolume(NOISE_SIZE);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.REPEAT);
    gl.texImage3D(
      gl.TEXTURE_3D,
      0,
      gl.RGBA8,
      NOISE_SIZE,
      NOISE_SIZE,
      NOISE_SIZE,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      bytes,
    );
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    return tex;
  }

  /* ---------------------------------------------------------------------
     Cubemap starfield
     --------------------------------------------------------------------- */
  function generateStarCubemap(gl) {
    const size = STAR_CUBE_SIZE;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
    gl.texParameteri(
      gl.TEXTURE_CUBE_MAP,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);

    for (let face = 0; face < 6; face++) {
      gl.texImage2D(
        gl.TEXTURE_CUBE_MAP_POSITIVE_X + face,
        0,
        gl.RGBA8,
        size,
        size,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null,
      );
    }

    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, size, size);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(state.programs.star);
    gl.uniform1f(state.uniforms.star.uSize, size);

    for (let face = 0; face < 6; face++) {
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_CUBE_MAP_POSITIVE_X + face,
        tex,
        0,
      );
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (status !== gl.FRAMEBUFFER_COMPLETE) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.deleteFramebuffer(fbo);
        gl.deleteTexture(tex);
        throw new Error(
          "星空立方体贴图帧缓冲不完整 (0x" + status.toString(16) + ")",
        );
      }
      gl.uniform1i(state.uniforms.star.uFace, face);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);

    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    if (aniso) {
      const maxAniso =
        gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1;
      gl.texParameterf(
        gl.TEXTURE_CUBE_MAP,
        aniso.TEXTURE_MAX_ANISOTROPY_EXT,
        Math.min(8, maxAniso),
      );
    }
    return tex;
  }

  /* ---------------------------------------------------------------------
     HDR render targets & bloom chain
     --------------------------------------------------------------------- */
  function probeHdr(gl) {
    const floatExt = gl.getExtension("EXT_color_buffer_float");
    const halfExt = gl.getExtension("EXT_color_buffer_half_float");
    if (!floatExt && !halfExt) return false;

    let tex = null;
    let fbo = null;
    let ok = false;
    try {
      tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA16F,
        4,
        4,
        0,
        gl.RGBA,
        gl.HALF_FLOAT,
        null,
      );
      fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        tex,
        0,
      );
      ok =
        gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    } catch {
      ok = false;
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (fbo) gl.deleteFramebuffer(fbo);
      if (tex) gl.deleteTexture(tex);
    }
    return ok;
  }

  function createTarget(gl, w, h, useHdr) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (useHdr) {
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA16F,
        w,
        h,
        0,
        gl.RGBA,
        gl.HALF_FLOAT,
        null,
      );
    } else {
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        w,
        h,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null,
      );
    }
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0,
    );
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
      throw new Error("离屏帧缓冲不完整 (0x" + status.toString(16) + ")");
    }
    return { tex, fbo, w, h };
  }

  function releaseTargets() {
    const gl = state.gl;
    if (!gl) return;
    if (state.scene) {
      gl.deleteFramebuffer(state.scene.fbo);
      gl.deleteTexture(state.scene.tex);
      state.scene = null;
    }
    for (const target of state.bloom) {
      gl.deleteFramebuffer(target.fbo);
      gl.deleteTexture(target.tex);
    }
    state.bloom = [];
  }

  function allocateTargets(useHdr) {
    const gl = state.gl;
    state.bloom = [];
    state.scene = createTarget(gl, state.rw, state.rh, useHdr);
    let w = state.rw;
    let h = state.rh;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      w = Math.max(2, w >> 1);
      h = Math.max(2, h >> 1);
      state.bloom.push(createTarget(gl, w, h, useHdr));
    }
  }

  function recreateRenderTargets() {
    releaseTargets();
    try {
      allocateTargets(state.useHdr);
    } catch {
      releaseTargets();
      if (state.useHdr) {
        state.useHdr = false;
        allocateTargets(false);
      } else {
        throw new Error("无法创建渲染目标");
      }
    }
  }

  function resizeViewport(snap) {
    const w = Math.max(1, state.stage.clientWidth || window.innerWidth || 1);
    const h = Math.max(1, state.stage.clientHeight || window.innerHeight || 1);
    state.cssW = w;
    state.cssH = h;
    if (!state.ready || !state.gl) return;

    const q = QUALITY[state.quality];
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let scale = q.scale * dpr;
    const total = w * h;
    if (total * scale * scale > q.budget) scale = Math.sqrt(q.budget / total);
    scale = Math.min(scale, 2.0);

    const rw = Math.max(2, Math.round(w * scale));
    const rh = Math.max(2, Math.round(h * scale));
    const changed = rw !== state.rw || rh !== state.rh;

    if (changed) {
      state.rw = rw;
      state.rh = rh;
      state.canvas.width = rw;
      state.canvas.height = rh;
      recreateRenderTargets();
      if (state.statResolution)
        state.statResolution.textContent = rw + "×" + rh;
    }
    updateShiftTarget(snap || !changed);
  }

  /* ---------------------------------------------------------------------
     Frame rendering
     --------------------------------------------------------------------- */
  function drawScene() {
    const gl = state.gl;
    if (!gl || !state.ready || !state.scene || !state.bloom.length) return;

    const q = QUALITY[state.quality];
    const p = state.params;
    const yaw = state.cam.yaw;
    const pitch = state.cam.pitch;
    const dist = state.cam.dist;

    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const sy = Math.sin(yaw);
    const cy = Math.cos(yaw);

    const px = dist * cp * sy;
    const py = dist * sp;
    const pz = dist * cp * cy;
    const inv = 1 / Math.max(dist, 0.0001);
    const fx = -px * inv;
    const fy = -py * inv;
    const fz = -pz * inv;

    // right = normalize(cross(forward, worldUp)); up = cross(right, forward)
    const rl = Math.hypot(fz, fx) || 1;
    const rx = -fz / rl;
    const ry = 0;
    const rz = fx / rl;
    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;

    const aspect = state.rw / state.rh;
    const fovAdapt = clamp(
      FOV_PORTRAIT_ASPECT / Math.max(aspect, 0.01),
      1,
      FOV_PORTRAIT_MAX,
    );
    const tanHalf = Math.tan(rad(state.cam.fov) * 0.5) * fovAdapt;
    const US = state.uniforms.scene;

    gl.bindVertexArray(state.vao);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, state.scene.fbo);
    gl.viewport(0, 0, state.rw, state.rh);
    gl.useProgram(state.programs.scene);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, state.starTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, state.noiseTex);
    gl.uniform1i(US.uStars, 0);
    gl.uniform1i(US.uNoise, 1);
    gl.uniform2f(US.uResolution, state.rw, state.rh);
    gl.uniform3f(US.uCamPos, px, py, pz);
    gl.uniform3f(US.uCamRight, rx, ry, rz);
    gl.uniform3f(US.uCamUp, ux, uy, uz);
    gl.uniform3f(US.uCamForward, fx, fy, fz);
    gl.uniform1f(US.uTanHalfFov, tanHalf);
    gl.uniform1f(US.uShift, state.shift);
    gl.uniform1f(US.uFlowTime, state.flowTime);
    gl.uniform1f(US.uSimTime, state.simTime);
    gl.uniform1f(US.uLensing, p.lensing);
    gl.uniform1f(US.uPhotonRing, p.photonRing);
    gl.uniform1f(US.uInner, p.innerRadius);
    gl.uniform1f(US.uOuter, p.outerRadius);
    gl.uniform1f(US.uDiskBrightness, p.diskBrightness);
    gl.uniform1f(US.uTemperature, p.temperature);
    gl.uniform1f(US.uTurbulence, p.turbulence);
    gl.uniform1f(US.uDoppler, p.doppler);
    gl.uniform1f(US.uBacklight, p.starlight * 1.08);
    gl.uniform1i(US.uSteps, q.steps);
    gl.uniform1f(US.uStepScale, q.stepScale);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const bloom = state.bloom;

    // 1. Bright-pass prefilter into half resolution.
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloom[0].fbo);
    gl.viewport(0, 0, bloom[0].w, bloom[0].h);
    gl.useProgram(state.programs.prefilter);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, state.scene.tex);
    const UP = state.uniforms.prefilter;
    gl.uniform1i(UP.uTexture, 0);
    gl.uniform2f(UP.uTexel, 1 / state.scene.w, 1 / state.scene.h);
    gl.uniform1f(UP.uThreshold, 0.82);
    gl.uniform1f(UP.uKnee, 0.45);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. Downsample chain.
    gl.useProgram(state.programs.downsample);
    const UD = state.uniforms.downsample;
    gl.uniform1i(UD.uTexture, 0);
    for (let i = 1; i < bloom.length; i++) {
      const src = bloom[i - 1];
      const dst = bloom[i];
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
      gl.viewport(0, 0, dst.w, dst.h);
      gl.bindTexture(gl.TEXTURE_2D, src.tex);
      gl.uniform2f(UD.uTexel, 1 / src.w, 1 / src.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // 3. Upsample chain, accumulating back into larger levels.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(state.programs.upsample);
    const UU = state.uniforms.upsample;
    gl.uniform1i(UU.uTexture, 0);
    for (let i = bloom.length - 2; i >= 0; i--) {
      const src = bloom[i + 1];
      const dst = bloom[i];
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
      gl.viewport(0, 0, dst.w, dst.h);
      gl.bindTexture(gl.TEXTURE_2D, src.tex);
      gl.uniform2f(UU.uTexel, 1 / src.w, 1 / src.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);

    // 4. Composite, tone-map and present.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, state.rw, state.rh);
    gl.useProgram(state.programs.composite);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, state.scene.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bloom[0].tex);
    const UC = state.uniforms.composite;
    gl.uniform1i(UC.uScene, 0);
    gl.uniform1i(UC.uBloom, 1);
    gl.uniform1f(UC.uExposure, p.exposure);
    gl.uniform1f(UC.uBloomStrength, p.bloom * 0.62);
    gl.uniform1f(UC.uVignette, 0.36);
    gl.uniform1f(UC.uGrain, 0.022);
    gl.uniform1f(UC.uTime, state.simTime);
    gl.uniform1f(UC.uShift, state.shift);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
  }

  function updateTelemetry(dt, rawDt) {
    state.statsAccum += dt;
    if (state.statsAccum >= 0.1) {
      state.statsAccum = 0;
      if (state.statDistance)
        state.statDistance.textContent = state.cam.dist.toFixed(1) + " Rs";
      if (state.statElevation) {
        state.statElevation.textContent =
          deg(state.cam.pitch).toFixed(1).replace("-", "−") + "°";
      }
    }

    state.frames += 1;
    state.fpsAccum += rawDt;
    if (state.fpsAccum >= 0.5) {
      const fps = state.frames / state.fpsAccum;
      state.fpsSmooth = lerp(state.fpsSmooth, fps, 0.55);
      if (state.statFps) {
        state.statFps.textContent = Math.round(state.fpsSmooth) + " FPS";
        state.statFps.classList.toggle("is-low", state.fpsSmooth < 28);
      }
      state.frames = 0;
      state.fpsAccum = 0;
    }
  }

  function firstFramePresented() {
    const loader = $("#loader");
    document.body.classList.add("is-ready");
    if (!loader) return;
    requestAnimationFrame(() => {
      loader.classList.add("is-done");
      setTimeout(() => {
        if (loader.parentNode) loader.parentNode.removeChild(loader);
      }, 900);
    });
  }

  function frame(now) {
    if (state.contextLost) return;
    requestAnimationFrame(frame);

    const rawDt = Math.max((now - state.lastTime) / 1000, 0.0001);
    const dt = Math.min(rawDt, 0.05);
    state.lastTime = now;
    if (!state.ready) return;

    if (!state.paused) {
      state.simTime += dt;
      state.flowTime += dt * state.params.flowSpeed;
    }

    updateCamera(dt);
    const shiftK = 1 - Math.exp(-dt * 10);
    state.shift += (state.shiftTarget - state.shift) * shiftK;

    drawScene();
    updateTelemetry(dt, rawDt);

    if (state.firstFrame) {
      state.firstFrame = false;
      firstFramePresented();
    }
  }

  function startEngine() {
    const canvas = state.canvas;
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    });
    if (!gl) {
      const err = new Error("当前浏览器或显卡环境未能创建 WebGL2 上下文。");
      err.detail =
        "请使用最新版 Chrome / Edge / Firefox / Safari，并确认浏览器已开启硬件加速。";
      throw err;
    }
    state.gl = gl;

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(true, true, true, true);

    state.vao = gl.createVertexArray();
    gl.bindVertexArray(state.vao);

    initPrograms(gl);
    state.useHdr = probeHdr(gl);
    state.noiseTex = createNoiseTexture(gl);
    state.starTex = generateStarCubemap(gl);

    state.ready = true;
    resizeViewport(true);
    state.lastTime = performance.now();
    requestAnimationFrame(frame);
  }

  /* ---------------------------------------------------------------------
     Layout, boot
     --------------------------------------------------------------------- */
  function bindLayout() {
    let raf = 0;
    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        resizeViewport(false);
      });
    };
    const syncMode = () => {
      const mobile = window.matchMedia("(max-width: 980px)").matches;
      if (mobile === state.isMobile) return;
      state.isMobile = mobile;
      state.mobilePanelOpen = false;
      if (
        state.panel &&
        state.panel.contains(document.activeElement) &&
        state.panelToggle
      ) {
        state.panelToggle.focus({ preventScroll: true });
      }
      applyPanelState();
      updateShiftTarget(false);
    };

    window.addEventListener(
      "resize",
      () => {
        syncMode();
        schedule();
      },
      { passive: true },
    );
    window.addEventListener("orientationchange", () => {
      setTimeout(() => {
        syncMode();
        schedule();
      }, 150);
    });
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(schedule);
      ro.observe(state.stage);
    }
    if (window.matchMedia) {
      const mq = window.matchMedia("(max-width: 980px)");
      const onChange = () => {
        syncMode();
        schedule();
      };
      if (mq.addEventListener) mq.addEventListener("change", onChange);
      else if (mq.addListener) mq.addListener(onChange);
    }
  }

  function init() {
    cacheElements();
    state.isMobile = !!(
      window.matchMedia && window.matchMedia("(max-width: 980px)").matches
    );

    buildPresets();
    buildGroups();
    bindUI();
    bindCanvas();
    bindKeyboard();
    loadSavedState();
    syncAllControls();
    updateFullscreenUI();
    applyPanelState();
    bindLayout();

    // Let the loading screen paint before the synchronous texture baking starts.
    requestAnimationFrame(() => {
      setTimeout(() => {
        try {
          startEngine();
        } catch (err) {
          showFatalError(err);
        }
      }, 40);
    });
  }

  init();
})();
