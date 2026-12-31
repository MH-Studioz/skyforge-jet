// SKYFORGE city ground map: one painted street map per city (roads, junc-
// tions, zebra crossings, kerbs, sidewalks, parks, parking lots).
import * as THREE from 'three';

const STEP = 132, HALF = 1500, ROAD_H = 13, WALK = 7;

export function seedRng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
export function glowTex() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.6)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ------------------------------------------------------------------ ground
export function paintGround(city, S) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const k = S / 3000;
  const rand = seedRng((city.x * 13 + city.z * 7 + 77) | 0);
  g.save();
  g.scale(k, k);
  const M = (x) => x + HALF;

  // base ground: packed earth and concrete dust, a little mottled
  g.fillStyle = '#77746b';
  g.fillRect(0, 0, 3000, 3000);
  for (let i = 0; i < 160; i++) {
    const x = rand() * 3000, y = rand() * 3000, r = 60 + rand() * 220;
    g.fillStyle = rand() < 0.5 ? 'rgba(50,52,46,0.07)' : 'rgba(170,164,150,0.06)';
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }

  // blocks: sidewalk ring, then lot (plaza, parking, park)
  for (let i = 0; i < city.blocks.length; i++) {
    const b = city.blocks[i];
    const lx = b.x - city.x, lz = b.z - city.z;
    const hw = b.w / 2 + WALK, hd = b.d / 2 + WALK;
    const park = rand() < 0.13;
    // sidewalk slab with a soft edge shadow
    g.fillStyle = 'rgba(20,22,24,0.28)';
    g.fillRect(M(lx - hw) - 1.5, M(lz - hd) - 1.5, hw * 2 + 3, hd * 2 + 3);
    const sc = 178 + Math.floor(rand() * 22);
    g.fillStyle = `rgb(${sc},${sc - 3},${sc - 11})`;
    g.fillRect(M(lx - hw), M(lz - hd), hw * 2, hd * 2);
    // paving joints on the walk
    g.strokeStyle = 'rgba(70,70,66,0.35)';
    g.lineWidth = 1.1;
    g.strokeRect(M(lx - hw), M(lz - hd), hw * 2, hd * 2);
    g.strokeRect(M(lx - hw + 2.2), M(lz - hd + 2.2), hw * 2 - 4.4, hd * 2 - 4.4);

    const iw = b.w, id = b.d;
    if (park) {
      g.fillStyle = '#4e6b3c';
      g.fillRect(M(lx - iw / 2), M(lz - id / 2), iw, id);
      for (let t = 0; t < 14; t++) {
        const tx = lx + (rand() - 0.5) * (iw - 10), tz = lz + (rand() - 0.5) * (id - 10), tr = 3.5 + rand() * 4;
        g.fillStyle = 'rgba(24,44,22,0.55)';
        g.beginPath(); g.arc(M(tx + 1.5), M(tz + 1.5), tr, 0, Math.PI * 2); g.fill();
        g.fillStyle = rand() < 0.5 ? '#3f6a34' : '#4a7438';
        g.beginPath(); g.arc(M(tx), M(tz), tr, 0, Math.PI * 2); g.fill();
      }
      g.strokeStyle = 'rgba(190,180,150,0.5)';
      g.lineWidth = 2.4;
      g.beginPath();
      g.moveTo(M(lx - iw / 2), M(lz));
      g.quadraticCurveTo(M(lx), M(lz) - id * 0.3, M(lx + iw / 2), M(lz + id * 0.15));
      g.stroke();
    } else if (rand() < 0.3) {
      // parking lot with stalls
      g.fillStyle = '#4a4e54';
      g.fillRect(M(lx - iw / 2), M(lz - id / 2), iw, id);
      g.strokeStyle = 'rgba(228,224,206,0.5)';
      g.lineWidth = 1.2;
      for (let sx = lx - iw / 2 + 6; sx < lx + iw / 2 - 3; sx += 9) {
        g.beginPath(); g.moveTo(M(sx), M(lz - id / 2 + 3)); g.lineTo(M(sx), M(lz - id / 2 + 15)); g.stroke();
        g.beginPath(); g.moveTo(M(sx), M(lz + id / 2 - 15)); g.lineTo(M(sx), M(lz + id / 2 - 3)); g.stroke();
      }
    } else {
      // building forecourt / plaza, tinted per block
      const v = 96 + Math.floor(rand() * 34);
      g.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
      g.fillRect(M(lx - iw / 2), M(lz - id / 2), iw, id);
      g.strokeStyle = 'rgba(255,255,255,0.06)';
      g.lineWidth = 1.4;
      for (let q = 12; q < iw; q += 18) {
        g.beginPath(); g.moveTo(M(lx - iw / 2 + q), M(lz - id / 2)); g.lineTo(M(lx - iw / 2 + q), M(lz + id / 2)); g.stroke();
      }
      g.fillStyle = 'rgba(18,20,22,0.22)';
      g.fillRect(M(lx - iw / 2), M(lz - id / 2), iw, id * 0.12);
    }
  }

  // main road grid: road lines sit between the blocks, on multiples of STEP
  const lines = [];
  for (let n = -11; n <= 11; n++) lines.push(n * STEP);
  g.fillStyle = '#454a51';
  for (const b of lines) {
    g.fillRect(M(b - ROAD_H), 0, ROAD_H * 2, 3000);
    g.fillRect(0, M(b - ROAD_H), 3000, ROAD_H * 2);
  }

  // asphalt texture: patches, long tyre wear and dark tracks
  for (const b of lines) {
    for (let i = 0; i < 26; i++) {
      const t = rand() * 3000, ln = 30 + rand() * 90;
      g.fillStyle = rand() < 0.5 ? 'rgba(18,20,22,0.22)' : 'rgba(120,124,130,0.10)';
      g.fillRect(M(t), M(b - ROAD_H + rand() * 8), ln, 4 + rand() * 8);
      g.fillRect(M(b - ROAD_H + rand() * 8), M(t), 4 + rand() * 8, ln);
    }
    g.fillStyle = 'rgba(14,15,17,0.16)';
    for (const o of [-9.6, -3.4, 3.4, 9.6]) {
      g.fillRect(M(b + o) - 1.6, 0, 3.2, 3000);
      g.fillRect(0, M(b + o) - 1.6, 3000, 3.2);
    }
  }

  // lane paint: double yellow centre, dashed white lane lines, solid edges
  for (const b of lines) {
    g.fillStyle = 'rgba(240,198,80,0.92)';
    g.fillRect(M(b - 0.75), 0, 1.1, 3000);
    g.fillRect(M(b + 0.75), 0, 1.1, 3000);
    g.fillRect(0, M(b - 0.75), 3000, 1.1);
    g.fillRect(0, M(b + 0.75), 3000, 1.1);
    g.fillStyle = 'rgba(238,236,222,0.7)';
    g.fillRect(M(b - ROAD_H + 1.1), 0, 1.0, 3000);
    g.fillRect(M(b + ROAD_H - 2.1), 0, 1.0, 3000);
    g.fillRect(0, M(b - ROAD_H + 1.1), 3000, 1.0);
    g.fillRect(0, M(b + ROAD_H - 2.1), 3000, 1.0);
    g.fillStyle = 'rgba(238,236,222,0.8)';
    for (let d = 0; d < 3000; d += 22) {
      for (const o of [-6.5, 6.5]) {
        g.fillRect(M(b + o) - 0.6, d, 1.3, 10);
        g.fillRect(d, M(b + o) - 0.6, 10, 1.3);
      }
    }
  }

  // junctions: clean asphalt, zebra crossings and stop bars
  for (const bx of lines) {
    for (const bz of lines) {
      g.fillStyle = '#454a51';
      g.fillRect(M(bx - ROAD_H), M(bz - ROAD_H), ROAD_H * 2, ROAD_H * 2);
      for (let i = 0; i < 3; i++) {
        g.fillStyle = 'rgba(0,0,0,0.10)';
        g.fillRect(M(bx - ROAD_H + rand() * 16), M(bz - ROAD_H + rand() * 16), 8 + rand() * 10, 5 + rand() * 8);
      }
      g.fillStyle = 'rgba(232,230,220,0.78)';
      // zebra bars on each approach
      for (let s = -ROAD_H + 3; s < ROAD_H - 3; s += 3.1) {
        g.fillRect(M(bx + s), M(bz - ROAD_H - 7.5), 1.7, 5.5);
        g.fillRect(M(bx + s), M(bz + ROAD_H + 2.0), 1.7, 5.5);
        g.fillRect(M(bx - ROAD_H - 7.5), M(bz + s), 5.5, 1.7);
        g.fillRect(M(bx + ROAD_H + 2.0), M(bz + s), 5.5, 1.7);
      }
      // stop bars
      g.fillStyle = 'rgba(232,230,220,0.7)';
      g.fillRect(M(bx + 1.6), M(bz - ROAD_H - 10.4), ROAD_H - 2.6, 1.4);
      g.fillRect(M(bx - ROAD_H + 1.0), M(bz + ROAD_H + 9.0), ROAD_H - 2.6, 1.4);
      g.fillRect(M(bx - ROAD_H - 10.4), M(bz + 1.6), 1.4, ROAD_H - 2.6);
      g.fillRect(M(bx + ROAD_H + 9.0), M(bz - ROAD_H + 1.0), 1.4, ROAD_H - 2.6);
      // manhole covers
      g.fillStyle = 'rgba(20,22,24,0.55)';
      g.beginPath(); g.arc(M(bx + 4), M(bz + 3.5), 1.5, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(M(bx - 5), M(bz - 4), 1.5, 0, Math.PI * 2); g.fill();
    }
  }
  g.restore();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function paintFade() {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, S * 0.34, S / 2, S / 2, S * 0.5);
  gr.addColorStop(0, '#ffffff');
  gr.addColorStop(0.55, '#e2e2e2');
  gr.addColorStop(1, '#000000');
  g.fillStyle = gr;
  g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}
