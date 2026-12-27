// Keeps the frame rate steady by changing how many pixels are drawn.
// Slow frames draw fewer pixels, fast frames give the detail back.
// The scale only moves after a wait, so the buffers are not rebuilt all the
// time: a rebuild costs a GPU stall and is felt as a stutter.

export function createAdaptiveResolution(opts) {
  const { renderer, camera, post, particles } = opts;
  let maxDpr = opts.maxDpr;
  const MIN = 0.55;
  let scale = opts.startScale ?? 1;
  let acc = 0;
  let count = 0;
  let wait = 0;          // seconds before the next change is allowed
  let upBlocked = 0;     // after a drop, no gain for a while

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
    if (wait > 0) { wait -= dt; return; }
    if (acc < 1.5) return;
    const avg = acc / count;
    acc = 0;
    count = 0;

    let next = scale;
    if (avg > 0.024) next = Math.max(MIN, scale - 0.15);          // under ~42 fps
    else if (avg > 0.0195) next = Math.max(MIN, scale - 0.07);    // under ~51 fps
    else if (avg < 0.0135 && upBlocked <= 0) next = Math.min(1, scale + 0.05);

    if (Math.abs(next - scale) < 0.03) { wait = 1.2; return; }
    if (next < scale) { upBlocked = 8; wait = 2.5; }
    else { wait = 3; }
    scale = next;
    apply();
  }

  // after a rotation the new buffer may be too big, so drop back a little
  function onResize() {
    scale = Math.min(scale, 0.85);
    wait = 1;
    upBlocked = 6;
    apply();
  }

  // the graphics setting can raise or lower the pixel cap
  function setMaxDpr(value) {
    maxDpr = Math.max(0.5, value);
    if (scale > 1) scale = 1;
    wait = 1;
    upBlocked = 4;
    apply();
  }

  return {
    apply,
    adapt,
    onResize,
    setMaxDpr,
    tick(dt) { if (upBlocked > 0) upBlocked -= dt; },
    get scale() { return scale; },
  };
}
