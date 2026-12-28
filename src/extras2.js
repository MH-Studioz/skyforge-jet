import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// ---------------------------------------------------------------------------
// Second graphics layer for SKYFORGE.
//   * screen space reflections (water and wet ground mirror the sky)
//   * screen space ambient occlusion (soft dark corners and contacts)
//   * depth of field (soft background when the jet is in focus)
//   * heat haze / air shimmer on far terrain
//   * FXAA (smooth edges, cheap)
//   * parallax occlusion mapping on the ground splat from extras.js
//   * subsurface scattering on the trees (sun glows through leaves)
//   * rain drops on the lens in storm missions
// Volumetric fog, motion blur, bloom, god rays, lens flare and colour grade
// already live in src/post.js. Browsers have no tessellation shader, so fine
// ground relief is done with parallax mapping instead.
//
// All screen effects run as ONE pass that draws straight to the canvas. The
// depth buffer belongs to the off-screen targets, so reading it here can not
// form a texture feedback loop (which turns the picture black).
// ---------------------------------------------------------------------------

const VS = `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const lookShader = (steps, taps, dofTaps) => ({
  defines: { STEPS: steps, TAPS: taps, DOFTAPS: dofTaps },
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    uProjInv: { value: new THREE.Matrix4() },
    uProj: { value: new THREE.Matrix4() },
    uViewInv: { value: new THREE.Matrix4() },
    uNear: { value: 2 },
    uFar: { value: 60000 },
    uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    uTime: { value: 0 },
    uSsr: { value: 0.18 },
    uAo: { value: 0.8 },
    uDof: { value: 0.9 },
    uHaze: { value: 1 },
    uFxaa: { value: 1 },
    uSun: { value: new THREE.Vector2(0.5, 0.5) },
    uSunOn: { value: 0 },
    uAspect: { value: 1.6 },
    uRain: { value: 0 },
  },
  vertexShader: VS,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform mat4 uProjInv;
    uniform mat4 uProj;
    uniform mat4 uViewInv;
    uniform float uNear;
    uniform float uFar;
    uniform vec2 uTexel;
    uniform float uTime;
    uniform float uSsr;
    uniform float uAo;
    uniform float uDof;
    uniform float uHaze;
    uniform float uFxaa;
    uniform vec2 uSun;
    uniform float uSunOn;
    uniform float uAspect;
    uniform float uRain;
    varying vec2 vUv;

    float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

    // Rain on the lens: two layers of drops that slide down the glass. Each
    // drop bends the picture behind it and holds a small bright bead, so a
    // storm mission reads as wet glass, not as a blue filter.
    void rainGlass(vec2 uv, inout vec3 col) {
      vec2 g = uv * vec2(uAspect, 1.0);
      vec2 bend = vec2(0.0);
      float shine = 0.0;
      for (int L = 0; L < 2; L++) {
        float sc = L == 0 ? 11.0 : 23.0;
        float spd = L == 0 ? 0.30 : 0.13;
        vec2 p = g * sc;
        p.y -= uTime * spd * sc * 6.0;
        vec2 id = floor(p);
        vec2 f = fract(p) - 0.5;
        float a = h21(id + float(L) * 17.3);
        float b = h21(id + float(L) * 5.1 + 3.7);
        float c = h21(id + float(L) * 9.7 + 1.3);
        // only some cells hold a drop, and the big layer is the sparse one
        float on = step(L == 0 ? 0.55 : 0.42, a);
        float rad = (L == 0 ? 0.30 : 0.19) + b * 0.10;
        vec2 ctr = vec2((c - 0.5) * 0.5, (a - 0.5) * 0.45);
        vec2 d = f - ctr;
        d.y *= 0.78;                       // a drop is taller than it is wide
        float r = length(d) / rad;
        float m = (1.0 - smoothstep(0.70, 1.0, r)) * on;
        bend += normalize(d + vec2(1e-5)) * m * 0.0060;
        float bead = smoothstep(0.34, 0.0, length(d - vec2(-0.28, -0.26) * rad));
        shine += bead * m;
      }
      vec3 wet = texture2D(tDiffuse, clamp(uv + bend * uRain, 0.0, 1.0)).rgb;
      wet += vec3(0.60, 0.72, 0.88) * shine * 0.34;
      // the glass takes a little light away from the picture behind it
      wet *= 1.0 - 0.06 * uRain;
      col = mix(col, wet, uRain);
    }

    vec3 viewPosAt(vec2 uv) {
      float d = texture2D(tDepth, uv).x;
      vec4 c = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
      vec4 v = uProjInv * c;
      return v.xyz / v.w;
    }
    float linearZ(vec2 uv) {
      float d = texture2D(tDepth, uv).x;
      return (uNear * uFar) / max(uFar - d * (uFar - uNear), 1.0);
    }
    float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

    // FXAA: blend across a hard tone step, keep detail elsewhere.
    vec3 smoothColor(vec2 uv) {
      vec3 m = texture2D(tDiffuse, uv).rgb;
      if (uFxaa < 0.01) return m;
      vec3 nw = texture2D(tDiffuse, uv + vec2(-1.0, -1.0) * uTexel).rgb;
      vec3 ne = texture2D(tDiffuse, uv + vec2( 1.0, -1.0) * uTexel).rgb;
      vec3 sw = texture2D(tDiffuse, uv + vec2(-1.0,  1.0) * uTexel).rgb;
      vec3 se = texture2D(tDiffuse, uv + vec2( 1.0,  1.0) * uTexel).rgb;
      float lm = luma(m);
      float lmin = min(lm, min(min(luma(nw), luma(ne)), min(luma(sw), luma(se))));
      float lmax = max(lm, max(max(luma(nw), luma(ne)), max(luma(sw), luma(se))));
      if (lmax - lmin < 0.16 + lmax * 0.28) return m;
      vec3 avg = (nw + ne + sw + se) * 0.25;
      return mix(m, avg, 0.32 * uFxaa);
    }

    void main() {
      vec2 uv = vUv;

      // heat haze: far terrain wobbles a little in the hot air
      float z0 = linearZ(vUv);
      float haze = smoothstep(900.0, 7000.0, z0) * 0.0022 * uHaze;
      if (haze > 0.00004) {
        uv += vec2(
          sin(vUv.y * 210.0 + uTime * 1.6) + sin(vUv.y * 61.0 - uTime * 2.3),
          cos(vUv.x * 190.0 + uTime * 1.2)) * haze;
        uv = clamp(uv, vec2(0.0), vec2(1.0));
      }

      vec3 col = smoothColor(uv);
      vec3 vp = viewPosAt(uv);
      vec3 vpx = viewPosAt(uv + vec2(uTexel.x, 0.0));
      vec3 vpy = viewPosAt(uv + vec2(0.0, uTexel.y));
      vec3 n = normalize(cross(vpx - vp, vpy - vp));
      if (dot(n, normalize(-vp)) < 0.0) n = -n;
      float dist = length(vp);

      // ---- ambient occlusion: look for near surfaces around each pixel
      if (uAo > 0.01 && dist < uFar * 0.6) {
        float rot = fract(sin(dot(uv, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;
        float occ = 0.0;
        for (int i = 0; i < TAPS; i++) {
          float a = rot + float(i) * 2.39996;
          float s = (float(i) + 1.0) / float(TAPS);
          vec2 uv2 = uv + vec2(cos(a), sin(a)) * 0.0075 * s;
          if (uv2.x < 0.0 || uv2.x > 1.0 || uv2.y < 0.0 || uv2.y > 1.0) continue;
          float d = viewPosAt(uv2).z - vp.z;
          float tol = 0.25 + dist * 0.02;
          if (d > tol && d < tol + 45.0) occ += 1.0 - s * 0.4;
        }
        col *= 1.0 - clamp(occ / float(TAPS), 0.0, 1.0) * uAo;
      }

      // ---- screen space reflection: march the mirror ray over the frame
      // Only far, upward faces (sea and ground) reflect. Near geometry - the
      // jet itself - is left alone, or it turns into a bright smear.
      float up = smoothstep(0.35, 0.72, n.y) * smoothstep(120.0, 480.0, dist);
      if (uSsr > 0.005 && up > 0.01) {
        vec3 V = normalize(vp);
        vec3 R = reflect(V, n);
        float fres = pow(1.0 - clamp(dot(-V, n), 0.0, 1.0), 3.0);
        vec3 refl = vec3(0.0);
        float hit = 0.0;
        float len = 5.0;
        vec3 p = vp + n * 0.9;
        for (int i = 0; i < STEPS; i++) {
          p += R * len;
          len *= 1.5;
          vec4 clip = uProj * vec4(p, 1.0);
          if (clip.w <= 0.001) break;
          vec2 ruv = clip.xy / clip.w * 0.5 + 0.5;
          if (ruv.x < 0.0 || ruv.x > 1.0 || ruv.y < 0.0 || ruv.y > 1.0) break;
          if (viewPosAt(ruv).z - p.z > 0.7) {
            float edge = smoothstep(0.0, 0.06, min(min(ruv.x, 1.0 - ruv.x), min(ruv.y, 1.0 - ruv.y)));
            refl = texture2D(tDiffuse, ruv).rgb * edge * (1.0 - float(i) / float(STEPS));
            hit = 1.0;
            break;
          }
        }
        col += refl * hit * uSsr * (0.25 + fres) * up;
      }

      // ---- depth of field: blur what is far from the centre of the frame
      if (uDof > 0.01) {
        float focus = linearZ(vec2(0.5, 0.5));
        float coc = clamp(abs(linearZ(uv) - focus) / max(focus, 1.0), 0.0, 1.0) * uDof;
        if (coc > 0.12) {
          float r = 0.0030 + 0.0070 * coc;
          vec3 acc = texture2D(tDiffuse, uv).rgb * 2.0;
          for (int i = 1; i <= DOFTAPS; i++) {
            float a = float(i) * 2.39996;
            float s = sqrt(float(i) / float(DOFTAPS));
            acc += texture2D(tDiffuse, uv + vec2(cos(a), sin(a)) * r * s).rgb;
          }
          vec3 soft = acc / (float(DOFTAPS) + 2.0);
          col = mix(col, soft, clamp(coc * 0.45, 0.0, 0.5));
        }
      }

      // ---- sun flare: phones skip the lens passes in post.js, so the
      // ghosts and the streak are drawn here instead. No extra taps for the
      // ghosts, six taps for the streak.
      if (uSunOn > 0.01) {
        float core = smoothstep(0.05, 0.0, length((uv - uSun) * vec2(uAspect, 1.0)));
        col += vec3(1.0, 0.95, 0.84) * core * 0.55 * uSunOn;

        vec2 axis = vec2(0.5) - uSun;
        for (int i = 0; i < 4; i++) {
          float k = 0.75 + float(i) * 0.6;
          vec2 cc = uSun + axis * k * 1.5;
          vec2 dd = (uv - cc) * vec2(uAspect, 1.0);
          float rad = 0.038 + float(i) * 0.022;
          float r = length(dd);
          float disc = smoothstep(rad, rad * 0.22, r) * 0.14;
          float ring = smoothstep(rad * 0.66, rad * 0.9, r) *
                       smoothstep(rad * 1.04, rad * 0.93, r) * 0.36;
          vec3 tint = i == 0 ? vec3(0.55, 0.82, 1.0)
                    : i == 1 ? vec3(0.80, 1.00, 0.72)
                    : i == 2 ? vec3(1.00, 0.66, 0.38)
                             : vec3(0.72, 0.62, 1.00);
          col += tint * (disc + ring) * uSunOn;
        }

        float streak = 0.0;
        for (int i = 1; i <= 6; i++) {
          float t = float(i) / 6.0;
          vec2 off = vec2(t * 0.10, 0.0);
          vec3 a = texture2D(tDiffuse, clamp(uv + off, 0.0, 1.0)).rgb;
          vec3 b = texture2D(tDiffuse, clamp(uv - off, 0.0, 1.0)).rgb;
          float la = max(max(a.r, a.g), a.b);
          float lb = max(max(b.r, b.g), b.b);
          streak += (smoothstep(1.05, 3.2, la) + smoothstep(1.05, 3.2, lb)) * (1.0 - t);
        }
        col += vec3(0.55, 0.76, 1.0) * streak * 0.055 * uSunOn;
      }

      if (uRain > 0.01) rainGlass(uv, col);

      gl_FragColor = vec4(col, 1.0);
    }`,
});

// ------------------------------------------------------------ ground depth
// Steep parallax march on the rock layer that extras.js already bound. The
// splat UVs are pushed along the view direction, so close ground gets real
// relief instead of a flat photograph.
function pomGround(terrain) {
  const mat = terrain.material;
  const prev = mat.onBeforeCompile;
  const uScale = { value: 0.020 };

  mat.onBeforeCompile = (shader, renderer) => {
    if (typeof prev === 'function') prev(shader, renderer);
    shader.uniforms.uPomScale = uScale;

    shader.vertexShader = shader.vertexShader
      .replace('varying float vSplatY;', 'varying float vSplatY;\nvarying vec3 vPomWorld;')
      .replace(
        'vSplatY = (modelMatrix * vec4(transformed, 1.0)).y;',
        'vSplatY = (modelMatrix * vec4(transformed, 1.0)).y;\n  vPomWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        'uniform sampler2D tSand;',
        [
          'uniform sampler2D tSand;',
          'uniform float uPomScale;',
          'varying vec3 vPomWorld;',
          'vec2 pomUv(vec2 uv, vec3 wp) {',
          '  vec3 V = normalize(cameraPosition - wp);',
          '  float up = clamp(V.y, 0.18, 1.0);',
          '  vec2 slide = -V.xz / up * uPomScale;',
          '  vec2 cur = uv;',
          '  float layer = 0.0;',
          '  for (int i = 0; i < 5; i++) {',
          '    float h = textureLod(tRock, cur * 14.0, 2.0).r;',
          '    if (h <= layer) break;',
          '    layer += 0.2;',
          '    cur += slide * 0.2;',
          '  }',
          '  return cur;',
          '}',
        ].join('\n'),
      )
      .replace(
        '  float sy = vSplatY;',
        [
          '  vec2 sUv = vSplatUv;',
          '  if (length(cameraPosition - vPomWorld) < 900.0) sUv = pomUv(vSplatUv, vPomWorld);',
          '  float sy = vSplatY;',
        ].join('\n'),
      )
      .replace('texture2D(tGrass, vSplatUv * 260.0)', 'texture2D(tGrass, sUv * 260.0)')
      .replace('texture2D(tRock, vSplatUv * 90.0)', 'texture2D(tRock, sUv * 90.0)')
      .replace('texture2D(tSand, vSplatUv * 190.0)', 'texture2D(tSand, sUv * 190.0)');
  };
  mat.needsUpdate = true;
  return uScale;
}

// ------------------------------------------------- subsurface scattering
// Trees are thin cones, so a back light term reads as light through leaves.
function foliageSSS(scene) {
  let mesh = null;
  scene.traverse((o) => {
    if (mesh || !o.isInstancedMesh || !o.material) return;
    const m = o.material;
    if (m.flatShading && m.color && m.color.getHex() === 0x2d4728) mesh = o;
  });
  if (!mesh) return null;

  const mat = mesh.material;
  const uSss = { value: 0.55 };
  const uSunView = { value: new THREE.Vector3(0, 1, 0) };
  const uSssColor = { value: new THREE.Color(0x7fd06a) };

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSss = uSss;
    shader.uniforms.uSunView = uSunView;
    shader.uniforms.uSssColor = uSssColor;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uSss;\nuniform vec3 uSunView;\nuniform vec3 uSssColor;',
      )
      .replace(
        '#include <lights_fragment_end>',
        [
          '#include <lights_fragment_end>',
          '  vec3 vdir = normalize(-vViewPosition);',
          '  float back = pow(clamp(dot(vdir, uSunView), 0.0, 1.0), 2.5);',
          '  reflectedLight.directDiffuse += diffuseColor.rgb * uSssColor * back * uSss;',
        ].join('\n'),
      );
  };
  mat.needsUpdate = true;
  return { uSss, uSunView };
}

// ------------------------------------------------------ air effect budget
// extras.js draws the wingtip vortices, the vapor cone and the shock
// diamonds every frame. Here they get a lower ceiling so a phone keeps its
// frame rate, plus fewer triangles for the long vortex ribbons.
function trimAir(small) {
  const ex = window.__skyforgeExtras;
  const air = ex && ex.air;
  if (!air) return null;

  // A clamping setter keeps the value in range whoever writes it last.
  const cap = (material, key, top) => {
    const u = material && material.uniforms && material.uniforms[key];
    if (!u) return;
    let v = Math.min(u.value, top);
    Object.defineProperty(u, 'value', {
      configurable: true,
      get() { return v; },
      set(next) { v = Math.min(next, top); },
    });
    u.value = v;
  };

  for (const m of air.vortices) cap(m.material, 'uIntensity', small ? 0.18 : 0.32);
  cap(air.cone.material, 'uIntensity', small ? 0.14 : 0.28);
  for (const d of air.diamonds) cap(d.material, 'uPower', small ? 0.32 : 0.5);

  // Half the ribbon rows on a phone: the twist still reads, the cost does not.
  if (small) {
    for (const m of air.vortices) {
      const g = m.geometry;
      const full = g.index ? g.index.count : g.attributes.position.count;
      g.setDrawRange(0, Math.floor((full * 0.5) / 3) * 3);
    }
  }

  return {
    tick(state) {
      const mach = Math.min(1.4, ((state && state.speed) || 0) / 340);
      // The diamonds are tiny detail: skip them when the jet is not fast.
      for (const d of air.diamonds) d.visible = mach > 0.62;
    },
  };
}

// ------------------------------------------------------------------ boot
function attach(sf) {
  const { scene, camera, renderer, post, state } = sf;
  if (!post || !post.composer) return null;

  const composer = post.composer;
  const rt = composer.renderTarget1;
  const depthTex = rt && rt.depthTexture;
  if (!depthTex) return null;

  // Phones get fewer march steps and blur taps.
  const small = Math.min(window.innerWidth, window.innerHeight) < 820;
  // Rebuild the surface normal from two neighbour depth samples (no dFdx:
  // this context does not offer the derivatives extension).
  const look = new ShaderPass(lookShader(small ? 6 : 10, small ? 5 : 8, small ? 4 : 6));
  look.uniforms.tDepth.value = depthTex;
  // Added last, so the composer draws it straight to the canvas: the depth
  // texture it reads is then not attached to the target it writes.
  composer.addPass(look);

  look.uniforms.uAo.value = small ? 0.55 : 0.8;
  look.uniforms.uDof.value = small ? 0.4 : 0.65;
  look.uniforms.uHaze.value = small ? 0.7 : 1.0;
  look.uniforms.uFxaa.value = 1;

  // Ground relief and leaf light, both on materials the game already draws.
  let pom = null;
  const ex = window.__skyforgeExtras;
  if (ex && ex.ground) {
    try { pom = pomGround(ex.ground); } catch (err) { console.warn('[skyforge] pom failed', err); }
  }
  const sss = foliageSSS(scene);
  const air = trimAir(small);

  let sun = null;
  scene.traverse((o) => { if (!sun && o.isDirectionalLight) sun = o; });

  function sizeTexel() {
    const s = renderer.getSize(new THREE.Vector2());
    const r = renderer.getPixelRatio();
    look.uniforms.uTexel.value.set(1 / Math.max(1, s.x * r), 1 / Math.max(1, s.y * r));
  }
  sizeTexel();
  window.addEventListener('resize', sizeTexel);

  const sunView = new THREE.Vector3(0, 1, 0);
  const sunProj = new THREE.Vector3();
  let t = 0;
  let rainMix = 0;

  // Rain on the glass only in a storm mission. The value eases in and out so
  // the drops do not pop when the mission changes.
  function stormNow() {
    try {
      return !!(sf.mode === 'play' && sf.game && sf.game.mission.storm);
    } catch (err) {
      return false;
    }
  }

  function frame() {
    requestAnimationFrame(frame);
    t += 1 / 60;

    const u = look.uniforms;
    u.uProjInv.value.copy(camera.projectionMatrixInverse);
    u.uProj.value.copy(camera.projectionMatrix);
    u.uViewInv.value.copy(camera.matrixWorld);
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    u.uTime.value = t;
    u.tDepth.value = composer.renderTarget1.depthTexture || depthTex;

    const speed = (state && state.speed) || 0;
    u.uSsr.value = (small ? 0.13 : 0.18) * (1 - Math.min(0.45, speed / 900));

    // Sun on screen, for the phone flare. post.js handles the desktop one.
    if (small && sun) {
      sunProj.copy(sun.position).normalize();
      sunProj.multiplyScalar(30000).add(camera.position).project(camera);
      const on = sunProj.z < 1.2 &&
        Math.abs(sunProj.x) < 1.4 && Math.abs(sunProj.y) < 1.4;
      u.uSun.value.set(sunProj.x * 0.5 + 0.5, sunProj.y * 0.5 + 0.5);
      u.uSunOn.value = on ? 1 : 0;
      u.uAspect.value = camera.aspect;
    }

    if (sun && sss) {
      sunView.copy(sun.position).normalize().transformDirection(camera.matrixWorldInverse);
      sss.uSunView.value.copy(sunView);
      sss.uSss.value = 0.55;
    }

    // rain on the glass in a storm mission, eased so it does not pop
    const wantRain = stormNow() ? 1 : 0;
    rainMix += (wantRain - rainMix) * 0.06;
    u.uRain.value = rainMix;

    if (air) air.tick(state);
  }
  frame();

  return {
    look, pom, sss, air, depth: depthTex,
    get enabled() { return look.enabled; },
    set enabled(on) { look.enabled = on; },
  };
}

// Wait for main.js and extras.js, then add the layer.
let tries = 0;
const wait = setInterval(() => {
  tries++;
  const sf = window.__skyforge;
  const ex = window.__skyforgeExtras;
  if (sf && sf.jet && sf.post && ex && ex.ground) {
    clearInterval(wait);
    try {
      window.__skyforgeExtras2 = attach(sf);
      console.info('[skyforge] extras2 on: ssr, ssao, dof, haze, fxaa, pom, sss');
    } catch (err) {
      console.warn('[skyforge] extras2 failed', err);
    }
  } else if (tries > 400) {
    clearInterval(wait);
    console.warn('[skyforge] extras2: game or extras not found');
  }
}, 50);
