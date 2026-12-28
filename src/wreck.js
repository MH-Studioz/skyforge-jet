// After a crash the wreck sank at 40 m/s and pulled the camera under the
// ground. From below, the ground is culled and the far hills show up as dark
// shards. Hold the wreck at the height where it went down instead.
const hold = { mode: '', y: 0 };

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
  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
