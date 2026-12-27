import * as THREE from 'three';

// Storm weather: rain streaks and lightning. The rain is one draw call and
// falls inside the shader, so a slow phone does not pay for it.
const rainVert = `
attribute float aSeed;
attribute float aTail;
uniform float uTime;
uniform vec3 uCam;
varying float vFade;
void main() {
  vec3 p = position;
  float H = 460.0;
  float fall = 150.0 + aSeed * 120.0;
  float y = mod(p.y - uTime * fall, H);
  float x = mod(p.x - uTime * 28.0, 900.0) - 450.0;
  float z = mod(p.z - uTime * 9.0, 900.0) - 450.0;
  vec3 world = uCam + vec3(x - aTail * 3.6, y - 120.0 - aTail * 10.0, z - aTail * 1.2);
  vec4 mv = modelViewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mv;
  vFade = smoothstep(340.0, 30.0, -mv.z);
}
`;

const rainFrag = `
uniform float uOn;
varying float vFade;
void main() {
  gl_FragColor = vec4(0.66, 0.78, 0.90, 0.38 * vFade * uOn);
}
`;

export function createWeather(scene, opts = {}) {
  const low = !!opts.low;
  const COUNT = low ? 700 : 1800;
  const positions = new Float32Array(COUNT * 2 * 3);
  const seeds = new Float32Array(COUNT * 2);
  const tails = new Float32Array(COUNT * 2);

  for (let i = 0; i < COUNT; i++) {
    const x = (Math.random() - 0.5) * 900;
    const y = Math.random() * 460;
    const z = (Math.random() - 0.5) * 900;
    const seed = Math.random();
    for (let k = 0; k < 2; k++) {
      const n = i * 2 + k;
      positions[n * 3] = x;
      positions[n * 3 + 1] = y;
      positions[n * 3 + 2] = z;
      seeds[n] = seed;
      tails[n] = k;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  geo.setAttribute('aTail', new THREE.BufferAttribute(tails, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uOn: { value: 0 },
    },
    vertexShader: rainVert,
    fragmentShader: rainFrag,
    transparent: true,
    depthWrite: false,
    fog: false,
  });

  const rain = new THREE.LineSegments(geo, mat);
  rain.frustumCulled = false;
  rain.visible = false;
  scene.add(rain);

  let on = false;
  let flash = 0;
  let nextStrike = 3 + Math.random() * 5;

  return {
    setActive(value) {
      on = !!value;
      rain.visible = on;
      mat.uniforms.uOn.value = on ? 1 : 0;
      if (!on) flash = 0;
    },
    get active() { return on; },
    // returns 0..1 lightning brightness; onThunder fires once per strike
    update(dt, camera, onThunder) {
      mat.uniforms.uTime.value += dt;
      mat.uniforms.uCam.value.copy(camera.position);
      if (!on) return 0;

      if (nextStrike > 0) {
        nextStrike -= dt;
        if (nextStrike <= 0) {
          nextStrike = 4 + Math.random() * 9;
          flash = 1;
          if (onThunder) onThunder();
        }
      }
      flash = Math.max(0, flash - dt * 2.6);
      // a short double pulse reads better than one long fade
      const a = Math.pow(flash, 1.6);
      return a * (0.55 + 0.45 * Math.sin(flash * 34));
    },
  };
}
