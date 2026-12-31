// SKYFORGE world look: GLSL for the sea and the clouds (used by worldfx.js)

// ------------------------------------------------------------------ sea
// Same wave field as the game's ocean shader, plus: teal shallows near the
// sand, light glowing through wave crests, a warm light path on the water,
// fine sun sparkle and foam tinted by the sun. The heavy extras stay inside
// #ifndef LOW, so a phone keeps the light path only.
export const OCEAN_FX = `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uHorizon;
uniform vec2 uStorm;
uniform sampler2D uCoast;
uniform sampler2D tReflect;
uniform float uReflMix;
varying vec3 vWorldPos;
varying vec4 vReflect;

float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}

vec2 waveGrad(vec2 p, float t, float swell) {
  vec2 g = vec2(0.0);
  vec2 d; float f, s, a;
  d = normalize(vec2( 1.0,  0.35)); f = 0.0110; s = 1.10; a = 0.55;
  g += d * cos(dot(p, d) * f + t * s) * f * a;
  d = normalize(vec2(-0.65, 0.75)); f = 0.0240; s = 1.60; a = 0.34;
  g += d * cos(dot(p, d) * f + t * s + 1.7) * f * a;
  d = normalize(vec2( 0.25, 1.0)); f = 0.0520; s = 2.20; a = 0.20;
  g += d * cos(dot(p, d) * f + t * s + 3.1) * f * a;
  d = normalize(vec2(-1.0, -0.2)); f = 0.1500; s = 3.10; a = 0.10;
#ifndef LOW
  g += d * cos(dot(p, d) * f + t * s + 5.2) * f * a;
  d = normalize(vec2( 0.8, -0.6)); f = 0.4200; s = 4.40; a = 0.045;
  g += d * cos(dot(p, d) * f + t * s + 2.4) * f * a;
#endif
  return g * swell;
}

vec2 whirl(vec2 p, float t, vec2 c, float R) {
  vec2 d = p - c;
  float r = length(d);
  if (r > R) return vec2(0.0);
  float k = 1.0 - r / R;
  k *= k;
  vec2 tang = vec2(-d.y, d.x) / max(r, 1.0);
  float ph = atan(d.y, d.x) * 3.0 + r * 0.03 - t * 1.7;
  return (tang * sin(ph) * 1.5 - (d / max(r, 1.0)) * 0.7) * k;
}

float wake(vec2 p, float t, vec2 start, vec2 dir, float speed, float span) {
  vec2 perp = vec2(-dir.y, dir.x);
  vec2 q = p - start;
  float behind = mod(dot(q, dir) - t * speed, span);
  float side = dot(q, perp);
  float spread = 9.0 + behind * 0.17;
  float core = (1.0 - smoothstep(spread * 0.25, spread, abs(side))) * exp(-behind / 300.0);
  float arm = (1.0 - smoothstep(6.0, 18.0, abs(abs(side) - spread))) * exp(-behind / 230.0) * 0.75;
  float n = vnoise2(p * 0.035 + t * 0.5);
  return (core * (0.5 + n * 0.7) + arm * (0.35 + n * 0.6)) * smoothstep(0.0, 24.0, behind);
}

void main() {
  vec2 p = vWorldPos.xz;
  vec2 ds = p - uStorm;
  float swell = 1.0 + 2.8 * exp(-dot(ds, ds) / (2.0 * 3300.0 * 3300.0));

  float ang = atan(p.y, p.x) / 6.2831853 + 0.5;
  vec2 cc = texture2D(uCoast, vec2(ang, 0.5)).rg;
  float shore = (cc.r * 65280.0 + cc.g * 255.0) / 65535.0 * 15000.0;
  float off = length(p) - shore;
  float shoal = 1.0 - smoothstep(0.0, 420.0, off);
  float depthK = 1.0 - smoothstep(0.0, 300.0, off);

  vec2 grad = waveGrad(p, uTime, swell) * (1.0 + shoal * shoal * 1.35);
  float camDist = length(cameraPosition - vWorldPos);
  float near = 1.0 - smoothstep(240.0, 2400.0, camDist);
  if (near > 0.01) {
    vec2 d1 = normalize(vec2(0.82, 0.57));
    vec2 d2 = normalize(vec2(-0.36, 0.93));
    float ph1 = dot(p, d1) * 0.55 + uTime * 3.4;
    float ph2 = dot(p, d2) * 0.90 - uTime * 4.1;
    grad += (d1 * cos(ph1) * 0.55 + d2 * cos(ph2) * 0.90) * 0.030 * near * swell;
    grad += d2 * cos(dot(p, d2) * 2.10 + uTime * 5.6) * 0.018 * near;
  }
#ifndef LOW
  grad += whirl(p, uTime, vec2(3800.0, 5600.0), 420.0);
  grad += whirl(p, uTime, vec2(-5600.0, -3200.0), 340.0);
#endif
  vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 R = reflect(-V, N);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);

  vec3 deep = mix(uDeep, uDeep * vec3(0.45, 0.52, 0.60), clamp((swell - 1.0) * 0.45, 0.0, 0.8));
  // teal water over the sand and along the beach
  vec3 body = mix(deep, uShallow, clamp(depthK * depthK * 0.85 + shoal * 0.16, 0.0, 1.0));
  vec3 skyRefl = mix(uHorizon, uSkyColor, clamp(R.y * 1.4, 0.0, 1.0));
  // warm light gathered in the reflection toward the sun
  skyRefl += uSunColor * pow(max(dot(R, uSunDir), 0.0), 3.0) * 0.09;
  if (uReflMix > 0.001) {
    vec2 ruv = vReflect.xy / max(vReflect.w, 1e-4);
    ruv += grad * 0.045;
    vec3 planar = texture2D(tReflect, clamp(ruv, 0.0, 1.0)).rgb;
    skyRefl = mix(skyRefl, planar, clamp(uReflMix * (0.62 + fres * 0.8), 0.0, 1.0));
  }
  vec3 col = mix(body, skyRefl, clamp(0.06 + fres * 0.94, 0.0, 1.0));

  // light through the backs of wave crests, strongest in the shallows
  float crest = clamp(1.0 - N.y, 0.0, 1.0);
  col += uSunColor * crest * 1.6 * (0.3 + shoal) * clamp(dot(V, -uSunDir) * 0.5 + 0.5, 0.0, 1.0);

  float spec = pow(max(dot(R, uSunDir), 0.0), 140.0);
  col += uSunColor * spec * 6.0;
  // broad light path across the water
  col += uSunColor * pow(max(dot(R, uSunDir), 0.0), 14.0) * 0.16;

  float glint = pow(max(dot(N, normalize(uSunDir + V)), 0.0), 400.0);
  col += uSunColor * glint * 2.0;

  float n = vnoise2(p * 0.012 + uTime * 0.30) * 0.6 + vnoise2(p * 0.045 - uTime * 0.45) * 0.4;
  float n2 = vnoise2(p * 0.190 + uTime * 0.95);
  // fine sparkle where the sun catches single ripples
  float spark = pow(max(dot(N, normalize(uSunDir + V)), 0.0), 900.0);
  col += uSunColor * spark * (0.5 + n2 * 1.3) * 2.4;

  float wash = smoothstep(0.0, 50.0, off) * (1.0 - smoothstep(70.0, 330.0, off));
  float lines = smoothstep(0.35, 0.85, sin(off * 0.042 - uTime * 1.35 + n * 5.0) * 0.5 + n * 0.75);
  float foam = wash * lines;

  float ph = off * 0.0075 + uTime * 0.42 + n * 0.9;
  float band = pow(0.5 + 0.5 * sin(ph * 6.2831853), 5.0);
  foam += band * depthK * (0.55 + n2 * 0.6) * 1.15;
#ifndef LOW
  float lace = smoothstep(0.35, 0.95, band + n2 * 0.55 - 0.25);
  foam += lace * depthK * 0.55;
#endif
  float lip = smoothstep(-30.0, 6.0, off) * (1.0 - smoothstep(10.0, 46.0, off)) * (0.55 + n * 0.6);
  foam += lip;

  float w = 0.0;
#ifndef LOW
  w += wake(p, uTime, vec2(1800.0, 5400.0), normalize(vec2(1.0, 0.18)), 9.0, 26000.0);
  w += wake(p, uTime, vec2(-6200.0, 2600.0), normalize(vec2(0.6, -1.0)), 7.0, 28000.0);
  w += wake(p, uTime, vec2(5200.0, 7600.0), normalize(vec2(-1.0, 0.12)), 11.0, 32000.0);
  // break the foam edge into small flecks (desktop only)
  foam *= 0.82 + 0.32 * vnoise2(p * 0.62 - uTime * 0.8);
#endif
  foam += clamp(w, 0.0, 1.0) * 0.95;

  float cap = smoothstep(0.35, 0.95, swell - 1.0) * smoothstep(0.58, 0.86, n);
  foam += cap * 0.85;

  foam = clamp(foam, 0.0, 1.0);
  vec3 foamCol = mix(vec3(0.90, 0.96, 1.0), uSunColor, 0.32);
  col = mix(col, foamCol, foam * 0.92);

  float dist = length(cameraPosition - vWorldPos);
  col = mix(col, uHorizon, smoothstep(9000.0, 30000.0, dist) * 0.85);
  gl_FragColor = vec4(col, 1.0);
}`;

// --------------------------------------------------------------- clouds
// Same point puffs as the game, with softer billows, a warm silver lining
// toward the sun, cool shade underneath and a soft edge so clusters read as
// one body. No extra texture lookups.
export const CLOUD_FX = `
uniform vec3 uLit;
uniform vec3 uShadow;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uOpacity;
uniform float uTime;
uniform float uDens;
varying float vShade;
varying vec3 vWorld;
float h21(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float n2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x),
             mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec2 uv = gl_PointCoord;
  float d = length(uv - 0.5) * 2.0;
  if (d > 1.0) discard;

  float t = uTime * 0.012;
  float n = n2(uv * 4.5 + vec2(t, -t) + vShade * 11.0) * 0.64
          + n2(uv * 11.0 - vec2(t * 1.7, t) + vShade * 5.0) * 0.36;
  float thick = smoothstep(1.0, 0.05, d);
  // billows: dense body, broken rim, thicker cores in high shade
  float a = thick * smoothstep(0.10, 0.82, n) * (0.35 + 0.15 * vShade) * uDens;

  vec3 dir = normalize(vWorld - cameraPosition);
  float mu = max(dot(dir, uSunDir), 0.0);
  float scatter = pow(mu, 3.0) * 0.28 + pow(mu, 12.0) * 0.55;
  float lift = clamp(uv.y * 1.15, 0.0, 1.0);
  vec3 col = mix(uShadow, uLit, clamp(vShade * 0.62 + n * 0.56, 0.0, 1.0));
  col *= mix(0.52, 1.20, lift);
  // warm wrap of sunlight on the face toward the sun
  col += uSunColor * scatter * (0.40 + 0.40 * n);
  // cool, deeper tone underneath the puff
  col = mix(col, col * vec3(0.80, 0.86, 1.0), (1.0 - lift) * 0.38);
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0) * uOpacity);
}`;

