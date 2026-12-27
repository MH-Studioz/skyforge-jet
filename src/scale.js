// Keeps the frame rate steady by changing how many pixels are drawn.
// Slow frames draw fewer pixels, fast frames give the detail back.

export function createAdaptiveResolution(opts) {
  const { renderer, camera, post, particles, maxDpr } = opts;
  let scale = 1;
  let acc = 0;
  let count = 0;

  function apply() {
    const dpr = maxDpr * scale;
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    post.setPixelRatio(dpr);
    post.setSize(window.innerWidth, window.innerHeight);
    particles.setViewportHeight(window.innerHeight * dpr);
  }

  function adapt(dt) {
    acc += dt;
    count++;
    if (acc < 1.2) return;
    const avg = acc / count;
    acc = 0;
    count = 0;
    let next = scale;
    if (avg > 0.024) next = Math.max(0.6, scale - 0.1);
    else if (avg < 0.0165) next = Math.min(1, scale + 0.05);
    if (Math.abs(next - scale) < 0.01) return;
    scale = next;
    apply();
  }

  // after a rotation the new buffer may be too big, so drop back a little
  function onResize() {
    scale = Math.max(scale, 0.85);
    apply();
  }

  return { apply, adapt, onResize, get scale() { return scale; } };
}
