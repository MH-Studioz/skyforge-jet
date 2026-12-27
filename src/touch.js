// Touch pad and buttons for phones. Returns the input object that the flight
// model reads, so the same code runs on a desktop and a phone.

export function createTouchInput(opts) {
  const { canvas, fireMissile, toggleFlaps, launchFlares } = opts;
  const touchIn = { pitch: 0, roll: 0, fire: false, boost: false };

  const stick = document.getElementById('stick');
  const knob = document.getElementById('knob');
  const radius = () => stick.clientWidth * 0.42;

  let stickId = null;
  const moveStick = (e) => {
    const r = stick.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const lim = radius();
    const len = Math.hypot(dx, dy);
    if (len > lim) { dx *= lim / len; dy *= lim / len; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    touchIn.roll = Math.max(-1, Math.min(1, -dx / lim));
    touchIn.pitch = Math.max(-1, Math.min(1, -dy / lim));
  };

  stick.addEventListener('pointerdown', (e) => {
    stickId = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    moveStick(e);
  });
  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId === stickId) moveStick(e);
  });
  const releaseStick = (e) => {
    if (e.pointerId !== stickId) return;
    stickId = null;
    knob.style.transform = '';
    touchIn.roll = 0;
    touchIn.pitch = 0;
  };
  stick.addEventListener('pointerup', releaseStick);
  stick.addEventListener('pointercancel', releaseStick);

  const bindHold = (id, on, off) => {
    const el = document.getElementById(id);
    const down = (e) => { e.preventDefault(); el.classList.add('on'); on(); };
    const up = () => { el.classList.remove('on'); off(); };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
  };
  bindHold('btnFire', () => { touchIn.fire = true; }, () => { touchIn.fire = false; });
  bindHold('btnBoost', () => { touchIn.boost = true; }, () => { touchIn.boost = false; });
  bindHold('btnMsl', () => fireMissile(), () => {});
  bindHold('btnFlap', () => toggleFlaps(), () => {});
  bindHold('btnFlare', () => launchFlares(), () => {});

  document.addEventListener('touchmove', (e) => {
    if (e.target === canvas) e.preventDefault();
  }, { passive: false });

  return touchIn;
}
