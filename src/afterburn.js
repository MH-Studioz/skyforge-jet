// SKYFORGE afterburner: a real jet plume that follows the boost state.
//
// The old flame was a solid blue cone that showed on idle and never changed.
// This layer hides it and adds two layered additive plumes per engine: a
// white-blue core with shock diamonds, and a long orange plume that only
// lights up with the afterburner, plus a nozzle glow. No new textures, and
// only a handful of tiny meshes.
import * as THREE from 'three';
import { glowSprite } from './jet.js?v=28';

const fx = { built: false, boost: 0, t: 0, plumes: [] };

const CORE_FX = `
  uniform float uTime;
  uniform float uPower;
  varying vec2 vUv;
  void main() {
    float t = 1.0 - vUv.y;
    vec3 col = mix(vec3(0.80, 0.92, 1.0), vec3(0.34, 0.56, 1.0), t);
    // shock diamonds: bright rings that slide back along the core
    float d = pow(0.5 + 0.5 * cos(t * 26.0 - uTime * 11.0), 6.0);
    col = mix(col, vec3(1.0, 0.98, 0.92), d * 0.85);
    float a = smoothstep(0.0, 0.06, t) * pow(1.0 - t, 1.6);
    a *= 0.55 + 0.45 * d;
    gl_FragColor = vec4(col * (1.2 + d * 1.6), a * uPower);
  }`;

const PLUME_FX = `
  uniform float uTime;
  uniform float uPower;
  varying vec2 vUv;
  float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  float n2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(h(i), h(i + vec2(1.0, 0.0)), u.x),
               mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  void main() {
    float t = 1.0 - vUv.y;
    vec2 p = vec2(vUv.x * 6.0, t * 7.0 - uTime * 9.0);
    float n = n2(p) * 0.6 + n2(p * 2.3 + 4.0) * 0.4;
    vec3 col = mix(vec3(1.0, 0.96, 0.86), vec3(1.0, 0.52, 0.16), smoothstep(0.05, 0.45, t));
    col = mix(col, vec3(0.95, 0.26, 0.08), smoothstep(0.45, 1.0, t));
    float a = smoothstep(0.0, 0.08, t) * pow(1.0 - t, 1.25);
    a *= 0.55 + 0.75 * n;
    gl_FragColor = vec4(col * (1.1 + n * 0.9), a * uPower);
  }`;

function plumeGeo(r0, r1) {
  const g = new THREE.CylinderGeometry(r1, r0, 1, 18, 1, true);
  g.rotateX(Math.PI / 2);
  g.translate(0, 0, 0.5);
  return g;
}

function addPlume(jet) {
  const group = new THREE.Group();
  group.position.set(0, 0, 0);
  const timeU = { value: 0 };
  const list = [];

  for (const side of [-1, 1]) {
    const x = side * 0.52, y = 0, z = 6.92;
    const coreMat = new THREE.ShaderMaterial({
      uniforms: { uTime: timeU, uPower: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: CORE_FX,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, fog: false,
    });
    const core = new THREE.Mesh(plumeGeo(0.34, 0.10), coreMat);
    core.position.set(x, y, z);
    core.frustumCulled = false;
    group.add(core);

    const plumeMat = new THREE.ShaderMaterial({
      uniforms: { uTime: timeU, uPower: { value: 0 } },
      vertexShader: coreMat.vertexShader,
      fragmentShader: PLUME_FX,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, fog: false,
    });
    const plume = new THREE.Mesh(plumeGeo(0.46, 0.06), plumeMat);
    plume.position.set(x, y, z);
    plume.frustumCulled = false;
    group.add(plume);

    // nozzle glow: warm halo on boost, a small blue ember on idle
    const glow = glowSprite(0xffc37a, 3.2);
    glow.position.set(x, y, z + 0.15);
    glow.material = glow.material.clone();
    glow.material.depthWrite = false;
    group.add(glow);

    const ember = glowSprite(0x8fd0ff, 1.5);
    ember.position.set(x, y, z + 0.1);
    ember.material = ember.material.clone();
    ember.material.depthWrite = false;
    group.add(ember);

    list.push({ core, plume, glow, ember });
  }
  jet.group.add(group);
  return { group, timeU, list };
}

function build(sf) {
  const jet = sf.jet;
  if (!jet || !jet.group) return false;
  // hide the old flat blue cones (material colour 0x7fc4ff)
  jet.group.traverse((o) => {
    if (o.isMesh && o.material && o.material.isMeshBasicMaterial &&
        o.material.color && o.material.color.getHex() === 0x7fc4ff) o.visible = false;
  });
  fx.jet = jet;
  fx.rig = addPlume(jet);
  fx.built = true;
  return true;
}

function hideExtraDiamonds() {
  const ex = window.__skyforgeExtras;
  const d = ex && ex.air && ex.air.diamonds;
  if (Array.isArray(d)) {
    for (const m of d) m.visible = false;
    return true;
  }
  return false;
}

let last = 0, diamondsDone = false;
function frame(now) {
  requestAnimationFrame(frame);
  const sf = window.__skyforge;
  if (!sf || !sf.jet) return;
  if (!fx.built) {
    if (now - last < 120) return;
    last = now;
    if (!sf.jet.group || !sf.state) return;
    try { build(sf); } catch (e) { fx.built = true; console.warn('[skyforge] afterburner failed', e); }
    return;
  }
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now;
  if (!diamondsDone) diamondsDone = hideExtraDiamonds();

  const st = sf.state;
  const playing = sf.mode === 'play' || sf.mode === 'paused' || sf.mode === 'brief' || sf.mode === 'photo';
  const want = playing && st.boosting ? 1 : 0;
  fx.boost += (want - fx.boost) * (1 - Math.exp(-dt * 9));
  const b = fx.boost;
  fx.t += dt;
  const t = fx.t;

  // a low energy tank makes the flame stutter and shorten
  const low = playing ? Math.max(0.35, Math.min(1, st.energy / 28 + 0.35)) : 1;
  const flick = 0.86 + 0.10 * Math.sin(t * 47.0) + 0.04 * Math.sin(t * 91.0 + 1.3);
  const power = Math.min(1, b * low);
  const rig = fx.rig;
  rig.timeU.value = t;
  const hide = sf.mode === 'over';
  rig.group.visible = !hide;

  for (const p of rig.list) {
    p.core.visible = true;
    p.core.scale.set(0.8 + power * 0.35, 0.8 + power * 0.35, 0.55 + power * (3.6 + low * 1.2));
    p.core.material.uniforms.uPower.value = (0.22 + power * 0.95) * (b > 0.05 ? flick : 1);

    p.plume.visible = power > 0.03;
    const len = 1.2 + power * (6.4 + low * 1.6);
    p.plume.scale.set(0.9 + power * 0.5, 0.9 + power * 0.5, len * flick);
    p.plume.material.uniforms.uPower.value = power * (0.75 + 0.25 * flick);

    p.glow.visible = power > 0.04;
    const gs = 1.8 + power * 3.4 * flick;
    p.glow.scale.set(gs, gs, 1);
    p.glow.material.opacity = power * 0.85;

    p.ember.material.opacity = 0.35 + power * 0.35 + 0.08 * Math.sin(t * 23.0);
  }
}
requestAnimationFrame(frame);
window.__afterburn = fx;
