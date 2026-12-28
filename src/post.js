import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// God rays: radial blur of the bright sky, pulled toward the sun on screen.
// The strength is modulated by shafts so the light looks like it breaks
// through gaps in the cloud deck, not a smooth glow around the sun.
const godRayShader = (steps) => ({
  defines: { STEPS: steps },
  uniforms: {
    tDiffuse: { value: null },
    uSun: { value: new THREE.Vector2(0.5, 0.5) },
    uStrength: { value: 0 },
    uTime: { value: 0 },
    uAspect: { value: 1.6 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uSun;
    uniform float uStrength;
    uniform float uTime;
    uniform float uAspect;
    varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 acc = vec3(0.0);
      vec2 stepv = (uSun - vUv) / float(STEPS);
      vec2 uv = vUv;
      for (int i = 0; i < STEPS; i++) {
        uv += stepv;
        vec3 c = texture2D(tDiffuse, uv).rgb;
        float l = max(max(c.r, c.g), c.b);
        acc += c * smoothstep(3.0, 9.0, l);
      }
      acc /= float(STEPS);

      // shafts: angular bands that drift slowly, like gaps in the cloud deck
      float ang = atan(vUv.y - uSun.y, (vUv.x - uSun.x) * uAspect);
      float a = sin(ang * 9.0 + sin(ang * 3.0 + uTime * 0.07) * 1.8 + uTime * 0.03);
      float b = sin(ang * 17.0 - uTime * 0.045 + 1.7);
      float shaft = smoothstep(-0.15, 0.85, a * 0.7 + b * 0.3);
      shaft = mix(0.28, 1.0, shaft);

      float near = 1.0 - smoothstep(0.0, 1.2, distance(vUv, uSun));
      gl_FragColor = vec4(base.rgb + acc * uStrength * (0.18 + near * 0.5) * shaft, 1.0);
    }`,
});

// Anamorphic lens: horizontal blue streaks from very bright pixels.
const anamorphicShader = (taps) => ({
  defines: { TAPS: taps },
  uniforms: {
    tDiffuse: { value: null },
    uStrength: { value: 0.055 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 streak = vec3(0.0);
      for (int i = 1; i <= TAPS; i++) {
        float t = float(i) / float(TAPS);
        float off = t * t * 0.30;
        float w = 1.0 - t;
        vec3 a = texture2D(tDiffuse, vUv + vec2(off, 0.0)).rgb;
        vec3 b = texture2D(tDiffuse, vUv - vec2(off, 0.0)).rgb;
        streak += (max(a - 1.15, 0.0) + max(b - 1.15, 0.0)) * w;
      }
      vec3 tint = vec3(0.42, 0.66, 1.0);
      gl_FragColor = vec4(base.rgb + streak * tint * uStrength, 1.0);
    }`,
});

// Lens flare: coloured ghosts on the line through the screen centre, and a
// streak that stretches out as the sun moves away from the middle.
const flareShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSun: { value: new THREE.Vector2(0.5, 0.5) },
    uVisible: { value: 0 },
    uStretch: { value: 0.2 },
    uAspect: { value: 1.6 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uSun;
    uniform float uVisible;
    uniform float uStretch;
    uniform float uAspect;
    varying vec2 vUv;

    vec3 tintFor(float i) {
      if (i < 0.5) return vec3(0.50, 0.76, 1.00);
      if (i < 1.5) return vec3(0.80, 1.00, 0.72);
      if (i < 2.5) return vec3(1.00, 0.68, 0.42);
      return vec3(0.66, 0.58, 1.00);
    }

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uVisible < 0.01) { gl_FragColor = base; return; }

      vec3 acc = vec3(0.0);
      vec2 axis = vec2(0.5) - uSun;
      for (int i = 0; i < 4; i++) {
        float k = 0.35 + float(i) * 0.42;
        vec2 c = uSun + axis * k * 2.0;
        vec2 d = vUv - c;
        d.x *= uAspect;
        float r = length(d);
        float rad = 0.030 + float(i) * 0.016;
        float disc = smoothstep(rad, rad * 0.5, r) * 0.26;
        float ring = smoothstep(rad * 0.72, rad * 0.94, r) * smoothstep(rad * 1.02, rad * 0.92, r) * 0.42;
        acc += tintFor(float(i)) * (disc + ring);
      }

      // the anamorphic streak grows with the distance from the frame centre
      float streak = 0.0;
      for (int i = 1; i <= 10; i++) {
        float t = float(i) / 10.0;
        float off = t * uStretch;
        float w = 1.0 - t;
        vec3 a = texture2D(tDiffuse, clamp(vUv + vec2(off, 0.0), 0.0, 1.0)).rgb;
        vec3 b = texture2D(tDiffuse, clamp(vUv - vec2(off, 0.0), 0.0, 1.0)).rgb;
        float la = max(max(a.r, a.g), a.b);
        float lb = max(max(b.r, b.g), b.b);
        streak += (smoothstep(1.2, 4.0, la) + smoothstep(1.2, 4.0, lb)) * w;
      }
      acc += vec3(0.45, 0.70, 1.0) * streak * 0.14;

      gl_FragColor = vec4(base.rgb + acc * uVisible, 1.0);
    }`,
};

// Volumetric fog: linear depth from the depth buffer gives a distance fade,
// low air between the hills, and warm light gathered around the sun on screen.
const fogShader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    uNear: { value: 2 },
    uFar: { value: 60000 },
    uDensity: { value: 0.000062 },
    uFogColor: { value: new THREE.Color(0x9fb6c9) },
    uSunColor: { value: new THREE.Color(0xffd9a6) },
    uSun: { value: new THREE.Vector2(0.5, 0.5) },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform float uNear;
    uniform float uFar;
    uniform float uDensity;
    uniform vec3 uFogColor;
    uniform vec3 uSunColor;
    uniform vec2 uSun;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float d = texture2D(tDepth, vUv).x;
      float z = (uNear * uFar) / max(uFar - d * (uFar - uNear), 1.0);
      float fog = 1.0 - exp(-pow(z * uDensity, 2.0));
      float glow = smoothstep(0.9, 0.0, distance(vUv, uSun));
      vec3 col = mix(uFogColor, uSunColor, glow * 0.65);
      gl_FragColor = vec4(mix(c.rgb, col, clamp(fog, 0.0, 0.78)), c.a);
    }`,
};

// Motion blur: a short radial smear that grows with speed. Six taps keep the
// smear smooth, so bright windows do not break up into white streaks.
const motionShader = (taps) => ({
  defines: { TAPS: taps },
  uniforms: { tDiffuse: { value: null }, uAmount: { value: 0 } },
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uAmount;
    varying vec2 vUv;
    void main() {
      if (uAmount < 0.002) { gl_FragColor = texture2D(tDiffuse, vUv); return; }
      vec2 dir = vUv - 0.5;
      // strongest at the frame edge, nearly clean in the middle, so the
      // towers stay readable while the speed still reads
      float edge = 0.35 + 0.65 * smoothstep(0.12, 0.62, length(dir));
      vec3 acc = vec3(0.0);
      for (int i = 0; i < TAPS; i++) {
        float t = float(i) / float(TAPS - 1);
        acc += texture2D(tDiffuse, vUv - dir * uAmount * edge * 0.016 * t).rgb;
      }
      gl_FragColor = vec4(acc / float(TAPS), 1.0);
    }`,
});

// Cinematic grade: warm highlights and cool shadows, a little chromatic
// aberration at the frame edge, a vignette and fine film grain. One pass.
const gradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.44 },
    uGrain: { value: 0.022 },
    uSat: { value: 1.2 },
    uAberration: { value: 0.0018 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uSat;
    uniform float uAberration;
    varying vec2 vUv;

    float hash21(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

    void main() {
      vec2 dir = vUv - 0.5;
      vec2 ab = dir * uAberration;
      vec3 col = vec3(
        texture2D(tDiffuse, vUv + ab).r,
        texture2D(tDiffuse, vUv).g,
        texture2D(tDiffuse, vUv - ab).b);

      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));

      // split tone: shadows lean blue, highlights lean warm
      vec3 cool = vec3(0.91, 1.00, 1.09);
      vec3 warm = vec3(1.08, 1.00, 0.89);
      col *= mix(cool, warm, smoothstep(0.08, 0.95, luma));

      col = mix(vec3(luma), col, uSat);
      // a gentle film contrast lifts the mid tones and keeps the blacks black
      col = clamp((col - 0.5) * 1.12 + 0.5, 0.0, 4.0);

      float vig = 1.0 - uVignette * pow(clamp(length(dir) * 1.25, 0.0, 1.0), 2.6);
      col *= vig;

      float g = hash21(vUv * 1024.0 + fract(uTime * 7.3) * 91.7) - 0.5;
      col += g * uGrain;

      gl_FragColor = vec4(col, 1.0);
    }`,
};

// Soft sun shadows on every device. The shadow flags and the light are set up
// here, so phones get shadows too. Big meshes (sky, ocean, terrain) receive
// the shadow but do not throw it, which keeps the extra draw cheap.
function enableSoftShadows(renderer, scene, low) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const sun = scene.children.find((o) => o.isDirectionalLight);
  if (!sun) return;
  sun.castShadow = true;
  // A tight box around the jet and a normal bias keep the fine window
  // pattern of the towers from turning into white speckle (shadow acne).
  const box = low ? 900 : 1400;
  sun.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);
  sun.shadow.bias = low ? -0.0012 : -0.0006;
  sun.shadow.normalBias = low ? 2 : 1.2;
  sun.shadow.radius = 3;
  const sc = sun.shadow.camera;
  sc.left = -box; sc.right = box; sc.top = box; sc.bottom = -box;
  sc.near = 200; sc.far = 9000;
  sc.updateProjectionMatrix();
  if (sun.target && !sun.target.parent) scene.add(sun.target);

  scene.traverse((o) => {
    if (!o.isMesh && !o.isInstancedMesh) return;
    const geo = o.geometry;
    if (!geo) return;
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    const r = geo.boundingSphere ? geo.boundingSphere.radius : 0;
    o.receiveShadow = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const solid = mats.length > 0 && mats.every((m) => m && !m.transparent);
    if (solid && r > 0 && r < 3000) o.castShadow = true;
  });
}

export function createPost(renderer, scene, camera, opts = {}) {
  const low = !!opts.low;
  const size = renderer.getSize(new THREE.Vector2());
  const dpr = renderer.getPixelRatio();

  enableSoftShadows(renderer, scene, low);

  const target = new THREE.WebGLRenderTarget(size.x * dpr, size.y * dpr, {
    type: THREE.HalfFloatType,
    // edges get a little smoothing on every device, so towers and wings
    // do not stair-step
    samples: low ? 2 : 4,
  });
  const depthTex = new THREE.DepthTexture(Math.round(size.x * dpr), Math.round(size.y * dpr));
  depthTex.type = THREE.UnsignedIntType;
  target.depthTexture = depthTex;

  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(dpr);
  composer.setSize(size.x, size.y);

  composer.addPass(new RenderPass(scene, camera));
  // (bloom threshold above 1 keeps the sky from washing out)

  // Volumetric fog reads the depth buffer. On a phone that buffer comes back
  // empty and the frame turns black, so phones use the low haze in the world
  // shader instead.
  let fogPass = null;
  if (!low) {
    fogPass = new ShaderPass(fogShader);
    fogPass.uniforms.tDepth.value = depthTex;
    fogPass.uniforms.uNear.value = camera.near;
    fogPass.uniforms.uFar.value = camera.far;
    composer.addPass(fogPass);
  }

  // Speed blur runs on every device; the phone version is cheaper.
  const motionPass = new ShaderPass(motionShader(low ? 6 : 8));
  composer.addPass(motionPass);

  // God rays are a 10-24 tap blur of the whole screen: a phone skips them.
  const godPass = new ShaderPass(godRayShader(low ? 8 : 24));
  godPass.enabled = !low;
  composer.addPass(godPass);

  // Phones skip the lens passes: they cost two full-screen draws each.
  let anaPass = null;
  let flarePass = null;
  if (!low) {
    anaPass = new ShaderPass(anamorphicShader(12));
    composer.addPass(anaPass);
    flarePass = new ShaderPass(flareShader);
    composer.addPass(flarePass);
  }

  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x * (low ? 0.3 : 1), size.y * (low ? 0.3 : 1)), low ? 0.34 : 0.5, 0.62, low ? 1.2 : 0.95);
  composer.addPass(bloom);

  const gradePass = new ShaderPass(gradeShader);
  gradePass.uniforms.uVignette.value = low ? 0.36 : 0.44;
  gradePass.uniforms.uGrain.value = low ? 0.014 : 0.022;
  gradePass.uniforms.uAberration.value = low ? 0.0008 : 0.0018;
  gradePass.uniforms.uSat.value = low ? 1.16 : 1.2;
  composer.addPass(gradePass);

  composer.addPass(new OutputPass());

  const aspect = () => size.x / size.y;

  return {
    composer,
    render(sunScreen, sunVisible, elapsed = 0, speed = 0) {
      if (fogPass) {
        fogPass.uniforms.uSun.value.copy(sunScreen);
        fogPass.uniforms.uNear.value = camera.near;
        fogPass.uniforms.uFar.value = camera.far;
      }
      motionPass.uniforms.uAmount.value = Math.max(0, Math.min(1, (speed - 130) / 300));
      godPass.uniforms.uSun.value.copy(sunScreen);
      godPass.uniforms.uStrength.value = sunVisible ? 0.22 : 0;
      godPass.uniforms.uTime.value = elapsed;
      godPass.uniforms.uAspect.value = aspect();
      gradePass.uniforms.uTime.value = elapsed;

      if (flarePass) {
        const d = Math.hypot(sunScreen.x - 0.5, sunScreen.y - 0.5);
        flarePass.uniforms.uSun.value.copy(sunScreen);
        flarePass.uniforms.uVisible.value = sunVisible ? 1 : 0;
        flarePass.uniforms.uStretch.value = 0.12 + Math.min(0.85, d * 1.15);
        flarePass.uniforms.uAspect.value = aspect();
      }
      void anaPass;
      composer.render();
    },
    setPixelRatio(r) {
      composer.setPixelRatio(r);
    },
    setSize(w, h) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      composer.setSize(w, h);
      bloom.setSize(w * (low ? 0.3 : 1), h * (low ? 0.3 : 1));
      const r = renderer.getPixelRatio();
      depthTex.image.width = Math.round(w * r);
      depthTex.image.height = Math.round(h * r);
      depthTex.needsUpdate = true;
    },
  };
}
