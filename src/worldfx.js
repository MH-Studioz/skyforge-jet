// SKYFORGE world look layer: richer light, sea, clouds and city detail.
//
// Runs as its own layer after the game has built the world, so the big game
// files stay untouched. It only changes shader text, materials and light
// values that are already drawn, so there are no new draw calls, no new
// render passes and no new textures. A phone pays almost nothing extra, and
// the heavier detail is skipped on small screens.
import * as THREE from 'three';
import { OCEAN_FX, CLOUD_FX } from './worldfx-shaders.js';

const fx = {
  built: false, low: false, env: '', t: 0, sun: null, hemi: null, flashEl: null,
  ocean: null, clouds: [], cityMats: [], grade: null, bloom: null, fogPass: null,
  timeU: { value: 0 },
};

// Look per time of day. Values sit on top of the game's own palettes.
const LOOK = {
  day: {
    sun: 3.35, sunC: 0xfff1d8, hemi: 0.5, hemiC: 0xa9c9f2, hemiG: 0x33452c, expo: 1.07,
    fogC: 0xb6cde2, win: 0.85, bloom: 0.62, th: 0.88, sat: 1.24, thLow: 1.1, bloomLow: 0.4, satLow: 1.16,
    fog: 0xa9c1d8, fogSun: 0xffd9a6,
    seaSun: 0xffe3b4, seaSky: 0x173a72, seaHor: 0xa2c2de, seaDeep: 0x03121f, seaShal: 0x2a8a90,
  },
  night: {
    sun: 0.26, sunC: 0xa9c0f0, hemi: 0.15, hemiC: 0x27354f, hemiG: 0x0a1019, expo: 1.14,
    fogC: 0x0d1727, win: 1.95, bloom: 0.68, th: 0.85, sat: 1.2, thLow: 1.05, bloomLow: 0.44, satLow: 1.14,
    fog: 0x0d1726, fogSun: 0x7f9bd0,
    seaSun: 0x9db4e8, seaSky: 0x0a1626, seaHor: 0x16273f, seaDeep: 0x01060d, seaShal: 0x0c2a36,
  },
  storm: {
    sun: 1.08, sunC: 0xd2dae6, hemi: 0.37, hemiC: 0x78868f, hemiG: 0x262e29, expo: 1.04,
    fogC: 0x8d99a4, win: 1.15, bloom: 0.55, th: 0.92, sat: 1.14, thLow: 1.15, bloomLow: 0.36, satLow: 1.08,
    fog: 0x8a949e, fogSun: 0xc4ccd6,
    seaSun: 0xcdd6e4, seaSky: 0x2b3543, seaHor: 0x79838c, seaDeep: 0x05141c, seaShal: 0x273d46,
  },
};

// ------------------------------------------------------------------ build
function tuneSea(sf, low) {
  const mat = sf.world.ocean.material;
  if (!mat || !mat.uniforms || mat.__fxSea) return;
  mat.__fxSea = true;
  mat.uniforms.uShallow = { value: new THREE.Color(0x2a8a90) };
  mat.fragmentShader = OCEAN_FX;
  mat.needsUpdate = true;
  void low;
}

function tuneClouds(sf) {
  sf.scene.traverse((o) => {
    const u = o.material && o.material.uniforms;
    if (o.isPoints && u && u.uLit && u.uShadow && u.uDens && !o.material.__fxCloud) {
      o.material.__fxCloud = true;
      o.material.fragmentShader = CLOUD_FX;
      o.material.needsUpdate = true;
      fx.clouds.push(o.material);
    }
  });
}

// One shader tweak shared by every lit facade: a soft height gradient, faint
// vertical weather streaks, and windows that glow a little stronger in the
// upper floors and shimmer very slowly.
function tuneCity(sf, low) {
  const seen = new Set();
  for (const c of sf.world.cities || []) {
    c.group.traverse((o) => {
      const m = o.material;
      if (!m || !m.emissiveMap || seen.has(m)) return;
      seen.add(m);
      fx.cityMats.push(m);
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (shader, renderer) => {
        if (typeof prev === 'function') prev.call(m, shader, renderer);
        shader.uniforms.uFxTime = fx.timeU;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying float vFxH;\nvarying vec2 vFxXZ;')
          .replace('#include <begin_vertex>', [
            '#include <begin_vertex>',
            '  vec4 fxP = vec4(transformed, 1.0);',
            '#ifdef USE_INSTANCING',
            '  fxP = instanceMatrix * fxP;',
            '#endif',
            '  fxP = modelMatrix * fxP;',
            '  vFxH = fxP.y;',
            '  vFxXZ = fxP.xz;',
          ].join('\n'));
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uFxTime;\nvarying float vFxH;\nvarying vec2 vFxXZ;')
          .replace('#include <map_fragment>', [
            '#include <map_fragment>',
            '  float fxUp = clamp((vFxH - 96.0) / 420.0, 0.0, 1.0);',
            '  float fxStreak = 0.5 + 0.5 * sin(vFxXZ.x * 0.33 + vFxXZ.y * 0.27);',
            '  diffuseColor.rgb *= mix(0.88, 1.07, fxUp) * (0.965 + 0.05 * fxStreak * (1.0 - fxUp));',
          ].join('\n'))
          .replace('#include <emissivemap_fragment>', [
            '#include <emissivemap_fragment>',
            '  float fxTw = 0.93 + 0.07 * sin(uFxTime * 1.3 + vFxXZ.x * 0.021 + vFxXZ.y * 0.017);',
            '  totalEmissiveRadiance *= mix(0.84, 1.18, fxUp) * fxTw;',
          ].join('\n'));
      };
      if (!low) { m.roughness = 0.4; m.envMapIntensity = 1.5; }
      m.needsUpdate = true;
    });
  }
}

function grabPost(sf) {
  const passes = sf.post && sf.post.composer && sf.post.composer.passes;
  if (passes) {
    for (const p of passes) {
      if (!p || !p.uniforms) continue;
      if (fx.grade === null && p.uniforms.uSat && p.uniforms.uVignette) fx.grade = p;
      if (fx.fogPass === null && p.uniforms.uFogColor && p.uniforms.uSunColor) fx.fogPass = p;
    }
  }
  if (fx.bloom === null && sf.post && sf.post.composer) {
    for (const p of sf.post.composer.passes) {
      if (p && typeof p.strength === 'number' && typeof p.threshold === 'number') { fx.bloom = p; break; }
    }
  }
}

function paintSea(p) {
  const u = fx.ocean.material.uniforms;
  u.uSunColor.value.setHex(p.seaSun);
  u.uSkyColor.value.setHex(p.seaSky);
  u.uHorizon.value.setHex(p.seaHor);
  u.uDeep.value.setHex(p.seaDeep);
  u.uShallow.value.setHex(p.seaShal);
}

function applyPalette(sf, env) {
  const p = LOOK[env] || LOOK.day;
  fx.env = env;
  if (fx.ocean) paintSea(p);
  if (fx.grade) fx.grade.uniforms.uSat.value = fx.low ? p.satLow : p.sat;
  if (fx.bloom) {
    fx.bloom.strength = fx.low ? p.bloomLow : p.bloom;
    fx.bloom.threshold = fx.low ? p.thLow : p.th;
  }
  if (fx.fogPass) {
    fx.fogPass.uniforms.uFogColor.value.setHex(p.fog);
    fx.fogPass.uniforms.uSunColor.value.setHex(p.fogSun);
  }
}

function envNow(sf) {
  try {
    if (sf.mode === 'menu' || sf.mode === 'over') return 'day';
    const m = sf.game && sf.game.mission;
    if (m && m.night) return 'night';
    if (m && m.storm) return 'storm';
  } catch (e) { /* fall through */ }
  return 'day';
}

// Light, fog and windows, set after the game's own frame so they win.
function tick(sf) {
  fx.t += 1 / 60;
  fx.timeU.value = fx.t;
  const env = envNow(sf);
  if (env !== fx.env) applyPalette(sf, env);
  const p = LOOK[fx.env] || LOOK.day;
  if (fx.sun) {
    fx.sun.color.setHex(p.sunC);
    fx.sun.intensity = p.sun;
  }
  // keep the lightning flash: do not touch the sky light while it is bright
  const fl = fx.flashEl && parseFloat(fx.flashEl.style.opacity || '0');
  if (fx.hemi && !(fl > 0.01)) {
    fx.hemi.color.setHex(p.hemiC);
    fx.hemi.groundColor.setHex(p.hemiG);
    fx.hemi.intensity = p.hemi;
  }
  sf.renderer.toneMappingExposure = p.expo;
  if (sf.scene.fog) sf.scene.fog.color.setHex(p.fogC);
  // world update resets the windows every frame, so set the glow here
  for (const m of fx.cityMats) {
    m.emissive.setHex(0xffb066);
    m.emissiveIntensity = p.win;
  }
}

// ------------------------------------------------------------------ boot
function build(sf) {
  fx.low = Math.min(window.innerWidth, window.innerHeight) < 820 ||
    matchMedia('(pointer: coarse)').matches;
  fx.ocean = sf.world.ocean;
  try { tuneSea(sf, fx.low); } catch (e) { fx.ocean = null; }
  try { tuneClouds(sf); } catch (e) { /* keep the base clouds */ }
  try { tuneCity(sf, fx.low); } catch (e) { /* keep the base city */ }
  try { grabPost(sf); } catch (e) { fx.grade = fx.bloom = fx.fogPass = null; }
  sf.scene.traverse((o) => {
    if (o.isDirectionalLight && !fx.sun) fx.sun = o;
    if (o.isHemisphereLight && !fx.hemi) fx.hemi = o;
  });
  fx.flashEl = document.getElementById('flash');
  fx.built = true;
  applyPalette(sf, envNow(sf));
  console.info('[skyforge] world look on: sea, clouds, city facades, light');
}

let last = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const sf = window.__skyforge;
  if (!sf) return;
  if (!fx.built) {
    if (now - last < 120) return;
    last = now;
    if (!sf.world || !sf.world.ocean || !sf.scene || !sf.post || !sf.renderer) return;
    if (!sf.post.composer) return;
    try { build(sf); } catch (e) { fx.built = true; console.warn('[skyforge] world look failed', e); }
    return;
  }
  try { tick(sf); } catch (e) { /* never stop the game loop */ }
}
requestAnimationFrame(frame);
window.__worldfx = fx;
