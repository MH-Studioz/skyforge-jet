import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// God rays: radial blur of the bright sky, pulled toward the sun on screen.
const godRayShader = (steps) => ({
  defines: { STEPS: steps },
  uniforms: {
    tDiffuse: { value: null },
    uSun: { value: new THREE.Vector2(0.5, 0.5) },
    uStrength: { value: 0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uSun;
    uniform float uStrength;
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
      float near = 1.0 - smoothstep(0.0, 1.2, distance(vUv, uSun));
      gl_FragColor = vec4(base.rgb + acc * uStrength * (0.18 + near * 0.5), 1.0);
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

  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x * (low ? 0.5 : 1), size.y * (low ? 0.5 : 1)), 0.32, 0.6, 1.25);
  composer.addPass(bloom);

  composer.addPass(new OutputPass());

  return {
    composer,
    render(sunScreen, sunVisible) {
      godPass.uniforms.uSun.value.copy(sunScreen);
      godPass.uniforms.uStrength.value = sunVisible ? 0.22 : 0;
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
