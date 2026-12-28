import * as THREE from 'three';
import { terrainHeight } from './world.js?v=21';
import { glowSprite } from './jet.js?v=21';
import { createBoom } from './boom.js?v=27';

// Flight model, weapons and targets. Everything shared with the main loop
// comes in through `env`, so this module owns no global state.
//
// env: { jet, particles, drones, missiles, state, keys, touchIn,
//        getElapsed, getMode, fx: { shake, throttle },
//        showWarn, endGame, resetDrone, debris }
export function createGame(env) {
  const { jet, particles, drones, missiles, state, touchIn } = env;
  const enemies = env.enemies || [];
  const cities = env.cities || (env.city ? [env.city] : []);
  const held = (...codes) => codes.some((c) => env.keys.has(c));

  const tmpV = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();
  const tmpE = new THREE.Euler(0, 0, 0, 'XYZ');
  const worldV = new THREE.Vector3();
  const localUp = new THREE.Vector3();
  const upv = new THREE.Vector3(0, 1, 0);
  const flares = [];
  const hitPos = new THREE.Vector3();

  const boom = env.scene ? createBoom(env.scene) : null;

  function jetForward() {
    return fwd.set(0, 0, -1).applyQuaternion(jet.group.quaternion);
  }

  function spawnBurst(pos, count, color, speed, size, gravity = 0) {
    for (let i = 0; i < count; i++) {
      tmpV.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
        .normalize()
        .multiplyScalar(speed * (0.3 + Math.random() * 0.9));
      particles.spawn(pos, tmpV, {
        color,
        life: 0.5 + Math.random() * 0.9,
        size: size * (0.6 + Math.random() * 0.9),
        drag: 1.4,
        grow: 0.8,
        gravity,
      });
    }
  }

  function explode(pos, scale = 1) {
    // a white flash, three fireballs, a shockwave ring and dark smoke
    if (boom) boom.burst(pos, scale);

    // sparks fly out fast and fall back down, fire chunks drift and cool
    spawnBurst(pos, 40, 0xfff3cf, 210 * scale, 1.7, 90);
    spawnBurst(pos, 34, 0xffb45a, 95 * scale, 6.0 * scale, 24);
    spawnBurst(pos, 20, 0xff7a26, 55 * scale, 10 * scale, 8);
    // black smoke and light dust, in the normal-blended layer
    if (boom) {
      boom.smokeAt(pos, 30, 46 * scale, 14 * scale, 3.0);
      boom.smokeAt(pos, 10, 30, 9 * scale, 2.0, 0x8f877a);
    }
    if (env.debris) env.debris(pos, scale);

    // the blast reaches a city, the port or a base
    const hitSites = [...cities];
    if (env.harbor) hitSites.push(env.harbor);
    if (env.airbase) hitSites.push(env.airbase);
    if (env.base) hitSites.push(env.base);
    for (const site of hitSites) {
      const hits = site.damageAt(pos, 190 * scale, 70 * scale);
      for (const h of hits) {
        hitPos.set(h.x, h.y, h.z);
        spawnBurst(hitPos, 18, 0xffc070, 60 * scale, 3.2 * scale);
        spawnBurst(hitPos, 12, 0xfff0c8, 130, 1.6);
        if (boom) boom.smokeAt(hitPos, 8, 26, 8 * scale, 2.4);
        if (h.collapse) {
          hitPos.y += 14;
          spawnBurst(hitPos, 14, 0xffb45a, 40, 5.0);
          if (boom) boom.smokeAt(hitPos, 26, 40, 12, 3.2, 0x8a8175);
          env.fx.shake = Math.min(1, env.fx.shake + 0.5);
        }
      }
    }
    // flak guns close to the blast go up with it
    if (env.hostiles) {
      for (const g of env.hostiles.damageAt(pos, 200 * scale)) {
        hitPos.set(g.x, g.y, g.z);
        spawnBurst(hitPos, 16, 0xffc070, 60 * scale, 3.2 * scale);
        if (boom) boom.smokeAt(hitPos, 10, 28, 8, 2.4);
      }
    }
    // Only a missile kill starts the kill cam (see updateMissiles).
    // Other blasts keep the camera steady so the bars do not flash.
    if (env.sound) env.sound.explosion(scale);
    env.fx.shake = Math.min(1, env.fx.shake + 0.35 * scale);
    // slow motion and a short camera kick when a drone goes up
    env.fx.slow = Math.max(env.fx.slow || 0, 0.45 + 0.28 * scale);
    if (env.fx.kickPos) env.fx.kickPos.copy(pos);
    env.fx.kick = Math.min(1.4, (env.fx.kick || 0) + 0.55 * scale);
  }

  // ------------------------------------------------------------- missions
  // Radio: short text calls, with a squelch from the sound module. A cooldown
  // stops the same line from filling the screen.
  let radioCd = 0;
  function radio(text, force = false, who = 'CONTROL') {
    if (!env.radio) return;
    if (!force && radioCd > 0) return;
    radioCd = force ? 1.5 : 4;
    env.radio(text, who);
  }

  // Wingman: a second pilot talks you through the flight, so the sky feels
  // less empty. Short lines, never more than one every half minute.
  let wingCd = 22;
  let wingIndex = 0;
  const WING_LINES = [
    'Viper here. I have your wing.',
    'Stay low and fast. The flak is thick.',
    'Keep turning. Bandits hate a straight line.',
    'I see smoke below. Good work.',
    'Watch your hull. It does not come back easy.',
    'Marker is on your scope. Go get it.',
    'Nice flying. Keep your speed up.',
  ];
  function wingman(dt) {
    if (mission.ended) return;
    wingCd -= dt;
    if (wingCd > 0) return;
    wingCd = 26 + Math.random() * 20;
    radio(WING_LINES[wingIndex % WING_LINES.length], true, 'VIPER');
    wingIndex++;
  }

  const mission = { index: 0, progress: 0, base: 0, done: 0, ended: false, startedAt: 0 };
  const MISSIONS = [
    { kind: 'drones', need: 3, text: 'SHOOT DOWN 3 DRONES', hint: 'Drones circle the coast near your start.', reward: 300 },
    { kind: 'port', need: 8, text: 'HIT 8 TARGETS AT THE HARBOUR', hint: 'Containers, cranes and ships. Fly to the marker.', reward: 400, where: 'port' },
    { kind: 'jets', need: 3, text: 'SHOOT DOWN 3 ENEMY JETS', hint: 'They hunt you. Use cannon or missile.', reward: 500, where: 'air' },
    { kind: 'west', need: 5, text: 'LEVEL 5 BLOCKS IN WEST CITY', hint: 'Bomb the towers in the west city.', reward: 600, where: 'west' },
    { kind: 'airbase', need: 5, text: 'WRECK THE AIRBASE: 5 TARGETS', hint: 'Parked jets, hangars and fuel tanks.', reward: 600, where: 'airbase' },
    { kind: 'base', need: 6, text: 'DESTROY THE RADAR BASE: 6 TARGETS', hint: 'Radar, launchers and tanks.', reward: 800, where: 'base' },
    { kind: 'city', need: 3, text: 'NIGHT RAID: LEVEL 3 BLOCKS', hint: 'The city lights are on. Bomb it from above.', reward: 900, where: 'city', night: true },
    { kind: 'base', need: 3, text: 'STORM RUN: HIT THE RADAR BASE', hint: 'Rain, wind and flak. Follow the marker.', reward: 1000, where: 'base', storm: true },
  ];

  // Live kill count for a site, so one blast can move the goal by several.
  function siteKills(kind) {
    if (kind === 'port') return env.harbor ? env.harbor.kills : 0;
    if (kind === 'west') return env.city2 ? env.city2.destroyed : 0;
    if (kind === 'airbase') return env.airbase ? env.airbase.kills : 0;
    if (kind === 'base') return env.base ? env.base.kills : 0;
    if (kind === 'city') return env.city ? env.city.destroyed : 0;
    return 0;
  }
  const seen = { port: 0, west: 0, airbase: 0, base: 0, city: 0 };

  function beginMission() {
    const m = MISSIONS[mission.index % MISSIONS.length];
    mission.progress = 0;
    mission.ended = false;
    mission.base = siteKills(m.kind);
    if (m.kind in seen) seen[m.kind] = mission.base;
    mission.startedAt = env.getElapsed();
    if (env.onMission) env.onMission(m, mission.index + 1);
  }

  // The host shows a card and calls this when the player is ready, so a new
  // goal never starts while the medal for the last one is still on screen.
  function nextMission() {
    mission.index++;
    beginMission();
  }

  function setMission(i) {
    const n = MISSIONS.length;
    mission.index = Math.max(0, Math.min(n - 1, Math.round(i) || 0));
    mission.done = Math.min(mission.done, mission.index);
    beginMission();
  }

  function completeMission() {
    if (mission.ended) return;
    const m = MISSIONS[mission.index % MISSIONS.length];
    mission.ended = true;
    state.score += m.reward;
    mission.done++;
    state.missiles = Math.min(12, state.missiles + 2);
    state.flares = Math.min(30, state.flares + 6);
    state.health = Math.min(100, state.health + 15);
    if (env.sound) env.sound.success();
    radio('Mission complete. Good work.', true);
    const info = {
      text: m.text,
      hint: m.hint,
      reward: m.reward,
      number: mission.index + 1,
      total: MISSIONS.length,
      done: mission.done,
      time: Math.max(0, env.getElapsed() - mission.startedAt),
      last: mission.index + 1 >= MISSIONS.length,
    };
    if (env.onMissionComplete) env.onMissionComplete(info);
    else nextMission();
  }

  function addProgress(kind, amount = 1) {
    if (mission.ended) return;
    const m = MISSIONS[mission.index % MISSIONS.length];
    if (!m || m.kind !== kind) return;
    mission.progress += amount;
    if (mission.progress >= m.need) completeMission();
  }

  function updateMissions() {
    if (mission.ended) return;
    const m = MISSIONS[mission.index % MISSIONS.length];
    if (!m || !(m.kind in seen)) return;
    const now = siteKills(m.kind);
    if (now === seen[m.kind]) return;
    seen[m.kind] = now;
    mission.progress = Math.max(0, now - mission.base);
    if (mission.progress >= m.need) completeMission();
  }

  function resetMissions() {
    mission.index = 0;
    mission.done = 0;
    if (boom) boom.clear();
    beginMission();
  }

  // Where the player should fly for the current goal.
  const goalV = new THREE.Vector3();
  function objectivePos(out = goalV) {
    const m = MISSIONS[mission.index % MISSIONS.length];
    if (!m) return null;
    if (m.where === 'port' && env.harbor) {
      return out.set(env.harbor.x, env.harbor.y + 120, env.harbor.z);
    }
    if (m.where === 'west' && env.city2) {
      return out.set(env.city2.x, env.city2.y + 260, env.city2.z);
    }
    if (m.where === 'airbase' && env.airbase) {
      return out.set(env.airbase.x, env.airbase.y + 160, env.airbase.z);
    }
    if (m.where === 'base' && env.base) {
      return out.set(env.base.x, env.base.y + 160, env.base.z);
    }
    if (m.where === 'city' && env.city) {
      return out.set(env.city.x, env.city.y + 320, env.city.z);
    }
    if (m.where === 'air') {
      let best = null, bestD = 1e9;
      for (const e of enemies) {
        if (!e.alive) continue;
        const d = e.obj.position.distanceToSquared(jet.group.position);
        if (d < bestD) { bestD = d; best = e; }
      }
      if (best) return out.copy(best.obj.position);
    }
    let best = null, bestD = 1e9;
    for (const d of drones) {
      if (!d.alive) continue;
      const dist = d.obj.position.distanceToSquared(jet.group.position);
      if (dist < bestD) { bestD = dist; best = d; }
    }
    return best ? out.copy(best.obj.position) : out.set(jet.group.position.x, 900, jet.group.position.z - 3000);
  }

  function damageDrone(drone, amount) {
    if (!drone.alive) return;
    drone.health -= amount;
    spawnBurst(drone.obj.position, 8, 0xffd27f, 30, 2.2);
    if (drone.health <= 0) {
      drone.alive = false;
      drone.obj.visible = false;
      explode(drone.obj.position, 1.4);
      state.score += 100;
      addProgress('drones');
      radio('Splash one. Good kill.', false, 'VIPER');
      setTimeout(() => env.resetDrone(drone, true), 2200);
    }
  }

  // --------------------------------------------------------- enemy jets
  let enemyWarnCd = 0;
  function damageEnemy(e, amount) {
    if (!e.alive) return;
    e.health -= amount;
    spawnBurst(e.obj.position, 10, 0xff9a5a, 40, 2.4);
    if (e.health <= 0) {
      e.alive = false;
      e.obj.visible = false;
      explode(e.obj.position, 1.6);
      state.score += 250;
      addProgress('jets');
      radio('Bandit down. Keep the pressure on.', false, 'VIPER');
      setTimeout(() => env.resetEnemy(e, true), 4000);
    }
  }

  const enemyDir = new THREE.Vector3();
  const enemyLook = new THREE.Vector3();
  const playerPos = new THREE.Vector3();
  function updateEnemies(dt) {
    const elapsed = env.getElapsed();
    playerPos.copy(jet.group.position);
    if (enemyWarnCd > 0) enemyWarnCd -= dt;

    for (const e of enemies) {
      if (!e.alive) continue;
      const pos = e.obj.position;

      enemyDir.copy(playerPos).sub(pos);
      const dist = enemyDir.length() || 1;
      enemyDir.multiplyScalar(1 / dist);

      // turn toward the player with a limited rate, so they can be shaken
      const turn = 1 - Math.exp(-dt * 0.85);
      e.dir.lerp(enemyDir, turn).normalize();

      const ground = terrainHeight(pos.x, pos.z);
      if (pos.y < ground + 220) e.dir.y = Math.max(e.dir.y, 0.6);
      if (pos.y > 3800) e.dir.y = Math.min(e.dir.y, -0.2);
      e.dir.normalize();

      e.speed = 210 + (e.skill || 0) * 40;
      pos.addScaledVector(e.dir, e.speed * dt);
      e.obj.lookAt(enemyLook.copy(pos).add(e.dir));
      e.obj.rotateZ(Math.sin(elapsed * 1.4 + (e.phase || 0)) * 0.3);

      // engine trail
      if (Math.random() < 0.5) {
        tmpV.copy(e.dir).multiplyScalar(-40);
        particles.spawn(pos, tmpV, { color: 0x6a6a6a, life: 0.5, size: 2.6, drag: 0.8, grow: 2.4, wind: true });
      }

      if (dist > 9000) { env.resetEnemy(e, true); continue; }

      e.cd = Math.max(0, (e.cd || 0) - dt);
      if (dist < 1400 && e.cd <= 0) {
        tmpV.copy(playerPos).sub(pos).normalize();
        if (tmpV.dot(e.dir) > 0.96) {
          e.cd = 1.9 + Math.random() * 1.2;
          // A long, bright tracer line: the player has to see the burst
          // coming from behind, not only hear it.
          for (let i = 0; i < 7; i++) {
            particles.spawn(pos, tmpV.clone().multiplyScalar(1400 + i * 45), {
              color: 0xffe0a0, life: 0.55, size: 3.6, drag: 0.15,
            });
          }
          particles.spawn(pos, tmpV.clone().multiplyScalar(1500), {
            color: 0xffffff, life: 0.4, size: 2.2, drag: 0.15,
          });
          state.health -= 3;
          if (window.__skyforgeHit) window.__skyforgeHit(pos, 'GUNFIRE');
          state.lock = 2.2;
          if (env.sound) env.sound.enemyShot();
          radio('Enemy fire. Break now.', true);
          env.fx.shake = Math.min(1, env.fx.shake + 0.22);
          spawnBurst(playerPos, 6, 0xffd8a8, 40, 1.8);
          if (state.health <= 0) {
            state.health = 0;
            explode(playerPos, 2.2);
            env.endGame();
            return;
          }
        }
      }

      // warn when an enemy sits behind the jet
      if (enemyWarnCd <= 0) {
        jetForward();
        tmpV.copy(pos).sub(playerPos);
        if (dist < 1200 && tmpV.normalize().dot(fwd) < -0.4) {
          env.showWarn('ENEMY ON YOUR SIX', 1.0);
          radio('Enemy on your six.', true);
          enemyWarnCd = 4;
        }
      }
    }
  }

  // Nearest target inside a narrow cone ahead of the jet.
  function aimTarget(range, cosLimit) {
    let best = null, bestDist = 1e9;
    const scan = (arr) => {
      for (const t of arr) {
        if (!t.alive) continue;
        tmpV.copy(t.obj.position).sub(jet.group.position);
        const dist = tmpV.length();
        if (dist > range || dist < 1) continue;
        if (tmpV.normalize().dot(fwd) > cosLimit && dist < bestDist) {
          bestDist = dist;
          best = t;
        }
      }
    };
    scan(drones);
    scan(enemies);
    return best;
  }

  function fireCannon() {
    if (state.cannonCd > 0) return;
    state.cannonCd = 0.075;
    if (env.sound) env.sound.cannon();
    jetForward();
    const muzzle = worldV.copy(jet.group.position).addScaledVector(fwd, 9);
    particles.spawn(muzzle, tmpV.copy(fwd).multiplyScalar(1600), {
      color: 0xffe6a0, life: 0.7, size: 2.6, drag: 0.1,
    });
    particles.spawn(muzzle, tmpV.copy(fwd).multiplyScalar(1700), {
      color: 0xffffff, life: 0.45, size: 1.5, drag: 0.1,
    });

    const best = aimTarget(1800, 0.996);
    if (!best) return;
    if (best.obj.userData.enemy) damageEnemy(best, 40);
    else damageDrone(best, 40);
  }

  function toggleFlaps() {
    state.flaps = !state.flaps;
    env.showWarn(state.flaps ? 'FLAPS DOWN' : 'FLAPS UP', 0.9);
  }

  // Decoy flares: bright hot dots that fall away and leave smoke trails.
  // Missiles that touch one burst on the flare, not on the jet.
  function launchFlares() {
    if (state.flares <= 0) { env.showWarn('NO FLARES', 0.9); return; }
    state.flares = Math.max(0, state.flares - 4);
    if (env.sound) env.sound.flare();
    radio('Flares out.', true);
    jetForward();
    const rightV = new THREE.Vector3(1, 0, 0).applyQuaternion(jet.group.quaternion);
    for (let i = 0; i < 6; i++) {
      const p = new THREE.Vector3().copy(jet.group.position).addScaledVector(fwd, 3);
      p.x += (Math.random() - 0.5) * 4;
      p.y -= 1.4;
      p.z += (Math.random() - 0.5) * 4;
      const sprite = glowSprite(0xffb45a, 8.0);
      sprite.position.copy(p);
      if (env.scene) env.scene.add(sprite);

      flares.push({
        pos: p,
        sprite,
        // they keep most of the jet's speed at first, so they hang in view
        // behind the tail, then drag slows them and they fall away
        vel: new THREE.Vector3(
          fwd.x * state.speed * 0.99 + rightV.x * (i - 1.5) * 5 + (Math.random() - 0.5) * 3,
          -1 - Math.random() * 2,
          fwd.z * state.speed * 0.99 + rightV.z * (i - 1.5) * 5 + (Math.random() - 0.5) * 3
        ),
        life: 4.2 + Math.random() * 0.9,
      });
      particles.spawn(p, tmpV.set(0, 0, 0), {
        color: 0xfff0c0, life: 0.6, size: 6.4, drag: 0.6, grow: 1.4,
      });
      particles.spawn(p, tmpV.set(0, 0, 0), {
        color: 0xffffff, life: 0.22, size: 2.6, drag: 1.4, grow: 2.0,
      });
    }
    env.showWarn('FLARES OUT', 0.8);
  }

  function updateFx(dt) {
    if (boom) boom.update(dt);
  }

  function updateFlares(dt) {
    for (let i = flares.length - 1; i >= 0; i--) {
      const f = flares[i];
      f.life -= dt;
      if (f.life <= 0) {
        if (f.sprite && f.sprite.parent) f.sprite.parent.remove(f.sprite);
        if (f.sprite) f.sprite.material.dispose();
        flares.splice(i, 1);
        continue;
      }
      f.vel.y -= 14 * dt;
      f.vel.multiplyScalar(1 - Math.min(0.15 * dt, 1));
      f.pos.addScaledVector(f.vel, dt);
      if (f.sprite) {
        f.sprite.position.copy(f.pos);
        f.sprite.material.opacity = Math.min(1, f.life * 1.4) * (0.75 + 0.25 * Math.sin(f.life * 30));
      }
      particles.spawn(f.pos, tmpV.set(0, 0, 0), {
        color: 0xffe2a0, life: 0.28, size: 7.0, drag: 2,
      });
      particles.spawn(f.pos, tmpV.set(0, 0, 0), {
        color: 0xffffff, life: 0.16, size: 3.4, drag: 2,
      });
      if (Math.random() < 0.55) {
        particles.spawn(f.pos, tmpV.set(0, 0, 0), {
          color: 0x9a9a9a, life: 0.9, size: 2.4, drag: 0.9, grow: 2.4, wind: true,
        });
      }
    }
  }

  function fireMissile() {
    if (state.missileCd > 0 || state.missiles <= 0) return;

    let target = null, bestDist = 1e9;
    const pick = (arr) => {
      for (const d of arr) {
        if (!d.alive) continue;
        jetForward();
        const dist = d.obj.position.distanceTo(jet.group.position);
        tmpV.copy(d.obj.position).sub(jet.group.position).normalize();
        if (dist < bestDist && dist < 9000 && tmpV.dot(fwd) > 0.3) { bestDist = dist; target = d; }
      }
    };
    pick(enemies);
    pick(drones);
    if (!target) { env.showWarn('NO TARGET AHEAD'); return; }

    const m = missiles.find((x) => !x.alive);
    if (!m) return;

    state.missileCd = 0.7;
    state.missiles--;
    if (env.sound) env.sound.missile();
    radio('Fox two. Missile away.', true);
    jetForward();
    m.alive = true;
    m.life = 9;
    m.target = target;
    m.pos.copy(jet.group.position).addScaledVector(fwd, 6);
    m.dir.copy(fwd);
    m.mesh.visible = true;
    m.mesh.position.copy(m.pos);
  }

  function hitGround(dmg, text) {
    state.health -= dmg;
    if (env.sound) env.sound.hit();
    env.fx.shake = 1;
    env.showWarn(text, 1.4);
    if (window.__skyforgeHit) window.__skyforgeHit(null, text || 'IMPACT');
    // kick the nose up so the player can recover
    jet.group.quaternion.multiply(tmpQ.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.22));
    if (state.health <= 0) {
      state.health = 0;
      explode(jet.group.position, 2.2);
      env.endGame();
    }
  }

  let hullWarnCd = 0;
  function updateFlight(dt) {
    const clamp1 = (v) => Math.max(-1, Math.min(1, v));
    if (radioCd > 0) radioCd -= dt;
    if (hullWarnCd > 0) hullWarnCd -= dt;
    if (state.health > 0 && state.health < 40 && hullWarnCd <= 0) {
      hullWarnCd = 14;
      radio('Hull is low. Fly carefully.', true);
    }
    wingman(dt);
    const pitchIn = clamp1(((held('KeyW', 'ArrowUp') ? 1 : 0) - (held('KeyS', 'ArrowDown') ? 1 : 0)) + touchIn.pitch);
    const rollIn = clamp1(((held('KeyA', 'ArrowLeft') ? 1 : 0) - (held('KeyD', 'ArrowRight') ? 1 : 0)) + touchIn.roll);
    const yawIn = (held('KeyQ') ? 1 : 0) - (held('KeyE') ? 1 : 0);
    // afterburner runs on energy: it drains fast and refills when you let go
    const wantBoost = held('ShiftLeft', 'ShiftRight') || touchIn.boost;
    const boosting = wantBoost && state.energy > 1;
    if (boosting) {
      state.energy = Math.max(0, state.energy - 30 * dt);
    } else if (state.energy < 100) {
      state.energy = Math.min(100, state.energy + 16 * dt);
    }
    state.boosting = boosting;

    // Bank control with a limit: holding A or D rolls to about 60 degrees and
    // stops there. With no input the wings level out again.
    right.set(1, 0, 0).applyQuaternion(jet.group.quaternion);
    const bankNow = Math.asin(Math.max(-1, Math.min(1, right.y)));
    const rollRate = rollIn * 1.7 - bankNow * 1.6;

    tmpE.set(pitchIn * 0.95 * dt, yawIn * 0.55 * dt, rollRate * dt, 'XYZ');
    jet.group.quaternion.multiply(tmpQ.setFromEuler(tmpE)).normalize();

    // Bank to turn, like a real aircraft: when a wing is down the nose walks
    // around the horizon. This is what makes A/D and the arrow keys turn.
    right.set(1, 0, 0).applyQuaternion(jet.group.quaternion);
    if (Math.abs(right.y) > 0.015) {
      const turnRate = right.y * 1.05 * Math.min(1, state.speed / 230);
      jet.group.quaternion.premultiply(tmpQ.setFromAxisAngle(upv, turnRate * dt)).normalize();
    }

    // Speeds are in metres per second. A fighter cruises near 215 m/s
    // (about 775 km/h) and reaches about 520 m/s (1870 km/h) with the
    // afterburner. A steep climb bleeds speed, as it does in real flight,
    // and lowered flaps slow the jet down for a tight turn.
    jetForward();
    const climb = Math.max(0, fwd.y);
    const flapDrag = state.flaps ? 0.68 : 1;
    const targetSpeed = (boosting ? 520 : 215) * (1 - 0.3 * climb) * flapDrag;
    const spool = boosting ? 0.55 : 0.4;
    state.speed += (targetSpeed - state.speed) * (1 - Math.exp(-dt * spool));

    jet.group.position.addScaledVector(fwd, state.speed * dt);

    const pos = jet.group.position;
    if (pos.y > 4200) pos.y = 4200;

    const r = Math.hypot(pos.x, pos.z);
    if (r > 13500) {
      const k = 13500 / r;
      pos.x *= k;
      pos.z *= k;
      env.showWarn('LEAVING ZONE');
    }

    for (const c of cities) {
      if (c.hitTest(pos)) { hitGround(55, 'BUILDING IMPACT'); break; }
    }
    if (env.harbor && env.harbor.hitTest(pos)) hitGround(55, 'PORT IMPACT');
    if (env.airbase && env.airbase.hitTest(pos)) hitGround(55, 'AIRBASE IMPACT');
    if (env.base && env.base.hitTest(pos)) hitGround(55, 'BASE IMPACT');

    const ground = terrainHeight(pos.x, pos.z);
    if (ground > 0) {
      if (pos.y < ground + 7) {
        pos.y = ground + 7;
        hitGround(45, 'TERRAIN IMPACT');
      }
    } else if (pos.y < 8) {
      pos.y = 8;
      hitGround(60, 'WATER IMPACT');
    }

    if (env.getMode() === 'play') {
      state.cannonCd = Math.max(0, state.cannonCd - dt);
      state.missileCd = Math.max(0, state.missileCd - dt);
      if (held('Space') || touchIn.fire) fireCannon();
      if (held('KeyF')) fireMissile();
    }

    // afterburner level for visuals
    const want = boosting ? 1 : 0.35;
    env.fx.throttle += (want - env.fx.throttle) * (1 - Math.exp(-dt * 4));
    jet.setThrottle(env.fx.throttle);

    // G load from the control inputs: hard turns pull vapor over the wings
    // even below the speed where the air itself starts to condense.
    const turnLoad = Math.abs(pitchIn) + Math.abs(rollIn) * 0.45 + Math.abs(yawIn) * 0.35;
    const gTarget = turnLoad * (0.45 + Math.min(1, state.speed / 480));
    env.fx.gLoad += (gTarget - env.fx.gLoad) * (1 - Math.exp(-dt * 5));

    const speedVapor = THREE.MathUtils.clamp((state.speed - 230) / 230, 0.06, 1);
    const gVapor = Math.min(0.9, env.fx.gLoad * 0.55);
    jet.vaporMaterial.uniforms.uIntensity.value = Math.min(1.2, speedVapor + gVapor);
    jet.vaporMaterial.uniforms.uTime.value = env.getElapsed();

    // control surfaces move with the input, so the rudder and flaps show
    env.fx.rudder += (yawIn - env.fx.rudder) * (1 - Math.exp(-dt * 9));
    env.fx.flap += ((state.flaps ? 1 : 0) - env.fx.flap) * (1 - Math.exp(-dt * 5));
  }

  function emitExhaust() {
    if (Math.random() >= 0.9) return;
    for (const local of jet.nozzleLocal) {
      worldV.copy(local);
      jet.group.localToWorld(worldV);
      jetForward();
      tmpV.copy(fwd).multiplyScalar(-state.speed * 0.12);
      tmpV.x += (Math.random() - 0.5) * 6;
      tmpV.y += (Math.random() - 0.5) * 6;
      tmpV.z += (Math.random() - 0.5) * 6;
      particles.spawn(worldV, tmpV, {
        color: env.fx.throttle > 0.7 ? 0x9fd0ff : 0xc8b8a0,
        life: 0.22 + Math.random() * 0.25,
        size: 1.1 + env.fx.throttle * 1.6,
        drag: 1.2,
        grow: 1.5,
      });
    }
  }

  function updateDrones(dt) {
    const elapsed = env.getElapsed();
    for (const d of drones) {
      if (!d.alive) continue;
      d.angle += d.omega * dt;
      const x = d.center.x + Math.cos(d.angle) * d.radius;
      const z = d.center.z + Math.sin(d.angle) * d.radius;
      const y = d.center.y + Math.sin(elapsed * 0.6 + d.bob) * 40;
      d.obj.position.set(x, y, z);

      const na = d.angle + 0.2 * Math.sign(d.omega);
      tmpV.set(d.center.x + Math.cos(na) * d.radius, y, d.center.z + Math.sin(na) * d.radius);
      d.obj.lookAt(tmpV);
      d.obj.rotateZ(Math.sin(elapsed * 1.7 + d.bob) * 0.25);
    }
  }

  function updateMissiles(dt) {
    for (const m of missiles) {
      if (!m.alive) continue;
      m.life -= dt;

      if (m.target && m.target.alive) {
        tmpV.copy(m.target.obj.position).sub(m.pos).normalize();
        m.dir.lerp(tmpV, 1 - Math.exp(-dt * 3.2)).normalize();
      }
      m.pos.addScaledVector(m.dir, 620 * dt);
      m.mesh.position.copy(m.pos);
      m.mesh.lookAt(tmpV.copy(m.pos).add(m.dir));

      tmpV.copy(m.dir).multiplyScalar(-90);
      particles.spawn(m.pos, tmpV, {
        color: 0xdadada, life: 0.9, size: 3.2, drag: 0.9, grow: 2.6, wind: true,
      });
      particles.spawn(m.pos, tmpV, {
        color: 0xffcf8a, life: 0.12, size: 2.0, drag: 1.5,
      });

      let boom = false;
      // a flare in the path takes the hit instead of the jet
      for (const f of flares) {
        if (m.pos.distanceTo(f.pos) < 45) { boom = true; break; }
      }
      let kill = false;
      if (!boom && m.target && m.target.alive && m.pos.distanceTo(m.target.obj.position) < 60) {
        if (m.target.obj.userData.enemy) damageEnemy(m.target, 120);
        else damageDrone(m.target, 120);
        boom = true;
        kill = true;
      }
      if (!boom) {
        for (const c of cities) if (c.hitTest(m.pos)) { boom = true; break; }
      }
      if (!boom && env.harbor && env.harbor.hitTest(m.pos)) boom = true;
      if (!boom && env.airbase && env.airbase.hitTest(m.pos)) boom = true;
      if (!boom && env.base && env.base.hitTest(m.pos)) boom = true;
      if (m.life <= 0 || m.pos.y < terrainHeight(m.pos.x, m.pos.z) + 5) boom = true;

      if (boom) {
        m.alive = false;
        m.mesh.visible = false;
        // a missile kill gets the long slow motion camera; start it before the
        // blast so this hit, and not the generic one, sets the shot
        if (kill && env.onCinematic) env.onCinematic(m.pos.clone(), 2.4);
        explode(m.pos, 0.9);
        if (kill && env.fx) env.fx.slow = Math.max(env.fx.slow || 0, 1.5);
      }
    }
  }

  beginMission();

  return {
    explode, fireCannon, fireMissile, updateFlight, emitExhaust,
    damagePlayer: hitGround,
    updateDrones, updateMissiles, updateFlares, updateFx, updateEnemies,
    updateMissions, resetMissions, objectivePos, nextMission, setMission,
    toggleFlaps, launchFlares,
    get flares() { return flares; },
    get mission() {
      const m = MISSIONS[mission.index % MISSIONS.length];
      return {
        text: m.text,
        hint: m.hint,
        need: m.need,
        reward: m.reward,
        progress: Math.min(mission.progress, m.need),
        number: mission.index + 1,
        total: MISSIONS.length,
        done: mission.done,
        where: m.where || 'air',
        night: !!m.night,
        storm: !!m.storm,
      };
    },
    get missions() {
      return MISSIONS.map((m) => m.text);
    },
  };
}
