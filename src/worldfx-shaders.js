// SKYFORGE world look: GLSL for the sea and the clouds (used by worldfx.js)

// ------------------------------------------------------------------ sea
// Mirror water: a calm, glassy surface that reflects the sky, clouds, sun and
// (on desktop) the real world through the planar reflection map. Waves are
// only gentle ripples that bend the reflection a little, so the sea reads as
// a mirror with life in it. Teal shallows stay near the sand. The heavy
// extras stay inside #ifndef LOW, so a phone runs only the light path.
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
  d = normalize(vec2( 1.0,  0.35)); f = 0.0110; s = 0.80; a = 0.55;
  g += d * cos(dot(p, d) * f + t * s) * f * a;
  d = normalize(vec2(-0.65, 0.75)); f = 0.0240; s = 1.15; a = 0.34;
  g += d * cos(dot(p, d) * f + t * s + 1.7) * f * a;
  d = normalize(vec2( 0.25, 1.0)); f = 0.0520; s = 1.60; a = 0.20;
  g += d * cos(dot(p, d) * f + t * s + 3.1) * f * a;
  d = normalize(vec2(-1.0, -0.2)); f = 0.1500; s = 2.10; a = 0.10;
  g += d * cos(dot(p, d) * f + t * s + 5.2) * f * a;
#ifndef LOW
  d = normalize(vec2( 0.8, -0.6)); f = 0.4200; s = 3.10; a = 0.045;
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
  float shoal = 1.0 - smoothstep(0.0, 380.0, off);
  float depthK = 1.0 - smoothstep(0.0, 260.0, off);

  // gentle ripples only: the surface stays close to glass
  float cal = 1.0 - clamp((swell - 1.0) * 0.55, 0.0, 0.7);
  vec2 grad = waveGrad(p, uTime, swell) * 0.22 * cal;
  float camDist = length(cameraPosition - vWorldPos);
  float near = 1.0 - smoothstep(180.0, 1900.0, camDist);
  if (near > 0.01) {
    vec2 d1 = normalize(vec2(0.82, 0.57));
    vec2 d2 = normalize(vec2(-0.36, 0.93));
    grad += (d1 * cos(dot(p, d1) * 0.55 + uTime * 2.4) * 0.05 + d2 * cos(dot(p, d2) * 0.90 - uTime * 3.1) * 0.09) * 0.05 * near * (0.4 + 0.6 * cal);
    grad += d2 * cos(dot(p, d2) * 2.10 + uTime * 4.2) * 0.025 * near * cal;
  }
#ifndef LOW
  grad += whirl(p, uTime, vec2(3800.0, 5600.0), 420.0) * 0.45;
  grad += whirl(p, uTime, vec2(-5600.0, -3200.0), 340.0) * 0.45;
#endif
  vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 R = reflect(-V, N);
  float ndv = max(dot(N, V), 0.0);
  float fres = pow(1.0 - ndv, 4.0);

  vec3 deep = mix(uDeep, uDeep * vec3(0.52, 0.58, 0.66), clamp((swell - 1.0) * 0.4, 0.0, 0.7));
  // glassy body with a hint of teal over the sand
  vec3 body = mix(deep, uShallow, clamp(depthK * depthK * 0.62, 0.0, 1.0));

  // ---- reflection: the mirror itself
  float sunUp = max(dot(R, uSunDir), 0.0);
  vec3 refl;
  if (uReflMix > 0.001) {
    // real world mirror: sky, clouds, city and hills from the reflection map
    vec2 ruv = vReflect.xy / max(vReflect.w, 1e-4);
    ruv += grad * 0.55;
    vec3 planar = texture2D(tReflect, clamp(ruv, 0.001, 0.999)).rgb;
    refl = planar;
    // the sun path and a soft haze still ride on top
    refl += uSunColor * pow(sunUp, 18.0) * 0.22;
  } else {
    // light path (phone): sky gradient, cloud wisps and the sun
    vec3 sky = mix(uHorizon, uSkyColor, clamp(pow(max(R.y, 0.0), 0.55) * 1.05, 0.0, 1.0));
    vec2 cuv = R.xz / max(R.y, 0.14);
    float cl = vnoise2(cuv * 1.7 + vec2(uTime * 0.012, 0.0)) * 0.62 + vnoise2(cuv * 4.1 - uTime * 0.01) * 0.38;
    float band = smoothstep(0.52, 0.86, cl) * smoothstep(0.02, 0.22, R.y);
    sky = mix(sky, vec3(0.94, 0.96, 0.99), band * 0.34);
    refl = sky;
    refl += uSunColor * pow(sunUp, 6.0) * 0.20;
  }

  // mirror blend: strongly reflective even when seen from above
  float mirror = clamp(0.64 + 0.36 * fres, 0.0, 1.0);
  vec3 col = mix(body, refl, mirror);

  // sun: a hot glint, a soft broad path and fine dancing sparkle
  col += uSunColor * pow(sunUp, 420.0) * 3.4 * (0.6 + 0.4 * cal);
  col += uSunColor * pow(sunUp, 22.0) * 0.10;
  float glint = pow(max(dot(N, normalize(uSunDir + V)), 0.0), 650.0);
  float n2 = vnoise2(p * 0.190 + uTime * 0.75);
  col += uSunColor * glint * (0.4 + n2 * 1.2) * 1.7;

  // foam: only a thin lazy lip at the sand and a little storm white
  float n = vnoise2(p * 0.012 + uTime * 0.22) * 0.6 + vnoise2(p * 0.045 - uTime * 0.32) * 0.4;
  float lip = smoothstep(-22.0, 4.0, off) * (1.0 - smoothstep(4.0, 34.0, off)) * (0.35 + n * 0.55);
  float foam = lip * 0.55;
  float band2 = pow(0.5 + 0.5 * sin(off * 0.014 + uTime * 0.35 + n * 4.0), 6.0);
  foam += band2 * depthK * 0.35 * (0.5 + n2 * 0.5);
  float w = 0.0;
#ifndef LOW
  w += wake(p, uTime, vec2(1800.0, 5400.0), normalize(vec2(1.0, 0.18)), 9.0, 26000.0);
  w += wake(p, uTime, vec2(-6200.0, 2600.0), normalize(vec2(0.6, -1.0)), 7.0, 28000.0);
  w += wake(p, uTime, vec2(5200.0, 7600.0), normalize(vec2(-1.0, 0.12)), 11.0, 32000.0);
#endif
  foam += clamp(w, 0.0, 1.0) * 0.8;
  float cap = smoothstep(0.4, 0.95, swell - 1.0) * smoothstep(0.62, 0.88, n);
  foam += cap * 0.8;
  foam = clamp(foam, 0.0, 1.0);
  vec3 foamCol = mix(vec3(0.92, 0.97, 1.0), uSunColor, 0.25);
  col = mix(col, foamCol, foam * 0.78);

  float dist = camDist;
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
