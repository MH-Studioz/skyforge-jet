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
        float disc = smoothstep(rad, rad * 0.5, r) * 0.16;
        float ring = smoothstep(rad * 0.72, rad * 0.94, r) * smoothstep(rad * 1.02, rad * 0.92, r) * 0.28;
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
      acc += vec3(0.45, 0.70, 1.0) * streak * 0.09;

      gl_FragColor = vec4(base.rgb + acc * uVisible, 1.0);
    }`,
};

export function createPost(renderer, scene, camera, opts = {}) {
  const low = !!opts.low;
  const size = renderer.getSize(new THREE.Vector2());
  const dpr = renderer.getPixelRatio();

  const target = new THREE.WebGLRenderTarget(size.x * dpr, size.y * dpr, {
    type: THREE.HalfFloatType,
    samples: low ? 0 : 2,
  });

  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(dpr);
  composer.setSize(size.x, size.y);

  composer.addPass(new RenderPass(scene, camera));
  // (bloom threshold above 1 keeps the sky from washing out)

  const godPass = new ShaderPass(godRayShader(low ? 16 : 28));
  composer.addPass(godPass);

  const anaPass = new ShaderPass(anamorphicShader(low ? 8 : 16));
  composer.addPass(anaPass);

  const flarePass = new ShaderPass(flareShader);
  composer.addPass(flarePass);

  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x * (low ? 0.5 : 1), size.y * (low ? 0.5 : 1)), 0.32, 0.6, 1.25);
  composer.addPass(bloom);

  composer.addPass(new OutputPass());

  const aspect = () => size.x / size.y;

  return {
    composer,
    render(sunScreen, sunVisible, elapsed = 0) {
      godPass.uniforms.uSun.value.copy(sunScreen);
      godPass.uniforms.uStrength.value = sunVisible ? 0.22 : 0;
      godPass.uniforms.uTime.value = elapsed;
      godPass.uniforms.uAspect.value = aspect();

      const d = Math.hypot(sunScreen.x - 0.5, sunScreen.y - 0.5);
      flarePass.uniforms.uSun.value.copy(sunScreen);
      flarePass.uniforms.uVisible.value = sunVisible ? 1 : 0;
      flarePass.uniforms.uStretch.value = 0.12 + Math.min(0.85, d * 1.15);
      flarePass.uniforms.uAspect.value = aspect();
      composer.render();
    },
    setPixelRatio(r) {
      composer.setPixelRatio(r);
    },
    setSize(w, h) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      composer.setSize(w, h);
      bloom.setSize(w * (low ? 0.5 : 1), h * (low ? 0.5 : 1));
    },
  };
}
