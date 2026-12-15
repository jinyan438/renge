/* Gargantua black hole — GLSL ES 3.00 shader sources.
   All rendering is done in WebGL2 without external libraries. */
(function () {
  "use strict";

  const VERT = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  /* ---------------------------------------------------------------------
     Procedural deep-sky cubemap: stars, Milky Way band, dust & nebulae.
     Rendered once on the GPU into six 1024² faces, then mip-mapped.
     --------------------------------------------------------------------- */
  const STAR_FRAG = `#version 300 es
precision highp float;
precision highp int;

uniform float uSize;
uniform int uFace;
out vec4 outColor;

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash13(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash13(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
    mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
    f.z
  );
}

float fbm4(vec3 p) {
  float sum = 0.0;
  float amp = 0.5;
  vec3 q = p;
  for (int i = 0; i < 4; i++) {
    sum += amp * noise3(q);
    q = q * 2.03 + vec3(11.7, 5.3, 9.1);
    amp *= 0.5;
  }
  return sum / 0.9375;
}

float fbm3(vec3 p) {
  float sum = 0.0;
  float amp = 0.5;
  vec3 q = p;
  for (int i = 0; i < 3; i++) {
    sum += amp * noise3(q);
    q = q * 2.07 + vec3(7.1, 13.3, 4.7);
    amp *= 0.5;
  }
  return sum / 0.875;
}

vec3 faceDirection(int face, vec2 st) {
  if (face == 0) return normalize(vec3(1.0, -st.y, -st.x));
  if (face == 1) return normalize(vec3(-1.0, -st.y, st.x));
  if (face == 2) return normalize(vec3(st.x, 1.0, st.y));
  if (face == 3) return normalize(vec3(st.x, -1.0, -st.y));
  if (face == 4) return normalize(vec3(st.x, -st.y, 1.0));
  return normalize(vec3(-st.x, -st.y, -1.0));
}

vec3 starLayer(vec3 dir, float scale, float density, float rMin, float rMax,
               float intensity, float seed, float bandBoost) {
  vec3 p = dir * scale + vec3(seed * 7.13, seed * 3.71, seed * 5.27);
  vec3 cell = floor(p);
  vec3 f = fract(p);
  vec3 h = hash33(cell);
  vec3 h2 = hash33(cell + vec3(19.19, 7.77, 3.33));

  float limit = clamp(density * (1.0 + bandBoost), 0.0, 1.0);
  float present = step(h.x, limit);

  vec3 center = vec3(0.24) + 0.52 * h2;
  float d = length(f - center);
  float rad = mix(rMin, rMax, h.y * h.y);
  float core = 1.0 - smoothstep(0.0, rad, d);
  core = core * core;
  float halo = exp(-(d * d) / max(rad * rad * 7.0, 1e-6)) * 0.13;

  vec3 edgeDist = min(f, 1.0 - f);
  float edge = smoothstep(0.0, 0.09, min(edgeDist.x, min(edgeDist.y, edgeDist.z)));

  float mag = pow(h.z, 4.0);
  float brightness = present * (core * (0.34 + 1.35 * mag) + halo * (0.22 + 0.7 * mag));
  brightness *= edge * intensity;

  vec3 tint = mix(vec3(1.0, 0.58, 0.32), vec3(0.62, 0.78, 1.0), smoothstep(0.15, 0.85, h2.z));
  tint = mix(vec3(1.0, 0.93, 0.84), tint, 0.78);
  return tint * brightness;
}

void main() {
  vec2 st = (gl_FragCoord.xy / uSize) * 2.0 - 1.0;
  vec3 dir = faceDirection(uFace, st);

  // A tilted galactic plane crossing the sky behind the default view.
  vec3 bn = normalize(vec3(0.58, 0.72, 0.18));
  float lat = dot(dir, bn);
  float bandWide = exp(-(lat * lat) / (0.34 * 0.34));
  float bandCore = exp(-(lat * lat) / (0.13 * 0.13));

  float f1 = fbm4(dir * 2.25 + vec3(1.7, 9.2, 4.4));
  float f2 = fbm3(dir * 5.4 + vec3(8.3, 2.8, 6.1));
  float f3 = fbm3(dir * 9.0 + vec3(4.9, 12.3, 1.1));
  float cloud = smoothstep(0.26, 0.8, f1 * 0.68 + f2 * 0.32);
  float dust = smoothstep(0.42, 0.7, f3);

  float milky = (bandWide * 0.34 + bandCore * 0.8) * (0.32 + 0.9 * cloud);
  milky *= 1.0 - 0.5 * dust * (0.35 + 0.65 * bandCore);

  vec3 nebula = vec3(0.105, 0.15, 0.33) * milky * 0.6;
  nebula += vec3(0.40, 0.23, 0.11) * bandCore * (0.22 + 0.78 * cloud) * 0.44;
  nebula += vec3(0.75, 0.72, 0.68) * milky * 0.08;
  nebula += vec3(0.075, 0.10, 0.24) * smoothstep(0.46, 0.86, f1) * (1.0 - bandWide * 0.45) * 0.42;
  nebula += vec3(0.16, 0.075, 0.18) * smoothstep(0.5, 0.86, f2) * smoothstep(0.3, 0.8, f1) * 0.16;

  float boost = bandWide * 1.55;
  vec3 stars = vec3(0.0);
  stars += starLayer(dir, 36.0, 0.10, 0.055, 0.105, 1.00, 1.0, boost);
  stars += starLayer(dir, 64.0, 0.14, 0.055, 0.100, 0.86, 2.0, boost);
  stars += starLayer(dir, 100.0, 0.17, 0.060, 0.100, 0.62, 3.0, boost * 1.25);
  stars += starLayer(dir, 150.0, 0.22, 0.085, 0.140, 0.36, 4.0, boost * 1.5);

  vec3 col = clamp(nebula + stars, 0.0, 1.0);
  float dither = hash13(vec3(gl_FragCoord.xy, float(uFace) + 1.0)) - 0.5;
  col = max(col + dither / 255.0, 0.0);
  outColor = vec4(col, 1.0);
}`;

  /* ---------------------------------------------------------------------
     Main pass: Schwarzschild null-geodesic ray integration + thin disk.
     Equation of motion (rs = 1, units of Rs):
       d²x/dλ² = -1.5 * lensing * h² * x / r⁵
     integrated with velocity Verlet. Disk crossings are detected exactly
     within each step by linear interpolation. Lensing = 1 is physical GR.
     --------------------------------------------------------------------- */
  const SCENE_FRAG = `#version 300 es
precision highp float;
precision highp samplerCube;
precision highp sampler3D;

out vec4 fragColor;

uniform vec2 uResolution;
uniform samplerCube uStars;
uniform sampler3D uNoise;

uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamForward;
uniform float uTanHalfFov;
uniform float uShift;
uniform float uFlowTime;
uniform float uSimTime;

uniform float uLensing;
uniform float uPhotonRing;
uniform float uInner;
uniform float uOuter;
uniform float uDiskBrightness;
uniform float uTemperature;
uniform float uTurbulence;
uniform float uDoppler;
uniform float uBacklight;
uniform int uSteps;
uniform float uStepScale;

const float ESCAPE_RADIUS = 44.0;
const float CAPTURE_RADIUS = 0.98;

vec3 blackbody(float kelvin) {
  float t = clamp(kelvin, 1000.0, 40000.0) / 100.0;
  float r;
  float g;
  float b;
  if (t <= 66.0) {
    r = 255.0;
    g = 99.4708025861 * log(t) - 161.1195681661;
    if (t <= 19.0) {
      b = 0.0;
    } else {
      b = 138.5177312231 * log(t - 10.0) - 305.0447927307;
    }
  } else {
    r = 329.698727446 * pow(t - 60.0, -0.1332047592);
    g = 288.1221695283 * pow(t - 60.0, -0.0755148492);
    b = 255.0;
  }
  vec3 col = clamp(vec3(r, g, b) / 255.0, 0.0, 1.0);
  col = pow(col, vec3(2.2));
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = max(mix(vec3(luma), col, 1.22), 0.0);
  return col;
}

vec3 diskEmission(vec3 hit, vec3 rayDir, float r, out float cover) {
  float width = max(uOuter - uInner, 0.01);
  float x = (r - uInner) / width;
  float tNorm = pow(clamp(uInner / r, 0.0, 1.0), 0.68);
  float logR = log(r);
  float theta = atan(hit.z, hit.x);

  // Keplerian shear: angular speed falls with r^(3/2). uFlowTime is
  // accumulated in JS so changing speed never causes a phase jump.
  float omega = 0.34 * pow(3.0 / r, 1.5);
  float phase = uFlowTime * omega;

  float a1 = theta + phase;
  float a2 = theta + phase * 1.035 + 0.30 * logR + 1.40;
  float a3 = theta + phase * 1.080 + 0.62 * logR + 2.60;
  float a4 = theta + phase * 0.970 - 0.18 * logR + 4.10;

  vec4 nz = vec4(
    texture(uNoise, vec3(cos(a1) * 0.55, sin(a1) * 0.55, logR * 0.55 + 0.17)).r,
    texture(uNoise, vec3(cos(a2) * 0.90, sin(a2) * 0.90, logR * 0.90 + 0.53)).g,
    texture(uNoise, vec3(cos(a3) * 1.35, sin(a3) * 1.35, logR * 1.35 + 0.31)).b,
    texture(uNoise, vec3(cos(a4) * 0.75, sin(a4) * 0.75, logR * 0.75 + 0.71)).a
  );

  float turb = clamp(uTurbulence, 0.0, 2.0);
  float cloud = mix(0.55, nz.x, turb);
  float streak = mix(0.55, nz.y, turb);
  float grain = mix(0.55, nz.z, turb);
  float haze = mix(0.55, nz.w, turb);

  float filaments = smoothstep(0.24, 0.78, streak);
  float lanes = smoothstep(0.16, 0.62, haze);
  float banding = 0.84 + 0.16 * sin(logR * 23.0 + streak * 5.0 + theta * 2.0);
  float density = (0.45 + 0.75 * cloud)
                * (0.32 + 0.98 * filaments)
                * (0.62 + 0.46 * grain)
                * mix(0.56, 1.0, lanes)
                * banding;

  float envIn = smoothstep(0.0, 0.055, x);
  float envOut = 1.0 - smoothstep(0.35, 1.0, x);
  float envelope = envIn * envOut;

  // Relativistic Doppler beaming from orbital speed v = sqrt(0.5 / r).
  float tempNow = uTemperature * mix(0.56, 1.48, tNorm);
  float beta = clamp(sqrt(0.5 / r), 0.0, 0.72);
  vec2 tang = normalize(vec2(hit.z, -hit.x));
  vec2 obs = normalize(-rayDir.xz + vec2(1e-5, 0.0));
  float cosT = dot(tang, obs);
  float gamma = inversesqrt(max(1.0 - beta * beta, 0.05));
  float dopp = 1.0 / (gamma * (1.0 - beta * cosT));
  float dStrength = clamp(uDoppler, 0.0, 1.0);
  float boost = pow(clamp(dopp, 0.2, 5.0), 3.0 * dStrength);
  float shift = mix(1.0, dopp, 0.55 * dStrength);
  tempNow *= clamp(shift, 0.62, 1.65);
  vec3 bb = blackbody(tempNow);

  float radial = mix(0.38, 1.0, pow(tNorm, 1.5));
  float lum = uDiskBrightness * (0.26 + 2.05 * radial) * (0.56 + 0.94 * tNorm);
  vec3 tint = mix(bb, vec3(1.0, 0.92, 0.80), 0.16 * tNorm);
  vec3 emission = tint * (envelope * density * lum * boost);

  cover = clamp(envelope * (0.35 + 0.5 * filaments + 0.25 * cloud), 0.0, 1.0);
  return emission;
}

void main() {
  vec2 ndc = (gl_FragCoord.xy / uResolution) * 2.0 - 1.0;
  float aspect = uResolution.x / uResolution.y;
  vec3 rd = normalize(
    uCamForward
    + ((ndc.x + uShift) * aspect * uTanHalfFov) * uCamRight
    + (ndc.y * uTanHalfFov) * uCamUp
  );

  vec3 pos = uCamPos;
  vec3 vel = rd;

  vec3 hvec = cross(pos, vel);
  float h2 = dot(hvec, hvec);
  float k = 1.5 * uLensing * h2;

  vec3 color = vec3(0.0);
  float transmittance = 1.0;
  float ringAccum = 0.0;
  float photonR = max(1.5 * uLensing, 1.0);
  bool escaped = false;
  bool captured = false;

  for (int i = 0; i < 240; i++) {
    if (i >= uSteps) break;

    float r2 = dot(pos, pos);
    float r = sqrt(r2);
    float h = clamp(r * uStepScale, 0.03, 2.8);

    vec3 acc = -k * pos / (r2 * r2 * r);
    vec3 newPos = pos + vel * h + 0.5 * acc * h * h;
    float nr2 = dot(newPos, newPos);
    float nr = sqrt(nr2);
    vec3 newAcc = -k * newPos / (nr2 * nr2 * nr);
    vec3 newVel = vel + 0.5 * (acc + newAcc) * h;

    if (uLensing > 0.05) {
      float dr = (r - photonR) / 0.14;
      ringAccum += exp(-dr * dr) * h;
    }

    // Thin accretion disk lies in the y = 0 equatorial plane.
    if (pos.y * newPos.y < 0.0) {
      float f = pos.y / (pos.y - newPos.y);
      vec3 hit = mix(pos, newPos, f);
      float rDisk = length(hit.xz);
      if (rDisk > uInner && rDisk < uOuter) {
        vec3 rayVel = normalize(mix(vel, newVel, f));
        float cover;
        vec3 emission = diskEmission(hit, rayVel, rDisk, cover);
        color += transmittance * emission;
        transmittance *= 1.0 - 0.62 * cover;
      }
    }

    pos = newPos;
    vel = newVel;

    if (nr < CAPTURE_RADIUS) {
      captured = true;
      break;
    }
    if (nr > ESCAPE_RADIUS && dot(pos, vel) > 0.0) {
      escaped = true;
      break;
    }
  }

  if (escaped && !captured) {
    vec3 skyDir = normalize(vel);
    vec3 bg = texture(uStars, skyDir).rgb * uBacklight;
    color += transmittance * bg;

    // Photon ring: rays that lingered near the photon sphere carry extra glow.
    float ring = min(ringAccum, 3.2) * 0.52 * uPhotonRing * max(uDiskBrightness, 0.15);
    vec3 ringTint = blackbody(clamp(uTemperature * 1.35, 2500.0, 14000.0));
    ringTint = mix(ringTint, vec3(1.0, 0.92, 0.82), 0.45);
    color += ringTint * ring * transmittance;
  }

  fragColor = vec4(max(color, 0.0), 1.0);
}`;

  /* ---------------------------------------------------------------------
     Bloom chain: prefilter + 9-tap downsample + 9-tap tent upsample.
     --------------------------------------------------------------------- */
  const PREFILTER_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTexture;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uKnee;

void main() {
  vec3 c = texture(uTexture, vUv + uTexel * vec2(-0.5, -0.5)).rgb;
  c += texture(uTexture, vUv + uTexel * vec2(0.5, -0.5)).rgb;
  c += texture(uTexture, vUv + uTexel * vec2(-0.5, 0.5)).rgb;
  c += texture(uTexture, vUv + uTexel * vec2(0.5, 0.5)).rgb;
  c *= 0.25;

  float bright = max(c.r, max(c.g, c.b));
  float soft = clamp(bright - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float contribution = max(soft, bright - uThreshold) / max(bright, 1e-4);
  c *= contribution;
  c = min(c, vec3(16.0));
  outColor = vec4(c, 1.0);
}`;

  const DOWNSAMPLE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTexture;
uniform vec2 uTexel;

void main() {
  vec3 a = texture(uTexture, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  vec3 b = texture(uTexture, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  vec3 c = texture(uTexture, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  vec3 d = texture(uTexture, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  vec3 e = texture(uTexture, vUv).rgb;
  vec3 f = texture(uTexture, vUv + uTexel * vec2(-1.0, 0.0)).rgb;
  vec3 g = texture(uTexture, vUv + uTexel * vec2(1.0, 0.0)).rgb;
  vec3 h = texture(uTexture, vUv + uTexel * vec2(0.0, -1.0)).rgb;
  vec3 i = texture(uTexture, vUv + uTexel * vec2(0.0, 1.0)).rgb;
  vec3 col = e * 0.25 + (f + g + h + i) * 0.125 + (a + b + c + d) * 0.0625;
  outColor = vec4(col, 1.0);
}`;

  const UPSAMPLE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTexture;
uniform vec2 uTexel;

void main() {
  vec2 t = uTexel;
  vec3 col = texture(uTexture, vUv).rgb * 4.0;
  col += texture(uTexture, vUv + vec2(-t.x, 0.0)).rgb * 2.0;
  col += texture(uTexture, vUv + vec2(t.x, 0.0)).rgb * 2.0;
  col += texture(uTexture, vUv + vec2(0.0, -t.y)).rgb * 2.0;
  col += texture(uTexture, vUv + vec2(0.0, t.y)).rgb * 2.0;
  col += texture(uTexture, vUv + vec2(-t.x, -t.y)).rgb;
  col += texture(uTexture, vUv + vec2(t.x, -t.y)).rgb;
  col += texture(uTexture, vUv + vec2(-t.x, t.y)).rgb;
  col += texture(uTexture, vUv + vec2(t.x, t.y)).rgb;
  col *= (0.85 / 16.0);
  outColor = vec4(col, 1.0);
}`;

  /* ---------------------------------------------------------------------
     Final composite: bloom, exposure, ACES filmic tone map, grade, grain.
     --------------------------------------------------------------------- */
  const COMPOSITE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uExposure;
uniform float uBloomStrength;
uniform float uVignette;
uniform float uGrain;
uniform float uTime;
uniform float uShift;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 aces(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec3 scene = texture(uScene, vUv).rgb;
  vec3 bloom = texture(uBloom, vUv).rgb;
  vec3 hdr = (scene + bloom * uBloomStrength) * uExposure;

  vec3 col = aces(max(hdr, 0.0));

  // Very light cinematic split tone: cool shadows, warm highlights.
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, col * vec3(0.965, 1.0, 1.055), (1.0 - smoothstep(0.0, 0.34, luma)) * 0.2);
  col = mix(col, col * vec3(1.028, 1.0, 0.972), smoothstep(0.55, 1.0, luma) * 0.22);

  col = pow(max(col, 0.0), vec3(1.0 / 2.2));

  // Vignette follows the black hole's shifted composition centre.
  vec2 q = vec2(vUv.x * 2.0 - 1.0 + uShift, vUv.y * 2.0 - 1.0);
  float vig = 1.0 - uVignette * smoothstep(0.35, 1.45, length(q * vec2(0.86, 1.0)));
  col *= vig;

  // Subtle film grain removes banding in the dark sky and bloom gradients.
  float grain = hash12(gl_FragCoord.xy + fract(uTime * 0.37) * 173.1) - 0.5;
  col += grain * uGrain;

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

  window.BH_SHADERS = {
    VERT,
    STAR_FRAG,
    SCENE_FRAG,
    PREFILTER_FRAG,
    DOWNSAMPLE_FRAG,
    UPSAMPLE_FRAG,
    COMPOSITE_FRAG,
  };
})();
