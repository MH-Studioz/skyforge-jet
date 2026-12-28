// Two small repairs that run outside the main loop.
//
// 1. Crash: after a crash the wreck sank at 40 m/s and pulled the camera under
//    the ground, where the far hills show up as dark shards. Hold the wreck at
//    the height where it went down instead.
//
// 2. Night: the night palette was so dark that the sky and the hills turned
//    into one black shape. Top the moon light, the sky and the haze up while
//    it is night, so the ground and the horizon stay readable.
const hold = { mode: '', y: 0 };
let sun = null;
let hemi = null;
let sky = null;
let env = null;

function night(renderer, scene) {
  if (!env) {
    for (const o of scene.children) {
      if (o.isDirectionalLight) sun = o;
      else if (o.isHemisphereLight) hemi = o;
      else if (o.isMesh && o.material && o.material.uniforms && o.material.uniforms.uZenith) sky = o;
      else if (o.isPoints && o.material && o.material.uniforms && o.material.uniforms.uLit) env = o;
    }
  }
  if (!sun) return;
  // The night light is the only blue one, so it is easy to spot.
  const c = sun.color;
  if (!(c.b > c.r + 0.15)) return;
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
}

function tick() {
  const sf = window.__skyforge;
  const jet = sf && sf.jet && sf.jet.group;
  if (jet) {
    const mode = sf.mode;
    if (mode === 'over') {
      if (hold.mode !== 'over') hold.y = jet.position.y;
      if (jet.position.y < hold.y) jet.position.y = hold.y;
    }
    hold.mode = mode;
  }
  if (sf && sf.scene && sf.renderer) {
    try {
      night(sf.renderer, sf.scene);
    } catch (e) {
      // never let a look fix stop the game
    }
  }
  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
