// Small repairs that run outside the main loop, so a fix never needs a rewrite
// of the big files.
//
// 1. Crash: the jet stayed in the air after "YOU WENT DOWN", so it looked like
//    the plane survived. Hide it when the flight is over, and show it again
//    when a new flight starts. Hold the wreck height too, so the camera does
//    not slide under the ground.
//
// 2. Night: the night palette was so dark that the sky and the hills turned
//    into one black shape. Top the moon light, the sky and the haze up while
//    it is night, so the ground and the horizon stay readable.
//
// 3. Dark hills in the day: faces that point away from the sun got almost no
//    light, so they read as black boxes. Lift the sky light and lighten the
//    bounce colour, and soften the ground bump so it stops sparkling.
//
// 4. Debris in the sky: every blast threw dark plates high into the air and
//    they hung there for half a minute. Only show a plate once it is near the
//    ground, and use a lighter metal.
import { terrainHeight } from './world.js?v=21';

const hold = { mode: '', y: 0 };
let sun = null;
let hemi = null;
let sky = null;
let env = null;
let terrain = null;
let groundDone = false;
let debris = [];
let debrisReady = false;

function findLights(scene) {
  for (const o of scene.children) {
    if (o.isDirectionalLight) sun = o;
    else if (o.isHemisphereLight) hemi = o;
    else if (o.isMesh && o.material && o.material.uniforms && o.material.uniforms.uZenith) sky = o;
    else if (o.isPoints && o.material && o.material.uniforms && o.material.uniforms.uLit) env = o;
    else if (o.isMesh && o.material && o.material.bumpMap && o.material.vertexColors) terrain = o;
  }
}

function night(renderer, scene) {
  if (!sun) findLights(scene);
  if (!sun) return false;
  // The night light is the only blue one, so it is easy to spot.
  const c = sun.color;
  if (!(c.b > c.r + 0.15)) return false;
  if (sun.intensity < 0.85) sun.intensity = 0.85;
  if (hemi) {
    if (hemi.intensity < 0.6) hemi.intensity = 0.6;
    hemi.color.setHex(0x4a6090);
    hemi.groundColor.setHex(0x1a2436);
  }
  if (renderer.toneMappingExposure < 1.18) renderer.toneMappingExposure = 1.18;
  if (scene.fog && scene.fog.color.getHex() === 0x0c1524) scene.fog.color.setHex(0x1a2b45);
  if (scene.environmentIntensity < 0.55) scene.environmentIntensity = 0.55;
  if (sky) {
    const u = sky.material.uniforms;
    u.uZenith.value.setHex(0x0b1a34);
    u.uHorizon.value.setHex(0x2a4166);
  }
  if (env) {
    const u = env.material.uniforms;
    if (u.uLit) u.uLit.value.setHex(0x5d7094);
    if (u.uShadow) u.uShadow.value.setHex(0x263248);
  }
  return true;
}

// Day or storm: no face of the land may fall to black.
function daylight(renderer) {
  if (!hemi) return;
  if (hemi.intensity < 0.8) hemi.intensity = 0.8;
  hemi.groundColor.setHex(0x55634c);
  if (renderer.toneMappingExposure < 1.06) renderer.toneMappingExposure = 1.06;
}

function softenGround() {
  if (!terrain || groundDone) return;
  groundDone = true;
  const m = terrain.material;
  if (m.map) m.map.repeat.set(96, 96);
  if (m.bumpMap) m.bumpMap.repeat.set(96, 96);
  m.bumpScale = 0.18;
  m.needsUpdate = true;
}

// True for a broken plate from an explosion.
function isPlate(o) {
  const m = o.material;
  if (!m || !m.color) return false;
  return m.color.getHex() === 0x2a2f35 || (m.emissive && m.emissive.getHex() === 0xff5a1e);
}

function fixDebris(renderer, scene) {
  if (!debrisReady) {
    for (const o of scene.children) if (o.isMesh && isPlate(o)) debris.push(o);
    if (debris.length === 0) return;
    debrisReady = true;
    for (const o of debris) {
      if (o.material.color.getHex() === 0x2a2f35) o.material.color.setHex(0x50565e);
      else o.material.emissive.setHex(0xff7b34);
    }
  }
  // A plate high in the air looks like a black box that is just there. Keep it
  // out of sight until it comes down near the ground.
  for (const o of debris) {
    if (!o.visible) continue;
    const p = o.position;
    if (p.y > terrainHeight(p.x, p.z) + 35) o.visible = false;
  }
}

function tick() {
  const sf = window.__skyforge;
  const state = sf && sf.jet && sf.jet.group;
  if (state) {
    const mode = sf.mode;
    // the jet is gone once the flight is over
    state.visible = mode !== 'over';
    if (mode === 'over') {
      if (hold.mode !== 'over') hold.y = state.position.y;
      if (state.position.y < hold.y) state.position.y = hold.y;
    }
    hold.mode = mode;
  }
  if (sf && sf.scene && sf.renderer) {
    try {
      if (night(sf.renderer, sf.scene)) {
        // night look is set above
      } else {
        daylight(sf.renderer);
        softenGround();
      }
      fixDebris(sf.renderer, sf.scene);
    } catch (e) {
      // never let a look fix stop the game
    }
  }
  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
