// Faithful 3D translations of the 4 user-supplied Central Park / TechPack Group floor plans:
//   Floor 1  — Ground-floor Lobby (Central Park, Reception, Mont Blanc, Segafredo 2-storey cafe)
//   Floor 2  — TechPack Group 2nd Floor (Trapezoid oak office, kitchen, conference, meeting rooms)
//   Floor 13 — TechPack Software Group 13th Floor (Grey carpet, foosball, standing desks, wood wall unit)
//   Floor 14 — TechPack Group 14th Floor (Slanted west glass, granite island tea room, teal/navy zones)
//
// All coordinates are transformed directly from the attached HTML plans into centered local Three.js
// coordinates (+X east, +Z south, +Y up) with y = 0 at the finished slab top.

import * as THREE from "three";
import {
  TOWER_ARCH,
  TOWER_FRONT_Z_E,
  TOWER_FRONT_Z_W,
  getTowerFootprintPoly,
  getTowerFrontInfo,
  getTowerFrontZ,
} from "./tower_floors.js";

export const CUSTOM_FLOOR_NUMBERS = new Set([1, 2, 13, 14]);
export function isCustomFloor(floorNum) {
  return CUSTOM_FLOOR_NUMBERS.has(floorNum);
}

const SLAB_H = 0.36;
const WALL_H = 3.84;

// ─── Shared Procedural Texture Helpers ───────────────────────────────────────
function makeSignTexture(w, h, drawFn, { repeat = false } = {}) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  drawFn(g, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.anisotropy = 4;
  return tex;
}

// Cached real-logo loader + border flood-fill outer-white background removal (preserves interior white shapes!)
const _logoImageCache = new Map();
function loadCachedLogoImage(url) {
  if (typeof Image === "undefined") return Promise.resolve(null);
  if (_logoImageCache.has(url)) return _logoImageCache.get(url);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
  _logoImageCache.set(url, p);
  return p;
}

function stripOuterWhiteBg(img, { monochromeTint = null } = {}) {
  const iw = img.naturalWidth || img.width || 128;
  const ih = img.naturalHeight || img.height || 128;
  const oc = document.createElement("canvas");
  oc.width = iw;
  oc.height = ih;
  const og = oc.getContext("2d");
  if (!og || !og.getImageData) return img;
  og.drawImage(img, 0, 0, iw, ih);
  const imgData = og.getImageData(0, 0, iw, ih);
  const d = imgData.data;
  const n = iw * ih;
  const visited = new Uint8Array(n);
  const queue = new Int32Array(n);
  let qHead = 0;
  let qTail = 0;

  const isBgLike = (idx) => {
    const o = idx * 4;
    return d[o + 3] < 24 || (d[o] > 226 && d[o + 1] > 226 && d[o + 2] > 226);
  };
  const enqueue = (idx) => {
    if (!visited[idx] && isBgLike(idx)) {
      visited[idx] = 1;
      queue[qTail++] = idx;
    }
  };
  for (let x = 0; x < iw; x++) {
    enqueue(x);
    enqueue((ih - 1) * iw + x);
  }
  for (let y = 0; y < ih; y++) {
    enqueue(y * iw);
    enqueue(y * iw + (iw - 1));
  }
  while (qHead < qTail) {
    const cur = queue[qHead++];
    d[cur * 4 + 3] = 0;
    const cx = cur % iw;
    const cy = (cur - cx) / iw;
    if (cx > 0) enqueue(cur - 1);
    if (cx + 1 < iw) enqueue(cur + 1);
    if (cy > 0) enqueue(cur - iw);
    if (cy + 1 < ih) enqueue(cur + iw);
  }
  // Softly feather 1-px light anti-aliased fringe adjacent to knocked-out outer background
  for (let idx = 0; idx < n; idx++) {
    if (visited[idx]) continue;
    const o = idx * 4;
    const minC = Math.min(d[o], d[o + 1], d[o + 2]);
    if (minC > 210) {
      const cx = idx % iw;
      const cy = (idx - cx) / iw;
      const touchesBg =
        (cx > 0 && visited[idx - 1]) ||
        (cx + 1 < iw && visited[idx + 1]) ||
        (cy > 0 && visited[idx - iw]) ||
        (cy + 1 < ih && visited[idx + iw]);
      if (touchesBg) {
        d[o + 3] = Math.round(d[o + 3] * Math.max(0, (245 - minC) / 35));
      }
    }
  }
  if (monochromeTint) {
    const hex = monochromeTint.replace("#", "");
    const tr = parseInt(hex.slice(0, 2), 16);
    const tg = parseInt(hex.slice(2, 4), 16);
    const tb = parseInt(hex.slice(4, 6), 16);
    for (let idx = 0; idx < n; idx++) {
      const o = idx * 4;
      if (d[o + 3] === 0) continue;
      const lum = (0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2]) / 255;
      // Preserve light interior highlights slightly softer while tinting dark strokes crisply
      const strength = Math.min(1, Math.max(0.18, 1.15 - lum * 0.88));
      d[o] = tr;
      d[o + 1] = tg;
      d[o + 2] = tb;
      d[o + 3] = Math.round(d[o + 3] * strength);
    }
  }
  og.putImageData(imgData, 0, 0);
  return oc;
}

function makeLogoBannerTexture(w, h, bgDrawFn, logoSpecs) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (bgDrawFn) bgDrawFn(g, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  if (typeof Image !== "undefined" && Array.isArray(logoSpecs) && logoSpecs.length > 0) {
    Promise.all(logoSpecs.map((s) => loadCachedLogoImage(s.url).then((img) => ({ spec: s, img })))).then((items) => {
      g.clearRect(0, 0, w, h);
      if (bgDrawFn) bgDrawFn(g, w, h);
      for (const { spec, img } of items) {
        if (!img) continue;
        const processed = stripOuterWhiteBg(img, { monochromeTint: spec.monochromeTint || null });
        const iw = processed.width || img.naturalWidth || 100;
        const ih = processed.height || img.naturalHeight || 100;
        const scale = Math.min(spec.maxW / iw, spec.maxH / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        g.save();
        g.globalAlpha = spec.alpha ?? 1.0;
        if (spec.dropShadow) {
          g.shadowColor = "rgba(0,0,0,0.42)";
          g.shadowBlur = 10;
          g.shadowOffsetX = 3;
          g.shadowOffsetY = 5;
        }
        g.drawImage(processed, spec.cx - dw * 0.5, spec.cy - dh * 0.5, dw, dh);
        g.restore();
      }
      tex.needsUpdate = true;
    });
  }
  return tex;
}

function makeFloorTexture(style, rx = 6, ry = 6) {
  const tex = makeSignTexture(
    256,
    256,
    (g, w, h) => {
      if (style === "marble_white") {
        g.fillStyle = "#ebe7e1";
        g.fillRect(0, 0, w, h);
        g.strokeStyle = "rgba(155,148,136,0.32)";
        g.lineWidth = 2;
        for (let i = 0; i <= w; i += 64) {
          g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke();
          g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke();
        }
        g.strokeStyle = "rgba(170,164,155,0.22)";
        g.lineWidth = 1.5;
        for (let k = 0; k < 8; k++) {
          g.beginPath();
          let vx = (k * 43) % w;
          g.moveTo(vx, 0);
          for (let s = 1; s <= 5; s++) {
            vx += Math.sin(k + s * 1.5) * 26;
            g.lineTo(vx, s * 52);
          }
          g.stroke();
        }
      } else if (style === "oak_washed") {
        const shades = ["#d7cab0", "#d0c2a4", "#dcccaf", "#cab998"];
        for (let row = 0; row < 8; row++) {
          const y = row * 32;
          const shift = (row % 2) * 64;
          for (let col = -1; col < 3; col++) {
            const x = col * 128 + shift;
            g.fillStyle = shades[(row * 5 + col * 3 + 12) % shades.length];
            g.fillRect(x, y, 128, 32);
            g.strokeStyle = "rgba(96,78,52,0.18)";
            g.lineWidth = 1.2;
            g.strokeRect(x, y, 128, 32);
          }
        }
      } else if (style === "carpet_diag") {
        g.fillStyle = "#8e8b89";
        g.fillRect(0, 0, w, h);
        g.strokeStyle = "rgba(255,255,255,0.06)";
        g.lineWidth = 3;
        for (let i = -h; i < w + h; i += 16) {
          g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke();
        }
        g.strokeStyle = "rgba(40,38,36,0.14)";
        g.lineWidth = 2;
        for (let i = 0; i <= w; i += 64) {
          g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke();
          g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke();
        }
      } else if (style === "carpet_f14") {
        g.fillStyle = "#a39c90";
        g.fillRect(0, 0, w, h);
        g.strokeStyle = "rgba(70,62,54,0.14)";
        g.lineWidth = 2;
        for (let i = 0; i <= w; i += 64) {
          g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke();
          g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke();
        }
        for (let i = 0; i < 420; i++) {
          g.fillStyle = i % 2 ? "rgba(255,250,240,0.05)" : "rgba(40,35,30,0.05)";
          g.fillRect((i * 71) % w, (i * 113) % h, 4, 4);
        }
      } else if (style === "wood_dark") {
        const shades = ["#4d3b34", "#44342e", "#554139"];
        for (let row = 0; row < 8; row++) {
          const y = row * 32;
          for (let col = -1; col < 3; col++) {
            const x = col * 128 + (row % 2) * 64;
            g.fillStyle = shades[(row * 3 + col + 9) % shades.length];
            g.fillRect(x, y, 128, 32);
            g.strokeStyle = "rgba(18,12,8,0.28)";
            g.strokeRect(x, y, 128, 32);
          }
        }
      }
    },
    { repeat: true },
  );
  tex.repeat.set(rx, ry);
  return tex;
}

// ─── Geometry & Primitive Helpers ────────────────────────────────────────────
function polyShapeFromXZ(ptsXZ) {
  const s = new THREE.Shape();
  // Shape is built in (x, -z) so rotating -Math.PI/2 around X puts vertex (x, z) at world (x, y, z)
  ptsXZ.forEach(([x, z], i) => {
    if (i === 0) s.moveTo(x, -z);
    else s.lineTo(x, -z);
  });
  s.closePath();
  return s;
}

function makeSlabMesh(ptsXZ, thickness, mat, yTop = 0) {
  const shape = polyShapeFromXZ(ptsXZ);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  // Normalize UVs smoothly so repeating floor textures scale evenly in meters
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) * 0.14, pos.getZ(i) * 0.14);
  }
  uv.needsUpdate = true;
  const m = new THREE.Mesh(geo, mat);
  m.position.y = yTop - thickness;
  m.receiveShadow = true;
  m.castShadow = false;
  return m;
}

function makeFloorTintMesh(ptsXZ, color, y = 0.025, opts = {}) {
  const shape = polyShapeFromXZ(ptsXZ);
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) * 0.18, pos.getZ(i) * 0.18);
  }
  const mat = opts.map
    ? new THREE.MeshStandardMaterial({
        map: opts.map,
        roughness: opts.roughness ?? 0.65,
        metalness: opts.metalness ?? 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    : new THREE.MeshStandardMaterial({
        color,
        roughness: opts.roughness ?? 0.72,
        metalness: opts.metalness ?? 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
  const m = new THREE.Mesh(geo, mat);
  m.position.y = y;
  m.receiveShadow = true;
  return m;
}

function makeEdgeLoop(ptsXZ, y, color = "#39e3ff") {
  const verts = [];
  for (const [x, z] of ptsXZ) verts.push(new THREE.Vector3(x, y, z));
  const geo = new THREE.BufferGeometry().setFromPoints(verts);
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.92 });
  return new THREE.LineLoop(geo, mat);
}

function addBox(parent, x, y0, z, w, h, d, mat, { rotY = 0, cast = true, receive = true } = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y0 + h * 0.5, z);
  m.rotation.y = rotY;
  m.castShadow = cast;
  m.receiveShadow = receive;
  parent.add(m);
  return m;
}

function addWallSeg(parent, x0, z0, x1, z1, h, thick, mat, { y0 = 0, colliders = null } = {}) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 0.02) return null;
  const m = new THREE.Mesh(new THREE.BoxGeometry(len, h, thick), mat);
  m.position.set((x0 + x1) * 0.5, y0 + h * 0.5, (z0 + z1) * 0.5);
  m.rotation.y = -Math.atan2(dz, dx);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  if (colliders && h > 0.7) {
    // Axis-aligned segments add tight box; slanted segments add small stepped boxes
    if (Math.abs(dz) < 0.08 || Math.abs(dx) < 0.08) {
      colliders.push({
        x: (x0 + x1) * 0.5,
        z: (z0 + z1) * 0.5,
        hw: Math.abs(dx) * 0.5 + thick * 0.5,
        hd: Math.abs(dz) * 0.5 + thick * 0.5,
      });
    } else {
      const steps = Math.max(2, Math.ceil(len / 0.8));
      for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) / steps;
        colliders.push({
          x: x0 + dx * t,
          z: z0 + dz * t,
          hw: thick * 0.7 + 0.16,
          hd: thick * 0.7 + 0.16,
        });
      }
    }
  }
  return m;
}

function addGlassWallSeg(parent, x0, z0, x1, z1, h, glassMat, frameMat, { y0 = 0, mullions = true } = {}) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 0.05) return;
  const ang = -Math.atan2(dz, dx);
  const g = new THREE.Group();
  g.position.set((x0 + x1) * 0.5, y0, (z0 + z1) * 0.5);
  g.rotation.y = ang;

  const pane = new THREE.Mesh(new THREE.BoxGeometry(len, h - 0.1, 0.04), glassMat);
  pane.position.y = h * 0.5;
  g.add(pane);

  // Top & bottom black steel frame rails
  const topRail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, 0.1), frameMat);
  topRail.position.y = h - 0.04;
  g.add(topRail);
  const botRail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.07, 0.1), frameMat);
  botRail.position.y = 0.035;
  g.add(botRail);

  if (mullions && len > 1.8) {
    const count = Math.floor(len / 1.9);
    for (let i = 0; i <= count; i++) {
      const mx = -len * 0.5 + (i / Math.max(1, count)) * len;
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, h, 0.09), frameMat);
      m.position.set(mx, h * 0.5, 0);
      g.add(m);
    }
  }
  parent.add(g);
}

function addPerson(parent, x, z, shirtColor, rotY = 0, { hairColor = "#2a2320", pantsColor = "#262b34" } = {}) {
  const p = new THREE.Group();
  p.position.set(x, 0.02, z);
  p.rotation.y = rotY;
  const legM = new THREE.MeshStandardMaterial({ color: pantsColor, roughness: 0.85 });
  const shirtM = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.72 });
  const skinM = new THREE.MeshStandardMaterial({ color: "#efc6a8", roughness: 0.78 });
  const hairM = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.88 });
  addBox(p, -0.09, 0, 0, 0.14, 0.72, 0.15, legM);
  addBox(p, 0.09, 0, 0, 0.14, 0.72, 0.15, legM);
  addBox(p, 0, 0.72, 0, 0.42, 0.58, 0.24, shirtM);
  addBox(p, 0, 1.32, 0, 0.28, 0.3, 0.28, skinM);
  addBox(p, 0, 1.56, -0.02, 0.3, 0.11, 0.3, hairM);
  parent.add(p);
  return p;
}

function addPlant(parent, x, z, scale = 1.0, potColor = "#ebe6dc") {
  const g = new THREE.Group();
  g.position.set(x, 0.02, z);
  g.scale.setScalar(scale);
  const potMat = new THREE.MeshStandardMaterial({ color: potColor, roughness: 0.75 });
  const soilMat = new THREE.MeshStandardMaterial({ color: "#3d2f24", roughness: 0.95 });
  const stemMat = new THREE.MeshStandardMaterial({ color: "#4c3b2c", roughness: 0.9 });
  const leafA = new THREE.MeshStandardMaterial({ color: "#3e8b4e", roughness: 0.75 });
  const leafB = new THREE.MeshStandardMaterial({ color: "#58a863", roughness: 0.72 });

  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.19, 0.48, 10), potMat);
  pot.position.y = 0.24;
  pot.castShadow = true;
  g.add(pot);
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 10), soilMat);
  soil.position.y = 0.47;
  g.add(soil);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.9, 6), stemMat);
  trunk.position.y = 0.9;
  g.add(trunk);

  const offsets = [
    [0, 1.32, 0, 0.28, leafA],
    [0.2, 1.16, 0.14, 0.22, leafB],
    [-0.2, 1.12, 0.12, 0.21, leafB],
    [0.14, 1.08, -0.18, 0.2, leafA],
    [-0.16, 1.24, -0.14, 0.22, leafA],
  ];
  for (const [lx, ly, lz, r, mat] of offsets) {
    const lf = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), mat);
    lf.position.set(lx, ly, lz);
    lf.castShadow = true;
    g.add(lf);
  }
  parent.add(g);
  return g;
}

function addBeanBag(parent, x, z, color) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(0.46, 12, 8),
    new THREE.MeshStandardMaterial({ color, roughness: 0.92 }),
  );
  m.scale.set(1.08, 0.58, 1.02);
  m.position.set(x, 0.24, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function addSofa(parent, x, z, w, d, color, backDir = "N") {
  const g = new THREE.Group();
  g.position.set(x, 0.02, z);
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
  const legMat = new THREE.MeshStandardMaterial({ color: "#2d3035", roughness: 0.5, metalness: 0.5 });
  addBox(g, 0, 0.08, 0, w, 0.34, d, mat);
  // Legs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(g, sx * (w * 0.44), 0, sz * (d * 0.4), 0.06, 0.1, 0.06, legMat, { cast: false });
    }
  }
  if (backDir === "N") addBox(g, 0, 0.42, -d * 0.38, w, 0.4, d * 0.24, mat);
  else if (backDir === "S") addBox(g, 0, 0.42, d * 0.38, w, 0.4, d * 0.24, mat);
  else if (backDir === "W") addBox(g, -w * 0.38, 0.42, 0, w * 0.24, 0.4, d, mat);
  else if (backDir === "E") addBox(g, w * 0.38, 0.42, 0, w * 0.24, 0.4, d, mat);
  parent.add(g);
  return g;
}

function addOfficeChair(parent, x, z, color = "#252930", rotY = 0) {
  const g = new THREE.Group();
  g.position.set(x, 0.02, z);
  g.rotation.y = rotY;
  const seatM = new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
  const metalM = new THREE.MeshStandardMaterial({ color: "#32373f", roughness: 0.42, metalness: 0.65 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.42, 6), metalM);
  base.position.y = 0.21;
  g.add(base);
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.04, 5), metalM);
  foot.position.y = 0.04;
  g.add(foot);
  addBox(g, 0, 0.42, 0, 0.44, 0.07, 0.44, seatM);
  addBox(g, 0, 0.49, -0.19, 0.4, 0.48, 0.06, seatM);
  parent.add(g);
  return g;
}

function addWorkDeskRun(parent, x, z, w, d, seatsA, seatsB, {
  horizontal = true,
  rotY = 0,
  topColor = "#d9be95",
  dividerColor = "#e7edf2",
  chairColor = "#242830",
  legColor = "#42464d",
} = {}) {
  const g = new THREE.Group();
  g.position.set(x, 0.02, z);
  g.rotation.y = rotY;
  const topM = new THREE.MeshStandardMaterial({ color: topColor, roughness: 0.6 });
  const legM = new THREE.MeshStandardMaterial({ color: legColor, roughness: 0.45, metalness: 0.55 });
  const divM = new THREE.MeshStandardMaterial({ color: dividerColor, roughness: 0.35, transparent: true, opacity: 0.72 });
  const monM = new THREE.MeshStandardMaterial({ color: "#1a1f28", roughness: 0.3, metalness: 0.4 });
  const scrM = new THREE.MeshStandardMaterial({ color: "#2d4c73", emissive: "#1f3e66", emissiveIntensity: 0.38, roughness: 0.2 });

  addBox(g, 0, 0.72, 0, w, 0.06, d, topM);
  for (const sx of [-w * 0.46, w * 0.46]) {
    addBox(g, sx, 0, 0, 0.06, 0.72, d * 0.88, legM);
  }
  if (horizontal) {
    addBox(g, 0, 0.78, 0, w - 0.16, 0.32, 0.03, divM, { cast: false });
    for (let i = 0; i < seatsA; i++) {
      const sx = -w * 0.5 + ((i + 0.5) / seatsA) * w;
      addBox(g, sx, 0.78, -0.18, 0.46, 0.28, 0.03, monM);
      addBox(g, sx, 0.8, -0.2, 0.42, 0.24, 0.015, scrM, { cast: false });
      addOfficeChair(g, sx, -d * 0.5 - 0.32, chairColor, 0);
    }
    for (let i = 0; i < seatsB; i++) {
      const sx = -w * 0.5 + ((i + 0.5) / seatsB) * w;
      addBox(g, sx, 0.78, 0.18, 0.46, 0.28, 0.03, monM);
      addBox(g, sx, 0.8, 0.2, 0.42, 0.24, 0.015, scrM, { cast: false });
      addOfficeChair(g, sx, d * 0.5 + 0.32, chairColor, Math.PI);
    }
  } else {
    addBox(g, 0, 0.78, 0, 0.03, 0.32, d - 0.16, divM, { cast: false });
    for (let i = 0; i < seatsA; i++) {
      const sz = -d * 0.5 + ((i + 0.5) / seatsA) * d;
      addBox(g, -0.18, 0.78, sz, 0.03, 0.28, 0.46, monM);
      addBox(g, -0.2, 0.8, sz, 0.015, 0.24, 0.42, scrM, { cast: false });
      addOfficeChair(g, -w * 0.5 - 0.32, sz, chairColor, Math.PI * 0.5);
    }
    for (let i = 0; i < seatsB; i++) {
      const sz = -d * 0.5 + ((i + 0.5) / seatsB) * d;
      addBox(g, 0.18, 0.78, sz, 0.03, 0.28, 0.46, monM);
      addBox(g, 0.2, 0.8, sz, 0.015, 0.24, 0.42, scrM, { cast: false });
      addOfficeChair(g, w * 0.5 + 0.32, sz, chairColor, -Math.PI * 0.5);
    }
  }
  parent.add(g);
  return g;
}

function addRoundTableSet(parent, x, z, radius, tableColor, chairColor, chairCount = 4) {
  const g = new THREE.Group();
  g.position.set(x, 0.02, z);
  const topM = new THREE.MeshStandardMaterial({ color: tableColor, roughness: 0.45 });
  const legM = new THREE.MeshStandardMaterial({ color: "#3d4248", roughness: 0.4, metalness: 0.5 });
  const top = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.06, 18), topM);
  top.position.y = 0.73;
  top.castShadow = true;
  top.receiveShadow = true;
  g.add(top);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.72, 10), legM);
  col.position.y = 0.36;
  g.add(col);
  for (let i = 0; i < chairCount; i++) {
    const a = (i / chairCount) * Math.PI * 2 + 0.4;
    addOfficeChair(
      g,
      Math.cos(a) * (radius + 0.34),
      Math.sin(a) * (radius + 0.34),
      chairColor,
      -a - Math.PI * 0.5,
    );
  }
  parent.add(g);
  return g;
}

function addPendantLight(parent, x, z, y, color = "#fff4d9", shadeColor = "#f4efe6", radius = 0.28) {
  const cord = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.012, Math.max(0.2, WALL_H - y), 6),
    new THREE.MeshBasicMaterial({ color: "#33373d" }),
  );
  cord.position.set(x, y + (WALL_H - y) * 0.5, z);
  parent.add(cord);
  const shade = new THREE.Mesh(
    new THREE.ConeGeometry(radius, 0.26, 12, 1, true),
    new THREE.MeshStandardMaterial({ color: shadeColor, roughness: 0.7, side: THREE.DoubleSide }),
  );
  shade.position.set(x, y + 0.08, z);
  parent.add(shade);
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 8, 6),
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.5, roughness: 0.2 }),
  );
  bulb.position.set(x, y - 0.02, z);
  parent.add(bulb);
}

function addSignPlane(parent, w, h, tex, x, y, z, rotY = 0, emissive = false) {
  const mat = emissive
    ? new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: "#ffffff", emissiveIntensity: 0.85, roughness: 0.35 })
    : new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.position.set(x, y, z);
  m.rotation.y = rotY;
  parent.add(m);
  return m;
}

// ─── Full 3D Recessed Elevator Shaft + Sliding Doors + Illuminated Cab ───────
// Local frame: doorway front faces +Z; shaft recesses backward along -Z.
function add3DElevatorDoor(parent, x, z, width, rotY, label, cm, {
  openFrac = 0,
  glassDoors = true,
  doorColor = "#9b7a52",
  showSign = true,
  shaftD = 1.65,
} = {}) {
  const g = new THREE.Group();
  g.position.set(x, 0.02, z);
  g.rotation.y = rotY;

  const doorH = 2.38;
  const frameH = 2.74;
  const innerW = width;
  const jambW = 0.16;
  const frameD = 0.28;

  const shaftWallMat = new THREE.MeshStandardMaterial({ color: "#1d2229", roughness: 0.72, metalness: 0.25 });
  const cabWallMat = new THREE.MeshStandardMaterial({ color: "#c9c0b0", roughness: 0.38, metalness: 0.2 });
  const mirrorMat = new THREE.MeshStandardMaterial({ color: "#b6c7d4", roughness: 0.08, metalness: 0.88 });
  const sillMat = new THREE.MeshStandardMaterial({ color: "#7f8690", roughness: 0.32, metalness: 0.78 });
  const doorMetalMat = new THREE.MeshStandardMaterial({ color: doorColor, roughness: 0.28, metalness: 0.72 });

  // Deep recessed 3D shaft box behind the doorway (-Z)
  addBox(g, -innerW * 0.5 - 0.08, 0, -shaftD * 0.5, 0.14, frameH + 0.08, shaftD, shaftWallMat);
  addBox(g, innerW * 0.5 + 0.08, 0, -shaftD * 0.5, 0.14, frameH + 0.08, shaftD, shaftWallMat);
  addBox(g, 0, 0, -shaftD, innerW + 0.3, frameH + 0.08, 0.14, shaftWallMat);
  addBox(g, 0, 0, -shaftD * 0.5, innerW + 0.2, 0.08, shaftD, cabWallMat, { cast: false });
  addBox(g, 0, frameH, -shaftD * 0.5, innerW + 0.3, 0.12, shaftD, shaftWallMat);

  // Illuminated interior elevator car back mirror, wood handrail & ceiling LED panel
  addBox(g, 0, 0.08, -shaftD + 0.1, innerW - 0.08, doorH - 0.12, 0.04, mirrorMat, { cast: false });
  addBox(g, 0, 0.96, -shaftD + 0.22, innerW - 0.16, 0.06, 0.06, cm.gold, { cast: false });
  addBox(g, 0, doorH + 0.02, -shaftD * 0.5, innerW - 0.26, 0.05, shaftD - 0.35, cm.warmLed, { cast: false });

  // Beveled 3D outer bronze jamb frame (left, right, deep header transom, floor sill threshold)
  addBox(g, -innerW * 0.5 - jambW * 0.5, 0, frameD * 0.12, jambW, frameH, frameD, cm.bronze);
  addBox(g, innerW * 0.5 + jambW * 0.5, 0, frameD * 0.12, jambW, frameH, frameD, cm.bronze);
  addBox(g, 0, doorH, frameD * 0.12, innerW + jambW * 2, frameH - doorH, frameD, cm.bronze);
  // Subtle metallic floor threshold sill plate with grooved look
  addBox(g, 0, 0, frameD * 0.16, innerW + 0.08, 0.04, frameD + 0.08, sillMat, { cast: false });
  // Thin inner dark reveal trim around opening
  addBox(g, 0, doorH - 0.03, frameD * 0.02, innerW + 0.04, 0.05, 0.12, cm.blackSteel, { cast: false });

  // Two real 3D sliding door leaves with beveled thickness, center parting seam, vision glass & kickplates
  const leafW = innerW * 0.5 - 0.015;
  const slideOffset = Math.max(0, Math.min(0.85, openFrac)) * (leafW * 0.82);
  for (const side of [-1, 1]) {
    const leaf = new THREE.Group();
    leaf.position.set(side * (leafW * 0.5 + 0.008 + slideOffset), 0.04, -0.02);
    const leafH = doorH - 0.06;

    if (glassDoors) {
      // Stile-and-rail 3D glass elevator door leaf
      const stileW = 0.11;
      addBox(leaf, -leafW * 0.5 + stileW * 0.5, 0, 0, stileW, leafH, 0.075, doorMetalMat);
      addBox(leaf, leafW * 0.5 - stileW * 0.5, 0, 0, stileW, leafH, 0.075, doorMetalMat);
      addBox(leaf, 0, 0, 0, leafW, 0.24, 0.075, sillMat); // Bottom kickplate
      addBox(leaf, 0, leafH - 0.16, 0, leafW, 0.16, 0.075, doorMetalMat); // Top rail
      // Recessed tinted glass vision pane
      const pane = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(0.08, leafW - stileW * 2 + 0.02), leafH - 0.4, 0.03),
        cm.glass,
      );
      pane.position.set(0, 0.24 + (leafH - 0.4) * 0.5, 0);
      leaf.add(pane);
    } else {
      // Solid brushed-bronze ribbed 3D elevator door leaf
      addBox(leaf, 0, 0, 0, leafW, leafH, 0.075, doorMetalMat);
      addBox(leaf, 0, 0, 0.04, leafW - 0.02, 0.2, 0.015, sillMat, { cast: false });
      addBox(leaf, 0, 0.24, 0.04, leafW - 0.08, leafH - 0.36, 0.012, cm.bronze, { cast: false });
    }
    // Center rubber safety astragal edge strip
    addBox(leaf, -side * (leafW * 0.5 - 0.014), 0, 0.038, 0.024, leafH, 0.025, cm.blackSteel, { cast: false });
    g.add(leaf);
  }

  // Backlit floor/lift transom sign + subtle LED indicator bar above header
  if (showSign) {
    const elTex = makeSignTexture(160, 56, (ctx, w, h) => {
      ctx.fillStyle = "#121821";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#d9a640";
      ctx.lineWidth = 3;
      ctx.strokeRect(2, 2, w - 4, h - 4);
      ctx.fillStyle = "#8ff1ff";
      ctx.font = "700 26px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, w * 0.5, h * 0.5 + 1);
    });
    addBox(g, 0, doorH + 0.06, frameD * 0.62, innerW * 0.72, 0.26, 0.06, cm.blackSteel);
    addSignPlane(g, innerW * 0.66, 0.22, elTex, 0, doorH + 0.19, frameD * 0.62 + 0.035, 0, true);
  }

  parent.add(g);
  return g;
}

// ─── Detailed 3D Rolling Presentation TV Stand ───────────────────────────────
function addRollingTV(parent, x, z, rotY, cm) {
  const g = new THREE.Group();
  g.position.set(x, 0.02, z);
  g.rotation.y = rotY;

  const steelMat = cm.blackSteel;
  const wheelMat = new THREE.MeshStandardMaterial({ color: "#2b2f36", roughness: 0.7 });
  // H-shaped rolling wheeled base
  addBox(g, -0.58, 0.09, 0, 0.08, 0.06, 0.74, steelMat);
  addBox(g, 0.58, 0.09, 0, 0.08, 0.06, 0.74, steelMat);
  addBox(g, 0, 0.09, -0.06, 1.24, 0.06, 0.1, steelMat);
  // 4 caster wheels touching y=0
  for (const sx of [-0.58, 0.58]) {
    for (const sz of [-0.32, 0.32]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 10), wheelMat);
      wheel.rotation.z = Math.PI * 0.5;
      wheel.position.set(sx, 0.045, sz);
      g.add(wheel);
    }
  }
  // Twin vertical tubular support poles + AV shelf
  for (const sx of [-0.42, 0.42]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 1.56, 10), steelMat);
    pole.position.set(sx, 0.88, -0.06);
    pole.castShadow = true;
    g.add(pole);
  }
  addBox(g, 0, 0.72, 0.06, 0.94, 0.035, 0.34, steelMat);
  addBox(g, 0, 0.755, 0.08, 0.24, 0.04, 0.14, new THREE.MeshStandardMaterial({ color: "#3d444f", roughness: 0.4 })); // speakerphone/remote

  // TV rear housing & slim bezel frame
  addBox(g, 0, 1.06, -0.02, 1.72, 1.04, 0.09, steelMat);
  // Procedural presentation slide screen facing +Z (toward meeting table)
  const tvTex = makeSignTexture(512, 288, (ctx, w, h) => {
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, "#0f1e36");
    bg.addColorStop(1, "#19355c");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    // Header bar
    ctx.fillStyle = "#2f56c7";
    ctx.fillRect(28, 28, 12, 34);
    ctx.fillStyle = "#eaf2ff";
    ctx.font = "700 24px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("TECHPACK · Q4 ROADMAP", 52, 53);
    // Clean bar chart graphics
    const bars = [0.42, 0.65, 0.54, 0.84, 0.74, 0.94];
    bars.forEach((v, i) => {
      const bx = 56 + i * 68;
      const bh = v * 155;
      ctx.fillStyle = i >= 4 ? "#4ad8ff" : "#4f7de0";
      ctx.fillRect(bx, 244 - bh, 42, bh);
    });
    ctx.strokeStyle = "rgba(255,255,255,0.2)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(40, 244);
    ctx.lineTo(472, 244);
    ctx.stroke();
  });
  addSignPlane(g, 1.62, 0.94, tvTex, 0, 1.58, 0.032, 0, true);
  parent.add(g);
  return g;
}

// ─── Shared Materials Factory for the 4 Custom Floors ────────────────────────
function makeCustomMats() {
  const wallCream = new THREE.MeshStandardMaterial({ color: "#ece5d6", roughness: 0.86 });
  const wallSoft = new THREE.MeshStandardMaterial({ color: "#f0ebde", roughness: 0.86 });
  const wallBrown = new THREE.MeshStandardMaterial({ color: "#6e4738", roughness: 0.78 });
  const wallWood = new THREE.MeshStandardMaterial({ color: "#9c7049", roughness: 0.72 });
  const blackSteel = new THREE.MeshStandardMaterial({ color: "#1d2128", roughness: 0.42, metalness: 0.65 });
  const bronze = new THREE.MeshStandardMaterial({ color: "#9d7648", roughness: 0.32, metalness: 0.78 });
  const gold = new THREE.MeshStandardMaterial({ color: "#d9a640", roughness: 0.28, metalness: 0.82 });
  const glass = new THREE.MeshPhysicalMaterial({
    color: "#c8e6f4",
    transparent: true,
    opacity: 0.24,
    roughness: 0.08,
    metalness: 0.05,
    depthWrite: false,
  });
  const glassDark = new THREE.MeshPhysicalMaterial({
    color: "#1e2730",
    transparent: true,
    opacity: 0.36,
    roughness: 0.1,
    metalness: 0.15,
    depthWrite: false,
  });
  const warmLed = new THREE.MeshStandardMaterial({
    color: "#fff5da",
    emissive: "#ffe49e",
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  const cyanHolo = new THREE.MeshBasicMaterial({
    color: "#39e3ff",
    transparent: true,
    opacity: 0.85,
  });
  return { wallCream, wallSoft, wallBrown, wallWood, blackSteel, bronze, gold, glass, glassDark, warmLed, cyanHolo };
}

// Reusable PickPack Group smart parcel locker builder (shared by Floor 1 Lobby & Floor 2 Open Office)
function addPPBoxLocker(parent, ppX, ppZ, rotY = Math.PI * 0.5, unitCode = "PP055", colliders = null, { scaleXZ = 0.80, scaleY = 0.96 } = {}) {
  const ppW = 1.06;
  const ppH = 1.96;
  const ppD = 0.54;
  const frameT = 0.032;
  const bayW = 0.105; // Narrow recessed central service/wiring bay
  const colW = (ppW - frameT * 2 - bayW) * 0.5;
  const innerH = ppH - frameT * 2;
  const leftCX = -bayW * 0.5 - colW * 0.5;
  const rightCX = bayW * 0.5 + colW * 0.5;
  const frontZ = ppD * 0.5;

  const ppG = new THREE.Group();
  ppG.position.set(ppX, 0.02, ppZ);
  ppG.rotation.y = rotY;
  ppG.scale.set(scaleXZ, scaleY, scaleXZ);

  const ppBlue = new THREE.MeshStandardMaterial({ color: "#2d68ab", roughness: 0.48, metalness: 0.22 });
  const ppFrameBlue = new THREE.MeshStandardMaterial({ color: "#255894", roughness: 0.5, metalness: 0.24 });
  const ppSeamMat = new THREE.MeshStandardMaterial({ color: "#15365e", roughness: 0.65 });
  const ppCavityMat = new THREE.MeshStandardMaterial({ color: "#0d1014", roughness: 0.92, metalness: 0.05 });
  const ppBlackMat = new THREE.MeshStandardMaterial({ color: "#1b1d21", roughness: 0.46, metalness: 0.28 });
  const ppSilverMat = new THREE.MeshStandardMaterial({ color: "#c4cbd2", roughness: 0.24, metalness: 0.85 });
  const ppWhiteMat = new THREE.MeshStandardMaterial({ color: "#f0f2f4", roughness: 0.4 });

  // Solid outer cabinet chassis behind the open wiring bay
  const backD = ppD - 0.18;
  addBox(ppG, 0, 0, -ppD * 0.5 + backD * 0.5, ppW, ppH, backD, ppBlue);
  // Left & right solid column bodies flanking the recessed center bay
  addBox(ppG, -bayW * 0.5 - colW * 0.5 - frameT * 0.5, 0, 0, colW + frameT, ppH, ppD, ppBlue);
  addBox(ppG, bayW * 0.5 + colW * 0.5 + frameT * 0.5, 0, 0, colW + frameT, ppH, ppD, ppBlue);
  // Top cap & bottom plinth rail spanning full width across the bay opening
  addBox(ppG, 0, ppH - frameT, 0, ppW, frameT, ppD + 0.008, ppFrameBlue);
  addBox(ppG, 0, 0, 0, ppW, frameT + 0.012, ppD + 0.008, ppFrameBlue);
  // Dark recessed interior walls of the central open wiring bay
  addBox(ppG, 0, frameT, frontZ - 0.175, bayW - 0.004, innerH - 0.01, 0.018, ppCavityMat, { cast: false });
  // Tiny mounting screw dots along the bottom plinth
  for (const sx of [-ppW * 0.42, -ppW * 0.16, ppW * 0.42]) {
    addBox(ppG, sx, 0.018, frontZ + 0.006, 0.012, 0.01, 0.004, ppBlackMat, { cast: false });
  }

  // Horizontal blue structural cross-brace mid-way inside the central wiring bay
  addBox(ppG, 0, frameT + innerH * 0.52, frontZ - 0.055, bayW - 0.004, 0.026, 0.03, ppFrameBlue, { cast: false });

  // Exposed green PCB controller board + glowing red/green status LEDs inside upper bay
  const pcbY = frameT + innerH * 0.72;
  addBox(ppG, 0, pcbY, frontZ - 0.155, bayW * 0.78, 0.17, 0.02, new THREE.MeshStandardMaterial({ color: "#1c3322", roughness: 0.7 }), { cast: false });
  addBox(ppG, -0.015, pcbY + 0.11, frontZ - 0.142, 0.024, 0.032, 0.014, ppSilverMat, { cast: false });
  addBox(ppG, 0.018, pcbY + 0.05, frontZ - 0.14, 0.012, 0.012, 0.008, new THREE.MeshStandardMaterial({ color: "#ff3b30", emissive: "#ff2d20", emissiveIntensity: 1.8 }), { cast: false });
  addBox(ppG, -0.012, pcbY + 0.04, frontZ - 0.14, 0.010, 0.010, 0.008, new THREE.MeshStandardMaterial({ color: "#34c759", emissive: "#28c74f", emissiveIntensity: 1.5 }), { cast: false });

  // Multi-strand vertical wiring harness cables snaking down the dark center bay
  const wireColors = ["#14161a", "#2b2f36", "#5e2220", "#8a754c", "#191c22"];
  for (let wi = 0; wi < 6; wi++) {
    const wx = -0.032 + (wi / 5) * 0.064;
    const wz = frontZ - 0.12 - (wi % 2) * 0.022;
    const pts = [
      new THREE.Vector3(wx, frameT + innerH * 0.76, wz),
      new THREE.Vector3(wx + (wi % 2 ? 0.012 : -0.012), frameT + innerH * 0.56, wz + 0.015),
      new THREE.Vector3(wx * 0.7, frameT + innerH * 0.34, wz),
      new THREE.Vector3(wx + (wi % 2 ? -0.01 : 0.01), frameT + innerH * 0.12, wz + 0.012),
      new THREE.Vector3(wx * 0.5, frameT + 0.02, wz - 0.01),
    ];
    const wGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.0045, 5, false);
    const wMesh = new THREE.Mesh(wGeo, new THREE.MeshStandardMaterial({ color: wireColors[wi % wireColors.length], roughness: 0.75 }));
    ppG.add(wMesh);
  }

  // Left column: 10 asymmetric stacked parcel doors matching photo proportions (top → bottom)
  const leftFracs = [0.195, 0.095, 0.062, 0.062, 0.062, 0.062, 0.115, 0.115, 0.116, 0.116];
  let curY = ppH - frameT;
  leftFracs.forEach((f, idx) => {
    const dh = innerH * f;
    const doorY = curY - dh;
    addBox(ppG, leftCX, doorY + 0.003, frontZ + 0.004, colW - 0.008, dh - 0.006, 0.012, ppBlue, { cast: false });
    addBox(ppG, leftCX, doorY, frontZ + 0.002, colW, 0.005, 0.01, ppSeamMat, { cast: false });
    if (idx === 2) addBox(ppG, leftCX - colW * 0.44, doorY + dh - 0.022, frontZ + 0.012, 0.016, 0.018, 0.004, ppWhiteMat, { cast: false });
    if (idx === 3) addBox(ppG, leftCX + colW * 0.44, doorY + dh - 0.022, frontZ + 0.012, 0.016, 0.018, 0.004, ppWhiteMat, { cast: false });
    curY = doorY;
  });
  // Vertical crisp reveal borders flanking left & right column inner edges
  addBox(ppG, -bayW * 0.5 - colW - 0.002, frameT, frontZ + 0.002, 0.006, innerH, 0.01, ppSeamMat, { cast: false });
  addBox(ppG, -bayW * 0.5 + 0.002, frameT, frontZ + 0.002, 0.006, innerH, 0.01, ppSeamMat, { cast: false });
  addBox(ppG, bayW * 0.5 - 0.002, frameT, frontZ + 0.002, 0.006, innerH, 0.01, ppSeamMat, { cast: false });
  addBox(ppG, bayW * 0.5 + colW + 0.002, frameT, frontZ + 0.002, 0.006, innerH, 0.01, ppSeamMat, { cast: false });

  // Right column top large door (~19.5% matching left #1)
  let rCurY = ppH - frameT;
  const rTopH = innerH * 0.195;
  addBox(ppG, rightCX, rCurY - rTopH + 0.003, frontZ + 0.004, colW - 0.008, rTopH - 0.006, 0.012, ppBlue, { cast: false });
  addBox(ppG, rightCX, rCurY - rTopH, frontZ + 0.002, colW, 0.005, 0.01, ppSeamMat, { cast: false });
  rCurY -= rTopH;

  // Right column kiosk control panel (~37.5% height)
  const kioskH = innerH * 0.375;
  const kioskY0 = rCurY - kioskH;
  addBox(ppG, rightCX, kioskY0 + 0.003, frontZ + 0.004, colW - 0.008, kioskH - 0.006, 0.012, ppBlue, { cast: false });
  addBox(ppG, rightCX, kioskY0, frontZ + 0.002, colW, 0.005, 0.01, ppSeamMat, { cast: false });

  // Speaker dot grilles + barcode scanner + key lock below screen
  const botRowY = kioskY0 + 0.048;
  const keyLock = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.014, 12), ppBlackMat);
  keyLock.rotation.x = Math.PI * 0.5;
  keyLock.position.set(rightCX - 0.135, botRowY, frontZ + 0.011);
  ppG.add(keyLock);
  const keyCore = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.016, 10), ppSilverMat);
  keyCore.rotation.x = Math.PI * 0.5;
  keyCore.position.set(rightCX - 0.135, botRowY, frontZ + 0.012);
  ppG.add(keyCore);
  addBox(ppG, rightCX + 0.01, botRowY - 0.022, frontZ + 0.010, 0.048, 0.044, 0.008, new THREE.MeshStandardMaterial({ color: "#b6b9be", roughness: 0.3 }), { cast: false });
  addBox(ppG, rightCX + 0.01, botRowY - 0.011, frontZ + 0.014, 0.022, 0.022, 0.006, ppBlackMat, { cast: false });
  const spkTex = makeSignTexture(64, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = "#122742";
    for (let ry = 10; ry <= 54; ry += 11) {
      for (let rx = 10; rx <= 54; rx += 11) {
        if (Math.hypot(rx - 32, ry - 32) <= 24) {
          g.beginPath(); g.arc(rx, ry, 2.8, 0, Math.PI * 2); g.fill();
        }
      }
    }
  });
  const spkMat = new THREE.MeshStandardMaterial({ map: spkTex, transparent: true, roughness: 0.6 });
  for (const sxOff of [-0.068, 0.088]) {
    const spk = new THREE.Mesh(new THREE.PlaneGeometry(0.048, 0.048), spkMat);
    spk.position.set(rightCX + sxOff, botRowY, frontZ + 0.013);
    ppG.add(spk);
  }

  // Hardware above & beside touchscreen
  const topBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.012, 14), ppSilverMat);
  topBtn.rotation.x = Math.PI * 0.5;
  topBtn.position.set(rightCX - 0.135, kioskY0 + kioskH - 0.042, frontZ + 0.011);
  ppG.add(topBtn);
  const camDot = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.008, 10), ppBlackMat);
  camDot.rotation.x = Math.PI * 0.5;
  camDot.position.set(rightCX + 0.005, kioskY0 + kioskH - 0.042, frontZ + 0.011);
  ppG.add(camDot);
  const stickerTex = makeSignTexture(64, 64, (g, w, h) => {
    g.fillStyle = "#182334"; g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#d0dae6"; g.lineWidth = 3; g.beginPath(); g.arc(32, 32, 26, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = "#8bc8ff"; g.lineWidth = 4; g.beginPath(); g.moveTo(14, 42); g.lineTo(50, 22); g.stroke();
  });
  const badge = new THREE.Mesh(new THREE.CircleGeometry(0.025, 16), new THREE.MeshStandardMaterial({ map: stickerTex, roughness: 0.35 }));
  badge.position.set(rightCX + 0.145, kioskY0 + kioskH - 0.045, frontZ + 0.013);
  ppG.add(badge);
  const greenRing = new THREE.Mesh(new THREE.CircleGeometry(0.018, 14), new THREE.MeshStandardMaterial({ color: "#2c8284", roughness: 0.45 }));
  greenRing.position.set(rightCX - 0.172, kioskY0 + kioskH * 0.52, frontZ + 0.013);
  ppG.add(greenRing);

  // High-contrast vertical PickPack Group touchscreen bezel & procedural screen UI
  const scrW = 0.275;
  const scrH = 0.475;
  const scrCY = kioskY0 + kioskH * 0.525;
  addBox(ppG, rightCX, scrCY - scrH * 0.5 - 0.008, frontZ + 0.008, scrW + 0.016, scrH + 0.016, 0.01, ppBlackMat, { cast: false });
  const ppScreenTex = makeSignTexture(256, 448, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#101a2a");
    bg.addColorStop(0.14, "#153d6e");
    bg.addColorStop(0.45, "#0d75d4");
    bg.addColorStop(1, "#00b2f5");
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#192638"; g.fillRect(0, 0, w, 18);
    g.fillStyle = "#e05a4a"; g.fillRect(6, 5, 22, 8);
    g.fillStyle = "#52c46a"; g.fillRect(34, 5, 22, 8);
    g.fillStyle = "#3c8ce0"; g.fillRect(62, 5, 44, 8);
    g.fillStyle = "rgba(18,32,54,0.85)"; g.fillRect(0, 18, w, 46);
    g.strokeStyle = "#ffffff"; g.lineWidth = 4;
    g.strokeRect(18, 28, 24, 24);
    g.fillStyle = "#ffffff"; g.font = "700 18px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("P", 30, 41);
    g.fillStyle = "rgba(255,255,255,0.22)";
    g.fillRect(54, 28, 72, 24);
    g.fillStyle = "#ffffff"; g.font = "700 17px sans-serif"; g.textAlign = "center";
    g.fillText(unitCode, 90, 41);
    g.fillStyle = "rgba(10,20,38,0.34)";
    g.fillRect(46, 86, w - 92, 118);
    g.fillStyle = "#ffffff";
    g.font = "700 20px sans-serif";
    g.fillText("НАМАЙГ", w * 0.5, 130);
    g.fillText("УНШУУЛААД", w * 0.5, 154);
    g.fillStyle = "#f7fbff";
    g.fillRect(68, 174, 120, 120);
    g.fillStyle = "#101b2c";
    const cell = 9;
    const qx0 = 79;
    const qy0 = 185;
    for (let r = 0; r < 11; r++) {
      for (let c = 0; c < 11; c++) {
        const inFinder = (r < 4 && c < 4) || (r < 4 && c > 6) || (r > 6 && c < 4);
        if (!inFinder && ((r * 7 + c * 5 + r * c * 3) % 2 === 0)) {
          g.fillRect(qx0 + c * cell, qy0 + r * cell, cell - 1, cell - 1);
        }
      }
    }
    const drawFinder = (fx, fy) => {
      g.fillStyle = "#101b2c"; g.fillRect(fx, fy, 27, 27);
      g.fillStyle = "#f7fbff"; g.fillRect(fx + 4, fy + 4, 19, 19);
      g.fillStyle = "#101b2c"; g.fillRect(fx + 8, fy + 8, 11, 11);
    };
    drawFinder(qx0, qy0);
    drawFinder(qx0 + 8 * cell, qy0);
    drawFinder(qx0, qy0 + 8 * cell);
    g.fillStyle = "#ffffff";
    g.font = "700 18px sans-serif";
    g.fillText("АППЛИКЕЙШНЭЭ", w * 0.5, 320);
    g.fillText("ТАТААРАЙ", w * 0.5, 342);
    g.fillStyle = "rgba(255,255,255,0.82)";
    g.font = "600 10px sans-serif";
    g.fillText("PickPack Group   7777-9090", w * 0.5, 392);
    g.strokeStyle = "rgba(255,255,255,0.38)";
    g.lineWidth = 2;
    g.beginPath(); g.arc(w * 0.5, 444, 42, Math.PI, 0); g.stroke();
    g.strokeStyle = "#ffffff"; g.lineWidth = 3;
    g.beginPath(); g.moveTo(w * 0.5 - 9, 434); g.lineTo(w * 0.5, 424); g.lineTo(w * 0.5 + 9, 434); g.stroke();
  });
  addSignPlane(ppG, scrW, scrH, ppScreenTex, rightCX, scrCY, frontZ + 0.015, 0, true);
  rCurY = kioskY0;

  // Right column bottom: 4 equal stacked medium-tall parcel doors
  const rBotH = (rCurY - frameT) / 4;
  for (let i = 0; i < 4; i++) {
    const doorY = rCurY - rBotH;
    addBox(ppG, rightCX, doorY + 0.003, frontZ + 0.004, colW - 0.008, rBotH - 0.006, 0.012, ppBlue, { cast: false });
    addBox(ppG, rightCX, doorY, frontZ + 0.002, colW, 0.005, 0.01, ppSeamMat, { cast: false });
    rCurY = doorY;
  }

  // Distinctive top-mounted angled matte-black bracket / scanner hood over the right column
  const hoodX = rightCX - 0.04;
  const hoodShape = new THREE.Shape();
  hoodShape.moveTo(-0.11, 0);
  hoodShape.lineTo(0.11, 0);
  hoodShape.lineTo(0.11, 0.055);
  hoodShape.lineTo(-0.07, 0.145);
  hoodShape.lineTo(-0.11, 0.145);
  hoodShape.closePath();
  const hoodGeo = new THREE.ExtrudeGeometry(hoodShape, { depth: 0.18, bevelEnabled: false });
  hoodGeo.translate(0, 0, -0.09);
  const hoodMesh = new THREE.Mesh(hoodGeo, ppBlackMat);
  hoodMesh.position.set(hoodX, ppH, frontZ - 0.13);
  hoodMesh.castShadow = true;
  ppG.add(hoodMesh);
  addBox(ppG, hoodX + 0.005, ppH + 0.045, frontZ - 0.038, 0.16, 0.012, 0.012, ppWhiteMat, { rotY: 0, cast: false });

  parent.add(ppG);
  if (colliders) {
    const rotSwap = Math.abs(Math.sin(rotY)) > 0.7;
    colliders.push({
      x: ppX,
      z: ppZ,
      hw: (rotSwap ? ppD : ppW) * scaleXZ * 0.52 + 0.05,
      hd: (rotSwap ? ppW : ppD) * scaleXZ * 0.52 + 0.05,
    });
  }
  return ppG;
}

// ═════════════════════════════════════════════════════════════════════════════
// FLOOR 1 — CENTRAL PARK GROUND-FLOOR LOBBY
// ═════════════════════════════════════════════════════════════════════════════
function buildFloor1Lobby(worldRoot, cm, animHandles, colliders, interactives) {
  // Unified world-coordinate Ground-Floor Lobby aligned 1:1 to TOWER_ARCH (8-vertex CAD footprint),
  // exterior storefronts (Main Entrance Canopy + SW Segafredo wing), and stacked Lift/Staircase cores.
  const A = TOWER_ARCH;
  const frontInfo = getTowerFrontInfo();
  const swInfo = frontInfo.swWing;
  const INSET = 0.16;
  const basePoly = getTowerFootprintPoly(-INSET);
  const xW = A.xW + INSET;
  const xE = A.xE - INSET;
  const zN = A.zN + INSET;
  const neX = A.neX - INSET;
  const neZ = A.neZ;
  const swStepX = A.swStepX;
  const zMainAt = (x) => getTowerFrontZ(x) - INSET / frontInfo.nz;
  const zWingAt = (x) => {
    const t = (x - A.xW) / (A.swStepX - A.xW);
    return A.swWingZW + t * (A.swStepZWing - A.swWingZW) - INSET / swInfo.nz;
  };
  const zSE = zMainAt(xE);
  const zSWMain = zMainAt(swStepX);
  const zSWWingE = zWingAt(swStepX);
  const zSWWingW = zWingAt(xW);

  const root = new THREE.Group();
  worldRoot.add(root);

  const frontGroup = new THREE.Group();
  const roofCapGroup = new THREE.Group();
  const holoGroup = new THREE.Group();

  // Polished white-cream marble atrium slab covering the exact 8-vertex tower footprint
  const marbleTex = makeFloorTexture("marble_white", 1, 1);
  const marbleMat = new THREE.MeshStandardMaterial({ map: marbleTex, roughness: 0.24, metalness: 0.06 });
  root.add(makeSlabMesh(basePoly, SLAB_H, marbleMat, 0));
  holoGroup.add(makeEdgeLoop(basePoly, 0.05, "#39e3ff"));
  holoGroup.add(makeEdgeLoop(basePoly, WALL_H, "#39e3ff"));

  // Main Entrance position along the angled South facade — exact match to exterior Canopy (lobX = -1.6 on southWrap)!
  const lobLocalX = -1.6;
  const cosF = Math.cos(frontInfo.rotY);
  const sinF = Math.sin(frontInfo.rotY);
  // Tangent along main South facade West->East is (cosF, -sinF) = (+dx/len, +dz/len); outward normal is (nx, nz)
  const doorMidX = frontInfo.midX + cosF * lobLocalX - frontInfo.nx * INSET;
  const doorMidZ = frontInfo.midZ - sinF * lobLocalX - frontInfo.nz * INSET;
  const doorW = 4.60;
  const recessD = 0.88;
  const portalH = 3.04;
  const d0X = doorMidX - cosF * (doorW * 0.5);
  const d0Z = doorMidZ + sinF * (doorW * 0.5);
  const d1X = doorMidX + cosF * (doorW * 0.5);
  const d1Z = doorMidZ - sinF * (doorW * 0.5);

  // Diagonal dark entrance carpet runner sweeping from Main Entrance directly to the stacked Lift Lobby threshold mat
  const liftMidX = (A.liftBX + A.liftAX) * 0.5; // 7.28
  const runnerPoly = [
    [d0X - frontInfo.nx * 0.65, d0Z - frontInfo.nz * 0.65],
    [d1X - frontInfo.nx * 0.65, d1Z - frontInfo.nz * 0.65],
    [7.55, A.elevDoorZ + 2.25],
    [A.elevShaftX0 + 0.12, A.elevDoorZ + 2.25],
  ];
  root.add(makeFloorTintMesh(runnerPoly, "#3b3e44", 0.024, { roughness: 0.9 }));

  // Elevator threshold stone surround & dark mat directly in front of Lift B & Lift A
  root.add(makeFloorTintMesh(
    [[A.elevShaftX0 - 0.12, A.elevDoorZ + 0.08], [A.elevShaftX1 + 0.12, A.elevDoorZ + 0.08], [A.elevShaftX1 + 0.12, A.elevDoorZ + 2.55], [A.elevShaftX0 - 0.12, A.elevDoorZ + 2.55]],
    "#e2ddd4",
    0.02,
    { roughness: 0.45 },
  ));
  root.add(makeFloorTintMesh(
    [[A.elevShaftX0 + 0.12, A.elevDoorZ + 0.18], [A.elevShaftX1 - 0.12, A.elevDoorZ + 0.18], [A.elevShaftX1 - 0.12, A.elevDoorZ + 2.25], [A.elevShaftX0 + 0.12, A.elevDoorZ + 2.25]],
    "#3b3e44",
    0.025,
    { roughness: 0.9 },
  ));

  // ── Outer Perimeter Architecture (Exact 8-vertex alignment with exterior shell) ──
  // 1. North core solid wall (-15.19..-14.64 -> +13.39..-14.64)
  addWallSeg(root, xW, zN, neX, zN, WALL_H, 0.24, cm.wallCream, { colliders });
  // 2. NE Staircase core enclosure (x = 9.81..13.39, z = -14.64..-5.99 — stacked with Floors 2, 13, 14!)
  addWallSeg(root, neX, zN, neX, neZ, WALL_H, 0.24, cm.wallCream, { colliders });
  addWallSeg(root, A.stairX0, zN, A.stairX0, neZ, WALL_H, 0.22, cm.wallCream, { colliders });
  addWallSeg(root, A.stairX0, neZ, neX, neZ, WALL_H, 0.24, cm.wallCream, { colliders });
  // 3. NE setback glass return + East panoramic storefront glass (in frontGroup for clean cutaway)
  addGlassWallSeg(frontGroup, neX, neZ, xE, neZ, WALL_H, cm.glass, cm.blackSteel);
  addGlassWallSeg(frontGroup, xE, neZ, xE, zSE, WALL_H, cm.glass, cm.blackSteel);
  // 4. Main South angled glazed storefront flanking the Main Entrance Portal (in frontGroup)
  addGlassWallSeg(frontGroup, swStepX, zSWMain, d0X, d0Z, WALL_H, cm.glass, cm.blackSteel);
  addGlassWallSeg(frontGroup, d1X, d1Z, xE, zSE, WALL_H, cm.glass, cm.blackSteel);
  // 5. SW glass step-in return (x = -8.59, z = 2.93..5.31)
  addGlassWallSeg(frontGroup, swStepX, zSWMain, swStepX, zSWWingE, WALL_H, cm.glass, cm.blackSteel);
  // 6. West wall matching exterior West window opening (z = -12.14..-8.29 glass bay, solid flanks)
  addWallSeg(root, xW, zN, xW, A.westWinZ0, WALL_H, 0.24, cm.wallCream, { colliders });
  addGlassWallSeg(root, xW, A.westWinZ0, xW, A.westWinZ1, WALL_H, cm.glassDark, cm.blackSteel);
  addWallSeg(root, xW, A.westWinZ1, xW, zSWWingW, WALL_H, 0.24, cm.wallCream, { colliders });

  // Shared materials for Main Building Entrance & Segafredo Street Storefront
  const entranceMat = {
    claddingLight: new THREE.MeshStandardMaterial({ color: "#e3e6eb", roughness: 0.42, metalness: 0.14 }),
    claddingSeam: new THREE.MeshStandardMaterial({ color: "#aeb4be", roughness: 0.55 }),
    charcoalPortal: new THREE.MeshStandardMaterial({ color: "#1c1e23", roughness: 0.44, metalness: 0.24 }),
    charcoalFascia: new THREE.MeshStandardMaterial({ color: "#15171c", roughness: 0.36, metalness: 0.28 }),
    awningRed: new THREE.MeshStandardMaterial({ color: "#b82c30", roughness: 0.72 }),
    awningDarkRed: new THREE.MeshStandardMaterial({ color: "#7c1d20", roughness: 0.78 }),
    chromeHandle: new THREE.MeshStandardMaterial({ color: "#dde2e8", roughness: 0.18, metalness: 0.88 }),
    graniteStep: new THREE.MeshStandardMaterial({ color: "#c2c5ca", roughness: 0.62 }),
    graniteRiser: new THREE.MeshStandardMaterial({ color: "#8e9299", roughness: 0.72 }),
    welcomeMat: new THREE.MeshStandardMaterial({ color: "#2c2f36", roughness: 0.94 }),
    soffitLed: new THREE.MeshStandardMaterial({ color: "#fff6e0", emissive: "#ffe0a3", emissiveIntensity: 0.95, roughness: 0.2 }),
    frostedStrip: new THREE.MeshStandardMaterial({ color: "#eef3f7", transparent: true, opacity: 0.62, roughness: 0.35 }),
  };

  // ── A. MAIN BUILDING ENTRANCE (Deep Recessed Modern Glass Portal aligned to Exterior Canopy) ──
  // Local frame: +X runs West->East along South facade, +Z faces OUTWARD toward plaza, -Z faces INWARD into lobby
  const mainEntG = new THREE.Group();
  mainEntG.position.set(doorMidX, 0, doorMidZ);
  mainEntG.rotation.y = frontInfo.rotY;

  addBox(mainEntG, 0, portalH, -0.06, doorW + 0.52, WALL_H - portalH, 0.22, entranceMat.claddingLight);
  addBox(mainEntG, -doorW * 0.5 - 0.16, 0, -0.06, 0.34, WALL_H, 0.24, entranceMat.claddingLight);
  addBox(mainEntG, doorW * 0.5 + 0.16, 0, -0.06, 0.34, WALL_H, 0.24, entranceMat.claddingLight);
  addBox(mainEntG, 0, WALL_H - 0.04, 0.055, doorW + 0.52, 0.04, 0.02, entranceMat.claddingSeam, { cast: false });

  const mainSignTex = makeSignTexture(512, 96, (g, w, h) => {
    g.fillStyle = "#e3e6eb"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#1e242d"; g.font = "700 32px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("CENTRAL PARK", w * 0.5, h * 0.38);
    g.fillStyle = "#6a7380"; g.font = "600 16px sans-serif";
    g.fillText("MAIN ENTRANCE", w * 0.5, h * 0.76);
  });
  addSignPlane(mainEntG, 2.35, 0.44, mainSignTex, 0, portalH + (WALL_H - portalH) * 0.5, 0.06, 0, false);

  // Dark-charcoal recessed vestibule cheeks & soffit ceiling with 3 warm downlights
  addBox(mainEntG, -doorW * 0.5 + 0.05, 0, -recessD * 0.5, 0.10, portalH, recessD + 0.06, entranceMat.charcoalPortal);
  addBox(mainEntG, doorW * 0.5 - 0.05, 0, -recessD * 0.5, 0.10, portalH, recessD + 0.06, entranceMat.charcoalPortal);
  addBox(mainEntG, 0, portalH - 0.08, -recessD * 0.5, doorW, 0.10, recessD + 0.08, entranceMat.charcoalPortal);
  addBox(mainEntG, -doorW * 0.5 + 0.10, 0.02, -recessD * 0.5, 0.04, 0.05, recessD, cm.gold, { cast: false });
  addBox(mainEntG, doorW * 0.5 - 0.10, 0.02, -recessD * 0.5, 0.04, 0.05, recessD, cm.gold, { cast: false });
  for (const lx of [-1.2, 0, 1.2]) {
    const dl = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.02, 12), entranceMat.soffitLed);
    dl.position.set(lx, portalH - 0.085, -recessD * 0.52);
    mainEntG.add(dl);
  }

  // Recessed full-height clear glass double entrance doors + sidelights + glass transom (at z = -recessD)
  const mDoorLeafW = 1.02;
  const mDoorH = 2.42;
  const doorPlaneZ = -recessD;
  addBox(mainEntG, 0, mDoorH, doorPlaneZ, doorW - 0.16, 0.08, 0.10, entranceMat.charcoalPortal);
  addBox(mainEntG, 0, mDoorH + 0.08, doorPlaneZ, doorW - 0.20, portalH - mDoorH - 0.16, 0.03, cm.glass, { cast: false });
  for (const sx of [-mDoorLeafW - 0.02, mDoorLeafW + 0.02]) {
    addBox(mainEntG, sx, 0, doorPlaneZ, 0.06, portalH - 0.08, 0.10, entranceMat.charcoalPortal);
  }
  const sideW = Math.max(0.24, (doorW - 0.24 - mDoorLeafW * 2) * 0.5);
  for (const dir of [-1, 1]) {
    const slX = dir * (mDoorLeafW + 0.05 + sideW * 0.5);
    addBox(mainEntG, slX, 0.04, doorPlaneZ, sideW, mDoorH - 0.04, 0.03, cm.glass, { cast: false });
    addBox(mainEntG, slX, 0.02, doorPlaneZ, sideW, 0.12, 0.06, entranceMat.charcoalPortal, { cast: false });
  }
  for (const dir of [-1, 1]) {
    const leafX = dir * (mDoorLeafW * 0.5 + 0.01);
    addBox(mainEntG, leafX, 0.02, doorPlaneZ, mDoorLeafW - 0.02, 0.14, 0.055, entranceMat.charcoalPortal);
    addBox(mainEntG, leafX, mDoorH - 0.09, doorPlaneZ, mDoorLeafW - 0.02, 0.09, 0.055, entranceMat.charcoalPortal);
    addBox(mainEntG, leafX - mDoorLeafW * 0.46, 0.02, doorPlaneZ, 0.05, mDoorH - 0.02, 0.055, entranceMat.charcoalPortal);
    addBox(mainEntG, leafX + mDoorLeafW * 0.46, 0.02, doorPlaneZ, 0.05, mDoorH - 0.02, 0.055, entranceMat.charcoalPortal);
    addBox(mainEntG, leafX, 0.16, doorPlaneZ, mDoorLeafW - 0.10, mDoorH - 0.25, 0.025, cm.glass, { cast: false });
    addBox(mainEntG, leafX, 1.05, doorPlaneZ + 0.018, mDoorLeafW - 0.14, 0.12, 0.008, entranceMat.frostedStrip, { cast: false });
    const hX = dir * 0.14;
    for (const hSide of [-1, 1]) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.92, 8), entranceMat.chromeHandle);
      bar.position.set(hX, 1.18, doorPlaneZ + hSide * 0.075);
      mainEntG.add(bar);
      for (const py of [0.80, 1.56]) {
        const standoff = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.06, 6), entranceMat.chromeHandle);
        standoff.rotation.x = Math.PI * 0.5;
        standoff.position.set(hX, py, doorPlaneZ + hSide * 0.045);
        mainEntG.add(standoff);
      }
    }
  }
  addBox(mainEntG, 0, 0.022, -recessD * 0.46, doorW - 0.36, 0.018, recessD * 0.78, entranceMat.welcomeMat, { cast: false });
  addBox(mainEntG, 0, -0.09, 0.24, doorW + 0.95, 0.09, 0.42, entranceMat.graniteStep);
  addBox(mainEntG, 0, -0.18, 0.52, doorW + 1.35, 0.09, 0.42, entranceMat.graniteStep);
  addBox(mainEntG, 0, -0.28, 0.80, doorW + 1.75, 0.10, 0.42, entranceMat.graniteRiser);
  root.add(mainEntG);

  // ── B. SEGAFREDO ESPRESSO 2-STOREY CAFÉ (Exact SW Angled Wing: x = -15.19..-8.59, z = -14.64..zWing) ──
  const cafeLen = Math.hypot(swStepX - xW, zSWWingE - zSWWingW); // ~7.08 m
  const cafeMidX = (xW + swStepX) * 0.5;
  const cafeMidZ = (zSWWingW + zSWWingE) * 0.5;
  const cafeG = new THREE.Group();
  cafeG.position.set(cafeMidX, 0, cafeMidZ);
  cafeG.rotation.y = swInfo.rotY;
  // In cafeG local space: +Z faces OUTWARD toward plaza/street, -Z faces INWARD into café

  const cDoorOpenW = 2.24;
  const cDoorTopY = 2.66;
  const sidePierW = (cafeLen - cDoorOpenW) * 0.5;

  addBox(cafeG, -(cDoorOpenW * 0.5 + sidePierW * 0.5), 0, 0, sidePierW, WALL_H, 0.26, entranceMat.charcoalPortal);
  addBox(cafeG, (cDoorOpenW * 0.5 + sidePierW * 0.5), 0, 0, sidePierW, WALL_H, 0.26, entranceMat.charcoalPortal);
  addBox(cafeG, 0, cDoorTopY, 0, cDoorOpenW + 0.04, WALL_H - cDoorTopY, 0.26, entranceMat.charcoalPortal);
  for (const sy of [1.12, 2.24]) {
    addBox(cafeG, -(cDoorOpenW * 0.5 + sidePierW * 0.5), sy, 0.134, sidePierW - 0.04, 0.018, 0.01, entranceMat.charcoalFascia, { cast: false });
    addBox(cafeG, (cDoorOpenW * 0.5 + sidePierW * 0.5), sy, 0.134, sidePierW - 0.04, 0.018, 0.01, entranceMat.charcoalFascia, { cast: false });
  }

  const fasciaD = 0.70;
  const fasciaH = 0.68;
  addBox(cafeG, 0, WALL_H - fasciaH, fasciaD * 0.5 - 0.08, cafeLen + 0.12, fasciaH, fasciaD, entranceMat.charcoalFascia);
  for (const dlX of [-2.35, -0.78, 0.78, 2.35]) {
    const soffitLamp = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 12), entranceMat.soffitLed);
    soffitLamp.position.set(dlX, WALL_H - fasciaH - 0.006, fasciaD * 0.56);
    cafeG.add(soffitLamp);
  }

  const sgBadgeTex = makeSignTexture(320, 200, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = "#eceff3";
    g.strokeStyle = "#4d5560";
    g.lineWidth = 6;
    g.beginPath(); g.ellipse(w * 0.5, 72, 134, 58, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = "#c82522"; g.font = "italic 800 52px Georgia, serif";
    g.fillText("S", w * 0.21, 72);
    g.fillStyle = "#22262c"; g.font = "italic 700 40px Georgia, serif";
    g.fillText("egafredo", w * 0.57, 74);
    g.fillStyle = "#eceff3";
    g.strokeStyle = "#5c6470";
    g.lineWidth = 4;
    g.beginPath(); g.roundRect(54, 136, w - 108, 48, 22); g.fill(); g.stroke();
    g.fillStyle = "#22262c"; g.font = "700 28px Georgia, serif";
    g.fillText("ESPRESSO", w * 0.5, 161);
  });
  const sgBadgeMat = new THREE.MeshStandardMaterial({
    map: sgBadgeTex,
    transparent: true,
    alphaTest: 0.12,
    roughness: 0.26,
    metalness: 0.18,
  });
  const sgBadge = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 0.92), sgBadgeMat);
  sgBadge.position.set(0, WALL_H - fasciaH * 0.48, fasciaD - 0.065);
  cafeG.add(sgBadge);

  const makeCafeTextTex = (label) => makeSignTexture(512, 80, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = "#e3cb7d";
    g.font = "700 34px sans-serif";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(label, w * 0.5, h * 0.5);
  });
  const leftWordTex = makeCafeTextTex("ESPRESSO · CAPPUCCINO");
  const rightWordTex = makeCafeTextTex("CAFFELATTE · MEZZOMEZZO");
  const leftWordMat = new THREE.MeshStandardMaterial({ map: leftWordTex, transparent: true, emissive: "#d8b85c", emissiveMap: leftWordTex, emissiveIntensity: 0.25, roughness: 0.35 });
  const rightWordMat = new THREE.MeshStandardMaterial({ map: rightWordTex, transparent: true, emissive: "#d8b85c", emissiveMap: rightWordTex, emissiveIntensity: 0.25, roughness: 0.35 });
  const leftWordPlane = new THREE.Mesh(new THREE.PlaneGeometry(2.05, 0.32), leftWordMat);
  leftWordPlane.position.set(-2.12, 2.92, 0.142);
  cafeG.add(leftWordPlane);
  const rightWordPlane = new THREE.Mesh(new THREE.PlaneGeometry(2.05, 0.32), rightWordMat);
  rightWordPlane.position.set(2.12, 2.92, 0.142);
  cafeG.add(rightWordPlane);

  const awningW = cDoorOpenW + 0.24;
  const awningSlope = new THREE.Mesh(new THREE.BoxGeometry(awningW, 0.06, 0.86), entranceMat.awningRed);
  awningSlope.position.set(0, 2.66, 0.46);
  awningSlope.rotation.x = 0.34;
  awningSlope.castShadow = true;
  cafeG.add(awningSlope);
  addBox(cafeG, 0, 2.38, 0.86, awningW, 0.16, 0.04, entranceMat.awningRed);
  addBox(cafeG, -awningW * 0.5 + 0.02, 2.48, 0.46, 0.04, 0.26, 0.78, entranceMat.awningDarkRed);
  addBox(cafeG, awningW * 0.5 - 0.02, 2.48, 0.46, 0.04, 0.26, 0.78, entranceMat.awningDarkRed);

  const cDoorH = 2.12;
  const cLeafW = (cDoorOpenW - 0.16) * 0.5;
  addBox(cafeG, -cDoorOpenW * 0.5 + 0.04, 0, 0, 0.08, cDoorTopY, 0.16, entranceMat.charcoalFascia);
  addBox(cafeG, cDoorOpenW * 0.5 - 0.04, 0, 0, 0.08, cDoorTopY, 0.16, entranceMat.charcoalFascia);
  addBox(cafeG, 0, cDoorH, 0, cDoorOpenW, 0.08, 0.14, entranceMat.charcoalFascia);
  addBox(cafeG, 0, cDoorH + 0.08, 0, cDoorOpenW - 0.14, cDoorTopY - cDoorH - 0.08, 0.03, cm.glassDark, { cast: false });
  addBox(cafeG, 0, cDoorH + 0.08, 0, 0.045, cDoorTopY - cDoorH - 0.08, 0.08, entranceMat.charcoalFascia, { cast: false });
  for (const dir of [-1, 1]) {
    const lx = dir * (cLeafW * 0.5 + 0.01);
    addBox(cafeG, lx, 0.02, 0, cLeafW - 0.02, 0.16, 0.07, entranceMat.charcoalFascia);
    addBox(cafeG, lx, cDoorH - 0.10, 0, cLeafW - 0.02, 0.10, 0.07, entranceMat.charcoalFascia);
    addBox(cafeG, lx - cLeafW * 0.45, 0.02, 0, 0.065, cDoorH - 0.02, 0.07, entranceMat.charcoalFascia);
    addBox(cafeG, lx + cLeafW * 0.45, 0.02, 0, 0.065, cDoorH - 0.02, 0.07, entranceMat.charcoalFascia);
    addBox(cafeG, lx, 0.18, 0, cLeafW - 0.12, cDoorH - 0.28, 0.025, cm.glassDark, { cast: false });
    for (const hs of [-1, 1]) {
      const hBar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.62, 8), entranceMat.chromeHandle);
      hBar.position.set(dir * 0.11, 1.06, hs * 0.07);
      cafeG.add(hBar);
    }
  }

  const menuBoardTex = makeSignTexture(192, 448, (g, w, h) => {
    g.fillStyle = "#b5362e"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#d95b50"; g.lineWidth = 4; g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = "#f4f2ee";
    g.beginPath(); g.ellipse(w * 0.5, 34, 34, 18, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#b5362e"; g.font = "italic 700 14px Georgia, serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("Segafredo", w * 0.5, 34);
    g.fillStyle = "#ffe5cc"; g.font = "600 13px sans-serif";
    g.fillText("Caffetteria Bar", w * 0.5, 66);
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 3; col++) {
        const cxM = 28 + col * 52;
        const cyM = 94 + row * 64;
        g.fillStyle = "rgba(255,244,230,0.88)";
        g.fillRect(cxM, cyM, 30, 32);
        g.fillStyle = "#5c241e";
        g.fillRect(cxM + 4, cyM + 8, 22, 10);
        g.fillStyle = "rgba(255,240,220,0.72)";
        g.fillRect(cxM, cyM + 38, 30, 5);
      }
    }
    g.fillStyle = "#ffe0b2"; g.fillRect(18, 418, w - 36, 10);
  });
  for (const mbX of [-1.82, 1.82]) {
    addBox(cafeG, mbX, 0.04, 0.175, 0.60, 1.56, 0.05, entranceMat.awningDarkRed);
    addSignPlane(cafeG, 0.56, 1.50, menuBoardTex, mbX, 0.82, 0.205, 0, false);
  }

  addBox(cafeG, 0, 0.015, 0.26, cDoorOpenW + 0.16, 0.02, 0.36, entranceMat.welcomeMat, { cast: false });
  addBox(cafeG, 0, -0.09, 0.34, cafeLen - 0.16, 0.09, 0.44, entranceMat.graniteStep);
  addBox(cafeG, 0, -0.18, 0.62, cafeLen + 0.12, 0.09, 0.44, entranceMat.graniteStep);
  addBox(cafeG, 0, -0.28, 0.90, cafeLen + 0.40, 0.10, 0.44, entranceMat.graniteRiser);
  root.add(cafeG);

  // Segafredo 2-storey interior hardwood floor covering the entire SW architectural wing
  root.add(makeFloorTintMesh(
    [[xW + 0.08, zN + 0.08], [swStepX - 0.04, zN + 0.08], [swStepX - 0.04, zSWWingE - 0.06], [xW + 0.08, zSWWingW - 0.06]],
    "#3a2c22",
    0.032,
    { roughness: 0.55 },
  ));
  // Lobby-side dark glass partition along x = -8.59 (leaving a 2.0m walkable doorway at z = -1.2..+0.8)
  const sgH = WALL_H * 0.94;
  addGlassWallSeg(root, swStepX, zN, swStepX, -1.2, sgH, cm.glassDark, cm.blackSteel);
  addGlassWallSeg(root, swStepX, 0.8, swStepX, zSWWingE, sgH, cm.glassDark, cm.blackSteel);
  addBox(root, swStepX, 2.58, -0.2, 0.12, sgH - 2.58, 2.0, entranceMat.charcoalPortal);
  // Iconic oval white-and-red Segafredo ZANETTI + ESPRESSO emblem & white/red graphic accent panel matching lobby reference photo
  const sgOvalTex = makeSignTexture(384, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = "#f4f2ee";
    g.strokeStyle = "#222428"; g.lineWidth = 8;
    g.beginPath(); g.ellipse(w * 0.5, 96, 152, 72, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = "#c8232c"; g.font = "italic 800 54px Georgia, serif"; g.textAlign = "left"; g.textBaseline = "middle";
    g.fillText("S", 76, 94);
    g.fillStyle = "#18181b"; g.font = "italic 700 42px Georgia, serif";
    g.fillText("egafredo", 112, 92);
    g.fillStyle = "#2b2d32"; g.font = "600 16px sans-serif"; g.textAlign = "center";
    g.fillText("ZANETTI", w * 0.56, 128);
    // Lower ESPRESSO pill plaque
    g.fillStyle = "#eceae6"; g.strokeStyle = "#222428"; g.lineWidth = 6;
    g.beginPath(); g.roundRect(72, 182, w - 144, 52, 24); g.fill(); g.stroke();
    g.fillStyle = "#1d1f24"; g.font = "700 28px Georgia, serif";
    g.fillText("ESPRESSO", w * 0.5, 209);
  });
  addSignPlane(root, 1.56, 1.04, sgOvalTex, swStepX + 0.10, 2.74, -4.65, Math.PI * 0.5, true);
  // White architectural graphic wall panel with bold red café lettering to the left of the Segafredo lobby glass doors
  const sgArtTex = makeSignTexture(256, 320, (g, w, h) => {
    g.fillStyle = "#f4f3ef"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#c6242a"; g.font = "700 58px sans-serif"; g.textAlign = "left";
    g.fillText("ITALIAN", 18, 84);
    g.fillText("CAFFÉ", 18, 154);
    g.fillText("BAR", 18, 224);
    g.strokeStyle = "#222428"; g.lineWidth = 5;
    g.strokeRect(24, 248, 160, 44);
  });
  addBox(root, swStepX + 0.04, 0.02, 1.88, 0.08, 2.55, 2.05, new THREE.MeshStandardMaterial({ color: "#f4f3ef", roughness: 0.45 }), { cast: false });
  addSignPlane(root, 1.98, 2.48, sgArtTex, swStepX + 0.095, 1.28, 1.88, Math.PI * 0.5, false);

  // Segafredo Authentic Italian Coffee Shop Bar Counter (fluted dark walnut, slate stone top, espresso machine, pastry display, POS & back bar)
  const sgCX = (xW + swStepX) * 0.5; // -11.89
  const barWalnutMat = new THREE.MeshStandardMaterial({ color: "#3d281c", roughness: 0.62 });
  const barSlatMat = new THREE.MeshStandardMaterial({ color: "#5c3d2a", roughness: 0.54 });
  const barPlinthMat = new THREE.MeshStandardMaterial({ color: "#191b1f", roughness: 0.45, metalness: 0.25 });
  const barStoneTopMat = new THREE.MeshStandardMaterial({ color: "#262528", roughness: 0.26, metalness: 0.14 });
  const barBrassMat = new THREE.MeshStandardMaterial({ color: "#c99b4a", roughness: 0.32, metalness: 0.72 });
  const barChromeMat = new THREE.MeshStandardMaterial({ color: "#d4d8de", roughness: 0.18, metalness: 0.88 });
  const barRedAccent = new THREE.MeshStandardMaterial({ color: "#b52824", roughness: 0.32, metalness: 0.22 });
  const barWarmLed = new THREE.MeshStandardMaterial({ color: "#ffdfa8", emissive: "#ffb85c", emissiveIntensity: 1.15, roughness: 0.3 });

  // Helper: fluted espresso counter module (toe-kick + warm under-glow + walnut body + vertical slats + honed dark stone top)
  const addCafeCounterSeg = (cxC, czC, wC, dC, slatFace = "south") => {
    addBox(root, cxC, 0.03, czC, wC - 0.08, 0.10, dC - 0.08, barPlinthMat);
    addBox(root, cxC, 0.13, czC, wC, 0.84, dC, barWalnutMat);
    addBox(root, cxC, 0.97, czC, wC + 0.08, 0.07, dC + 0.08, barStoneTopMat);
    if (slatFace === "south") {
      const fZ = czC + dC * 0.5 + 0.012;
      addBox(root, cxC, 0.11, fZ - 0.02, wC - 0.12, 0.024, 0.024, barWarmLed, { cast: false });
      addBox(root, cxC, 0.94, fZ, wC, 0.024, 0.024, barBrassMat, { cast: false });
      const count = Math.max(4, Math.floor(wC / 0.13));
      for (let i = 0; i < count; i++) {
        const sx = cxC - wC * 0.5 + ((i + 0.5) / count) * wC;
        addBox(root, sx, 0.15, fZ, 0.055, 0.78, 0.024, barSlatMat, { cast: false });
      }
    } else if (slatFace === "east") {
      const fX = cxC + wC * 0.5 + 0.012;
      addBox(root, fX - 0.02, 0.11, czC, 0.024, 0.024, dC - 0.12, barWarmLed, { cast: false });
      addBox(root, fX, 0.94, czC, 0.024, 0.024, dC, barBrassMat, { cast: false });
      const count = Math.max(4, Math.floor(dC / 0.13));
      for (let i = 0; i < count; i++) {
        const sz = czC - dC * 0.5 + ((i + 0.5) / count) * dC;
        addBox(root, fX, 0.15, sz, 0.024, 0.78, 0.055, barSlatMat, { cast: false });
      }
    }
  };

  // Back barista prep counter along z = -6.28 (leaves 0.76 m walkable staff entry gap on the East side)
  addCafeCounterSeg(-13.82, -6.28, 2.38, 0.78, "none");
  colliders.push({ x: -13.82, z: -6.28, hw: 1.22, hd: 0.44 });
  // L-shaped front customer bar counter: South counter (z = -3.12) + East return pickup counter (x = -11.82)
  addCafeCounterSeg(-13.22, -3.12, 3.64, 0.88, "south");
  colliders.push({ x: -13.22, z: -3.12, hw: 1.86, hd: 0.48 });
  addCafeCounterSeg(-11.82, -4.60, 0.88, 2.30, "east");
  colliders.push({ x: -11.82, z: -4.60, hw: 0.48, hd: 1.20 });
  // Raised dark-walnut order/pickup ledge along East return & South-East corner
  addBox(root, -11.50, 1.04, -4.60, 0.24, 0.12, 2.26, barSlatMat);
  addBox(root, -11.50, 1.16, -4.60, 0.30, 0.04, 2.32, barStoneTopMat);

  // Commercial 2-group Italian Espresso Machine + Grinder + Stacked Cups on back prep counter
  addBox(root, -13.75, 1.04, -6.30, 0.86, 0.44, 0.48, barChromeMat);
  addBox(root, -13.75, 1.14, -6.08, 0.88, 0.28, 0.06, barRedAccent);
  addBox(root, -13.75, 1.04, -6.01, 0.78, 0.06, 0.14, barPlinthMat, { cast: false }); // drip tray
  for (const gx of [-13.94, -13.56]) {
    addBox(root, gx, 1.24, -6.02, 0.09, 0.08, 0.08, barChromeMat, { cast: false }); // group heads
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.024, 0.06, 10), new THREE.MeshStandardMaterial({ color: "#f6f4ef", roughness: 0.25 }));
    cup.position.set(gx, 1.51, -6.32);
    root.add(cup);
  }
  // Coffee bean grinder with dark-roast hopper
  addBox(root, -14.48, 1.04, -6.26, 0.22, 0.34, 0.28, barPlinthMat);
  const hopper = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.04, 0.24, 12), new THREE.MeshStandardMaterial({ color: "#2b1c12", roughness: 0.35, transparent: true, opacity: 0.88 }));
  hopper.position.set(-14.48, 1.50, -6.26);
  root.add(hopper);

  // Illuminated Glass Pastry & Bakery Display Showcase on South front counter
  const caseX = -13.92;
  const caseZ = -3.10;
  addBox(root, caseX, 1.04, caseZ, 1.52, 0.04, 0.62, barPlinthMat, { cast: false });
  addBox(root, caseX, 1.08, caseZ, 1.48, 0.50, 0.58, cm.glass, { cast: false });
  addBox(root, caseX, 1.58, caseZ, 1.52, 0.03, 0.62, barPlinthMat, { cast: false });
  addBox(root, caseX, 1.555, caseZ, 1.42, 0.018, 0.04, barWarmLed, { cast: false });
  addBox(root, caseX, 1.32, caseZ, 1.44, 0.016, 0.50, cm.glass, { cast: false }); // mid glass shelf
  const pastryColors = ["#d49448", "#c8863c", "#6b3e26", "#e6c387", "#b5483a"];
  for (let p = 0; p < 5; p++) {
    const pxP = caseX - 0.52 + p * 0.26;
    const pMat = new THREE.MeshStandardMaterial({ color: pastryColors[p], roughness: 0.72 });
    addBox(root, pxP, 1.09, caseZ + 0.04, 0.14, 0.07, 0.14, pMat, { cast: false });
    addBox(root, pxP, 1.34, caseZ - 0.02, 0.12, 0.08, 0.12, pMat, { cast: false });
  }

  // Sleek POS Touchscreen Terminal + Takeaway Cup Stack on South-East corner of counter
  addBox(root, -12.42, 1.04, -3.12, 0.22, 0.03, 0.20, barPlinthMat, { cast: false });
  addBox(root, -12.42, 1.07, -3.14, 0.06, 0.22, 0.06, barPlinthMat, { cast: false });
  const posScr = addBox(root, -12.42, 1.24, -3.10, 0.34, 0.24, 0.035, barPlinthMat, { cast: false });
  posScr.rotation.x = -0.28;
  for (let c = 0; c < 3; c++) {
    const tCup = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.032, 0.18, 10), new THREE.MeshStandardMaterial({ color: c === 1 ? "#b52824" : "#f2ece2", roughness: 0.5 }));
    tCup.position.set(-11.92, 1.13, -3.16 + c * 0.11);
    root.add(tCup);
  }

  // Floating Walnut Back-Bar Wall Shelves + Chalkboard Coffee Menu on West wall behind counter
  const cafeMenuTex = makeSignTexture(256, 160, (g, w, h) => {
    g.fillStyle = "#1c1c1e"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#8c623d"; g.lineWidth = 6; g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = "#f2e7d3"; g.font = "700 22px sans-serif"; g.textAlign = "center";
    g.fillText("ESPRESSO BAR", w * 0.5, 34);
    g.fillStyle = "#d9a640"; g.fillRect(36, 48, w - 72, 2);
    g.fillStyle = "#e6dfd3"; g.font = "500 14px sans-serif"; g.textAlign = "left";
    ["Espresso", "Americano", "Cappuccino", "Caffe Latte"].forEach((item, idx) => {
      g.fillText(item, 24, 76 + idx * 22);
      g.fillText("••••", w - 62, 76 + idx * 22);
    });
  });
  addSignPlane(root, 1.48, 0.92, cafeMenuTex, xW + 0.14, 2.08, -4.65, Math.PI * 0.5, false);
  addBox(root, xW + 0.24, 1.42, -4.65, 0.24, 0.04, 1.80, barSlatMat, { cast: false });

  // Relocated staircase up to rear mezzanine in North-East corner along East café glass (10 steps climbing North from z = -8.8 to -12.76)
  const mezzY = 1.92;
  const stairMat = new THREE.MeshStandardMaterial({ color: "#6a4a34", roughness: 0.65 });
  for (let s = 0; s < 10; s++) {
    addBox(root, swStepX - 0.56, 0.04 + s * (mezzY / 10), -8.80 - s * 0.44, 0.86, 0.14, 0.42, stairMat);
  }
  // Mezzanine slab over rear North half trimmed cleanly around NE stairwell cutout (full landing at z = -14.55..-13.00)
  const mezzMat = new THREE.MeshStandardMaterial({ color: "#4a3628", roughness: 0.6 });
  const mainDeckW = (swStepX - 1.05) - (xW + 0.12);
  const mainDeckCX = (xW + 0.12 + swStepX - 1.05) * 0.5;
  addBox(root, mainDeckCX, mezzY - 0.14, -10.91, mainDeckW, 0.14, 4.18, mezzMat);
  addBox(root, sgCX, mezzY - 0.14, -13.78, swStepX - xW - 0.24, 0.14, 1.56, mezzMat);
  // Glass balustrades along mezzanine South edge and West edge of NE stairwell
  addGlassWallSeg(root, xW + 0.18, -8.82, swStepX - 1.05, -8.82, 0.78, cm.glass, cm.blackSteel, { y0: mezzY, mullions: true });
  addGlassWallSeg(root, swStepX - 1.05, -8.82, swStepX - 1.05, -13.00, 0.78, cm.glass, cm.blackSteel, { y0: mezzY, mullions: true });

  // Reusable Coffee Shop Furniture: Black Tufted Leather Sofas ("har buidan") & Square/Rectangular Café Tables ("dorvoljin shiree")
  const sofaBlackMat = new THREE.MeshStandardMaterial({ color: "#1c1f24", roughness: 0.56, metalness: 0.06 });
  const sofaSeamMat = new THREE.MeshStandardMaterial({ color: "#2a2e36", roughness: 0.62 });
  const sqTopMat = new THREE.MeshStandardMaterial({ color: "#6c4b34", roughness: 0.44 });
  const sqBaseMat = new THREE.MeshStandardMaterial({ color: "#1c1e22", roughness: 0.36, metalness: 0.55 });
  const addBlackCafeSofa = (bx, bz, len, rotY = 0, y0 = 0.02) => {
    const g = new THREE.Group();
    g.position.set(bx, y0, bz);
    g.rotation.y = rotY;
    // Proper dining/café booth height: 0.18 m steel legs, 0.48 m seat cushion top, 1.06 m high tufted backrest
    for (const sx of [-len * 0.44, len * 0.44]) {
      for (const sz of [-0.22, 0.22]) {
        addBox(g, sx, 0, sz, 0.048, 0.18, 0.048, sqBaseMat, { cast: false });
      }
    }
    // Deep upholstered black seat frame + plush elevated seat cushion (top at 0.48 m)
    addBox(g, 0, 0.18, 0.02, len, 0.16, 0.62, sofaBlackMat);
    addBox(g, 0, 0.34, 0.04, len - 0.04, 0.14, 0.58, sofaBlackMat);
    // Tall supportive channel-tufted backrest rising to 1.06 m
    addBox(g, 0, 0.32, -0.23, len, 0.74, 0.16, sofaBlackMat);
    const segs = Math.max(2, Math.round(len / 0.65));
    for (let i = 1; i < segs; i++) {
      const tx = -len * 0.5 + (i / segs) * len;
      addBox(g, tx, 0.42, -0.145, 0.02, 0.60, 0.02, sofaSeamMat, { cast: false });
    }
    // Upholstered side armrests at 0.68 m
    addBox(g, -len * 0.5 + 0.06, 0.30, 0.02, 0.12, 0.38, 0.62, sofaBlackMat);
    addBox(g, len * 0.5 - 0.06, 0.30, 0.02, 0.12, 0.38, 0.62, sofaBlackMat);
    root.add(g);
    return g;
  };
  const addSquareCafeTable = (tx, tz, size = 0.78, rotY = 0, y0 = 0.02) => {
    const g = new THREE.Group();
    g.position.set(tx, y0, tz);
    g.rotation.y = rotY;
    // Heavy square steel base plate + central square pedestal leg
    addBox(g, 0, 0, 0, Math.min(size, 0.44), 0.03, Math.min(size, 0.44), sqBaseMat, { cast: false });
    addBox(g, 0, 0.03, 0, 0.08, 0.69, 0.08, sqBaseMat);
    // Crisp square walnut tabletop with slim dark edge trim (0.77 m height matching 0.48 m seat)
    addBox(g, 0, 0.70, 0, size - 0.03, 0.025, size - 0.03, sqBaseMat, { cast: false });
    addBox(g, 0, 0.725, 0, size, 0.045, size, sqTopMat);
    // Tiny porcelain coffee cup accent on tabletop
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.025, 0.055, 10), new THREE.MeshStandardMaterial({ color: "#f4f1ea", roughness: 0.25 }));
    cup.position.set(size * 0.16, 0.795, -size * 0.12);
    g.add(cup);
    root.add(g);
    return g;
  };
  const addCafeBalconyStool = (sx, sz, rotY = 0, y0 = 0.02) => {
    const g = new THREE.Group();
    g.position.set(sx, y0, sz);
    g.rotation.y = rotY;
    // Sleek black metal 4-leg high café stool with footrest + upholstered black seat (0.72 m) & low backrest (0.98 m)
    for (const lx of [-0.16, 0.16]) {
      for (const lz of [-0.16, 0.16]) {
        addBox(g, lx, 0, lz, 0.028, 0.68, 0.028, sqBaseMat, { cast: false });
      }
    }
    addBox(g, 0, 0.24, 0, 0.34, 0.02, 0.34, sqBaseMat, { cast: false });
    addBox(g, 0, 0.66, 0, 0.40, 0.08, 0.40, sofaBlackMat);
    addBox(g, 0, 0.74, -0.17, 0.40, 0.24, 0.07, sofaBlackMat);
    root.add(g);
    return g;
  };

  // Mezzanine Seating (elevated café booth height, open non-facing arrangement overlooking the lobby):
  // 1) North wall elevated black sofa banquette + 2 square tables (facing South)
  addBlackCafeSofa(-13.35, -14.08, 2.75, 0, mezzY + 0.02);
  addSquareCafeTable(-14.02, -13.12, 0.78, 0, mezzY + 0.02);
  addSquareCafeTable(-12.68, -13.12, 0.78, 0, mezzY + 0.02);
  // 2) East stairwell railing elevated black sofa banquette + 2 square tables (facing West)
  addBlackCafeSofa(-10.10, -11.20, 2.24, -Math.PI * 0.5, mezzY + 0.02);
  addSquareCafeTable(-10.96, -11.75, 0.74, 0, mezzY + 0.02);
  addSquareCafeTable(-10.96, -10.65, 0.74, 0, mezzY + 0.02);
  // 3) South glass balcony coffee bar counter (1.02 m high) + 3 tall black stools facing OUTWARD South over the café & lobby
  addBox(root, -13.15, mezzY + 0.02, -9.04, 3.15, 0.98, 0.05, sqBaseMat, { cast: false });
  addBox(root, -13.15, mezzY + 1.00, -9.04, 3.20, 0.055, 0.42, sqTopMat);
  for (const bxS of [-14.15, -13.15, -12.15]) {
    addCafeBalconyStool(bxS, -9.52, 0, mezzY + 0.02);
  }

  // Ground-floor café seating (elevated black sofas + square tables, single-sided non-crowded layout)
  // 1) South-East glass corner booth
  addBlackCafeSofa(-9.12, 1.35, 1.48, -Math.PI * 0.5, 0.02);
  addSquareCafeTable(-9.98, 1.35, 0.76, 0, 0.02);
  // 2) Mid-East glass bay booth (black sofa along SEGAFREDO lobby glass + 2 square tables)
  addBlackCafeSofa(-9.08, -4.25, 1.92, -Math.PI * 0.5, 0.02);
  addSquareCafeTable(-9.96, -4.72, 0.72, 0, 0.02);
  addSquareCafeTable(-9.96, -3.78, 0.72, 0, 0.02);
  colliders.push({ x: swStepX, z: -8.0, hw: 0.14, hd: 6.6 });
  interactives.push({
    floor: 1,
    x: cafeMidX,
    z: cafeMidZ - 1.1,
    label: "Segafredo кофе шоп",
    message: "Segafredo Espresso · Гудамжнаас шууд ордог итали кофе шоп.",
    soundKind: "steam",
  });

  // ── C. STACKED TWIN RECESSED GLASS ELEVATORS (Exact TOWER_ARCH core: x = 4.71..9.81, doors at z = -10.67) ──
  addWallSeg(root, A.elevShaftX0, zN, A.elevShaftX0, A.elevDoorZ, WALL_H, 0.24, cm.wallCream, { colliders });
  addWallSeg(root, A.elevShaftX0, A.elevDoorZ, A.liftBX - A.liftDoorW * 0.5, A.elevDoorZ, WALL_H, 0.24, cm.wallCream);
  addWallSeg(root, A.liftBX + A.liftDoorW * 0.5, A.elevDoorZ, A.liftAX - A.liftDoorW * 0.5, A.elevDoorZ, WALL_H, 0.24, cm.wallCream);
  addWallSeg(root, A.liftAX + A.liftDoorW * 0.5, A.elevDoorZ, A.elevShaftX1, A.elevDoorZ, WALL_H, 0.24, cm.wallCream);
  add3DElevatorDoor(root, A.liftBX, A.elevDoorZ, A.liftDoorW - 0.16, 0, "LIFT B", cm, {
    openFrac: 0,
    glassDoors: true,
    shaftD: 0.28,
  });
  add3DElevatorDoor(root, A.liftAX, A.elevDoorZ, A.liftDoorW - 0.16, 0, "LIFT A", cm, {
    openFrac: 0.42,
    glassDoors: true,
    shaftD: 0.28,
  });
  // Gold call plate + glowing buttons centered between Lift B & Lift A facing South (+Z)
  addBox(root, liftMidX, 0.98, A.elevDoorZ + 0.14, 0.20, 0.44, 0.08, cm.gold);
  addBox(root, liftMidX, 1.24, A.elevDoorZ + 0.185, 0.055, 0.055, 0.025, new THREE.MeshStandardMaterial({ color: "#8ff1ff", emissive: "#39e3ff", emissiveIntensity: 1.5 }));
  addBox(root, liftMidX, 1.12, A.elevDoorZ + 0.185, 0.055, 0.055, 0.025, new THREE.MeshStandardMaterial({ color: "#ffe5a3", emissive: "#d9a640", emissiveIntensity: 1.2 }));
  colliders.push({ x: liftMidX, z: A.elevDoorZ - 0.4, hw: 2.55, hd: 0.55 });

  // ── D. FAR-CORNER CENTRAL PARK WALL + SHIFTED RECEPTION AREA + CONTINUOUS SMART STORE GLASS PARTITION ──
  // Straight architectural lobby line at x = A.stairX0 (9.81):
  //   z = -10.67..-7.68 : far corner beside Lift A (CENTRAL PARK slatted wall, BUSINESS strip, dark glass door)
  //   z = -7.68..-3.30  : light-veined marble solid wall behind the Reception desk
  //   z = -3.30..+10.50 : continuous Smart Store Montblanc-style glass partition wall right up to the Reception wall
  const eastLineX = A.stairX0; // 9.81
  const recWallEndZ = -3.30;
  const smartWallX = eastLineX;
  const smartWallZ0 = recWallEndZ;
  const smartWallZ1 = 10.50;

  // Extend the NE staircase West wall straight South behind the Reception desk to z = -3.30, and close back-office to East exterior wall
  addWallSeg(root, eastLineX, neZ, eastLineX, recWallEndZ, WALL_H, 0.24, cm.wallCream, { colliders });
  addWallSeg(root, eastLineX, recWallEndZ, xE, recWallEndZ, WALL_H, 0.22, cm.wallCream, { colliders });

  // Local group aligned along x = eastLineX (rotation.y = -PI/2 -> local +X = world +Z, local +Z = world -X into lobby)
  const recGroup = new THREE.Group();
  recGroup.position.set(eastLineX, 0, 0);
  recGroup.rotation.y = -Math.PI * 0.5;
  root.add(recGroup);
  const recToWorld = (lx, lz) => [eastLineX - lz, lx];

  // Subtle light-veined marble wall cladding on the lobby face behind the Reception desk (matching reference photo)
  const recWallMarbleMat = new THREE.MeshStandardMaterial({ map: marbleTex, color: "#f3f1ec", roughness: 0.34, metalness: 0.04 });
  addBox(recGroup, (-7.68 + recWallEndZ) * 0.5, 0.02, 0.13, recWallEndZ - (-7.68), WALL_H - 0.02, 0.025, recWallMarbleMat, { cast: false });

  const cpTex = makeSignTexture(256, 512, (g, w, h) => {
    g.fillStyle = "#121720";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#1b2331";
    for (let x = 8; x < w; x += 18) g.fillRect(x, 0, 9, h);
    // Vertical backlit CENTRAL PARK letters running bottom-to-top matching reference photo
    g.save();
    g.translate(w * 0.42, h * 0.52);
    g.rotate(-Math.PI * 0.5);
    g.fillStyle = "#eef6ff";
    g.font = "800 44px sans-serif";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("CENTRAL PARK", 0, 0);
    g.fillStyle = "rgba(180,196,216,0.45)";
    g.font = "600 18px sans-serif";
    g.fillText("OFFICE CENTER", 0, 34);
    g.restore();
  });
  // Far corner right beside Lift A: dark vertically-slatted CENTRAL PARK panel + white BUSINESS strip + dark glass entrance door
  addBox(recGroup, -9.85, 0.02, 0.16, 1.50, WALL_H - 0.02, 0.12, new THREE.MeshStandardMaterial({ color: "#121720", roughness: 0.48 }));
  addSignPlane(recGroup, 1.42, 2.92, cpTex, -9.85, 1.62, 0.23, 0, true);
  const bizTex = makeSignTexture(96, 384, (g, w, h) => {
    g.fillStyle = "#f2f1ed"; g.fillRect(0, 0, w, h);
    g.save();
    g.translate(w * 0.5, h * 0.5);
    g.rotate(-Math.PI * 0.5);
    g.fillStyle = "#1e2128";
    g.font = "700 34px sans-serif";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("BUSINESS", 0, 0);
    g.restore();
  });
  addSignPlane(recGroup, 0.36, 2.38, bizTex, -8.90, 1.88, 0.15, 0);
  addBox(recGroup, -8.15, 0.02, 0.14, 0.94, 2.30, 0.09, entranceMat.charcoalPortal);
  addBox(recGroup, -8.15, 0.10, 0.16, 0.80, 2.14, 0.04, cm.glassDark, { cast: false });

  // Sculptural Cream Reception Desk shifted back beside the entrance door, finishing cleanly at the Smart Store glass wall transition
  const recCenterLX = -5.50;
  const rW = 3.90;
  const rD = 1.06;
  const recDeskLZ = 1.44;
  const deskMat = new THREE.MeshStandardMaterial({ color: "#ece6d8", roughness: 0.38 });
  const deskTopMat = new THREE.MeshStandardMaterial({ color: "#a5a39e", roughness: 0.34, metalness: 0.08 });
  const bronzeAccentMat = new THREE.MeshStandardMaterial({ color: "#6c573c", roughness: 0.32, metalness: 0.65 });
  addBox(recGroup, recCenterLX, 0.02, recDeskLZ, rW, 0.96, rD, deskMat);
  addBox(recGroup, recCenterLX, 0.98, recDeskLZ, rW + 0.10, 0.09, rD + 0.10, deskTopMat);
  // Signature diagonal bronze V-channel accent across front fascia matching reference photo
  const diagL = addBox(recGroup, recCenterLX - 0.94, 0.24, recDeskLZ + rD * 0.5 + 0.015, 1.92, 0.045, 0.03, bronzeAccentMat, { cast: false });
  diagL.rotation.z = -0.14;
  const diagR = addBox(recGroup, recCenterLX + 0.94, 0.24, recDeskLZ + rD * 0.5 + 0.015, 1.92, 0.045, 0.03, bronzeAccentMat, { cast: false });
  diagR.rotation.z = 0.14;
  const recTex = makeSignTexture(384, 72, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = "#6e5c42"; g.lineWidth = 4;
    g.beginPath(); g.arc(46, h * 0.5, 20, 0, Math.PI * 2); g.stroke();
    g.fillStyle = "#6e5c42"; g.font = "800 24px Georgia, serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("i", 46, h * 0.5 + 1);
    g.font = "700 34px sans-serif"; g.textAlign = "left";
    g.fillText("RECEPTION", 80, h * 0.5 + 2);
  });
  addSignPlane(recGroup, 2.25, 0.42, recTex, recCenterLX - 0.52, 0.68, recDeskLZ + rD * 0.5 + 0.03, 0);
  colliders.push({ x: eastLineX - recDeskLZ, z: recCenterLX, hw: rD * 0.5 + 0.1, hd: rW * 0.5 + 0.1 });

  // 3 receptionists behind the desk positioned to match the reference photo (blue top near door, two dark tops to the right)
  addPerson(recGroup, -6.55, recDeskLZ - 0.80, "#2a64b8", 0);
  addPerson(recGroup, -5.75, recDeskLZ - 0.80, "#1f2228", 0);
  addPerson(recGroup, -4.25, recDeskLZ - 0.80, "#24272d", 0);
  const [recIntX, recIntZ] = recToWorld(recCenterLX, recDeskLZ + 1.35);
  interactives.push({
    floor: 1, x: recIntX, z: recIntZ,
    label: "Хүлээн авахад мэндлэх",
    message: "Central Park оффис төв · 1, 2, 13, 14-р давхарт тавтай морил.",
    soundKind: "chime",
  });

  // ── E. ANGLED SILVER & NAVY DIRECTORY MONOLITH + CONTINUOUS SMART STORE GLASS PAVILION (MONTBLANC DESIGN) ──
  // Iconic slanted-top standing Central Park Office Center Directory Totem (17F -> 9F) along carpet runner beside curved glass
  const dirMonolithTex = makeSignTexture(256, 448, (g, w, h) => {
    // Brushed silver body + deep navy angled tenant inset matching reference photo
    g.fillStyle = "#b7bcc2"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#16263b";
    g.beginPath(); g.moveTo(16, 86); g.lineTo(w - 16, 120); g.lineTo(w - 16, h - 22); g.lineTo(16, h - 54); g.closePath(); g.fill();
    g.fillStyle = "#ffffff"; g.font = "700 20px sans-serif"; g.textAlign = "center";
    g.fillText("CENTRAL PARK", w * 0.5, 42);
    g.font = "500 11px sans-serif"; g.fillStyle = "#eef2f7";
    g.fillText("OFFICE CENTER", w * 0.5, 62);
    const floors = [
      ["17", "CEO Restaurant"],
      ["16", "CEO Coffee Lounge"],
      ["15", "Bishrelt International LLC"],
      ["14", "TechPack Group"],
      ["13", "TechPack Group · SLR"],
      ["12", "MCS Academy"],
      ["11", "Mazars LLC"],
      ["10", "Khan Gallery"],
      ["9", "Sandvik Mongolia LLC"],
    ];
    floors.forEach(([num, name], idx) => {
      const y = 136 + idx * 32;
      const hi = num === "14" || num === "13";
      g.fillStyle = hi ? "#93e8ff" : "#edf2f8";
      g.font = hi ? "700 11px sans-serif" : "500 10px sans-serif";
      g.textAlign = "left";
      g.fillText(name, 26, y);
      g.fillStyle = "#ffffff";
      g.font = "800 21px sans-serif";
      g.textAlign = "right";
      g.fillText(num, w - 24, y + 3);
    });
  });
  // Angled standing directory monolith positioned beside curved Montblanc glass corner facing South/East toward carpet
  const dirX = 3.45;
  const dirZ = -7.95;
  const dirGeo = new THREE.BoxGeometry(1.18, 2.48, 0.16);
  const dirBody = new THREE.Mesh(dirGeo, new THREE.MeshStandardMaterial({ color: "#b6bcc4", roughness: 0.28, metalness: 0.62 }));
  dirBody.position.set(dirX, 1.26, dirZ);
  dirBody.castShadow = true;
  root.add(dirBody);
  addSignPlane(root, 1.12, 2.38, dirMonolithTex, dirX, 1.28, dirZ + 0.088, 0, true);
  colliders.push({ x: dirX, z: dirZ, hw: 0.65, hd: 0.18 });

  // Smart Store Pavilion enclosed with Montblanc-style black-framed clear glass walls extending continuously from the Reception wall (z = -3.30) to the Main Entrance
  const mbH = WALL_H * 0.82;
  const mbSteelHeaderMat = new THREE.MeshStandardMaterial({ color: "#8c9198", roughness: 0.24, metalness: 0.82 });
  const ssH = mbH;
  // South-West glass endpoint meeting the Main Entrance East pier cleanly
  const ssEntX = doorMidX + cosF * (doorW * 0.5 + 0.20) - frontInfo.nx * 0.24;
  const ssEntZ = doorMidZ - sinF * (doorW * 0.5 + 0.20) - frontInfo.nz * 0.24;
  // Smooth curved corner fillet at (smartWallX, smartWallZ1) transitioning from West storefront to South-West angled glass
  const ssRad = 0.85;
  const ssVecBx = ssEntX - smartWallX;
  const ssVecBz = ssEntZ - smartWallZ1;
  const ssLenB = Math.hypot(ssVecBx, ssVecBz);
  const ssUBx = ssVecBx / ssLenB;
  const ssUBz = ssVecBz / ssLenB;
  const ssHalfAng = Math.acos(Math.max(-1, Math.min(1, -ssUBz))) * 0.5;
  const ssTanDist = ssRad / Math.tan(ssHalfAng);
  const ssT1X = smartWallX;
  const ssT1Z = smartWallZ1 - ssTanDist;
  const ssT2X = smartWallX + ssUBx * ssTanDist;
  const ssT2Z = smartWallZ1 + ssUBz * ssTanDist;
  const ssArcCX = ssT1X - ssRad;
  const ssArcCZ = ssT1Z;
  const ssAng0 = 0;
  const ssAng1 = Math.atan2(ssT2Z - ssArcCZ, ssT2X - ssArcCX);
  const ssArcPts = [];
  for (let i = 0; i <= 8; i++) {
    const a = ssAng0 + (i / 8) * (ssAng1 - ssAng0);
    ssArcPts.push([ssArcCX + Math.cos(a) * ssRad, ssArcCZ + Math.sin(a) * ssRad]);
  }
  // Subtle warm marble-boutique floor tint inside the full enclosed Smart Store matching Montblanc
  root.add(makeFloorTintMesh(
    [
      [xE - 0.04, smartWallZ0 + 0.04],
      [smartWallX + 0.04, smartWallZ0 + 0.04],
      ...ssArcPts,
      [ssEntX + 0.04, ssEntZ],
      [d1X + cosF * 0.20, d1Z - sinF * 0.20],
      [xE - 0.04, zSE - 0.04],
    ],
    "#e6e2da",
    0.032,
    { roughness: 0.24, metalness: 0.08 },
  ));
  // 1) Continuous West lobby-facing glass storefront extending all the way from the Reception wall (z = -3.30) to the curved SW corner
  addGlassWallSeg(root, smartWallX, smartWallZ0, ssT1X, ssT1Z, ssH, cm.glass, cm.blackSteel);
  // 2) Curved glass transition corner with Montblanc-style brushed stainless header beam
  for (let i = 0; i < 8; i++) {
    addGlassWallSeg(root, ssArcPts[i][0], ssArcPts[i][1], ssArcPts[i + 1][0], ssArcPts[i + 1][1], ssH, cm.glass, cm.blackSteel, { mullions: false });
    const ax = (ssArcPts[i][0] + ssArcPts[i + 1][0]) * 0.5;
    const az = (ssArcPts[i][1] + ssArcPts[i + 1][1]) * 0.5;
    const segLen = Math.hypot(ssArcPts[i + 1][0] - ssArcPts[i][0], ssArcPts[i + 1][1] - ssArcPts[i][1]);
    const segRot = -Math.atan2(ssArcPts[i + 1][1] - ssArcPts[i][1], ssArcPts[i + 1][0] - ssArcPts[i][0]);
    addBox(root, ax, ssH - 0.34, az, segLen + 0.02, 0.24, 0.08, mbSteelHeaderMat, { rotY: segRot, cast: false });
  }
  // 3) South-West angled glass wall enclosing the Smart Store front right up to the Main Entrance East pier
  addGlassWallSeg(root, ssT2X, ssT2Z, ssEntX, ssEntZ, ssH, cm.glass, cm.blackSteel);
  // Tall matte-black double door pull handles on the Smart Store West glass entry (matching Montblanc)
  for (const hz of [2.45, 2.70]) {
    addBox(root, smartWallX - 0.06, 0.14, hz, 0.055, 1.38, 0.045, cm.blackSteel, { cast: false });
  }
  // Clean Smart Store interior retail display counters matching Montblanc aesthetic
  const ssCounterMat = new THREE.MeshStandardMaterial({ color: "#f4f1ea", roughness: 0.32 });
  for (const [cxS, czS, cwS, cdS] of [
    [12.95, 0.20, 0.72, 2.40],
    [12.95, 4.40, 0.72, 2.40],
    [12.95, 8.60, 0.72, 2.40],
    [10.40, 11.45, 2.10, 0.64],
  ]) {
    addBox(root, cxS, 0.03, czS, cwS, 0.86, cdS, ssCounterMat);
    addBox(root, cxS, 0.89, czS, cwS, 0.34, cdS, cm.glass, { cast: false });
  }
  // Crisp double-sided SMART STORE glass transom header sign matching Montblanc placement
  const smartTex = makeSignTexture(384, 96, (g, w, h) => {
    g.fillStyle = "#1f4fd0"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#ffffff"; g.beginPath(); g.arc(48, h * 0.5, 28, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#1f4fd0"; g.font = "800 34px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("S", 48, h * 0.5 + 2);
    g.fillStyle = "#ffffff"; g.font = "700 30px sans-serif"; g.textAlign = "left";
    g.fillText("SMART STORE", 92, h * 0.5 + 2);
  });
  addSignPlane(root, 3.80, 0.68, smartTex, smartWallX - 0.06, ssH - 0.14, 4.20, -Math.PI * 0.5, true);
  addSignPlane(root, 3.80, 0.68, smartTex, smartWallX + 0.06, ssH - 0.14, 4.20, Math.PI * 0.5, true);
  // Colliders along Smart Store glass enclosure walls
  colliders.push({ x: smartWallX, z: (smartWallZ0 + ssT1Z) * 0.5, hw: 0.14, hd: (ssT1Z - smartWallZ0) * 0.5 + 0.1 });
  const ssSteps = 5;
  for (let i = 0; i < ssSteps; i++) {
    const t = (i + 0.5) / ssSteps;
    colliders.push({
      x: ssT2X + (ssEntX - ssT2X) * t,
      z: ssT2Z + (ssEntZ - ssT2Z) * t,
      hw: 0.24,
      hd: 0.24,
    });
  }

  // ── F. MONTBLANC BOUTIQUE & CURVED GLASS ENCLOSURE (Dark-framed architectural glass matching both reference photos) ──
  const mbX0 = -6.8;
  const mbX1 = 2.8;
  const mbZ0 = zN + 0.14;
  const mbZ1 = -7.8;
  const mbCX = (mbX0 + mbX1) * 0.5;
  const mbCZ = (mbZ0 + mbZ1) * 0.5;
  const mbW = mbX1 - mbX0;
  const mbD = mbZ1 - mbZ0;
  root.add(makeFloorTintMesh(
    [[mbX0, mbZ0], [mbX1, mbZ0], [mbX1, mbZ1], [mbX0, mbZ1]],
    "#e6e2da",
    0.032,
    { roughness: 0.24, metalness: 0.08 },
  ));
  const mbRad = 1.65;
  // Crisp matte-black glass storefront frames (matching Photo 2 instead of yellow gold)
  addGlassWallSeg(root, mbX0, mbZ0, mbX0, mbZ1, mbH, cm.glass, cm.blackSteel);
  addGlassWallSeg(root, mbX0, mbZ1, mbX1 - mbRad, mbZ1, mbH, cm.glass, cm.blackSteel);
  addGlassWallSeg(root, mbX1, mbZ0, mbX1, mbZ1 - mbRad, mbH, cm.glass, cm.blackSteel);
  // Signature curved SE glass corner enclosure with brushed stainless header beam (Photo 1 & Photo 2)
  const arcPts = [];
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * Math.PI * 0.5;
    arcPts.push([mbX1 - mbRad + Math.cos(a) * mbRad, mbZ1 - mbRad + Math.sin(a) * mbRad]);
  }
  for (let i = 0; i < 8; i++) {
    addGlassWallSeg(root, arcPts[i][0], arcPts[i][1], arcPts[i + 1][0], arcPts[i + 1][1], mbH, cm.glass, cm.blackSteel, { mullions: false });
    const ax = (arcPts[i][0] + arcPts[i + 1][0]) * 0.5;
    const az = (arcPts[i][1] + arcPts[i + 1][1]) * 0.5;
    const segLen = Math.hypot(arcPts[i + 1][0] - arcPts[i][0], arcPts[i + 1][1] - arcPts[i][1]);
    const segRot = -Math.atan2(arcPts[i + 1][1] - arcPts[i][1], arcPts[i + 1][0] - arcPts[i][0]);
    addBox(root, ax, mbH - 0.34, az, segLen + 0.02, 0.24, 0.08, mbSteelHeaderMat, { rotY: segRot, cast: false });
  }
  // Tall matte-black double door pull handles on Montblanc South glass entry (Photo 2)
  for (const hx of [-2.45, -2.20]) {
    addBox(root, hx, 0.14, mbZ1 + 0.06, 0.045, 1.38, 0.055, cm.blackSteel, { cast: false });
  }
  // Large dark editorial portrait poster framed in thin gold between Montblanc & Segafredo (Photo 2)
  const posterTex = makeSignTexture(192, 320, (g, w, h) => {
    g.fillStyle = "#111216"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#b89652"; g.lineWidth = 6; g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = "#262220"; g.beginPath(); g.ellipse(w * 0.52, 118, 34, 42, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#1d1d22"; g.fillRect(42, 160, 112, 146);
    g.fillStyle = "#d8c4b0"; g.beginPath(); g.ellipse(w * 0.54, 114, 22, 28, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#e8e4dc"; g.fillRect(74, 212, 54, 34);
  });
  addSignPlane(root, 1.32, 2.38, posterTex, mbX0 - 0.72, 1.32, mbZ1 + 0.05, 0, false);

  const mbCounterMat = new THREE.MeshStandardMaterial({ color: "#f4f1ea", roughness: 0.32 });
  for (const [cxM, czM] of [[-4.7, -10.9], [-2.0, -11.4], [0.5, -10.9]]) {
    addBox(root, cxM, 0.03, czM, 1.85, 0.86, 0.64, mbCounterMat);
    addBox(root, cxM, 0.89, czM, 1.85, 0.34, 0.64, cm.glass, { cast: false });
  }
  // Matte-black glass transom header with crisp brushed-silver MONTBLANC lettering (Photo 2)
  const mbTex = makeSignTexture(512, 84, (g, w, h) => {
    g.fillStyle = "#16181c"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#e8ecf2"; g.font = "600 42px Georgia, serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("M O N T B L A N C", w * 0.5, h * 0.52);
  });
  addSignPlane(root, 4.6, 0.64, mbTex, mbCX - 0.55, mbH - 0.14, mbZ1 + 0.06, 0, true);
  addSignPlane(root, 4.6, 0.64, mbTex, mbCX - 0.55, mbH - 0.14, mbZ1 - 0.06, Math.PI, true);
  colliders.push({ x: mbCX, z: mbCZ, hw: mbW * 0.5, hd: mbD * 0.5 });

  // ── G. DARK LEATHER ATRIUM LOUNGE SOFAS (matching Photo 2), BLUE PP BOX LOCKER & POTTED TREE ──
  const sofaDefs = [
    [-4.3, 1.6, 2.8, 0.96, "S"],
    [-6.0, -1.2, 0.96, 3.4, "W"],
    [-2.5, -1.2, 0.96, 3.4, "E"],
  ];
  for (const [sx, sz, sw, sd, dir] of sofaDefs) {
    addSofa(root, sx, sz, sw, sd, "#262930", dir);
    colliders.push({ x: sx, z: sz, hw: sw * 0.5 + 0.05, hd: sd * 0.5 + 0.05 });
  }

  // PickPack Group smart parcel locker (matching 2nd-floor PPbox design) placed where the old SW white column stood, facing into the lobby
  addPPBoxLocker(root, -2.19, 5.65, frontInfo.rotY + Math.PI, "PP001", colliders, { scaleXZ: 1.04, scaleY: 0.96 });

  // West lounge potted tree (potted plants from the East lobby partition & Smart Store areas removed)
  addPlant(root, -4.4, 3.6, 1.15, "#d9a640");

  // (All Floor 1 vertical white structural columns removed for an unobstructed Grand Lobby atrium matching reference photos)

  // ── I. 5 HANGING SPARKLING 3D WIREFRAME CUBE-MATRIX LED CHANDELIERS (matching both reference photos) ──
  const chWireMat = new THREE.LineBasicMaterial({ color: "#cfd6e0", transparent: true, opacity: 0.55 });
  const chSparkleMat = new THREE.MeshStandardMaterial({ color: "#ffffff", emissive: "#eef6ff", emissiveIntensity: 2.2, roughness: 0.1 });
  const chMountMat = new THREE.MeshStandardMaterial({ color: "#b6bcc6", roughness: 0.25, metalness: 0.85 });
  const chBulbGeo = new THREE.SphereGeometry(0.032, 6, 5);
  for (const [cxL, czL, cw, chH] of [
    [7.2, -9.0, 1.50, 0.86],
    [5.8, -4.6, 1.68, 0.94],
    [4.4, 2.2, 1.85, 1.05],
    [-1.2, -2.2, 1.72, 0.96],
    [7.6, 5.8, 1.56, 0.90],
  ]) {
    const ch = new THREE.Group();
    ch.position.set(cxL, WALL_H - 0.12, czL);
    // Brushed chrome ceiling canopy rosette
    const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.20, 0.06, 14), chMountMat);
    canopy.position.y = 0.04;
    ch.add(canopy);
    // Fine 3D silver wireframe lattice cube
    const cage = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(cw, chH, cw)), chWireMat);
    cage.position.y = -chH * 0.5;
    ch.add(cage);
    const innerCage = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(cw * 0.56, chH * 0.62, cw * 0.56)), chWireMat);
    innerCage.position.y = -chH * 0.5;
    ch.add(innerCage);
    // 3x3x3 pinpoint sparkling white LED matrix inside the wireframe lattice
    for (let ix = -1; ix <= 1; ix++) {
      for (let iy = 0; iy <= 2; iy++) {
        for (let iz = -1; iz <= 1; iz++) {
          const bulb = new THREE.Mesh(chBulbGeo, chSparkleMat);
          bulb.position.set(ix * cw * 0.36, -0.14 - iy * (chH * 0.36), iz * cw * 0.36);
          ch.add(bulb);
        }
      }
    }
    root.add(ch);
    animHandles.chandeliers.push(ch);
  }

  root.add(frontGroup);
  root.add(roofCapGroup);
  holoGroup.visible = false;
  root.add(holoGroup);

  return {
    footprintPoly: basePoly,
    bounds: { w: 30.7, d: 29.63 },
    spawn: { x: 2.6, z: 6.4, yaw: Math.PI },
    elevatorPos: { x: liftMidX, z: A.elevDoorZ + 1.2 },
    frontFacadeGroup: frontGroup,
    roofCapGroup,
    holoGroup,
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// FLOOR 2 — TECHPACK GROUP 2ND FLOOR
// ═════════════════════════════════════════════════════════════════════════════
function buildFloor2TechPack(worldRoot, cm, animHandles, colliders, interactives) {
  const K2 = 0.46;
  const X2 = (p) => 60 + (p - 440) * K2;
  const Y2 = (p) => 60 + (p - 103) * K2;
  const cx = 220;
  const cy = 236;
  const S = 0.068;
  const px = (rawX) => (X2(rawX) - cx) * S;
  const pz = (rawY) => (Y2(rawY) - cy) * S;

  // Rotate whole Floor 2 rigidly -90 deg (Y) so lift lobby aligns in NE corner,
  // and scale proportionally to fill the full 31×30 tower base footprint.
  const F2_ROT = -Math.PI * 0.5;
  const F2_LOCAL_SX = 29.8 / 22.584; // local X maps to world Z (30.0)
  const F2_LOCAL_SZ = 30.8 / 23.992; // local Z maps to world X (31.0)
  const F2_TX = 0.036;
  const F2_TZ = -0.544;
  const txF2 = (lx, lz) => [
    -lz * F2_LOCAL_SZ + F2_TX,
    lx * F2_LOCAL_SX + F2_TZ,
  ];
  const f2Colliders = [];
  const f2Interactives = [];
  const f2ColStart = colliders.length;
  const f2IntStart = interactives.length;

  const root = new THREE.Group();
  root.rotation.y = F2_ROT;
  root.scale.set(F2_LOCAL_SX, 1, F2_LOCAL_SZ);
  root.position.set(F2_TX, 0, F2_TZ);
  worldRoot.add(root);

  const frontGroup = new THREE.Group();
  const roofCapGroup = new THREE.Group();
  const holoGroup = new THREE.Group();

  // Unified architectural coordinates aligned 1:1 to TOWER_ARCH (14th-floor master grid)
  const A = TOWER_ARCH;
  const invF2 = (wx, wz) => [
    (wz - F2_TZ) / F2_LOCAL_SX,
    -(wx - F2_TX) / F2_LOCAL_SZ,
  ];
  const lxFrontAt = (lz) => {
    const wx = -lz * F2_LOCAL_SZ + F2_TX;
    const wz = getTowerFrontZ(wx) - 0.16;
    return (wz - F2_TZ) / F2_LOCAL_SX;
  };
  const basePoly = getTowerFootprintPoly(-0.16).map(([wx, wz]) => invF2(wx, wz));
  const [pNW, pNEN, pNES, pEN, pSE, pSWM, pSWW, pWW] = basePoly;

  const oakTex = makeFloorTexture("oak_washed", 1, 1);
  const oakMat = new THREE.MeshStandardMaterial({ map: oakTex, roughness: 0.62 });
  root.add(makeSlabMesh(basePoly, SLAB_H, oakMat, 0));
  holoGroup.add(makeEdgeLoop(basePoly, 0.05, "#39e3ff"));
  holoGroup.add(makeEdgeLoop(basePoly, WALL_H, "#39e3ff"));

  // Exact 8-vertex perimeter walls matching the tower exterior shell (North core, NE staircase notch, East ACP, South/SW glass, West window bay)
  addWallSeg(root, pNW[0], pNW[1], pNEN[0], pNEN[1], WALL_H, 0.24, cm.wallSoft, { colliders: f2Colliders });
  addWallSeg(root, pNEN[0], pNEN[1], pNES[0], pNES[1], WALL_H, 0.24, cm.wallSoft, { colliders: f2Colliders });
  addWallSeg(root, pNES[0], pNES[1], pEN[0], pEN[1], WALL_H, 0.24, cm.wallSoft, { colliders: f2Colliders });
  addWallSeg(root, pEN[0], pEN[1], pSE[0], pSE[1], WALL_H, 0.24, cm.wallSoft, { colliders: f2Colliders });
  addGlassWallSeg(frontGroup, pSE[0], pSE[1], pSWM[0], pSWM[1], WALL_H, cm.glass, cm.blackSteel);
  addGlassWallSeg(frontGroup, pSWM[0], pSWM[1], pSWW[0], pSWW[1], WALL_H, cm.glass, cm.blackSteel);
  addGlassWallSeg(frontGroup, pSWW[0], pSWW[1], pWW[0], pWW[1], WALL_H, cm.glass, cm.blackSteel);
  // Architectural window materials matching the actual 2nd-floor office photo
  const f2WinWallMat = new THREE.MeshStandardMaterial({ color: "#c4bdb0", roughness: 0.88, metalness: 0.0 });
  const f2WinBaseMat = new THREE.MeshStandardMaterial({ color: "#b5afa3", roughness: 0.82, metalness: 0.0 });
  const f2WinSillMat = new THREE.MeshStandardMaterial({ color: "#e4e1d9", roughness: 0.36, metalness: 0.02 });
  const f2WinFrameMat = new THREE.MeshStandardMaterial({ color: "#1a1d22", roughness: 0.36, metalness: 0.62 });
  const f2WinHandleMat = new THREE.MeshStandardMaterial({ color: "#90969c", roughness: 0.28, metalness: 0.85 });
  const f2WinValanceMat = new THREE.MeshStandardMaterial({ color: "#dcdad3", roughness: 0.72, metalness: 0.0 });

  // West perimeter wall matching exterior West window opening (z = -12.14..-8.29 framed multi-pane window, solid flanks)
  const [lxWin0, lzWestWall] = invF2(A.xW + 0.16, A.westWinZ0);
  const [lxWin1] = invF2(A.xW + 0.16, A.westWinZ1);
  addWallSeg(root, pNW[0], lzWestWall, lxWin0, lzWestWall, WALL_H, 0.24, cm.wallSoft, { colliders: f2Colliders });
  {
    const winMidX = (lxWin0 + lxWin1) * 0.5;
    const winSpanX = Math.abs(lxWin1 - lxWin0);
    const winSillY = 0.86;
    const winTopY = 3.04;
    const winH = winTopY - winSillY;
    // Solid recessed apron & header matching North windows (deepened inward reveal)
    addBox(root, winMidX, 0, lzWestWall - 0.10, winSpanX, winSillY, 0.42, f2WinWallMat);
    addBox(root, winMidX, 0, lzWestWall - 0.315, winSpanX, 0.08, 0.02, f2WinBaseMat, { cast: false });
    addBox(root, winMidX, winTopY, lzWestWall - 0.10, winSpanX, WALL_H - winTopY, 0.42, f2WinWallMat);
    // Warm stone overhanging interior window sill ledge
    addBox(root, winMidX, winSillY - 0.02, lzWestWall - 0.12, winSpanX + 0.08, 0.048, 0.46, f2WinSillMat);
    // Slim top roller-blind headbox tucked inside reveal
    addBox(root, winMidX, winTopY - 0.08, lzWestWall - 0.22, winSpanX - 0.06, 0.075, 0.09, f2WinValanceMat, { cast: false });
    // Tinted transparent window glazing recessed back inside the reveal
    const westGlassMat = new THREE.MeshPhysicalMaterial({
      color: "#cce4f6",
      transparent: true,
      opacity: 0.40,
      roughness: 0.08,
      metalness: 0.14,
      depthWrite: false,
    });
    addBox(root, winMidX, winSillY + 0.04, lzWestWall + 0.04, winSpanX - 0.08, winH - 0.06, 0.04, westGlassMat, { cast: false });
    // Matte-black anodized aluminum outer frame, horizontal transom (y=1.52), and 2 vertical mullions (3 panes)
    addBox(root, winMidX, winSillY + 0.01, lzWestWall + 0.01, winSpanX + 0.02, 0.075, 0.12, f2WinFrameMat);
    addBox(root, winMidX, winTopY - 0.06, lzWestWall + 0.01, winSpanX + 0.02, 0.075, 0.12, f2WinFrameMat);
    addBox(root, winMidX, 1.52, lzWestWall + 0.0, winSpanX - 0.06, 0.065, 0.09, f2WinFrameMat, { cast: false });
    for (const f of [0, 1 / 3, 2 / 3, 1]) {
      const mx = lxWin0 + (lxWin1 - lxWin0) * f;
      const isEdge = f === 0 || f === 1;
      addBox(root, mx, winSillY + 0.04, lzWestWall + 0.01, isEdge ? 0.075 : 0.06, winH - 0.04, isEdge ? 0.12 : 0.095, f2WinFrameMat, { cast: isEdge });
      if (!isEdge) {
        addBox(root, mx + 0.055, 1.44, lzWestWall - 0.045, 0.022, 0.12, 0.036, f2WinHandleMat, { cast: false });
      }
    }
    f2Colliders.push({ x: winMidX, z: lzWestWall - 0.10, hw: winSpanX * 0.5, hd: 0.24 });
  }
  addWallSeg(root, lxWin1, lzWestWall, pWW[0], lzWestWall, WALL_H, 0.24, cm.wallSoft, { colliders: f2Colliders });

  // 4 tall deeply recessed matte-black-framed 2-bay windows on North wall (matching the actual 2nd-floor office photo)
  const winCityTex = makeSignTexture(256, 384, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#5ea4e6");
    grad.addColorStop(0.45, "#a6d2f5");
    grad.addColorStop(1, "#dceefa");
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    // Modern blue-glass office tower curtain wall across the street (visible in reference photo)
    const drawGlassTower = (bx, by, bw, bh, baseCol, mullionCol, lightCol) => {
      g.fillStyle = baseCol;
      g.fillRect(bx, by, bw, bh);
      // Horizontal floor spandrel bands & reflective panes
      for (let ry = by + 6; ry < h; ry += 28) {
        g.fillStyle = lightCol;
        g.fillRect(bx + 3, ry + 5, bw - 6, 17);
        g.fillStyle = "rgba(255,255,255,0.34)";
        g.fillRect(bx + 3, ry + 5, Math.floor((bw - 6) * 0.38), 17);
        g.fillStyle = mullionCol;
        g.fillRect(bx, ry, bw, 5);
      }
      // Crisp vertical aluminum mullions
      g.fillStyle = mullionCol;
      for (let rx = bx; rx <= bx + bw; rx += 22) {
        g.fillRect(rx, by, 3, bh);
      }
    };
    drawGlassTower(6, 78, 86, 306, "#346ca6", "#204369", "#69aae2");
    drawGlassTower(104, 34, 146, 350, "#4681ba", "#284f75", "#86beef");
  });
  const winGlassMat = new THREE.MeshStandardMaterial({
    map: winCityTex,
    emissiveMap: winCityTex,
    emissive: "#8ecbff",
    emissiveIntensity: 0.42,
    roughness: 0.12,
    metalness: 0.10,
  });

  // Recessed warm-greige perimeter wall bay along North wall (west of Elevator Shaft to West wall)
  {
    const nWinCenters = [2.1, -2.5, -7.1, -11.7].map((wxWin) => invF2(wxWin, A.zN + 0.16)[1]).sort((a, b) => a - b);
    const nWinHalfW = 0.615; // 1.23 local Z -> ~1.58 m wide (tall vertical 2:3 ratio matching reference photo)
    const nSillY = 0.86;
    const nTopY = 3.04;
    const nWinH = nTopY - nSillY;
    const pierX0 = pNW[0] + 0.08;
    const pierX1 = pNW[0] + 0.38; // ~0.40 m world deep recessed architectural reveal
    const pierD = pierX1 - pierX0;
    const pierMidX = (pierX0 + pierX1) * 0.5;
    const nWallZ0 = invF2(A.elevShaftX0, A.elevDoorZ)[1];
    const nWallZ1 = pNW[1];

    // Continuous recessed lower apron & upper header soffit across the entire North open-office wall
    const fullLenZ = nWallZ1 - nWallZ0;
    const fullMidZ = (nWallZ0 + nWallZ1) * 0.5;
    addBox(root, pierMidX, 0, fullMidZ, pierD, nSillY, fullLenZ, f2WinWallMat);
    addBox(root, pierX1 + 0.008, 0, fullMidZ, 0.016, 0.08, fullLenZ, f2WinBaseMat, { cast: false });
    addBox(root, pierMidX, nTopY, fullMidZ, pierD, WALL_H - nTopY, fullLenZ, f2WinWallMat);

    // Solid full-height structural piers BETWEEN the recessed window openings
    let cursorZ = nWallZ0;
    for (const wz of nWinCenters) {
      const openZ0 = wz - nWinHalfW;
      const openZ1 = wz + nWinHalfW;
      if (openZ0 > cursorZ + 0.04) {
        const pLen = openZ0 - cursorZ;
        const pMid = (cursorZ + openZ0) * 0.5;
        addBox(root, pierMidX, nSillY, pMid, pierD, nWinH, pLen, f2WinWallMat);
      }
      cursorZ = openZ1;
    }
    if (nWallZ1 > cursorZ + 0.04) {
      const pLen = nWallZ1 - cursorZ;
      const pMid = (cursorZ + nWallZ1) * 0.5;
      addBox(root, pierMidX, nSillY, pMid, pierD, nWinH, pLen, f2WinWallMat);
    }

    // Individual recessed window units (placed cleanly in front of pNW[0]+0.12 solid wall inner face, still recessed inside pNW[0]+0.38 reveal!)
    const openW = nWinHalfW * 2;
    const glassX = pNW[0] + 0.148; // Spans +0.133..+0.163 — completely clear of solid white wall (+0.12)!
    const frameX = pNW[0] + 0.195; // Spans +0.155..+0.235 — cleanly frames glass & recessed inside +0.38 pier!
    for (const wz of nWinCenters) {
      // Daylight exterior blue-sky & glass-tower backdrop visible across every pane
      addBox(root, glassX, nSillY + 0.03, wz, 0.03, nWinH - 0.04, openW - 0.04, winGlassMat, { cast: false });
      // Crisp pale warm-white stone interior window sill with subtle overhanging lip
      addBox(root, pierMidX + 0.025, nSillY - 0.022, wz, pierD + 0.08, 0.048, openW + 0.08, f2WinSillMat);
      // Slim matte off-white roller-blind headbox tucked inside top of reveal
      addBox(root, pNW[0] + 0.285, nTopY - 0.08, wz, 0.08, 0.075, openW - 0.04, f2WinValanceMat, { cast: false });
      // Outer dark charcoal-black anodized aluminum perimeter frame
      addBox(root, frameX, nTopY - 0.055, wz, 0.08, 0.075, openW + 0.01, f2WinFrameMat);
      addBox(root, frameX, nSillY + 0.012, wz, 0.08, 0.072, openW + 0.01, f2WinFrameMat);
      addBox(root, frameX, nSillY + 0.04, wz - nWinHalfW + 0.032, 0.08, nWinH - 0.06, 0.07, f2WinFrameMat);
      addBox(root, frameX, nSillY + 0.04, wz + nWinHalfW - 0.032, 0.08, nWinH - 0.06, 0.07, f2WinFrameMat);
      // Inner casement sash frame, thick center vertical mullion & lower horizontal transom (y=1.52)
      addBox(root, frameX + 0.016, 1.52, wz, 0.075, 0.064, openW - 0.09, f2WinFrameMat, { cast: false });
      addBox(root, frameX + 0.018, nSillY + 0.04, wz, 0.08, nWinH - 0.06, 0.068, f2WinFrameMat, { cast: false });
      // Brushed dark-silver casement tilt/turn lever handle on right side of center mullion
      addBox(root, frameX + 0.065, 1.44, wz + 0.055, 0.03, 0.115, 0.02, f2WinHandleMat, { cast: false });
    }
  }

  // ── Stacked Vertical Core: NE Staircase (x=9.81..13.55, z=-14.8..-5.99) + Recessed Twin Elevators (x=4.71..9.81, z=-14.8..-10.67) ──
  const [lxElevDoor, lzShaftW] = invF2(A.elevShaftX0, A.elevDoorZ);
  const [, lzShaftE] = invF2(A.elevShaftX1, A.elevDoorZ); // Also stair West wall (wx = 9.81)
  const [lxStairS] = invF2(A.stairX1, A.stairZ1); // wz = -5.99
  const [, lzLiftA] = invF2(A.liftAX, A.elevDoorZ);
  const [, lzLiftB] = invF2(A.liftBX, A.elevDoorZ);
  const elevMidZ = (lzLiftA + lzLiftB) * 0.5;
  const liftDoorLocalW = (A.liftDoorW - 0.24) / F2_LOCAL_SZ;

  // NE Staircase enclosure walls (West wall separating staircase from Lift Lobby + South wall separating from Dressing Room)
  addWallSeg(root, pNEN[0], lzShaftE, lxStairS, lzShaftE, WALL_H, 0.22, cm.wallSoft, { colliders: f2Colliders });
  addWallSeg(root, lxStairS, lzShaftE, lxStairS, pNES[1], WALL_H, 0.22, cm.wallSoft, { colliders: f2Colliders });
  // Elevator shaft West enclosure wall + front portal piers
  addWallSeg(root, pNW[0], lzShaftW, lxElevDoor, lzShaftW, WALL_H, 0.22, cm.wallSoft, { colliders: f2Colliders });
  addWallSeg(root, lxElevDoor, lzShaftE, lxElevDoor, lzLiftA - liftDoorLocalW * 0.5, WALL_H, 0.22, cm.wallSoft);
  addWallSeg(root, lxElevDoor, lzLiftA + liftDoorLocalW * 0.5, lxElevDoor, lzLiftB - liftDoorLocalW * 0.5, WALL_H, 0.22, cm.wallSoft);
  addWallSeg(root, lxElevDoor, lzLiftB + liftDoorLocalW * 0.5, lxElevDoor, lzShaftW, WALL_H, 0.22, cm.wallSoft);

  // Twin tall mirror-bronze framed elevator portals facing South (+Z world = +X local)
  const liftBronzeFrameMat = new THREE.MeshStandardMaterial({ color: "#9c6d42", roughness: 0.16, metalness: 0.88 });
  add3DElevatorDoor(root, lxElevDoor, lzLiftA, liftDoorLocalW, Math.PI * 0.5, "LIFT A", cm, {
    openFrac: 0.28,
    glassDoors: false,
    doorColor: "#a27246",
    shaftD: 0.24,
  });
  add3DElevatorDoor(root, lxElevDoor, lzLiftB, liftDoorLocalW, Math.PI * 0.5, "LIFT B", cm, {
    openFrac: 0,
    glassDoors: false,
    doorColor: "#a27246",
    shaftD: 0.24,
  });
  for (const lz of [lzLiftA, lzLiftB]) {
    addBox(root, lxElevDoor + 0.08, 2.74, lz, 0.10, 0.56, liftDoorLocalW + 0.28, liftBronzeFrameMat, { cast: false });
  }
  const callPanelX = lxElevDoor + 0.12;
  addBox(root, callPanelX, 1.18, elevMidZ, 0.04, 0.30, 0.12, new THREE.MeshStandardMaterial({ color: "#f2f0eb", roughness: 0.3 }));
  addBox(root, callPanelX + 0.022, 1.24, elevMidZ, 0.015, 0.11, 0.06, new THREE.MeshStandardMaterial({ color: "#2d3035", roughness: 0.35 }), { cast: false });
  const lobbyMatGeo = new THREE.MeshStandardMaterial({
    color: "#33363b",
    roughness: 0.96,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  for (const lzCenter of [lzLiftA, lzLiftB]) {
    addBox(root, lxElevDoor + 0.56, 0.012, lzCenter, 0.72, 0.016, 1.26, lobbyMatGeo, { cast: false });
  }

  // Closed white emergency EXIT door on NE Staircase West wall (opening into Lift Lobby) + glowing green blade sign + face-scan panel
  const [exitDoorX] = invF2(A.stairX0, -8.35);
  const exitDoorZ = lzShaftE + 0.12;
  addBox(root, exitDoorX, 0.02, exitDoorZ, 1.28, 2.24, 0.12, new THREE.MeshStandardMaterial({ color: "#f4f2ec", roughness: 0.45 }));
  addBox(root, exitDoorX - 0.64, 0.02, exitDoorZ + 0.02, 0.045, 2.24, 0.14, cm.blackSteel, { cast: false });
  addBox(root, exitDoorX + 0.64, 0.02, exitDoorZ + 0.02, 0.045, 2.24, 0.14, cm.blackSteel, { cast: false });
  addBox(root, exitDoorX, 2.24, exitDoorZ + 0.02, 1.32, 0.045, 0.14, cm.blackSteel, { cast: false });
  addBox(root, exitDoorX + 0.46, 1.02, exitDoorZ + 0.08, 0.12, 0.03, 0.05, cm.blackSteel, { cast: false });
  addBox(root, exitDoorX, 0.012, exitDoorZ + 0.44, 1.24, 0.016, 0.58, lobbyMatGeo, { cast: false });
  addBox(root, exitDoorX - 0.92, 1.24, exitDoorZ + 0.02, 0.18, 0.09, 0.025, new THREE.MeshStandardMaterial({ color: "#f2f0eb", roughness: 0.35 }), { cast: false });
  const crateX = exitDoorX - 1.12;
  const crateZ = exitDoorZ + 0.14;
  addBox(root, crateX, 0.02, crateZ, 0.68, 0.06, 0.24, new THREE.MeshStandardMaterial({ color: "#a6855c", roughness: 0.82 }));
  addBox(root, crateX, 0.08, crateZ, 0.66, 0.36, 0.22, new THREE.MeshStandardMaterial({ color: "#dcdad3", roughness: 0.52 }));
  addBox(root, crateX, 0.43, crateZ, 0.68, 0.025, 0.24, new THREE.MeshStandardMaterial({ color: "#c2c0b8", roughness: 0.55 }), { cast: false });

  const exitTex = makeSignTexture(128, 48, (g, w, h) => {
    g.fillStyle = "#19a857"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#9effc6"; g.lineWidth = 3; g.strokeRect(3, 3, w - 6, h - 6);
    g.fillStyle = "#ffffff"; g.font = "700 28px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("EXIT", w * 0.5, h * 0.5 + 1);
  });
  const exitBlade = new THREE.Mesh(
    new THREE.BoxGeometry(0.035, 0.22, 0.46),
    new THREE.MeshStandardMaterial({ color: "#28d474", emissive: "#1bb85f", emissiveIntensity: 1.1, transparent: true, opacity: 0.92 }),
  );
  exitBlade.position.set(exitDoorX, 3.04, exitDoorZ + 0.28);
  root.add(exitBlade);
  addSignPlane(root, 0.44, 0.20, exitTex, exitDoorX + 0.02, 3.04, exitDoorZ + 0.28, Math.PI * 0.5, true);
  addSignPlane(root, 0.44, 0.20, exitTex, exitDoorX - 0.02, 3.04, exitDoorZ + 0.28, -Math.PI * 0.5, true);

  const faceScanTex = makeSignTexture(96, 160, (g, w, h) => {
    g.fillStyle = "#0e2240"; g.fillRect(0, 0, w, h);
    const sg = g.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, "#3596ff"); sg.addColorStop(1, "#1e68cc");
    g.fillStyle = sg; g.fillRect(8, 12, w - 16, h - 42);
    g.strokeStyle = "rgba(255,255,255,0.65)"; g.lineWidth = 3;
    g.beginPath(); g.arc(w * 0.5, h * 0.44, 22, 0, Math.PI * 2); g.stroke();
    g.fillStyle = "#8bc8ff"; g.fillRect(24, h - 22, w - 48, 8);
  });
  const fsX = exitDoorX + 1.04;
  const fsZ = exitDoorZ + 0.04;
  addBox(root, fsX, 1.24, fsZ, 0.16, 0.36, 0.055, new THREE.MeshStandardMaterial({ color: "#4e5359", roughness: 0.35, metalness: 0.55 }), { cast: false });
  addSignPlane(root, 0.125, 0.26, faceScanTex, fsX, 1.44, fsZ + 0.032, 0, true);

  // Solid West Reception accent wall (wx = 4.71, wz = -10.67..-5.58) with vertical fluted bronze-brown wood slats
  addWallSeg(root, lxElevDoor, lzShaftW, px(667), lzShaftW, WALL_H, 0.2, cm.wallSoft, { colliders });
  const recAccentCoreMat = new THREE.MeshStandardMaterial({ color: "#5c4a39", roughness: 0.72, metalness: 0.04 });
  const recAccentSlatMat = new THREE.MeshStandardMaterial({ color: "#735d47", roughness: 0.62, metalness: 0.04 });
  const recMetalDividerMat = new THREE.MeshStandardMaterial({ color: "#c9b89d", roughness: 0.26, metalness: 0.85 });
  const accentZ = lzShaftW - 0.11;
  const accentX0 = lxElevDoor + 0.14;
  const accentX1 = px(662);
  const accentW = accentX1 - accentX0;
  const accentCX = (accentX0 + accentX1) * 0.5;
  addBox(root, accentCX, 0.02, accentZ, accentW, WALL_H - 0.04, 0.05, recAccentCoreMat, { cast: false });
  const wallSlatCount = 44;
  const wallSlatGeo = new THREE.BoxGeometry(0.052, WALL_H - 0.06, 0.036);
  const wallSlats = new THREE.InstancedMesh(wallSlatGeo, recAccentSlatMat, wallSlatCount);
  wallSlats.receiveShadow = true;
  const wsDummy = new THREE.Object3D();
  for (let i = 0; i < wallSlatCount; i++) {
    wsDummy.position.set(accentX0 + 0.06 + (i / (wallSlatCount - 1)) * (accentW - 0.12), WALL_H * 0.5, accentZ - 0.035);
    wsDummy.updateMatrix();
    wallSlats.setMatrixAt(i, wsDummy.matrix);
  }
  wallSlats.instanceMatrix.needsUpdate = true;
  wallSlats.computeBoundingSphere();
  root.add(wallSlats);
  for (const frac of [0.24, 0.50, 0.76]) {
    addBox(root, accentX0 + accentW * frac, 0.02, accentZ - 0.052, 0.025, WALL_H - 0.06, 0.015, recMetalDividerMat, { cast: false });
  }

  // ── Reception Area — Shortened to align flush with Conference Room North wall (cfZ0 = pz(292)) ──
  const [recDeskX] = invF2(7.28, -7.25);
  const recDeskZ = pz(292) + 0.94; // Corridor end aligns flush with cfZ0 = pz(292) (-6.06)

  // Build curved reception desk in local space (front = +Z) then rotate -PI/2 so front faces -X (elevators)
  const recGroup = new THREE.Group();
  recGroup.position.set(recDeskX, 0.02, recDeskZ);
  recGroup.rotation.y = -Math.PI * 0.5;

  const makeRoundedPlanShape = (w, d, r) => {
    const s = new THREE.Shape();
    const hw = w * 0.5;
    const hd = d * 0.5;
    const rad = Math.min(r, hw, hd);
    s.moveTo(-hw + rad, -hd);
    s.lineTo(hw - rad, -hd);
    s.quadraticCurveTo(hw, -hd, hw, -hd + rad);
    s.lineTo(hw, hd - rad);
    s.quadraticCurveTo(hw, hd, hw - rad, hd);
    s.lineTo(-hw + rad, hd);
    s.quadraticCurveTo(-hw, hd, -hw, hd - rad);
    s.lineTo(-hw, -hd + rad);
    s.quadraticCurveTo(-hw, -hd, -hw + rad, -hd);
    return s;
  };

  // Procedural mottled warm taupe-brown veined marble countertop matching the actual reception photo
  const recMarbleTex = makeSignTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#b79c88";
    g.fillRect(0, 0, w, h);
    for (let p = 0; p < 16; p++) {
      g.fillStyle = p % 2 ? "rgba(232,216,202,0.22)" : "rgba(112,84,64,0.20)";
      g.beginPath();
      g.ellipse((p * 53) % w, (p * 41) % h, 38 + (p % 3) * 14, 18 + (p % 4) * 6, (p * 0.5) % Math.PI, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = "rgba(74,52,38,0.34)";
    g.lineWidth = 2.2;
    for (let k = 0; k < 8; k++) {
      g.beginPath();
      let vx = (k * 35) % w;
      g.moveTo(vx, 0);
      for (let st = 1; st <= 6; st++) {
        vx += Math.sin(k * 1.9 + st * 1.3) * 26;
        g.lineTo(vx, (st / 6) * h);
      }
      g.stroke();
    }
    g.strokeStyle = "rgba(246,238,228,0.28)";
    g.lineWidth = 1.4;
    for (let k = 0; k < 6; k++) {
      g.beginPath();
      let vx = ((k * 47) + 14) % w;
      g.moveTo(vx, 0);
      for (let st = 1; st <= 6; st++) {
        vx += Math.cos(k * 1.4 + st * 1.5) * 22;
        g.lineTo(vx, (st / 6) * h);
      }
      g.stroke();
    }
  });
  const recWoodDark = new THREE.MeshStandardMaterial({ color: "#584636", roughness: 0.68, metalness: 0.04 });
  const recWoodWarm = new THREE.MeshStandardMaterial({ color: "#725c46", roughness: 0.58, metalness: 0.05 });
  const recMarbleMat = new THREE.MeshStandardMaterial({ map: recMarbleTex, roughness: 0.22, metalness: 0.06 });
  const recBrassTrim = new THREE.MeshStandardMaterial({ color: "#b89050", roughness: 0.26, metalness: 0.82 });

  // Recessed bronze toe-kick plinth & warm under-counter LED glow strip (shortened to 1.88 m local span)
  const plinthGeo = new THREE.ExtrudeGeometry(makeRoundedPlanShape(1.64, 0.64, 0.24), { depth: 0.09, bevelEnabled: false });
  plinthGeo.rotateX(-Math.PI * 0.5);
  const plinthMesh = new THREE.Mesh(plinthGeo, recWoodDark);
  plinthMesh.position.y = 0;
  plinthMesh.castShadow = true;
  plinthMesh.receiveShadow = true;
  recGroup.add(plinthMesh);

  addBox(recGroup, 0, 0.088, 0.335, 1.32, 0.02, 0.028, cm.warmLed, { cast: false });

  // Main curved desk core body
  const bodyGeo = new THREE.ExtrudeGeometry(makeRoundedPlanShape(1.78, 0.74, 0.28), {
    depth: 0.89,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  bodyGeo.rotateX(-Math.PI * 0.5);
  const bodyMesh = new THREE.Mesh(bodyGeo, recWoodDark);
  bodyMesh.position.y = 0.09;
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  recGroup.add(bodyMesh);

  // Tactile vertical fluted timber slats across the straight front face & curved corner arcs
  const slatGeo = new THREE.BoxGeometry(0.045, 0.86, 0.036);
  const slatCount = 17;
  const frontSlats = new THREE.InstancedMesh(slatGeo, recWoodWarm, slatCount);
  frontSlats.castShadow = true;
  frontSlats.receiveShadow = true;
  const slatDummy = new THREE.Object3D();
  for (let i = 0; i < slatCount; i++) {
    const t = i / (slatCount - 1);
    const sx = -0.60 + t * 1.20;
    slatDummy.position.set(sx, 0.53, 0.382);
    slatDummy.rotation.set(0, 0, 0);
    slatDummy.updateMatrix();
    frontSlats.setMatrixAt(i, slatDummy.matrix);
  }
  frontSlats.instanceMatrix.needsUpdate = true;
  frontSlats.computeBoundingSphere();
  recGroup.add(frontSlats);

  for (const side of [-1, 1]) {
    for (let j = 1; j <= 5; j++) {
      const ang = (j / 5) * (Math.PI * 0.5);
      const sx = side * (0.61 + Math.sin(ang) * 0.295);
      const sz = 0.085 + Math.cos(ang) * 0.295;
      const rib = new THREE.Mesh(slatGeo, recWoodWarm);
      rib.position.set(sx, 0.53, sz);
      rib.rotation.y = side * ang;
      recGroup.add(rib);
    }
  }

  // Beveled warm mottled brown-taupe marble main desktop overhang (1.88 local span flush with cfZ0)
  const topGeo = new THREE.ExtrudeGeometry(makeRoundedPlanShape(1.88, 0.84, 0.31), {
    depth: 0.068,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  topGeo.rotateX(-Math.PI * 0.5);
  const topMesh = new THREE.Mesh(topGeo, recMarbleMat);
  topMesh.position.y = 0.985;
  topMesh.castShadow = true;
  topMesh.receiveShadow = true;
  recGroup.add(topMesh);

  // Subtle raised marble transaction ledge with recessed bronze reveal facing elevators
  addBox(recGroup, 0, 1.055, 0.27, 1.22, 0.065, 0.19, recBrassTrim);
  const ledgeGeo = new THREE.ExtrudeGeometry(makeRoundedPlanShape(1.30, 0.26, 0.07), {
    depth: 0.045,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  ledgeGeo.rotateX(-Math.PI * 0.5);
  const ledgeMesh = new THREE.Mesh(ledgeGeo, recMarbleMat);
  ledgeMesh.position.set(0, 1.12, 0.27);
  ledgeMesh.castShadow = true;
  ledgeMesh.receiveShadow = true;
  recGroup.add(ledgeMesh);

  // Front charcoal & brass "RECEPTION" sign plate facing straight toward the elevator doors
  const recSignTex = makeSignTexture(384, 88, (g, w, h) => {
    g.fillStyle = "#1c1916";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#b89050";
    g.lineWidth = 4;
    g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = "#f2e4cb";
    g.font = "700 36px sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("RECEPTION", w * 0.5, h * 0.5 + 2);
  });
  addBox(recGroup, 0, 0.48, 0.402, 1.02, 0.28, 0.025, cm.blackSteel, { cast: false });
  addSignPlane(recGroup, 0.96, 0.24, recSignTex, 0, 0.62, 0.418, 0, true);

  // Receptionist workstation props (security monitor, keyboard, brass bell, bud vase, sign-in pad)
  const monStandMat = new THREE.MeshStandardMaterial({ color: "#2d323a", roughness: 0.35, metalness: 0.7 });
  const secScrTex = makeSignTexture(128, 80, (g, w, h) => {
    g.fillStyle = "#0e1d2e"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#4fa4e8"; g.lineWidth = 2;
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 2; c++) {
        g.fillStyle = (r + c) % 2 ? "#1f4264" : "#18334e";
        g.fillRect(6 + c * 60, 6 + r * 36, 54, 30);
        g.strokeRect(6 + c * 60, 6 + r * 36, 54, 30);
      }
    }
  });
  const monScrMat = new THREE.MeshStandardMaterial({ map: secScrTex, emissiveMap: secScrTex, emissive: "#5ba8eb", emissiveIntensity: 0.55, roughness: 0.2 });
  addBox(recGroup, -0.26, 1.055, -0.02, 0.14, 0.02, 0.12, monStandMat, { cast: false });
  addBox(recGroup, -0.26, 1.075, 0.01, 0.04, 0.17, 0.032, monStandMat, { cast: false });
  addBox(recGroup, -0.26, 1.18, -0.01, 0.44, 0.28, 0.026, cm.blackSteel);
  addBox(recGroup, -0.26, 1.20, -0.024, 0.40, 0.24, 0.008, monScrMat, { cast: false });
  addBox(recGroup, -0.26, 1.056, -0.20, 0.48, 0.008, 0.22, new THREE.MeshStandardMaterial({ color: "#2c3038", roughness: 0.92 }), { cast: false });
  addBox(recGroup, -0.26, 1.064, -0.19, 0.30, 0.014, 0.10, new THREE.MeshStandardMaterial({ color: "#d7dbe0", roughness: 0.45 }), { cast: false });
  // Brass bell & ceramic bud vase & angled sign-in pad
  const bellBase = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.064, 0.02, 16), cm.blackSteel);
  bellBase.position.set(0.44, 1.186, 0.27);
  recGroup.add(bellBase);
  const bellDome = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), recBrassTrim);
  bellDome.position.set(0.44, 1.195, 0.27);
  recGroup.add(bellDome);
  const bellBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.016, 10), recBrassTrim);
  bellBtn.position.set(0.44, 1.252, 0.27);
  recGroup.add(bellBtn);
  const vase = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.056, 0.18, 12), new THREE.MeshStandardMaterial({ color: "#f6f5f0", roughness: 0.24 }));
  vase.position.set(-0.48, 1.26, 0.27);
  recGroup.add(vase);
  const sprigMat = new THREE.MeshStandardMaterial({ color: "#4c8f58", roughness: 0.78 });
  for (const [ox, oz, oy] of [[0, 0, 0.42], [0.032, 0.022, 0.39], [-0.032, -0.018, 0.40]]) {
    const sprig = new THREE.Mesh(new THREE.DodecahedronGeometry(0.04, 0), sprigMat);
    sprig.position.set(-0.48 + ox, 1.0 + oy, 0.27 + oz);
    recGroup.add(sprig);
  }
  const padStand = addBox(recGroup, 0.18, 1.186, 0.26, 0.22, 0.02, 0.16, new THREE.MeshStandardMaterial({ color: "#22262d", roughness: 0.35 }), { cast: false });
  padStand.rotation.x = 0.22;

  // Receptionist in crisp white dress shirt facing elevator doors (+Z local -> -X world)
  addOfficeChair(recGroup, -0.32, -0.74, "#22252b", 0);
  addPerson(recGroup, 0.14, -0.66, "#ebeef2", 0, { hairColor: "#1f1a18", pantsColor: "#1e2024" });
  root.add(recGroup);

  // Subtle recessed LED ceiling downlights in Reception Lobby (inside roofCapGroup so Orbit cutaway stays clean!)
  const recCeilY = WALL_H - 0.06;
  for (const [wxL, wzL] of [
    [6.0, -9.4], [8.5, -9.4], [6.0, -7.2], [8.5, -7.2], [6.8, -6.1],
  ]) {
    const [lx, lz] = invF2(wxL, wzL);
    const dl = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.02, 10), cm.warmLed);
    dl.position.set(lx, recCeilY - 0.01, lz);
    roofCapGroup.add(dl);
  }

  colliders.push({ x: recDeskX, z: recDeskZ, hw: 0.48, hd: 0.98 });
  colliders.push({ x: crateX, z: crateZ, hw: 0.42, hd: 0.18 });
  interactives.push({
    floor: 2, x: recDeskX - 0.85, z: recDeskZ,
    label: "2-р давхрын хүлээн авахад мэндлэх",
    message: "TechPack Group · Тавтай морил! Чигээрээ хувцас солих өрөө, баруун тийш нээлттэй оффис, хурлын өрөө, гал тогоо.",
    soundKind: "chime",
  });

  // ── 3-bay dark-bronze glass lobby divider with frosted "TechPack MCS SOFTWARE GROUP" band ──
  // Leaves wide corridor opening on East side (wx = 7.55..9.81) connecting Lift Lobby straight into Dressing Room, Tea Room & Open Office!
  const divBronzeMat = new THREE.MeshStandardMaterial({ color: "#332820", roughness: 0.34, metalness: 0.72 });
  const divGlassMat = new THREE.MeshPhysicalMaterial({
    color: "#eef4f0",
    transparent: true,
    opacity: 0.16,
    roughness: 0.06,
    metalness: 0.06,
    depthWrite: false,
  });
  const tpFrostTex = makeLogoBannerTexture(
    512,
    256,
    (g, w, h) => {
      g.fillStyle = "rgba(222,225,222,0.78)";
      g.fillRect(0, 0, w, h);
      g.fillStyle = "rgba(255,255,255,0.18)";
      g.fillRect(0, 0, w, 4);
      g.fillRect(0, h - 4, w, 4);
    },
    [{ url: "/assets/logos/techpack.png", cx: 256, cy: 128, maxW: 360, maxH: 120, monochromeTint: "#2e3338", alpha: 0.90 }],
  );
  const tpFrostMat = new THREE.MeshStandardMaterial({
    map: tpFrostTex,
    transparent: true,
    opacity: 0.90,
    roughness: 0.50,
    metalness: 0.04,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const divX = px(666);
  const divH = WALL_H * 0.85;
  const [, divZStart] = invF2(7.55, -5.58);
  const divZEnd = lzShaftW;
  const divSpan = divZEnd - divZStart;
  addBox(root, divX, 0.02, (divZStart + divZEnd) * 0.5, 0.032, divH - 0.1, divSpan, divGlassMat, { cast: false });
  addBox(root, divX, divH - 0.04, (divZStart + divZEnd) * 0.5, 0.068, 0.07, divSpan, divBronzeMat, { cast: false });
  addBox(root, divX, 0.02, (divZStart + divZEnd) * 0.5, 0.068, 0.055, divSpan, divBronzeMat, { cast: false });
  // 3 glazed bays matching 2nd-floor reception reference photo (left clear glass door + 2 dark-bronze framed panels)
  for (const frac of [0, 1 / 3, 2 / 3, 1]) {
    addBox(root, divX, 0.02, divZStart + divSpan * frac, 0.068, divH, 0.058, divBronzeMat, { cast: false });
  }
  for (let b = 0; b < 3; b++) {
    const bw = divSpan / 3 - 0.03;
    const bcz = divZStart + (b + 0.5) * (divSpan / 3);
    const band = new THREE.Mesh(new THREE.PlaneGeometry(bw, 0.86), tpFrostMat);
    band.position.set(divX + 0.022, 1.54, bcz);
    band.rotation.y = Math.PI * 0.5;
    root.add(band);
  }
  colliders.push({ x: divX, z: (divZStart + divZEnd) * 0.5, hw: 0.10, hd: divSpan * 0.5 });

  // ── Dressing Room (666..746, 103..215) with greige door & coat-hanger icon signage ──
  addWallSeg(root, px(666), pz(103), px(666), pz(132), WALL_H, 0.16, cm.wallSoft);
  addWallSeg(root, px(666), pz(190), px(666), pz(215), WALL_H, 0.16, cm.wallSoft);
  addWallSeg(root, px(666), pz(215), px(746), pz(215), WALL_H, 0.16, cm.wallSoft, { colliders });
  addWallSeg(root, px(746), pz(103), px(746), pz(215), WALL_H, 0.16, cm.wallSoft, { colliders });
  // Muted greige-taupe door panel + black lever handle + crisp hanger icon + "DRESSING ROOM" text facing West
  const drDoorTex = makeSignTexture(256, 384, (g, w, h) => {
    g.fillStyle = "#b8b0a1";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#22201d";
    g.lineWidth = 6;
    g.lineCap = "round";
    g.lineJoin = "round";
    // Crisp coat hanger silhouette
    const hx = w * 0.5;
    g.beginPath();
    g.arc(hx, 82, 14, Math.PI, Math.PI * 0.15, false);
    g.lineTo(hx, 106);
    g.moveTo(hx, 106); g.lineTo(hx - 48, 138); g.lineTo(hx + 48, 138); g.closePath();
    g.stroke();
    // Vertical door label
    g.fillStyle = "#1c1a17";
    g.font = "700 28px sans-serif";
    g.textAlign = "center";
    g.fillText("DRESSING", hx, 186);
    g.fillText("ROOM", hx, 218);
  });
  const drWallZ = pz(202.5);
  const drW = (215 - 190) * K2 * S;
  addBox(root, px(662.2), 0.02, drWallZ, 0.05, 2.24, drW - 0.04, new THREE.MeshStandardMaterial({ color: "#b8b0a1", roughness: 0.62 }), { cast: false });
  addBox(root, px(661.2), 0.02, pz(214.5), 0.06, 2.26, 0.04, cm.blackSteel, { cast: false });
  addBox(root, px(661.2), 0.02, pz(190.5), 0.06, 2.26, 0.04, cm.blackSteel, { cast: false });
  addBox(root, px(661.2), 2.24, drWallZ, 0.06, 0.04, drW + 0.02, cm.blackSteel, { cast: false });
  addBox(root, px(660.2), 1.04, pz(194), 0.06, 0.03, 0.11, cm.blackSteel, { cast: false });
  addSignPlane(root, drW - 0.08, 1.04, drDoorTex, px(660.8), 1.62, drWallZ, -Math.PI * 0.5);

  // ── Kitchen / Tea Room (746..1022, 103..215) — faithful to reference photo ──
  {
    const teaX0 = px(746); // -1.308 m (west wall inner face ~ -1.228 m)
    const teaX1 = px(1022); // +7.325 m (east wall bordering Meeting Room 1)
    const teaZ0 = pz(103); // -11.968 m (north back wall inner face ~ -11.848 m)
    const teaZ1 = pz(215); // -8.465 m (south glass partition wall)
    const partH = WALL_H * 0.85; // Aligns cleanly with adjacent Meeting Room 1 glazing height

    // Dedicated Tea Room PBR material palette matching the photo
    const trBronzeMat = new THREE.MeshStandardMaterial({ color: "#332820", roughness: 0.34, metalness: 0.72 });
    const trGlassMat = new THREE.MeshPhysicalMaterial({
      color: "#eef4f0",
      transparent: true,
      opacity: 0.16,
      roughness: 0.06,
      metalness: 0.06,
      depthWrite: false,
    });
    const trCabGlossMat = new THREE.MeshStandardMaterial({ color: "#c4b2a1", roughness: 0.28, metalness: 0.04 });
    const trCabDarkEdge = new THREE.MeshStandardMaterial({ color: "#9e8c7c", roughness: 0.48, metalness: 0.04 });
    const trToeKickMat = new THREE.MeshStandardMaterial({ color: "#3a322b", roughness: 0.65, metalness: 0.2 });
    const trCounterMat = new THREE.MeshStandardMaterial({ color: "#c8a378", roughness: 0.46, metalness: 0.02 });
    const trBlackMatte = new THREE.MeshStandardMaterial({ color: "#212123", roughness: 0.30, metalness: 0.12 });
    const trSteelDark = new THREE.MeshStandardMaterial({ color: "#4e5256", roughness: 0.28, metalness: 0.62 });
    const trChromeMat = new THREE.MeshStandardMaterial({ color: "#d5dade", roughness: 0.18, metalness: 0.88 });
    const trShellBlush = new THREE.MeshStandardMaterial({ color: "#bf8f7a", roughness: 0.50, metalness: 0.02 });
    const trFeltGrey = new THREE.MeshStandardMaterial({ color: "#bcb8b2", roughness: 0.90, metalness: 0.0, side: THREE.DoubleSide });
    const trFeltRib = new THREE.MeshStandardMaterial({ color: "#aba6a0", roughness: 0.92, metalness: 0.0 });
    const trVentDark = new THREE.MeshStandardMaterial({ color: "#5e5b56", roughness: 0.88, metalness: 0.0 });
    const trWhiteMat = new THREE.MeshStandardMaterial({ color: "#efece6", roughness: 0.42, metalness: 0.04 });
    const trColIvory = new THREE.MeshStandardMaterial({ color: "#e5e0d5", roughness: 0.78, metalness: 0.0 });

    // Procedural vertical fluted warm-oak wall slat texture (back north wall)
    const flutedTex = makeSignTexture(
      256,
      256,
      (g, w, h) => {
        const slats = 16;
        const sw = w / slats;
        for (let i = 0; i < slats; i++) {
          const x = i * sw;
          const grad = g.createLinearGradient(x, 0, x + sw, 0);
          grad.addColorStop(0.0, "#9b8463");
          grad.addColorStop(0.28, "#cbb48f");
          grad.addColorStop(0.68, "#c1a983");
          grad.addColorStop(1.0, "#8f7858");
          g.fillStyle = grad;
          g.fillRect(x, 0, sw, h);
        }
      },
      { repeat: true },
    );
    flutedTex.repeat.set(9, 1);
    const trFlutedMat = new THREE.MeshStandardMaterial({ map: flutedTex, roughness: 0.68, metalness: 0.02 });

    // Procedural horizontal warm oak plank backsplash texture (west cabinetry wall)
    const plankTex = makeSignTexture(
      256,
      256,
      (g, w, h) => {
        const rows = 8;
        const rh = h / rows;
        const tones = ["#b89670", "#ab8762", "#c3a27c", "#b08e68"];
        for (let r = 0; r < rows; r++) {
          g.fillStyle = tones[(r * 3 + 1) % tones.length];
          g.fillRect(0, r * rh, w, rh);
          g.fillStyle = "rgba(65,45,25,0.22)";
          g.fillRect(0, (r + 1) * rh - 2, w, 2);
        }
      },
      { repeat: true },
    );
    plankTex.repeat.set(2, 2);
    const trBacksplashMat = new THREE.MeshStandardMaterial({ map: plankTex, roughness: 0.62, metalness: 0.02 });

    // Helper: 3-tier dark-bronze steel framed glass bay
    const addTieredGlassBay = (xA, xB, z) => {
      const len = Math.abs(xB - xA);
      const midX = (xA + xB) * 0.5;
      const pane = new THREE.Mesh(new THREE.BoxGeometry(len - 0.02, partH - 0.08, 0.032), trGlassMat);
      pane.position.set(midX, partH * 0.5, z);
      root.add(pane);
      // Top & bottom perimeter rails + 2 crisp horizontal tier muntins (3 equal vertical panes)
      for (const ry of [0.028, partH / 3, (partH * 2) / 3, partH - 0.032]) {
        addBox(root, midX, ry - 0.022, z, len, 0.044, 0.072, trBronzeMat, { cast: false });
      }
      // Vertical end mullions
      addBox(root, xA, 0, z, 0.048, partH, 0.078, trBronzeMat, { cast: false });
      addBox(root, xB, 0, z, 0.048, partH, 0.078, trBronzeMat, { cast: false });
    };

    // South Front Glass Facade: 1 narrow left bay + inward-pivoting glass door + 5 equal right bays
    const doorX0 = px(775); // -0.399 m
    const doorX1 = px(812); // +0.758 m (1.16 m wide doorway)
    addTieredGlassBay(teaX0, doorX0, teaZ1);
    const bayCount = 5;
    for (let i = 0; i < bayCount; i++) {
      const bx0 = doorX1 + ((teaX1 - doorX1) * i) / bayCount;
      const bx1 = doorX1 + ((teaX1 - doorX1) * (i + 1)) / bayCount;
      addTieredGlassBay(bx0, bx1, teaZ1);
    }
    // Top lintel rail spanning across the doorway header
    addBox(root, (doorX0 + doorX1) * 0.5, partH - 0.06, teaZ1, doorX1 - doorX0, 0.06, 0.078, trBronzeMat, { cast: false });
    // Metal floor pivot hinge plate
    addBox(root, doorX0 + 0.08, 0.015, teaZ1, 0.14, 0.022, 0.22, trChromeMat, { cast: false });

    // Frameless glass pivot door leaf swung gently inward (~44° into the room) with tall double bronze tubular handles
    const doorW = doorX1 - doorX0 - 0.06;
    const doorPivot = new THREE.Group();
    doorPivot.position.set(doorX0 + 0.03, 0.02, teaZ1);
    doorPivot.rotation.y = 0.76; // Rotates +X inward toward -Z (North)
    const leafPane = new THREE.Mesh(new THREE.BoxGeometry(doorW, partH - 0.1, 0.028), trGlassMat);
    leafPane.position.set(doorW * 0.5, (partH - 0.1) * 0.5, 0);
    doorPivot.add(leafPane);
    // Top & bottom corner patch fittings
    addBox(doorPivot, 0.09, 0.0, 0, 0.18, 0.065, 0.055, trChromeMat, { cast: false });
    addBox(doorPivot, 0.09, partH - 0.165, 0, 0.18, 0.065, 0.055, trChromeMat, { cast: false });
    // Tall dark-bronze vertical tubular pull handles on both sides
    for (const hz of [-0.058, 0.058]) {
      const pull = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.76, 10), trBronzeMat);
      pull.position.set(doorW - 0.14, 1.18, hz);
      doorPivot.add(pull);
      for (const py of [0.88, 1.48]) {
        const standoff = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.055, 8), trBronzeMat);
        standoff.rotation.x = Math.PI * 0.5;
        standoff.position.set(doorW - 0.14, py, hz * 0.5);
        doorPivot.add(standoff);
      }
    }
    root.add(doorPivot);
    // Colliders on south glass segments (leaving doorway completely walkable!)
    colliders.push({ x: (teaX0 + doorX0) * 0.5, z: teaZ1, hw: (doorX0 - teaX0) * 0.5, hd: 0.08 });
    colliders.push({ x: (doorX1 + teaX1) * 0.5, z: teaZ1, hw: (teaX1 - doorX1) * 0.5, hd: 0.08 });

    // East wall frosted olive-champagne privacy film band (tea-room side of existing Meeting Room 1 glass wall)
    const privacyBandMat = new THREE.MeshStandardMaterial({
      color: "#c4b678",
      roughness: 0.58,
      metalness: 0.05,
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
    });
    const privBand = new THREE.Mesh(
      new THREE.PlaneGeometry(teaZ1 - teaZ0 - 0.06, 1.06),
      privacyBandMat,
    );
    privBand.rotation.y = -Math.PI * 0.5;
    privBand.position.set(teaX1 - 0.04, 1.48, (teaZ0 + teaZ1) * 0.5);
    root.add(privBand);

    // North back wall: full-height vertical fluted warm-oak wood slat paneling
    const flutePanel = new THREE.Mesh(
      new THREE.PlaneGeometry(teaX1 - teaX0 - 0.08, partH),
      trFlutedMat,
    );
    flutePanel.position.set((teaX0 + teaX1) * 0.5, partH * 0.5, teaZ0 + 0.13);
    flutePanel.receiveShadow = true;
    root.add(flutePanel);

    // Low white ribbed radiators tucked along the fluted north wall + small white recycling bin
    const addRadiator = (rx, rw) => {
      addBox(root, rx, 0.14, teaZ0 + 0.18, rw, 0.58, 0.085, trWhiteMat);
      const ribs = Math.floor(rw / 0.09);
      for (let i = 0; i <= ribs; i++) {
        const kx = rx - rw * 0.46 + (i / Math.max(1, ribs)) * (rw * 0.92);
        addBox(root, kx, 0.16, teaZ0 + 0.226, 0.02, 0.54, 0.015, new THREE.MeshStandardMaterial({ color: "#d5d1c8", roughness: 0.6 }), { cast: false });
      }
    };
    addRadiator(1.74, 0.82); // Left of center column
    addRadiator(4.06, 1.08); // Right of center column (prominent in photo)
    addBox(root, 3.12, 0.02, teaZ0 + 0.34, 0.34, 0.46, 0.28, trWhiteMat); // Small white bin

    // ── West Kitchenette Cabinetry Wall (glossy greige cabinets, wood backsplash, sink, pendants & appliances) ──
    const cabX = teaX0 + 0.41; // Center of 0.66 m deep base cabinets (west face flush against -1.23 m wall)
    const cabZStart = teaZ1 - 0.22; // -8.685 m (just inside door)
    const cabZEnd = teaZ0 + 0.78; // -11.188 m (meets NW appliance wall cleanly)
    const cabLen = cabZStart - cabZEnd; // ~2.50 m
    const cabMidZ = (cabZStart + cabZEnd) * 0.5;

    // Dark recessed toe-kick + glossy greige base cabinet run + horizontal brushed-bronze bar pulls
    addBox(root, cabX - 0.04, 0.02, cabMidZ, 0.56, 0.09, cabLen, trToeKickMat, { cast: false });
    addBox(root, cabX, 0.11, cabMidZ, 0.64, 0.77, cabLen, trCabGlossMat);
    // Subtle door/drawer seam lines & long slim horizontal pulls
    for (let i = 0; i < 4; i++) {
      const sz = cabZEnd + ((i + 0.5) / 4) * cabLen;
      addBox(root, cabX + 0.324, 0.13, sz - cabLen / 8, 0.01, 0.73, 0.012, trCabDarkEdge, { cast: false });
      addBox(root, cabX + 0.335, 0.74, sz, 0.022, 0.016, 0.22, trBronzeMat, { cast: false });
      if (i === 1) {
        // Lower drawer pulls in center bay
        addBox(root, cabX + 0.335, 0.48, sz, 0.022, 0.016, 0.22, trBronzeMat, { cast: false });
        addBox(root, cabX + 0.335, 0.26, sz, 0.022, 0.016, 0.22, trBronzeMat, { cast: false });
      }
    }
    // Warm light-oak countertop
    addBox(root, cabX + 0.01, 0.88, cabMidZ, 0.68, 0.05, cabLen + 0.02, trCounterMat);

    // Warm horizontal wood-plank backsplash rising full height behind sink bay
    const splashMesh = new THREE.Mesh(new THREE.PlaneGeometry(cabLen, 2.22), trBacksplashMat);
    splashMesh.rotation.y = Math.PI * 0.5;
    splashMesh.position.set(teaX0 + 0.095, 2.02, cabMidZ);
    root.add(splashMesh);

    // Upper wall cabinets flanking the open center sink bay
    addBox(root, teaX0 + 0.27, 1.56, -9.05, 0.36, 1.50, 0.74, trCabGlossMat); // South upper bank
    addBox(root, teaX0 + 0.27, 1.56, -10.68, 0.36, 1.50, 0.96, trCabGlossMat); // North upper bank
    addBox(root, teaX0 + 0.455, 2.26, -9.05, 0.012, 0.012, 0.72, trCabDarkEdge, { cast: false });
    addBox(root, teaX0 + 0.455, 2.26, -10.68, 0.012, 0.012, 0.94, trCabDarkEdge, { cast: false });

    // Undermount matte-black sink + curved arched gooseneck faucet + twin hanging bronze tubular mini pendants
    const sinkZ = -9.82;
    addBox(root, cabX + 0.04, 0.931, sinkZ, 0.44, 0.018, 0.58, trBlackMatte, { cast: false });
    const faucetCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(cabX - 0.14, 0.93, sinkZ),
      new THREE.Vector3(cabX - 0.14, 1.24, sinkZ),
      new THREE.Vector3(cabX - 0.04, 1.32, sinkZ),
      new THREE.Vector3(cabX + 0.04, 1.22, sinkZ),
    ]);
    const faucetMesh = new THREE.Mesh(new THREE.TubeGeometry(faucetCurve, 14, 0.013, 8, false), trBronzeMat);
    root.add(faucetMesh);
    // Wall soap/paper dispenser + tiny dish soap bottle beside sink
    addBox(root, teaX0 + 0.14, 1.09, -9.48, 0.09, 0.20, 0.13, trWhiteMat, { cast: false });
    addBox(root, teaX0 + 0.18, 1.13, -9.48, 0.03, 0.07, 0.08, new THREE.MeshStandardMaterial({ color: "#3d62a8", roughness: 0.45 }), { cast: false });
    // Twin slender hanging dark-bronze tubular mini pendants over the sink bay (staggered heights like the photo)
    for (const [pzOff, tipY] of [[-0.14, 1.98], [0.12, 2.18]]) {
      const lx = cabX - 0.02;
      const lz = sinkZ + pzOff;
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, partH - tipY - 0.24, 6), trBronzeMat);
      cord.position.set(lx, tipY + 0.24 + (partH - tipY - 0.24) * 0.5, lz);
      root.add(cord);
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.24, 10), trBronzeMat);
      tube.position.set(lx, tipY + 0.12, lz);
      root.add(tube);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), cm.warmLed);
      dot.position.set(lx, tipY, lz);
      root.add(dot);
    }

    // Countertop appliances: white water dispenser (south end) + dark espresso coffee machine (north end)
    addBox(root, cabX + 0.02, 0.93, -8.98, 0.28, 0.38, 0.30, trWhiteMat);
    addBox(root, cabX + 0.165, 1.03, -8.98, 0.02, 0.14, 0.14, new THREE.MeshStandardMaterial({ color: "#68707a", roughness: 0.4 }), { cast: false });
    addBox(root, cabX + 0.02, 0.93, -10.60, 0.30, 0.34, 0.26, trBlackMatte);
    addBox(root, cabX + 0.175, 1.02, -10.60, 0.025, 0.12, 0.16, trSteelDark, { cast: false });
    // Ceramic mug pair next to coffee machine
    for (const mz of [-10.36, -10.26]) {
      const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.085, 10), trWhiteMat);
      mug.position.set(cabX + 0.08, 0.973, mz);
      root.add(mug);
    }

    // North-West Tall Built-In Oven/Microwave Tower + Sleek Dark Brushed-Steel Double-Door Fridge
    const ovenX = -0.10;
    const towerZ = teaZ0 + 0.46;
    addBox(root, ovenX, 0.02, towerZ, 0.72, 3.06, 0.66, trCabGlossMat);
    // Two stacked matte-black built-in ovens/microwaves facing +Z (south)
    addBox(root, ovenX, 0.92, towerZ + 0.335, 0.58, 0.54, 0.035, trBlackMatte, { cast: false });
    addBox(root, ovenX, 1.50, towerZ + 0.335, 0.58, 0.38, 0.035, trBlackMatte, { cast: false });
    addBox(root, ovenX, 1.38, towerZ + 0.36, 0.42, 0.02, 0.025, trChromeMat, { cast: false });
    addBox(root, ovenX, 1.80, towerZ + 0.36, 0.42, 0.02, 0.025, trChromeMat, { cast: false });

    const fridgeX = 0.72;
    addBox(root, fridgeX, 0.02, towerZ + 0.02, 0.80, 1.94, 0.70, trSteelDark);
    // Double-door split seam + slim vertical chrome handles
    addBox(root, fridgeX, 0.06, towerZ + 0.375, 0.015, 1.86, 0.015, trBlackMatte, { cast: false });
    addBox(root, fridgeX - 0.06, 0.96, towerZ + 0.39, 0.018, 0.46, 0.024, trChromeMat, { cast: false });
    addBox(root, fridgeX + 0.06, 0.96, towerZ + 0.39, 0.018, 0.46, 0.024, trChromeMat, { cast: false });
    // Matching greige overhead bridge cabinet above fridge
    addBox(root, fridgeX, 2.00, towerZ, 0.82, 1.08, 0.66, trCabGlossMat);

    // Colliders for kitchenette wall & NW appliance bay
    colliders.push({ x: cabX, z: cabMidZ, hw: 0.38, hd: cabLen * 0.5 });
    colliders.push({ x: 0.32, z: towerZ, hw: 0.84, hd: 0.38 });

    // Reusable composite helper: Dusty-blush molded shell barstool with chrome wire sled base
    const addTeaRoomBarstool = (bx, bz, rotY) => {
      const g = new THREE.Group();
      g.position.set(bx, 0.02, bz);
      g.rotation.y = rotY;
      // 2 floor wire runners + 4 slender angled chrome legs + front footrest crossbar
      for (const sx of [-0.19, 0.19]) {
        addBox(g, sx, 0.0, 0, 0.016, 0.016, 0.40, trChromeMat, { cast: false });
        for (const sz of [-0.17, 0.17]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.72, 6), trChromeMat);
          leg.position.set(sx * 0.92, 0.36, sz * 0.92);
          leg.rotation.x = sz > 0 ? -0.08 : 0.08;
          g.add(leg);
        }
      }
      addBox(g, 0, 0.27, 0.175, 0.36, 0.016, 0.016, trChromeMat, { cast: false });
      addBox(g, 0, 0.27, -0.175, 0.36, 0.016, 0.016, trChromeMat, { cast: false });
      // Sculpted dusty-blush seat pan & curved low wrap-around backrest
      const seatGeo = new THREE.CylinderGeometry(0.20, 0.18, 0.045, 16);
      const seat = new THREE.Mesh(seatGeo, trShellBlush);
      seat.scale.set(1.06, 1, 0.98);
      seat.position.set(0, 0.73, 0.01);
      seat.castShadow = true;
      g.add(seat);
      const backGeo = new THREE.CylinderGeometry(0.20, 0.20, 0.24, 14, 1, true, Math.PI * 0.58, Math.PI * 0.84);
      const backMat = trShellBlush.clone();
      backMat.side = THREE.DoubleSide;
      const back = new THREE.Mesh(backGeo, backMat);
      back.position.set(0, 0.86, 0.0);
      back.castShadow = true;
      g.add(back);
      root.add(g);
    };

    // Reusable composite helper: Round satin-black bistro high-top table w/ flared V-strut pedestal & disc base
    const addHighTopRoundTable = (tx, tz) => {
      const g = new THREE.Group();
      g.position.set(tx, 0.02, tz);
      // Heavy circular matte-black floor disc base
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.31, 0.026, 22), trBlackMatte);
      disc.position.y = 0.013;
      disc.receiveShadow = true;
      g.add(disc);
      // Flared 3-strut V-shaped sculptural pedestal rising smoothly to support tabletop
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.3;
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(Math.cos(a) * 0.03, 0.025, Math.sin(a) * 0.03),
          new THREE.Vector3(Math.cos(a) * 0.09, 0.52, Math.sin(a) * 0.09),
          new THREE.Vector3(Math.cos(a) * 0.19, 1.01, Math.sin(a) * 0.19),
        ]);
        const strut = new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.018, 8, false), trBlackMatte);
        strut.castShadow = true;
        g.add(strut);
      }
      // Round satin-black tabletop
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.034, 24), trBlackMatte);
      top.position.y = 1.035;
      top.castShadow = true;
      top.receiveShadow = true;
      g.add(top);
      root.add(g);
    };

    // Reusable composite helper: Oversized sculpted ribbed acoustic felt dome pendant with ventilation dimples
    const addAcousticDomePendant = (lx, lz, bottomY, scale = 1.0) => {
      const g = new THREE.Group();
      g.position.set(lx, bottomY, lz);
      g.scale.setScalar(scale);
      const profile = [
        new THREE.Vector2(0.06, 0.46),
        new THREE.Vector2(0.18, 0.45),
        new THREE.Vector2(0.28, 0.38),
        new THREE.Vector2(0.35, 0.24),
        new THREE.Vector2(0.43, 0.09),
        new THREE.Vector2(0.49, 0.02),
        new THREE.Vector2(0.51, 0.0),
      ];
      const dome = new THREE.Mesh(new THREE.LatheGeometry(profile, 28), trFeltGrey);
      dome.castShadow = true;
      g.add(dome);
      // 8 subtle raised vertical structural ribs hugging the dome exterior
      const ribCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.17, 0.445, 0),
        new THREE.Vector3(0.29, 0.37, 0),
        new THREE.Vector3(0.36, 0.24, 0),
        new THREE.Vector3(0.44, 0.09, 0),
        new THREE.Vector3(0.505, 0.015, 0),
      ]);
      const ribGeo = new THREE.TubeGeometry(ribCurve, 10, 0.012, 6, false);
      for (let i = 0; i < 8; i++) {
        const rib = new THREE.Mesh(ribGeo, trFeltRib);
        rib.rotation.y = (i / 8) * Math.PI * 2;
        g.add(rib);
      }
      // Two crisp rings of acoustic ventilation dimples around the lower flared skirt
      const dimpGeo = new THREE.CircleGeometry(0.022, 10);
      for (const [ry, rr, count] of [[0.145, 0.412, 16], [0.225, 0.370, 16]]) {
        for (let i = 0; i < count; i++) {
          const a = ((i + 0.5) / count) * Math.PI * 2;
          const d = new THREE.Mesh(dimpGeo, trVentDark);
          d.rotation.order = "YXZ";
          d.position.set(Math.cos(a) * rr, ry, Math.sin(a) * rr);
          d.rotation.set(-0.49, Math.PI * 0.5 - a, 0);
          g.add(d);
        }
      }
      // Bright warm diffuser bulb inside dome
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.10, 12, 8), cm.warmLed);
      bulb.position.y = 0.26;
      g.add(bulb);
      root.add(g);
      // Crisp white suspension cord rising to ceiling
      const cordTop = WALL_H;
      const cordBot = bottomY + 0.46 * scale;
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, Math.max(0.1, cordTop - cordBot), 6), trWhiteMat);
      cord.position.set(lx, cordBot + (cordTop - cordBot) * 0.5, lz);
      root.add(cord);
    };

    // ── Center Structural Column + Attached Rectangular Black High-Top Communal Table ──
    const colX = px(868); // +2.507 m
    const colZ = pz(122); // -11.374 m
    addBox(root, colX, 0.02, colZ, 0.65, WALL_H, 0.65, trColIvory);
    // Tiny light switch / socket plate on south face of column
    addBox(root, colX, 1.24, colZ + 0.33, 0.08, 0.12, 0.015, trBlackMatte, { cast: false });
    colliders.push({ x: colX, z: colZ, hw: 0.36, hd: 0.36 });

    // Rectangular black high-top table with iconic hollow black steel sled/box floor frame
    const ctW = 1.18;
    const ctD = 1.38;
    const ctZ = colZ + 0.325 + ctD * 0.5; // Flush against south face of column (~ -10.359 m)
    const ctG = new THREE.Group();
    ctG.position.set(colX, 0.02, ctZ);
    // Matte-black tabletop at y = 1.04 m
    addBox(ctG, 0, 1.02, 0, ctW, 0.042, ctD, trBlackMatte);
    // 4 slim vertical steel legs + bottom rectangular sled frame resting on the floor
    for (const sx of [-ctW * 0.46, ctW * 0.46]) {
      for (const sz of [-ctD * 0.46, ctD * 0.46]) {
        addBox(ctG, sx, 0, sz, 0.042, 1.02, 0.042, trBlackMatte);
      }
      addBox(ctG, sx, 0, 0, 0.042, 0.036, ctD * 0.92, trBlackMatte, { cast: false });
    }
    for (const sz of [-ctD * 0.46, ctD * 0.46]) {
      addBox(ctG, 0, 0, sz, ctW * 0.92, 0.036, 0.042, trBlackMatte, { cast: false });
    }
    root.add(ctG);
    // 4 dusty-blush chrome-wire barstools tucked around the communal table
    addTeaRoomBarstool(colX - 0.72, ctZ - 0.30, Math.PI * 0.5);
    addTeaRoomBarstool(colX - 0.72, ctZ + 0.30, Math.PI * 0.5);
    addTeaRoomBarstool(colX + 0.72, ctZ - 0.30, -Math.PI * 0.5);
    addTeaRoomBarstool(colX + 0.72, ctZ + 0.30, -Math.PI * 0.5);
    colliders.push({ x: colX, z: ctZ, hw: ctW * 0.5 + 0.14, hd: ctD * 0.5 + 0.08 });

    // ── Right-Side Café Seating: 3 staggered round black high-top bistro tables + 6 matching barstools ──
    const bistroCoords = [
      [6.06, -9.22], // Front-right near glass facade
      [5.48, -10.14], // Center-right
      [4.82, -11.06], // Back-right near fluted wall & radiator
    ];
    for (const [bx, bz] of bistroCoords) {
      addHighTopRoundTable(bx, bz);
      addTeaRoomBarstool(bx - 0.64, bz, Math.PI * 0.5);
      addTeaRoomBarstool(bx + 0.64, bz, -Math.PI * 0.5);
      colliders.push({ x: bx, z: bz, hw: 0.46, hd: 0.46 });
    }

    // 2 Iconic oversized sculpted ribbed acoustic felt dome pendants hanging above the bistro tables
    addAcousticDomePendant(5.68, -9.55, 2.22, 1.04);
    addAcousticDomePendant(4.76, -10.68, 2.30, 0.94);

    // Ceiling details (placed inside roofCapGroup so Orbit cutaway stays completely unobstructed!)
    const hvacY = WALL_H - 0.06;
    addBox(roofCapGroup, colX, hvacY, ctZ + 0.08, 0.86, 0.05, 0.86, trWhiteMat, { cast: false });
    addBox(roofCapGroup, colX, hvacY - 0.01, ctZ + 0.08, 0.46, 0.02, 0.46, new THREE.MeshStandardMaterial({ color: "#3d3c39", roughness: 0.8 }), { cast: false });
    for (const [lx, lz] of [[0.4, -9.4], [0.4, -10.7], [3.6, -9.4], [3.6, -10.8], [5.8, -9.8], [6.4, -11.0]]) {
      const dl = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.02, 10), cm.warmLed);
      dl.position.set(lx, hvacY - 0.01, lz);
      roofCapGroup.add(dl);
    }

    interactives.push({
      floor: 2, x: px(800), z: pz(172),
      label: "Цай, кофе чанах",
      message: "TechPack 2-р давхрын цайны өрөө · Шинэхэн кофе, нарлаг өндөр ширээ.",
      soundKind: "steam",
    });
  }

  // ── Shared Floor 2 Architectural Materials & Helpers (matching reference photos) ──
  const f2BronzeMat = new THREE.MeshStandardMaterial({ color: "#332820", roughness: 0.34, metalness: 0.72 });
  const f2GlassMat = new THREE.MeshPhysicalMaterial({
    color: "#eef4f0",
    transparent: true,
    opacity: 0.16,
    roughness: 0.06,
    metalness: 0.06,
    depthWrite: false,
  });
  const f2OliveFilmMat = new THREE.MeshStandardMaterial({
    color: "#c4b678",
    transparent: true,
    opacity: 0.72,
    roughness: 0.26,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const f2WhiteMat = new THREE.MeshStandardMaterial({ color: "#f3f1ec", roughness: 0.48 });
  const f2WireMat = new THREE.MeshStandardMaterial({ color: "#282a2e", roughness: 0.38, metalness: 0.65 });
  const f2OakTopMat = new THREE.MeshStandardMaterial({ color: "#cfa679", roughness: 0.56, metalness: 0.02 });
  const f2BeechMat = new THREE.MeshStandardMaterial({ color: "#cfa97e", roughness: 0.52 });
  const f2SmokedGlassMat = new THREE.MeshPhysicalMaterial({
    color: "#22262b",
    transparent: true,
    opacity: 0.56,
    roughness: 0.16,
    metalness: 0.08,
    depthWrite: false,
  });
  const f2LinearBodyMat = new THREE.MeshStandardMaterial({ color: "#857d70", roughness: 0.45, metalness: 0.15 });
  const f2FeltMat = new THREE.MeshStandardMaterial({ color: "#c2bbb3", roughness: 0.96, metalness: 0.0, side: THREE.DoubleSide });
  const f2FeltSeamMat = new THREE.MeshStandardMaterial({ color: "#989189", roughness: 0.92, metalness: 0.0 });
  const f2FeltDimpleMat = new THREE.MeshStandardMaterial({ color: "#a49d95", roughness: 0.98, metalness: 0.0 });
  const f2HandleMat = new THREE.MeshStandardMaterial({ color: "#524234", roughness: 0.38, metalness: 0.68 });
  const f2ChromeMat = new THREE.MeshStandardMaterial({ color: "#c8cdd2", roughness: 0.18, metalness: 0.88 });
  const f2PartH = WALL_H * 0.85;

  // 3-tier dark-bronze mullioned glass wall segment helper
  const addF2GlassSeg = (x0, z0, x1, z1, h = f2PartH, addCol = false) => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;
    const g = new THREE.Group();
    g.position.set((x0 + x1) * 0.5, 0.02, (z0 + z1) * 0.5);
    g.rotation.y = -Math.atan2(dz, dx);
    addBox(g, 0, 0, 0, len, h - 0.06, 0.032, f2GlassMat, { cast: false });
    for (const ry of [0, h / 3, (h * 2) / 3, h - 0.045]) {
      addBox(g, 0, ry, 0, len, ry === 0 || ry > h - 0.1 ? 0.048 : 0.028, 0.068, f2BronzeMat, { cast: false });
    }
    const bays = Math.max(1, Math.round(len / 1.15));
    for (let i = 0; i <= bays; i++) {
      const mx = -len * 0.5 + (i / bays) * len;
      addBox(g, mx, 0, 0, 0.034, h, 0.068, f2BronzeMat, { cast: false });
    }
    root.add(g);
    if (addCol) {
      if (Math.abs(dz) < 0.1 || Math.abs(dx) < 0.1) {
        colliders.push({ x: (x0 + x1) * 0.5, z: (z0 + z1) * 0.5, hw: Math.abs(dx) * 0.5 + 0.08, hd: Math.abs(dz) * 0.5 + 0.08 });
      }
    }
  };

  // Inward-pivoting frameless glass door with tall double bronze tubular pull handles
  const addF2PivotGlassDoor = (x, z, w, rotY = 0, swingAng = 0.55) => {
    const g = new THREE.Group();
    g.position.set(x, 0.02, z);
    g.rotation.y = rotY;
    // Fixed bronze header bar & floor pivot plate
    addBox(g, 0, f2PartH - 0.045, 0, w + 0.06, 0.048, 0.068, f2BronzeMat, { cast: false });
    addBox(g, -w * 0.44, 0, 0, 0.09, 0.015, 0.09, f2ChromeMat, { cast: false });
    // Swinging leaf
    const leaf = new THREE.Group();
    leaf.position.set(-w * 0.5, 0, 0);
    leaf.rotation.y = swingAng;
    addBox(leaf, w * 0.5, 0.02, 0, w - 0.04, f2PartH - 0.08, 0.024, f2GlassMat, { cast: false });
    addBox(leaf, 0.06, f2PartH - 0.11, 0, 0.12, 0.055, 0.045, f2ChromeMat, { cast: false });
    addBox(leaf, 0.06, 0.02, 0, 0.12, 0.05, 0.045, f2ChromeMat, { cast: false });
    const pullX = w - 0.16;
    for (const side of [-1, 1]) {
      addBox(leaf, pullX, 0.72, side * 0.052, 0.036, 0.94, 0.036, f2HandleMat, { cast: false });
      for (const py of [0.84, 1.54]) {
        addBox(leaf, pullX, py, side * 0.028, 0.022, 0.022, 0.042, f2HandleMat, { cast: false });
      }
    }
    g.add(leaf);
    root.add(g);
  };

  // Elongated double-lobe / pill-shaped sculpted grey felt acoustic pendant lamp (MR1, MR2, Conference Room)
  const addAcousticPillPendant = (x, z, y, scaleX = 1.0, rotY = 0) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = rotY;
    // Build twin flared half-bell canopy shape out of sleek sculpted panels
    const lobeGeo = new THREE.CylinderGeometry(0.28, 0.48, 0.42, 16, 1, true);
    lobeGeo.scale(1.12, 1, 0.92);
    for (const lx of [-0.26, 0.26]) {
      const lobe = new THREE.Mesh(lobeGeo, f2FeltMat);
      lobe.position.set(lx * scaleX, 0.21, 0);
      lobe.scale.x *= scaleX;
      g.add(lobe);
    }
    // Connecting central canopy bridge & vertical dark felt ribs
    addBox(g, 0, 0.39, 0, 0.62 * scaleX, 0.04, 0.50, f2FeltMat, { cast: false });
    for (const rx of [-0.52, 0, 0.52]) {
      addBox(g, rx * scaleX, 0.04, 0, 0.022, 0.38, 0.78, f2FeltSeamMat, { cast: false });
    }
    // Subtle recessed circular felt dimples on front & back flanks
    const dimpGeo = new THREE.CircleGeometry(0.036, 10);
    for (const side of [-1, 1]) {
      for (const dx of [-0.46, -0.26, -0.08, 0.12, 0.32, 0.48]) {
        for (const dy of [0.12, 0.24]) {
          const d = new THREE.Mesh(dimpGeo, f2FeltDimpleMat);
          d.position.set(dx * scaleX, dy, side * 0.39);
          d.rotation.order = "YXZ";
          d.rotation.set(side * -0.44, side > 0 ? 0 : Math.PI, 0);
          g.add(d);
        }
      }
    }
    // Warm recessed inner light diffuser glow
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.18 * scaleX, 0.58),
      new THREE.MeshStandardMaterial({ color: "#fff1d2", emissive: "#ffe4b5", emissiveIntensity: 1.05, side: THREE.DoubleSide }),
    );
    glow.rotation.x = Math.PI * 0.5;
    glow.position.y = 0.04;
    g.add(glow);
    // Twin slim steel suspension cables up to ceiling
    const cordH = Math.max(0.25, WALL_H - y - 0.42);
    for (const cxOff of [-0.30 * scaleX, 0.30 * scaleX]) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, cordH, 6), f2ChromeMat);
      cord.position.set(cxOff, 0.42 + cordH * 0.5, 0);
      g.add(cord);
    }
    root.add(g);
  };

  // Eames-style molded shell chair (beech dowel legs + thin black wire cross struts)
  const addEamesChair = (parent, x, z, shellColor, rotY = 0) => {
    const g = new THREE.Group();
    g.position.set(x, 0.02, z);
    g.rotation.y = rotY;
    const shellM = new THREE.MeshStandardMaterial({ color: shellColor, roughness: 0.42, metalness: 0.04 });
    // Angled beech wood dowel legs
    const legGeo = new THREE.CylinderGeometry(0.014, 0.011, 0.48, 8);
    for (const [lx, lz, rx, rz] of [
      [-0.16, -0.15, -0.16, -0.16],
      [0.16, -0.15, -0.16, 0.16],
      [-0.16, 0.15, 0.16, -0.16],
      [0.16, 0.15, 0.16, 0.16],
    ]) {
      const leg = new THREE.Mesh(legGeo, f2BeechMat);
      leg.position.set(lx, 0.23, lz);
      leg.rotation.set(rx, 0, rz);
      g.add(leg);
    }
    // Thin black wire cross struts
    for (const ang of [0.78, -0.78]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.36, 6), f2WireMat);
      strut.position.set(0, 0.25, 0);
      strut.rotation.set(0, ang, Math.PI * 0.5);
      g.add(strut);
    }
    // Molded rounded seat & sculpted slightly reclined backrest
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.055, 0.40), shellM);
    seat.position.set(0, 0.44, 0.01);
    seat.castShadow = true;
    g.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.36, 0.048), shellM);
    back.position.set(0, 0.63, -0.16);
    back.rotation.x = -0.18;
    back.castShadow = true;
    g.add(back);
    parent.add(g);
  };

  // Black ergonomic mesh swivel chair (5-star base, slim armrests, high backrest + headrest)
  // Scaled inversely to compensate for Floor 2's ~1.30x root XZ scaling so chair proportions match Floor 14
  const addMeshOfficeChair = (parent, x, z, rotY = 0) => {
    const g = new THREE.Group();
    g.position.set(x, 0.02, z);
    g.rotation.y = rotY;
    g.scale.set(0.77, 0.96, 0.77);
    const meshMat = new THREE.MeshStandardMaterial({ color: "#22252b", roughness: 0.78 });
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.40, 8), f2WireMat);
    stem.position.y = 0.22;
    g.add(stem);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.022, 0.028), f2WireMat);
      spoke.position.set(Math.cos(a) * 0.12, 0.045, Math.sin(a) * 0.12);
      spoke.rotation.y = -a;
      g.add(spoke);
    }
    addBox(g, 0, 0.42, 0, 0.46, 0.06, 0.44, meshMat);
    addBox(g, -0.24, 0.56, -0.02, 0.04, 0.03, 0.26, f2WireMat, { cast: false });
    addBox(g, 0.24, 0.56, -0.02, 0.04, 0.03, 0.26, f2WireMat, { cast: false });
    addBox(g, -0.24, 0.46, -0.04, 0.025, 0.10, 0.025, f2WireMat, { cast: false });
    addBox(g, 0.24, 0.46, -0.04, 0.025, 0.10, 0.025, f2WireMat, { cast: false });
    const back = addBox(g, 0, 0.48, -0.21, 0.42, 0.52, 0.045, meshMat);
    back.rotation.x = -0.08;
    addBox(g, 0, 1.02, -0.23, 0.26, 0.12, 0.045, meshMat, { cast: false });
    parent.add(g);
  };

  // Floor 2 authentic white round meeting table on crossed angled spider wire legs + props
  const addF2MeetingTable = (cxM, czM, chairs, { hasCantilever = false } = {}) => {
    const g = new THREE.Group();
    g.position.set(cxM, 0.02, czM);
    const r = 0.68;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.038, 28), f2WhiteMat);
    top.position.y = 0.72;
    top.castShadow = true;
    top.receiveShadow = true;
    g.add(top);
    // 4 crossed matte-grey steel spider/tripod legs
    const spiderMat = new THREE.MeshStandardMaterial({ color: "#686c70", roughness: 0.36, metalness: 0.62 });
    const legLen = 0.88;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, legLen, 8), spiderMat);
      leg.position.set(Math.cos(a) * 0.19, 0.36, Math.sin(a) * 0.19);
      leg.rotation.order = "YXZ";
      leg.rotation.set(0, -a, 0.48);
      g.add(leg);
    }
    // Tiny realistic tabletop props: tissue box + black pen/remote caddy
    addBox(g, 0.09, 0.74, -0.04, 0.19, 0.08, 0.11, new THREE.MeshStandardMaterial({ color: "#f0ece4", roughness: 0.7 }), { rotY: 0.22, cast: false });
    addBox(g, 0.09, 0.82, -0.04, 0.08, 0.03, 0.025, new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.9 }), { rotY: 0.22, cast: false });
    addBox(g, -0.08, 0.74, 0.03, 0.075, 0.10, 0.06, new THREE.MeshStandardMaterial({ color: "#1c1f24", roughness: 0.4 }), { cast: false });
    for (const [ca, col] of chairs) {
      addEamesChair(g, Math.cos(ca) * (r + 0.32), Math.sin(ca) * (r + 0.32), col, -ca - Math.PI * 0.5);
    }
    if (hasCantilever) {
      // Black cantilever guest chair tucked at right edge of MR2 (matching _1a310ee0.jpg)
      const cg = new THREE.Group();
      cg.position.set(0.92, 0, -0.34);
      cg.rotation.y = -Math.PI * 0.62;
      const cmMat = new THREE.MeshStandardMaterial({ color: "#26282e", roughness: 0.72 });
      addBox(cg, 0, 0.015, 0, 0.42, 0.022, 0.44, f2WireMat, { cast: false });
      addBox(cg, 0, 0.02, 0.19, 0.42, 0.42, 0.022, f2WireMat, { cast: false });
      addBox(cg, 0, 0.43, 0.01, 0.46, 0.06, 0.44, cmMat);
      addBox(cg, 0, 0.49, -0.18, 0.42, 0.54, 0.05, cmMat);
      g.add(cg);
    }
    root.add(g);
    colliders.push({ x: cxM, z: czM, hw: r + 0.12, hd: r + 0.12 });
  };

  // Floor 2 authentic light-oak desk run w/ splayed black A-frame legs, smoked glass dividers, dual monitors/laptops & ergonomic mesh chairs
  const addFloor2DeskRun = (x, z, w, d, seatsA, seatsB, { horizontal = true, rotY = 0 } = {}) => {
    const g = new THREE.Group();
    g.position.set(x, 0.02, z);
    g.rotation.y = rotY;
    const monM = new THREE.MeshStandardMaterial({ color: "#191c22", roughness: 0.28, metalness: 0.45 });
    const scrColors = ["#274c78", "#1d385c", "#325b88", "#20334d"];
    const scrTex = makeSignTexture(128, 80, (cg, cw, ch) => {
      cg.fillStyle = "#162030"; cg.fillRect(0, 0, cw, ch);
      cg.fillStyle = "#3a6ea5"; cg.fillRect(4, 4, cw - 8, 12);
      cg.fillStyle = "#6ca6df";
      for (let i = 0; i < 6; i++) cg.fillRect(10, 24 + i * 8, 36 + ((i * 19) % 58), 4);
    });
    const scrMat = new THREE.MeshStandardMaterial({ map: scrTex, emissiveMap: scrTex, emissive: "#5ba0e6", emissiveIntensity: 0.36, roughness: 0.2 });
    const laptopMat = new THREE.MeshStandardMaterial({ color: "#aeb4bc", roughness: 0.32, metalness: 0.65 });

    // Light oak plank tabletop
    addBox(g, 0, 0.72, 0, w, 0.042, d, f2OakTopMat);
    // Matte-black splayed A-frame steel legs at both ends (and center for long runs)
    const legPositions = horizontal
      ? (w > 3.8 ? [-w * 0.46, 0, w * 0.46] : [-w * 0.44, w * 0.44])
      : (d > 3.8 ? [-d * 0.46, 0, d * 0.46] : [-d * 0.44, d * 0.44]);
    const legGeo = new THREE.CylinderGeometry(0.015, 0.013, 0.74, 8);
    for (const lp of legPositions) {
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(legGeo, f2WireMat);
        if (horizontal) {
          leg.position.set(lp, 0.36, side * (d * 0.36));
          leg.rotation.x = side * 0.14;
          const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.018, 8), f2WireMat);
          foot.position.set(lp, 0.009, side * (d * 0.42));
          g.add(foot);
        } else {
          leg.position.set(side * (w * 0.36), 0.36, lp);
          leg.rotation.z = -side * 0.14;
          const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.018, 8), f2WireMat);
          foot.position.set(side * (w * 0.42), 0.009, lp);
          g.add(foot);
        }
        g.add(leg);
      }
    }
    // Dark smoked translucent center divider privacy glass & dual monitors/laptops + ergonomic mesh chairs
    const addDeskProps = (pxL, pzL, rotL, idx) => {
      const pg = new THREE.Group();
      pg.position.set(pxL, 0.76, pzL);
      pg.rotation.y = rotL;
      pg.scale.set(0.78, 0.95, 0.78);
      // Primary monitor + optional second monitor/laptop
      addBox(pg, -0.06, 0, 0.02, 0.14, 0.016, 0.11, monM, { cast: false });
      addBox(pg, -0.06, 0.016, 0.04, 0.035, 0.16, 0.025, monM, { cast: false });
      addBox(pg, -0.06, 0.12, 0.02, 0.44, 0.26, 0.022, monM);
      addBox(pg, -0.06, 0.135, 0.007, 0.41, 0.23, 0.008, scrMat, { cast: false });
      if (idx % 2 === 0) {
        addBox(pg, 0.28, 0, -0.08, 0.26, 0.014, 0.19, laptopMat, { rotY: -0.22, cast: false });
        const lid = addBox(pg, 0.29, 0.014, -0.01, 0.26, 0.17, 0.012, laptopMat, { rotY: -0.22, cast: false });
        lid.rotation.x = 0.22;
      } else {
        addBox(pg, 0.34, 0.12, 0.04, 0.36, 0.23, 0.022, monM, { rotY: -0.26 });
        addBox(pg, 0.335, 0.135, 0.028, 0.33, 0.20, 0.008, new THREE.MeshStandardMaterial({ color: scrColors[idx % 4], emissive: scrColors[idx % 4], emissiveIntensity: 0.42 }), { rotY: -0.26, cast: false });
      }
      // Small water bottle / ceramic mug accent
      if (idx % 3 === 0) {
        const btl = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.14, 8), new THREE.MeshStandardMaterial({ color: idx % 2 ? "#e0b34c" : "#242830", roughness: 0.35 }));
        btl.position.set(-0.34, 0.07, -0.08);
        pg.add(btl);
      }
      g.add(pg);
    };

    if (horizontal) {
      addBox(g, 0, 0.76, 0, w - 0.14, 0.30, 0.018, f2SmokedGlassMat, { cast: false });
      for (let i = 0; i < seatsA; i++) {
        const sx = -w * 0.5 + ((i + 0.5) / seatsA) * w;
        addDeskProps(sx, -0.17, 0, i);
        addMeshOfficeChair(g, sx, -d * 0.5 - 0.21, 0);
      }
      for (let i = 0; i < seatsB; i++) {
        const sx = -w * 0.5 + ((i + 0.5) / seatsB) * w;
        addDeskProps(sx, 0.17, Math.PI, i + 3);
        addMeshOfficeChair(g, sx, d * 0.5 + 0.21, Math.PI);
      }
    } else {
      addBox(g, 0, 0.76, 0, 0.018, 0.30, d - 0.14, f2SmokedGlassMat, { cast: false });
      for (let i = 0; i < seatsA; i++) {
        const sz = -d * 0.5 + ((i + 0.5) / seatsA) * d;
        addDeskProps(-0.17, sz, Math.PI * 0.5, i);
        addMeshOfficeChair(g, -w * 0.5 - 0.21, sz, Math.PI * 0.5);
      }
      for (let i = 0; i < seatsB; i++) {
        const sz = -d * 0.5 + ((i + 0.5) / seatsB) * d;
        addDeskProps(0.17, sz, -Math.PI * 0.5, i + 3);
        addMeshOfficeChair(g, w * 0.5 + 0.21, sz, -Math.PI * 0.5);
      }
    }
    // Warm-greige suspended rectangular linear pendant bar hovering cleanly above the desk row
    const barLen = horizontal ? w * 0.86 : d * 0.86;
    const barW = horizontal ? barLen : 0.07;
    const barD = horizontal ? 0.07 : barLen;
    addBox(g, 0, 2.66, 0, barW, 0.065, barD, f2LinearBodyMat, { cast: false });
    addBox(g, 0, 2.648, 0, horizontal ? barLen * 0.96 : 0.045, 0.016, horizontal ? 0.045 : barLen * 0.96, cm.warmLed, { cast: false });
    for (const s of [-0.36, 0.36]) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, WALL_H - 2.72, 5), f2ChromeMat);
      cord.position.set(horizontal ? barLen * s : 0, 2.72 + (WALL_H - 2.72) * 0.5, horizontal ? 0 : barLen * s);
      g.add(cord);
    }
    root.add(g);
    return g;
  };

  // ── Conference / Meeting Room (upgraded entrance doorway, curved plaster walls, 3-tier bronze windows, booking tablet & Monstera) ──
  {
    const cfX0 = px(667); // -3.78 m (West TV wall beside TechPack frosted glass divider)
    const cfX1 = 3.55; // +3.55 m (East viewing window & crisp corner, keeping 2.71 m clear corridor to MR2)
    const cfZ0 = pz(292); // -6.06 m (North corridor wall flush with Reception desk)
    const cfZ1 = pz(394); // -2.87 m (South entrance & lounge sofa facade)
    const arcZJoin = pz(340); // -4.56 m
    const wallThick = 0.16;

    // Subtle procedural Venetian warm-cream plaster texture matching the matte curved wall finish in reference photos
    const cfPlasterTex = makeSignTexture(256, 256, (g, w, h) => {
      g.fillStyle = "#e4ddd0";
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 42; i++) {
        const pxP = (i * 67 + 19) % w;
        const pyP = (i * 43 + 11) % h;
        const r = 24 + (i % 5) * 14;
        const grad = g.createRadialGradient(pxP, pyP, 2, pxP, pyP, r);
        grad.addColorStop(0, i % 2 === 0 ? "rgba(255,252,245,0.16)" : "rgba(182,171,154,0.13)");
        grad.addColorStop(1, "rgba(228,221,208,0)");
        g.fillStyle = grad;
        g.beginPath();
        g.arc(pxP, pyP, r, 0, Math.PI * 2);
        g.fill();
      }
    }, { repeat: true });
    cfPlasterTex.repeat.set(2.5, 1.5);
    const cfWallMat = new THREE.MeshStandardMaterial({ map: cfPlasterTex, color: "#ece6db", roughness: 0.84, metalness: 0.0 });
    const cfBaseboardMat = new THREE.MeshStandardMaterial({ color: "#cbc2b3", roughness: 0.68, metalness: 0.04 });
    const cfTopTrimMat = new THREE.MeshStandardMaterial({ color: "#bab0a0", roughness: 0.72, metalness: 0.05 });
    const cfTallGlassMat = new THREE.MeshPhysicalMaterial({
      color: "#d9e2dc",
      transparent: true,
      opacity: 0.21,
      roughness: 0.06,
      metalness: 0.14,
      depthWrite: false,
    });

    // Helper: seamless extruded curved plaster wall with continuous curved baseboard, top reveal trim & stepped colliders
    const addCurvedPlasterWall = (pts, center, h = f2PartH, thick = wallThick, { addCol = true } = {}) => {
      const n = pts.length;
      if (n < 2) return;
      const halfT = thick * 0.5;
      const outer = [];
      const inner = [];
      const baseOuter = [];
      const trimOuter = [];
      for (let i = 0; i < n; i++) {
        const pPrev = pts[Math.max(0, i - 1)];
        const pNext = pts[Math.min(n - 1, i + 1)];
        const tx = pNext[0] - pPrev[0];
        const tz = pNext[1] - pPrev[1];
        const tLen = Math.hypot(tx, tz) || 1;
        let nx = -tz / tLen;
        let nz = tx / tLen;
        if (nx * (pts[i][0] - center[0]) + nz * (pts[i][1] - center[1]) < 0) {
          nx = -nx;
          nz = -nz;
        }
        outer.push([pts[i][0] + nx * halfT, pts[i][1] + nz * halfT]);
        inner.push([pts[i][0] - nx * halfT, pts[i][1] - nz * halfT]);
        baseOuter.push([pts[i][0] + nx * (halfT + 0.015), pts[i][1] + nz * (halfT + 0.015)]);
        trimOuter.push([pts[i][0] + nx * (halfT + 0.008), pts[i][1] + nz * (halfT + 0.008)]);
      }
      const makeRibbonMesh = (frontPts, backPts, height, y0, mat, cast = true) => {
        const shape = new THREE.Shape();
        shape.moveTo(frontPts[0][0], -frontPts[0][1]);
        for (let i = 1; i < frontPts.length; i++) shape.lineTo(frontPts[i][0], -frontPts[i][1]);
        for (let i = backPts.length - 1; i >= 0; i--) shape.lineTo(backPts[i][0], -backPts[i][1]);
        shape.closePath();
        const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 1 });
        geo.rotateX(-Math.PI * 0.5);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.y = y0;
        mesh.castShadow = cast;
        mesh.receiveShadow = true;
        root.add(mesh);
      };
      makeRibbonMesh(outer, inner, h, 0, cfWallMat, true);
      makeRibbonMesh(baseOuter, outer, 0.088, 0.02, cfBaseboardMat, false);
      makeRibbonMesh(trimOuter, outer, 0.026, h - 0.026, cfTopTrimMat, false);
      if (addCol) {
        const colStep = Math.max(1, Math.floor((n - 1) / 6));
        for (let i = 0; i < n - 1; i += colStep) {
          const j = Math.min(n - 1, i + colStep);
          const mx = (pts[i][0] + pts[j][0]) * 0.5;
          const mz = (pts[i][1] + pts[j][1]) * 0.5;
          colliders.push({ x: mx, z: mz, hw: 0.22, hd: 0.22 });
        }
      }
    };

    // Helper: full-height dark-bronze-framed clear viewing window (unobstructed glass, no horizontal divider bars)
    const addTallBronzeWindow = (x0, z0, x1, z1, h = f2PartH, { addCol = true } = {}) => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      const g = new THREE.Group();
      g.position.set((x0 + x1) * 0.5, 0.02, (z0 + z1) * 0.5);
      g.rotation.y = -Math.atan2(dz, dx);
      // Full-height clear architectural glazing
      addBox(g, 0, 0.03, 0, len - 0.06, h - 0.06, 0.026, cfTallGlassMat, { cast: false });
      // Slim dark-bronze outer perimeter frame (top, bottom, left, right)
      addBox(g, 0, h - 0.048, 0, len + 0.02, 0.048, 0.115, f2BronzeMat, { cast: false });
      addBox(g, 0, 0, 0, len + 0.02, 0.044, 0.115, f2BronzeMat, { cast: false });
      addBox(g, -len * 0.5 + 0.024, 0, 0, 0.048, h, 0.115, f2BronzeMat, { cast: false });
      addBox(g, len * 0.5 - 0.024, 0, 0, 0.048, h, 0.115, f2BronzeMat, { cast: false });
      root.add(g);
      if (addCol) {
        colliders.push({
          x: (x0 + x1) * 0.5,
          z: (z0 + z1) * 0.5,
          hw: Math.abs(dx) * 0.5 + 0.09,
          hd: Math.abs(dz) * 0.5 + 0.09,
        });
      }
    };

    // ── Perimeter Coordinate Breaks ──
    const northGlassX0 = -2.45; // West end of North partition (4 bays @ 1.15 m: glass | solid | solid | glass)
    const northMidX0 = -1.30; // Start of solid central plaster wall (replaces two center glass bays)
    const northMidX1 = 1.00; // End of solid central plaster wall
    const northGlassX1 = 2.15; // East end of North partition (meets tight NE plaster corner)
    const eastWinZ0 = -4.65; // North end of East viewing window (joins tight NE plaster corner)
    const eastWinZ1 = -3.55; // South end of East viewing window (joins flat SE corner pier)
    const winL0X = -2.95;
    const winL1X = -1.65;
    const sofaWallX1 = 1.15;
    const doorX0 = 1.48; // Left edge of Conference Room entrance doorway
    const doorX1 = 2.50; // Right edge of Conference Room entrance doorway (1.02 m clear width)

    // 1. WEST solid warm-cream plaster wall (holds glowing presentation TV facing +X through East viewing window)
    addWallSeg(root, cfX0, cfZ0, cfX0, arcZJoin, f2PartH, wallThick, cfWallMat, { colliders });

    // 2. NORTH-WEST flat plaster pier beside TechPack glass divider + continuous North baseboard
    addWallSeg(root, cfX0, cfZ0, northGlassX0, cfZ0, f2PartH, wallThick, cfWallMat, { colliders });
    addBox(root, (cfX0 + northGlassX0) * 0.5, 0.02, cfZ0 - wallThick * 0.5 - 0.008, northGlassX0 - cfX0, 0.088, 0.018, cfBaseboardMat, { cast: false });

    // 3. NORTH corridor facade: two full-height dark-bronze glass bays (no horizontal bars) flanking a solid central plaster wall
    addTallBronzeWindow(northGlassX0, cfZ0, northMidX0, cfZ0, f2PartH);
    addWallSeg(root, northMidX0, cfZ0, northMidX1, cfZ0, f2PartH, wallThick, cfWallMat, { colliders });
    addBox(root, (northMidX0 + northMidX1) * 0.5, 0.02, cfZ0 - wallThick * 0.5 - 0.008, northMidX1 - northMidX0, 0.088, 0.018, cfBaseboardMat, { cast: false });
    addTallBronzeWindow(northMidX1, cfZ0, northGlassX1, cfZ0, f2PartH);

    // 4. NORTH-EAST tighter angled/rounded warm-cream plaster corner (matching red corner marking & Photo 2)
    // Runs cleanly North from East viewing window (cfX1, eastWinZ0), turns around a compact 0.80 m corner, and joins the North glass partition
    const neR = 0.80;
    const neCornerCX = cfX1 - neR;
    const neCornerCZ = cfZ0 + neR;
    const neCurvePts = [[cfX1, eastWinZ0]];
    const neSteps = 12;
    for (let i = 0; i <= neSteps; i++) {
      const ang = (i / neSteps) * (Math.PI * 0.5);
      neCurvePts.push([
        neCornerCX + Math.cos(ang) * neR,
        neCornerCZ - Math.sin(ang) * neR,
      ]);
    }
    neCurvePts.push([northGlassX1, cfZ0]);
    addCurvedPlasterWall(neCurvePts, [neCornerCX, neCornerCZ], f2PartH, wallThick, { addCol: true });

    // 5. CONFERENCE ROOM ENTRANCE DOORWAY on cfX1 (red arrow position: z = -4.48..-3.46, between NE curved wall & crisp corner)
    const eastDoorZ0 = -4.48; // Right hinge edge (near NE curved wall)
    const eastDoorZ1 = -3.46; // Left handle edge (1.02 m clear width, beside booking tablet pier)
    const eastDoorW = eastDoorZ1 - eastDoorZ0;
    const eastDoorMidZ = (eastDoorZ0 + eastDoorZ1) * 0.5;
    // Short flat plaster return connecting NE curve end (eastWinZ0 = -4.65) to door hinge jamb
    addWallSeg(root, cfX1, eastWinZ0, cfX1, eastDoorZ0, f2PartH, wallThick, cfWallMat, { colliders });
    addBox(root, cfX1 + wallThick * 0.5 + 0.008, 0.02, (eastWinZ0 + eastDoorZ0) * 0.5, 0.018, 0.088, eastDoorZ0 - eastWinZ0, cfBaseboardMat, { cast: false });
    // Slim dark-bronze full-height perimeter door frame (left jamb, right jamb, top header lintel)
    addBox(root, cfX1, f2PartH - 0.044, eastDoorMidZ, wallThick + 0.012, 0.046, eastDoorW + 0.04, f2BronzeMat, { cast: false });
    addBox(root, cfX1, 0.02, eastDoorZ0 + 0.022, wallThick + 0.012, f2PartH - 0.02, 0.044, f2BronzeMat, { cast: false });
    addBox(root, cfX1, 0.02, eastDoorZ1 - 0.022, wallThick + 0.012, f2PartH - 0.02, 0.044, f2BronzeMat, { cast: false });
    // Brushed metal floor pivot closer plate embedded flush on oak floor at hinge edge (eastDoorZ0)
    addBox(root, cfX1, 0.012, eastDoorZ0 + 0.065, 0.22, 0.014, 0.13, f2ChromeMat, { cast: false });

    // Full-height clear glass pivot entrance door leaf hinged at eastDoorZ0, swung gently inward (-X) into Conference Room
    const cfLeafW = eastDoorW - 0.08;
    const cfDoorPivot = new THREE.Group();
    cfDoorPivot.position.set(cfX1, 0.02, eastDoorZ0 + 0.04);
    cfDoorPivot.rotation.y = Math.PI * 0.5 - 0.45; // Local -X points along +Z when closed; -0.45 swings free edge inward (-X)
    addBox(cfDoorPivot, -cfLeafW * 0.5, 0.02, 0, cfLeafW, f2PartH - 0.09, 0.024, cfTallGlassMat, { cast: false });
    // Subtle dark-bronze vertical stiles on leaf edges + slim chrome top & bottom pivot patch fittings
    addBox(cfDoorPivot, -0.012, 0.02, 0, 0.024, f2PartH - 0.09, 0.032, f2BronzeMat, { cast: false });
    addBox(cfDoorPivot, -cfLeafW + 0.012, 0.02, 0, 0.024, f2PartH - 0.09, 0.032, f2BronzeMat, { cast: false });
    addBox(cfDoorPivot, -0.07, 0.02, 0, 0.13, 0.055, 0.046, f2ChromeMat, { cast: false });
    addBox(cfDoorPivot, -0.07, f2PartH - 0.125, 0, 0.13, 0.055, 0.046, f2ChromeMat, { cast: false });
    // Tall matte dark-bronze double-sided tubular H-pull handles near the left free edge
    const pullLocalX = -cfLeafW + 0.14;
    for (const side of [-1, 1]) {
      addBox(cfDoorPivot, pullLocalX, 0.70, side * 0.056, 0.032, 0.98, 0.032, f2HandleMat, { cast: false });
      for (const py of [0.86, 1.52]) {
        addBox(cfDoorPivot, pullLocalX, py, side * 0.028, 0.022, 0.022, 0.052, f2HandleMat, { cast: false });
      }
    }
    root.add(cfDoorPivot);

    // 6. EAST flat plaster corner pier (eastDoorZ1..cfZ1) + GLOWING BLUE BOOKING TABLET + LIGHT SWITCH + MONSTERA PLANT
    addWallSeg(root, cfX1, eastDoorZ1, cfX1, cfZ1 + wallThick * 0.5, f2PartH, wallThick, cfWallMat, { colliders });
    addBox(root, cfX1 + wallThick * 0.5 + 0.008, 0.02, (eastDoorZ1 + cfZ1 + wallThick * 0.5) * 0.5, 0.018, 0.088, (cfZ1 + wallThick * 0.5) - eastDoorZ1, cfBaseboardMat, { cast: false });

    const tabletGroup = new THREE.Group();
    tabletGroup.position.set(cfX1 + wallThick * 0.5 + 0.014, 0, eastDoorZ1 + 0.24);
    tabletGroup.rotation.y = Math.PI * 0.5;
    const bookingTex = makeSignTexture(192, 128, (g, w, h) => {
      const bg = g.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, "#1064c9");
      bg.addColorStop(0.55, "#1f8df2");
      bg.addColorStop(1, "#0b4ea8");
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.fillStyle = "rgba(255,255,255,0.16)";
      g.fillRect(10, 10, w - 20, 26);
      g.fillStyle = "#ffffff";
      g.font = "700 13px sans-serif";
      g.textAlign = "left";
      g.textBaseline = "middle";
      g.fillText("CONFERENCE", 16, 23);
      g.fillStyle = "#7cf2ff";
      g.font = "700 18px sans-serif";
      g.fillText("14:00 - 15:30", 16, 60);
      g.fillStyle = "rgba(255,255,255,0.82)";
      g.font = "600 11px sans-serif";
      g.fillText("TECHPACK SYNC", 16, 82);
      g.fillStyle = "rgba(255,255,255,0.24)";
      g.fillRect(16, 102, w - 32, 10);
      g.fillStyle = "#5ff5ff";
      g.fillRect(16, 102, (w - 32) * 0.62, 10);
    });
    const bookingMat = new THREE.MeshStandardMaterial({
      map: bookingTex,
      emissiveMap: bookingTex,
      emissive: "#4bb8ff",
      emissiveIntensity: 0.95,
      roughness: 0.16,
      metalness: 0.08,
    });
    addBox(tabletGroup, 0, 1.32, 0, 0.19, 0.135, 0.022, cm.blackSteel, { cast: false });
    addBox(tabletGroup, 0, 1.328, 0.011, 0.172, 0.118, 0.006, bookingMat, { cast: false });
    addBox(tabletGroup, 0.096, 1.325, 0, 0.006, 0.125, 0.018, new THREE.MeshStandardMaterial({ color: "#58d4ff", emissive: "#3ec8ff", emissiveIntensity: 1.3 }), { cast: false });
    // Pale matte wall light switch plate directly below the booking tablet
    addBox(tabletGroup, 0, 1.04, -0.004, 0.086, 0.086, 0.014, new THREE.MeshStandardMaterial({ color: "#dcd7ce", roughness: 0.55 }), { cast: false });
    addBox(tabletGroup, -0.015, 1.058, 0.004, 0.022, 0.048, 0.006, new THREE.MeshStandardMaterial({ color: "#cbc5bb", roughness: 0.5 }), { cast: false });
    addBox(tabletGroup, 0.015, 1.058, 0.004, 0.022, 0.048, 0.006, new THREE.MeshStandardMaterial({ color: "#cbc5bb", roughness: 0.5 }), { cast: false });
    root.add(tabletGroup);

    // Custom lush potted Monstera deliciosa plant in dark charcoal ribbed planter beside the doorway tablet pier
    const addMonsteraPlant = (mx, mz) => {
      const mg = new THREE.Group();
      mg.position.set(mx, 0.02, mz);
      const potMat = new THREE.MeshStandardMaterial({ color: "#2d3136", roughness: 0.72, metalness: 0.08 });
      const potRibMat = new THREE.MeshStandardMaterial({ color: "#222529", roughness: 0.76, metalness: 0.08 });
      const soilMat = new THREE.MeshStandardMaterial({ color: "#3b2e24", roughness: 0.95 });
      const stemMat = new THREE.MeshStandardMaterial({ color: "#2b5e30", roughness: 0.65 });
      const leafMat = new THREE.MeshStandardMaterial({ color: "#235c2c", roughness: 0.42, metalness: 0.04, side: THREE.DoubleSide });
      const leafBrightMat = new THREE.MeshStandardMaterial({ color: "#2e7037", roughness: 0.44, metalness: 0.04, side: THREE.DoubleSide });

      const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.13, 0.026, 16), potRibMat);
      saucer.position.y = 0.013;
      mg.add(saucer);
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.125, 0.34, 16), potMat);
      pot.position.y = 0.19;
      pot.castShadow = true;
      pot.receiveShadow = true;
      mg.add(pot);
      for (let r = 0; r < 12; r++) {
        const a = (r / 12) * Math.PI * 2;
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.31, 0.016), potRibMat);
        rib.position.set(Math.cos(a) * 0.152, 0.19, Math.sin(a) * 0.152);
        rib.rotation.y = -a;
        mg.add(rib);
      }
      const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.02, 14), soilMat);
      soil.position.y = 0.35;
      mg.add(soil);

      const leafShape = new THREE.Shape();
      leafShape.moveTo(0, 0);
      leafShape.bezierCurveTo(0.09, -0.02, 0.13, 0.06, 0.11, 0.14);
      leafShape.lineTo(0.065, 0.145);
      leafShape.lineTo(0.105, 0.17);
      leafShape.bezierCurveTo(0.095, 0.23, 0.05, 0.28, 0, 0.30);
      leafShape.bezierCurveTo(-0.05, 0.28, -0.095, 0.23, -0.105, 0.17);
      leafShape.lineTo(-0.065, 0.145);
      leafShape.lineTo(-0.11, 0.14);
      leafShape.bezierCurveTo(-0.13, 0.06, -0.09, -0.02, 0, 0);
      const leafGeo = new THREE.ShapeGeometry(leafShape, 6);
      leafGeo.rotateX(Math.PI * 0.42);

      const fronds = [
        [0.0, 0.32, 0.56, 0.38, 1.05],
        [0.62, 0.28, 0.64, 0.32, 0.96],
        [1.25, 0.24, 0.50, 0.48, 0.92],
        [1.92, 0.26, 0.68, 0.26, 1.02],
        [2.60, 0.22, 0.58, 0.42, 0.88],
        [3.28, 0.28, 0.62, 0.36, 1.00],
        [3.95, 0.24, 0.52, 0.46, 0.90],
        [4.68, 0.29, 0.72, 0.24, 0.98],
        [5.42, 0.25, 0.60, 0.38, 0.94],
        [0.32, 0.15, 0.78, 0.18, 0.85],
        [2.25, 0.16, 0.76, 0.20, 0.86],
      ];
      fronds.forEach(([ang, spread, topY, tilt, sc], idx) => {
        const stemCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0.34, 0),
          new THREE.Vector3(Math.cos(ang) * spread * 0.55, (0.34 + topY) * 0.54, Math.sin(ang) * spread * 0.55),
          new THREE.Vector3(Math.cos(ang) * spread, topY, Math.sin(ang) * spread),
        ]);
        const stem = new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 6, 0.007, 5, false), stemMat);
        mg.add(stem);
        const leaf = new THREE.Mesh(leafGeo, idx % 2 === 0 ? leafMat : leafBrightMat);
        leaf.position.set(Math.cos(ang) * spread, topY, Math.sin(ang) * spread);
        leaf.rotation.order = "YXZ";
        leaf.rotation.set(tilt, -ang + Math.PI * 0.5, 0);
        leaf.scale.setScalar(sc);
        leaf.castShadow = true;
        mg.add(leaf);
      });
      root.add(mg);
    };
    addMonsteraPlant(cfX1 + 0.34, eastDoorZ1 + 0.26);

    // 7. SOUTH-EAST flat warm-cream plaster wall from crisp corner (cfX1, cfZ1) to right edge of restored viewing window (doorX1, cfZ1)
    addWallSeg(root, doorX1, cfZ1, cfX1, cfZ1, f2PartH, wallThick, cfWallMat, { colliders });
    addBox(root, (doorX1 + cfX1 + wallThick * 0.5) * 0.5, 0.02, cfZ1 + wallThick * 0.5 + 0.008, (cfX1 + wallThick * 0.5) - doorX1, 0.088, 0.018, cfBaseboardMat, { cast: false });

    // 8. RESTORED 3-TIER DARK-BRONZE VIEWING WINDOW on cfZ1 (doorX0..doorX1, matching original partition design & reference photos)
    addTallBronzeWindow(doorX0, cfZ1, doorX1, cfZ1, f2PartH);

    // 9. SOUTH-EAST short plaster pier joining viewing window back to sofa wall (sofaWallX1..doorX0)
    addWallSeg(root, sofaWallX1, cfZ1, doorX0, cfZ1, f2PartH, wallThick, cfWallMat, { colliders });
    addBox(root, (sofaWallX1 + doorX0) * 0.5, 0.02, cfZ1 + wallThick * 0.5 + 0.008, doorX0 - sofaWallX1, 0.088, 0.018, cfBaseboardMat, { cast: false });

    // 10. SOUTH center solid warm-cream drywall behind the two lounge sofas + exterior baseboard + interior beige wall board (Photo 1!)
    addWallSeg(root, winL1X, cfZ1, sofaWallX1, cfZ1, f2PartH, wallThick, cfWallMat, { colliders });
    addBox(root, (winL1X + sofaWallX1) * 0.5, 0.02, cfZ1 + wallThick * 0.5 + 0.008, sofaWallX1 - winL1X, 0.088, 0.018, cfBaseboardMat, { cast: false });
    // Interior recessed warm beige/champagne horizontal acoustic pinboard panel visible through North viewing window (Photo 1)
    const interiorBandX = (winL1X + sofaWallX1) * 0.5;
    const interiorBandW = (sofaWallX1 - winL1X) - 0.18;
    const interiorBandMat = new THREE.MeshStandardMaterial({ color: "#cbbba0", roughness: 0.78, metalness: 0.02 });
    const interiorTrimMat = new THREE.MeshStandardMaterial({ color: "#8c7d68", roughness: 0.55, metalness: 0.25 });
    addBox(root, interiorBandX, 1.04, cfZ1 - wallThick * 0.5 - 0.012, interiorBandW, 0.96, 0.022, interiorBandMat, { cast: false });
    addBox(root, interiorBandX, 2.00, cfZ1 - wallThick * 0.5 - 0.018, interiorBandW + 0.02, 0.022, 0.032, interiorTrimMat, { cast: false });
    addBox(root, interiorBandX, 1.02, cfZ1 - wallThick * 0.5 - 0.018, interiorBandW + 0.02, 0.022, 0.032, interiorTrimMat, { cast: false });

    // 11. SOUTH-WEST tall 3-tier dark-bronze-framed viewing window
    addTallBronzeWindow(winL0X, cfZ1, winL1X, cfZ1, f2PartH);

    // 12. SOUTH-WEST smooth curved warm-cream plaster wall (14 segments, zero seams)
    const swCurvePts = [];
    const swSteps = 14;
    const swRx = winL0X - cfX0;
    const swRz = cfZ1 - arcZJoin;
    for (let i = 0; i <= swSteps; i++) {
      const ang = (i / swSteps) * (Math.PI * 0.5);
      swCurvePts.push([
        winL0X - Math.cos(ang) * swRx,
        arcZJoin + Math.sin(ang) * swRz,
      ]);
    }
    addCurvedPlasterWall(swCurvePts, [winL0X, arcZJoin], f2PartH, wallThick, { addCol: true });

    // ── Conference Room Interior: Modular Table, 6 Black Mesh Chairs, Twin Grey Felt Pendants & Glowing Blue TV ──
    const tbX = -0.58;
    const tbZ = (cfZ0 + cfZ1) * 0.5;
    const tbW = 3.55;
    const tbD = 0.88;
    const orangeTopMat = new THREE.MeshStandardMaterial({ color: "#df7935", roughness: 0.38, metalness: 0.03 });
    addBox(root, tbX, 0.72, tbZ, tbW, 0.048, tbD, orangeTopMat);
    for (const sx of [-tbW / 6, tbW / 6]) {
      addBox(root, tbX + sx, 0.768, tbZ, 0.015, 0.008, tbD - 0.04, f2WireMat, { cast: false });
    }
    for (const gx of [-1.12, 0, 1.12]) {
      addBox(root, tbX + gx, 0.768, tbZ, 0.20, 0.012, 0.10, f2WireMat, { cast: false });
    }
    for (const lx of [-1.56, 0, 1.56]) {
      for (const lz of [-0.32, 0.32]) {
        addBox(root, tbX + lx, 0.02, tbZ + lz, 0.05, 0.70, 0.05, f2WireMat);
      }
    }
    // 6 black ergonomic high-back mesh chairs around the conference table (3N + 3S)
    for (const dxC of [-1.12, 0, 1.12]) {
      addMeshOfficeChair(root, tbX + dxC, tbZ - 0.66, 0);
      addMeshOfficeChair(root, tbX + dxC, tbZ + 0.66, Math.PI);
    }
    // Open laptops with glowing blue displays & water bottles on the conference table (matching Photo 1)
    const lapScreenMat = new THREE.MeshStandardMaterial({ color: "#3a88ff", emissive: "#2672eb", emissiveIntensity: 0.75, roughness: 0.2 });
    const lapBodyMat = new THREE.MeshStandardMaterial({ color: "#2b2f36", roughness: 0.35, metalness: 0.55 });
    for (const [lx, lz, rot] of [[tbX - 0.96, tbZ + 0.22, Math.PI], [tbX + 0.28, tbZ - 0.22, 0], [tbX + 1.15, tbZ + 0.22, Math.PI]]) {
      const lg = new THREE.Group();
      lg.position.set(lx, 0.77, lz);
      lg.rotation.y = rot;
      addBox(lg, 0, 0, 0, 0.30, 0.012, 0.21, lapBodyMat, { cast: false });
      const lid = addBox(lg, 0, 0.095, -0.105, 0.30, 0.19, 0.012, lapBodyMat, { cast: false });
      lid.rotation.x = -0.22;
      const scr = addBox(lg, 0, 0.095, -0.097, 0.27, 0.16, 0.004, lapScreenMat, { cast: false });
      scr.rotation.x = -0.22;
      root.add(lg);
    }

    // Large wall-mounted glowing blue presentation TV on the West wall (visible straight through East viewing window in Photo 2!)
    const tvSlideTex = makeSignTexture(384, 224, (g, w, h) => {
      const bg = g.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, "#4ca6f5");
      bg.addColorStop(0.55, "#3694ea");
      bg.addColorStop(1, "#2278d4");
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      // Slide header title bar
      g.fillStyle = "rgba(255,255,255,0.92)";
      g.font = "700 13px sans-serif";
      g.textAlign = "left";
      g.fillText("Q4 PERFORMANCE & REVENUE FORECAST", 18, 28);
      // Structured navy-blue header & multi-row financial data table (matching Photo 2!)
      g.fillStyle = "#102848";
      g.fillRect(18, 44, 232, 22);
      g.fillStyle = "rgba(255,255,255,0.88)";
      g.font = "700 9px sans-serif";
      g.fillText("UNIT", 26, 58);
      g.fillText("TARGET", 96, 58);
      g.fillText("ACTUAL", 152, 58);
      g.fillText("GROWTH", 204, 58);
      for (let r = 0; r < 5; r++) {
        const ry = 68 + r * 24;
        g.fillStyle = r % 2 === 0 ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.12)";
        g.fillRect(18, ry, 232, 21);
        g.fillStyle = "rgba(235,246,255,0.85)";
        g.fillRect(26, ry + 8, 46, 5);
        g.fillRect(96, ry + 8, 34, 5);
        g.fillRect(152, ry + 8, 34, 5);
        g.fillRect(204, ry + 8, 28, 5);
      }
      // Right-hand summary bullet card
      g.fillStyle = "rgba(255,255,255,0.18)";
      g.fillRect(262, 44, 104, 144);
      g.fillStyle = "#ffffff";
      g.font = "700 10px sans-serif";
      g.fillText("KEY HIGHLIGHTS", 270, 62);
      for (let b = 0; b < 5; b++) {
        g.fillStyle = "rgba(235,247,255,0.82)";
        g.fillRect(270, 76 + b * 20, 84 - (b % 2) * 14, 5);
        g.fillRect(270, 84 + b * 20, 66, 4);
      }
    });
    const tvScreenMat = new THREE.MeshStandardMaterial({
      map: tvSlideTex,
      emissiveMap: tvSlideTex,
      emissive: "#5fb4ff",
      emissiveIntensity: 0.68,
      roughness: 0.16,
      metalness: 0.12,
    });
    addBox(root, cfX0 + 0.16, 1.00, tbZ, 0.08, 1.38, 1.66, cm.wallWood);
    addBox(root, cfX0 + 0.23, 1.12, tbZ, 0.045, 0.90, 1.48, new THREE.MeshStandardMaterial({ color: "#12151c", roughness: 0.18, metalness: 0.35 }));
    addSignPlane(root, 1.40, 0.82, tvSlideTex, cfX0 + 0.258, 1.57, tbZ, Math.PI * 0.5, false);
    // Subtle emissive overlay on TV screen so it glows authentically from across the room
    const tvGlowMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.40, 0.82), tvScreenMat);
    tvGlowMesh.position.set(cfX0 + 0.26, 1.57, tbZ);
    tvGlowMesh.rotation.y = Math.PI * 0.5;
    root.add(tvGlowMesh);
    // Slim vertical power cables neatly dropping below the wall-mounted TV
    for (const czOff of [-0.14, 0.14]) {
      addBox(root, cfX0 + 0.21, 0.52, tbZ + czOff, 0.012, 0.60, 0.012, f2WireMat, { cast: false });
    }

    // TWIN side-by-side sculpted grey dimpled felt acoustic pendant lamps over the conference table (matching Photos 1 & 2!)
    addAcousticPillPendant(tbX - 0.96, tbZ, 2.34, 0.94, 0);
    addAcousticPillPendant(tbX + 0.96, tbZ, 2.34, 0.94, 0);

    // ── Two plush pale ice-blue/grey armless lounge sofas + rounded-triangle coffee table + flanking plants ──
    const sofaFabricMat = new THREE.MeshStandardMaterial({ color: "#a4b5be", roughness: 0.94, metalness: 0.0 });
    const sofaFrameMat = new THREE.MeshStandardMaterial({ color: "#222428", roughness: 0.38, metalness: 0.65 });
    const makeRoundedRectShape = (w, d, r) => {
      const s = new THREE.Shape();
      const hw = w * 0.5;
      const hd = d * 0.5;
      const rad = Math.min(r, hw, hd);
      s.moveTo(-hw + rad, -hd);
      s.lineTo(hw - rad, -hd);
      s.quadraticCurveTo(hw, -hd, hw, -hd + rad);
      s.lineTo(hw, hd - rad);
      s.quadraticCurveTo(hw, hd, hw - rad, hd);
      s.lineTo(-hw + rad, hd);
      s.quadraticCurveTo(-hw, hd, -hw, hd - rad);
      s.lineTo(-hw, -hd + rad);
      s.quadraticCurveTo(-hw, -hd, -hw + rad, -hd);
      return s;
    };
    const addPlushLoungeSofa = (sx, sz, rotY = 0) => {
      const g = new THREE.Group();
      g.position.set(sx, 0.02, sz);
      g.rotation.y = rotY;
      const legH = 0.21;
      const lxOff = 0.34;
      const lzOff = 0.31;
      for (const lx of [-lxOff, lxOff]) {
        for (const lz of [-lzOff, lzOff]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.011, legH, 8), sofaFrameMat);
          leg.position.set(lx, legH * 0.5, lz);
          g.add(leg);
        }
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, lzOff * 2, 8), sofaFrameMat);
        rail.rotation.x = Math.PI * 0.5;
        rail.position.set(lx, legH - 0.015, 0);
        g.add(rail);
      }
      for (const lz of [-lzOff, lzOff]) {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, lxOff * 2, 8), sofaFrameMat);
        bar.rotation.z = Math.PI * 0.5;
        bar.position.set(0, legH - 0.015, lz);
        g.add(bar);
      }
      const seatGeo = new THREE.ExtrudeGeometry(makeRoundedRectShape(0.76, 0.72, 0.22), {
        depth: 0.14,
        bevelEnabled: true,
        bevelThickness: 0.055,
        bevelSize: 0.05,
        bevelSegments: 4,
      });
      seatGeo.rotateX(-Math.PI * 0.5);
      const seatMesh = new THREE.Mesh(seatGeo, sofaFabricMat);
      seatMesh.position.set(0, 0.24, 0.03);
      seatMesh.castShadow = true;
      seatMesh.receiveShadow = true;
      g.add(seatMesh);
      const backGeo = new THREE.ExtrudeGeometry(makeRoundedRectShape(0.68, 0.36, 0.17), {
        depth: 0.09,
        bevelEnabled: true,
        bevelThickness: 0.055,
        bevelSize: 0.048,
        bevelSegments: 4,
      });
      const backMesh = new THREE.Mesh(backGeo, sofaFabricMat);
      backMesh.position.set(0, 0.62, -0.27);
      backMesh.rotation.x = -0.18;
      backMesh.castShadow = true;
      backMesh.receiveShadow = true;
      g.add(backMesh);
      root.add(g);
    };

    const sofaZ = cfZ1 + 0.50;
    const sofaMidX = (winL1X + sofaWallX1) * 0.5;
    addPlushLoungeSofa(sofaMidX - 0.72, sofaZ, 0.06);
    addPlushLoungeSofa(sofaMidX + 0.72, sofaZ, -0.06);

    // Small white rounded-triangle side table tucked between the two sofas w/ slender black angled legs & book prop
    const triX = sofaMidX;
    const triZ = sofaZ + 0.02;
    const triShape = new THREE.Shape();
    triShape.moveTo(0, 0.28);
    triShape.quadraticCurveTo(0.28, -0.10, 0.24, -0.20);
    triShape.quadraticCurveTo(0, -0.28, -0.24, -0.20);
    triShape.quadraticCurveTo(-0.28, -0.10, 0, 0.28);
    const triGeo = new THREE.ExtrudeGeometry(triShape, { depth: 0.028, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2 });
    triGeo.rotateX(-Math.PI * 0.5);
    const triTop = new THREE.Mesh(triGeo, f2WhiteMat);
    triTop.position.set(triX, 0.36, triZ);
    triTop.castShadow = true;
    root.add(triTop);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI * 0.5;
      const tLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.007, 0.37, 6), sofaFrameMat);
      tLeg.position.set(triX + Math.cos(a) * 0.14, 0.18, triZ + Math.sin(a) * 0.14);
      tLeg.rotation.order = "YXZ";
      tLeg.rotation.set(0, -a, 0.12);
      root.add(tLeg);
    }
    addBox(root, triX - 0.04, 0.394, triZ + 0.01, 0.17, 0.038, 0.12, new THREE.MeshStandardMaterial({ color: "#9c2f2f", roughness: 0.72 }), { rotY: 0.18, cast: false });
    addBox(root, triX - 0.04, 0.432, triZ + 0.01, 0.15, 0.026, 0.10, new THREE.MeshStandardMaterial({ color: "#e8e4dc", roughness: 0.8 }), { rotY: 0.08, cast: false });

    // Flanking indoor potted leafy plants on West lounge side (East entrance side now features the custom Monstera plant!)
    addPlant(root, -3.35, cfZ1 + 0.38, 1.24, "#63686e");
    addPlant(root, -2.92, cfZ1 + 0.52, 0.88, "#35393f");

    // Ceiling AC cassette & recessed LEDs inside roofCapGroup (plus entrance corridor recessed downlights!)
    addBox(roofCapGroup, tbX, WALL_H - 0.06, tbZ, 0.86, 0.05, 0.86, f2WhiteMat, { cast: false });
    for (const [lx, lz] of [
      [tbX - 1.5, tbZ - 0.6], [tbX + 1.5, tbZ - 0.6], [tbX - 1.5, tbZ + 0.6], [tbX + 1.5, tbZ + 0.6],
      [cfX1 + 0.75, eastDoorMidZ], [cfX1 + 0.75, eastWinZ1], [cfX1 + 0.75, eastWinZ0 - 0.4],
    ]) {
      const dl = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 10), cm.warmLed);
      dl.position.set(lx, WALL_H - 0.07, lz);
      roofCapGroup.add(dl);
    }

    colliders.push({ x: tbX, z: tbZ, hw: tbW * 0.5, hd: tbD * 0.5 + 0.08 });
    colliders.push({ x: sofaMidX, z: sofaZ, hw: 1.18, hd: 0.42 });
    interactives.push({
      floor: 2,
      x: cfX1 + 0.62,
      z: eastDoorMidZ,
      label: "Conference Room Booking Panel",
      message: "2F Main Conference Room · TechPack Sync (14:00–15:30). Walk through the glass pivot door to enter.",
      soundKind: "chime",
    });
  }

  // ── Meeting Rooms 1 & 2 (East 3-tier dark-bronze glass, pivot doors, Eames chairs & dimpled felt pendants) ──
  {
    const mrX = px(1022);
    const mr2WallX = px(988);
    // West glass facade split with clear inward-pivoting frameless doors for MR1 & MR2
    addF2GlassSeg(mrX, pz(103), mrX, pz(202), f2PartH, true);
    addF2PivotGlassDoor(mrX, pz(218), (236 - 202) * K2 * S, Math.PI * 0.5, -0.58);
    addF2GlassSeg(mrX, pz(236), mrX, pz(255), f2PartH, true);
    addF2GlassSeg(mr2WallX, pz(255), mr2WallX, pz(266), f2PartH, true);
    addF2PivotGlassDoor(mr2WallX, pz(282), (298 - 266) * K2 * S, Math.PI * 0.5, -0.58);
    addF2GlassSeg(mr2WallX, pz(298), mr2WallX, pz(365), f2PartH, true);
    // Divider glass wall between MR1 & MR2 meeting the angled front glass cleanly
    addF2GlassSeg(mr2WallX, pz(255), lxFrontAt(pz(255)) - 0.06, pz(255), f2PartH, true);
    // End wall closing MR2 south side flush to the angled front glass
    addWallSeg(root, mr2WallX, pz(365), lxFrontAt(pz(365)) - 0.06, pz(365), f2PartH, 0.14, cm.wallSoft, { colliders });
    addBox(root, px(1024), 1.06, pz(361), 2.15, 1.05, 0.02, f2OliveFilmMat, { cast: false });
    addBox(root, px(1022), 0.18, pz(360.5), 0.42, 0.56, 0.025, new THREE.MeshStandardMaterial({ color: "#e8e4dc", roughness: 0.55 }), { cast: false });
    addBox(root, px(1022), 0.84, pz(360.5), 0.09, 0.09, 0.025, new THREE.MeshStandardMaterial({ color: "#807e79", roughness: 0.45 }), { cast: false });
    // Frosted olive-champagne band along north interior wall of MR1 (_f61b31fa.jpg)
    addBox(root, px(1088), 1.06, pz(108.5), 3.6, 1.02, 0.02, f2OliveFilmMat, { cast: false });

    // Meeting Room 1 interior (_f8284374.jpg): round white table + 4 navy Eames chairs + TV + radiator + felt pill pendant
    const mr1X = px(1090);
    const mr1Z = pz(192);
    addF2MeetingTable(mr1X, mr1Z, [[0.5, "#223f6e"], [2.0, "#223f6e"], [3.6, "#223f6e"], [5.1, "#223f6e"]]);
    addBox(root, mr1X, 1.24, pz(108.8), 1.38, 0.78, 0.055, new THREE.MeshStandardMaterial({ color: "#12151a", roughness: 0.16, metalness: 0.35 }));
    addBox(root, mr1X, 0.18, pz(110.2), 1.05, 0.62, 0.08, f2WhiteMat, { cast: false });
    addAcousticPillPendant(mr1X, mr1Z, 2.24, 1.08, 0);

    // Meeting Room 2 interior (_1a310ee0.jpg): round white table + navy/grey Eames chairs + black cantilever guest chair + TV + radiator + felt pill pendant
    const mr2X = px(1038);
    const mr2Z = pz(306);
    addF2MeetingTable(mr2X, mr2Z, [[0.9, "#223f6e"], [2.7, "#5e656d"], [4.6, "#223f6e"]], { hasCantilever: true });
    addBox(root, mr2X, 1.22, pz(260), 1.32, 0.76, 0.055, new THREE.MeshStandardMaterial({ color: "#12151a", roughness: 0.16, metalness: 0.35 }));
    addBox(root, mr2X, 0.18, pz(261.2), 0.96, 0.58, 0.08, f2WhiteMat, { cast: false });
    addAcousticPillPendant(mr2X, mr2Z, 2.24, 1.05, 0);

    // AC cassettes & recessed LED downlights inside roofCapGroup
    for (const [mx, mz] of [[mr1X, mr1Z], [mr2X, mr2Z]]) {
      addBox(roofCapGroup, mx, WALL_H - 0.06, mz, 0.76, 0.05, 0.76, f2WhiteMat, { cast: false });
      for (const ox of [-0.95, 0.95]) {
        const dl = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 10), cm.warmLed);
        dl.position.set(mx + ox, WALL_H - 0.07, mz - 0.45);
        roofCapGroup.add(dl);
      }
    }
  }

  // ── Open Office: Floor-14-proportioned ergonomic desk runs (~1.38 m/seat, 1.24 m double-sided depth) ──
  // North-side 6 horizontal rows evenly spaced at 2.97 m center-to-center (~0.72 m clear chair-to-chair aisles)
  const seatWorldW = 1.38;
  const deskWorldD = 1.24;
  const hDeskD = deskWorldD / F2_LOCAL_SZ;
  for (const [cxRaw, cyRaw, sA, sB] of [
    [535, 446, 4, 4], // Row 1: 8 desks (4+4) — comfortable aisle from NE bean bags & Row 2
    [535, 520, 4, 4], // Row 2: 8 desks (4+4)
    [518, 594, 3, 3], // Row 3: 6 desks (3+3)
    [518, 668, 3, 3], // Row 4: 6 desks (3+3)
    [502, 742, 2, 2], // Row 5: 4 desks (2+2)
    [546, 816, 2, 2], // Row 6: 4 desks (2+2) — centered cleanly before West window & clear of blue-line wall
  ]) {
    const cxD = px(cxRaw);
    const czD = pz(cyRaw);
    const bays = Math.max(sA, sB);
    const wD = (bays * seatWorldW) / F2_LOCAL_SX;
    addFloor2DeskRun(cxD, czD, wD, hDeskD, sA, sB, { horizontal: true });
    colliders.push({ x: cxD, z: czD, hw: wD * 0.5, hd: hDeskD * 0.5 + 0.08 });
  }
  // Two central vertical runs moved farther back toward North (blue arrows) + front central run expanded to 8 seats (grey)
  const vDeskW = deskWorldD / F2_LOCAL_SX;
  for (const [cxRaw, cyRaw, sA, sB] of [
    [704, 636, 3, 3], // Back central run: 6 desks (3+3)
    [784, 616, 4, 4], // Front central run: 8 desks (4+4, extended right per grey marking)
  ]) {
    const cxD = px(cxRaw);
    const czD = pz(cyRaw);
    const bays = Math.max(sA, sB);
    const dD = (bays * seatWorldW) / F2_LOCAL_SZ;
    addFloor2DeskRun(cxD, czD, vDeskW, dD, sA, sB, { horizontal: false });
    f2Colliders.push({ x: cxD, z: czD, hw: vDeskW * 0.5 + 0.08, hd: dD * 0.5 });
  }
  // Angled South window-side open-office desk runs (6 + 6 desks) set cleanly inside the 21.35° South glass with >1.4 m window clearance
  const angDeskW = deskWorldD / F2_LOCAL_SX;
  const angDeskL = (3 * 1.37) / F2_LOCAL_SZ;
  addFloor2DeskRun(px(954), pz(448), angDeskW, angDeskL, 3, 3, { horizontal: false, rotY: -0.36 });
  f2Colliders.push({ x: px(954), z: pz(448), hw: 0.72, hd: angDeskL * 0.48 });
  addFloor2DeskRun(px(896), pz(616), angDeskW, angDeskL, 3, 3, { horizontal: false, rotY: -0.36 });
  f2Colliders.push({ x: px(896), z: pz(616), hw: 0.72, hd: angDeskL * 0.48 });

  // Plush grey bean bags matching Floor 14's sculpted slouchy design (keeping existing grey colors unchanged)
  const addGreyBeanBag = (bx, bz, rotY = 0, shade = "#7d848b", scale = 1.0) => {
    const g = new THREE.Group();
    g.position.set(bx, 0.02, bz);
    g.rotation.y = rotY;
    g.scale.setScalar(scale);

    const fabricTex = makeSignTexture(128, 128, (ctx, w, h) => {
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 480; i++) {
        const pxT = (i * 61 + 5) % w;
        const pyT = (i * 103 + 17) % h;
        ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.07)" : "rgba(24,28,32,0.11)";
        ctx.fillRect(pxT, pyT, 3, 2);
      }
    }, { repeat: true });
    fabricTex.repeat.set(3, 3);
    const bagMat = new THREE.MeshStandardMaterial({ map: fabricTex, roughness: 0.91, metalness: 0.02 });

    const geom = new THREE.SphereGeometry(0.58, 28, 20);
    const pos = geom.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let vx = pos.getX(i);
      let vy = pos.getY(i);
      let vz = pos.getZ(i);
      vz *= 1.16;
      vx *= 1.04;
      const th = Math.atan2(vz, vx);
      const rNorm = Math.hypot(vx, vz) / 0.62;
      if (vy < 0) {
        vy *= 0.42;
        const bulge = 1 + 0.14 * (1 - Math.abs(vy) / 0.25);
        vx *= bulge;
        vz *= bulge;
      } else {
        const backBoost = Math.max(0, -vz / 0.66) * 0.22;
        const seatDist = Math.hypot(vx * 1.05, (vz - 0.10) * 1.15);
        const seatDimple = Math.exp(-seatDist * seatDist * 7.5) * 0.20;
        const wrinkles = Math.sin(th * 7 + rNorm * 4.5) * 0.018 * Math.min(1, rNorm)
                       + Math.cos(th * 11 - rNorm * 3.0) * 0.011 * Math.min(1, rNorm);
        vy = vy * 0.72 + backBoost - seatDimple + wrinkles;
      }
      pos.setXYZ(i, vx, Math.max(-0.22, vy), vz);
    }
    geom.computeVertexNormals();
    const mesh = new THREE.Mesh(geom, bagMat);
    mesh.position.y = 0.22;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    root.add(g);
  };
  addGreyBeanBag(px(506), pz(394), 0.16, "#7f868d", 0.85);
  addGreyBeanBag(px(566), pz(394), -0.16, "#727980", 0.85);
  addGreyBeanBag(px(482), pz(842), 0.55, "#787f86", 0.90);

  // North-wall PP055 smart parcel locker (flush against the recessed North wall pier, clear of Window 4 & Row 5)
  addPPBoxLocker(root, px(458) + 0.25, pz(818), Math.PI * 0.5, "PP055", colliders, { scaleXZ: 0.80, scaleY: 0.96 });
  // Designated purple-marked PPbox smart parcel locker beside the south structural column facing into the open office
  addPPBoxLocker(root, px(906), pz(538), -Math.PI * 0.5, "PP056", colliders, { scaleXZ: 0.80, scaleY: 0.96 });

  // Two black-marked open-office vertical structural columns + perimeter facade columns
  // Black Column #1 (center-left open office, holds pink-surround bristle dartboard & vertical cord)
  addBox(root, px(704), 0.02, pz(504), 0.72, WALL_H, 0.72, cm.wallCream);
  f2Colliders.push({ x: px(704), z: pz(504), hw: 0.40, hd: 0.40 });

  // Black Column #2 (center-right open office, between upper & lower angled window desk runs, aligned to TOWER_ARCH [-2.19, 5.47])
  const [col2Lx, col2Lz] = invF2(-2.19, 5.47);
  addBox(root, col2Lx, 0.02, col2Lz, 0.72, WALL_H, 0.72, cm.wallCream);
  f2Colliders.push({ x: col2Lx, z: col2Lz, hw: 0.40, hd: 0.40 });

  // Perimeter facade structural columns aligned to TOWER_ARCH
  for (const [cwx, cwz] of [
    [-8.59, 2.72],
    [4.71, 7.86],
    [13.55, 11.53],
    [-15.0, -5.99],
  ]) {
    const [clx, clz] = invF2(cwx, cwz);
    addBox(root, clx, 0.02, clz, 0.56, WALL_H, 0.56, cm.wallCream);
  }
  const dartTex = makeSignTexture(256, 256, (g, w, h) => {
    const c = w * 0.5;
    // Outer pink foam protective surround ring (#dc527c)
    g.fillStyle = "#dc527c";
    g.beginPath(); g.arc(c, c, 124, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#1c1f22";
    g.beginPath(); g.arc(c, c, 92, 0, Math.PI * 2); g.fill();
    // 20 alternating black & cream radial bristle segments with red/green double & triple rings
    for (let i = 0; i < 20; i++) {
      const a0 = (i / 20) * Math.PI * 2;
      const a1 = ((i + 1) / 20) * Math.PI * 2;
      const odd = i % 2 === 1;
      g.fillStyle = odd ? "#191c20" : "#efe5cf";
      g.beginPath(); g.moveTo(c, c); g.arc(c, c, 82, a0, a1); g.closePath(); g.fill();
      g.fillStyle = odd ? "#24884a" : "#c93434";
      g.beginPath(); g.arc(c, c, 82, a0, a1); g.arc(c, c, 72, a1, a0, true); g.closePath(); g.fill();
      g.beginPath(); g.arc(c, c, 52, a0, a1); g.arc(c, c, 44, a1, a0, true); g.closePath(); g.fill();
    }
    g.fillStyle = "#24884a"; g.beginPath(); g.arc(c, c, 14, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#c93434"; g.beginPath(); g.arc(c, c, 7, 0, Math.PI * 2); g.fill();
  });
  const dart = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.34, 0.048, 24),
    new THREE.MeshStandardMaterial({ map: dartTex, roughness: 0.65 }),
  );
  dart.rotation.z = Math.PI * 0.5;
  dart.position.set(px(717), 1.56, pz(504));
  root.add(dart);
  // Thin black power cord descending from dartboard down the column face
  addBox(root, px(716.2), 0.35, pz(504), 0.012, 0.90, 0.014, f2WireMat, { cast: false });
  f2Interactives.push({
    floor: 2, x: px(740), z: pz(504),
    label: "Дартс шидэх",
    message: "Яг голд нь! 2-р давхрын дартсны самбарт оновчтой шидлээ.",
    soundKind: "chime",
  });
  // Remaining potted plant near bottom-left angled desk run (red-marked plants at Reception, Col #1 & NW corner removed)
  addPlant(root, px(906), pz(690), 1.05, "#94999f");

  // Long frosted olive-gold glass whiteboard band along north face of WC wall (_21afbb36.jpg!)
  const wbTex = makeSignTexture(512, 160, (g, w, h) => {
    g.fillStyle = "rgba(196,182,120,0.82)";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "rgba(62,60,48,0.28)";
    g.lineWidth = 2;
    g.strokeRect(48, 36, 72, 42);
    g.strokeRect(160, 44, 84, 34);
    g.beginPath(); g.moveTo(120, 58); g.lineTo(160, 58); g.stroke();
    g.beginPath(); g.moveTo(310, 46); g.lineTo(420, 46); g.moveTo(310, 68); g.lineTo(396, 68); g.moveTo(310, 92); g.lineTo(440, 92); g.stroke();
  });
  const wbBand = new THREE.Mesh(
    new THREE.PlaneGeometry(4.4, 1.04),
    new THREE.MeshStandardMaterial({ map: wbTex, transparent: true, opacity: 0.92, roughness: 0.24 }),
  );
  wbBand.position.set(px(740), 1.56, pz(726.2));
  wbBand.rotation.y = Math.PI;
  root.add(wbBand);

  // Open office ceiling AC cassettes & recessed LED downlights (hidden in cutaway orbit view via customRoofCapGroup)
  for (const [cxA, czA] of [[px(555), pz(510)], [px(760), pz(610)]]) {
    addBox(roofCapGroup, cxA, WALL_H - 0.06, czA, 0.84, 0.05, 0.84, f2WhiteMat, { cast: false });
    addBox(roofCapGroup, cxA, WALL_H - 0.07, czA, 0.46, 0.02, 0.46, new THREE.MeshStandardMaterial({ color: "#3d3c39", roughness: 0.8 }), { cast: false });
  }
  for (const [lx, lz] of [
    [px(520), pz(420)], [px(520), pz(610)], [px(640), pz(480)],
    [px(760), pz(520)], [px(850), pz(640)], [px(920), pz(480)],
  ]) {
    const dl = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.02, 10), cm.warmLed);
    dl.position.set(lx, WALL_H - 0.07, lz);
    roofCapGroup.add(dl);
  }

  // WC SW corner trimmed cleanly inside the 8-vertex SW wing boundary + blue-line partition wall at lxWin1
  const wcFrontX = lxFrontAt(pz(730)) - 0.06;
  addWallSeg(root, px(681), pz(730), px(798), pz(730), WALL_H, 0.16, cm.wallSoft, { colliders });
  addWallSeg(root, px(826), pz(730), wcFrontX, pz(730), WALL_H, 0.16, cm.wallSoft);
  addWallSeg(root, px(681), pz(730), px(681), lzWestWall, WALL_H, 0.16, cm.wallSoft, { colliders });
  addWallSeg(root, lxWin1, pz(730), lxWin1, lzWestWall, WALL_H, 0.16, cm.wallSoft, { colliders });

  root.add(frontGroup);
  root.add(roofCapGroup);
  holoGroup.visible = false;
  root.add(holoGroup);

  // Transform all Floor 2 colliders/interactives pushed directly into global arrays
  for (let i = f2ColStart; i < colliders.length; i++) {
    const c = colliders[i];
    const [wx, wz] = txF2(c.x, c.z);
    colliders[i] = { x: wx, z: wz, hw: c.hd * F2_LOCAL_SZ, hd: c.hw * F2_LOCAL_SX };
  }
  for (let i = f2IntStart; i < interactives.length; i++) {
    const it = interactives[i];
    const [wx, wz] = txF2(it.x, it.z);
    interactives[i] = { ...it, x: wx, z: wz };
  }
  for (const c of f2Colliders) {
    const [wx, wz] = txF2(c.x, c.z);
    colliders.push({ x: wx, z: wz, hw: c.hd * F2_LOCAL_SZ, hd: c.hw * F2_LOCAL_SX });
  }
  for (const it of f2Interactives) {
    const [wx, wz] = txF2(it.x, it.z);
    interactives.push({ ...it, x: wx, z: wz });
  }
  const f2LiftMidX = (A.liftAX + A.liftBX) * 0.5;

  return {
    footprintPoly: basePoly.map(([x, z]) => txF2(x, z)),
    bounds: { w: 30.7, d: 29.63 },
    spawn: { x: f2LiftMidX, z: A.elevDoorZ + 1.55, yaw: 0 },
    elevatorPos: { x: f2LiftMidX, z: A.elevDoorZ + 1.2 },
    frontFacadeGroup: frontGroup,
    roofCapGroup,
    holoGroup,
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// FLOOR 13 — TECHPACK SOFTWARE GROUP 13TH FLOOR
// Faithful reconstruction from all 20 reference photos + isometric reference,
// filling the full 31.0 × 30.0 base footprint with airtight wall boundaries.
// ═════════════════════════════════════════════════════════════════════════════
function buildFloor13Software(root, cm, animHandles, colliders, interactives) {
  const frontGroup = new THREE.Group();
  const roofCapGroup = new THREE.Group();
  const holoGroup = new THREE.Group();

  // Full 8-vertex angled building slab aligned 1:1 to TOWER_ARCH (14th-floor master grid)
  const A = TOWER_ARCH;
  const INSET = 0.18;
  const HW = A.xE - INSET; // 15.17 m
  const HD = -A.zN - INSET; // 14.62 m
  const frontInfo = getTowerFrontInfo();
  const swInfo = frontInfo.swWing;
  const zFront = (x) => getTowerFrontZ(x) - INSET / (x < A.swStepX ? swInfo.nz : frontInfo.nz);
  const zFrontW = zFront(-HW);
  const zFrontE = zFront(HW);
  const zFrontSWMain = A.swStepZMain - INSET / frontInfo.nz;
  const zFrontSWWing = A.swStepZWing - INSET / swInfo.nz;
  const neX = A.neX - INSET; // 13.37 m
  const neZ = A.neZ; // -5.99 m
  const basePoly = getTowerFootprintPoly(-INSET);

  // ── Procedural Textures tailored to the 13th-floor reference photos ──
  // 1. Light warm grey-beige modular woven carpet tiles (smooth low-frequency weave to prevent moiré shimmer)
  const f13CarpetTex = makeSignTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#b8b2a5";
    g.fillRect(0, 0, w, h);
    for (let ty = 0; ty < 2; ty++) {
      for (let tx = 0; tx < 2; tx++) {
        const ox = tx * 128;
        const oy = ty * 128;
        const horiz = (tx + ty) % 2 === 0;
        g.fillStyle = horiz ? "#bdb7aa" : "#b3ada0";
        g.fillRect(ox, oy, 128, 128);
        g.strokeStyle = horiz ? "rgba(92,86,74,0.08)" : "rgba(255,250,238,0.08)";
        g.lineWidth = 4;
        for (let i = 8; i < 128; i += 16) {
          g.beginPath();
          if (horiz) { g.moveTo(ox, oy + i); g.lineTo(ox + 128, oy + i); }
          else { g.moveTo(ox + i, oy); g.lineTo(ox + i, oy + 128); }
          g.stroke();
        }
        g.strokeStyle = "rgba(70,66,58,0.16)";
        g.lineWidth = 2;
        g.strokeRect(ox, oy, 128, 128);
      }
    }
  }, { repeat: true });
  f13CarpetTex.repeat.set(2, 2);

  // 2. Cream & taupe veined polished marble tile (Lift Lobby + Entrance Vestibule)
  const f13MarbleTex = makeSignTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#ded8cd";
    g.fillRect(0, 0, w, h);
    for (let k = 0; k < 14; k++) {
      g.strokeStyle = k % 3 === 0 ? "rgba(130,112,86,0.28)" : "rgba(168,156,136,0.22)";
      g.lineWidth = 1.5 + (k % 3) * 1.4;
      g.beginPath();
      let vx = 0;
      let vy = (k * 29) % h;
      g.moveTo(vx, vy);
      for (let s = 1; s <= 7; s++) {
        vx = (s / 7) * w;
        vy += Math.sin(k * 1.7 + s * 1.3) * 18;
        g.lineTo(vx, vy);
      }
      g.stroke();
    }
    g.strokeStyle = "rgba(115,102,86,0.32)";
    g.lineWidth = 2;
    for (let i = 0; i <= w; i += 128) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke();
      g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke();
    }
  }, { repeat: true });
  f13MarbleTex.repeat.set(3, 3);

  // 3. Warm taupe-brown speckled stone floor (Kitchen / Dining)
  const f13KitchenFloorTex = makeSignTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#776b60";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 650; i++) {
      g.fillStyle = i % 3 === 0 ? "rgba(215,204,190,0.08)" : "rgba(44,38,32,0.10)";
      g.fillRect((i * 53) % w, (i * 97 + 17) % h, 3, 3);
    }
  }, { repeat: true });
  f13KitchenFloorTex.repeat.set(2, 2);

  // 4. Matte charcoal-grey architectural grid wall panel
  const f13GreyWallTex = makeSignTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#6c6e6b";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "rgba(32,33,31,0.45)";
    g.lineWidth = 2;
    g.strokeRect(0, 0, w, h);
    g.beginPath(); g.moveTo(0, h * 0.42); g.lineTo(w, h * 0.42); g.stroke();
    g.beginPath(); g.moveTo(w * 0.5, 0); g.lineTo(w * 0.5, h); g.stroke();
  }, { repeat: true });
  f13GreyWallTex.repeat.set(2, 1);

  // 5. Vertical walnut wood-veneer wall panel
  const f13WalnutTex = makeSignTexture(256, 256, (g, w, h) => {
    const shades = ["#6b4c35", "#61442f", "#74543b", "#5d402b"];
    for (let x = 0; x < w; x += 16) {
      g.fillStyle = shades[(x / 16) % shades.length];
      g.fillRect(x, 0, 16, h);
      g.strokeStyle = "rgba(28,18,10,0.28)";
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
    }
  }, { repeat: true });
  f13WalnutTex.repeat.set(3, 1);

  // 6. Bright daylight blue-sky window backdrop with faint city silhouette
  const f13CityTex = makeSignTexture(256, 384, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#8bc2eb");
    grad.addColorStop(0.55, "#cde4f6");
    grad.addColorStop(1, "#e7eff5");
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    const bldgs = [
      [10, 170, 56, 214, "#7ea0be"],
      [78, 128, 66, 256, "#93b0cb"],
      [154, 180, 50, 204, "#7595b2"],
      [212, 146, 42, 238, "#9cb6cf"],
    ];
    for (const [bx, by, bw, bh, bc] of bldgs) {
      g.fillStyle = bc;
      g.fillRect(bx, by, bw, bh);
      g.fillStyle = "rgba(232,246,255,0.52)";
      for (let ry = by + 10; ry < h - 10; ry += 18) {
        for (let rx = bx + 6; rx < bx + bw - 8; rx += 12) {
          g.fillRect(rx, ry, 7, 10);
        }
      }
    }
  });

  // Materials
  const carpetMat = new THREE.MeshStandardMaterial({ map: f13CarpetTex, roughness: 0.92 });
  const marbleMat = new THREE.MeshStandardMaterial({ map: f13MarbleTex, roughness: 0.22, metalness: 0.06 });
  const kitchenFloorMat = new THREE.MeshStandardMaterial({ map: f13KitchenFloorTex, roughness: 0.62 });
  const greyPanelMat = new THREE.MeshStandardMaterial({ map: f13GreyWallTex, roughness: 0.68 });
  const greySolidMat = new THREE.MeshStandardMaterial({ color: "#767a7e", roughness: 0.70 });
  const darkCharcoalMat = new THREE.MeshStandardMaterial({ color: "#36393e", roughness: 0.72 });
  const taupePanelMat = new THREE.MeshStandardMaterial({ color: "#9b968d", roughness: 0.65 });
  const walnutWallMat = new THREE.MeshStandardMaterial({ map: f13WalnutTex, roughness: 0.56 });
  const walnutSolidMat = new THREE.MeshStandardMaterial({ color: "#62432c", roughness: 0.50 });
  const oakDeskMat = new THREE.MeshStandardMaterial({ color: "#d4b78c", roughness: 0.50 });
  const blindMat = new THREE.MeshStandardMaterial({ color: "#d8d5cc", roughness: 0.86, side: THREE.DoubleSide });
  const winGlassMat = new THREE.MeshStandardMaterial({
    map: f13CityTex,
    emissiveMap: f13CityTex,
    emissive: "#b8dcf7",
    emissiveIntensity: 0.28,
    roughness: 0.14,
    metalness: 0.08,
  });
  const champagneColMat = new THREE.MeshStandardMaterial({ color: "#d9c8a1", roughness: 0.18, metalness: 0.20 });
  const greyColMat = new THREE.MeshStandardMaterial({ color: "#8c9096", roughness: 0.66 });
  const burgundyMat = new THREE.MeshStandardMaterial({ color: "#6a1f22", roughness: 0.50 });
  const pinkCabMat = new THREE.MeshStandardMaterial({ color: "#deb5a6", roughness: 0.48 });
  const marbleBackMat = new THREE.MeshStandardMaterial({ color: "#32353a", roughness: 0.24, metalness: 0.12 });
  const cognacMat = new THREE.MeshStandardMaterial({ color: "#c2946d", roughness: 0.56 });
  const terraMat = new THREE.MeshStandardMaterial({ color: "#c48470", roughness: 0.82 });
  const slateBlueMat = new THREE.MeshStandardMaterial({ color: "#34485c", roughness: 0.80 });
  const frostedDivMat = new THREE.MeshPhysicalMaterial({
    color: "#cfd5dc",
    transparent: true,
    opacity: 0.68,
    roughness: 0.34,
    metalness: 0.05,
  });
  const smokedGlassMat = new THREE.MeshPhysicalMaterial({
    color: "#1b1d20",
    transparent: true,
    opacity: 0.62,
    roughness: 0.12,
    metalness: 0.22,
  });
  const mirrorBronzeMat = new THREE.MeshStandardMaterial({ color: "#9c6d42", roughness: 0.14, metalness: 0.90 });
  const silverPlateMat = new THREE.MeshStandardMaterial({ color: "#c9cfd6", roughness: 0.26, metalness: 0.82 });
  const redLedMat = new THREE.MeshStandardMaterial({ color: "#ff4438", emissive: "#ff2a1f", emissiveIntensity: 1.6 });
  const greenExitMat = new THREE.MeshStandardMaterial({ color: "#38d86b", emissive: "#22c55e", emissiveIntensity: 1.4 });
  const redExtMat = new THREE.MeshStandardMaterial({ color: "#c42828", roughness: 0.34, metalness: 0.22 });
  const f13WhiteMat = new THREE.MeshStandardMaterial({ color: "#f2f0eb", roughness: 0.72 });
  const yellowTileMat = new THREE.MeshStandardMaterial({ color: "#c8a24b", roughness: 0.38 });

  // ── Helper: Ergonomic Black Mesh Headrest Chair (or Burgundy High-Back Executive Chair) ──
  const addF13MeshChair = (parent, x, z, rotY = 0, seatColor = "#23262b", withHeadrest = true, tallBack = false, scale = 1.0) => {
    const g = new THREE.Group();
    g.position.set(x, 0.02, z);
    g.rotation.y = rotY;
    if (scale !== 1.0) g.scale.setScalar(scale);
    const fMat = new THREE.MeshStandardMaterial({ color: seatColor, roughness: tallBack ? 0.48 : 0.78 });
    const pMat = cm.blackSteel;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.036, 0.36, 8), pMat);
    hub.position.y = 0.22;
    g.add(hub);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      addBox(g, Math.cos(a) * 0.14, 0.06, Math.sin(a) * 0.14, 0.28, 0.03, 0.03, pMat, { rotY: -a, cast: false });
    }
    addBox(g, 0, 0.42, 0.02, 0.48, 0.06, 0.46, fMat);
    addBox(g, -0.26, 0.46, 0.02, 0.04, 0.18, 0.04, pMat, { cast: false });
    addBox(g, 0.26, 0.46, 0.02, 0.04, 0.18, 0.04, pMat, { cast: false });
    addBox(g, -0.26, 0.64, 0.04, 0.06, 0.025, 0.22, pMat, { cast: false });
    addBox(g, 0.26, 0.64, 0.04, 0.06, 0.025, 0.22, pMat, { cast: false });
    const backH = tallBack ? 0.86 : 0.56;
    addBox(g, 0, 0.46, -0.20, 0.44, backH, 0.055, fMat);
    if (withHeadrest && !tallBack) {
      addBox(g, 0, 1.04, -0.21, 0.06, 0.08, 0.04, pMat, { cast: false });
      addBox(g, 0, 1.11, -0.19, 0.26, 0.12, 0.05, fMat);
    }
    parent.add(g);
    return g;
  };

  // ── Helper: Curved Cognac-Tan Dining Chair (Kitchen) ──
  const addCognacChair = (parent, x, z, rotY = 0) => {
    const g = new THREE.Group();
    g.position.set(x, 0.02, z);
    g.rotation.y = rotY;
    for (const [lx, lz] of [[-0.18, -0.17], [0.18, -0.17], [-0.18, 0.17], [0.18, 0.17]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.011, 0.44, 8), cm.blackSteel);
      leg.position.set(lx, 0.22, lz);
      g.add(leg);
    }
    addBox(g, 0, 0.43, 0.02, 0.44, 0.07, 0.42, cognacMat);
    const backMat = cognacMat.clone();
    backMat.side = THREE.DoubleSide;
    const back = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.34, 12, 1, true, Math.PI * 0.65, Math.PI * 0.7), backMat);
    back.position.set(0, 0.64, 0.02);
    g.add(back);
    parent.add(g);
    return g;
  };

  // ── Helper: Authentic Floor 13 Curved-End Dual-Side Oak Desk Run ──
  const makeStadiumTopGeo = (w, d, h) => {
    const s = new THREE.Shape();
    const hw = w * 0.5;
    const hd = d * 0.5;
    const r = Math.min(0.44, hw * 0.45);
    s.moveTo(-hw + r, -hd);
    s.lineTo(hw - r, -hd);
    s.quadraticCurveTo(hw, -hd, hw, -hd + r);
    s.lineTo(hw, hd - r);
    s.quadraticCurveTo(hw, hd, hw - r, hd);
    s.lineTo(-hw + r, hd);
    s.quadraticCurveTo(-hw, hd, -hw, hd - r);
    s.lineTo(-hw, -hd + r);
    s.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
    const geo = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false });
    geo.rotateX(-Math.PI * 0.5);
    return geo;
  };

  const addF13DeskRun = (cx, cz, lengthZ = 6.4, seatsPerSide = 3, { hasPinkPlush = false, hasApple = false, hasGreenScreen = false } = {}) => {
    const g = new THREE.Group();
    g.position.set(cx, 0.02, cz);
    const wX = 1.80;
    const deskY = 0.86;
    const topH = 0.068;
    const surfY = deskY + topH;
    // Proportionally scaled rounded-end warm oak tabletop matching isometric & office references
    const topMesh = new THREE.Mesh(makeStadiumTopGeo(wX, lengthZ, topH), oakDeskMat);
    topMesh.position.y = deskY;
    topMesh.castShadow = true;
    topMesh.receiveShadow = true;
    g.add(topMesh);
    // Matte-black angled A-frame end legs + center leg
    for (const lz of [-lengthZ * 0.44, 0, lengthZ * 0.44]) {
      for (const sx of [-0.70, 0.70]) {
        const leg = addBox(g, sx, 0, lz, 0.06, deskY + 0.02, 0.06, cm.blackSteel);
        leg.rotation.z = sx < 0 ? -0.15 : 0.15;
      }
      addBox(g, 0, deskY - 0.05, lz, wX - 0.28, 0.05, 0.055, cm.blackSteel, { cast: false });
    }
    // Frosted light-grey acrylic center privacy screen + slim black clamp feet
    addBox(g, 0, surfY, 0, 0.036, 0.46, lengthZ - 0.54, frostedDivMat, { cast: false });
    for (const lz of [-lengthZ * 0.32, 0, lengthZ * 0.32]) {
      addBox(g, 0, surfY, lz, 0.075, 0.06, 0.075, cm.blackSteel, { cast: false });
    }

    const pedMat = new THREE.MeshStandardMaterial({ color: "#4e5257", roughness: 0.55, metalness: 0.22 });
    const monMat = cm.blackSteel;
    const scrCodeTex = makeSignTexture(256, 144, (ctx, w, h) => {
      ctx.fillStyle = hasGreenScreen ? "#102820" : "#161b26";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = hasGreenScreen ? "#1d4b37" : "#2b3954";
      ctx.fillRect(8, 8, 52, h - 16);
      const lineColors = hasGreenScreen
        ? ["#38e882", "#7cf4aa", "#d8ffe6", "#42c87a"]
        : ["#61afef", "#98c379", "#e5c07b", "#c678dd", "#abb2bf"];
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = lineColors[i % lineColors.length];
        ctx.fillRect(72, 18 + i * 14, 48 + ((i * 37) % 108), 5);
      }
    });
    const scrMat = new THREE.MeshStandardMaterial({
      map: scrCodeTex,
      emissiveMap: scrCodeTex,
      emissive: hasGreenScreen ? "#42e88c" : "#a0c4ff",
      emissiveIntensity: hasGreenScreen ? 0.55 : 0.34,
      roughness: 0.22,
    });

    for (const side of [-1, 1]) {
      for (let i = 0; i < seatsPerSide; i++) {
        const sz = -lengthZ * 0.5 + ((i + 0.5) / seatsPerSide) * lengthZ;
        addBox(g, side * 0.56, 0.02, sz + 0.36, 0.42, 0.68, 0.54, pedMat);
        addF13MeshChair(g, side * (wX * 0.5 + 0.34), sz, side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5, "#23262b", true, false, 1.12);
        addBox(g, side * 0.50, surfY + 0.004, sz, 0.42, 0.01, 0.70, darkCharcoalMat, { cast: false });
        const monX = side * 0.24;
        addBox(g, monX, surfY + 0.004, sz, 0.04, 0.18, 0.20, monMat, { cast: false });
        addBox(g, monX, surfY + 0.15, sz, 0.036, 0.42, 0.68, monMat);
        addBox(g, monX + side * 0.021, surfY + 0.175, sz, 0.012, 0.36, 0.62, scrMat, { cast: false });
        if ((i + (side > 0 ? 1 : 0)) % 2 === 0) {
          addBox(g, side * 0.56, surfY + 0.004, sz - 0.40, 0.28, 0.022, 0.40, monMat, { cast: false });
          const lid = addBox(g, side * 0.43, surfY + 0.02, sz - 0.40, 0.022, 0.26, 0.40, monMat, { cast: false });
          lid.rotation.z = side * -0.22;
        }
        if (i === 1 && side === 1) {
          const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.24, 8), new THREE.MeshStandardMaterial({ color: "#7f9c88", roughness: 0.4 }));
          bottle.position.set(side * 0.46, surfY + 0.12, sz + 0.36);
          g.add(bottle);
        }
      }
    }
    if (hasPinkPlush) {
      const plush = new THREE.Group();
      plush.position.set(0.62, surfY + 0.04, -lengthZ * 0.22);
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 10), new THREE.MeshStandardMaterial({ color: "#e5a6c9", roughness: 0.95 }));
      body.scale.set(1.05, 0.36, 1.25);
      plush.add(body);
      for (const ez of [-0.09, 0, 0.09]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 6), new THREE.MeshStandardMaterial({ color: "#4e7db8", roughness: 0.4 }));
        eye.position.set(0.025, 0.088, ez);
        plush.add(eye);
      }
      g.add(plush);
    }
    if (hasApple) {
      const apple = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), new THREE.MeshStandardMaterial({ color: "#c92c2a", roughness: 0.35 }));
      apple.position.set(-0.66, surfY + 0.055, 0.66);
      g.add(apple);
    }

    root.add(g);
    colliders.push({ x: cx, z: cz, hw: wX * 0.5 + 0.16, hd: lengthZ * 0.5 + 0.12 });
  };

  // ── Full-Footprint Base Slab & Floor Zone Finishes ──
  // Lift finished carpet layer cleanly above structural tower slab (y = 0) to eliminate all Z-fighting/flicker
  const carpetSlab = makeSlabMesh(basePoly, 0.022, carpetMat, 0.022);
  carpetSlab.castShadow = false;
  root.add(carpetSlab);
  holoGroup.add(makeEdgeLoop(basePoly, 0.05, "#39e3ff"));
  holoGroup.add(makeEdgeLoop(basePoly, WALL_H, "#39e3ff"));

  const applyStableOverlay = (mesh, customMat = null) => {
    if (customMat) mesh.material = customMat;
    mesh.material.polygonOffset = true;
    mesh.material.polygonOffsetFactor = -2;
    mesh.material.polygonOffsetUnits = -2;
    mesh.castShadow = false;
    root.add(mesh);
  };

  // ── Floor Zone Finishes (Aligned 1:1 to TOWER_ARCH: North Core, NE Staircase Notch, Stacked Lift Lobby, SW Wing) ──
  // Lift Lobby + Entrance Vestibule: Cream-taupe veined marble floor
  applyStableOverlay(makeFloorTintMesh([[A.elevShaftX0, A.elevDoorZ], [A.elevShaftX1, A.elevDoorZ], [A.elevShaftX1, neZ], [A.elevShaftX0, neZ]], "#ddd6ca", 0.036, { roughness: 0.22 }), marbleMat);
  applyStableOverlay(makeFloorTintMesh([[1.6, -9.6], [A.elevShaftX0, -9.6], [A.elevShaftX0, neZ], [1.6, neZ]], "#ddd6ca", 0.036, { roughness: 0.22 }), marbleMat);
  // WC (Restrooms 5 & 6) cream ceramic tile
  applyStableOverlay(makeFloorTintMesh([[1.6, -HD], [A.elevShaftX0, -HD], [A.elevShaftX0, -9.6], [1.6, -9.6]], "#d9d0c0", 0.038, { roughness: 0.32 }));
  // Kitchen warm taupe-brown speckled stone floor (NW corner: x: -HW..-8.4, z: -HD..neZ)
  applyStableOverlay(makeFloorTintMesh([[-HW, -HD], [-8.4, -HD], [-8.4, neZ], [-HW, neZ]], "#776b60", 0.038, { roughness: 0.62 }), kitchenFloorMat);
  // Meeting Room 1 (deep slate-blue) & Meeting Room 2 (warm terracotta) carpet zones
  applyStableOverlay(makeFloorTintMesh([[-4.6, -HD], [-0.8, -HD], [-0.8, -9.6], [-4.6, -9.6]], "#3f4b58", 0.038, { roughness: 0.9 }));
  applyStableOverlay(makeFloorTintMesh([[-8.4, -HD], [-4.6, -HD], [-4.6, -9.6], [-8.4, -9.6]], "#7d4b42", 0.038, { roughness: 0.9 }));
  // Adjacent East neighboring tenant suite (x: +6.0..+HW, z: neZ..zFront(x))
  applyStableOverlay(
    makeFloorTintMesh(
      [[6.0, neZ], [HW, neZ], [HW, zFrontE], [6.0, zFront(6.0)]],
      "#a6a49e",
      0.032,
      { roughness: 0.88 },
    ),
  );

  // ── Exact 8-Vertex Outer Perimeter Walls Matching Tower Exterior Facade ──
  // 1. Straight North (-Z) back core wall (-HW..-HD -> neX..-HD)
  addWallSeg(root, -HW, -HD, neX, -HD, WALL_H, 0.24, greySolidMat, { colliders });

  // 2. West (-X) perimeter wall matching exterior West Kitchen panoramic window bay (z = -12.14..-8.29) + solid ACP flanks
  addWallSeg(root, -HW, -HD, -HW, A.westWinZ0, WALL_H, 0.24, greySolidMat, { colliders });
  addGlassWallSeg(root, -HW, A.westWinZ0, -HW, A.westWinZ1, WALL_H, cm.glass, cm.blackSteel);
  {
    const winMidZ = (A.westWinZ0 + A.westWinZ1) * 0.5;
    const winLen = A.westWinZ1 - A.westWinZ0;
    addBox(root, -HW + 0.05, 0.48, winMidZ, 0.02, WALL_H - 0.54, winLen - 0.08, winGlassMat, { cast: false });
    addBox(root, -HW + 0.11, 0.02, winMidZ, 0.14, 0.48, winLen, f13WhiteMat, { cast: false });
    addBox(root, -HW + 0.15, WALL_H * 0.52, winMidZ, 0.03, WALL_H * 0.42, winLen - 0.10, blindMat, { cast: false });
  }
  addWallSeg(root, -HW, A.westWinZ1, -HW, zFrontW, WALL_H, 0.24, greySolidMat, { colliders });

  // 3. NE Staircase Setback Notch + East (+X) Panoramic Curtain Wall
  addWallSeg(root, neX, -HD, neX, neZ, WALL_H, 0.24, greySolidMat, { colliders });
  addGlassWallSeg(frontGroup, neX, neZ, HW, neZ, WALL_H, cm.glass, cm.blackSteel);
  addGlassWallSeg(frontGroup, HW, neZ, HW, zFrontE, WALL_H, cm.glass, cm.blackSteel);

  // 4. Main Angled South (+Z) Panoramic Window Curtain Wall ((swStepX, zFrontSWMain) -> (HW, zFrontE))
  addGlassWallSeg(frontGroup, A.swStepX, zFrontSWMain, HW, zFrontE, WALL_H, cm.glass, cm.blackSteel);
  addWallSeg(root, A.swStepX, zFrontSWMain, HW, zFrontE, 0.38, 0.16, f13WhiteMat);
  // SW glass step-in return ((swStepX, zFrontSWMain) -> (swStepX, zFrontSWWing))
  addGlassWallSeg(frontGroup, A.swStepX, zFrontSWMain, A.swStepX, zFrontSWWing, WALL_H, cm.glass, cm.blackSteel);
  {
    const sDx = HW - A.swStepX;
    const sDz = zFrontE - zFrontSWMain;
    const sLen = Math.hypot(sDx, sDz);
    const sG = new THREE.Group();
    sG.position.set((A.swStepX + HW) * 0.5, 0, (zFrontSWMain + zFrontE) * 0.5);
    sG.rotation.y = frontInfo.rotY;
    const bayCount = 7;
    const bayW = (sLen - 0.4) / bayCount;
    const dropFracs = [0.36, 0.52, 0.40, 0.60, 0.44, 0.54, 0.38];
    for (let i = 0; i < bayCount; i++) {
      const bx = -sLen * 0.5 + 0.2 + (i + 0.5) * bayW;
      const bh = (WALL_H - 0.56) * dropFracs[i % dropFracs.length];
      addBox(sG, bx, WALL_H - 0.08 - bh, -0.14, bayW - 0.12, bh, 0.03, blindMat, { cast: false });
      addBox(sG, bx, WALL_H - 0.10, -0.15, bayW - 0.06, 0.08, 0.06, f13WhiteMat, { cast: false });
    }
    frontGroup.add(sG);
  }

  // ── East Demising Wall Separating Neighboring Suite (x = +6.0, z: neZ..zFront(6.0)) ──
  const demisingZ1 = zFront(6.0);
  addWallSeg(root, 6.0, neZ, 6.0, demisingZ1, WALL_H, 0.24, greyPanelMat, { colliders });

  // ── Angled South-West Walnut Feature Wall + Burgundy Credenza + Smoked-Glass Cabinet + Award Shelves ──
  // Positioned flush along the exact SW angled wing ((-HW, zFrontW) -> (swStepX, zFrontSWWing))!
  {
    const swX0 = -HW;
    const swX1 = A.swStepX;
    const swZ0 = zFrontW;
    const swZ1 = zFrontSWWing;
    const swLen = Math.hypot(swX1 - swX0, swZ1 - swZ0);
    const swG = new THREE.Group();
    swG.position.set((swX0 + swX1) * 0.5, 0, (swZ0 + swZ1) * 0.5);
    swG.rotation.y = swInfo.rotY;

    // Full-height vertical walnut-slatted interior feature wall (faces -Z into the open studio)
    addBox(swG, 0, 0.02, -0.11, swLen, WALL_H - 0.02, 0.22, walnutWallMat);
    // Burgundy low credenza running cleanly along the angled walnut wall
    addBox(swG, 0, 0.02, -0.51, 6.10, 0.88, 0.58, burgundyMat);
    // 4-door dark-charcoal smoked-glass upper wall cabinet (East half, beside the grey pier)
    addBox(swG, 1.34, 1.94, -0.39, 3.16, 1.42, 0.36, darkCharcoalMat);
    for (let i = 0; i < 4; i++) {
      addBox(swG, 0.20 + i * 0.76, 1.96, -0.58, 0.71, 1.36, 0.03, smokedGlassMat, { cast: false });
    }
    // White laser printer + blue Double A boxes + small awards on credenza top
    addBox(swG, -0.82, 0.90, -0.50, 0.54, 0.36, 0.44, f13WhiteMat);
    addBox(swG, -1.62, 0.90, -0.50, 0.34, 0.30, 0.30, new THREE.MeshStandardMaterial({ color: "#1d5ec4", roughness: 0.45 }));
    addBox(swG, -0.14, 0.90, -0.50, 0.34, 0.32, 0.30, new THREE.MeshStandardMaterial({ color: "#2272e0", roughness: 0.45 }));
    for (let i = 0; i < 5; i++) {
      addBox(swG, 0.72 + i * 0.48, 0.90, -0.44, 0.22, 0.28, 0.06, f13WhiteMat, { cast: false });
    }
    // 2 floating dark walnut award shelves with framed plaques (West half, beside the window & palm)
    for (const sy of [1.72, 2.34]) {
      addBox(swG, -1.66, sy, -0.34, 2.66, 0.055, 0.26, walnutSolidMat, { cast: false });
      for (let i = 0; i < 4; i++) {
        addBox(swG, -2.64 + i * 0.65, sy + 0.055, -0.32, 0.26, 0.34 + (i % 2) * 0.08, 0.05, i % 2 === 0 ? cm.blackSteel : f13WhiteMat, { cast: false });
      }
    }
    root.add(swG);

    for (const frac of [0.18, 0.50, 0.82]) {
      const cxC = swX0 + (swX1 - swX0) * frac;
      const czC = zFront(cxC) - 0.52;
      colliders.push({ x: cxC, z: czC, hw: 1.15, hd: 0.42 });
    }
  }

  // ── Architectural Step-Notch Pier & Structural Columns (Aligned to TOWER_ARCH master grid!) ──
  // 1. Prominent square structural column centered symmetrically between the two pairs of window-side desks
  const colMidX = -1.75;
  const colMidZ = zFront(colMidX) - 1.95;
  addBox(root, colMidX, 0.02, colMidZ, 0.76, WALL_H, 0.76, greyColMat);
  colliders.push({ x: colMidX, z: colMidZ, hw: 0.42, hd: 0.42 });
  // (Champagne-beige column at [4.71, 7.86] removed per floor layout update)
  // 3. Architectural window step-notch pier at exact TOWER_ARCH SW step-in coordinate [-8.59, 2.72]
  addBox(root, -8.59, 0.02, 2.72, 0.70, WALL_H, 0.90, greyColMat);
  colliders.push({ x: -8.59, z: 2.72, hw: 0.38, hd: 0.48 });
  // 4. Stacked structural grid columns matching Floors 1, 2, and 14
  for (const [cxG, czG] of [[-15.0, neZ], [-8.59, neZ], [4.71, neZ], [13.55, 2.54], [13.55, 11.53]]) {
    addBox(root, cxG, 0.02, czG, 0.70, WALL_H, 0.70, greyColMat);
  }

  // ── 1. NE Core Staircase / Mechanical Shaft (Exact TOWER_ARCH: x: 9.81..13.37, z: -14.62..-5.99) ──
  addWallSeg(root, A.stairX0, neZ, neX, neZ, WALL_H, 0.24, greyPanelMat, { colliders });
  addWallSeg(root, A.stairX0, -HD, A.stairX0, neZ, WALL_H, 0.24, greyPanelMat, { colliders });

  // ── 2. Stacked Lift Lobby (Exact TOWER_ARCH: x: 4.71..9.81, doors at z = -10.67 — Stacks Directly Over Floors 1 & 2, Under Floor 14!) ──
  const f13LiftMidX = (A.liftBX + A.liftAX) * 0.5; // 7.28
  addWallSeg(root, A.elevShaftX0, -HD, A.elevShaftX0, A.elevDoorZ, WALL_H, 0.24, greyPanelMat, { colliders });
  addWallSeg(root, A.elevShaftX0, A.elevDoorZ, A.liftBX - 0.82, A.elevDoorZ, WALL_H, 0.24, greyPanelMat);
  addWallSeg(root, A.liftBX + 0.82, A.elevDoorZ, A.liftAX - 0.82, A.elevDoorZ, WALL_H, 0.24, greyPanelMat);
  addWallSeg(root, A.liftAX + 0.82, A.elevDoorZ, A.elevShaftX1, A.elevDoorZ, WALL_H, 0.24, greyPanelMat);
  addWallSeg(root, A.elevShaftX0, neZ, A.elevShaftX1, neZ, WALL_H, 0.24, greyPanelMat, { colliders });
  add3DElevatorDoor(root, A.liftAX, A.elevDoorZ, 1.56, 0, "LIFT A", cm, {
    openFrac: 0.24,
    glassDoors: false,
    doorColor: "#9e6e42",
    shaftD: 0.24,
  });
  add3DElevatorDoor(root, A.liftBX, A.elevDoorZ, 1.56, 0, "LIFT B", cm, {
    openFrac: 0,
    glassDoors: false,
    doorColor: "#9e6e42",
    shaftD: 0.24,
  });
  for (const lx of [A.liftAX, A.liftBX]) {
    addBox(root, lx, 2.74, A.elevDoorZ + 0.04, 1.88, 0.84, 0.14, mirrorBronzeMat, { cast: false });
  }
  addBox(root, f13LiftMidX, 1.18, A.elevDoorZ + 0.14, 0.18, 0.36, 0.06, silverPlateMat, { cast: false });
  addBox(root, f13LiftMidX, 1.40, A.elevDoorZ + 0.19, 0.045, 0.045, 0.02, redLedMat, { cast: false });
  for (const sx of [f13LiftMidX - 0.42, f13LiftMidX + 0.42]) {
    addBox(root, sx, 1.72, A.elevDoorZ + 0.14, 0.07, 0.56, 0.06, cm.warmLed, { cast: false });
  }

  // Walnut entrance divider wall (x = 4.71): open vestibule passage (z: -8.9..-6.7)
  addWallSeg(root, A.elevShaftX0, neZ, A.elevShaftX0, -6.7, WALL_H, 0.22, walnutWallMat, { colliders });
  addWallSeg(root, A.elevShaftX0, -8.9, A.elevShaftX0, A.elevDoorZ, WALL_H, 0.22, walnutWallMat, { colliders });
  addBox(root, A.elevShaftX0, 2.58, -7.8, 0.14, 0.12, 2.2, walnutSolidMat);
  addBox(root, A.elevShaftX0, 2.70, -7.8, 0.04, WALL_H - 2.76, 2.14, cm.glass, { cast: false });

  // Iconic Framed "THE WALL STREET JOURNAL · Mongolia's First Forex Billionaire" Mirror RIGHT NEXT TO THE ELEVATOR on East face of walnut wall (z = -10.67..-8.9, Photo 13!)
  {
    const mX = A.elevShaftX0 + 0.122;
    const mZ = -9.78;
    const mW = 1.18;
    const mH = 2.02;
    const mCY = 1.44;
    const mFrameMat = new THREE.MeshStandardMaterial({ color: "#dfe2e6", roughness: 0.34, metalness: 0.28 });
    // 3D mitered silver-white rectangular mirror frame surround
    addBox(root, mX, mCY + mH * 0.5 - 0.05, mZ, 0.042, 0.052, mW, mFrameMat, { cast: false });
    addBox(root, mX, mCY - mH * 0.5, mZ, 0.042, 0.052, mW, mFrameMat, { cast: false });
    addBox(root, mX, mCY - mH * 0.5, mZ - mW * 0.5 + 0.026, 0.042, mH, 0.052, mFrameMat, { cast: false });
    addBox(root, mX, mCY - mH * 0.5, mZ + mW * 0.5 - 0.026, 0.042, mH, 0.052, mFrameMat, { cast: false });

    const wsjMirrorTex = makeSignTexture(512, 840, (g, w, h) => {
      // Realistic warm bronze elevator lobby mirror reflection gradient
      const bg = g.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, "#cfd4d8");
      bg.addColorStop(0.28, "#8e949a");
      bg.addColorStop(0.55, "#b7b2ac");
      bg.addColorStop(0.82, "#6e7278");
      bg.addColorStop(1, "#adb3b8");
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      // Subtle reflected warm bronze elevator portal silhouette in center of mirror glass (Photo 13!)
      const elevRef = g.createLinearGradient(w * 0.26, 0, w * 0.74, h);
      elevRef.addColorStop(0, "rgba(104,68,42,0.42)");
      elevRef.addColorStop(0.5, "rgba(156,112,72,0.28)");
      elevRef.addColorStop(1, "rgba(72,48,30,0.46)");
      g.fillStyle = elevRef;
      g.fillRect(w * 0.25, h * 0.06, w * 0.50, h * 0.88);
      // Subtle diagonal glass specular sheen bands
      g.fillStyle = "rgba(255,255,255,0.16)";
      g.beginPath();
      g.moveTo(0, h * 0.14); g.lineTo(w, 0); g.lineTo(w, h * 0.16); g.lineTo(0, h * 0.30);
      g.closePath(); g.fill();
      g.fillStyle = "rgba(255,255,255,0.10)";
      g.beginPath();
      g.moveTo(0, h * 0.62); g.lineTo(w, h * 0.44); g.lineTo(w, h * 0.54); g.lineTo(0, h * 0.72);
      g.closePath(); g.fill();
      // Crisp etched serif masthead across top: "THE WALL STREET JOURNAL"
      g.fillStyle = "rgba(244,246,248,0.88)";
      g.font = "700 34px Georgia, 'Times New Roman', serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("THE WALL STREET JOURNAL", w * 0.5, 68);
      // Crisp subtle serif caption near bottom: "Mongolia's First / Forex Billionaire"
      g.fillStyle = "rgba(240,242,245,0.78)";
      g.font = "700 24px Georgia, 'Times New Roman', serif";
      g.fillText("Mongolia's First", w * 0.5, h - 76);
      g.fillStyle = "rgba(44,46,50,0.74)";
      g.fillText("Forex Billionaire", w * 0.5, h - 46);
    });
    const wsjMirrorMat = new THREE.MeshStandardMaterial({
      map: wsjMirrorTex,
      roughness: 0.07,
      metalness: 0.88,
      envMapIntensity: 1.4,
    });
    const mirrorMesh = new THREE.Mesh(new THREE.PlaneGeometry(mW - 0.10, mH - 0.10), wsjMirrorMat);
    mirrorMesh.position.set(mX + 0.014, mCY, mZ);
    mirrorMesh.rotation.y = Math.PI * 0.5;
    root.add(mirrorMesh);

    // White louvered rectangular HVAC vent grille high above the mirror on upper-right walnut panel (Photo 13!)
    const ventZ = -10.16;
    const ventY = 2.94;
    addBox(root, mX, ventY - 0.17, ventZ, 0.03, 0.34, 0.54, f13WhiteMat, { cast: false });
    for (let s = 0; s < 8; s++) {
      addBox(root, mX + 0.018, ventY - 0.12 + s * 0.034, ventZ, 0.01, 0.012, 0.44, silverPlateMat, { cast: false });
    }
  }

  // ── 3. Entrance Vestibule (x: +1.6..+4.71, z: -9.6..neZ) — Real "TechPack" Wall Logo + Frosted "EM / POWER iNTEL." Glass Door ──
  addWallSeg(root, 1.6, -9.6, 1.6, neZ, WALL_H, 0.22, greyPanelMat, { colliders });
  const tp13Tex = makeLogoBannerTexture(
    1024,
    384,
    null,
    [{ url: "/assets/logos/techpack.png", cx: 512, cy: 192, maxW: 920, maxH: 300, dropShadow: true }],
  );
  const tp13Mat = new THREE.MeshStandardMaterial({
    map: tp13Tex,
    transparent: true,
    roughness: 0.36,
    metalness: 0.18,
    depthWrite: false,
  });
  const tp13Plane = new THREE.Mesh(new THREE.PlaneGeometry(2.45, 0.92), tp13Mat);
  tp13Plane.position.set(1.735, 1.78, -7.8);
  tp13Plane.rotation.y = Math.PI * 0.5;
  root.add(tp13Plane);
  interactives.push({
    floor: 13, x: 3.15, z: -7.8,
    label: "TechPack мэндчилгээний хана",
    message: "TechPack · MCS Software Group-д тавтай морил (13-р давхар).",
    soundKind: "chime",
  });

  // South Vestibule Wall (z = neZ): Sleek Matte-Grey Framed Frosted "EM + POWER iNTEL." Glass Doorway (Photo 12!)
  addWallSeg(root, A.elevShaftX0, neZ, 4.15, neZ, WALL_H, 0.22, greyPanelMat, { colliders });
  addWallSeg(root, 2.15, neZ, 1.6, neZ, WALL_H, 0.22, greyPanelMat, { colliders });
  addBox(root, 3.15, 2.54, neZ, 2.0, WALL_H - 2.54, 0.22, greySolidMat);
  // Crisp brushed satin-silver/matte-grey door jambs & lintel matching Photo 12 (no artificial blue frame!)
  const entJambMat = new THREE.MeshStandardMaterial({ color: "#b6b9bc", roughness: 0.42, metalness: 0.22 });
  addBox(root, 3.15, 2.50, neZ, 2.02, 0.06, 0.24, entJambMat, { cast: false });
  addBox(root, 2.16, 0.02, neZ, 0.055, 2.50, 0.24, entJambMat, { cast: false });
  addBox(root, 4.14, 0.02, neZ, 0.055, 2.50, 0.24, entJambMat, { cast: false });
  // Clear glass door sheet + horizontal frosted white privacy film carrying REAL EM & POWER iNTEL. logos (Photo 12!)
  addBox(root, 3.15, 0.02, neZ, 1.92, 2.48, 0.022, cm.glass, { cast: false });
  const emDoorTex = makeLogoBannerTexture(
    768,
    480,
    (g, w, h) => {
      g.fillStyle = "rgba(228,232,234,0.86)";
      g.fillRect(0, 0, w, h);
      g.fillStyle = "rgba(255,255,255,0.22)";
      g.fillRect(0, 0, w, 5);
      g.fillRect(0, h - 5, w, 5);
    },
    [
      { url: "/assets/logos/em.png", cx: 215, cy: 240, maxW: 265, maxH: 180, alpha: 0.92 },
      { url: "/assets/logos/power_intel.png", cx: 545, cy: 242, maxW: 300, maxH: 185, alpha: 0.92 },
    ],
  );
  const emDoorMat = new THREE.MeshStandardMaterial({
    map: emDoorTex,
    transparent: true,
    opacity: 0.92,
    roughness: 0.46,
    metalness: 0.04,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const emBand = new THREE.Mesh(new THREE.PlaneGeometry(1.90, 1.18), emDoorMat);
  emBand.position.set(3.15, 1.44, neZ - 0.022);
  emBand.rotation.y = Math.PI;
  root.add(emBand);
  // Subtle dark-grey rectangular entry doormat flush inside threshold (Photo 12!)
  addBox(root, 3.15, 0.042, neZ + 0.62, 1.05, 0.008, 0.68, new THREE.MeshStandardMaterial({ color: "#767a7e", roughness: 0.96 }), { cast: false });
  // Biometric keypad mounted cleanly on the grey wall to the left of the door (Photo 12!)
  addBox(root, 4.42, 1.24, neZ - 0.14, 0.14, 0.26, 0.06, cm.blackSteel, { cast: false });
  addBox(root, 4.42, 1.28, neZ - 0.18, 0.09, 0.14, 0.015, new THREE.MeshStandardMaterial({ color: "#39a8ff", emissive: "#1f78d8", emissiveIntensity: 0.9 }), { cast: false });

  // North Vestibule Wall (z = -9.6): doorway into WC (Restrooms 5 & 6)
  addWallSeg(root, A.elevShaftX0, -9.6, 3.85, -9.6, WALL_H, 0.20, greyPanelMat, { colliders });
  addWallSeg(root, 2.45, -9.6, 1.6, -9.6, WALL_H, 0.20, greyPanelMat, { colliders });
  addBox(root, 3.15, 2.52, -9.6, 1.4, WALL_H - 2.52, 0.20, greySolidMat);
  addWallSeg(root, 1.6, -9.6, 1.6, -HD, WALL_H, 0.18, f13WhiteMat);
  addWallSeg(root, 3.15, -11.4, 3.15, -HD, WALL_H * 0.72, 0.14, darkCharcoalMat);
  addBox(root, A.elevShaftX0 - 0.14, 0.85, -12.1, 0.05, 0.48, 3.4, yellowTileMat, { cast: false });
  addBox(root, A.elevShaftX0 - 0.52, 0.56, -12.1, 0.52, 0.36, 1.00, walnutSolidMat);
  addBox(root, A.elevShaftX0 - 0.52, 0.92, -12.1, 0.46, 0.08, 0.94, f13WhiteMat);
  addBox(root, A.elevShaftX0 - 0.18, 1.24, -12.1, 0.04, 0.96, 0.90, silverPlateMat, { cast: false });
  addBox(root, 2.35, 1.15, -HD + 0.18, 1.2, 1.65, 0.08, winGlassMat, { cast: false });

  // ── 4. Dressing Room 7 (x: -0.8..+1.6, z: -HD..neZ) ──
  addWallSeg(root, 1.6, neZ, 0.75, neZ, WALL_H, 0.22, greyPanelMat, { colliders });
  addWallSeg(root, -0.3, neZ, -0.8, neZ, WALL_H, 0.22, greyPanelMat, { colliders });
  addBox(root, 0.22, 2.52, neZ, 1.05, WALL_H - 2.52, 0.22, greySolidMat);
  const drDoor = addBox(root, 0.45, 0.02, neZ - 0.55, 0.06, 2.48, 1.02, darkCharcoalMat);
  drDoor.rotation.y = -0.55;
  const trBin = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.36, 10), cm.blackSteel);
  trBin.position.set(1.28, 0.20, neZ + 0.30);
  root.add(trBin);
  addWallSeg(root, -0.8, neZ, -0.8, -9.6, WALL_H, 0.22, walnutWallMat, { colliders });
  addWallSeg(root, -0.8, -9.6, -0.8, -HD, WALL_H, 0.22, darkCharcoalMat, { colliders });
  // L-shaped oak lower cabinet bench + charcoal leather cushion + hanging winter coats + upper storage boxes
  addBox(root, 1.24, 0.02, -10.5, 0.54, 0.44, 6.4, oakDeskMat);
  addBox(root, 1.24, 0.46, -10.5, 0.52, 0.10, 6.3, darkCharcoalMat);
  addBox(root, 0.40, 0.02, -HD + 0.48, 1.9, 0.44, 0.58, oakDeskMat);
  addBox(root, 0.40, 0.46, -HD + 0.48, 1.8, 0.10, 0.56, darkCharcoalMat);
  addBox(root, 1.32, 1.98, -10.6, 0.04, 0.04, 5.0, silverPlateMat, { cast: false });
  const coatColors = ["#1c1e22", "#262c34", "#c9baa2", "#20242b", "#454a52", "#1a1c20", "#8d9298", "#1e2024"];
  coatColors.forEach((cc, i) => {
    addBox(root, 1.22, 0.86, -8.2 - i * 0.58, 0.24, 1.08, 0.42, new THREE.MeshStandardMaterial({ color: cc, roughness: 0.86 }));
  });
  addBox(root, 1.26, 2.18, -10.6, 0.50, 0.04, 5.4, darkCharcoalMat, { cast: false });
  const boxMat = new THREE.MeshStandardMaterial({ color: "#b6926a", roughness: 0.88 });
  for (let i = 0; i < 6; i++) {
    addBox(root, 1.24, 2.22, -8.2 - i * 0.88, 0.38, 0.48 + (i % 2) * 0.14, 0.62, boxMat, { cast: false });
  }
  addBox(root, -0.44, 0.52, neZ - 0.16, 0.62, 1.72, 0.03, silverPlateMat, { cast: false });
  for (let i = 0; i < 3; i++) {
    const ext = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.48, 10), redExtMat);
    ext.position.set(-1.12 - i * 0.28, 0.26, neZ - 0.22);
    root.add(ext);
  }

  // ── 5. Foosball & Game Corner (x: -3.4..-0.8, z: -9.6..-5.4 — exact "Foosball" zone on plan!) ──
  const ppMat = new THREE.MeshStandardMaterial({ color: "#1e4ba6", roughness: 0.48 });
  addBox(root, -1.06, 0.06, -7.5, 0.14, 1.56, 2.15, ppMat);
  addBox(root, -1.14, 0.06, -7.5, 0.02, 1.56, 0.05, f13WhiteMat, { cast: false });
  const certRows = [
    { y: 3.12, zs: [-7.15, -7.85] },
    { y: 2.58, zs: [-6.80, -7.50, -8.20] },
    { y: 2.04, zs: [-6.55, -7.18, -7.82, -8.45] },
  ];
  for (const row of certRows) {
    for (const cz of row.zs) {
      addBox(root, -0.93, row.y - 0.16, cz, 0.03, 0.34, 0.44, f13WhiteMat, { cast: false });
      addBox(root, -0.95, row.y - 0.11, cz, 0.015, 0.24, 0.34, taupePanelMat, { cast: false });
    }
  }
  const fbX = -2.25;
  const fbZ = -7.5;
  const fbBodyMat = new THREE.MeshStandardMaterial({ color: "#5c2b24", roughness: 0.46 });
  addBox(root, fbX, 0.66, fbZ, 0.88, 0.24, 1.54, fbBodyMat);
  addBox(root, fbX, 0.90, fbZ, 0.78, 0.04, 1.42, new THREE.MeshStandardMaterial({ color: "#2d8649", roughness: 0.56 }));
  for (const [lx, lz] of [[-0.36, -0.60], [0.36, -0.60], [-0.36, 0.60], [0.36, 0.60]]) {
    const leg = addBox(root, fbX + lx, 0, fbZ + lz, 0.08, 0.68, 0.10, cm.blackSteel);
    leg.rotation.z = lx < 0 ? 0.14 : -0.14;
  }
  for (let i = -2; i <= 2; i++) {
    addBox(root, fbX, 0.95, fbZ + i * 0.25, 1.24, 0.024, 0.024, silverPlateMat, { cast: false });
  }
  colliders.push({ x: fbX, z: fbZ, hw: 0.55, hd: 0.85 });
  interactives.push({
    floor: 13, x: fbX - 1.1, z: fbZ,
    label: "Ширээний хөл бөмбөг тоглох",
    message: "Гоол! 13-р давхрын хөл бөмбөгийн ширээнд богино завсарлага.",
    soundKind: "arcade",
  });

  // ── 6. Meeting Rooms 1 & 2 (x: -8.4..-0.8, z: -HD..-9.6) ──
  // Meeting Room 1 (East, Deep Slate-Blue interior, x: -4.6..-0.8, z: -HD..-9.6)
  addGlassWallSeg(root, -4.6, -9.6, -0.8, -9.6, WALL_H, cm.glass, cm.blackSteel);
  addWallSeg(root, -4.6, -9.6, -4.6, -HD, WALL_H, 0.16, slateBlueMat, { colliders });
  addWallSeg(root, -0.92, -9.6, -0.92, -HD, WALL_H, 0.08, slateBlueMat);
  addBox(root, -1.04, 0.92, -12.1, 0.06, 1.65, 1.65, darkCharcoalMat, { cast: false });
  addBox(root, -1.10, 1.18, -12.1, 0.05, 0.82, 1.38, cm.blackSteel);
  // Table rotated 90 deg (East-West) and aligned directly adjacent to East TV wall
  addBox(root, -2.37, 0.72, -12.1, 2.50, 0.06, 1.16, darkCharcoalMat);
  for (const lx of [-1.37, -3.37]) {
    addBox(root, lx, 0.02, -12.1, 0.08, 0.70, 0.80, cm.blackSteel);
  }
  for (const cx of [-1.80, -2.94]) {
    addF13MeshChair(root, cx, -12.96, 0, "#23262b", false);
    addF13MeshChair(root, cx, -11.24, Math.PI, "#23262b", false);
  }
  addBox(root, -2.75, 1.15, -HD + 0.18, 1.8, 1.65, 0.08, winGlassMat, { cast: false });
  colliders.push({ x: -2.37, z: -12.1, hw: 1.32, hd: 0.70 });

  // Meeting Room 2 (West, Warm Terracotta / Coral-Peach interior, x: -8.4..-4.6, z: -HD..-9.6)
  addGlassWallSeg(root, -8.4, -9.6, -4.6, -9.6, WALL_H, cm.glass, cm.blackSteel);
  addWallSeg(root, -4.72, -9.6, -4.72, -HD, WALL_H, 0.08, terraMat);
  addWallSeg(root, -8.28, -9.6, -8.28, -HD, WALL_H, 0.08, terraMat);
  addBox(root, -8.16, 0.92, -12.1, 0.06, 1.65, 1.65, darkCharcoalMat, { cast: false });
  addBox(root, -8.10, 1.18, -12.1, 0.05, 0.82, 1.38, cm.blackSteel);
  // Table rotated 90 deg (East-West) and aligned directly adjacent to West TV wall
  addBox(root, -6.83, 0.72, -12.1, 2.50, 0.06, 1.16, darkCharcoalMat);
  for (const lx of [-7.83, -5.83]) {
    addBox(root, lx, 0.02, -12.1, 0.08, 0.70, 0.80, cm.blackSteel);
  }
  for (const cx of [-7.40, -6.26]) {
    addF13MeshChair(root, cx, -12.96, 0, "#23262b", false);
    addF13MeshChair(root, cx, -11.24, Math.PI, "#23262b", false);
  }
  addBox(root, -6.50, 1.15, -HD + 0.18, 1.8, 1.65, 0.08, winGlassMat, { cast: false });
  colliders.push({ x: -6.83, z: -12.1, hw: 1.32, hd: 0.70 });

  // ── 7. Kitchen & Dining / Meeting Room (NW corner: x: -HW..-8.4, z: -HD..-5.4) ──
  // East boundary wall (x = -8.4): open corridor doorway (z: -7.55..-5.55) + taupe-grey paneled solid wall (z: -HD..-7.55)
  addWallSeg(root, -8.4, -7.55, -8.4, -HD, WALL_H, 0.22, taupePanelMat, { colliders });
  addBox(root, -8.4, 2.54, -6.55, 0.22, WALL_H - 2.54, 2.0, taupePanelMat);

  // Subtle wall-matching grey fire-exit door + glowing "EXIT" sign on North-West Kitchen wall (x = -13.6)
  {
    const exDoorX = -13.6;
    const exDoorZ = -HD + 0.145;
    const subtleDoorMat = new THREE.MeshStandardMaterial({ color: "#707478", roughness: 0.66 });
    const subtleFrameMat = new THREE.MeshStandardMaterial({ color: "#5e6266", roughness: 0.62 });
    // Slim perimeter door frame + flush grey door panel
    addBox(root, exDoorX, 0.02, exDoorZ - 0.01, 1.14, 2.36, 0.035, subtleFrameMat, { cast: false });
    addBox(root, exDoorX, 0.02, exDoorZ + 0.006, 1.04, 2.30, 0.04, subtleDoorMat, { cast: false });
    // Sleek satin-silver lever handle & escutcheon
    addBox(root, exDoorX + 0.40, 1.01, exDoorZ + 0.034, 0.045, 0.12, 0.015, silverPlateMat, { cast: false });
    addBox(root, exDoorX + 0.35, 1.04, exDoorZ + 0.056, 0.13, 0.024, 0.022, silverPlateMat, { cast: false });
    // Glowing green "EXIT" sign mounted directly above the door
    const f13ExitTex = makeSignTexture(256, 108, (g, w, h) => {
      g.fillStyle = "#188f46";
      g.fillRect(0, 0, w, h);
      g.strokeStyle = "#d8ffe6";
      g.lineWidth = 6;
      g.strokeRect(5, 5, w - 10, h - 10);
      g.fillStyle = "#ffffff";
      g.font = "800 58px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("EXIT", w * 0.5, h * 0.53);
    });
    addBox(root, exDoorX, 2.54, exDoorZ + 0.012, 0.60, 0.25, 0.045, greenExitMat, { cast: false });
    addSignPlane(root, 0.58, 0.23, f13ExitTex, exDoorX, 2.665, exDoorZ + 0.038, 0, true);
  }

  // South Partition Wall (z = neZ = -5.99, aligned to master structural spine): glass | walnut + TV | glass
  addGlassWallSeg(root, -8.4, neZ, -10.1, neZ, WALL_H, cm.glass, cm.blackSteel);
  addWallSeg(root, -10.1, neZ, -13.2, neZ, WALL_H, 0.22, walnutWallMat, { colliders });
  addGlassWallSeg(root, -13.2, neZ, -HW, neZ, WALL_H, cm.glass, cm.blackSteel);
  // Black PUSH recycling bin & rolling presentation TV strictly INSIDE the Kitchen (z <= -6.3)
  addBox(root, -10.45, 0.02, neZ - 0.36, 0.36, 0.68, 0.36, cm.blackSteel);
  addRollingTV(root, -12.6, neZ - 0.62, Math.PI, cm);
  colliders.push({ x: -12.6, z: neZ - 0.62, hw: 0.88, hd: 0.38 });

  // Blush-pink Kitchen Cabinetry Wall aligned flush against the East Kitchen partition wall (x = -8.51 interior face),
  // facing West (-X) into the Kitchen with zero protrusion through the wall!
  {
    const kitCabG = new THREE.Group();
    kitCabG.position.set(-8.88, 0, -11.35);
    kitCabG.rotation.y = -Math.PI * 0.5;
    addBox(kitCabG, -2.15, 0.02, 0, 0.82, 1.98, 0.68, cm.blackSteel);
    addBox(kitCabG, -2.15, 2.02, 0, 0.84, 1.10, 0.68, pinkCabMat);
    addBox(kitCabG, -1.30, 0.02, 0, 0.78, 3.10, 0.68, pinkCabMat);
    addBox(kitCabG, -1.30, 0.96, 0.24, 0.40, 0.80, 0.26, f13WhiteMat, { cast: false });
    addBox(kitCabG, -1.30, 1.90, 0.24, 0.52, 0.34, 0.24, cm.blackSteel, { cast: false });
    addBox(kitCabG, 0.82, 0.02, 0, 3.40, 0.90, 0.68, pinkCabMat);
    addBox(kitCabG, 0.82, 0.92, 0, 3.42, 0.06, 0.70, marbleBackMat);
    addBox(kitCabG, 0.82, 0.98, -0.31, 3.40, 0.96, 0.05, marbleBackMat, { cast: false });
    addBox(kitCabG, 0.82, 1.94, -0.04, 3.40, 1.18, 0.58, pinkCabMat);
    addBox(kitCabG, 0.02, 0.99, 0.04, 0.52, 0.36, 0.34, cm.blackSteel, { cast: false });
    addBox(kitCabG, 1.48, 0.98, 0.02, 0.60, 0.02, 0.42, cm.blackSteel, { cast: false });
    root.add(kitCabG);
    colliders.push({ x: -8.88, z: -11.35, hw: 0.40, hd: 2.60 });
  }

  // Center long dark speckled stone dining/meeting table oriented East–West with 8 cognac chairs
  const dtX = -11.58;
  const dtZ = -10.45;
  addBox(root, dtX, 0.72, dtZ, 2.80, 0.06, 1.18, marbleBackMat);
  for (const lx of [-0.98, 0, 0.98]) {
    addBox(root, dtX + lx, 0.02, dtZ, 0.08, 0.70, 0.84, cm.blackSteel);
  }
  for (let i = 0; i < 4; i++) {
    const cx = dtX - 1.05 + i * 0.70;
    addCognacChair(root, cx, dtZ - 0.86, 0);
    addCognacChair(root, cx, dtZ + 0.86, Math.PI);
  }
  colliders.push({ x: dtX, z: dtZ, hw: 1.50, hd: 0.75 });

  // West Window Bar Counter centered directly along the exterior West Kitchen window bay (z = -12.14..-8.29)
  const barMidZ = (A.westWinZ0 + A.westWinZ1) * 0.5;
  addBox(root, -14.52, 0.74, barMidZ, 0.48, 0.06, 3.60, marbleBackMat);
  for (let i = -1; i <= 1; i++) {
    addCognacChair(root, -13.94, barMidZ + i * 1.15, -Math.PI * 0.5);
  }
  colliders.push({ x: -14.52, z: barMidZ, hw: 0.30, hd: 1.85 });
  interactives.push({
    floor: 13, x: dtX, z: dtZ + 1.45,
    label: "Кофе авах",
    message: "13-р давхрын гал тогоонд кофе, үдийн цай!",
    soundKind: "steam",
  });

  // ── 8. Open Office Workstations (Uniform Size Across All 5 Runs + Comfortable Circulation Inside 8-Vertex Footprint!) ──
  // All 5 Curved-End Dual-Side Oak Desk Runs identical in size (1.80 m × 5.40 m, 6 chairs each),
  // spaced 3.60 m center-to-center in X and stepped cleanly parallel to the 21.35° South facade
  addF13DeskRun(3.90, 1.80, 5.4, 3);
  addF13DeskRun(0.30, 0.50, 5.4, 3, { hasApple: true });
  addF13DeskRun(-3.30, -0.80, 5.4, 3);
  addF13DeskRun(-6.90, -2.10, 5.4, 3);
  addF13DeskRun(-10.50, -2.40, 5.4, 3, { hasPinkPlush: true, hasGreenScreen: true });

  // Far-West dark walnut lone executive desk with crimson-burgundy chair on the West (window) side facing East
  const exX = -13.50;
  const exZ = -2.75;
  addBox(root, exX, 0.86, exZ, 1.14, 0.068, 2.55, walnutSolidMat);
  addBox(root, exX, 0.02, exZ - 1.06, 0.98, 0.84, 0.08, cm.blackSteel);
  addBox(root, exX, 0.02, exZ + 1.06, 0.98, 0.84, 0.08, cm.blackSteel);
  addBox(root, exX + 0.22, 0.02, exZ + 0.64, 0.48, 0.68, 0.58, darkCharcoalMat);
  addBox(root, exX + 0.18, 0.93, exZ, 0.04, 0.18, 0.20, cm.blackSteel, { cast: false });
  addBox(root, exX + 0.18, 1.08, exZ, 0.036, 0.42, 0.70, cm.blackSteel);
  addF13MeshChair(root, exX - 0.84, exZ, Math.PI * 0.5, "#8a2026", false, true, 1.18);
  colliders.push({ x: exX, z: exZ, hw: 0.64, hd: 1.35 });

  // 4 Angled Dark-Charcoal Window-Side Desks w/ Tall Crimson-Burgundy Leather Chairs:
  // Symmetrically centered around the grey column (x = -1.75) with exact equal 0.87 m gaps throughout
  for (const sx of [2.91, 0.31, -3.81, -6.41]) {
    const sz = zFront(sx) - 1.95;
    const sdG = new THREE.Group();
    sdG.position.set(sx, 0, sz);
    sdG.rotation.y = frontInfo.rotY;
    addBox(sdG, 0, 1.00, 0, 1.92, 0.068, 0.96, darkCharcoalMat);
    addBox(sdG, -0.82, 0.02, 0, 0.10, 0.98, 0.78, cm.blackSteel);
    addBox(sdG, 0.82, 0.02, 0, 0.10, 0.98, 0.78, cm.blackSteel);
    addBox(sdG, -0.58, 0.02, -0.04, 0.42, 0.72, 0.58, darkCharcoalMat);
    addBox(sdG, 0, 1.07, 0.18, 0.18, 0.14, 0.04, cm.blackSteel, { cast: false });
    addBox(sdG, 0, 1.14, 0.18, 0.68, 0.42, 0.045, cm.blackSteel);
    addF13MeshChair(sdG, 0, 0.70, Math.PI, "#8a2026", false, true, 1.18);
    root.add(sdG);
    colliders.push({ x: sx, z: sz, hw: 1.02, hd: 0.64 });
  }

  // Potted green palm tucked neatly in the East angled South window corner
  addPlant(root, 5.25, zFront(5.25) - 1.25, 1.45, "#6c7076");

  // ── 9. Signature Recessed Warm-Wood Slatted Baffle Ceiling + AC Cassettes + Steady LED Downlights (inside roofCapGroup!) ──
  const slatMat = new THREE.MeshStandardMaterial({ color: "#8c5c34", roughness: 0.58 });
  const steadyLedMat = new THREE.MeshStandardMaterial({
    color: "#fff8e8",
    emissive: "#ffe4b5",
    emissiveIntensity: 0.72,
    roughness: 0.35,
  });
  for (let i = 0; i < 18; i++) {
    const sx = -10.8 + i * 0.88;
    const maxLen = Math.min(10.6, Math.max(4.6, zFront(sx) - neZ - 1.2));
    const czSlat = neZ + 0.6 + maxLen * 0.5;
    addBox(roofCapGroup, sx, WALL_H - 0.30, czSlat, 0.14, 0.20, maxLen, slatMat, { cast: false });
  }
  for (const [cxA, czA] of [[2.2, 1.4], [-4.6, -0.4], [-2.75, -12.1], [-6.50, -12.1], [-11.4, -10.2]]) {
    addBox(roofCapGroup, cxA, WALL_H - 0.14, czA, 0.90, 0.05, 0.90, f13WhiteMat, { cast: false });
    addBox(roofCapGroup, cxA, WALL_H - 0.155, czA, 0.50, 0.015, 0.50, darkCharcoalMat, { cast: false });
  }
  for (let ix = -10; ix <= 4; ix += 4) {
    for (let iz = -11; iz <= 3; iz += 4.5) {
      if (iz > zFront(ix) - 1.2) continue;
      for (const ox of [-0.18, 0.18]) {
        const dl = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.02, 12), steadyLedMat);
        dl.position.set(ix + ox, WALL_H - 0.11, iz);
        roofCapGroup.add(dl);
      }
    }
  }

  root.add(frontGroup);
  root.add(roofCapGroup);
  holoGroup.visible = false;
  root.add(holoGroup);

  return {
    footprintPoly: basePoly,
    bounds: { w: 30.7, d: 29.63 },
    spawn: { x: f13LiftMidX, z: -8.35, yaw: Math.PI },
    elevatorPos: { x: f13LiftMidX, z: A.elevDoorZ + 1.2 },
    frontFacadeGroup: frontGroup,
    roofCapGroup,
    holoGroup,
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// FLOOR 14 — TECHPACK GROUP 14TH FLOOR
// ═════════════════════════════════════════════════════════════════════════════
function buildFloor14Executive(worldRoot, cm, animHandles, colliders, interactives) {
  // Direct 1:1 CAD coordinate mapping from 14th_floor_plan_fd48692f.png (rotated 90 deg CCW so North=-Z, East=+X)
  // u in [32..459] (West -> East) maps to x in [-15.35..+15.35] (30.70 m)
  // v in [27..350] (North -> South) maps to z in [-14.80..+14.83] (29.63 m, SE corner pinned flush to tower shell)
  const U0 = 32;
  const U1 = 459;
  const V0 = 27;
  const V1 = 350;
  const SX = 30.70 / (U1 - U0);
  const SZ = 29.63 / (V1 - V0);
  const X = (u) => -15.35 + (u - U0) * SX;
  const Z = (v) => -14.80 + (v - V0) * SZ;
  const angUV = (u0, v0, u1, v1) => -Math.atan2(Z(v1) - Z(v0), X(u1) - X(u0));
  const facadeRotY = angUV(126, 248, 459, 350); // aligns local +X parallel to angled South panoramic curtain wall

  const root = new THREE.Group();
  worldRoot.add(root);

  const frontGroup = new THREE.Group();
  const roofCapGroup = new THREE.Group();
  const holoGroup = new THREE.Group();

  // Exact 8-vertex CAD floor plan footprint (including NE stairwell notch, Room 11 angled SW wall, step-out & angled South glass)
  const basePoly = [
    [X(32), Z(27)],   // NW corner (Room 9)
    [X(434), Z(27)],  // NE staircase corner
    [X(434), Z(123)], // SE staircase setback corner
    [X(459), Z(123)], // NE East curtain wall corner
    [X(459), Z(350)], // SE panoramic corner
    [X(126), Z(248)], // SW angled panoramic glass corner
    [X(126), Z(222)], // SW step-in column corner
    [X(32), Z(194)],  // SW Room 11 solid wall corner
  ];

  // ── Shared Floor-14 PBR Materials & Procedural Canvas Textures ──────────────
  const cTex = makeFloorTexture("carpet_f14", 1, 1);
  const cMat = new THREE.MeshStandardMaterial({ map: cTex, roughness: 0.9 });
  root.add(makeSlabMesh(basePoly, SLAB_H, cMat, 0));
  holoGroup.add(makeEdgeLoop(basePoly, 0.05, "#39e3ff"));
  holoGroup.add(makeEdgeLoop(basePoly, WALL_H, "#39e3ff"));

  const darkWoodTex = makeFloorTexture("wood_dark", 1.8, 1.8);
  const marbleLobbyTex = makeFloorTexture("marble_white", 2.4, 2.4);
  const restroomTileTex = makeSignTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#cdc7ba";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "rgba(110,104,96,0.28)";
    g.lineWidth = 2;
    for (let i = 0; i <= w; i += 64) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke();
      g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke();
    }
  }, { repeat: true });
  restroomTileTex.repeat.set(2.5, 2.5);

  const flutedBronzeTex = makeSignTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#967d59";
    g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 12) {
      const grad = g.createLinearGradient(x, 0, x + 12, 0);
      grad.addColorStop(0, "#6c563a");
      grad.addColorStop(0.32, "#b89c72");
      grad.addColorStop(0.62, "#8f7550");
      grad.addColorStop(1, "#5c4830");
      g.fillStyle = grad;
      g.fillRect(x, 0, 12, h);
    }
    // Crisp dark horizontal wainscot reveal groove
    g.fillStyle = "rgba(28,20,14,0.65)";
    g.fillRect(0, Math.floor(h * 0.72), w, 5);
  }, { repeat: true });
  flutedBronzeTex.repeat.set(3, 1);

  const graniteTex = makeSignTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#17171b";
    g.fillRect(0, 0, w, h);
    // Subtle dark charcoal clouding
    for (let i = 0; i < 45; i++) {
      g.fillStyle = i % 2 ? "rgba(42,40,46,0.26)" : "rgba(10,10,12,0.32)";
      g.beginPath();
      g.ellipse((i * 59) % w, (i * 83) % h, 26 + (i % 24), 10 + (i % 14), (i % 5) * 0.4, 0, Math.PI * 2);
      g.fill();
    }
    // Luminous gold & champagne mineral veins
    for (let v = 0; v < 14; v++) {
      g.strokeStyle = v % 3 === 0 ? "rgba(218,184,116,0.68)" : "rgba(176,144,82,0.42)";
      g.lineWidth = v % 4 === 0 ? 2.6 : 1.2;
      g.beginPath();
      let vx = (v * 37) % w;
      let vy = (v * 23) % h;
      g.moveTo(vx, vy);
      for (let s = 0; s < 6; s++) {
        vx += 24 + ((v * 13 + s * 17) % 26);
        vy += ((s % 2 ? 1 : -1) * (10 + (v * 7) % 16));
        g.lineTo(vx % (w + 20), vy);
      }
      g.stroke();
    }
  }, { repeat: true });
  graniteTex.repeat.set(2, 2);

  const bluePerfTex = makeSignTexture(256, 256, (g, w, h) => {
    // Rich cobalt/royal-blue acoustic wood/MDF perforated panels (matching 14F Open Space photos)
    g.fillStyle = "#223b8f";
    g.fillRect(0, 0, w, h);
    // Subtle vertical acoustic panel seam grooves
    g.strokeStyle = "rgba(10,18,52,0.52)";
    g.lineWidth = 2.5;
    for (let x = 0; x <= w; x += 128) {
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
    }
    // Crisp dark circular acoustic perforation grid
    g.fillStyle = "#080f2b";
    for (let y = 7; y < h; y += 14) {
      for (let x = 7; x < w; x += 14) {
        g.beginPath(); g.arc(x, y, 2.35, 0, Math.PI * 2); g.fill();
      }
    }
  }, { repeat: true });
  bluePerfTex.repeat.set(3.2, 2.4);

  const f14LoungeCarpetTex = makeSignTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#5c5f67";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const px = (i * 73 + 11) % w;
      const py = (i * 137 + 29) % h;
      g.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.055)" : "rgba(18,20,26,0.075)";
      g.fillRect(px, py, 2, 2);
    }
    g.strokeStyle = "rgba(32,34,40,0.09)";
    g.lineWidth = 1;
    for (let x = 0; x <= w; x += 64) {
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
      g.beginPath(); g.moveTo(0, x); g.lineTo(w, x); g.stroke();
    }
  }, { repeat: true });
  f14LoungeCarpetTex.repeat.set(4, 4);

  const blueWhiteboardTex = makeSignTexture(256, 256, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#1c4b86");
    grad.addColorStop(0.28, "#2969ad");
    grad.addColorStop(0.75, "#255d9c");
    grad.addColorStop(1, "#1e4d84");
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    // Crisp hairline vertical back-painted glass panel joints
    g.strokeStyle = "rgba(10,24,48,0.45)";
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(w * 0.5, 0); g.lineTo(w * 0.5, h); g.stroke();
    g.strokeStyle = "rgba(170,215,255,0.18)";
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(w * 0.5 + 2, 0); g.lineTo(w * 0.5 + 2, h); g.stroke();
  }, { repeat: true });
  blueWhiteboardTex.repeat.set(2, 1);

  const f14Mat = {
    flutedBronze: new THREE.MeshStandardMaterial({ map: flutedBronzeTex, roughness: 0.44, metalness: 0.28 }),
    granite: new THREE.MeshStandardMaterial({ map: graniteTex, roughness: 0.16, metalness: 0.22 }),
    charcoalCab: new THREE.MeshStandardMaterial({ color: "#2d3036", roughness: 0.42, metalness: 0.14 }),
    darkCharcoal: new THREE.MeshStandardMaterial({ color: "#1d1f24", roughness: 0.36, metalness: 0.22 }),
    stainless: new THREE.MeshStandardMaterial({ color: "#c8cfd6", roughness: 0.24, metalness: 0.78 }),
    chrome: new THREE.MeshStandardMaterial({ color: "#dce2e8", roughness: 0.16, metalness: 0.88 }),
    bluePerf: new THREE.MeshStandardMaterial({ map: bluePerfTex, roughness: 0.82, metalness: 0.04 }),
    royalBlue: new THREE.MeshStandardMaterial({ color: "#213c8e", roughness: 0.72 }),
    blueWhiteboard: new THREE.MeshStandardMaterial({ map: blueWhiteboardTex, roughness: 0.10, metalness: 0.14 }),
    blueLedge: new THREE.MeshStandardMaterial({ color: "#3277bd", roughness: 0.38, metalness: 0.08 }),
    cobaltBaffle: new THREE.MeshStandardMaterial({ color: "#2747ae", roughness: 0.48, metalness: 0.08, side: THREE.DoubleSide }),
    greigeWall: new THREE.MeshStandardMaterial({ color: "#b6afa2", roughness: 0.74 }),
    greigeDoor: new THREE.MeshStandardMaterial({ color: "#a9a193", roughness: 0.68 }),
    taupeCab: new THREE.MeshStandardMaterial({ color: "#9d9487", roughness: 0.58 }),
    maroonWall: new THREE.MeshStandardMaterial({ color: "#682530", roughness: 0.62 }),
    roseTop: new THREE.MeshStandardMaterial({ color: "#883e49", roughness: 0.46 }),
    peachWall: new THREE.MeshStandardMaterial({ color: "#eab79a", roughness: 0.78 }),
    blushTop: new THREE.MeshStandardMaterial({ color: "#e5b8a4", roughness: 0.44 }),
    walnutWall: new THREE.MeshStandardMaterial({ color: "#4d382b", roughness: 0.54 }),
    redLeather: new THREE.MeshStandardMaterial({ color: "#c9252c", roughness: 0.42 }),
    terraChair: new THREE.MeshStandardMaterial({ color: "#b73836", roughness: 0.54 }),
    cyanDesk: new THREE.MeshStandardMaterial({ color: "#5eb5c8", roughness: 0.46 }),
    slateDesk: new THREE.MeshStandardMaterial({ color: "#3d424b", roughness: 0.48 }),
    smokedGlass: new THREE.MeshStandardMaterial({ color: "#242c34", transparent: true, opacity: 0.55, roughness: 0.18 }),
    frostedBand: new THREE.MeshStandardMaterial({ color: "#dce6ee", transparent: true, opacity: 0.76, roughness: 0.35 }),
    whiteMat: new THREE.MeshStandardMaterial({ color: "#f1efe9", roughness: 0.52 }),
    screenDark: new THREE.MeshStandardMaterial({ color: "#12161e", roughness: 0.18, metalness: 0.35 }),
    screenGlow: new THREE.MeshStandardMaterial({ color: "#2c4c76", emissive: "#1f426e", emissiveIntensity: 0.42, roughness: 0.22 }),
    ledBar: new THREE.MeshStandardMaterial({ color: "#ffffff", emissive: "#f4f7ff", emissiveIntensity: 0.92, roughness: 0.2 }),
    warmLed: new THREE.MeshStandardMaterial({ color: "#fff4dc", emissive: "#ffdca0", emissiveIntensity: 0.85, roughness: 0.25 }),
    tealChair: new THREE.MeshStandardMaterial({ color: "#23787e", roughness: 0.48 }),
    plumChair: new THREE.MeshStandardMaterial({ color: "#7c3954", roughness: 0.65 }),
    darkCarpet: new THREE.MeshStandardMaterial({ color: "#2e3038", roughness: 0.94 }),
    benchTread: new THREE.MeshStandardMaterial({ map: f14LoungeCarpetTex, color: "#9da0a8", roughness: 0.90 }),
    nosingTrim: new THREE.MeshStandardMaterial({ color: "#9aa0aa", roughness: 0.36, metalness: 0.48 }),
    goldMetal: new THREE.MeshStandardMaterial({ color: "#c69e54", roughness: 0.26, metalness: 0.78 }),
    bronzeBall: new THREE.MeshStandardMaterial({ color: "#9c7848", roughness: 0.18, metalness: 0.86 }),
  };

  // ── Room Floor Finishes (offset >= 0.026 w/ polygonOffset — zero Z-fighting) ─
  const polyUV = (pts) => pts.map(([u, v]) => [X(u), Z(v)]);
  root.add(makeFloorTintMesh(polyUV([[34, 28], [126, 28], [126, 126], [74, 126], [74, 108], [34, 108]]), "#4a3a34", 0.028, { map: darkWoodTex, roughness: 0.52 })); // Room 9 Tea Room
  root.add(makeFloorTintMesh(polyUV([[126, 28], [186, 28], [204, 58], [204, 100], [126, 100]]), "#7c8089", 0.028, { map: f14LoungeCarpetTex, roughness: 0.92 })); // Room 8 Open Space Matte Grey Carpet
  root.add(makeFloorTintMesh(polyUV([[186, 28], [308, 28], [308, 96], [204, 96], [204, 58]]), "#cdc7ba", 0.026, { map: restroomTileTex, roughness: 0.42 })); // Rooms 7, 6, 5 Dressing & Restrooms
  const f14PeachCarpetTex = makeSignTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#c88e71";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2400; i++) {
      const px = (i * 73 + 17) % w;
      const py = (i * 131 + 29) % h;
      g.fillStyle = i % 3 === 0 ? "rgba(235,204,182,0.28)" : i % 3 === 1 ? "rgba(154,96,68,0.24)" : "rgba(214,158,128,0.22)";
      g.fillRect(px, py, 2, 2);
    }
    g.strokeStyle = "rgba(140,86,60,0.08)";
    g.lineWidth = 1;
    for (let y = 0; y < h; y += 6) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
    }
  }, { repeat: true });
  f14PeachCarpetTex.repeat.set(3, 3);
  root.add(makeFloorTintMesh(polyUV([[266, 160], [314, 174], [302, 214], [254, 200]]), "#cfa086", 0.032, { map: f14PeachCarpetTex, roughness: 0.94 })); // Room 4 Angled Peach Meeting Room Speckled Carpet
  // Zone 13 Cobalt Cozy Alcove intentionally shares continuous matte warm-grey office carpet (matching real office photo!)
  // Room 1 Lobby Floor: crisp polished veined grey-white marble tiles in Lift Vestibule meeting smooth dark charcoal-slate flooring at angled diagonal seam in front of Reception Desk (Images 6 & 8!)
  const f14VeinedMarbleTex = makeSignTexture(512, 512, (g, w, h) => {
    g.fillStyle = "#c9cac6";
    g.fillRect(0, 0, w, h);
    // Natural grey-stone mottled clouding
    for (let i = 0; i < 65; i++) {
      const px = (i * 83 + 17) % w;
      const py = (i * 127 + 43) % h;
      const r = 34 + (i % 5) * 26;
      const gr = g.createRadialGradient(px, py, 2, px, py, r);
      gr.addColorStop(0, i % 3 === 0 ? "rgba(244,244,240,0.34)" : "rgba(104,106,108,0.22)");
      gr.addColorStop(1, "rgba(180,182,180,0)");
      g.fillStyle = gr;
      g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill();
    }
    // Organic diagonal charcoal-grey marble veining
    g.lineCap = "round";
    for (let v = 0; v < 22; v++) {
      g.strokeStyle = v % 3 === 0 ? "rgba(82,84,88,0.38)" : "rgba(248,248,246,0.26)";
      g.lineWidth = v % 4 === 0 ? 3.2 : 1.5;
      g.beginPath();
      let sx = (v * 53) % w;
      let sy = (v * 29) % h;
      g.moveTo(sx, sy);
      for (let s = 0; s < 5; s++) {
        sx += 38 + ((v * 17 + s * 23) % 35);
        sy += 24 + ((v * 31 + s * 19) % 40) - 14;
        g.lineTo(sx, sy);
      }
      g.stroke();
    }
    // Crisp large-format stone tile grout lines
    g.strokeStyle = "rgba(68,70,74,0.22)";
    g.lineWidth = 2;
    for (let i = 0; i <= w; i += 256) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke();
      g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke();
    }
  }, { repeat: true });
  f14VeinedMarbleTex.repeat.set(2.5, 2.5);
  const f14DarkSlateRecTex = makeSignTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#34363a";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) {
      const pxS = (i * 59 + 13) % w;
      const pyS = (i * 47 + 29) % h;
      const r = 24 + (i % 5) * 14;
      const grad = g.createRadialGradient(pxS, pyS, 2, pxS, pyS, r);
      grad.addColorStop(0, i % 2 === 0 ? "rgba(82,85,90,0.16)" : "rgba(24,25,28,0.18)");
      grad.addColorStop(1, "rgba(52,54,58,0)");
      g.fillStyle = grad;
      g.beginPath(); g.arc(pxS, pyS, r, 0, Math.PI * 2); g.fill();
    }
  }, { repeat: true });
  f14DarkSlateRecTex.repeat.set(3, 3);
  const f14BoardroomCarpetTex = makeSignTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#38445c";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2200; i++) {
      const px = (i * 71 + 11) % w;
      const py = (i * 127 + 23) % h;
      g.fillStyle = i % 2 === 0 ? "rgba(92,110,142,0.18)" : "rgba(24,32,48,0.22)";
      g.fillRect(px, py, 2, 2);
    }
  }, { repeat: true });
  f14BoardroomCarpetTex.repeat.set(4, 4);

  root.add(makeFloorTintMesh(polyUV([[311, 72], [382, 72], [382, 124], [366, 136], [360, 114], [311, 98]]), "#d4d5d2", 0.027, { map: f14VeinedMarbleTex, roughness: 0.22, metalness: 0.05 })); // Lift Vestibule Veined Grey Marble
  root.add(makeFloorTintMesh(polyUV([[311, 98], [360, 114], [366, 136], [362, 156], [311, 140]]), "#3c3e42", 0.028, { map: f14DarkSlateRecTex, roughness: 0.54 })); // Reception Smooth Dark Charcoal-Slate Floor
  // Room 2 Boardroom Deep Slate-Navy Woven Carpet (overrides default pale tint!)
  root.add(makeFloorTintMesh(polyUV([[366, 136], [459, 136], [459, 202], [422, 202], [353, 180]]), "#3d4963", 0.032, { map: f14BoardroomCarpetTex, roughness: 0.94 }));
  root.add(makeFloorTintMesh(polyUV([[34, 152], [94, 152], [94, 212], [34, 194]]), "#68584d", 0.026, { map: darkWoodTex, roughness: 0.65 })); // Room 11 Angled SW Lounge
  root.add(makeFloorTintMesh(polyUV([[94, 152], [152, 152], [152, 198], [204, 214], [204, 272], [126, 248], [126, 222], [94, 212]]), "#938f87", 0.027, { map: f14LoungeCarpetTex, roughness: 0.92 })); // Room 10 Glass-Enclosed Studio Warm Grey Carpet

  // ── Custom Floor-14 Architectural & Furniture Helpers ─────────────────────
  function addFacetedFeltPendant(parent, x, z, y, {
    outerTop = "#b5424e",
    outerBand = "#741f2c",
    rimColor = "#e7d8d0",
    innerColor = "#f7c752",
    scale = 1.0,
  } = {}) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const cordH = Math.max(0.25, WALL_H - y - 0.26 * scale);
    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.01, cordH, 6),
      f14Mat.darkCharcoal,
    );
    cord.position.y = 0.24 * scale + cordH * 0.5;
    g.add(cord);
    const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 8), f14Mat.darkCharcoal);
    canopy.position.y = WALL_H - y - 0.03;
    g.add(canopy);

    const topMat = new THREE.MeshStandardMaterial({ color: outerTop, roughness: 0.88, flatShading: true });
    const bandMat = new THREE.MeshStandardMaterial({ color: outerBand, roughness: 0.88, flatShading: true });
    const rimMat = new THREE.MeshStandardMaterial({ color: rimColor, roughness: 0.72 });
    const glowMat = new THREE.MeshStandardMaterial({
      color: innerColor,
      emissive: innerColor,
      emissiveIntensity: 0.78,
      roughness: 0.55,
      side: THREE.DoubleSide,
    });

    // Upper faceted hexagonal dome
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.11 * scale, 0.34 * scale, 0.20 * scale, 7), topMat);
    crown.position.y = 0.14 * scale;
    crown.castShadow = true;
    g.add(crown);
    // Lower darker faceted band
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.35 * scale, 0.32 * scale, 0.11 * scale, 7), bandMat);
    skirt.position.y = 0.0;
    skirt.castShadow = true;
    g.add(skirt);
    // Crisp seam/piping edge ring
    const piping = new THREE.Mesh(new THREE.TorusGeometry(0.325 * scale, 0.012 * scale, 6, 7), rimMat);
    piping.rotation.x = Math.PI * 0.5;
    piping.position.y = -0.055 * scale;
    g.add(piping);
    // Glowing warm underside felt diffuser
    const diffuser = new THREE.Mesh(new THREE.CircleGeometry(0.31 * scale, 7), glowMat);
    diffuser.rotation.x = Math.PI * 0.5;
    diffuser.position.y = -0.052 * scale;
    g.add(diffuser);
    parent.add(g);
    return g;
  }

  const feltGoldTex = makeSignTexture(128, 128, (g, w, h) => {
    g.fillStyle = "#f2b534";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 600; i++) {
      const px = (i * 53 + 7) % w;
      const py = (i * 97 + 19) % h;
      g.fillStyle = i % 2 === 0 ? "rgba(255,240,175,0.28)" : "rgba(186,118,16,0.22)";
      g.fillRect(px, py, 2, 2);
    }
  }, { repeat: true });
  const feltGreyTex = makeSignTexture(128, 128, (g, w, h) => {
    g.fillStyle = "#9d9a92";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 600; i++) {
      const px = (i * 47 + 13) % w;
      const py = (i * 89 + 11) % h;
      g.fillStyle = i % 2 === 0 ? "rgba(235,232,226,0.22)" : "rgba(72,70,66,0.22)";
      g.fillRect(px, py, 2, 2);
    }
  }, { repeat: true });

  // Oversized Crimson-Red Octagonal Stitched Faceted Felt Pendant (matching 14F Corridor, Credenza & Reception photos)
  function addOversizedCrimsonFeltPendant(parent, x, z, y, { scale = 1.0, warmGoldInner = true } = {}) {
    const pG = new THREE.Group();
    pG.position.set(x, y, z);
    const feltRedMat = new THREE.MeshStandardMaterial({ color: "#982028", roughness: 0.92, flatShading: true });
    const feltDeepRedMat = new THREE.MeshStandardMaterial({ color: "#7c171f", roughness: 0.94, flatShading: true });
    const feltSeamMat = new THREE.MeshStandardMaterial({ color: "#c9c7c3", roughness: 0.86 });
    const rimFeltMat = new THREE.MeshStandardMaterial({ color: "#b6b4ae", roughness: 0.92, side: THREE.DoubleSide });
    const innerMat = warmGoldInner
      ? new THREE.MeshStandardMaterial({
          map: feltGoldTex,
          color: "#f8c448",
          emissive: "#e89c1a",
          emissiveMap: feltGoldTex,
          emissiveIntensity: 0.88,
          roughness: 0.74,
          side: THREE.DoubleSide,
        })
      : new THREE.MeshStandardMaterial({
          map: feltGreyTex,
          color: "#a8a59e",
          roughness: 0.94,
          side: THREE.DoubleSide,
        });

    const topY = 0.42 * scale;
    const cordH = Math.max(0.20, WALL_H - y - topY);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, cordH, 8), f14Mat.darkCharcoal);
    cord.position.y = topY + cordH * 0.5;
    pG.add(cord);
    const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.036, 10), f14Mat.darkCharcoal);
    canopy.position.y = WALL_H - y - 0.025;
    pG.add(canopy);

    // Sculpted 8-sided crimson felt upper pyramid crown & inward-tapered lower faceted skirt
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * scale, 0.62 * scale, 0.30 * scale, 8), feltRedMat);
    crown.position.y = 0.27 * scale;
    crown.castShadow = true;
    pG.add(crown);
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.62 * scale, 0.55 * scale, 0.14 * scale, 8), feltDeepRedMat);
    skirt.position.y = 0.05 * scale;
    skirt.castShadow = true;
    pG.add(skirt);

    // 8 crisp pale-grey stitched felt seam ribs running down every octagonal ridge (upper + lower facet)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const ribU = new THREE.Mesh(new THREE.BoxGeometry(0.018 * scale, 0.50 * scale, 0.024 * scale), feltSeamMat);
      ribU.position.set(Math.cos(a) * 0.395 * scale, 0.27 * scale, Math.sin(a) * 0.395 * scale);
      ribU.rotation.order = "YXZ";
      ribU.rotation.set(0, -a, 0.96);
      pG.add(ribU);

      const ribL = new THREE.Mesh(new THREE.BoxGeometry(0.018 * scale, 0.16 * scale, 0.024 * scale), feltSeamMat);
      ribL.position.set(Math.cos(a) * 0.575 * scale, 0.05 * scale, Math.sin(a) * 0.575 * scale);
      ribL.rotation.order = "YXZ";
      ribL.rotation.set(0, -a, -0.45);
      pG.add(ribL);
    }

    // Thick pale-grey acoustic felt rim bevel + glowing warm golden-amber faceted felt underside
    const rimRing = new THREE.Mesh(new THREE.RingGeometry(0.50 * scale, 0.555 * scale, 8), rimFeltMat);
    rimRing.rotation.x = Math.PI * 0.5;
    rimRing.position.y = -0.022 * scale;
    pG.add(rimRing);
    const innerCone = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * scale, 0.515 * scale, 0.24 * scale, 8, 1, true), innerMat);
    innerCone.position.y = 0.095 * scale;
    pG.add(innerCone);
    const innerDisk = new THREE.Mesh(new THREE.CircleGeometry(0.515 * scale, 8), innerMat);
    innerDisk.rotation.x = Math.PI * 0.5;
    innerDisk.position.y = -0.018 * scale;
    pG.add(innerDisk);
    if (warmGoldInner) {
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.06 * scale, 10, 8),
        new THREE.MeshStandardMaterial({ color: "#fff6d8", emissive: "#ffd15c", emissiveIntensity: 1.35 }),
      );
      bulb.position.y = 0.12 * scale;
      pG.add(bulb);
    }
    parent.add(pG);
    return pG;
  }

  function makeScallopedBellGeom(baseR, height, petals = 16, rScale = 1.0, inward = false) {
    const uSegs = petals * 5;
    const vSegs = 12;
    const positions = [];
    const uvs = [];
    const indices = [];
    for (let iv = 0; iv <= vSegs; iv++) {
      const t = iv / vSegs; // 0 = crown top, 1 = bottom scalloped rim
      const y = height * (1 - t);
      // Graceful flared acoustic bell curve
      const profileR = (0.065 + (baseR - 0.065) * Math.pow(Math.sin(t * Math.PI * 0.52), 0.88)) * rScale;
      const fluteAmp = 0.055 * Math.pow(t, 1.35);
      const lipWave = 0.012 * Math.pow(t, 3.0);
      for (let iu = 0; iu <= uSegs; iu++) {
        const u = iu / uSegs;
        const th = u * Math.PI * 2;
        const scallop = Math.cos(petals * th);
        const r = profileR * (1 + fluteAmp * scallop);
        const yOff = lipWave * scallop;
        positions.push(Math.cos(th) * r, y + yOff, Math.sin(th) * r);
        uvs.push(u * 3, t);
      }
    }
    const stride = uSegs + 1;
    for (let iv = 0; iv < vSegs; iv++) {
      for (let iu = 0; iu < uSegs; iu++) {
        const a = iv * stride + iu;
        const b = a + 1;
        const c = (iv + 1) * stride + iu;
        const d = c + 1;
        if (inward) {
          indices.push(a, b, d, a, d, c);
        } else {
          indices.push(a, d, b, a, c, d);
        }
      }
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  function addScallopedDomePendant(parent, x, z, y, { lit = true, scale = 1.0 } = {}) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const domeH = 0.36 * scale;
    const baseR = 0.34 * scale;
    const cordH = Math.max(0.25, WALL_H - y - domeH);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, cordH, 6), f14Mat.darkCharcoal);
    cord.position.y = domeH + cordH * 0.5;
    g.add(cord);
    const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.022 * scale, 0.036 * scale, 0.045 * scale, 10), f14Mat.darkCharcoal);
    finial.position.y = domeH + 0.015 * scale;
    g.add(finial);

    // Matte dark charcoal fluted felt exterior
    const outerMat = new THREE.MeshStandardMaterial({ color: "#1d2027", roughness: 0.88, metalness: 0.04, side: THREE.DoubleSide });
    const outerMesh = new THREE.Mesh(makeScallopedBellGeom(baseR, domeH, 16, 1.0, false), outerMat);
    outerMesh.castShadow = true;
    g.add(outerMesh);

    // Light warm-grey felt edge trim lining the scalloped lip
    const rimMesh = new THREE.Mesh(
      makeScallopedBellGeom(baseR, domeH, 16, 0.992, false),
      new THREE.MeshStandardMaterial({ color: "#bab6ae", roughness: 0.88, side: THREE.DoubleSide }),
    );
    rimMesh.position.y = -0.008 * scale;
    g.add(rimMesh);

    // Interior felt liner: glowing warm golden-amber (lit) or pale textured acoustic grey (unlit)
    const innerMat = lit
      ? new THREE.MeshStandardMaterial({
          map: feltGoldTex,
          color: "#ffcf52",
          emissive: "#f0a61c",
          emissiveMap: feltGoldTex,
          emissiveIntensity: 0.96,
          roughness: 0.72,
          side: THREE.DoubleSide,
        })
      : new THREE.MeshStandardMaterial({
          map: feltGreyTex,
          color: "#aba79f",
          roughness: 0.92,
          side: THREE.DoubleSide,
        });
    const innerMesh = new THREE.Mesh(makeScallopedBellGeom(baseR, domeH * 0.96, 16, 0.965, true), innerMat);
    innerMesh.position.y = 0.004 * scale;
    g.add(innerMesh);

    if (lit) {
      // Subtle warm glowing bulb core inside apex
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.052 * scale, 10, 8),
        new THREE.MeshStandardMaterial({ color: "#fff5d2", emissive: "#ffd266", emissiveIntensity: 1.4 }),
      );
      bulb.position.y = domeH * 0.56;
      g.add(bulb);
    }

    parent.add(g);
    return g;
  }

  // Sculpted Organic Slouchy Terracotta-Crimson Plush Bean Bag (shared identically between Room 8 Open Space & Room 10 Glass Studio!)
  function addSlouchyBeanBag(parent, x, z, rotY = 0, baseColor = "#a83126") {
    const g = new THREE.Group();
    g.position.set(x, 0.02, z);
    g.rotation.y = rotY;
    const fabricTex = makeSignTexture(128, 128, (ctx, w, h) => {
      ctx.fillStyle = baseColor;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 480; i++) {
        const px = (i * 61 + 5) % w;
        const py = (i * 103 + 17) % h;
        ctx.fillStyle = i % 2 === 0 ? "rgba(255,190,170,0.08)" : "rgba(48,8,6,0.12)";
        ctx.fillRect(px, py, 3, 2);
      }
    }, { repeat: true });
    fabricTex.repeat.set(3, 3);
    const bagMat = new THREE.MeshStandardMaterial({ map: fabricTex, roughness: 0.91, metalness: 0.02 });

    const geom = new THREE.SphereGeometry(0.58, 28, 20);
    const pos = geom.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let vx = pos.getX(i);
      let vy = pos.getY(i);
      let vz = pos.getZ(i);
      vz *= 1.16;
      vx *= 1.04;
      const th = Math.atan2(vz, vx);
      const rNorm = Math.hypot(vx, vz) / 0.62;
      if (vy < 0) {
        vy *= 0.42;
        const bulge = 1 + 0.14 * (1 - Math.abs(vy) / 0.25);
        vx *= bulge;
        vz *= bulge;
      } else {
        const backBoost = Math.max(0, -vz / 0.66) * 0.22;
        const seatDist = Math.hypot(vx * 1.05, (vz - 0.10) * 1.15);
        const seatDimple = Math.exp(-seatDist * seatDist * 7.5) * 0.20;
        const wrinkles = Math.sin(th * 7 + rNorm * 4.5) * 0.018 * Math.min(1, rNorm)
                       + Math.cos(th * 11 - rNorm * 3.0) * 0.011 * Math.min(1, rNorm);
        vy = vy * 0.72 + backBoost - seatDimple + wrinkles;
      }
      pos.setXYZ(i, vx, Math.max(-0.22, vy), vz);
    }
    geom.computeVertexNormals();
    const mesh = new THREE.Mesh(geom, bagMat);
    mesh.position.y = 0.22;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    parent.add(g);
    return g;
  }

  function addF14MeshRedChair(parent, x, z, rotY = 0) {
    const g = new THREE.Group();
    g.position.set(x, 0.02, z);
    g.rotation.y = rotY;
    // 5-star base & pneumatic stem
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.40, 8), f14Mat.darkCharcoal);
    stem.position.y = 0.22;
    g.add(stem);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 0.04, 5), f14Mat.darkCharcoal);
    base.position.y = 0.04;
    g.add(base);
    // Bright crimson-red cushioned seat
    addBox(g, 0, 0.42, 0.02, 0.46, 0.075, 0.45, f14Mat.redLeather);
    // Black mesh contoured backrest + armrests
    addBox(g, 0, 0.50, -0.20, 0.43, 0.54, 0.055, f14Mat.darkCharcoal);
    addBox(g, -0.24, 0.46, -0.02, 0.045, 0.22, 0.26, f14Mat.darkCharcoal, { cast: false });
    addBox(g, 0.24, 0.46, -0.02, 0.045, 0.22, 0.26, f14Mat.darkCharcoal, { cast: false });
    parent.add(g);
    return g;
  }

  function addF14ExecRedChair(parent, x, z, rotY = 0) {
    const g = new THREE.Group();
    g.position.set(x, 0.02, z);
    g.rotation.y = rotY;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.42, 8), f14Mat.chrome);
    stem.position.y = 0.22;
    g.add(stem);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.30, 0.04, 5), f14Mat.chrome);
    base.position.y = 0.04;
    g.add(base);
    // Tall terracotta/brick-red leather executive seat, headrest & armrests
    addBox(g, 0, 0.43, 0.02, 0.50, 0.09, 0.48, f14Mat.terraChair);
    addBox(g, 0, 0.52, -0.21, 0.48, 0.68, 0.08, f14Mat.terraChair);
    addBox(g, 0, 1.16, -0.20, 0.34, 0.14, 0.08, f14Mat.terraChair); // Headrest
    addBox(g, -0.26, 0.50, -0.02, 0.05, 0.22, 0.30, f14Mat.chrome, { cast: false });
    addBox(g, 0.26, 0.50, -0.02, 0.05, 0.22, 0.30, f14Mat.chrome, { cast: false });
    parent.add(g);
    return g;
  }

  function addF14TealBoardChair(parent, x, z, rotY = 0) {
    const g = new THREE.Group();
    g.position.set(x, 0.02, z);
    g.rotation.y = rotY;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.42, 8), f14Mat.chrome);
    stem.position.y = 0.22;
    g.add(stem);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.29, 0.04, 5), f14Mat.chrome);
    base.position.y = 0.04;
    g.add(base);
    addBox(g, 0, 0.43, 0.02, 0.48, 0.08, 0.46, f14Mat.tealChair);
    addBox(g, 0, 0.51, -0.20, 0.45, 0.64, 0.075, f14Mat.tealChair);
    addBox(g, -0.25, 0.49, -0.02, 0.04, 0.22, 0.28, f14Mat.chrome, { cast: false });
    addBox(g, 0.25, 0.49, -0.02, 0.04, 0.22, 0.28, f14Mat.chrome, { cast: false });
    parent.add(g);
    return g;
  }

  function addF14PlumChair(parent, x, z, rotY = 0) {
    const g = new THREE.Group();
    g.position.set(x, 0.02, z);
    g.rotation.y = rotY;
    const plumMat = new THREE.MeshStandardMaterial({ color: "#54293f", roughness: 0.80, metalness: 0.02 });
    const legMat = new THREE.MeshStandardMaterial({ color: "#1a1c20", roughness: 0.36, metalness: 0.58 });

    // Slim matte-black swivel hub + 4 splayed thin spider legs (matching Room 4 reference photo!)
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.044, 0.06, 10), legMat);
    hub.position.y = 0.39;
    g.add(hub);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const dx = Math.cos(a) * 0.25;
      const dz = Math.sin(a) * 0.25;
      const len = Math.hypot(0.25, 0.38);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.0085, len, 7), legMat);
      leg.position.set(dx * 0.5, 0.195, dz * 0.5);
      leg.lookAt(dx, 0.0, dz);
      leg.rotateX(Math.PI * 0.5);
      leg.castShadow = true;
      g.add(leg);
    }

    // Sculpted thin contoured plum/aubergine shell seat tapering gently forward
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.055, 0.43), plumMat);
    seat.position.set(0, 0.445, 0.02);
    seat.rotation.x = -0.04;
    seat.castShadow = true;
    g.add(seat);
    const frontLip = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.45, 10), plumMat);
    frontLip.rotation.z = Math.PI * 0.5;
    frontLip.position.set(0, 0.436, 0.235);
    g.add(frontLip);

    // Curved wrap-around winged backrest (lower lumbar + gently flaring shoulder wings, matching Photo 5!)
    const backCenter = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.39, 0.05), plumMat);
    backCenter.position.set(0, 0.64, -0.195);
    backCenter.rotation.x = -0.13;
    backCenter.castShadow = true;
    g.add(backCenter);
    for (const s of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.36, 0.045), plumMat);
      wing.position.set(s * 0.225, 0.64, -0.165);
      wing.rotation.set(-0.11, s * -0.44, s * 0.08);
      wing.castShadow = true;
      g.add(wing);
      const sideBolster = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.14, 0.16), plumMat);
      sideBolster.position.set(s * 0.225, 0.50, -0.09);
      sideBolster.rotation.z = s * -0.12;
      g.add(sideBolster);
    }
    parent.add(g);
    return g;
  }

  function addF14BarStool(parent, x, z, color = "#d4282e") {
    const g = new THREE.Group();
    g.position.set(x, 0.02, z);
    const stoolMat = color === "#26282c" ? f14Mat.darkCharcoal : f14Mat.redLeather;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.04, 3), stoolMat);
    base.position.y = 0.02;
    g.add(base);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.68, 8), f14Mat.chrome);
    col.position.y = 0.36;
    g.add(col);
    const footRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.014, 6, 12), f14Mat.chrome);
    footRing.rotation.x = Math.PI * 0.5;
    footRing.position.y = 0.26;
    g.add(footRing);
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.19, 0.09, 3), stoolMat);
    seat.position.y = 0.72;
    seat.castShadow = true;
    g.add(seat);
    parent.add(g);
    return g;
  }

  function addF14WorkstationIsland(parent, x, z, w, d, rotY, seatsA, seatsB, {
    horizontal = true,
    topMat = f14Mat.cyanDesk,
    hasLinearLight = true,
  } = {}) {
    const g = new THREE.Group();
    g.position.set(x, 0.02, z);
    g.rotation.y = rotY;

    // Matte cyan tabletop
    addBox(g, 0, 0.72, 0, w, 0.055, d, topMat);
    // Sleek black steel angled A-frame end legs
    const legSpan = horizontal ? w * 0.45 : d * 0.45;
    for (const s of [-1, 1]) {
      if (horizontal) {
        addBox(g, s * legSpan, 0, -d * 0.36, 0.06, 0.72, 0.06, f14Mat.darkCharcoal);
        addBox(g, s * legSpan, 0, d * 0.36, 0.06, 0.72, 0.06, f14Mat.darkCharcoal);
        addBox(g, s * legSpan, 0.64, 0, 0.05, 0.06, d * 0.78, f14Mat.darkCharcoal, { cast: false });
      } else {
        addBox(g, -w * 0.36, 0, s * legSpan, 0.06, 0.72, 0.06, f14Mat.darkCharcoal);
        addBox(g, w * 0.36, 0, s * legSpan, 0.06, 0.72, 0.06, f14Mat.darkCharcoal);
        addBox(g, 0, 0.64, s * legSpan, w * 0.78, 0.06, 0.05, f14Mat.darkCharcoal, { cast: false });
      }
    }

    // Dark-smoked tempered glass desktop dividers
    if (horizontal) {
      if (seatsA > 0 && seatsB > 0) {
        addBox(g, 0, 0.78, 0, w - 0.14, 0.34, 0.03, f14Mat.smokedGlass, { cast: false });
      }
      for (let i = 0; i < seatsA; i++) {
        const sx = -w * 0.5 + ((i + 0.5) / seatsA) * w;
        addBox(g, sx - 0.16, 0.78, -0.16, 0.44, 0.28, 0.03, f14Mat.screenDark);
        addBox(g, sx - 0.16, 0.80, -0.18, 0.40, 0.24, 0.015, f14Mat.screenGlow, { cast: false });
        addBox(g, sx + 0.28, 0.78, -0.18, 0.16, 0.34, 0.32, f14Mat.darkCharcoal); // Desktop PC tower
        addBox(g, sx + 0.24, 0.02, -d * 0.24, 0.36, 0.56, 0.42, f14Mat.taupeCab); // Rolling pedestal
        addF14MeshRedChair(g, sx, -d * 0.5 - 0.34, 0);
      }
      for (let i = 0; i < seatsB; i++) {
        const sx = -w * 0.5 + ((i + 0.5) / seatsB) * w;
        addBox(g, sx + 0.10, 0.78, 0.16, 0.44, 0.28, 0.03, f14Mat.screenDark);
        addBox(g, sx + 0.10, 0.80, 0.18, 0.40, 0.24, 0.015, f14Mat.screenGlow, { cast: false });
        addBox(g, sx - 0.32, 0.78, 0.18, 0.16, 0.34, 0.32, f14Mat.darkCharcoal);
        addBox(g, sx - 0.24, 0.02, d * 0.24, 0.36, 0.56, 0.42, f14Mat.taupeCab);
        addF14MeshRedChair(g, sx, d * 0.5 + 0.34, Math.PI);
      }
    } else {
      addBox(g, 0, 0.78, 0, 0.03, 0.34, d - 0.14, f14Mat.smokedGlass, { cast: false });
      for (let i = 0; i < seatsA; i++) {
        const sz = -d * 0.5 + ((i + 0.5) / seatsA) * d;
        addBox(g, -0.16, 0.78, sz, 0.03, 0.28, 0.46, f14Mat.screenDark);
        addBox(g, -0.18, 0.80, sz, 0.015, 0.24, 0.42, f14Mat.screenGlow, { cast: false });
        addBox(g, -w * 0.24, 0.02, sz + 0.28, 0.40, 0.56, 0.34, f14Mat.taupeCab);
        addF14MeshRedChair(g, -w * 0.5 - 0.34, sz, Math.PI * 0.5);
      }
      for (let i = 0; i < seatsB; i++) {
        const sz = -d * 0.5 + ((i + 0.5) / seatsB) * d;
        addBox(g, 0.16, 0.78, sz, 0.03, 0.28, 0.46, f14Mat.screenDark);
        addBox(g, 0.18, 0.80, sz, 0.015, 0.24, 0.42, f14Mat.screenGlow, { cast: false });
        addBox(g, w * 0.24, 0.02, sz - 0.28, 0.40, 0.56, 0.34, f14Mat.taupeCab);
        addF14MeshRedChair(g, w * 0.5 + 0.34, sz, -Math.PI * 0.5);
      }
    }

    // Suspended crisp white linear LED light bar above the workstation row
    if (hasLinearLight) {
      const barLen = (horizontal ? w : d) * 0.86;
      const barW = horizontal ? barLen : 0.09;
      const barD = horizontal ? 0.09 : barLen;
      addBox(g, 0, 2.74, 0, barW, 0.06, barD, f14Mat.whiteMat, { cast: false });
      addBox(g, 0, 2.725, 0, barW * 0.96, 0.02, barD * 0.82, f14Mat.ledBar, { cast: false });
      for (const s of [-0.36, 0.36]) {
        const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, WALL_H - 2.8, 4), f14Mat.chrome);
        wire.position.set(horizontal ? s * barLen : 0, 2.8 + (WALL_H - 2.8) * 0.5, horizontal ? 0 : s * barLen);
        g.add(wire);
      }
    }
    parent.add(g);
    return g;
  }

  function addF14ExecDesk(parent, x, z, w, d, rotY, chairDir = "S", { isL = false, lSide = 1 } = {}) {
    const g = new THREE.Group();
    g.position.set(x, 0.02, z);
    g.rotation.y = rotY;
    // Matte charcoal/slate executive tabletop
    addBox(g, 0, 0.73, 0, w, 0.06, d, f14Mat.slateDesk);
    addBox(g, -w * 0.44, 0, 0, 0.06, 0.73, d * 0.86, f14Mat.darkCharcoal);
    addBox(g, w * 0.44, 0, 0, 0.06, 0.73, d * 0.86, f14Mat.darkCharcoal);
    addBox(g, lSide * w * 0.28, 0, 0.04, 0.40, 0.62, 0.48, f14Mat.charcoalCab);
    if (isL) {
      // L-shaped return wing (lSide = -1 puts return on West end extending South, matching CAD desk #1)
      addBox(g, lSide * w * 0.34, 0.73, d * 0.76, 0.68, 0.06, 1.10, f14Mat.slateDesk);
      addBox(g, lSide * w * 0.34, 0, d * 1.18, 0.56, 0.73, 0.06, f14Mat.darkCharcoal);
    }
    // White articulated monitor arm & crisp wide display
    addBox(g, -lSide * 0.08, 0.79, -d * 0.24, 0.04, 0.28, 0.04, f14Mat.whiteMat, { cast: false });
    addBox(g, 0, 0.96, -d * 0.16, 0.58, 0.34, 0.035, f14Mat.screenDark);
    addBox(g, 0, 0.98, -d * 0.14, 0.54, 0.30, 0.015, f14Mat.screenGlow, { cast: false });

    // Tall terracotta-red leather executive chair
    if (chairDir === "S") {
      const cxOff = isL ? -lSide * 0.22 : -0.06;
      const cRot = isL ? Math.PI - lSide * 0.32 : Math.PI;
      addF14ExecRedChair(g, cxOff, d * 0.5 + 0.36, cRot);
    } else if (chairDir === "N") addF14ExecRedChair(g, 0, -d * 0.5 - 0.36, 0);
    else if (chairDir === "W") addF14ExecRedChair(g, -w * 0.5 - 0.36, 0, Math.PI * 0.5);
    else if (chairDir === "E") addF14ExecRedChair(g, w * 0.5 + 0.36, 0, -Math.PI * 0.5);
    parent.add(g);
    return g;
  }

  function addWindowTrim(parent, x0, z0, x1, z1, { radiators = true } = {}) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.8) return;
    const ang = -Math.atan2(dz, dx);
    const g = new THREE.Group();
    g.position.set((x0 + x1) * 0.5, 0, (z0 + z1) * 0.5);
    g.rotation.y = ang;
    // White roller blind valances tucked neatly at the top of the glass
    addBox(g, 0, WALL_H - 0.34, 0.10, len - 0.2, 0.28, 0.06, f14Mat.whiteMat, { cast: false });
    if (radiators) {
      const count = Math.max(1, Math.floor(len / 3.4));
      for (let i = 0; i < count; i++) {
        const rx = -len * 0.5 + ((i + 0.5) / count) * len;
        addBox(g, rx, 0.08, 0.14, 1.35, 0.38, 0.10, f14Mat.whiteMat, { cast: false });
      }
    }
    parent.add(g);
  }

  // ── 1. Exact CAD Perimeter Walls & Panoramic Curtain Glass ───────────────────
  // All interior perimeter walls, curbs, trim & glass are recessed cleanly inside
  // buildUniformOuterShell() planes so Floor 14's exterior facade matches Floors 7–17 identically.
  const sDx = X(126) - X(459);
  const sDz = Z(248) - Z(350);
  const sLen = Math.hypot(sDx, sDz) || 1;
  const sInX = -sDz / sLen; // inward unit normal (NNE)
  const sInZ = sDx / sLen;
  const swDx = X(32) - X(126);
  const swDz = Z(194) - Z(222);
  const swLen = Math.hypot(swDx, swDz) || 1;
  const swInX = -swDz / swLen; // inward unit normal (NNE)
  const swInZ = swDx / swLen;

  // Angled South (+Z) panoramic curtain glass (recessed 0.18m inside fGlass at -0.10) + short West step-out glass (recessed inside stepGlass)
  addGlassWallSeg(frontGroup, X(459) + sInX * 0.18, Z(350) + sInZ * 0.18, X(126) + sInX * 0.18, Z(248) + sInZ * 0.18, WALL_H, cm.glass, cm.blackSteel);
  addWindowTrim(frontGroup, X(459) + sInX * 0.14, Z(350) + sInZ * 0.14, X(126) + sInX * 0.14, Z(248) + sInZ * 0.14, { radiators: true });
  addWallSeg(root, X(459) + sInX * 0.18, Z(350) + sInZ * 0.18, X(126) + sInX * 0.18, Z(248) + sInZ * 0.18, 0.24, 0.12, f14Mat.whiteMat);
  addGlassWallSeg(frontGroup, X(126) + 0.18, Z(248), X(126) + 0.18, Z(222), WALL_H, cm.glass, cm.blackSteel);
  addWindowTrim(frontGroup, X(126) + 0.14, Z(248), X(126) + 0.14, Z(222), { radiators: true });

  // Angled SW solid exterior wall along Room 10 built-in cabinetry bay & Room 11 (recessed 0.21m inside swSolid/swGlass)
  addWallSeg(root, X(126) + swInX * 0.21, Z(222) + swInZ * 0.21, X(32) + swInX * 0.21, Z(194) + swInZ * 0.21, WALL_H, 0.14, f14Mat.greigeWall, { colliders });

  // West exterior wall (u=32): solid flanks recessed inside wNWCore/wSWCore/wRibbon, window bay recessed inside wGlass
  addWallSeg(root, X(32) + 0.16, Z(194), X(32) + 0.16, Z(98), WALL_H, 0.16, f14Mat.greigeWall, { colliders });
  addGlassWallSeg(root, X(32) + 0.17, Z(98), X(32) + 0.17, Z(56), WALL_H, cm.glass, cm.blackSteel);
  addWindowTrim(root, X(34) + 0.08, Z(98), X(34) + 0.08, Z(56), { radiators: false });
  addWallSeg(root, X(32) + 0.16, Z(56), X(32) + 0.16, Z(27), WALL_H, 0.16, f14Mat.greigeWall, { colliders });

  // North back core wall (v=27, u=32..434) recessed cleanly inside nCore & all 3 North ribbon windows
  addWallSeg(root, X(32) + 0.16, Z(27) + 0.16, X(434) - 0.14, Z(27) + 0.16, WALL_H, 0.16, f14Mat.greigeWall, { colliders });

  // NE Staircase solid East wall (recessed inside neStairCore) + step-out glass return (inside neRetGlass) + East panoramic glass (inside eGlass)
  addWallSeg(root, X(434) - 0.14, Z(27) + 0.16, X(434) - 0.14, Z(123), WALL_H, 0.16, f14Mat.greigeWall, { colliders });
  addGlassWallSeg(frontGroup, X(434), Z(123) + 0.18, X(459) - 0.18, Z(123) + 0.18, WALL_H, cm.glass, cm.blackSteel);
  addGlassWallSeg(frontGroup, X(459) - 0.18, Z(123) + 0.18, X(459) - 0.18, Z(350), WALL_H, cm.glass, cm.blackSteel);
  addWindowTrim(frontGroup, X(457) - 0.06, Z(128), X(457) - 0.06, Z(348), { radiators: true });

  // ── 2. Room 9 — Kitchen / Tea Room (Photorealistic Match to 8 Reference Photos, u: 34..126, v: 28..126) ─
  // Fluted champagne-bronze South wall (u=74..126, v=126)
  addWallSeg(root, X(74), Z(126), X(126), Z(126), WALL_H * 0.94, 0.14, f14Mat.flutedBronze, { colliders });
  // North wall splits cleanly at u=82 (Photos 4, 5, 6, 8!): matte dark charcoal-grey wall panels (u=34..82) + fluted champagne-bronze awards wall (u=82..125)
  {
    const kNorthCharcoalMat = new THREE.MeshStandardMaterial({ color: "#32353a", roughness: 0.72, metalness: 0.04 });
    const kExitDoorGreyMat = new THREE.MeshStandardMaterial({ color: "#4b4f56", roughness: 0.62, metalness: 0.06 });
    const kTerracottaMat = new THREE.MeshStandardMaterial({ color: "#6d231b", roughness: 0.76 });
    const kEastBeigeMat = new THREE.MeshStandardMaterial({ color: "#a49272", roughness: 0.62 });
    const kWallH = WALL_H * 0.94;

    // Matte dark charcoal-grey NW North wall panels (u=44..82, v=29)
    addWallSeg(root, X(44), Z(29), X(82), Z(29), kWallH, 0.12, kNorthCharcoalMat);
    // Crisp dark architectural panel reveal groove (Photo 6!)
    addBox(root, X(68), 0.02, Z(29.8), 0.018, kWallH - 0.04, 0.016, f14Mat.darkCharcoal, { cast: false });
    // Flush stepped matte-grey Emergency Fire Exit Door (u=44..56, v=30.2, Photos 6, 7, 8!)
    addBox(root, X(50), 0.02, Z(30.1), X(56.5) - X(44), kWallH - 0.02, 0.09, kExitDoorGreyMat);
    // Light-grey rectangular entrance doormat directly in front of NW exit door (Photos 6, 7, 8!)
    addBox(root, X(50.2), 0.032, Z(33.4), 0.88, 0.008, 0.56, new THREE.MeshStandardMaterial({ color: "#8e9194", roughness: 0.96 }), { cast: false });
    // Glowing neon-green EXIT sign overhead on NW exit door (Photos 6, 7, 8!)
    const nwExitTex = makeSignTexture(160, 64, (g, w, h) => {
      g.fillStyle = "#0b2e1b"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#39d97e"; g.lineWidth = 4; g.strokeRect(3, 3, w - 6, h - 6);
      g.fillStyle = "#5bffa2"; g.font = "800 36px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText("EXIT", w * 0.5, h * 0.5 + 1);
    });
    addSignPlane(root, 0.34, 0.14, nwExitTex, X(49.5), 2.54, Z(30.9), 0, true);
    // White ribbed wall radiator mounted along lower charcoal NW panel (u=59..79, Photo 6!)
    const nwRadW = X(79) - X(59);
    const nwRadX = (X(59) + X(79)) * 0.5;
    addBox(root, nwRadX, 0.14, Z(30.8), nwRadW, 0.60, 0.08, f14Mat.whiteMat);
    for (let i = 0; i < 16; i++) {
      const rx = X(59.6) + (i / 15) * (nwRadW - 0.08);
      addBox(root, rx, 0.16, Z(31.25), 0.018, 0.56, 0.022, f14Mat.greigeWall, { cast: false });
    }
    // Fluted champagne-bronze NE North awards wall (u=82..125, v=29) + slim charcoal edge trim
    addWallSeg(root, X(82), Z(29), X(125), Z(29), kWallH, 0.10, f14Mat.flutedBronze);
    addBox(root, X(82.1), 0.02, Z(29.8), 0.036, kWallH - 0.02, 0.08, f14Mat.darkCharcoal, { cast: false });

    // Rich Matte Terracotta-Burgundy West Interior Wall & Projecting NW Corner Pilaster (Photos 2, 3, 7, 8!)
    // NW corner projecting terracotta pilaster (u=33..44, v=28..56) with flush recessed wall access panel (Photo 7!)
    addBox(root, X(38.5), 0.02, Z(42), X(44) - X(33), kWallH - 0.02, Z(56) - Z(28), kTerracottaMat);
    colliders.push({ x: X(38.5), z: Z(42), hw: (X(44) - X(33)) * 0.5, hd: (Z(56) - Z(28)) * 0.5 });
    // Flush recessed square access panel outline on East face of NW terracotta pilaster (Photo 7!)
    addBox(root, X(44.1), 1.38, Z(44), 0.012, 0.34, 0.26, new THREE.MeshStandardMaterial({ color: "#581b15", roughness: 0.8 }), { cast: false });
    addBox(root, X(44.16), 1.40, Z(44), 0.012, 0.30, 0.22, kTerracottaMat, { cast: false });
    // South-West terracotta wall return flanking the LG refrigerator (kept inside West exterior glass plane)
    addBox(root, X(35.0), 0.02, Z(102), 0.14, kWallH - 0.02, Z(108) - Z(96), kTerracottaMat);
    // Terracotta window jambs, header soffit & lower wall apron under West panoramic window (kept inside wGlass at -15.25)
    addBox(root, X(35.2), 0.02, Z(76), 0.16, 0.76, Z(96) - Z(56), kTerracottaMat);
    addBox(root, X(35.2), kWallH - 0.24, Z(76), 0.18, 0.24, Z(96) - Z(56), kTerracottaMat);
    // Crisp white marble window sill + dark bronze-charcoal 2x2 mullions + casement handle + white radiator under sill (Photo 3!)
    addBox(root, X(35.6), 0.76, Z(76), 0.22, 0.036, Z(96) - Z(56), f14Mat.whiteMat);
    addBox(root, X(34.8), 1.48, Z(76), 0.06, 0.065, Z(96) - Z(56), f14Mat.darkCharcoal, { cast: false });
    addBox(root, X(34.8), 0.78, Z(76), 0.06, kWallH - 1.02, 0.07, f14Mat.darkCharcoal, { cast: false });
    // Casement lever handle on lower North window sash (Photo 3!)
    addBox(root, X(35.2), 1.44, Z(68), 0.04, 0.024, 0.13, f14Mat.stainless, { cast: false });
    // Roller blind top valance box & hanging beaded pull-chain on South window jamb (Photos 2 & 3!)
    addBox(root, X(35.8), kWallH - 0.28, Z(76), 0.07, 0.08, Z(95.5) - Z(56.5), f14Mat.greigeWall, { cast: false });
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.92, 6), f14Mat.stainless);
    chain.position.set(X(35.0), 1.98, Z(95.2));
    root.add(chain);
    // White ribbed radiator neatly tucked under the West window sill (Photo 3!)
    addBox(root, X(35.2), 0.12, Z(77), 0.10, 0.56, 1.55, f14Mat.whiteMat);
    for (let i = 0; i < 12; i++) {
      addBox(root, X(35.8), 0.14, Z(77) - 0.70 + i * 0.127, 0.018, 0.52, 0.018, f14Mat.greigeWall, { cast: false });
    }

    // East wall inside Kitchen (u=126): warm matte champagne-beige interior paneling (v=28..90, Photo 4 & 5 right edge!) backing the TV + deep maroon structural core + low horizontal viewing slot into Room 8
    addWallSeg(root, X(126), Z(28), X(126), Z(50), kWallH, 0.18, f14Mat.maroonWall, { colliders });
    addWallSeg(root, X(126), Z(50), X(126), Z(90), kWallH - 0.54, 0.18, f14Mat.maroonWall, { y0: 0.54, colliders });
    addWallSeg(root, X(126), Z(50), X(126), Z(90), 0.10, 0.18, f14Mat.darkCharcoal, { y0: 0.0 });
    addBox(root, X(126), 0.10, Z(70), 0.03, 0.44, Z(90) - Z(50) - 0.06, cm.glass, { cast: false });
    // Warm matte champagne-beige architectural cladding on Kitchen interior face of East wall (v=29..89, Photo 4 & 5!)
    addBox(root, X(124.7), 0.54, Z(69.5), 0.035, kWallH - 0.54, Z(89.5) - Z(50), kEastBeigeMat, { cast: false });
    addBox(root, X(124.7), 0.02, Z(39.5), 0.035, kWallH - 0.02, Z(50) - Z(29), kEastBeigeMat, { cast: false });
  }

  // Matte dark charcoal-slate architectural exterior wall & Column C6 ([126, 123]) directly in front of Kitchen (Image 2!)
  {
    const kWallH = WALL_H * 0.94;
    const darkSlateMat = new THREE.MeshStandardMaterial({ color: "#43484d", roughness: 0.64, metalness: 0.05 });
    const darkSlateDeepMat = new THREE.MeshStandardMaterial({ color: "#363a3f", roughness: 0.68, metalness: 0.04 });
    const darkSeamMat = new THREE.MeshStandardMaterial({ color: "#23262a", roughness: 0.78 });
    const mahoganyFrameMat = new THREE.MeshStandardMaterial({ color: "#5c241e", roughness: 0.48, metalness: 0.06 });
    const speakerBodyMat = new THREE.MeshStandardMaterial({ color: "#76797d", roughness: 0.52, metalness: 0.18 });
    const speakerFaceMat = new THREE.MeshStandardMaterial({ color: "#9da0a4", roughness: 0.46, metalness: 0.24 });

    // South section of Kitchen East wall (v=108..126) clad seamlessly in matte dark slate-grey + baseboard
    addWallSeg(root, X(126), Z(108), X(126), Z(126), kWallH, 0.18, darkSlateMat, { colliders });
    addBox(root, X(126) + 0.095, 0.02, Z(117), 0.014, 0.085, Z(126) - Z(108), f14Mat.darkCharcoal, { cast: false });
    // South exterior cladding of Kitchen South wall (u=74..126, v=126) facing the narrow dark-grey corridor!
    const corrLenX = X(126) - X(74);
    const corrMidX = (X(74) + X(126)) * 0.5;
    addBox(root, corrMidX, 0.02, Z(126) + 0.085, corrLenX, kWallH - 0.02, 0.04, darkSlateMat);
    addBox(root, corrMidX, 0.02, Z(126) + 0.108, corrLenX, 0.085, 0.012, f14Mat.darkCharcoal, { cast: false });

    // Structural Column C6 ([126, 123]) clad seamlessly in matte dark charcoal-slate + high-mounted angled grey PA speaker (Image 2!)
    addBox(root, X(126), 0.02, Z(123), 0.74, kWallH - 0.02, 0.74, darkSlateMat);
    addBox(root, X(126), 0.02, Z(123), 0.76, 0.085, 0.76, f14Mat.darkCharcoal, { cast: false });
    colliders.push({ x: X(126), z: Z(123), hw: 0.39, hd: 0.39 });
    // Angled dual-driver silver-grey PA speaker mounted high on East-South face of Column C6
    const spk6G = new THREE.Group();
    spk6G.position.set(X(126) + 0.42, 2.74, Z(123) + 0.18);
    spk6G.rotation.set(0.18, 0.24, -0.14);
    addBox(spk6G, 0, -0.13, 0, 0.24, 0.28, 0.34, speakerBodyMat);
    addBox(spk6G, 0.125, -0.11, 0, 0.014, 0.24, 0.30, speakerFaceMat, { cast: false });
    for (const [sy, r] of [[-0.04, 0.046], [0.07, 0.028]]) {
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.016, 12), f14Mat.darkCharcoal);
      cone.rotation.z = Math.PI * 0.5;
      cone.position.set(0.132, sy, 0.06);
      spk6G.add(cone);
    }
    root.add(spk6G);

    // Rich dark mahogany-burgundy wood-framed Kitchen glass entrance (v=90..108) + tall tubular stainless H-pull handles (Image 2!)
    const kDoorLen = Z(108) - Z(90);
    addBox(root, X(126), 2.58, Z(99), 0.24, kWallH - 2.58, kDoorLen + 0.18, mahoganyFrameMat);
    addBox(root, X(126), 0.02, Z(90.2), 0.24, 2.58, 0.12, mahoganyFrameMat);
    addBox(root, X(126), 0.02, Z(107.8), 0.24, 2.58, 0.12, mahoganyFrameMat);
    // Frameless clear glass leaf swung slightly inward (walkable, zero collider) + tall double brushed-steel H-pull handle
    const kLeafG = new THREE.Group();
    kLeafG.position.set(X(126) - 0.02, 0.02, Z(90.9));
    kLeafG.rotation.y = 0.24;
    addBox(kLeafG, 0, 0, 0.58, 0.026, 2.52, 1.12, cm.glass, { cast: false });
    for (const hx of [-0.048, 0.048]) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 1.14, 10), f14Mat.chrome);
      bar.position.set(hx, 1.08, 1.02);
      kLeafG.add(bar);
    }
    for (const hy of [0.64, 1.52]) {
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.10, 8), f14Mat.chrome);
      pin.rotation.z = Math.PI * 0.5;
      pin.position.set(0, hy, 1.02);
      kLeafG.add(pin);
    }
    root.add(kLeafG);

    // Sleek matte-black tapered square planter + lush dark-green broad-leaf indoor tree directly beside Kitchen door (Image 2!)
    const potX = X(129.6);
    const potZ = Z(113.8);
    const potG = new THREE.Group();
    potG.position.set(potX, 0.02, potZ);
    const potMat = new THREE.MeshStandardMaterial({ color: "#191b1e", roughness: 0.48, metalness: 0.12 });
    const leafDarkMat = new THREE.MeshStandardMaterial({ color: "#1f4725", roughness: 0.44 });
    const leafMidMat = new THREE.MeshStandardMaterial({ color: "#2d5e31", roughness: 0.46 });
    const stemMat = new THREE.MeshStandardMaterial({ color: "#4e3a28", roughness: 0.82 });
    const potMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.13, 0.44, 4), potMat);
    potMesh.rotation.y = Math.PI * 0.25;
    potMesh.position.y = 0.22;
    potMesh.castShadow = true;
    potG.add(potMesh);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.022, 0.52, 7), stemMat);
    trunk.position.y = 0.62;
    potG.add(trunk);
    // Layered glossy broad tropical leaves fanning gracefully outward
    const leafSpecs = [
      [0.00, 0.96, 0.00, 0.18, 0.28, 0.1, 0.0],
      [0.20, 0.88, 0.14, 0.15, 0.26, 0.55, 0.6],
      [-0.22, 0.86, 0.12, 0.15, 0.25, 0.58, 2.5],
      [0.16, 0.84, -0.18, 0.16, 0.25, 0.52, -0.8],
      [-0.18, 0.90, -0.16, 0.15, 0.24, 0.48, -2.3],
      [0.28, 0.78, -0.02, 0.14, 0.24, 0.78, 0.0],
      [-0.26, 0.76, -0.02, 0.14, 0.23, 0.76, 3.1],
      [0.02, 0.80, 0.26, 0.14, 0.24, 0.72, 1.5],
      [-0.04, 0.82, -0.24, 0.14, 0.23, 0.68, -1.6],
      [0.10, 1.02, 0.08, 0.13, 0.20, 0.28, 0.9],
      [-0.10, 1.00, -0.08, 0.13, 0.20, 0.25, -2.1],
    ];
    for (let li = 0; li < leafSpecs.length; li++) {
      const [lx, ly, lz, lw, ll, tilt, yaw] = leafSpecs[li];
      const leaf = new THREE.Mesh(
        new THREE.SphereGeometry(0.5, 8, 6),
        li % 2 === 0 ? leafDarkMat : leafMidMat,
      );
      leaf.scale.set(lw, 0.025, ll);
      leaf.position.set(lx, ly, lz);
      leaf.rotation.order = "YXZ";
      leaf.rotation.set(tilt, yaw, 0);
      leaf.castShadow = true;
      potG.add(leaf);
    }
    root.add(potG);
    colliders.push({ x: potX, z: potZ, hw: 0.22, hd: 0.22 });

    // Walk-Mode Ceiling Downlights & Smoke Sensor in front of Kitchen & recessed dark-grey corridor (roofCapGroup!)
    for (const [du, dv] of [[132, 118], [135, 116], [104, 138], [86, 138]]) {
      const dl = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.016, 8), f14Mat.warmLed);
      dl.position.set(X(du), WALL_H - 0.075, Z(dv));
      roofCapGroup.add(dl);
    }
    const kitSmoke = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.082, 0.035, 12), f14Mat.whiteMat);
    kitSmoke.position.set(X(148), WALL_H - 0.08, Z(136));
    roofCapGroup.add(kitSmoke);
  }
  // ── Room 9 Kitchen Interior: Sculptural T-Island, Kitchenette & LG Fridge, North Coffee/Wine/Awards Bar, High-Top Pub Tables & Ceiling ─
  {
    // Procedural olive-gold/brown mottled natural granite texture (Kitchenette backsplash & Coffee Bar top — Photos 2, 4, 5!)
    const kOliveGraniteTex = makeSignTexture(256, 256, (g, w, h) => {
      g.fillStyle = "#7a6e54";
      g.fillRect(0, 0, w, h);
      const specks = ["#483f2e", "#a49674", "#28241d", "#c2b48e", "#5d553e", "#363024"];
      for (let i = 0; i < 650; i++) {
        const px = (i * 67 + 13) % w;
        const py = (i * 113 + 29) % h;
        g.fillStyle = specks[i % specks.length];
        g.globalAlpha = 0.42;
        g.beginPath();
        g.ellipse(px, py, 4 + (i % 9), 2 + (i % 5), (i % 6) * 0.5, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1.0;
    }, { repeat: true });
    kOliveGraniteTex.repeat.set(2.5, 1.5);
    const kOliveGraniteMat = new THREE.MeshStandardMaterial({ map: kOliveGraniteTex, roughness: 0.22, metalness: 0.14 });

    // Procedural dramatic black-and-silver/gold veined marble countertop texture for T-Shaped Island (Photos 2, 3, 7!)
    const kIslandMarbleTex = makeSignTexture(512, 512, (g, w, h) => {
      g.fillStyle = "#191b1f";
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 40; i++) {
        g.fillStyle = i % 2 === 0 ? "rgba(48,50,56,0.34)" : "rgba(12,13,16,0.38)";
        g.beginPath();
        g.ellipse((i * 73) % w, (i * 97) % h, 50 + (i % 35), 14 + (i % 16), 0.25, 0, Math.PI * 2);
        g.fill();
      }
      // Sweeping diagonal silver-white & warm gold mineral veins
      g.lineCap = "round";
      for (let v = 0; v < 26; v++) {
        g.strokeStyle = v % 3 === 0 ? "rgba(222,224,220,0.62)" : v % 3 === 1 ? "rgba(198,176,132,0.44)" : "rgba(155,158,162,0.36)";
        g.lineWidth = v % 5 === 0 ? 3.4 : 1.5;
        g.beginPath();
        let vx = (v * 41) % w;
        let vy = (v * 23) % h;
        g.moveTo(vx, vy);
        for (let s = 0; s < 6; s++) {
          vx += 34 + ((v * 17 + s * 19) % 38);
          vy += ((s % 2 ? 1 : -1) * (10 + (v * 11) % 18)) + 8;
          g.lineTo(vx % (w + 30), vy % (h + 30));
        }
        g.stroke();
      }
    }, { repeat: true });
    kIslandMarbleTex.repeat.set(2, 2);
    const kIslandMarbleMat = new THREE.MeshStandardMaterial({ map: kIslandMarbleTex, roughness: 0.14, metalness: 0.18 });

    const kBronzeCabMat = new THREE.MeshStandardMaterial({ color: "#3d3328", roughness: 0.56, metalness: 0.08 });
    const kCharcoalDoorMat = new THREE.MeshStandardMaterial({ color: "#3f4247", roughness: 0.44, metalness: 0.14 });
    const kOliveLeatherMat = new THREE.MeshStandardMaterial({ color: "#556846", roughness: 0.56, metalness: 0.04 });
    const kOliveSeamMat = new THREE.MeshStandardMaterial({ color: "#3e4d32", roughness: 0.68 });
    const kStoolRedMat = new THREE.MeshStandardMaterial({ color: "#c92527", roughness: 0.36, metalness: 0.06 });
    const kStoolBlackMat = new THREE.MeshStandardMaterial({ color: "#1c1f24", roughness: 0.38, metalness: 0.08 });
    const kOvenRoseTrimMat = new THREE.MeshStandardMaterial({ color: "#8c6556", roughness: 0.32, metalness: 0.58 });
    const kPendantCrimsonMat = new THREE.MeshStandardMaterial({ color: "#9c2b2f", roughness: 0.84, side: THREE.DoubleSide });
    const kPendantCrimsonDeepMat = new THREE.MeshStandardMaterial({ color: "#721d22", roughness: 0.86, side: THREE.DoubleSide });
    const kPendantWarmInnerMat = new THREE.MeshStandardMaterial({
      color: "#ebd39b",
      emissive: "#d8a855",
      emissiveIntensity: 0.38,
      roughness: 0.88,
      side: THREE.DoubleSide,
    });
    const kPendantPipingMat = new THREE.MeshStandardMaterial({ color: "#d9dce2", roughness: 0.52 });

    // Helper: Iconic Molded Reuleaux-Triangular Bar Stool on Chrome Pedestal & Matching Triangular Base (Photos 2, 4, 5, 6, 8!)
    const addKitchenTriStool = (parent, sx, sz, isRed = true, rotY = 0) => {
      const sg = new THREE.Group();
      sg.position.set(sx, 0.03, sz);
      sg.rotation.y = rotY;
      const mat = isRed ? kStoolRedMat : kStoolBlackMat;
      // Rounded triangular floor base plate
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.23, 0.018, 3), mat);
      base.position.y = 0.009;
      base.castShadow = true;
      sg.add(base);
      // Central chrome lower hydraulic shaft + colored upper sleeve
      const chromeCol = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.34, 12), f14Mat.chrome);
      chromeCol.position.y = 0.18;
      sg.add(chromeCol);
      const upperCol = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.034, 0.34, 12), mat);
      upperCol.position.y = 0.50;
      sg.add(upperCol);
      // Curved wrap-around molded footrest ring (y = 0.28)
      const footRing = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.015, 8, 18), mat);
      footRing.rotation.x = Math.PI * 0.5;
      footRing.position.y = 0.28;
      sg.add(footRing);
      // 3 sculpted triangular frame legs descending from seat corners to footrest ring
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.42, 0.024), mat);
        leg.position.set(Math.cos(a) * 0.175, 0.49, Math.sin(a) * 0.175);
        leg.rotation.y = -a;
        sg.add(leg);
      }
      // Molded rounded-triangular saddle seat (y = 0.72)
      const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.19, 0.042, 3), mat);
      seat.position.y = 0.715;
      seat.castShadow = true;
      sg.add(seat);
      // Softly bevelled seat top lip
      const seatRim = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.02, 6, 3), mat);
      seatRim.rotation.x = Math.PI * 0.5;
      seatRim.rotation.z = Math.PI / 6;
      seatRim.position.y = 0.735;
      sg.add(seatRim);
      parent.add(sg);
    };

    // Helper: Olive-Moss-Green Distressed Leather Counter Bar Armchair on Slender Black Sled Frame (Photos 2 & 3!)
    const addOliveBarArmchair = (parent, ax, az, rotY = 0) => {
      const ag = new THREE.Group();
      ag.position.set(ax, 0.03, az);
      ag.rotation.y = rotY;
      // Slender matte-black steel bar-height frame legs & cross footrest stretchers
      for (const lx of [-0.23, 0.23]) {
        for (const lz of [-0.21, 0.21]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.009, 0.66, 8), f14Mat.darkCharcoal);
          leg.position.set(lx, 0.33, lz);
          ag.add(leg);
        }
        // Side lower rails
        addBox(ag, lx, 0.22, 0, 0.016, 0.016, 0.43, f14Mat.darkCharcoal, { cast: false });
      }
      // Front & rear footrest stretchers
      addBox(ag, 0, 0.22, 0.21, 0.46, 0.018, 0.018, f14Mat.darkCharcoal, { cast: false });
      addBox(ag, 0, 0.22, -0.21, 0.46, 0.018, 0.018, f14Mat.darkCharcoal, { cast: false });
      // Plush square olive-green leather seat cushion w/ piped perimeter trim
      addBox(ag, 0, 0.65, 0.01, 0.49, 0.095, 0.47, kOliveLeatherMat);
      addBox(ag, 0, 0.65, 0.245, 0.49, 0.016, 0.016, kOliveSeamMat, { cast: false });
      // Upright slightly-tilted pillow-edge olive leather backrest
      const bk = new THREE.Group();
      bk.position.set(0, 0.72, -0.21);
      bk.rotation.x = -0.09;
      addBox(bk, 0, 0, 0, 0.48, 0.40, 0.085, kOliveLeatherMat);
      addBox(bk, 0, 0.395, 0, 0.49, 0.016, 0.088, kOliveSeamMat, { cast: false });
      ag.add(bk);
      // Iconic high boxed stitched olive-green leather armrests (Photo 2 & 3!)
      for (const s of [-1, 1]) {
        addBox(ag, s * 0.245, 0.72, 0.02, 0.068, 0.25, 0.46, kOliveLeatherMat);
        addBox(ag, s * 0.245, 0.968, 0.02, 0.072, 0.014, 0.465, kOliveSeamMat, { cast: false });
      }
      parent.add(ag);
    };

    // Helper: Square Matte-Black High-Top Pub Table on Brushed Bronze-Charcoal Pedestal (Photos 4, 5, 6, 8!)
    const addKitchenHighTop = (parent, tx, tz, size = 0.68, h = 1.00) => {
      const tg = new THREE.Group();
      tg.position.set(tx, 0.03, tz);
      // Crossed matte-black star floor base (Photo 6!)
      addBox(tg, 0, 0.012, 0, 0.54, 0.024, 0.055, f14Mat.darkCharcoal, { cast: false });
      addBox(tg, 0, 0.012, 0, 0.055, 0.024, 0.54, f14Mat.darkCharcoal, { cast: false });
      // Slender metallic pedestal column
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.036, h - 0.06, 14), kBronzeCabMat);
      col.position.y = (h - 0.06) * 0.5 + 0.02;
      col.castShadow = true;
      tg.add(col);
      // Crisp matte-black square tabletop
      addBox(tg, 0, h - 0.032, 0, size, 0.032, size, f14Mat.darkCharcoal);
      parent.add(tg);
    };

    // Helper: Oversized Crimson-Red Origami Faceted Felt Pendant (Photos 2, 3, 7, 8!)
    const addKitchenCrimsonPendant = (parent, px, pz, py = 2.12, scale = 1.15) => {
      const pG = new THREE.Group();
      pG.position.set(px, py, pz);
      const cordH = Math.max(0.28, WALL_H - py - 0.34 * scale);
      const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.068, 0.04, 12), f14Mat.darkCharcoal);
      canopy.position.y = WALL_H - py - 0.055;
      pG.add(canopy);
      // Center braided cord + 2 fine steel suspension wires (Photo 2 & 3!)
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, cordH, 8), f14Mat.darkCharcoal);
      cord.position.y = 0.30 * scale + cordH * 0.5;
      pG.add(cord);
      for (const sx of [-0.32 * scale, 0.32 * scale]) {
        const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, cordH + 0.08, 6), f14Mat.stainless);
        wire.position.set(sx, 0.28 * scale + cordH * 0.5, 0);
        pG.add(wire);
      }
      // Sculpted 8-sided origami crimson felt dome + skirt
      const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.11 * scale, 0.56 * scale, 0.25 * scale, 8), kPendantCrimsonMat);
      dome.position.y = 0.19 * scale;
      dome.castShadow = true;
      pG.add(dome);
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.56 * scale, 0.64 * scale, 0.14 * scale, 8, 1, true), kPendantCrimsonDeepMat);
      skirt.position.y = 0.015 * scale;
      skirt.castShadow = true;
      pG.add(skirt);
      // Crisp light-grey/white piping seams along origami facets
      for (const [ry, rr] of [[0.085 * scale, 0.562 * scale], [-0.05 * scale, 0.642 * scale]]) {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.008 * scale, 6, 8), kPendantPipingMat);
        rim.rotation.x = Math.PI * 0.5;
        rim.rotation.z = Math.PI / 8;
        rim.position.y = ry;
        pG.add(rim);
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.01 * scale, 0.50 * scale, 0.01 * scale), kPendantPipingMat);
        rib.position.set(Math.cos(a) * 0.34 * scale, 0.18 * scale, Math.sin(a) * 0.34 * scale);
        rib.rotation.y = -a;
        rib.rotation.z = 1.07;
        pG.add(rib);
      }
      // Warm illuminated felt underside liner (Photo 2!)
      const liner = new THREE.Mesh(new THREE.CylinderGeometry(0.62 * scale, 0.54 * scale, 0.12 * scale, 8, 1, true), kPendantWarmInnerMat);
      liner.position.y = 0.01 * scale;
      pG.add(liner);
      const underRing = new THREE.Mesh(new THREE.RingGeometry(0.20 * scale, 0.63 * scale, 8), kPendantWarmInnerMat);
      underRing.rotation.x = Math.PI * 0.5;
      underRing.position.y = -0.045 * scale;
      pG.add(underRing);
      const glow = new THREE.Mesh(new THREE.CircleGeometry(0.20 * scale, 12), f14Mat.warmLed);
      glow.rotation.x = Math.PI * 0.5;
      glow.position.y = 0.04 * scale;
      pG.add(glow);
      parent.add(pG);
    };

    // 1. EAST KITCHEN WALL-MOUNTED GLOSSY SMART TV (facing West into Tea Room, Photo 4 right reflection!)
    addBox(root, X(124.2), 1.46, Z(66), 0.065, 0.88, 1.54, f14Mat.screenDark);
    addBox(root, X(123.6), 1.50, Z(66), 0.014, 0.80, 1.46, f14Mat.screenGlow, { cast: false });

    // 2. ICONIC SCULPTURAL T-SHAPED POLYGONAL GRANITE ISLAND + CRIMSON STAR CUTOUT + OLIVE BAR ARMCHAIRS + RED TRI-STOOLS (Photos 2, 3, 7, 8!)
    {
      const islCenterZ = Z(75);
      // West Wing perpendicular to West window (u=37..62, Z=75): dark charcoal base + dramatically veined marble top
      const wingW = X(62) - X(37);
      const wingCX = (X(37) + X(62)) * 0.5;
      addBox(root, wingCX, 0.03, islCenterZ, wingW - 0.16, 0.88, 0.62, f14Mat.darkCharcoal);
      addBox(root, wingCX, 0.91, islCenterZ, wingW + 0.04, 0.055, 0.86, kIslandMarbleMat);

      // East Crossbar (u=61..72, v=61..89): faceted origami-cut charcoal frame housing the crimson geometric star & INTRODUCING WORLD STANDARDS plaque!
      const barX = X(66.5);
      const barD = Z(89) - Z(61);
      // Dramatic faceted origami polygonal front & end apron wings (Photos 7 & 8!)
      addBox(root, barX, 0.91, islCenterZ, 0.84, 0.055, barD + 0.12, kIslandMarbleMat);
      // Top & bottom charcoal structural frame rails
      addBox(root, barX, 0.83, islCenterZ, 0.68, 0.08, barD, f14Mat.darkCharcoal);
      addBox(root, barX, 0.03, islCenterZ, 0.68, 0.08, barD, f14Mat.darkCharcoal);
      // Faceted triangular side corner columns (Photo 7 & 8!)
      for (const s of [-1, 1]) {
        const ez = islCenterZ + s * (barD * 0.5 - 0.16);
        addBox(root, barX, 0.03, ez, 0.68, 0.88, 0.34, f14Mat.charcoalCab);
        // Sculpted angled diagonal origami triangle plates on East face (Photo 7 & 8!)
        const triA = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.58, 0.82), kCharcoalDoorMat);
        triA.position.set(barX + 0.35, 0.68, islCenterZ + s * (barD * 0.28));
        triA.rotation.x = s * 0.44;
        triA.castShadow = true;
        root.add(triA);
        const triB = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.52, 0.78), kCharcoalDoorMat);
        triB.position.set(barX + 0.35, 0.25, islCenterZ + s * (barD * 0.30));
        triB.rotation.x = -s * 0.46;
        triB.castShadow = true;
        root.add(triB);
      }
      // Iconic recessed Crimson-Red Geometric Star Plaque with "INTRODUCING / WORLD / STANDARDS" (Photos 7 & 8!)
      const starSignTex = makeSignTexture(512, 512, (g, w, h) => {
        g.clearRect(0, 0, w, h);
        // Matte black outer star rim
        const drawStar = (radOut, radIn, fill, stroke, lw) => {
          g.beginPath();
          for (let i = 0; i < 10; i++) {
            const r = i % 2 === 0 ? radOut : radIn;
            const a = (i * Math.PI) / 5 - Math.PI * 0.5 + 0.18;
            const px = w * 0.5 + Math.cos(a) * r;
            const py = h * 0.52 + Math.sin(a) * r;
            if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
          }
          g.closePath();
          if (fill) { g.fillStyle = fill; g.fill(); }
          if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); }
        };
        g.fillStyle = "#16181c";
        g.fillRect(0, 0, w, h);
        drawStar(235, 118, "#101114", "#2a2d33", 8);
        drawStar(205, 102, "#611915", "#14161a", 12);
        g.fillStyle = "#ebe6dd";
        g.font = "700 32px sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText("INTRODUCING", w * 0.5, h * 0.42);
        g.fillText("WORLD", w * 0.5, h * 0.52);
        g.fillText("STANDARDS", w * 0.5, h * 0.62);
      });
      addSignPlane(root, 0.88, 0.78, starSignTex, barX + 0.30, 0.46, islCenterZ, Math.PI * 0.5, false);

      // Authentic Island Countertop Props (Photos 2 & 7!): Glass teapot w/ tea, cream floral tissue box, ribbed mug, clear water bottle!
      // Glass teapot w/ amber tea & blue lid (Photo 7!)
      const tpG = new THREE.Group();
      tpG.position.set(barX - 0.08, 0.965, Z(73));
      const tpBody = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.075, 0.095, 14), cm.glass);
      tpBody.position.y = 0.05;
      tpG.add(tpBody);
      const tpTea = new THREE.Mesh(new THREE.CylinderGeometry(0.060, 0.066, 0.042, 12), new THREE.MeshStandardMaterial({ color: "#b87822", roughness: 0.25 }));
      tpTea.position.y = 0.025;
      tpG.add(tpTea);
      const tpLid = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.018, 12), f14Mat.royalBlue);
      tpLid.position.y = 0.104;
      tpG.add(tpLid);
      root.add(tpG);
      // Cream floral tissue box + white mug (Photo 7!)
      addBox(root, barX - 0.12, 0.965, Z(76.5), 0.13, 0.095, 0.23, f14Mat.whiteMat, { cast: false });
      const kMug = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.038, 0.095, 12), f14Mat.whiteMat);
      kMug.position.set(barX + 0.08, 1.012, Z(79));
      root.add(kMug);
      // Clear mineral water bottle centered on West wing (Photos 2 & 7!)
      const btl = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.034, 0.22, 10), cm.glass);
      btl.position.set(X(49), 1.075, Z(74.5));
      root.add(btl);
      const btlCap = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.022, 8), f14Mat.tealChair);
      btlCap.position.set(X(49), 1.19, Z(74.5));
      root.add(btlCap);

      // TWO Olive-Moss-Green Leather Counter Bar Armchairs on opposite sides of West Island Wing (Photos 2 & 3!)
      addOliveBarArmchair(root, X(42.5), Z(67.2), 0);           // North side beside window, facing South toward island
      addOliveBarArmchair(root, X(44.5), Z(82.8), Math.PI);     // South side facing North toward island & LG fridge
      // TWO Vibrant Crimson-Red Molded Triangular Bar Stools tucked along North side of West Wing (Photos 2, 7, 8!)
      addKitchenTriStool(root, X(51.5), Z(68.2), true, 0.3);
      addKitchenTriStool(root, X(57.5), Z(68.2), true, -0.2);

      // Two Oversized Crimson-Red Origami Faceted Felt Pendants suspended directly over T-Island (Photos 2, 3, 7, 8!)
      addKitchenCrimsonPendant(root, X(51), Z(75), 2.10, 1.18);
      addKitchenCrimsonPendant(root, X(66.5), Z(75), 2.10, 1.16);

      colliders.push({ x: X(53), z: islCenterZ, hw: 1.38, hd: 1.15 });
    }

    // 3. MAIN KITCHENETTE CABINETRY & LG STAINLESS REFRIGERATOR WALL (u=34..74, v=108, facing North -Z — Photo 2!)
    {
      const kWallFrontZ = Z(108) - 0.075;
      const fridgeX = X(34.5) + 0.42; // Flush inside terracotta West wall
      const cabX0 = fridgeX + 0.39;
      const cabX1 = X(74) - 0.06;
      const cabW = cabX1 - cabX0;
      const cabCX = (cabX0 + cabX1) * 0.5;

      // Tall Brushed Stainless-Steel LG Bottom-Freezer Refrigerator + Dark Bronze Overhead Cabinet (Photo 2!)
      addBox(root, fridgeX, 0.02, kWallFrontZ - 0.35, 0.74, 2.02, 0.68, f14Mat.stainless);
      // Dark bronze-espresso overhead filler cabinet cleanly above LG fridge
      addBox(root, fridgeX, 2.04, kWallFrontZ - 0.30, 0.76, WALL_H * 0.94 - 2.06, 0.58, kBronzeCabMat);
      // Crisp horizontal fridge/freezer door split seam + vertical black LG ThinQ LED display strip + 10-yr badge
      addBox(root, fridgeX, 0.88, kWallFrontZ - 0.695, 0.72, 0.024, 0.016, f14Mat.darkCharcoal, { cast: false });
      addBox(root, fridgeX, 1.36, kWallFrontZ - 0.696, 0.075, 0.24, 0.012, f14Mat.screenDark, { cast: false });
      addBox(root, fridgeX - 0.26, 1.72, kWallFrontZ - 0.696, 0.06, 0.08, 0.01, f14Mat.darkCharcoal, { cast: false });

      // Dark bronze-espresso outer architectural surround frame
      addBox(root, cabX1 + 0.02, 0.02, kWallFrontZ - 0.34, 0.06, WALL_H * 0.94 - 0.04, 0.68, kBronzeCabMat);
      // Lower Matte-Charcoal Base Cabinets + Mottled Olive-Gold Granite Countertop & Full Backsplash (Photo 2!)
      addBox(root, cabCX, 0.02, kWallFrontZ - 0.34, cabW, 0.88, 0.64, kCharcoalDoorMat);
      addBox(root, cabCX, 0.90, kWallFrontZ - 0.36, cabW + 0.04, 0.05, 0.70, kOliveGraniteMat);
      addBox(root, cabCX, 0.95, kWallFrontZ - 0.025, cabW, 0.72, 0.04, kOliveGraniteMat, { cast: false });

      // Countertop Appliances & Sink (West-to-East matching Photo 2!)
      // (a) White WINIX Countertop Hot/Cold Water Purifier Dispenser beside LG fridge
      const dispX = cabX0 + 0.26;
      addBox(root, dispX, 0.95, kWallFrontZ - 0.32, 0.30, 0.46, 0.30, f14Mat.whiteMat);
      addBox(root, dispX, 1.06, kWallFrontZ - 0.475, 0.22, 0.16, 0.016, f14Mat.greigeWall, { cast: false });
      addBox(root, dispX - 0.05, 1.15, kWallFrontZ - 0.48, 0.028, 0.04, 0.02, f14Mat.chrome, { cast: false });
      addBox(root, dispX + 0.05, 1.15, kWallFrontZ - 0.48, 0.028, 0.04, 0.02, f14Mat.chrome, { cast: false });
      // (b) Small White-and-Blush Countertop Electric Kettle / Mini Cooker (Photo 2 center!)
      const cookX = cabCX - 0.08;
      addBox(root, cookX, 0.95, kWallFrontZ - 0.32, 0.23, 0.24, 0.22, f14Mat.whiteMat);
      addBox(root, cookX, 1.01, kWallFrontZ - 0.435, 0.19, 0.13, 0.012, f14Mat.blushTop, { cast: false });
      // (c) Matte-Black Under-Mount Sink + Tall Curved Matte-Black Gooseneck Faucet + Soap Pump + Paper Towel Roll (Photo 2 East!)
      const sinkX = cabX1 - 0.38;
      addBox(root, sinkX, 0.952, kWallFrontZ - 0.35, 0.52, 0.022, 0.40, f14Mat.darkCharcoal, { cast: false });
      const fStem = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.30, 10), f14Mat.darkCharcoal);
      fStem.position.set(sinkX, 1.10, kWallFrontZ - 0.12);
      root.add(fStem);
      const fArc = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.013, 8, 12, Math.PI), f14Mat.darkCharcoal);
      fArc.rotation.y = Math.PI * 0.5;
      fArc.position.set(sinkX, 1.25, kWallFrontZ - 0.20);
      root.add(fArc);
      // Soap dispenser & vertical paper towel roll
      const soap = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.034, 0.16, 10), f14Mat.whiteMat);
      soap.position.set(sinkX - 0.28, 1.03, kWallFrontZ - 0.18);
      root.add(soap);
      const towel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.24, 12), f14Mat.whiteMat);
      towel.position.set(sinkX + 0.30, 1.07, kWallFrontZ - 0.20);
      root.add(towel);

      // Upper Built-in Dark Bronze Cabinetry: TWIN STACKED BLACK MICROWAVES (West) + SMOKED-GLASS MUG & GLASSWARE DISPLAY CABINET (East) — Photo 2!
      const mwW = 0.64;
      const mwX = cabX0 + mwW * 0.5 + 0.02;
      const glX0 = cabX0 + mwW + 0.06;
      const glW = cabX1 - glX0;
      const glCX = (glX0 + cabX1) * 0.5;
      // Full upper carcass & overhead bulkhead
      addBox(root, cabCX, 1.66, kWallFrontZ - 0.24, cabW, WALL_H * 0.94 - 1.68, 0.48, kBronzeCabMat);
      // Twin stacked built-in black microwaves (y=1.70 and y=2.12, Photo 2!)
      for (const my of [1.71, 2.12]) {
        addBox(root, mwX, my, kWallFrontZ - 0.47, mwW - 0.06, 0.34, 0.04, f14Mat.screenDark, { cast: false });
        addBox(root, mwX - 0.18, my + 0.06, kWallFrontZ - 0.495, 0.10, 0.22, 0.01, f14Mat.darkCharcoal, { cast: false });
        addBox(root, mwX + 0.05, my + 0.05, kWallFrontZ - 0.494, 0.30, 0.24, 0.01, f14Mat.smokedGlass, { cast: false });
      }
      // Two interior display shelves lined with ceramic mugs & glassware behind smoked glass doors (Photo 2!)
      for (const sy of [1.72, 2.14]) {
        addBox(root, glCX, sy, kWallFrontZ - 0.28, glW - 0.06, 0.024, 0.36, kBronzeCabMat, { cast: false });
        for (let m = 0; m < 5; m++) {
          const mx = glX0 + 0.12 + m * ((glW - 0.24) / 4);
          const cup = new THREE.Mesh(
            new THREE.CylinderGeometry(0.036, 0.032, 0.088, 10),
            sy > 2.0 ? cm.glass : (m % 2 === 0 ? f14Mat.whiteMat : f14Mat.flutedBronze),
          );
          cup.position.set(mx, sy + 0.065, kWallFrontZ - 0.30);
          root.add(cup);
        }
      }
      // Smoked glass cabinet door fronts + slim matte-black door stiles
      addBox(root, glCX, 1.70, kWallFrontZ - 0.485, glW - 0.04, 0.86, 0.018, f14Mat.smokedGlass, { cast: false });
      addBox(root, glCX, 1.70, kWallFrontZ - 0.495, 0.024, 0.86, 0.022, f14Mat.darkCharcoal, { cast: false });

      // 50L sleek waste bin tucked neatly beside East return corner
      addBox(root, X(75.5), 0.02, Z(111.5), 0.32, 0.58, 0.32, f14Mat.greigeWall);
      addBox(root, X(75.5), 0.60, Z(111.5), 0.34, 0.14, 0.34, f14Mat.whiteMat);

      colliders.push({ x: (fridgeX - 0.37 + cabX1) * 0.5, z: kWallFrontZ - 0.35, hw: (cabX1 - (fridgeX - 0.37)) * 0.5, hd: 0.38 });
    }

    // 4. NORTH COFFEE, DUAL-ZONE WINE CHILLER & AWARDS FEATURE BAR (u=82..124, v=30..41 — EXACT MATCH TO PHOTOS 4, 5, 6, 8!)
    {
      const barBackZ = Z(30.2);
      const barFrontZ = Z(38.5);
      const barCZ = (barBackZ + barFrontZ) * 0.5;
      const barX0 = X(82.5);
      const barX1 = X(124.2);
      const barW = barX1 - barX0;
      const barCX = (barX0 + barX1) * 0.5;

      // High-mounted Black JBL PA Speaker w/ iconic Rose-Copper Front Stripe suspended at upper-left corner (Photos 4, 5, 6, 8!)
      const jblG = new THREE.Group();
      jblG.position.set(X(87.2), 2.66, Z(32.8));
      jblG.rotation.x = 0.14;
      addBox(jblG, 0, -0.15, 0, 0.52, 0.30, 0.24, f14Mat.darkCharcoal);
      addBox(jblG, -0.06, -0.145, 0.124, 0.075, 0.29, 0.012, kOvenRoseTrimMat, { cast: false });
      addBox(jblG, 0, 0.15, 0, 0.055, 0.26, 0.055, f14Mat.darkCharcoal, { cast: false });
      root.add(jblG);

      // Base Cabinetry Breakdown (Left-to-Right matching Photos 4, 5, 6!):
      // (a) Left 3-Drawer Charcoal Stack (u=82.5..94.5)
      const drwW = X(94.5) - barX0;
      const drwCX = (barX0 + X(94.5)) * 0.5;
      addBox(root, drwCX, 0.02, barCZ, drwW - 0.02, 0.88, 0.68, kCharcoalDoorMat);
      for (const dy of [0.31, 0.60, 0.87]) {
        addBox(root, drwCX, dy, barFrontZ - 0.02, drwW - 0.04, 0.012, 0.02, f14Mat.darkCharcoal, { cast: false });
        addBox(root, drwCX, dy - 0.025, barFrontZ - 0.01, 0.18, 0.014, 0.025, f14Mat.darkCharcoal, { cast: false });
      }
      // (b) Center Dual-Zone Glass-Front BSB Wine Chiller w/ Wavy Chrome Wine Racks & Wine Bottles (u=94.5..110.5 — Photos 4 & 5!)
      const wineW = X(110.5) - X(94.5);
      const wineCX = (X(94.5) + X(110.5)) * 0.5;
      addBox(root, wineCX, 0.02, barCZ, wineW - 0.02, 0.86, 0.66, f14Mat.screenDark);
      // Illuminated wine rack shelves inside twin chilled compartments
      for (const side of [-1, 1]) {
        const wx = wineCX + side * (wineW * 0.24);
        for (let r = 0; r < 6; r++) {
          const ry = 0.15 + r * 0.115;
          addBox(root, wx, ry, barFrontZ - 0.14, wineW * 0.42, 0.012, 0.34, f14Mat.stainless, { cast: false });
        }
        // Dark burgundy wine bottle silhouettes resting on lower racks
        for (let b = 0; b < 3; b++) {
          const btlW = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.24, 8), f14Mat.maroonWall);
          btlW.rotation.x = Math.PI * 0.5;
          btlW.position.set(wx - 0.12 + b * 0.12, 0.30 + (b % 2) * 0.12, barFrontZ - 0.18);
          root.add(btlW);
        }
      }
      // Twin dark glass doors + vertical center mullion
      addBox(root, wineCX, 0.04, barFrontZ - 0.02, wineW - 0.06, 0.82, 0.022, f14Mat.smokedGlass, { cast: false });
      addBox(root, wineCX, 0.04, barFrontZ - 0.01, 0.036, 0.82, 0.026, f14Mat.darkCharcoal, { cast: false });

      // (c) Right Double-Door Matte Charcoal Cabinet (u=110.5..124.2)
      const rcW = barX1 - X(110.5);
      const rcCX = (X(110.5) + barX1) * 0.5;
      addBox(root, rcCX, 0.02, barCZ, rcW - 0.02, 0.88, 0.68, kCharcoalDoorMat);
      addBox(root, rcCX, 0.03, barFrontZ - 0.02, 0.012, 0.86, 0.02, f14Mat.darkCharcoal, { cast: false });

      // Continuous Polished Olive-Gold Mottled Granite Worktop (Photos 4 & 5!)
      addBox(root, barCX, 0.90, barCZ + 0.02, barW + 0.04, 0.052, 0.74, kOliveGraniteMat);

      // Countertop Appliances & Items (Exact Left-to-Right Layout from Photos 4 & 5!):
      // 1. Wooden Chessboard + miniature chess pieces (u=85.5)
      addBox(root, X(85.5), 0.952, barCZ + 0.06, 0.34, 0.018, 0.34, f14Mat.blushTop, { cast: false });
      for (let ci = 0; ci < 6; ci++) {
        const piece = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, 0.055, 7), ci < 3 ? f14Mat.whiteMat : f14Mat.darkCharcoal);
        piece.position.set(X(85.5) - 0.11 + (ci % 3) * 0.11, 0.995, barCZ + (ci < 3 ? -0.04 : 0.14));
        root.add(piece);
      }
      // 2. Upright small white dry-erase menu/note board (u=89.5)
      const noteTex = makeSignTexture(128, 160, (g, w, h) => {
        g.fillStyle = "#f4f2ec"; g.fillRect(0, 0, w, h);
        g.strokeStyle = "#b8b4aa"; g.lineWidth = 4; g.strokeRect(2, 2, w - 4, h - 4);
        g.fillStyle = "#2b2b2e"; g.font = "600 18px sans-serif";
        g.fillText("Coze - 6500₮", 12, 34);
        g.fillText("SP", 12, 66);
        g.fillText("99204668", 12, 98);
      });
      addSignPlane(root, 0.21, 0.26, noteTex, X(89.5), 1.09, barCZ + 0.02, 0, false);
      // 3. Framed dark-blue certificate plaque leaning against wall (u=94.5)
      addBox(root, X(94.5), 0.952, barCZ - 0.08, 0.32, 0.24, 0.026, f14Mat.darkCharcoal, { cast: false });
      addBox(root, X(94.5), 0.975, barCZ - 0.065, 0.27, 0.19, 0.01, f14Mat.royalBlue, { cast: false });
      // 4. Curved White/Black Dolce Gusto Capsule Pod Machine (u=99.2, Photo 5!)
      const dgG = new THREE.Group();
      dgG.position.set(X(99.2), 0.952, barCZ + 0.02);
      const dgBase = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.095, 0.055, 14), f14Mat.whiteMat);
      dgBase.position.y = 0.028;
      dgG.add(dgBase);
      const dgBody = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.078, 0.26, 14), f14Mat.darkCharcoal);
      dgBody.position.set(0, 0.16, -0.02);
      dgG.add(dgBody);
      const dgHead = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 10), f14Mat.darkCharcoal);
      dgHead.position.set(0, 0.28, 0.02);
      dgG.add(dgHead);
      const dgRing = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.014, 8, 16), f14Mat.whiteMat);
      dgRing.position.set(0, 0.16, 0.02);
      dgG.add(dgRing);
      root.add(dgG);
      // 5. White Mug + Wooden Sugar Jar (u=102.5)
      const sMug = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.04, 0.095, 10), f14Mat.whiteMat);
      sMug.position.set(X(102.5), 1.00, barCZ + 0.04);
      root.add(sMug);
      // 6. Commercial Black-and-White WMF Bean-to-Cup Espresso Machine w/ Top Coffee Bean Hopper (u=107.2, Photos 4 & 5!)
      const wmfX = X(107.2);
      addBox(root, wmfX, 0.952, barCZ + 0.02, 0.36, 0.48, 0.42, f14Mat.whiteMat);
      addBox(root, wmfX, 0.952, barCZ + 0.22, 0.34, 0.10, 0.16, f14Mat.darkCharcoal);
      addBox(root, wmfX, 1.18, barCZ + 0.22, 0.28, 0.24, 0.08, f14Mat.screenDark);
      addBox(root, wmfX, 1.43, barCZ - 0.02, 0.20, 0.14, 0.18, f14Mat.smokedGlass, { cast: false });
      addBox(root, wmfX, 1.44, barCZ - 0.02, 0.16, 0.07, 0.14, kBronzeCabMat, { cast: false }); // roasted beans inside hopper!
      // 7. TWO STACKED Stainless-Steel & Rose-Bronze Countertop Convection Ovens (u=118.2, Photos 4 & 5!)
      const ovX = X(118.2);
      for (const oy of [0.955, 1.295]) {
        addBox(root, ovX, oy, barCZ + 0.02, 0.62, 0.32, 0.44, f14Mat.stainless);
        addBox(root, ovX - 0.06, oy + 0.02, barCZ + 0.242, 0.46, 0.27, 0.022, kOvenRoseTrimMat, { cast: false });
        addBox(root, ovX - 0.06, oy + 0.05, barCZ + 0.256, 0.40, 0.19, 0.014, f14Mat.screenDark, { cast: false });
        // Chrome oven door handle
        addBox(root, ovX - 0.06, oy + 0.255, barCZ + 0.275, 0.36, 0.016, 0.026, f14Mat.chrome, { cast: false });
        // Right-side black control panel + 3 rotary dials
        addBox(root, ovX + 0.24, oy + 0.02, barCZ + 0.245, 0.11, 0.28, 0.018, f14Mat.darkCharcoal, { cast: false });
        for (let d = 0; d < 3; d++) {
          const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.018, 10), kOvenRoseTrimMat);
          dial.rotation.x = Math.PI * 0.5;
          dial.position.set(ovX + 0.24, oy + 0.09 + d * 0.08, barCZ + 0.26);
          root.add(dial);
        }
      }
      // Glass pour-over carafe + black wire ribbed candle lantern + brass finial resting on top of upper oven (Photo 5!)
      const carafe = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.055, 0.15, 10), cm.glass);
      carafe.position.set(ovX - 0.20, 1.69, barCZ + 0.04);
      root.add(carafe);
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), f14Mat.darkCharcoal);
      lantern.scale.set(1, 0.88, 1);
      lantern.position.set(ovX, 1.70, barCZ + 0.04);
      root.add(lantern);
      const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.12, 8), f14Mat.whiteMat);
      candle.position.set(ovX, 1.68, barCZ + 0.08);
      root.add(candle);
      const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.028, 0.18, 8), f14Mat.goldMetal);
      finial.position.set(ovX + 0.20, 1.70, barCZ + 0.04);
      root.add(finial);

      // TWO STAGGERED MATTE-CHARCOAL FLOATING AWARDS SHELVES (Photos 4 & 5!)
      const shZ = Z(31.6);
      // Lower shelf (u=82..111, y=1.62) & Upper shelf offset right (u=92..123.5, y=2.08)
      addBox(root, (X(82) + X(111)) * 0.5, 1.62, shZ, X(111) - X(82), 0.036, 0.22, f14Mat.darkCharcoal);
      addBox(root, (X(92) + X(123.5)) * 0.5, 2.08, shZ, X(123.5) - X(92), 0.036, 0.22, f14Mat.darkCharcoal);

      // Lower Shelf Awards & Decor (Left-to-Right matching Photos 4 & 5!):
      // 1. Ceramic vase w/ white blossom twigs (u=84.8)
      const lVase = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.072, 0.22, 12), kBronzeCabMat);
      lVase.position.set(X(84.8), 1.76, shZ);
      root.add(lVase);
      for (let b = 0; b < 5; b++) {
        const twig = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.007, 0.34, 6), f14Mat.whiteMat);
        twig.position.set(X(84.8) - 0.08 + b * 0.04, 1.98, shZ);
        twig.rotation.z = -0.35 + b * 0.18;
        root.add(twig);
      }
      // 2. Framed MCS Group Champions Gold Medal on Royal-Blue Ribbon (u=89.5)
      addBox(root, X(89.5), 1.656, shZ - 0.02, 0.28, 0.38, 0.035, f14Mat.darkCharcoal, { cast: false });
      addBox(root, X(89.5), 1.78, shZ + 0.002, 0.04, 0.22, 0.01, f14Mat.royalBlue, { cast: false });
      const medal = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.014, 12), f14Mat.goldMetal);
      medal.rotation.x = Math.PI * 0.5;
      medal.position.set(X(89.5), 1.74, shZ + 0.006);
      root.add(medal);
      // 3. Clear Acrylic TechPack Award (u=94)
      addBox(root, X(94), 1.656, shZ, 0.12, 0.20, 0.04, cm.glass, { cast: false });
      // 4. Wide Framed Purple-Navy "STARS" Award Plaque (u=99.5, Photos 4 & 5!)
      const starsTex = makeSignTexture(256, 160, (g, w, h) => {
        const gr = g.createLinearGradient(0, 0, w, h);
        gr.addColorStop(0, "#1d1a38"); gr.addColorStop(0.5, "#3b2c5c"); gr.addColorStop(1, "#181a30");
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
        g.fillStyle = "#e6e0f8"; g.font = "700 34px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
        g.fillText("STARS", w * 0.5, h * 0.52);
      });
      addBox(root, X(99.5), 1.656, shZ - 0.02, 0.46, 0.30, 0.032, f14Mat.darkCharcoal, { cast: false });
      addSignPlane(root, 0.40, 0.24, starsTex, X(99.5), 1.806, shZ + 0.002, 0, false);
      // 5. Miniature Brass Coffee Grinder (u=104)
      addBox(root, X(104), 1.656, shZ, 0.09, 0.11, 0.09, f14Mat.goldMetal, { cast: false });
      // 6. Horizontal Framed "Fresh 2024" Gold-Wreath Award Plaque (u=108.5)
      addBox(root, X(108.5), 1.656, shZ - 0.02, 0.36, 0.24, 0.032, f14Mat.darkCharcoal, { cast: false });
      addBox(root, X(108.5), 1.686, shZ, 0.30, 0.18, 0.01, kBronzeCabMat, { cast: false });

      // Upper Shelf Awards & Iconic Decor (Left-to-Right matching Photos 4 & 5!):
      // 1. Framed Startup Challenge Fresh Plaque (u=95.5)
      addBox(root, X(95.5), 2.116, shZ - 0.02, 0.26, 0.34, 0.032, f14Mat.darkCharcoal, { cast: false });
      addBox(root, X(95.5), 2.146, shZ, 0.20, 0.28, 0.01, kCharcoalDoorMat, { cast: false });
      // 2. Antique Gold Miniature Gramophone Trophy (u=99)
      addBox(root, X(99), 2.116, shZ, 0.11, 0.06, 0.11, kBronzeCabMat, { cast: false });
      const gram = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.11, 10), f14Mat.goldMetal);
      gram.rotation.z = -0.6;
      gram.position.set(X(99), 2.24, shZ);
      root.add(gram);
      // 3. Sculptural Matte-White U-Shaped Ceramic Arch Vase (u=103 — iconic Photo 4 & 5 silhouette!)
      const uVase = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.024, 10, 16, Math.PI), f14Mat.whiteMat);
      uVase.rotation.z = Math.PI;
      uVase.position.set(X(103), 2.21, shZ);
      root.add(uVase);
      addBox(root, X(103) - 0.075, 2.21, shZ, 0.044, 0.08, 0.044, f14Mat.whiteMat, { cast: false });
      addBox(root, X(103) + 0.075, 2.21, shZ, 0.044, 0.08, 0.044, f14Mat.whiteMat, { cast: false });
      // 4. Framed Startup Challenge TechPack Plaque (u=107.5)
      addBox(root, X(107.5), 2.116, shZ - 0.02, 0.26, 0.34, 0.032, f14Mat.darkCharcoal, { cast: false });
      addBox(root, X(107.5), 2.146, shZ, 0.20, 0.28, 0.01, kCharcoalDoorMat, { cast: false });
      // 5. Glossy Black Bearbrick Designer Art Figurine (u=111.5 — iconic Photo 4 & 5 detail!)
      const bbG = new THREE.Group();
      bbG.position.set(X(111.5), 2.116, shZ);
      const bbMat = new THREE.MeshStandardMaterial({ color: "#111216", roughness: 0.12, metalness: 0.32 });
      addBox(bbG, -0.022, 0.0, 0, 0.036, 0.09, 0.045, bbMat, { cast: false });
      addBox(bbG, 0.022, 0.0, 0, 0.036, 0.09, 0.045, bbMat, { cast: false });
      addBox(bbG, 0, 0.085, 0, 0.088, 0.095, 0.055, bbMat, { cast: false });
      const bbHead = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), bbMat);
      bbHead.position.y = 0.22;
      bbG.add(bbHead);
      for (const es of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), bbMat);
        ear.position.set(es * 0.038, 0.265, 0);
        bbG.add(ear);
      }
      root.add(bbG);
      // 6. Framed Startup Challenge PickPack Plaque (u=115.5)
      addBox(root, X(115.5), 2.116, shZ - 0.02, 0.26, 0.34, 0.032, f14Mat.darkCharcoal, { cast: false });
      addBox(root, X(115.5), 2.146, shZ, 0.20, 0.28, 0.01, kCharcoalDoorMat, { cast: false });
      // 7. Dark Ribbed Ceramic Vase w/ White Botanical Sprigs (u=120.8)
      const rVase = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), f14Mat.darkCharcoal);
      rVase.scale.set(1, 1.15, 1);
      rVase.position.set(X(120.8), 2.20, shZ);
      root.add(rVase);
      for (let f = 0; f < 5; f++) {
        const sprig = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.006, 0.32, 6), kOliveLeatherMat);
        sprig.position.set(X(120.8) - 0.08 + f * 0.04, 2.38, shZ);
        sprig.rotation.z = -0.4 + f * 0.2;
        root.add(sprig);
      }

      colliders.push({ x: barCX, z: barCZ, hw: barW * 0.5, hd: 0.40 });
    }

    // 5. FOUR SQUARE MATTE-BLACK HIGH-TOP PUB TABLES & MOLDED TRIANGULAR BAR STOOLS (Exact Photos 4, 5, 6, 8!)
    // Table 1: NW Radiator High-Top (u=68, v=41) w/ 2 black + 1 red triangular bar stools (Photo 6 & 8!)
    addKitchenHighTop(root, X(68), Z(41), 0.68, 1.00);
    addKitchenTriStool(root, X(61), Z(42), false, 0.4);
    addKitchenTriStool(root, X(65.5), Z(47.5), true, -0.3);
    addKitchenTriStool(root, X(72), Z(38.5), false, 2.4);
    colliders.push({ x: X(68), z: Z(41), hw: 0.38, hd: 0.38 });

    // Table 2: North Coffee Bar High-Top (u=94, v=50.5) w/ 2 black + 1 red triangular bar stools (Photos 4, 5, 8!)
    addKitchenHighTop(root, X(94), Z(50.5), 0.70, 1.00);
    addKitchenTriStool(root, X(88), Z(53.5), false, 0.6);
    addKitchenTriStool(root, X(95), Z(44.5), false, 2.8);
    addKitchenTriStool(root, X(101), Z(55), true, -0.8);
    colliders.push({ x: X(94), z: Z(50.5), hw: 0.38, hd: 0.38 });

    // Table 3: Center-East Social High-Top (u=103, v=70) w/ 3 red + 1 black triangular bar stools (Photo 8 foreground!)
    addKitchenHighTop(root, X(103), Z(70), 0.72, 1.00);
    addKitchenTriStool(root, X(95.5), Z(70.5), true, 0.2);
    addKitchenTriStool(root, X(101.5), Z(76.5), true, -0.5);
    addKitchenTriStool(root, X(110), Z(68.5), false, 2.2);
    addKitchenTriStool(root, X(105), Z(63), true, 1.2);
    colliders.push({ x: X(103), z: Z(70), hw: 0.40, hd: 0.40 });

    // Table 4: East TV-Side High-Top (u=115, v=80.5 — leaving wide open entrance clearance from door at v=90..108!)
    addKitchenHighTop(root, X(115), Z(80.5), 0.66, 1.00);
    addKitchenTriStool(root, X(108.5), Z(81.5), true, 0.3);
    addKitchenTriStool(root, X(116), Z(74.5), true, 1.8);
    colliders.push({ x: X(115), z: Z(80.5), hw: 0.36, hd: 0.36 });

    // 6. SOUTH RED LEATHER BANQUETTE BENCH + 2 SQUARE CAFÉ TABLES & CRIMSON ORIGAMI PENDANTS (v=126)
    const benchZ = Z(126) - 0.09 - 0.25;
    addBox(root, X(100), 0.02, benchZ, 2.15, 0.32, 0.44, f14Mat.darkCharcoal);
    addBox(root, X(100), 0.34, benchZ, 2.18, 0.15, 0.48, f14Mat.redLeather);
    colliders.push({ x: X(100), z: benchZ, hw: 1.10, hd: 0.26 });
    const cafeTableZ = benchZ - 0.86;
    for (const bu of [90, 110]) {
      addBox(root, X(bu), 0.02, cafeTableZ, 0.38, 0.04, 0.38, f14Mat.darkCharcoal, { cast: false });
      addBox(root, X(bu), 0.06, cafeTableZ, 0.07, 0.68, 0.07, f14Mat.darkCharcoal);
      addBox(root, X(bu), 0.74, cafeTableZ, 0.62, 0.045, 0.62, f14Mat.darkCharcoal);
      addKitchenCrimsonPendant(root, X(bu), cafeTableZ, 2.28, 0.92);
    }

    // 7. KITCHEN CEILING ARCHITECTURE (strictly inside roofCapGroup! — Photos 4, 5, 6, 7, 8!)
    {
      const cY = WALL_H - 0.068;
      // White 4-Way Ceiling HVAC Cassette centered above Kitchen dining space (Photo 8!)
      addBox(roofCapGroup, X(84), cY + 0.005, Z(68), 0.84, 0.024, 0.84, f14Mat.whiteMat, { cast: false });
      for (const [ox, oz, w, d] of [[0, -0.32, 0.56, 0.042], [0, 0.32, 0.56, 0.042], [-0.32, 0, 0.042, 0.56], [0.32, 0, 0.042, 0.56]]) {
        addBox(roofCapGroup, X(84) + ox, cY - 0.004, Z(68) + oz, w, 0.012, d, f14Mat.darkCharcoal, { cast: false });
      }
      // 2 white directional cylindrical ceiling spotlights washing the Fluted Bronze Awards Wall (Photos 4 & 5!)
      for (const su of [96, 103]) {
        const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.095, 10), f14Mat.whiteMat);
        sp.position.set(X(su), cY - 0.05, Z(38));
        sp.rotation.x = -0.34;
        roofCapGroup.add(sp);
      }
      // Warm-white recessed LED downlight pairs (Photos 3, 6, 8!)
      for (const [lu, lv] of [[42, 62], [42, 86], [54, 38], [62, 38], [76, 42], [114, 38], [98, 92], [116, 98]]) {
        const dl = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.018, 10), f14Mat.warmLed);
        dl.position.set(X(lu), cY - 0.004, Z(lv));
        roofCapGroup.add(dl);
      }
      // White CCTV dome camera above NW Exit door (Photos 6 & 7!) + round ceiling speaker + twin smoke detector domes + access hatch (Photo 5 & 8!)
      const nwCam = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), f14Mat.whiteMat);
      nwCam.rotation.x = Math.PI;
      nwCam.position.set(X(47), cY + 0.01, Z(34));
      roofCapGroup.add(nwCam);
      const kSpk = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.018, 16), f14Mat.whiteMat);
      kSpk.position.set(X(92), cY - 0.004, Z(78));
      roofCapGroup.add(kSpk);
      for (const [smu, smv] of [[70, 74], [74, 80]]) {
        const sm = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.068, 0.036, 12), f14Mat.whiteMat);
        sm.position.set(X(smu), cY - 0.014, Z(smv));
        roofCapGroup.add(sm);
      }
      addBox(roofCapGroup, X(120), cY + 0.004, Z(35), 0.44, 0.016, 0.44, f14Mat.whiteMat, { cast: false });
    }

    interactives.push({
      floor: 14, x: X(86), z: Z(75),
      label: "Цайны өрөөнд орох",
      message: "TechPack 14-р давхрын цайны өрөө · Боржин чулуун ширээ, WMF эспрессо бар, дарсны хөргүүр, шагналын хана.",
      soundKind: "water",
    });
  }

  // ── 3. Room 8 — Blue Open Space / Amphitheater Lounge (u: 126..204, v: 28..100) ─
  // West wall (u=127.6): perforated royal-blue corner strip (v=29..49) + glossy blue magnetic glass whiteboard panels (v=49..90)
  // above the low horizontal viewing slot + cantilevered blue display ledge looking into the dark-wood Tea Room floor
  addWallSeg(root, X(127.6), Z(29), X(127.6), Z(49.5), WALL_H * 0.94, 0.07, f14Mat.bluePerf);
  addWallSeg(root, X(127.6), Z(49.5), X(127.6), Z(90), WALL_H * 0.94 - 0.56, 0.06, f14Mat.blueWhiteboard, { y0: 0.56 });
  // Crisp dark framing + cantilevered sky-blue shelf ledge above the low viewing slot (v=49..90)
  const wbSlotLen = Z(90) - Z(49.5);
  const wbSlotMidZ = (Z(49.5) + Z(90)) * 0.5;
  addBox(root, X(127.6) + 0.13, 0.51, wbSlotMidZ, 0.28, 0.055, wbSlotLen, f14Mat.blueLedge);
  addBox(root, X(127.6) + 0.02, 0.02, wbSlotMidZ, 0.09, 0.09, wbSlotLen, f14Mat.darkCharcoal);
  addBox(root, X(127.6) + 0.04, 0.10, Z(49.7), 0.08, 0.44, 0.08, f14Mat.royalBlue);
  addBox(root, X(127.6) + 0.04, 0.10, Z(89.6), 0.08, 0.44, 0.08, f14Mat.royalBlue);
  // Subtle coiled black AV cable resting naturally on the blue whiteboard ledge
  for (let ci = 0; ci < 2; ci++) {
    const cableLoop = new THREE.Mesh(
      new THREE.TorusGeometry(0.14 + ci * 0.04, 0.008, 6, 18),
      f14Mat.darkCharcoal,
    );
    cableLoop.rotation.x = Math.PI * 0.5;
    cableLoop.position.set(X(127.6) + 0.14, 0.572, Z(72) + ci * 0.14);
    root.add(cableLoop);
  }
  // (South return v=108..126 beside Kitchen door is clad in matte dark slate-grey in Section 2)

  // North, Chamfered NE & East royal-blue perforated acoustic walls + solid matte blue NW accent panel
  addWallSeg(root, X(127), Z(29), X(184), Z(29), WALL_H * 0.94, 0.10, f14Mat.bluePerf);
  // Solid matte royal-blue panel inset on the West-North stretch directly left of the multicolor neon mural
  addBox(root, X(148.5), 0.86, Z(29) + 0.058, X(158) - X(139), WALL_H * 0.94 - 0.88, 0.022, f14Mat.royalBlue, { cast: false });
  addWallSeg(root, X(184), Z(28), X(204), Z(58), WALL_H * 0.94, 0.14, f14Mat.bluePerf, { colliders });
  addWallSeg(root, X(204), Z(58), X(204), Z(98), WALL_H * 0.94, 0.14, f14Mat.bluePerf, { colliders });

  // Helper to place brushed-aluminum L-nosing strips along amphitheater bench edges
  const addBenchNosing = (u0, v0, y0, u1, v1, y1) => {
    const p0 = new THREE.Vector3(X(u0), y0, Z(v0));
    const p1 = new THREE.Vector3(X(u1), y1, Z(v1));
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const len = dir.length();
    if (len < 0.02) return;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(len + 0.02, 0.026, 0.036), f14Mat.nosingTrim);
    mesh.position.copy(p0).add(p1).multiplyScalar(0.5);
    const horiz = Math.hypot(dir.x, dir.z);
    mesh.rotation.order = "YXZ";
    mesh.rotation.y = -Math.atan2(dir.z, dir.x);
    mesh.rotation.z = Math.atan2(dir.y, horiz);
    root.add(mesh);
  };

  // Two-Tier Dark-Charcoal Carpeted Chamfered Amphitheater Bench with medium-grey treads, aluminum nosings & sloped SE end-cap
  const ampTier1 = polyUV([[134, 30], [183, 30], [203, 58], [203, 98], [184, 98], [184, 64], [170, 44], [134, 44]]);
  root.add(makeSlabMesh(ampTier1, 0.40, f14Mat.darkCarpet, 0.42));
  root.add(makeSlabMesh(ampTier1, 0.028, f14Mat.benchTread, 0.448));
  addBenchNosing(134, 44, 0.442, 170, 44, 0.442);
  addBenchNosing(170, 44, 0.442, 184, 64, 0.442);
  addBenchNosing(184, 64, 0.442, 184, 98, 0.442);

  // Tier 2 flat upper section (North, NE chamfer & upper East up to v=74)
  const ampTier2Flat = polyUV([[136, 30], [183, 30], [203, 58], [203, 74], [193, 74], [193, 61], [176, 38], [136, 38]]);
  root.add(makeSlabMesh(ampTier2Flat, 0.40, f14Mat.darkCarpet, 0.84));
  root.add(makeSlabMesh(ampTier2Flat, 0.028, f14Mat.benchTread, 0.868));
  addBenchNosing(136, 38, 0.862, 176, 38, 0.862);
  addBenchNosing(176, 38, 0.862, 193, 61, 0.862);
  addBenchNosing(193, 61, 0.862, 193, 74, 0.862);

  // Sloped SE diagonal ramp/armrest end-cap tapering smoothly from Tier 2 (y=0.865 at v=74) down to Tier 1 (y=0.45 at v=98)
  {
    const xL = X(193);
    const xR = X(203);
    const z0 = Z(74);
    const z1 = Z(98);
    const yBot = 0.445;
    const yTop = 0.865;
    const rampVerts = new Float32Array([
      // West slanted vertical side face (x = xL)
      xL, yBot, z0,  xL, yBot, z1,  xL, yTop, z0,
      // East side face against wall (x = xR)
      xR, yBot, z0,  xR, yTop, z0,  xR, yBot, z1,
      // Sloped top diagonal face
      xL, yTop, z0,  xL, yBot, z1,  xR, yBot, z1,
      xL, yTop, z0,  xR, yBot, z1,  xR, yTop, z0,
    ]);
    const rampGeom = new THREE.BufferGeometry();
    rampGeom.setAttribute("position", new THREE.BufferAttribute(rampVerts, 3));
    rampGeom.computeVertexNormals();
    const rampMesh = new THREE.Mesh(rampGeom, f14Mat.darkCarpet);
    rampMesh.receiveShadow = true;
    root.add(rampMesh);

    // Medium-grey carpeted sloped top veneer + brushed aluminum diagonal edge rail
    const slopeLen = Math.hypot(z1 - z0, yTop - yBot);
    const slopeAng = Math.atan2(yTop - yBot, z1 - z0);
    const slopeCap = new THREE.Mesh(new THREE.BoxGeometry(xR - xL - 0.01, 0.022, slopeLen), f14Mat.benchTread);
    slopeCap.position.set((xL + xR) * 0.5, (yBot + yTop) * 0.5 + 0.008, (z0 + z1) * 0.5);
    slopeCap.rotation.x = slopeAng;
    root.add(slopeCap);
    addBenchNosing(193, 74, yTop, 193, 98, yBot + 0.01);
  }

  // Two compact dark-charcoal carpeted step blocks at the NW end beside the TV + small lower wall outlet
  const addAmpStepBlock = (uC, vC, yBase, w, d, h) => {
    addBox(root, X(uC), yBase, Z(vC), w, h - 0.022, d, f14Mat.darkCarpet);
    addBox(root, X(uC), yBase + h - 0.022, Z(vC), w + 0.006, 0.022, d + 0.006, f14Mat.benchTread);
    addBox(root, X(uC), yBase + h - 0.016, Z(vC) + d * 0.5, w + 0.012, 0.024, 0.022, f14Mat.nosingTrim, { cast: false });
  };
  addAmpStepBlock(140.2, 46.8, 0.02, 0.60, 0.36, 0.21); // Lower floor step block
  addAmpStepBlock(140.8, 41.0, 0.448, 0.60, 0.36, 0.20); // Upper step block on Tier 1
  // Cream-white dual electrical outlet on Tier 1 vertical riser (authentic detail from photo)
  addBox(root, X(147.2), 0.16, Z(44) + 0.01, 0.10, 0.08, 0.016, f14Mat.whiteMat, { cast: false });
  addBox(root, X(147.2), 0.18, Z(44) + 0.02, 0.06, 0.03, 0.008, f14Mat.darkCharcoal, { cast: false });

  // Clean bench colliders keeping central grey carpet floor open & walkable
  colliders.push({ x: X(158), z: Z(37), hw: 1.75, hd: 0.68 });
  colliders.push({ x: X(193), z: Z(74), hw: 0.72, hd: 1.85 });

  // Custom Floor-Standing Black 55" Flat-Screen TV on Polished Chrome X-Base Stand (matching Photo 3)
  {
    const tvG = new THREE.Group();
    tvG.position.set(X(135.2), 0.02, Z(58.5));
    tvG.rotation.y = Math.PI * 0.44; // Angled ESE toward amphitheater & bean bags
    // Polished chrome 4-leg flat X-base with slim dark rubber floor pads
    for (const ang of [Math.PI * 0.25, -Math.PI * 0.25]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.024, 0.048), f14Mat.chrome);
      bar.position.y = 0.018;
      bar.rotation.y = ang;
      bar.castShadow = true;
      tvG.add(bar);
    }
    for (const [fx, fz] of [[-0.31, -0.31], [0.31, -0.31], [-0.31, 0.31], [0.31, 0.31]]) {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.014, 8), f14Mat.darkCharcoal);
      pad.position.set(fx, 0.007, fz);
      tvG.add(pad);
    }
    // Polished chrome central column
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.035, 1.38, 14), f14Mat.chrome);
    col.position.y = 0.71;
    col.castShadow = true;
    tvG.add(col);
    // Small matte-black media shelf + black receiver/remote + red accessory accent
    addBox(tvG, 0, 0.78, 0.11, 0.38, 0.022, 0.24, f14Mat.darkCharcoal);
    addBox(tvG, -0.04, 0.802, 0.12, 0.18, 0.032, 0.12, f14Mat.screenDark, { cast: false });
    addBox(tvG, 0.13, 0.802, 0.14, 0.06, 0.028, 0.05, f14Mat.redLeather, { cast: false });
    // Sleek ultra-thin bezel 55" widescreen glossy black display
    const glossyTvMat = new THREE.MeshStandardMaterial({ color: "#0b0d12", roughness: 0.09, metalness: 0.38 });
    addBox(tvG, 0, 0.94, 0.03, 1.30, 0.74, 0.036, f14Mat.darkCharcoal);
    addBox(tvG, 0, 0.955, 0.052, 1.26, 0.70, 0.008, glossyTvMat, { cast: false });
    root.add(tvG);
    colliders.push({ x: X(135.2), z: Z(58.5), hw: 0.45, hd: 0.45 });
  }

  // Sculpted Organic Slouchy Terracotta-Crimson Plush Bean Bags (2 large hero cushions matching all 3 photos!)
  addSlouchyBeanBag(root, X(156), Z(66), 0.55, "#a62e26");
  addSlouchyBeanBag(root, X(174), Z(76), -0.48, "#b03329");

  // 3 Sculpted 16-Petal Scalloped Dark-Charcoal Dome Pendants (2 warm golden-amber lit + 1 matte pale-grey unlit matching photos!)
  addScallopedDomePendant(root, X(142), Z(65), 2.46, { lit: true, scale: 1.04 });
  addScallopedDomePendant(root, X(160), Z(47), 2.42, { lit: true, scale: 1.02 });
  addScallopedDomePendant(root, X(176), Z(63), 2.48, { lit: false, scale: 1.06 });

  // Helper to mount glowing neon artworks on transparent acrylic standoffs with 4 corner chrome pins
  const addAcrylicNeonSign = (w, h, tex, x, y, z, rotY) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = rotY;
    // Clear acrylic backplate
    const acrylic = new THREE.Mesh(
      new THREE.PlaneGeometry(w + 0.06, h + 0.06),
      new THREE.MeshStandardMaterial({ color: "#b8d4ff", transparent: true, opacity: 0.14, roughness: 0.12, metalness: 0.25 }),
    );
    acrylic.position.z = -0.008;
    g.add(acrylic);
    // Crisp glowing neon tube graphics
    const neonMat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: "#ffffff",
      emissiveIntensity: 1.25,
      transparent: true,
      roughness: 0.22,
      depthWrite: false,
    });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), neonMat);
    g.add(face);
    // 4 subtle chrome wall standoff pins
    for (const [sx, sy] of [[-w * 0.48, -h * 0.47], [w * 0.48, -h * 0.47], [-w * 0.48, h * 0.47], [w * 0.48, h * 0.47]]) {
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.04, 8), f14Mat.chrome);
      pin.rotation.x = Math.PI * 0.5;
      pin.position.set(sx, sy, -0.022);
      g.add(pin);
    }
    root.add(g);
    return g;
  };

  // 1) North Wall (East side, right of solid blue panel): Vibrant Multicolor Picasso Abstract Neon Line-Art Mural
  const neonPicassoTex = makeSignTexture(512, 540, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.lineCap = "round";
    g.lineJoin = "round";
    const glowStroke = (color, glow, lw, fn) => {
      g.save();
      g.strokeStyle = glow; g.shadowColor = glow; g.shadowBlur = 18; g.lineWidth = lw + 4;
      g.beginPath(); fn(); g.stroke();
      g.strokeStyle = color; g.shadowBlur = 6; g.lineWidth = lw;
      g.beginPath(); fn(); g.stroke();
      g.restore();
    };
    // Outer multicolor neon rectangular frame segments
    glowStroke("#54eeff", "#1cd4ff", 7, () => { g.moveTo(26, 200); g.lineTo(26, 28); g.lineTo(250, 28); });
    glowStroke("#ff5cc8", "#ff26a8", 7, () => { g.moveTo(255, 28); g.lineTo(484, 28); g.lineTo(484, 340); });
    glowStroke("#4892ff", "#1e6eff", 7, () => { g.moveTo(484, 345); g.lineTo(484, 512); g.lineTo(220, 512); });
    glowStroke("#ffe45c", "#ffb81c", 7, () => { g.moveTo(215, 512); g.lineTo(26, 512); g.lineTo(26, 205); });

    // Left stylized abstract profile face & eye (cyan + magenta + gold)
    glowStroke("#ffe868", "#ffbe24", 6, () => {
      g.ellipse(86, 128, 36, 20, 0.1, 0, Math.PI * 2);
      g.moveTo(96, 128); g.arc(86, 128, 10, 0, Math.PI * 2);
    });
    glowStroke("#4eeaff", "#1ac8ff", 6, () => {
      g.moveTo(126, 46); g.quadraticCurveTo(155, 118, 118, 168);
      g.quadraticCurveTo(96, 198, 134, 212); g.quadraticCurveTo(98, 232, 132, 256);
    });
    glowStroke("#ff62c4", "#ff269e", 6, () => {
      g.moveTo(156, 72); g.bezierCurveTo(228, 62, 232, 178, 164, 188);
      g.moveTo(186, 108); g.arc(186, 118, 11, 0, Math.PI * 2);
    });

    // Right geometric eye, nose & abstract cubist hand
    glowStroke("#ffe45e", "#ffb820", 6, () => {
      g.moveTo(268, 48); g.lineTo(268, 466);
      g.moveTo(318, 146); g.ellipse(374, 146, 54, 30, 0, 0, Math.PI * 2);
      g.moveTo(392, 146); g.arc(374, 146, 18, 0, Math.PI * 2);
    });
    glowStroke("#ff5eb8", "#ff2694", 6, () => {
      g.moveTo(298, 72); g.lineTo(446, 98); g.lineTo(458, 224); g.lineTo(398, 260);
      // Stylized heart at upper right
      g.moveTo(452, 82); g.bezierCurveTo(436, 62, 418, 86, 452, 116); g.bezierCurveTo(486, 86, 468, 62, 452, 82);
    });
    // Glowing yellow star & abstract fingers in middle-left / middle-right
    glowStroke("#ffea68", "#ffc41c", 6, () => {
      const cx = 152, cy = 312;
      for (let k = 0; k < 5; k++) {
        const a1 = -Math.PI * 0.5 + (k * Math.PI * 2) / 5;
        const a2 = a1 + Math.PI / 5;
        if (k === 0) g.moveTo(cx + Math.cos(a1) * 38, cy + Math.sin(a1) * 38);
        else g.lineTo(cx + Math.cos(a1) * 38, cy + Math.sin(a1) * 38);
        g.lineTo(cx + Math.cos(a2) * 16, cy + Math.sin(a2) * 16);
      }
      g.closePath();
    });
    // Stylized yellow comb/hand motif (center-right)
    glowStroke("#ffe258", "#ffae18", 6, () => {
      g.moveTo(298, 324); g.lineTo(384, 324); g.arc(384, 336, 12, -Math.PI * 0.5, Math.PI * 0.5); g.lineTo(324, 348);
      g.moveTo(324, 348); g.lineTo(386, 348); g.arc(386, 360, 12, -Math.PI * 0.5, Math.PI * 0.5); g.lineTo(324, 372);
      g.moveTo(324, 372); g.lineTo(380, 372); g.arc(380, 384, 12, -Math.PI * 0.5, Math.PI * 0.5); g.lineTo(298, 396);
    });
    // Lower cyan/magenta waves & stylized glyphs
    glowStroke("#4ceeff", "#12ccff", 6, () => {
      g.moveTo(48, 434); g.lineTo(138, 434); g.lineTo(138, 464); g.lineTo(82, 464); g.lineTo(82, 492); g.lineTo(148, 492);
      g.moveTo(278, 488); g.quadraticCurveTo(322, 430, 364, 488); g.quadraticCurveTo(408, 436, 456, 488);
    });
    glowStroke("#ff5cc4", "#ff1ea0", 6, () => {
      g.moveTo(46, 260); g.quadraticCurveTo(126, 240, 108, 356); g.quadraticCurveTo(96, 404, 212, 408);
      g.moveTo(212, 342); g.arc(212, 342, 22, 0, Math.PI * 2);
      g.moveTo(86, 366); g.arc(86, 366, 18, 0, Math.PI * 2);
    });
  });
  addAcrylicNeonSign(1.16, 1.22, neonPicassoTex, X(171.5), 1.96, Z(29) + 0.088, 0);

  // 2) Chamfered NE Angled Wall: Glowing Magenta-Pink "UNPACK YOUR IDEAS" + Brain & Lightning Bolt Neon
  const unpackNeonTex = makeSignTexture(640, 220, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.lineCap = "round";
    g.lineJoin = "round";
    // Glowing pink brain + lightning icon on the left
    g.save();
    g.shadowColor = "#ff2ea8";
    g.shadowBlur = 20;
    g.strokeStyle = "#ff8cd2";
    g.lineWidth = 6;
    // Left & right brain lobes
    g.beginPath();
    g.arc(72, 76, 26, Math.PI * 0.5, Math.PI * 1.65);
    g.arc(96, 66, 24, Math.PI * 0.9, Math.PI * 2.05);
    g.arc(118, 80, 24, -Math.PI * 0.4, Math.PI * 0.65);
    g.arc(92, 98, 22, 0, Math.PI);
    g.stroke();
    // Brain squiggle folds
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(76, 76); g.quadraticCurveTo(92, 62, 104, 78);
    g.moveTo(94, 52); g.lineTo(94, 106);
    g.stroke();
    // Lightning bolt directly underneath brain
    g.lineWidth = 5.5;
    g.strokeStyle = "#ffa8de";
    g.beginPath();
    g.moveTo(96, 118); g.lineTo(74, 152); g.lineTo(94, 152); g.lineTo(80, 192); g.lineTo(116, 144); g.lineTo(96, 144); g.closePath();
    g.stroke();

    // Glowing pink hollow-neon "UNPACK" uppercase text
    g.textAlign = "left";
    g.textBaseline = "middle";
    g.font = "800 84px sans-serif";
    g.strokeStyle = "#ff5ec0";
    g.lineWidth = 8;
    g.strokeText("UNPACK", 162, 86);
    g.strokeStyle = "#ffe0f4";
    g.lineWidth = 2.6;
    g.strokeText("UNPACK", 162, 86);

    // Glowing pink spaced "YOUR IDEAS" underneath
    g.font = "700 38px sans-serif";
    g.fillStyle = "#ffc2e8";
    g.shadowBlur = 14;
    g.fillText("Y O U R   I D E A S", 168, 162);
    g.restore();
  });
  {
    const neDx = X(204) - X(184);
    const neDz = Z(58) - Z(28);
    const neLen = Math.hypot(neDx, neDz);
    const neNx = -neDz / neLen; // inward normal pointing SW into Room 8
    const neNz = neDx / neLen;
    const neMidX = (X(184) + X(204)) * 0.5;
    const neMidZ = (Z(28) + Z(58)) * 0.5;
    const neRotY = Math.atan2(neNx, neNz);
    addAcrylicNeonSign(1.68, 0.58, unpackNeonTex, neMidX + neNx * 0.11, 2.08, neMidZ + neNz * 0.11, neRotY);
  }

  // 3) East Wall (u=204): Tall Electric-Blue & Pink-Wave "BLOOD makes you RELATED ~~~ LOYALTY makes you FAMILY" Neon
  const loyaltyNeonTex = makeSignTexture(640, 620, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.textAlign = "center";
    g.textBaseline = "middle";
    const drawBlueCaps = (txt, y, size = 68) => {
      g.save();
      g.font = `600 ${size}px sans-serif`;
      g.shadowColor = "#1a72ff";
      g.shadowBlur = 24;
      g.fillStyle = "#2e90ff";
      g.fillText(txt, w * 0.5, y);
      g.shadowBlur = 10;
      g.fillStyle = "#b8e4ff";
      g.fillText(txt, w * 0.5, y);
      g.restore();
    };
    const drawBlueScript = (txt, y) => {
      g.save();
      g.font = "italic 600 44px Georgia, serif";
      g.shadowColor = "#1c7aff";
      g.shadowBlur = 18;
      g.fillStyle = "#66c2ff";
      g.fillText(txt, w * 0.5, y);
      g.shadowBlur = 6;
      g.fillStyle = "#e0f6ff";
      g.fillText(txt, w * 0.5, y);
      g.restore();
    };

    drawBlueCaps("B L O O D", 72, 66);
    drawBlueScript("makes you", 148);
    drawBlueCaps("R E L A T E D", 226, 62);

    // Signature hot-pink glowing triple-wave divider
    g.save();
    g.lineCap = "round";
    g.shadowColor = "#ff2498";
    g.shadowBlur = 22;
    g.strokeStyle = "#ff5cc0";
    g.lineWidth = 10;
    g.beginPath();
    for (let x = 190; x <= 450; x += 6) {
      const t = (x - 190) / 260;
      const wy = 312 + Math.sin(t * Math.PI * 5.2) * 16;
      if (x === 190) g.moveTo(x, wy); else g.lineTo(x, wy);
    }
    g.stroke();
    g.strokeStyle = "#ffe0f4";
    g.lineWidth = 3.5;
    g.stroke();
    g.restore();

    drawBlueCaps("L O Y A L T Y", 398, 62);
    drawBlueScript("makes you", 476);
    drawBlueCaps("F A M I L Y", 554, 66);
  });
  addAcrylicNeonSign(1.86, 1.78, loyaltyNeonTex, X(204) - 0.115, 2.04, Z(74.5), -Math.PI * 0.5);

  // Signature 3D Royal-Blue Undulating Wave-Lattice Acoustic Ceiling Canopy + Spotlights (strictly inside roofCapGroup!)
  {
    // Dark recessed acoustic ceiling plenum slab so the blue wave lattice has realistic shadow depth above it
    const room8CeilingPoly = polyUV([[126, 28], [186, 28], [204, 58], [204, 100], [126, 100]]);
    roofCapGroup.add(makeSlabMesh(room8CeilingPoly, 0.04, new THREE.MeshStandardMaterial({ color: "#141a33", roughness: 0.92 }), WALL_H - 0.02));

    // Procedural continuous undulating sinusoidal ribbon geometry
    const makeWaveRibbonGeom = (length, ribbonH, amp, freq, phase, segs = 28) => {
      const positions = [];
      const indices = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const x = (t - 0.5) * length;
        const waveY = Math.sin(t * length * freq + phase) * amp;
        positions.push(x, waveY + ribbonH * 0.5, 0);
        positions.push(x, waveY - ribbonH * 0.5, 0);
      }
      for (let i = 0; i < segs; i++) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, d, a, d, c);
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geom.setIndex(indices);
      geom.computeVertexNormals();
      return geom;
    };

    const waveBaseY = WALL_H - 0.28;
    const waveFreq = 5.4;
    const waveAmp = 0.135;
    const ribbonH = 0.125;

    // 10 East-West undulating royal-blue wave ribbons clipped cleanly to the chamfered NE wall
    for (let i = 0; i < 10; i++) {
      const bv = 31 + i * 7.4;
      const uMax = bv < 58 ? 185 + ((bv - 28) / 30) * 18 : 203;
      const x0 = X(127.5);
      const x1 = X(uMax);
      const len = Math.max(0.6, x1 - x0);
      const geom = makeWaveRibbonGeom(len, ribbonH, waveAmp, waveFreq, (i % 2) * Math.PI * 0.85, 26);
      const mesh = new THREE.Mesh(geom, f14Mat.cobaltBaffle);
      mesh.position.set((x0 + x1) * 0.5, waveBaseY, Z(bv));
      roofCapGroup.add(mesh);
    }

    // 10 North-South undulating royal-blue wave ribbons intersecting orthogonally, clipped to the NE chamfer
    for (let j = 0; j < 10; j++) {
      const bu = 130 + j * 7.8;
      const vMin = bu > 184 ? 28 + ((bu - 184) / 20) * 30 : 29;
      const z0 = Z(vMin);
      const z1 = Z(99);
      const len = Math.max(0.6, z1 - z0);
      const geom = makeWaveRibbonGeom(len, ribbonH, waveAmp, waveFreq, (j % 2) * Math.PI * 0.9 + 0.6, 26);
      const mesh = new THREE.Mesh(geom, f14Mat.cobaltBaffle);
      mesh.position.set(X(bu), waveBaseY, (z0 + z1) * 0.5);
      mesh.rotation.y = Math.PI * 0.5;
      roofCapGroup.add(mesh);
    }

    // Warm-white perimeter ceiling grazing spotlights (matching wall-wash glow on blue walls & whiteboard in Photos 1–3)
    const spotPts = [
      [131, 56], [131, 68], [131, 80], // West whiteboard wall-washers
      [158, 32], [176, 32],            // North wall-washers
      [192, 45],                       // NE chamfer spotlight above UNPACK YOUR IDEAS
      [200, 68], [200, 84],            // East wall-washers above BLOOD/LOYALTY neon
    ];
    for (const [su, sv] of spotPts) {
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 10), f14Mat.whiteMat);
      rim.position.set(X(su), WALL_H - 0.14, Z(sv));
      roofCapGroup.add(rim);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.042, 10), f14Mat.warmLed);
      lens.rotation.x = Math.PI * 0.5;
      lens.position.set(X(su), WALL_H - 0.162, Z(sv));
      roofCapGroup.add(lens);
    }
  }

  // ── 4. Rooms 7, 6, 5 — Dressing Room & Restrooms Corridor (u: 186..311, v: 28..96) ─
  // Partition walls matching exact CAD layout
  addWallSeg(root, X(226), Z(28), X(226), Z(96), WALL_H * 0.94, 0.16, f14Mat.greigeWall, { colliders });
  addWallSeg(root, X(268), Z(28), X(268), Z(96), WALL_H * 0.94, 0.16, f14Mat.greigeWall, { colliders });
  addWallSeg(root, X(308), Z(28), X(308), Z(96), WALL_H * 0.94, 0.16, f14Mat.greigeWall, { colliders });

  // Matte warm stone-grey architectural paneled South corridor wall along v=96 (matching Photo 4!)
  {
    const corrWallH = WALL_H * 0.94;
    const stoneWallMat = new THREE.MeshStandardMaterial({ color: "#9b9890", roughness: 0.68, metalness: 0.03 });
    const stoneDoorMat = new THREE.MeshStandardMaterial({ color: "#a29f97", roughness: 0.64, metalness: 0.03 });
    const seamDarkMat = new THREE.MeshStandardMaterial({ color: "#4e4c47", roughness: 0.78 });
    const corrPlinthMat = new THREE.MeshStandardMaterial({ color: "#1d1e21", roughness: 0.65 });
    const corrZ = Z(96);
    const faceZ = corrZ + 0.084;

    addWallSeg(root, X(204), corrZ, X(308), corrZ, corrWallH, 0.16, stoneWallMat, { colliders });
    // Continuous recessed matte-black baseboard plinth & crisp horizontal datum reveal groove (y=0.88m)
    const wallSpanW = X(308) - X(204);
    const wallMidX = (X(204) + X(308)) * 0.5;
    addBox(root, wallMidX, 0.02, faceZ, wallSpanW, 0.085, 0.014, corrPlinthMat, { cast: false });
    addBox(root, wallMidX, 0.88, faceZ + 0.002, wallSpanW, 0.010, 0.006, seamDarkMat, { cast: false });
    // Vertical architectural panel reveal grooves matching Photo 4's tall stone-grey cladding grid
    for (const su of [208, 224, 236, 258, 272, 281, 296]) {
      addBox(root, X(su), 0.085, faceZ + 0.002, 0.010, corrWallH - 0.085, 0.006, seamDarkMat, { cast: false });
    }

    // Flush full-height stone-grey doors with shadow-gap jambs, stainless levers, switches & centered minimalist line-art icons
    const corridorDoors = [
      { u: 215, title: "DRESSING ROOM", kind: "hanger", leverSide: -1, switchOffset: +0.68 },
      { u: 247, title: "WOMEN", kind: "women", leverSide: +1, switchOffset: +0.68 },
      { u: 288, title: "MEN", kind: "men", leverSide: -1, switchOffset: -0.68 },
    ];
    for (const cd of corridorDoors) {
      const dx = X(cd.u);
      const doorW = 0.94;
      const doorH = 2.40;
      // Dark shadow-gap perimeter frame & flush door slab (stops above carpet, interrupting black baseboard!)
      addBox(root, dx, 0.02, faceZ + 0.004, doorW + 0.028, doorH + 0.016, 0.012, seamDarkMat, { cast: false });
      addBox(root, dx, 0.02, faceZ + 0.011, doorW, doorH, 0.018, stoneDoorMat, { cast: false });
      // Matching stone-grey transom panel above door up to ceiling
      addBox(root, dx, doorH + 0.03, faceZ + 0.008, doorW + 0.02, corrWallH - doorH - 0.03, 0.014, stoneWallMat, { cast: false });
      // Brushed stainless steel lever handle + lower square deadbolt escutcheon
      const lx = dx + cd.leverSide * (doorW * 0.5 - 0.09);
      addBox(root, lx, 1.04, faceZ + 0.026, 0.044, 0.044, 0.016, f14Mat.chrome, { cast: false });
      addBox(root, lx - cd.leverSide * 0.055, 1.04, faceZ + 0.050, 0.13, 0.024, 0.020, f14Mat.chrome, { cast: false });
      addBox(root, lx, 0.95, faceZ + 0.025, 0.040, 0.040, 0.014, f14Mat.chrome, { cast: false });
      // Three slim brushed-steel door hinges on opposite jamb
      const hx = dx - cd.leverSide * (doorW * 0.5 - 0.008);
      for (const hy of [0.34, 1.24, 2.12]) {
        addBox(root, hx, hy, faceZ + 0.022, 0.014, 0.10, 0.014, f14Mat.chrome, { cast: false });
      }
      // Minimalist black line-art icon + tracked uppercase typography printed directly on upper-center of door!
      const doorIconTex = makeSignTexture(256, 256, (g, w, h) => {
        g.clearRect(0, 0, w, h);
        g.strokeStyle = "#18191c";
        g.fillStyle = "#18191c";
        g.lineWidth = 5.5;
        g.lineCap = "round";
        g.lineJoin = "round";
        const cx = w * 0.5;
        if (cd.kind === "hanger") {
          g.beginPath(); g.arc(cx, 66, 13, Math.PI * 1.05, Math.PI * 2.35); g.stroke();
          g.beginPath(); g.moveTo(cx, 79); g.lineTo(cx, 92); g.stroke();
          g.beginPath(); g.moveTo(cx, 92); g.lineTo(cx - 46, 132); g.lineTo(cx + 46, 132); g.closePath(); g.stroke();
          g.font = "600 22px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
          g.fillText("DRESSING", cx, 174);
          g.fillText("ROOM", cx, 202);
        } else if (cd.kind === "women") {
          g.beginPath(); g.arc(cx, 66, 14, 0, Math.PI * 2); g.stroke();
          g.beginPath();
          g.moveTo(cx, 88);
          g.lineTo(cx - 30, 146);
          g.quadraticCurveTo(cx, 160, cx + 30, 146);
          g.closePath();
          g.stroke();
          g.font = "600 26px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
          g.fillText("W O M E N", cx, 192);
        } else {
          g.beginPath(); g.arc(cx, 66, 14, 0, Math.PI * 2); g.stroke();
          g.beginPath();
          g.moveTo(cx - 28, 92);
          g.quadraticCurveTo(cx, 84, cx + 28, 92);
          g.lineTo(cx, 152);
          g.closePath();
          g.stroke();
          g.font = "600 26px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
          g.fillText("M E N", cx, 192);
        }
      });
      addSignPlane(root, 0.34, 0.34, doorIconTex, dx, 1.66, faceZ + 0.022, 0, false);
      // Crisp matte-white square light switch mounted on stone panel beside each door
      addBox(root, dx + cd.switchOffset, 1.18, faceZ + 0.010, 0.082, 0.082, 0.014, f14Mat.whiteMat, { cast: false });
    }
    // Lower white power outlet between WOMEN and MEN doors (matching Photo 4!)
    addBox(root, X(275.5), 0.24, faceZ + 0.010, 0.082, 0.082, 0.014, f14Mat.whiteMat, { cast: false });

    // Walk-Mode Corridor Ceiling Details (strictly inside roofCapGroup!): three 4-dot LED downlight clusters, speaker & corner security dome cam
    for (const cu of [217, 246, 290]) {
      for (const [ox, oz] of [[-0.20, -0.14], [0.20, -0.14], [-0.14, 0.16], [0.16, 0.16]]) {
        const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.018, 8), f14Mat.warmLed);
        dot.position.set(X(cu) + ox, WALL_H - 0.075, Z(103) + oz);
        roofCapGroup.add(dot);
      }
    }
    const corrDomeCam = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), f14Mat.whiteMat);
    corrDomeCam.rotation.x = Math.PI;
    corrDomeCam.position.set(X(295.5), WALL_H - 0.06, Z(98.2));
    roofCapGroup.add(corrDomeCam);
    const corrSpk = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.016, 14), f14Mat.whiteMat);
    corrSpk.position.set(X(277), WALL_H - 0.07, Z(107));
    roofCapGroup.add(corrSpk);
  }
  // Dressing wardrobe along East wall of Room 7 + Twin restroom vanities in Rooms 6 & 5 (exact CAD locations!)
  addBox(root, X(220), 0.02, Z(62), 0.52, 2.20, 5.20, f14Mat.taupeCab);
  addBox(root, X(261), 0.02, Z(82), 0.56, 0.84, 1.45, f14Mat.whiteMat);
  addBox(root, X(275), 0.02, Z(82), 0.56, 0.84, 1.45, f14Mat.whiteMat);

  // ── 5. Central Maroon Column (C7: u=215, v=123) & Rose-Top Credenzas w/ Oversized Crimson Felt Pendants ─
  {
    const deepBurgundyMat = new THREE.MeshStandardMaterial({ color: "#5c161b", roughness: 0.66, metalness: 0.04 });
    const credDoorMat = new THREE.MeshStandardMaterial({ color: "#c9c4b8", roughness: 0.54, metalness: 0.03 });
    const credSeamMat = new THREE.MeshStandardMaterial({ color: "#5e5a53", roughness: 0.72 });
    const roseLaminateMat = new THREE.MeshStandardMaterial({ color: "#9b474b", roughness: 0.46, metalness: 0.05 });
    const paleOakTex = makeSignTexture(128, 128, (g, w, h) => {
      g.fillStyle = "#c99b62"; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 42; i++) {
        g.fillStyle = i % 2 === 0 ? "rgba(154,102,48,0.22)" : "rgba(235,204,158,0.18)";
        g.fillRect(0, (i * 3.1) % h, w, 2);
      }
    }, { repeat: true });
    const paleOakMat = new THREE.MeshStandardMaterial({ map: paleOakTex, roughness: 0.62 });
    const matteCeramicMat = new THREE.MeshStandardMaterial({ color: "#e5e1d8", roughness: 0.62 });

    // Two-tone architectural Column C7 (u=215, v=123): deep burgundy-maroon West/East faces + matte warm stone-grey South/North faces + West-facing PA speaker (Images 4 & 5!)
    const colStoneMat = new THREE.MeshStandardMaterial({ color: "#9a9890", roughness: 0.66 });
    const colH = WALL_H * 0.94;
    addBox(root, X(215), 0.02, Z(123), 0.76, colH - 0.02, 0.76, deepBurgundyMat);
    // Warm stone-grey South (+Z) & North (-Z) panel cladding w/ horizontal reveal seam
    addBox(root, X(215), 0.085, Z(123) + 0.376, 0.74, colH - 0.085, 0.018, colStoneMat, { cast: false });
    addBox(root, X(215), 0.88, Z(123) + 0.386, 0.74, 0.010, 0.006, credSeamMat, { cast: false });
    addBox(root, X(215), 0.085, Z(123) - 0.376, 0.74, colH - 0.085, 0.018, colStoneMat, { cast: false });
    addBox(root, X(215), 0.02, Z(123), 0.78, 0.075, 0.78, f14Mat.darkCharcoal, { cast: false });
    // Angled silver-grey dual-driver wall-mounted PA speaker high on the West (-X) burgundy face (Images 4 & 5!)
    const spk7G = new THREE.Group();
    spk7G.position.set(X(215) - 0.43, 2.74, Z(123) + 0.04);
    spk7G.rotation.set(0.14, -0.18, 0.16);
    addBox(spk7G, 0, -0.13, 0, 0.24, 0.28, 0.34, new THREE.MeshStandardMaterial({ color: "#787c80", roughness: 0.50, metalness: 0.18 }));
    addBox(spk7G, -0.125, -0.11, 0, 0.014, 0.24, 0.30, new THREE.MeshStandardMaterial({ color: "#a4a8ac", roughness: 0.44, metalness: 0.24 }), { cast: false });
    for (const [sy, r] of [[-0.04, 0.044], [0.07, 0.026]]) {
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.016, 12), f14Mat.darkCharcoal);
      cone.rotation.z = Math.PI * 0.5;
      cone.position.set(-0.132, sy, 0.05);
      spk7G.add(cone);
    }
    root.add(spk7G);

    const buildCredenzaSection = (cx, cz, width, doorsCount) => {
      const depth = 0.58;
      const bodyH = 0.84;
      // Recessed toe-kick plinth + clean cream-greige cabinet body + smooth dusty-rose tabletop
      addBox(root, cx, 0.02, cz, width - 0.04, 0.06, depth - 0.05, f14Mat.darkCharcoal, { cast: false });
      addBox(root, cx, 0.08, cz, width, bodyH - 0.06, depth, credDoorMat);
      addBox(root, cx, 0.08 + bodyH - 0.06, cz, width + 0.03, 0.042, depth + 0.03, roseLaminateMat);
      // Crisp vertical door seams, slim black top-edge finger pulls & silver lock dots on BOTH South (+Z) & North (-Z) faces
      const doorW = width / doorsCount;
      for (let d = 1; d < doorsCount; d++) {
        const sx = cx - width * 0.5 + d * doorW;
        addBox(root, sx, 0.085, cz + depth * 0.5 + 0.004, 0.008, bodyH - 0.07, 0.006, credSeamMat, { cast: false });
        addBox(root, sx, 0.085, cz - depth * 0.5 - 0.004, 0.008, bodyH - 0.07, 0.006, credSeamMat, { cast: false });
      }
      for (let d = 0; d < doorsCount; d++) {
        const dx = cx - width * 0.5 + (d + 0.5) * doorW;
        // Slim matte-black horizontal top-edge handle bar + silver lock dot
        addBox(root, dx, 0.835, cz + depth * 0.5 + 0.008, doorW * 0.44, 0.014, 0.014, f14Mat.darkCharcoal, { cast: false });
        addBox(root, dx + doorW * 0.34, 0.805, cz + depth * 0.5 + 0.006, 0.016, 0.016, 0.008, f14Mat.chrome, { cast: false });
        addBox(root, dx, 0.835, cz - depth * 0.5 - 0.008, doorW * 0.44, 0.014, 0.014, f14Mat.darkCharcoal, { cast: false });
      }
    };

    const wCredW = X(209.5) - X(190);
    const eCredW = X(258) - X(220.5);
    buildCredenzaSection(X(199.75), Z(123), wCredW, 3);
    buildCredenzaSection(X(239.25), Z(123), eCredW, 6);

    // Warm golden-cherry wooden cube plinth + Sculpted Matte-White Bisque Porcelain Crouching Hermes tying Golden Winged Sandals (Images 9–11!)
    const figX = X(236.5);
    const figZ = Z(123);
    addBox(root, figX, 0.902, figZ, 0.26, 0.23, 0.26, paleOakMat);
    const figG = new THREE.Group();
    figG.position.set(figX, 1.132, figZ);
    figG.rotation.y = -Math.PI * 0.42; // Facing WSW toward 3A & the 3D blue mural just like Images 9–11!
    const bisqueMat = new THREE.MeshStandardMaterial({ color: "#eeeae0", roughness: 0.54, metalness: 0.02 });
    const hermesGoldMat = new THREE.MeshStandardMaterial({ color: "#cfa036", roughness: 0.28, metalness: 0.78 });

    // Right kneeling leg (thigh + calf tucked back to heel)
    const rKnee = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.075, 6, 10), bisqueMat);
    rKnee.position.set(-0.042, 0.028, -0.025);
    rKnee.rotation.x = Math.PI * 0.48;
    figG.add(rKnee);
    const rFoot = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.022, 0.055), bisqueMat);
    rFoot.position.set(-0.042, 0.015, -0.088);
    figG.add(rFoot);
    // Left bent upright leg (planted foot + upright shin + angled thigh)
    const lFoot = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.020, 0.072), bisqueMat);
    lFoot.position.set(0.036, 0.012, 0.048);
    figG.add(lFoot);
    const lShin = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.085, 6, 10), bisqueMat);
    lShin.position.set(0.036, 0.072, 0.036);
    lShin.rotation.x = -0.14;
    figG.add(lShin);
    const lThigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.088, 6, 10), bisqueMat);
    lThigh.position.set(0.034, 0.115, -0.015);
    lThigh.rotation.x = Math.PI * 0.36;
    figG.add(lThigh);
    // Draped waist cloth + arched athletic leaning torso
    const hips = new THREE.Mesh(new THREE.SphereGeometry(0.056, 12, 10), bisqueMat);
    hips.scale.set(1.05, 0.86, 1.05);
    hips.position.set(-0.004, 0.098, -0.056);
    figG.add(hips);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.095, 8, 12), bisqueMat);
    torso.scale.set(1.12, 1.0, 0.86);
    torso.position.set(-0.002, 0.172, -0.014);
    torso.rotation.x = 0.82;
    torso.castShadow = true;
    figG.add(torso);
    // Bowed sculpted head + swept-back hair crown
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.040, 14, 12), bisqueMat);
    head.scale.set(0.88, 1.08, 1.02);
    head.position.set(-0.002, 0.228, 0.058);
    head.rotation.x = 0.42;
    head.castShadow = true;
    figG.add(head);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), bisqueMat);
    hair.scale.set(0.92, 0.72, 1.08);
    hair.position.set(-0.002, 0.252, 0.054);
    figG.add(hair);
    // Reaching arms & hands lacing the left winged sandal + metallic gold right bicep cuff!
    const rArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.017, 0.125, 6, 10), bisqueMat);
    rArm.position.set(-0.042, 0.115, 0.042);
    rArm.rotation.set(0.18, 0, -0.34);
    figG.add(rArm);
    const bicepCuff = new THREE.Mesh(new THREE.TorusGeometry(0.020, 0.006, 6, 12), hermesGoldMat);
    bicepCuff.rotation.x = Math.PI * 0.48;
    bicepCuff.position.set(-0.054, 0.152, 0.035);
    figG.add(bicepCuff);
    const lArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.017, 0.125, 6, 10), bisqueMat);
    lArm.position.set(0.056, 0.112, 0.042);
    lArm.rotation.set(0.14, 0, 0.22);
    figG.add(lArm);
    // Signature Golden Winged Ankle Sandals (golden straps + sweeping upturned gold wings on both ankles!)
    for (const [wx, wz, sgn] of [[0.036, 0.040, 1], [-0.042, -0.080, -1]]) {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.023, 0.004, 6, 12), hermesGoldMat);
      strap.rotation.x = Math.PI * 0.5;
      strap.position.set(wx, 0.036, wz);
      figG.add(strap);
      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.072, 0.018), hermesGoldMat);
        wing.position.set(wx + side * 0.022, 0.058, wz - 0.016);
        wing.rotation.set(-0.62, side * 0.22, side * -0.28 * sgn);
        figG.add(wing);
      }
    }
    root.add(figG);

    // TWO OVERSIZED CRIMSON-RED OCTAGONAL STITCHED FACETED FELT PENDANTS with warm golden undersides over East credenza (Photos 4 & 6!)
    addOversizedCrimsonFeltPendant(root, X(229.5), Z(123), 2.02, { scale: 0.94, warmGoldInner: true });
    addOversizedCrimsonFeltPendant(root, X(249.5), Z(123), 2.02, { scale: 0.94, warmGoldInner: true });
    colliders.push({ x: X(224), z: Z(123), hw: (X(258) - X(190)) * 0.5, hd: 0.36 });
  }

  // ── 6. Room 4 — Angled Peach Meeting Room & Zone 13 Cobalt Cozy Alcove ─────
  // Exact CAD angled rectangle: NW(266,160), NE(314,174), SE(302,214), SW(254,200) — parallel to South facade!
  {
    const r4H = WALL_H * 0.90;
    const peachMat = new THREE.MeshStandardMaterial({ color: "#ecc7b0", roughness: 0.78 });
    const peachBaseboardMat = new THREE.MeshStandardMaterial({ color: "#5e3e2f", roughness: 0.62 });
    const blushTableMat = new THREE.MeshStandardMaterial({ color: "#eabfa8", roughness: 0.42, metalness: 0.04 });
    const spiderSteelMat = new THREE.MeshStandardMaterial({ color: "#191b1f", roughness: 0.36, metalness: 0.58 });

    // Solid matte apricot-peach interior walls on West (266,160 -> 254,200) & South (254,200 -> 302,214)
    addWallSeg(root, X(266), Z(160), X(254), Z(200), r4H, 0.14, peachMat, { colliders });
    addWallSeg(root, X(254), Z(200), X(302), Z(214), r4H, 0.14, peachMat, { colliders });

    // Slim dark warm-walnut baseboard trim along both solid peach interior walls (matching Photo 5!)
    const addPeachBaseboard = (x0, z0, x1, z1) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const g = new THREE.Group();
      g.position.set((x0 + x1) * 0.5, 0.02, (z0 + z1) * 0.5);
      g.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
      addBox(g, 0, 0, 0.076, len - 0.06, 0.078, 0.016, peachBaseboardMat, { cast: false });
      root.add(g);
    };
    addPeachBaseboard(X(254), Z(200), X(266), Z(160));
    addPeachBaseboard(X(302), Z(214), X(254), Z(200));

    // Black-framed architectural clear glass walls on North & East w/ horizontal lower & upper transoms (Photos 5 & 6!)
    const addFramedGlassBay = (x0, z0, x1, z1, mullions = 2, hasDoorGap = false) => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      const ang = -Math.atan2(dz, dx);
      const g = new THREE.Group();
      g.position.set((x0 + x1) * 0.5, 0, (z0 + z1) * 0.5);
      g.rotation.y = ang;
      const frameMat = cm.blackSteel;
      const glassMat = cm.glass;
      // Top header, bottom floor rail, upper transom (y=2.26m) & lower mid-rail (y=0.68m matching Photo 5!)
      addBox(g, 0, r4H - 0.045, 0, len, 0.045, 0.052, frameMat, { cast: false });
      if (!hasDoorGap) {
        addBox(g, 0, 0.02, 0, len, 0.036, 0.052, frameMat, { cast: false });
        addBox(g, 0, 0.68, 0, len, 0.034, 0.044, frameMat, { cast: false });
        addBox(g, 0, 2.26, 0, len, 0.034, 0.044, frameMat, { cast: false });
        addBox(g, 0, 0.05, 0, len - 0.04, r4H - 0.10, 0.014, glassMat, { cast: false });
        for (let i = 0; i <= mullions; i++) {
          const mx = -len * 0.5 + (i / mullions) * len;
          addBox(g, mx, 0.02, 0, 0.042, r4H - 0.02, 0.050, frameMat, { cast: false });
        }
      } else {
        // Walkable glass doorway bay on North-East side: transom above + open pass-through + tall double brushed-steel H-pull handles!
        addBox(g, 0, 2.26, 0, len, 0.038, 0.050, frameMat, { cast: false });
        addBox(g, 0, 2.30, 0, len - 0.04, r4H - 2.34, 0.014, glassMat, { cast: false });
        addBox(g, -len * 0.5, 0.02, 0, 0.044, r4H - 0.02, 0.052, frameMat, { cast: false });
        addBox(g, +len * 0.5, 0.02, 0, 0.044, r4H - 0.02, 0.052, frameMat, { cast: false });
        // Tall double-sided vertical brushed-steel tubular H-pull door handles (matching Photo 5 bottom-left!)
        const hx = -len * 0.5 + 0.12;
        for (const hz of [-0.055, 0.055]) {
          const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.18, 10), f14Mat.chrome);
          bar.position.set(hx, 1.06, hz);
          g.add(bar);
        }
        for (const hy of [0.60, 1.50]) {
          const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.12, 8), f14Mat.chrome);
          pin.rotation.x = Math.PI * 0.5;
          pin.position.set(hx, hy, 0);
          g.add(pin);
        }
      }
      root.add(g);
    };
    // North glass wall: fixed 2-pane glass (266,160 -> 298,169.3) + walkable glass entrance bay (298,169.3 -> 314,174)
    addFramedGlassBay(X(266), Z(160), X(298), Z(169.3), 2, false);
    addFramedGlassBay(X(298), Z(169.3), X(314), Z(174), 1, true);
    // East glass wall: full 3-pane black-framed glass (314,174 -> 302,214)
    addFramedGlassBay(X(314), Z(174), X(302), Z(214), 3, false);

    // ── Behind Room 4 (South Exterior Wall (254,200)->(302,214) — Exact Match to Reference Photo!) ──
    {
      const bx0 = X(254); const bz0 = Z(200);
      const bx1 = X(302); const bz1 = Z(214);
      const bLen = Math.hypot(bx1 - bx0, bz1 - bz0);
      const bAng = -Math.atan2(bz1 - bz0, bx1 - bx0);
      const r4BackG = new THREE.Group();
      r4BackG.position.set((bx0 + bx1) * 0.5, 0, (bz0 + bz1) * 0.5);
      r4BackG.rotation.y = bAng; // Local +X = W->E along wall, Local +Z = SSW outward behind Room 4

      const backGreyWallMat = new THREE.MeshStandardMaterial({ color: "#7f7e7a", roughness: 0.72, metalness: 0.03 });
      const backReturnMat = new THREE.MeshStandardMaterial({ color: "#74736f", roughness: 0.74, metalness: 0.03 });
      const backSeamMat = new THREE.MeshStandardMaterial({ color: "#3b3a38", roughness: 0.82 });
      const backBaseMat = new THREE.MeshStandardMaterial({ color: "#39332e", roughness: 0.68 });
      const blueCredMat = new THREE.MeshStandardMaterial({ color: "#527dce", roughness: 0.46, metalness: 0.06 });
      const blueCredPlinthMat = new THREE.MeshStandardMaterial({ color: "#436ab8", roughness: 0.52, metalness: 0.05 });
      const shredderMat = new THREE.MeshStandardMaterial({ color: "#1c1e22", roughness: 0.42, metalness: 0.16 });
      const shredderTopMat = new THREE.MeshStandardMaterial({ color: "#141619", roughness: 0.24, metalness: 0.22 });
      const walnutFrameMat = new THREE.MeshStandardMaterial({ color: "#7d5434", roughness: 0.46, metalness: 0.05 });
      const blackFrameMat = new THREE.MeshStandardMaterial({ color: "#1b1d21", roughness: 0.28, metalness: 0.18 });

      // 1. Matte warm medium-grey architectural paneling cladding on South exterior face of Room 4
      addBox(r4BackG, 0.04, 0.095, 0.078, bLen + 0.14, r4H - 0.11, 0.022, backGreyWallMat);
      addBox(r4BackG, 0.04, 0.02, 0.080, bLen + 0.14, 0.078, 0.024, backBaseMat, { cast: false });
      addBox(r4BackG, 0.04, r4H - 0.018, 0.084, bLen + 0.14, 0.018, 0.018, f14Mat.whiteMat, { cast: false });
      // 3 crisp vertical hairline panel joints dividing wall into 4 architectural panels
      for (const frac of [-0.36, -0.04, 0.28]) {
        addBox(r4BackG, frac * bLen, 0.095, 0.091, 0.008, r4H - 0.11, 0.004, backSeamMat, { cast: false });
      }
      // Subtle horizontal dado seam at y=0.88m matching return wall
      addBox(r4BackG, 0.04, 0.88, 0.091, bLen + 0.12, 0.007, 0.004, backSeamMat, { cast: false });

      // White wall power outlet + plugged-in black cord curving behind the blue credenza
      addBox(r4BackG, -0.58, 1.04, 0.094, 0.084, 0.084, 0.014, f14Mat.whiteMat, { cast: false });
      addBox(r4BackG, -0.58, 1.06, 0.104, 0.024, 0.030, 0.018, shredderTopMat, { cast: false });
      const cordCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.58, 1.055, 0.112),
        new THREE.Vector3(-0.54, 0.99, 0.128),
        new THREE.Vector3(-0.63, 0.91, 0.115),
        new THREE.Vector3(-0.74, 0.84, 0.105),
      ]);
      r4BackG.add(new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 12, 0.0055, 6, false), shredderTopMat));

      // 2. Perpendicular matte warm-grey East return wall + white light switch (right side of reference photo!)
      const retX = bLen * 0.5 + 0.06;
      const retD = 0.92;
      addBox(r4BackG, retX, 0.095, 0.08 + retD * 0.5, 0.10, r4H - 0.11, retD, backReturnMat);
      addBox(r4BackG, retX, 0.02, 0.08 + retD * 0.5, 0.106, 0.078, retD + 0.01, backBaseMat, { cast: false });
      addBox(r4BackG, retX, r4H - 0.018, 0.08 + retD * 0.5, 0.104, 0.018, retD, f14Mat.whiteMat, { cast: false });
      addBox(r4BackG, retX - 0.052, 0.88, 0.08 + retD * 0.5, 0.005, 0.007, retD - 0.02, backSeamMat, { cast: false });
      // Crisp white square light switch on inner West face of East return wall
      addBox(r4BackG, retX - 0.056, 1.24, 0.64, 0.014, 0.086, 0.086, f14Mat.whiteMat, { cast: false });

      // 3. 6-Door Cornflower-Blue Credenza (#527dce) flush against grey exterior wall
      const credW = 2.64;
      const credH = 0.85;
      const credD = 0.46;
      const credX = 0.24;
      const credZ = 0.095 + credD * 0.5;
      // Recessed cornflower-blue plinth kickplate
      addBox(r4BackG, credX, 0.02, credZ - 0.018, credW - 0.04, 0.075, credD - 0.04, blueCredPlinthMat);
      // Main blue credenza body & smooth flat countertop
      addBox(r4BackG, credX, 0.095, credZ - 0.01, credW, credH - 0.095, credD - 0.02, blueCredMat);
      addBox(r4BackG, credX, credH - 0.002, credZ, credW + 0.004, 0.024, credD + 0.006, blueCredMat);
      // 6 crisp flat cabinet doors + brushed-silver top-edge bar pulls + tiny round silver keyholes
      const doorW = (credW - 0.04) / 6;
      for (let d = 0; d < 6; d++) {
        const dx = credX - credW * 0.5 + 0.02 + (d + 0.5) * doorW;
        addBox(r4BackG, dx, 0.098, credZ + credD * 0.5 - 0.006, doorW - 0.008, credH - 0.106, 0.018, blueCredMat);
        // Slim brushed-silver top-edge bar pull
        addBox(r4BackG, dx, credH - 0.026, credZ + credD * 0.5 + 0.009, doorW * 0.62, 0.014, 0.016, f14Mat.stainless, { cast: false });
        // Tiny chrome circular keyhole positioned at upper inner corner of each door pair
        const keySide = d % 2 === 0 ? +1 : -1;
        const keyHole = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.008, 10), f14Mat.chrome);
        keyHole.rotation.x = Math.PI * 0.5;
        keyHole.position.set(dx + keySide * (doorW * 0.37), credH - 0.056, credZ + credD * 0.5 + 0.006);
        r4BackG.add(keyHole);
      }

      // 4. Black Wheeled Office Paper Shredder tucked immediately to the left against Zone 13 navy wall
      const shX = credX - credW * 0.5 - 0.22;
      const shZ = credZ + 0.03;
      const shG = new THREE.Group();
      shG.position.set(shX, 0.02, shZ);
      // 4 small grey-rimmed caster wheels
      for (const wx of [-0.12, 0.12]) {
        for (const wz of [-0.10, 0.10]) {
          const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.018, 10), f14Mat.chrome);
          wh.rotation.z = Math.PI * 0.5;
          wh.position.set(wx, 0.022, wz);
          shG.add(wh);
        }
      }
      // Tall matte-black vertical shredder chassis + glossy contoured feed head + top paper slot + front bin grip
      addBox(shG, 0, 0.044, 0, 0.34, 0.50, 0.29, shredderMat);
      addBox(shG, 0, 0.54, -0.005, 0.345, 0.095, 0.295, shredderTopMat);
      addBox(shG, 0, 0.636, 0.01, 0.23, 0.014, 0.036, f14Mat.stainless, { cast: false }); // Paper feed throat bezel
      addBox(shG, 0, 0.642, 0.01, 0.21, 0.008, 0.016, shredderTopMat, { cast: false }); // Dark feed slot
      addBox(shG, 0, 0.41, 0.148, 0.11, 0.026, 0.012, shredderTopMat, { cast: false }); // Front pull-out bin handle recess
      addBox(shG, -0.172, 0.44, 0.03, 0.008, 0.055, 0.085, f14Mat.whiteMat, { cast: false }); // Side spec sticker
      r4BackG.add(shG);

      // 5. Five Leaning Framed Certificates (ХАМТЫН ӨДӨР) + Sculpted Spreading-Wings Eagle Statuette on Credenza!
      const makeCertTex = (variant = "walnut") => makeSignTexture(160, 200, (g, w, h) => {
        if (variant === "darkphoto") {
          const gr = g.createLinearGradient(0, 0, w, h);
          gr.addColorStop(0, "#1d2229");
          gr.addColorStop(0.55, "#464b54");
          gr.addColorStop(1, "#181c22");
          g.fillStyle = gr;
          g.fillRect(0, 0, w, h);
          g.fillStyle = "rgba(255,255,255,0.16)";
          g.fillRect(14, 24, w - 28, 86);
          g.fillStyle = "#e6ebf2";
          g.font = "bold 12px sans-serif";
          g.textAlign = "center";
          g.fillText("AWARD", w * 0.5, 58);
          return;
        }
        g.fillStyle = "#faf6ef";
        g.fillRect(0, 0, w, h);
        g.strokeStyle = variant === "walnut" ? "#d5a365" : "#44628c";
        g.lineWidth = 4;
        g.strokeRect(10, 10, w - 20, h - 20);
        // Colorful Mongolian header "ХАМТЫН ӨДӨР"
        g.fillStyle = "#2d5ca8";
        g.font = "bold 15px sans-serif";
        g.textAlign = "center";
        g.fillText("ХАМТЫН", w * 0.5, 58);
        g.fillStyle = "#d97b29";
        g.fillText("ӨДӨР", w * 0.5, 76);
        g.fillStyle = "#7a736a";
        for (let ly = 98; ly <= 146; ly += 12) {
          g.fillRect(30, ly, w - 60, 3);
        }
        g.fillStyle = "#c98b34";
        g.beginPath();
        g.arc(w * 0.5, 168, 9, 0, Math.PI * 2);
        g.fill();
      });
      const certMatWalnut = new THREE.MeshStandardMaterial({ map: makeCertTex("walnut"), roughness: 0.34 });
      const certMatDarkPhoto = new THREE.MeshStandardMaterial({ map: makeCertTex("darkphoto"), roughness: 0.14, metalness: 0.16 });
      const certMatDark = new THREE.MeshStandardMaterial({ map: makeCertTex("dark"), roughness: 0.30 });

      const addLeaningFrame = (fx, fw, fh, frameMat, artMat, yawOff = 0) => {
        const fG = new THREE.Group();
        fG.position.set(fx, credH + 0.022, 0.165);
        fG.rotation.set(-0.14, yawOff, 0);
        // Frame outer border + matted certificate art
        addBox(fG, 0, 0, 0, fw, fh, 0.022, frameMat);
        addBox(fG, 0, 0.024, 0.012, fw - 0.048, fh - 0.048, 0.004, artMat, { cast: false });
        r4BackG.add(fG);
      };
      addLeaningFrame(-0.82, 0.34, 0.43, walnutFrameMat, certMatWalnut, 0.02);    // Far-left walnut frame
      addLeaningFrame(-0.18, 0.32, 0.41, walnutFrameMat, certMatWalnut, -0.02);   // Center-left walnut frame (right of outlet)
      addLeaningFrame(+0.34, 0.34, 0.43, blackFrameMat, certMatDarkPhoto, 0.04);  // Center glossy black frame behind eagle
      addLeaningFrame(+0.78, 0.30, 0.40, blackFrameMat, certMatDark, -0.02);      // Center-right dark framed certificate
      addLeaningFrame(+1.14, 0.29, 0.39, blackFrameMat, certMatDark, -0.05);      // Far-right dark framed certificate

      // 6. Sculpted Golden-Brown & White Spreading-Wings Eagle Statuette perched on White Base (center of credenza!)
      {
        const eG = new THREE.Group();
        eG.position.set(+0.42, credH + 0.022, 0.285);
        eG.rotation.y = 0.24;
        const baseStoneMat = new THREE.MeshStandardMaterial({ color: "#eeeae2", roughness: 0.68 });
        const eagleBrownMat = new THREE.MeshStandardMaterial({ color: "#b6743c", roughness: 0.56, metalness: 0.08 });
        const eagleAmberMat = new THREE.MeshStandardMaterial({ color: "#d79b57", roughness: 0.52, metalness: 0.08 });
        const eagleWhiteMat = new THREE.MeshStandardMaterial({ color: "#f6f3ec", roughness: 0.48 });
        const eagleBeakMat = new THREE.MeshStandardMaterial({ color: "#e8af28", roughness: 0.32, metalness: 0.16 });

        // White sculpted rocky arch pedestal base
        addBox(eG, -0.07, 0, 0, 0.055, 0.10, 0.085, baseStoneMat);
        addBox(eG, +0.07, 0, 0, 0.055, 0.10, 0.085, baseStoneMat);
        addBox(eG, 0, 0.075, 0, 0.19, 0.055, 0.095, baseStoneMat);
        // Proud eagle torso & tail
        const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.044, 0.17, 12), eagleBrownMat);
        torso.position.set(0, 0.20, 0.01);
        torso.rotation.x = 0.22;
        torso.castShadow = true;
        eG.add(torso);
        const tail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, 0.022), eagleAmberMat);
        tail.position.set(0, 0.13, -0.055);
        tail.rotation.x = 0.52;
        eG.add(tail);
        // White sculpted eagle head & hooked golden beak looking slightly right
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), eagleWhiteMat);
        head.position.set(0.032, 0.295, 0.045);
        eG.add(head);
        const beak = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.044, 8), eagleBeakMat);
        beak.position.set(0.074, 0.290, 0.056);
        beak.rotation.z = -Math.PI * 0.46;
        eG.add(beak);
        // Dramatic wide upward-spreading sculpted wings (layered golden-brown + white feather tips!)
        for (const s of [-1, 1]) {
          const innerWing = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.13, 0.026), eagleBrownMat);
          innerWing.position.set(s * 0.095, 0.265, -0.01);
          innerWing.rotation.set(-0.14, s * -0.28, s * 0.56);
          innerWing.castShadow = true;
          eG.add(innerWing);
          const midWing = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.10, 0.020), eagleAmberMat);
          midWing.position.set(s * 0.165, 0.345, -0.03);
          midWing.rotation.set(-0.18, s * -0.34, s * 0.72);
          midWing.castShadow = true;
          eG.add(midWing);
          const featherTip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.068, 0.015), eagleWhiteMat);
          featherTip.position.set(s * 0.225, 0.415, -0.048);
          featherTip.rotation.set(-0.20, s * -0.38, s * 0.84);
          eG.add(featherTip);
        }
        r4BackG.add(eG);
      }

      root.add(r4BackG);
      colliders.push({ x: X(277), z: Z(211), hw: 1.72, hd: 0.38 });
    }

    // ICONIC 3D SCULPTED CONCENTRIC-OVAL RELIEF MURAL wrapping seamlessly across South & West peach walls (Photo 5!)
    const ribbonDarkMat = new THREE.MeshStandardMaterial({ color: "#19212e", roughness: 0.72 });
    const ovalMats = [
      new THREE.MeshStandardMaterial({ color: "#efe6da", roughness: 0.76 }), // outer warm cream
      new THREE.MeshStandardMaterial({ color: "#d5c0a8", roughness: 0.78 }), // warm sand-peach
      new THREE.MeshStandardMaterial({ color: "#e5d7c4", roughness: 0.76 }), // pale linen
      new THREE.MeshStandardMaterial({ color: "#9b8566", roughness: 0.80 }), // inner olive-taupe
      new THREE.MeshStandardMaterial({ color: "#dad4c6", roughness: 0.78 }), // alternate warm stone inner
    ];
    const addSculptedOvalMural = (x0, z0, x1, z1, ovalSpecs) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const ang = -Math.atan2(z1 - z0, x1 - x0);
      const artG = new THREE.Group();
      artG.position.set((x0 + x1) * 0.5, 1.56, (z0 + z1) * 0.5);
      artG.rotation.y = ang;
      const baseZ = 0.074;

      // Sinuous dark-navy/charcoal undulating ribbon backing linking the concentric ovals (Photo 5!)
      const firstX = ovalSpecs[0].u * len;
      const lastX = ovalSpecs[ovalSpecs.length - 1].u * len;
      const ribShape = new THREE.Shape();
      ribShape.moveTo(firstX, 0.14);
      for (let i = 0; i < ovalSpecs.length - 1; i++) {
        const a = ovalSpecs[i];
        const b = ovalSpecs[i + 1];
        const midX = ((a.u + b.u) * 0.5) * len;
        const pinchY = Math.min(a.ry, b.ry) * 0.42;
        ribShape.quadraticCurveTo(midX, pinchY, b.u * len, b.ry * 0.78);
      }
      ribShape.lineTo(lastX, -ovalSpecs[ovalSpecs.length - 1].ry * 0.78);
      for (let i = ovalSpecs.length - 1; i > 0; i--) {
        const a = ovalSpecs[i];
        const b = ovalSpecs[i - 1];
        const midX = ((a.u + b.u) * 0.5) * len;
        const pinchY = -Math.min(a.ry, b.ry) * 0.42;
        ribShape.quadraticCurveTo(midX, pinchY, b.u * len, -b.ry * 0.78);
      }
      ribShape.closePath();
      const ribMesh = new THREE.Mesh(new THREE.ExtrudeGeometry(ribShape, { depth: 0.016, bevelEnabled: false }), ribbonDarkMat);
      ribMesh.position.set(0, 0, baseZ);
      artG.add(ribMesh);

      // Multi-layered stepped protruding vertical oval relief plaques
      for (const spec of ovalSpecs) {
        const cx = spec.u * len;
        const cy = spec.yOff || 0;
        for (let layer = 0; layer < 4; layer++) {
          const sc = 1.0 - layer * 0.18;
          const mat = layer === 3 ? (spec.lightCenter ? ovalMats[4] : ovalMats[3]) : ovalMats[layer];
          const disc = new THREE.Mesh(new THREE.CylinderGeometry(spec.rx * sc, spec.rx * sc, 0.018, 28), mat);
          disc.rotation.x = Math.PI * 0.5;
          disc.scale.set(1, 1, spec.ry / spec.rx);
          disc.position.set(cx, cy, baseZ + 0.016 + layer * 0.015);
          disc.castShadow = layer === 0;
          artG.add(disc);
        }
      }
      root.add(artG);
    };
    // South wall (SE -> SW): graduated sequence culminating in the giant hero oval near the SW corner!
    addSculptedOvalMural(X(302), Z(214), X(254), Z(200), [
      { u: -0.37, rx: 0.16, ry: 0.28, yOff: -0.02, lightCenter: false },
      { u: -0.22, rx: 0.22, ry: 0.36, yOff: 0.03, lightCenter: true },
      { u: -0.05, rx: 0.24, ry: 0.42, yOff: 0.01, lightCenter: false },
      { u: +0.12, rx: 0.23, ry: 0.40, yOff: -0.04, lightCenter: true },
      { u: +0.33, rx: 0.36, ry: 0.62, yOff: 0.06, lightCenter: false }, // Giant hero oval near corner!
    ]);
    // West wall (SW -> NW): continuous wrap around the SW corner (2 large overlapping ovals!)
    addSculptedOvalMural(X(254), Z(200), X(266), Z(160), [
      { u: -0.34, rx: 0.26, ry: 0.52, yOff: 0.04, lightCenter: false },
      { u: -0.09, rx: 0.28, ry: 0.48, yOff: -0.02, lightCenter: true },
      { u: +0.18, rx: 0.22, ry: 0.38, yOff: 0.03, lightCenter: false },
    ]);

    // Round blush-peach tabletop on authentic matte-black crossed 4-leg spider base (Photo 5!)
    const r4X = X(285);
    const r4Z = Z(187);
    const r4Top = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.63, 0.036, 30), blushTableMat);
    r4Top.position.set(r4X, 0.74, r4Z);
    r4Top.castShadow = true;
    r4Top.receiveShadow = true;
    root.add(r4Top);
    const spiderHub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.05, 10), spiderSteelMat);
    spiderHub.position.set(r4X, 0.70, r4Z);
    root.add(spiderHub);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + facadeRotY + Math.PI * 0.25;
      const footR = 0.48;
      const legLen = Math.hypot(footR, 0.69);
      const sLeg = new THREE.Mesh(new THREE.BoxGeometry(0.034, legLen, 0.042), spiderSteelMat);
      sLeg.position.set(r4X + Math.cos(a) * footR * 0.5, 0.365, r4Z + Math.sin(a) * footR * 0.5);
      sLeg.lookAt(r4X + Math.cos(a) * footR, 0.02, r4Z + Math.sin(a) * footR);
      sLeg.rotateX(Math.PI * 0.5);
      sLeg.castShadow = true;
      root.add(sLeg);
    }

    // 4 sculpted deep-plum/aubergine spider-leg swivel chairs arranged symmetrically around table
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 - facadeRotY + Math.PI * 0.28;
      addF14PlumChair(root, r4X + Math.cos(a) * 0.90, r4Z + Math.sin(a) * 0.90, -a - Math.PI * 0.5);
    }

    // Small black mesh waste bin tucked in the back-left corner (matching Photo 5!)
    const r4Bin = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.09, 0.28, 12), spiderSteelMat);
    r4Bin.position.set(X(297.5), 0.16, Z(207.5));
    r4Bin.castShadow = true;
    root.add(r4Bin);
    const r4BinRim = new THREE.Mesh(new THREE.TorusGeometry(0.114, 0.009, 6, 14), f14Mat.darkCharcoal);
    r4BinRim.rotation.x = Math.PI * 0.5;
    r4BinRim.position.set(X(297.5), 0.30, Z(207.5));
    root.add(r4BinRim);
    colliders.push({ x: r4X, z: r4Z, hw: 0.68, hd: 0.68 });

    // Walk-Mode Apricot-Peach Ceiling Slab + pinhole downlight clusters & smoke sensor (strictly inside roofCapGroup!)
    const r4CeilShape = new THREE.Shape();
    const r4Pts = [[X(266), Z(160)], [X(314), Z(174)], [X(302), Z(214)], [X(254), Z(200)]];
    r4CeilShape.moveTo(r4Pts[0][0], -r4Pts[0][1]);
    for (let i = 1; i < r4Pts.length; i++) r4CeilShape.lineTo(r4Pts[i][0], -r4Pts[i][1]);
    r4CeilShape.closePath();
    const r4Ceil = new THREE.Mesh(new THREE.ShapeGeometry(r4CeilShape), peachMat);
    r4Ceil.rotation.x = Math.PI * 0.5;
    r4Ceil.position.y = r4H - 0.01;
    roofCapGroup.add(r4Ceil);
    for (const [du, dv] of [[272, 168], [275, 171], [296, 178], [299, 181], [266, 194], [294, 202]]) {
      const pDot = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.016, 8), f14Mat.warmLed);
      pDot.position.set(X(du), r4H - 0.02, Z(dv));
      roofCapGroup.add(pDot);
    }
    const r4Smoke = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.085, 0.035, 12), f14Mat.whiteMat);
    r4Smoke.position.set(r4X, r4H - 0.025, r4Z);
    roofCapGroup.add(r4Smoke);
  }

  // Zone 13 — Deep Navy-Blue Geometric-Perforated Acoustic Cozy Alcove (directly attached to West side of Room 4 — Photo 6!)
  {
    const z13H = WALL_H * 0.90;
    const pNx = X(266); const pNz = Z(160);
    const pSx = X(254); const pSz = Z(200);
    const wallLen = Math.hypot(pSx - pNx, pSz - pNz);
    const tx = (pSx - pNx) / wallLen;
    const tz = (pSz - pNz) / wallLen;
    const alcRotY = Math.atan2(tx, tz); // local +Z runs N->S along wall, local +X points ESE into Room 4
    // WNW normal vector = (-tz, tx) = (-0.973, -0.229)
    const halfSpan = 1.18;
    const cx = (pNx + pSx) * 0.5 - tz * (halfSpan + 0.07);
    const cz = (pNz + pSz) * 0.5 + tx * (halfSpan + 0.07);

    // Custom Procedural Navy-Blue Geometric Dot-and-Diagonal-Slot Perforated Acoustic Panel Texture (matching Photo 6!)
    const z13NavyPerfTex = makeSignTexture(256, 256, (g, w, h) => {
      g.fillStyle = "#192a5a";
      g.fillRect(0, 0, w, h);
      // Subtle vertical acoustic panel seam lines
      g.strokeStyle = "rgba(8,14,34,0.48)";
      g.lineWidth = 2;
      for (let x = 0; x <= w; x += 128) {
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
      }
      // Geometric dots + angled architectural micro-slots (characteristic pattern in Photo 6!)
      g.fillStyle = "#081026";
      g.strokeStyle = "#081026";
      g.lineWidth = 2.4;
      g.lineCap = "round";
      const cell = 16;
      for (let row = 0; row < h / cell; row++) {
        for (let col = 0; col < w / cell; col++) {
          const x = col * cell + 8;
          const y = row * cell + 8;
          const hVal = (row * 7 + col * 13 + row * col * 3) % 11;
          if (hVal < 5) {
            g.beginPath(); g.arc(x, y, 2.0, 0, Math.PI * 2); g.fill();
          } else if (hVal < 8) {
            g.beginPath(); g.moveTo(x - 4, y - 4); g.lineTo(x + 4, y + 4); g.stroke();
          } else {
            g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x, y + 5); g.stroke();
          }
        }
      }
    }, { repeat: true });
    z13NavyPerfTex.repeat.set(3, 2);

    const z13NavyWallMat = new THREE.MeshStandardMaterial({ map: z13NavyPerfTex, roughness: 0.86, metalness: 0.04 });
    const z13SoffitMat = new THREE.MeshStandardMaterial({ color: "#363e5c", roughness: 0.84 });
    const z13TrimGreyMat = new THREE.MeshStandardMaterial({ color: "#76797f", roughness: 0.62 });
    const z13PlinthMat = new THREE.MeshStandardMaterial({ color: "#2c2a29", roughness: 0.72 });
    const z13BenchFabricMat = new THREE.MeshStandardMaterial({ color: "#193b78", roughness: 0.84 });
    const z13TableMat = new THREE.MeshStandardMaterial({ color: "#18191d", roughness: 0.28, metalness: 0.52 });
    const z13DrumMat = new THREE.MeshStandardMaterial({ color: "#222428", roughness: 0.64, metalness: 0.24 });

    const z13G = new THREE.Group();
    z13G.position.set(cx, 0, cz);
    z13G.rotation.y = alcRotY;

    // 1. East navy geometric-perforated acoustic cladding flush against Room 4's West wall (+halfSpan)
    addBox(z13G, halfSpan - 0.015, 0.085, 0, 0.036, z13H - 0.085, wallLen - 0.02, z13NavyWallMat);
    addBox(z13G, halfSpan - 0.015, 0.02, 0, 0.044, 0.072, wallLen - 0.02, z13PlinthMat, { cast: false });
    // Crisp matte warm-grey vertical front fascia cap between Room 4 glass & navy wall + square light switch (Photo 6!)
    addBox(z13G, halfSpan + 0.045, 0.02, -wallLen * 0.5 - 0.01, 0.16, z13H - 0.02, 0.036, z13TrimGreyMat, { cast: false });
    addBox(z13G, halfSpan - 0.038, 1.24, -wallLen * 0.5 + 0.36, 0.014, 0.084, 0.084, f14Mat.whiteMat, { cast: false });

    // 2. Parallel West freestanding partition wall (-halfSpan):
    //    East interior face = Deep navy geometric-perforated acoustic wood (Zone 13 interior)
    //    West exterior face = Sleek matte charcoal-grey architectural paneling (3 vertical panels + y=0.88m seam facing 3A!)
    const westWallL = wallLen - 0.18;
    const z13WestExtMat = new THREE.MeshStandardMaterial({ color: "#575a58", roughness: 0.66, metalness: 0.04 });
    const z13WestSeamMat = new THREE.MeshStandardMaterial({ color: "#2d302f", roughness: 0.82 });
    // East half (inside Zone 13): navy perforated acoustic panel
    addBox(z13G, -halfSpan + 0.038, 0.085, -0.05, 0.076, z13H - 0.085, westWallL, z13NavyWallMat);
    // West half (facing 3A seating area): matte charcoal-grey architectural cladding
    addBox(z13G, -halfSpan - 0.038, 0.085, -0.05, 0.076, z13H - 0.085, westWallL, z13WestExtMat);
    addBox(z13G, -halfSpan - 0.038, z13H - 0.016, -0.05, 0.078, 0.016, westWallL + 0.008, f14Mat.whiteMat, { cast: false });
    // 2 vertical hairline seams (3 equal architectural panels) + horizontal y=0.88m reveal seam on West exterior face
    for (const sz of [-0.05 - westWallL * 0.17, -0.05 + westWallL * 0.17]) {
      addBox(z13G, -halfSpan - 0.078, 0.085, sz, 0.004, z13H - 0.10, 0.009, z13WestSeamMat, { cast: false });
    }
    addBox(z13G, -halfSpan - 0.078, 0.88, -0.05, 0.004, 0.008, westWallL - 0.01, z13WestSeamMat, { cast: false });
    // Baseboard & crisp vertical end caps
    addBox(z13G, -halfSpan, 0.02, -0.05, 0.16, 0.072, westWallL + 0.01, z13PlinthMat, { cast: false });
    addBox(z13G, -halfSpan, 0.02, -0.05 - westWallL * 0.5 - 0.012, 0.156, z13H - 0.02, 0.026, z13TrimGreyMat, { cast: false });
    addBox(z13G, -halfSpan, 0.02, -0.05 + westWallL * 0.5 + 0.012, 0.156, z13H - 0.02, 0.026, z13TrimGreyMat, { cast: false });

    // 3. Two Facing Royal-Blue Upholstered Bench Sofas on Slim Angled Black Sled Legs (Photo 6!)
    const addCozyBlueBench = (bx, bz, len, sideSign) => {
      const bG = new THREE.Group();
      bG.position.set(bx, 0.02, bz);
      // Thick tailored royal-blue upholstered bench cushion (2-module tufted seam)
      addBox(bG, 0, 0.31, 0, 0.46, 0.135, len, z13BenchFabricMat);
      addBox(bG, 0, 0.315, 0, 0.466, 0.136, 0.010, f14Mat.darkCharcoal, { cast: false });
      // Slim angled black steel sled legs tucked under both ends
      for (const lz of [-len * 0.38, 0, len * 0.38]) {
        addBox(bG, sideSign * -0.06, 0.02, lz, 0.04, 0.29, 0.04, z13TableMat, { cast: false });
        addBox(bG, sideSign * 0.05, 0.01, lz, 0.34, 0.026, 0.036, z13TableMat, { cast: false });
      }
      z13G.add(bG);
    };
    addCozyBlueBench(halfSpan - 0.28, -0.10, 2.38, -1); // East bench hugging Room 4 navy wall
    addCozyBlueBench(-halfSpan + 0.32, 0.10, 2.22, +1); // West bench hugging freestanding navy wall

    // 4. Two Nested Staggered-Height Round Matte-Black Tray-Rim Pedestal Coffee Tables (Photo 6!)
    const addTrayPedestalTable = (txT, tzT, radius, height) => {
      const tG = new THREE.Group();
      tG.position.set(txT, 0.02, tzT);
      // Ribbed dark-charcoal cylindrical pedestal drum base
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.46, radius * 0.48, height - 0.04, 18), z13DrumMat);
      drum.position.y = (height - 0.04) * 0.5;
      drum.castShadow = true;
      tG.add(drum);
      // Matte-black circular tray tabletop + crisp raised outer tray lip
      const topDisk = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.96, 0.022, 24), z13TableMat);
      topDisk.position.y = height - 0.024;
      topDisk.castShadow = true;
      tG.add(topDisk);
      const trayRim = new THREE.Mesh(new THREE.TorusGeometry(radius - 0.010, 0.014, 8, 28), z13TableMat);
      trayRim.rotation.x = Math.PI * 0.5;
      trayRim.position.y = height - 0.008;
      tG.add(trayRim);
      z13G.add(tG);
    };
    addTrayPedestalTable(+0.08, -0.18, 0.34, 0.35); // Larger lower black tray coffee table
    addTrayPedestalTable(+0.22, +0.26, 0.28, 0.43); // Slightly smaller taller overlapping black tray table
    root.add(z13G);

    // 5. Recessed Navy-Blue Acoustic Ceiling Soffit spanning between the two parallel walls (strictly inside roofCapGroup!)
    const z13RoofG = new THREE.Group();
    z13RoofG.position.set(cx, 0, cz);
    z13RoofG.rotation.y = alcRotY;
    addBox(z13RoofG, 0, z13H - 0.08, -0.02, halfSpan * 2 + 0.06, 0.08, wallLen - 0.08, z13SoffitMat, { cast: false });
    addBox(z13RoofG, 0, z13H - 0.084, -0.02, 0.010, 0.010, wallLen - 0.14, f14Mat.darkCharcoal, { cast: false });
    addBox(z13RoofG, 0, z13H - 0.084, -0.02, halfSpan * 2, 0.010, 0.010, f14Mat.darkCharcoal, { cast: false });
    for (const [lx, lz] of [[-0.55, -0.95], [0.55, 0.85]]) {
      const sDot = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.016, 10), f14Mat.warmLed);
      sDot.position.set(lx, z13H - 0.088, lz);
      z13RoofG.add(sDot);
    }
    // 2 crisp white directional ceiling spotlights washing the charcoal-grey West exterior wall (matching Photo 5!)
    for (const sz of [-0.42, +0.26]) {
      const spotCan = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.040, 0.095, 10), f14Mat.whiteMat);
      spotCan.position.set(-halfSpan - 0.34, z13H - 0.02, sz);
      spotCan.rotation.z = -0.35;
      z13RoofG.add(spotCan);
      const spotLens = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.012, 10), f14Mat.warmLed);
      spotLens.position.set(-halfSpan - 0.32, z13H - 0.068, sz);
      spotLens.rotation.z = -0.35;
      z13RoofG.add(spotLens);
    }
    roofCapGroup.add(z13RoofG);

    // Colliders ONLY on the freestanding West wall & small center coffee tables (walk-through aisle remains open!)
    const westWorldX = cx - Math.cos(alcRotY) * halfSpan;
    const westWorldZ = cz + Math.sin(alcRotY) * halfSpan;
    colliders.push({ x: westWorldX, z: westWorldZ, hw: 0.24, hd: westWallL * 0.46 });
    colliders.push({ x: cx + 0.12, z: cz + 0.04, hw: 0.34, hd: 0.44 });
  }

  // ── 7. Room 12 — Print & Copy Alcove + Flush Dark-Grey Corridor End Door (u: 34..74, v: 108..152 — Image 2!) ─────────────
  addWallSeg(root, X(34), Z(108), X(74), Z(108), WALL_H * 0.94, 0.14, f14Mat.greigeWall, { colliders });
  addWallSeg(root, X(34), Z(152), X(74), Z(152), WALL_H * 0.94, 0.14, f14Mat.greigeWall, { colliders });
  addWallSeg(root, X(74), Z(108), X(74), Z(126), WALL_H * 0.94, 0.14, f14Mat.greigeWall, { colliders });
  // Flush matte dark charcoal-grey corridor end wall & door at u=74, v=126..152 (exact recessed dark-grey corridor door in Image 2!)
  {
    const r12H = WALL_H * 0.94;
    const endDarkMat = new THREE.MeshStandardMaterial({ color: "#4a4e53", roughness: 0.64 });
    const endDoorMat = new THREE.MeshStandardMaterial({ color: "#52565c", roughness: 0.60 });
    const endSeamMat = new THREE.MeshStandardMaterial({ color: "#222529", roughness: 0.78 });
    const endMidZ = (Z(126) + Z(152)) * 0.5;
    const endSpan = Z(152) - Z(126);
    addWallSeg(root, X(74), Z(126), X(74), Z(152), r12H, 0.14, endDarkMat, { colliders });
    // Flush full-height dark-grey door slab + shadow-gap jambs + brushed chrome lever handle facing East (+X) down the corridor
    const doorW = Math.min(1.04, endSpan - 0.34);
    const doorH = 2.40;
    addBox(root, X(74) + 0.074, 0.02, endMidZ, 0.012, doorH + 0.016, doorW + 0.026, endSeamMat, { cast: false });
    addBox(root, X(74) + 0.080, 0.02, endMidZ, 0.016, doorH, doorW, endDoorMat, { cast: false });
    addBox(root, X(74) + 0.076, doorH + 0.028, endMidZ, 0.014, r12H - doorH - 0.028, doorW + 0.02, endDarkMat, { cast: false });
    addBox(root, X(74) + 0.095, 1.04, endMidZ + doorW * 0.36, 0.020, 0.044, 0.044, f14Mat.chrome, { cast: false });
    addBox(root, X(74) + 0.116, 1.04, endMidZ + doorW * 0.36 - 0.055, 0.020, 0.024, 0.13, f14Mat.chrome, { cast: false });
    // Matching dark charcoal-slate paneling along the South wall of this recessed corridor (Room 10 North glass/pier trim)
    addBox(root, X(84), 0.02, Z(152), X(94) - X(74), r12H - 0.02, 0.14, endDarkMat);
    addBox(root, X(84), 0.02, Z(152) - 0.074, X(94) - X(74), 0.085, 0.012, f14Mat.darkCharcoal, { cast: false });
  }
  // Taupe cabinetry with signature open cobalt cubby strip along West wall + white copier + wall booking screen
  addBox(root, X(40), 0.02, Z(130), 0.48, 0.82, 2.20, f14Mat.taupeCab);
  addBox(root, X(39), 1.48, Z(130), 0.34, 0.24, 2.20, f14Mat.royalBlue);
  addBox(root, X(39), 1.72, Z(130), 0.36, 0.82, 2.20, f14Mat.taupeCab);
  addBox(root, X(58), 0.02, Z(145), 0.64, 0.88, 0.58, f14Mat.whiteMat);
  addBox(root, X(58), 0.90, Z(145), 0.56, 0.12, 0.50, f14Mat.darkCharcoal, { cast: false });
  addBox(root, X(72.5), 1.38, Z(122), 0.04, 0.24, 0.36, f14Mat.screenGlow, { cast: false });

  // ── 8. Room 1 — Marble Lobby, Trophy Cabinet, Elevators, Reception & NE Staircase ─
  // Twin Recessed Bronze Elevators (u: 311..382, v: 28..72; doors at v=72 facing South)
  addWallSeg(root, X(311), Z(28), X(311), Z(72), WALL_H * 0.94, 0.16, f14Mat.greigeWall, { colliders });
  addWallSeg(root, X(347), Z(28), X(347), Z(72), WALL_H * 0.94, 0.16, f14Mat.greigeWall, { colliders });
  addWallSeg(root, X(382), Z(28), X(382), Z(72), WALL_H * 0.94, 0.16, f14Mat.greigeWall, { colliders });
  const liftShaftD = Z(72) - Z(29);
  add3DElevatorDoor(root, X(329), Z(72), X(345) - X(313), 0, "LIFT B", cm, {
    openFrac: 0,
    glassDoors: false,
    doorColor: "#a88154",
    shaftD: liftShaftD,
  });
  add3DElevatorDoor(root, X(364.5), Z(72), X(380) - X(349), 0, "LIFT A", cm, {
    openFrac: 0.28,
    glassDoors: false,
    doorColor: "#a88154",
    shaftD: liftShaftD,
  });

  // NE Staircase Enclosure (u: 382..434, v: 28..123) + Veined Grey Marble Reception Waiting Wall, White Exit Door & Royal-Blue Bowl Chairs (Images 6 & 8!)
  addWallSeg(root, X(382), Z(28), X(382), Z(72), WALL_H * 0.94, 0.16, f14Mat.greigeWall, { colliders });
  addWallSeg(root, X(382), Z(123), X(434), Z(123), WALL_H * 0.94, 0.16, f14Mat.greigeWall, { colliders });
  for (let s = 0; s < 9; s++) {
    addBox(root, X(408), 0.12 + s * 0.21, Z(112 - s * 8.2), 2.15, 0.12, 0.56, f14Mat.greigeWall);
  }
  addBox(root, X(392), 1.65, Z(78), 0.06, 0.06, 5.20, f14Mat.darkCharcoal, { cast: false });

  // ── Upgraded 14th-Floor MCS Technologies Reception & Lift Waiting Area (Exact Match to Reference Photos 6, 7 & 8!) ──
  {
    const recWallH = WALL_H * 0.94;
    const taupeBronzeMat = new THREE.MeshStandardMaterial({ color: "#685946", roughness: 0.62, metalness: 0.08 });
    const taupeSeamMat = new THREE.MeshStandardMaterial({ color: "#3d3327", roughness: 0.72, metalness: 0.12 });
    const champagneWallMat = new THREE.MeshStandardMaterial({ color: "#72624c", roughness: 0.64, metalness: 0.05 }); // Warm bronze-taupe Reception back wall (Image 7!)
    const lobbyMarbleWallMat = new THREE.MeshStandardMaterial({ map: f14VeinedMarbleTex, color: "#b6b8b5", roughness: 0.18, metalness: 0.08 });
    const lobbyTaupePanelMat = new THREE.MeshStandardMaterial({ color: "#8c837a", roughness: 0.66, metalness: 0.04 });
    const vitrineRedMat = new THREE.MeshStandardMaterial({ color: "#b81b22", roughness: 0.36, metalness: 0.05 });
    const vitrineBackMat = new THREE.MeshStandardMaterial({ color: "#cc1e25", emissive: "#5e0a0e", emissiveIntensity: 0.28, roughness: 0.44 });
    const vitrineGlassMat = new THREE.MeshPhysicalMaterial({ color: "#f6fafc", transparent: true, opacity: 0.16, roughness: 0.06, metalness: 0.10, depthWrite: false });
    const deskCharcoalMat = new THREE.MeshStandardMaterial({ color: "#44484e", roughness: 0.44, metalness: 0.08 });
    const deskTopMat = new THREE.MeshStandardMaterial({ color: "#9c9f9d", roughness: 0.38, metalness: 0.06 }); // Sleek light warm-grey Reception desktop (Images 6 & 7!)
    const deskRedAccentMat = new THREE.MeshStandardMaterial({ color: "#991e26", roughness: 0.44, metalness: 0.05 });
    const clearPortalGlassMat = new THREE.MeshPhysicalMaterial({ color: "#eef3f5", transparent: true, opacity: 0.14, roughness: 0.05, metalness: 0.08, depthWrite: false });
    const blackPlinthMat = new THREE.MeshStandardMaterial({ color: "#191a1d", roughness: 0.65, metalness: 0.15 });
    const hvacMetalMat = new THREE.MeshStandardMaterial({ color: "#78726a", roughness: 0.42, metalness: 0.48 });

    // Dark charcoal recessed floor mats directly outside Lift B & Lift A doors
    const liftMatGeo = new THREE.MeshStandardMaterial({ color: "#34373c", roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    addBox(root, X(329), 0.022, Z(77.5), 1.65, 0.014, 0.72, liftMatGeo, { cast: false });
    addBox(root, X(364.5), 0.022, Z(77.5), 1.65, 0.014, 0.72, liftMatGeo, { cast: false });

    // 0. EAST LIFT VESTIBULE / RECEPTION SEATING WALL (u=382, v=72..124 -> (366,136) — EXACT MATCH TO IMAGES 6 & 8!)
    {
      const eastX = X(382);
      // 0a. Polished veined grey marble slab wall (v=72..100) + red fire alarm bell & red call-point box
      addWallSeg(root, eastX, Z(72), eastX, Z(100), recWallH, 0.16, lobbyMarbleWallMat, { colliders });
      // Crisp slab vertical joint + recessed floor shadow line
      addBox(root, eastX - 0.084, 0.02, Z(86), 0.006, 0.024, Z(100) - Z(72), blackPlinthMat, { cast: false });
      addBox(root, eastX - 0.084, 0.02, Z(87.5), 0.005, recWallH - 0.02, 0.008, taupeSeamMat, { cast: false });
      // Red circular fire alarm bell (high) & red square manual fire call point (mid-height) matching Image 8!
      const fireRedMat = new THREE.MeshStandardMaterial({ color: "#b81d22", roughness: 0.34, metalness: 0.18 });
      const fireBell = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.074, 0.055, 16), fireRedMat);
      fireBell.rotation.z = Math.PI * 0.5;
      fireBell.position.set(eastX - 0.105, 2.28, Z(91.5));
      root.add(fireBell);
      addBox(root, eastX - 0.098, 1.36, Z(92.0), 0.036, 0.092, 0.092, fireRedMat, { cast: false });
      addBox(root, eastX - 0.118, 1.385, Z(92.0), 0.006, 0.042, 0.048, f14Mat.whiteMat, { cast: false });

      // 0b. Flush White Emergency Exit Stairwell Door (v=100..112.5) + Marble Transom + Black Lever + Glowing Green EXIT Sign!
      const exMidZ = (Z(100) + Z(112.5)) * 0.5;
      const exDoorW = Z(112.5) - Z(100);
      const exDoorH = 2.24;
      addBox(root, eastX, exDoorH, exMidZ, 0.16, recWallH - exDoorH, exDoorW + 0.04, lobbyMarbleWallMat);
      // Slim silver doorframe + crisp matte-white flush door slab + black lever handle on North (left) side
      addBox(root, eastX - 0.072, 0.02, exMidZ, 0.028, exDoorH + 0.02, exDoorW + 0.03, f14Mat.stainless, { cast: false });
      addBox(root, eastX - 0.080, 0.02, exMidZ, 0.022, exDoorH, exDoorW - 0.02, f14Mat.whiteMat, { cast: false });
      const exLevZ = Z(100) + 0.12;
      addBox(root, eastX - 0.098, 0.96, exLevZ, 0.018, 0.12, 0.034, blackPlinthMat, { cast: false });
      addBox(root, eastX - 0.122, 1.03, exLevZ + 0.055, 0.022, 0.022, 0.125, blackPlinthMat, { cast: false });
      colliders.push({ x: eastX, z: exMidZ, hw: 0.12, hd: exDoorW * 0.5 });

      // Glowing Green Emergency EXIT Sign mounted high at South/right edge of white exit door (visible in Images 6 & 8!)
      const exitTex = makeSignTexture(192, 96, (g, w, h) => {
        g.fillStyle = "#08140d"; g.fillRect(0, 0, w, h);
        g.strokeStyle = "#36ff7a"; g.lineWidth = 5; g.strokeRect(5, 5, w - 10, h - 10);
        g.fillStyle = "#3eff82"; g.font = "800 54px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
        g.fillText("EXIT", w * 0.5, h * 0.52);
      });
      const exitGlowMat = new THREE.MeshStandardMaterial({ map: exitTex, emissiveMap: exitTex, emissive: "#28ff6a", emissiveIntensity: 1.55, roughness: 0.22 });
      addBox(root, eastX - 0.115, 2.52, Z(111.5), 0.036, 0.165, 0.34, blackPlinthMat, { cast: false });
      addBox(root, eastX - 0.135, 2.532, Z(111.5), 0.008, 0.140, 0.315, exitGlowMat, { cast: false });

      // 0c. Smooth Matte Warm Taupe-Grey Panel (v=112.5..124) + Veined Grey Marble Corner Wall ((382,124)->(366,136)) meeting Boardroom glass!
      addWallSeg(root, eastX, Z(112.5), eastX, Z(124), recWallH, 0.16, lobbyTaupePanelMat, { colliders });
      addBox(root, eastX - 0.084, 2.38, Z(118.25), 0.005, 0.008, Z(124) - Z(112.5), taupeSeamMat, { cast: false });
      addWallSeg(root, eastX, Z(124), X(366), Z(136), recWallH, 0.16, lobbyMarbleWallMat, { colliders });

      // 0d. TWO SCULPTED DEEP ROYAL-BLUE UPHOLSTERED BOWL LOUNGE CHAIRS ON CROSSED CHROME WIRE SLED LEGS (Images 6 & 8!)
      const royalVelvetMat = new THREE.MeshStandardMaterial({ color: "#0c2578", roughness: 0.86, metalness: 0.02 });
      const royalCushionMat = new THREE.MeshStandardMaterial({ color: "#0a1f68", roughness: 0.90, metalness: 0.02 });
      const addRoyalBlueBowlChair = (cxB, czB, yawB) => {
        const cG = new THREE.Group();
        cG.position.set(cxB, 0.02, czB);
        cG.rotation.y = yawB;

        // Polished crossed chrome tubular wire sled base (authentic X-sled profile matching Images 6 & 8!)
        for (const sgn of [-1, 1]) {
          // Bottom floor glider bar
          const glider = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.56, 8), f14Mat.chrome);
          glider.rotation.x = Math.PI * 0.5;
          glider.rotation.z = sgn * 0.08;
          glider.position.set(sgn * 0.24, 0.012, 0);
          cG.add(glider);
          // Crossed diagonal front & back chrome support struts
          for (const endZ of [-0.25, 0.25]) {
            const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.42, 8), f14Mat.chrome);
            strut.position.set(sgn * 0.14, 0.17, endZ * 0.65);
            strut.rotation.set(endZ * -0.78, 0, sgn * 0.52);
            cG.add(strut);
          }
        }

        // Sculpted smooth circular bowl shell (LatheGeometry profile for genuine organic round bowl silhouette!)
        const bowlPts = [
          new THREE.Vector2(0.0, 0.28),
          new THREE.Vector2(0.18, 0.29),
          new THREE.Vector2(0.30, 0.35),
          new THREE.Vector2(0.38, 0.46),
          new THREE.Vector2(0.41, 0.58),
          new THREE.Vector2(0.38, 0.62),
          new THREE.Vector2(0.33, 0.54),
          new THREE.Vector2(0.24, 0.40),
          new THREE.Vector2(0.0, 0.36),
        ];
        const bowlGeo = new THREE.LatheGeometry(bowlPts, 28);
        // Sculpt gentle forward lounge tilt: raise the backrest (+Z/-Z) and lower the front lip (+Z)!
        const bPos = bowlGeo.attributes.position;
        for (let i = 0; i < bPos.count; i++) {
          const vx = bPos.getX(i);
          let vy = bPos.getY(i);
          const vz = bPos.getZ(i);
          // Back is at -Z (raised), front seat lip is at +Z (scooped lower)
          const backBoost = Math.max(0, -vz / 0.41) * 0.20;
          const frontDip = Math.max(0, vz / 0.41) * 0.12;
          if (vy > 0.36) vy += backBoost - frontDip;
          bPos.setXYZ(i, vx * 1.04, vy, vz * 0.96);
        }
        bowlGeo.computeVertexNormals();
        const bowlMesh = new THREE.Mesh(bowlGeo, royalVelvetMat);
        bowlMesh.castShadow = true;
        bowlMesh.receiveShadow = true;
        cG.add(bowlMesh);

        // Plush round removable royal-blue seat cushion nestled inside the bowl
        const seatPad = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.25, 0.068, 22), royalCushionMat);
        seatPad.scale.set(1.04, 1.0, 0.92);
        seatPad.position.set(0, 0.41, 0.045);
        seatPad.rotation.x = -0.08;
        cG.add(seatPad);

        root.add(cG);
        colliders.push({ x: cxB, z: czB, hw: 0.38, hd: 0.38 });
      };
      // Chair #1: Left of white exit door against veined marble wall (Image 8 left!)
      addRoyalBlueBowlChair(X(374.0), Z(89.5), -Math.PI * 0.34);
      // Chair #2: Right of white exit door tucked in front of marble/taupe corner beside Boardroom glass (Images 6 & 8 right!)
      addRoyalBlueBowlChair(X(372.2), Z(123.5), -Math.PI * 0.64);
    }

    // 1. WEST LOBBY ARCHITECTURAL WALL (u=311, v=72..140):
    //    North taupe-bronze wall + HVAC grille (v=72..91) | Clear frosted MCS technologies portal (v=91..113) |
    //    Center taupe-bronze pillar w/ Face-ID & switch (v=113..124) | Illuminated Red Trophy Vitrine (v=124..139)
    const lobX = X(311);
    const doorV0 = 91;
    const doorV1 = 113;
    const pillarV1 = 124;
    const vitrineV1 = 139.2;

    // 1a. North taupe-bronze architectural wall panel (v=72..91) w/ horizontal/vertical grid seams, black plinth & HVAC return grille
    addWallSeg(root, lobX, Z(72), lobX, Z(doorV0), recWallH, 0.22, taupeBronzeMat, { colliders });
    addBox(root, lobX + 0.112, 0.02, Z(81.5), 0.014, 0.085, Z(doorV0) - Z(72), blackPlinthMat, { cast: false });
    addBox(root, lobX + 0.114, 0.88, Z(81.5), 0.008, 0.012, Z(doorV0) - Z(72), taupeSeamMat, { cast: false });
    addBox(root, lobX + 0.114, 0.085, Z(82.5), 0.008, recWallH - 0.085, 0.012, taupeSeamMat, { cast: false });
    // Recessed brushed-metal HVAC return louver grille on upper-right wall (matching photo top-right)
    const hvacZ = Z(78.5);
    addBox(root, lobX + 0.112, 2.26, hvacZ, 0.022, 0.46, 0.54, hvacMetalMat, { cast: false });
    addBox(root, lobX + 0.122, 2.29, hvacZ, 0.012, 0.40, 0.48, blackPlinthMat, { cast: false });
    for (let sl = 0; sl < 7; sl++) {
      addBox(root, lobX + 0.128, 2.32 + sl * 0.052, hvacZ, 0.014, 0.018, 0.46, hvacMetalMat, { cast: false });
    }
    addBox(root, lobX + 0.128, 2.62, hvacZ - 0.17, 0.012, 0.018, 0.018, new THREE.MeshStandardMaterial({ color: "#ff3333", emissive: "#ff2222", emissiveIntensity: 1.5 }), { cast: false });

    // 1b. Frameless Clear Glass Entrance Portal (v=91..113) + Matte Taupe-Bronze Header Fascia + Wide Frosted "MCS technologies" & 3x3 Logo Band
    const portalW = Z(doorV1) - Z(doorV0);
    const portalMidZ = (Z(doorV0) + Z(doorV1)) * 0.5;
    const portalH = 2.62;
    // Overhead matte taupe-bronze header lintel spanning cleanly over the glass portal
    addBox(root, lobX, portalH, portalMidZ, 0.22, recWallH - portalH, portalW + 0.06, taupeBronzeMat);
    addBox(root, lobX, portalH - 0.018, portalMidZ, 0.06, 0.028, portalW + 0.04, f14Mat.chrome, { cast: false });
    // Slim brushed-aluminum floor threshold track across entrance opening (walkable, no collider!)
    addBox(root, lobX, 0.014, portalMidZ, 0.06, 0.012, portalW, f14Mat.chrome, { cast: false });
    // Full-height clear architectural glass sheet (walk-through portal, zero collider)
    addBox(root, lobX, 0.02, portalMidZ, 0.022, portalH - 0.03, portalW - 0.02, clearPortalGlassMat, { cast: false });

    // High-resolution frosted white branding film with ACTUAL MCS technologies + 3x3 subsidiary company logos (Photo 10!)
    const mcsPortalTex = makeLogoBannerTexture(
      1280,
      560,
      (g, w, h) => {
        g.fillStyle = "rgba(232,235,237,0.88)";
        g.fillRect(0, 0, w, h);
        g.fillStyle = "rgba(255,255,255,0.22)";
        g.fillRect(0, 0, w, 6);
        g.fillRect(0, h - 6, w, 6);
      },
      [
        // Left: MCS technologies primary logo
        { url: "/assets/logos/mcs_technologies.png", cx: 300, cy: 280, maxW: 480, maxH: 130, alpha: 0.94 },
        // Right 3x3 subsidiary logo grid (exact Photo 10 order!)
        // Row 1: TechPack | PickPack | FreshPack
        { url: "/assets/logos/techpack.png", cx: 705, cy: 148, maxW: 155, maxH: 76, alpha: 0.92 },
        { url: "/assets/logos/pickpack.png", cx: 905, cy: 148, maxW: 155, maxH: 76, alpha: 0.92 },
        { url: "/assets/logos/freshpack.png", cx: 1105, cy: 148, maxW: 155, maxH: 76, alpha: 0.92 },
        // Row 2: eSchool | VERTICAL HARVEST | EM
        { url: "/assets/logos/eschool.png", cx: 705, cy: 280, maxW: 150, maxH: 72, alpha: 0.92 },
        { url: "/assets/logos/vertical_harvest.png", cx: 905, cy: 280, maxW: 155, maxH: 76, alpha: 0.92 },
        { url: "/assets/logos/em.png", cx: 1105, cy: 280, maxW: 120, maxH: 68, alpha: 0.92 },
        // Row 3: POWER iNTEL. | Artiors | PickPack WORLDWIDE
        { url: "/assets/logos/power_intel.png", cx: 705, cy: 412, maxW: 150, maxH: 76, alpha: 0.92 },
        { url: "/assets/logos/artiors.png", cx: 905, cy: 412, maxW: 105, maxH: 80, alpha: 0.92 },
        { url: "/assets/logos/pickpack.png", cx: 1105, cy: 412, maxW: 155, maxH: 76, alpha: 0.92 },
      ],
    );
    const mcsFrostMat = new THREE.MeshStandardMaterial({
      map: mcsPortalTex,
      transparent: true,
      opacity: 0.90,
      roughness: 0.48,
      metalness: 0.04,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const frostBand = new THREE.Mesh(new THREE.PlaneGeometry(portalW - 0.03, 1.00), mcsFrostMat);
    frostBand.position.set(lobX + 0.015, 1.44, portalMidZ);
    frostBand.rotation.y = Math.PI * 0.5;
    root.add(frostBand);

    // 1c. Center-left matte taupe-bronze architectural pier (v=113..124) w/ corner chrome trim, Face-ID scanner & white light switch
    const pierLen = Z(pillarV1) - Z(doorV1);
    const pierMidZ = (Z(doorV1) + Z(pillarV1)) * 0.5;
    addBox(root, lobX + 0.04, 0.02, pierMidZ, 0.28, recWallH - 0.02, pierLen, taupeBronzeMat);
    addBox(root, lobX + 0.04, 0.02, pierMidZ, 0.295, 0.085, pierLen + 0.01, blackPlinthMat, { cast: false });
    addBox(root, lobX + 0.184, 0.88, pierMidZ, 0.008, 0.012, pierLen, taupeSeamMat, { cast: false });
    // Slim full-height brushed stainless steel corner-guard strip on North-East pier edge
    addBox(root, lobX + 0.182, 0.085, Z(doorV1) + 0.008, 0.014, recWallH - 0.085, 0.014, f14Mat.chrome, { cast: false });
    colliders.push({ x: lobX + 0.04, z: pierMidZ, hw: 0.16, hd: pierLen * 0.5 });

    // Glowing blue Face-ID / Biometric access control terminal mounted cleanly beside the entrance doorway
    const faceIdZ = Z(doorV1 + 3.0);
    const faceIdTex = makeSignTexture(96, 160, (g, w, h) => {
      g.fillStyle = "#0b1a30"; g.fillRect(0, 0, w, h);
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, "#3ea2ff"); gr.addColorStop(1, "#1763cc");
      g.fillStyle = gr; g.fillRect(10, 18, w - 20, h - 46);
      g.strokeStyle = "rgba(255,255,255,0.85)"; g.lineWidth = 3;
      g.beginPath(); g.arc(w * 0.5, h * 0.44, 18, 0, Math.PI * 2); g.stroke();
      g.fillStyle = "#8ce0ff"; g.fillRect(24, h - 20, w - 48, 6);
    });
    const faceIdMat = new THREE.MeshStandardMaterial({ map: faceIdTex, emissiveMap: faceIdTex, emissive: "#4ab4ff", emissiveIntensity: 1.05, roughness: 0.18 });
    addBox(root, lobX + 0.19, 1.18, faceIdZ, 0.028, 0.165, 0.092, blackPlinthMat, { cast: false });
    addBox(root, lobX + 0.205, 1.192, faceIdZ, 0.008, 0.138, 0.072, faceIdMat, { cast: false });
    // Crisp matte-white square light switch mounted slightly left (South) of the Face-ID scanner
    const switchZ = Z(doorV1 + 7.6);
    addBox(root, lobX + 0.186, 1.21, switchZ, 0.016, 0.088, 0.088, f14Mat.whiteMat, { cast: false });
    addBox(root, lobX + 0.194, 1.225, switchZ, 0.006, 0.052, 0.048, new THREE.MeshStandardMaterial({ color: "#e6e4df", roughness: 0.45 }), { cast: false });

    // 1d. Built-In Illuminated Crimson-Red Trophy & Sculpture Vitrine (v=124..139.2, tucked seamlessly into SW corner!)
    const vitLen = Z(vitrineV1) - Z(pillarV1);
    const vitMidZ = (Z(pillarV1) + Z(vitrineV1)) * 0.5;
    const vitX = lobX - 0.04;
    const vitD = 0.34;
    // Red cabinet surround, interior glowing back panel & lower twin crimson-red doors
    addBox(root, vitX - 0.14, 0.02, vitMidZ, 0.06, recWallH - 0.02, vitLen, vitrineBackMat);
    addBox(root, vitX, 0.02, Z(pillarV1) + 0.025, vitD, recWallH - 0.02, 0.05, vitrineRedMat);
    addBox(root, vitX, 0.02, Z(vitrineV1) - 0.025, vitD, recWallH - 0.02, 0.05, vitrineRedMat);
    addBox(root, vitX, 2.74, vitMidZ, vitD, recWallH - 2.74, vitLen, vitrineRedMat);
    // Lower double crimson-red base cabinet doors (y=0.02..0.78) + center vertical groove + black pulls
    addBox(root, vitX + 0.02, 0.02, vitMidZ, vitD - 0.02, 0.76, vitLen - 0.06, vitrineRedMat);
    addBox(root, vitX + vitD * 0.5 + 0.014, 0.04, vitMidZ, 0.008, 0.72, 0.012, blackPlinthMat, { cast: false });
    addBox(root, vitX + vitD * 0.5 + 0.020, 0.52, vitMidZ - 0.045, 0.012, 0.14, 0.012, blackPlinthMat, { cast: false });
    addBox(root, vitX + vitD * 0.5 + 0.020, 0.52, vitMidZ + 0.045, 0.012, 0.14, 0.012, blackPlinthMat, { cast: false });
    // Upper illuminated 2x4 glass vitrine shelves + warm golden under-shelf LED light strips + dark-bronze door frame
    const shelfYs = [0.78, 1.24, 1.72, 2.22, 2.72];
    for (let s = 0; s < shelfYs.length; s++) {
      const sy = shelfYs[s];
      addBox(root, vitX + 0.01, sy, vitMidZ, vitD - 0.04, 0.024, vitLen - 0.08, blackPlinthMat, { cast: false });
      if (s > 0) {
        // Warm golden LED light strip tucked under each shelf casting gallery glow over trophies
        addBox(root, vitX + 0.02, sy - 0.014, vitMidZ, 0.04, 0.012, vitLen - 0.14, f14Mat.warmLed, { cast: false });
      }
    }
    // Center dark-bronze vertical divider + perimeter glass showcase doors + tiny gold hinge plates
    addBox(root, vitX + vitD * 0.5 - 0.01, 0.78, vitMidZ, 0.026, 1.96, 0.026, blackPlinthMat, { cast: false });
    addBox(root, vitX + vitD * 0.5 - 0.01, 0.78, Z(pillarV1) + 0.045, 0.026, 1.96, 0.026, blackPlinthMat, { cast: false });
    addBox(root, vitX + vitD * 0.5 - 0.01, 0.78, Z(vitrineV1) - 0.045, 0.026, 1.96, 0.026, blackPlinthMat, { cast: false });
    addBox(root, vitX + vitD * 0.5 - 0.01, 0.78, vitMidZ, 0.014, 1.94, vitLen - 0.10, vitrineGlassMat, { cast: false });
    for (const hy of [1.02, 1.88, 2.52]) {
      addBox(root, vitX + vitD * 0.5 + 0.004, hy, Z(vitrineV1) - 0.06, 0.014, 0.045, 0.022, f14Mat.goldMetal, { cast: false });
      addBox(root, vitX + vitD * 0.5 + 0.004, hy, Z(pillarV1) + 0.06, 0.014, 0.045, 0.022, f14Mat.goldMetal, { cast: false });
    }

    // 3D Sculpted Art Trophies & Figurines inside the 8 illuminated red compartments (matching both photos!)
    const silverMetalMat = new THREE.MeshStandardMaterial({ color: "#d8dce0", roughness: 0.18, metalness: 0.90 });
    const coralBustMat = new THREE.MeshStandardMaterial({ color: "#e8505b", roughness: 0.42, metalness: 0.06 });
    const magentaSculptMat = new THREE.MeshStandardMaterial({ color: "#d63b88", roughness: 0.38, metalness: 0.14 });
    const bronzeSculptMat = new THREE.MeshStandardMaterial({ color: "#6e5638", roughness: 0.34, metalness: 0.76 });
    const emeraldBullMat = new THREE.MeshStandardMaterial({ color: "#3d7a47", roughness: 0.32, metalness: 0.45 });
    const colNorthZ = vitMidZ - vitLen * 0.23;
    const colSouthZ = vitMidZ + vitLen * 0.23;
    const figX = vitX + 0.01;
    // Tier 1 (y=0.805): Silver/gold galloping horse (South) + green/bronze bull sculpture (North)
    addBox(root, figX, 0.805, colSouthZ, 0.10, 0.025, 0.26, blackPlinthMat, { cast: false });
    addBox(root, figX, 0.88, colSouthZ, 0.065, 0.085, 0.19, silverMetalMat, { cast: false });
    addBox(root, figX, 0.94, colSouthZ - 0.08, 0.045, 0.08, 0.055, f14Mat.goldMetal, { rotX: 0.35, cast: false });
    addBox(root, figX, 0.805, colNorthZ, 0.10, 0.025, 0.24, blackPlinthMat, { cast: false });
    addBox(root, figX, 0.89, colNorthZ, 0.07, 0.095, 0.18, emeraldBullMat, { cast: false });
    // Tier 2 (y=1.265): Ornate golden antique table clock (South) + coral-red classical bust (North)
    addBox(root, figX, 1.265, colSouthZ, 0.10, 0.24, 0.15, f14Mat.goldMetal, { cast: false });
    const clockFace = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.016, 12), f14Mat.whiteMat);
    clockFace.rotation.z = Math.PI * 0.5;
    clockFace.position.set(figX + 0.05, 1.40, colSouthZ);
    root.add(clockFace);
    const coralBase = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.11, 10), coralBustMat);
    coralBase.position.set(figX, 1.32, colNorthZ);
    root.add(coralBase);
    const coralHead = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), coralBustMat);
    coralHead.scale.set(0.9, 1.25, 0.9);
    coralHead.position.set(figX, 1.45, colNorthZ);
    root.add(coralHead);
    // Tier 3 (y=1.745): Vibrant magenta faceted sculpture (South) + dark bronze bust (North)
    const magSculpt = new THREE.Mesh(new THREE.DodecahedronGeometry(0.095, 0), magentaSculptMat);
    magSculpt.scale.set(0.85, 1.05, 1.2);
    magSculpt.position.set(figX, 1.86, colSouthZ);
    root.add(magSculpt);
    const brzBust = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.19, 10), bronzeSculptMat);
    brzBust.position.set(figX, 1.84, colNorthZ);
    root.add(brzBust);
    // Tier 4 (y=2.245): Golden-bronze walking horse figurine (North) + ceremonial golden cups (South)
    addBox(root, figX, 2.245, colNorthZ, 0.09, 0.025, 0.24, blackPlinthMat, { cast: false });
    addBox(root, figX, 2.34, colNorthZ, 0.065, 0.11, 0.20, bronzeSculptMat, { cast: false });
    for (const czT of [-0.09, 0.09]) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.025, 0.14, 10), f14Mat.goldMetal);
      cup.position.set(figX, 2.315, colSouthZ + czT);
      root.add(cup);
    }
    colliders.push({ x: vitX, z: vitMidZ, hw: 0.22, hd: vitLen * 0.5 });

    // 1e. OFFICE-SIDE RECEPTION ENTRANCE MONOLITH, AWARDS CREDENZA, PENNANT FLAGS, TROPHIES & WATER PACK (Photos 1 & 2!)
    {
      const officeTaupeMat = new THREE.MeshStandardMaterial({ color: "#76624e", roughness: 0.60, metalness: 0.05 });
      const officeSeamMat = new THREE.MeshStandardMaterial({ color: "#3b3025", roughness: 0.74 });
      const credBodyMat = new THREE.MeshStandardMaterial({ color: "#beb7aa", roughness: 0.52, metalness: 0.04 });
      const credTopMat = new THREE.MeshStandardMaterial({ color: "#cfd1d0", roughness: 0.42, metalness: 0.06 });
      const monoStartZ = Z(doorV1);
      const monoEndZ = Z(140.4);
      const monoLen = monoEndZ - monoStartZ;
      const monoMidZ = (monoStartZ + monoEndZ) * 0.5;
      const westFaceX = lobX - 0.36;

      // Solid matte warm taupe-brown monolith cleanly encasing structural column [311,123] & back of red vitrine
      addBox(root, lobX - 0.275, 0.02, monoMidZ, 0.175, recWallH - 0.02, monoLen, officeTaupeMat);
      // Airtight taupe-brown bridge behind pier (v=113..124) so zero gaps show from any angle
      addBox(root, lobX - 0.145, 0.02, pierMidZ, 0.10, recWallH - 0.02, pierLen, officeTaupeMat);
      // Matte warm taupe-brown North return panel wrapping back to the frosted glass door frame (v=113)
      addBox(root, lobX - 0.18, 0.02, monoStartZ + 0.02, 0.36, recWallH - 0.02, 0.04, officeTaupeMat);
      // Recessed dark charcoal baseboard plinth along West & North return faces
      addBox(root, westFaceX - 0.006, 0.02, monoMidZ, 0.014, 0.085, monoLen + 0.01, blackPlinthMat, { cast: false });
      addBox(root, lobX - 0.18, 0.02, monoStartZ - 0.004, 0.36, 0.085, 0.014, blackPlinthMat, { cast: false });
      // Crisp hairline architectural panel seams (center vertical + y=0.88m horizontal)
      addBox(root, westFaceX - 0.005, 0.085, monoMidZ, 0.006, recWallH - 0.085, 0.010, officeSeamMat, { cast: false });
      addBox(root, westFaceX - 0.005, 0.88, monoMidZ, 0.006, 0.010, monoLen, officeSeamMat, { cast: false });
      // Full-height brushed chrome/stainless vertical L-channel corner trims on BOTH vertical edges (Photos 1 & 2!)
      addBox(root, westFaceX - 0.006, 0.085, monoStartZ + 0.008, 0.018, recWallH - 0.085, 0.018, f14Mat.chrome, { cast: false });
      addBox(root, westFaceX - 0.006, 0.085, monoEndZ - 0.008, 0.018, recWallH - 0.085, 0.018, f14Mat.chrome, { cast: false });
      // Crisp matte-white square light switch (left of center, y=1.24m) & lower-right wall power outlet (y=0.26m)
      addBox(root, westFaceX - 0.009, 1.24, Z(121.6), 0.014, 0.086, 0.086, f14Mat.whiteMat, { cast: false });
      addBox(root, westFaceX - 0.009, 0.26, Z(136.8), 0.014, 0.084, 0.084, f14Mat.whiteMat, { cast: false });

      // 3-Door Light-Greige Awards Credenza flush against the taupe-brown wall (facing West -X)
      const awZ = Z(128.0);
      const awW = 1.40;
      const awD = 0.48;
      const awX = westFaceX - awD * 0.5 - 0.01;
      const awG = new THREE.Group();
      awG.position.set(awX, 0.02, awZ);
      // Recessed dark toe-kick, clean 3-door greige cabinet body & slightly overhanging light stone-grey top
      addBox(awG, 0.02, 0.0, 0, awD - 0.05, 0.06, awW - 0.04, f14Mat.darkCharcoal, { cast: false });
      addBox(awG, 0, 0.06, 0, awD, 0.78, awW, credBodyMat);
      addBox(awG, -0.005, 0.84, 0, awD + 0.025, 0.032, awW + 0.025, credTopMat);
      // 3 equal door divisions, top-edge black finger pulls & tiny silver keyholes on West (-X) face
      const dW = awW / 3;
      for (let d = 1; d < 3; d++) {
        addBox(awG, -awD * 0.5 - 0.004, 0.065, -awW * 0.5 + d * dW, 0.006, 0.77, 0.008, officeSeamMat, { cast: false });
      }
      for (let d = 0; d < 3; d++) {
        const dz = -awW * 0.5 + (d + 0.5) * dW;
        addBox(awG, -awD * 0.5 - 0.008, 0.805, dz, 0.014, 0.014, dW * 0.44, blackPlinthMat, { cast: false });
        addBox(awG, -awD * 0.5 - 0.006, 0.775, dz + dW * 0.34, 0.008, 0.016, 0.016, f14Mat.chrome, { cast: false });
      }

      // 6 Miniature White Subsidiary Tabletop Pennant Flags on Slim Chrome Poles arranged in a gentle arc (Photos 1 & 2!)
      const flagDefs = [
        { z: -0.52, x: +0.06, rotY: 0.38, label: "EM+", accent: "#39404a" },
        { z: -0.35, x: +0.10, rotY: 0.20, label: "PickPack", accent: "#2d6cc0" },
        { z: -0.18, x: +0.13, rotY: 0.08, label: "FreshPack", accent: "#3f8d58" },
        { z: +0.18, x: +0.13, rotY: -0.08, label: "eSchool", accent: "#d98628" },
        { z: +0.35, x: +0.10, rotY: -0.20, label: "TechPack", accent: "#2655a4" },
        { z: +0.52, x: +0.06, rotY: -0.38, label: "POWER INTEL", accent: "#1f5a9e" },
      ];
      for (const fl of flagDefs) {
        const fG = new THREE.Group();
        fG.position.set(fl.x, 0.872, fl.z);
        fG.rotation.y = fl.rotY;
        const baseD = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.008, 12), f14Mat.chrome);
        baseD.position.y = 0.004;
        fG.add(baseD);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.34, 6), f14Mat.chrome);
        pole.position.y = 0.17;
        fG.add(pole);
        const fTex = makeSignTexture(128, 96, (g, w, h) => {
          g.fillStyle = "#f4f3ef"; g.fillRect(0, 0, w, h);
          g.fillStyle = fl.accent; g.fillRect(10, 38, 16, 16);
          g.fillStyle = "#2b3038"; g.font = "700 18px sans-serif"; g.textAlign = "left"; g.textBaseline = "middle";
          g.fillText(fl.label, 32, 47);
        });
        const flagMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(0.115, 0.145),
          new THREE.MeshStandardMaterial({ map: fTex, roughness: 0.65, side: THREE.DoubleSide }),
        );
        flagMesh.rotation.y = Math.PI * 0.5;
        flagMesh.rotation.z = -0.18;
        flagMesh.position.set(-0.02, 0.255, -0.045);
        fG.add(flagMesh);
        awG.add(fG);
      }

      // Central Black "Bloomberg TV MONGOLIA · CATALYST 2024" Pedestal + Sculpted Glinting Silver Bull Trophy!
      const bloomTex = makeSignTexture(192, 256, (g, w, h) => {
        g.fillStyle = "#111216"; g.fillRect(0, 0, w, h);
        // Subtle golden floral motif across upper edge
        g.fillStyle = "rgba(196,156,76,0.34)";
        for (let i = 0; i < 18; i++) {
          g.beginPath(); g.arc(20 + (i * 31) % (w - 40), 18 + (i * 17) % 44, 8, 0, Math.PI * 2); g.fill();
        }
        g.fillStyle = "#e6c373"; g.font = "700 22px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
        g.fillText("Bloomberg", w * 0.5, 118);
        g.fillStyle = "#c8cfd8"; g.font = "600 12px sans-serif";
        g.fillText("TV MONGOLIA", w * 0.5, 140);
        g.fillStyle = "#e6c373"; g.font = "700 16px sans-serif";
        g.fillText("CATALYST", w * 0.5, 168);
        g.fillText("2024", w * 0.5, 190);
      });
      addBox(awG, +0.04, 0.872, 0.0, 0.15, 0.29, 0.21, blackPlinthMat);
      addSignPlane(awG, 0.19, 0.27, bloomTex, -0.038, 1.017, 0.0, -Math.PI * 0.5, false);
      // Glinting metallic silver bull sculpture atop the Bloomberg Catalyst pedestal
      const bullG = new THREE.Group();
      bullG.position.set(+0.04, 1.162, 0.0);
      const bullBody = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.072, 0.145), silverMetalMat);
      bullBody.position.set(0, 0.068, 0);
      bullG.add(bullBody);
      const bullHead = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.062, 0.058), silverMetalMat);
      bullHead.position.set(-0.01, 0.088, -0.082);
      bullHead.rotation.x = 0.28;
      bullG.add(bullHead);
      for (const s of [-1, 1]) {
        const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.008, 0.042, 6), silverMetalMat);
        horn.position.set(s * 0.032, 0.118, -0.095);
        horn.rotation.z = s * -0.65;
        bullG.add(horn);
        for (const lz of [-0.048, 0.048]) {
          const bLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.007, 0.055, 6), silverMetalMat);
          bLeg.position.set(s * 0.022, 0.028, lz);
          bullG.add(bLeg);
        }
      }
      awG.add(bullG);

      // 5 Flanking Crystal, Glass & Gold Trophies in front of the flags (Photos 1 & 2!)
      const blueCrystalMat = new THREE.MeshPhysicalMaterial({ color: "#1d6fe6", transparent: true, opacity: 0.78, roughness: 0.08, metalness: 0.12 });
      const aquaCrystalMat = new THREE.MeshPhysicalMaterial({ color: "#28b4cc", transparent: true, opacity: 0.76, roughness: 0.10, metalness: 0.08 });
      const amberCrystalMat = new THREE.MeshPhysicalMaterial({ color: "#d96b38", transparent: true, opacity: 0.80, roughness: 0.14, metalness: 0.10 });
      const clearCrystalMat = new THREE.MeshPhysicalMaterial({ color: "#e6eef2", transparent: true, opacity: 0.62, roughness: 0.06, metalness: 0.18 });
      // (1) Tall faceted cobalt-blue flame trophy (far left)
      addBox(awG, -0.10, 0.872, -0.44, 0.065, 0.028, 0.065, blackPlinthMat, { cast: false });
      const blueFlame = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.21, 5), blueCrystalMat);
      blueFlame.position.set(-0.10, 1.005, -0.44);
      awG.add(blueFlame);
      // (2) Round turquoise crystal disc award (front-left)
      addBox(awG, -0.13, 0.872, -0.26, 0.045, 0.020, 0.09, clearCrystalMat, { cast: false });
      const aquaDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.016, 18), aquaCrystalMat);
      aquaDisc.rotation.z = Math.PI * 0.5;
      aquaDisc.position.set(-0.13, 0.952, -0.26);
      awG.add(aquaDisc);
      // (3) Warm amber sculptural glass flame (mid-left)
      addBox(awG, -0.04, 0.872, -0.24, 0.055, 0.042, 0.06, blackPlinthMat, { cast: false });
      const ambFlame = new THREE.Mesh(new THREE.DodecahedronGeometry(0.048, 0), amberCrystalMat);
      ambFlame.scale.set(0.65, 1.45, 0.95);
      ambFlame.position.set(-0.04, 0.975, -0.24);
      awG.add(ambFlame);
      // (4) Angled black-and-gold rectangular wooden/brass plaque stand (front center-right)
      addBox(awG, -0.10, 0.872, +0.08, 0.13, 0.018, 0.18, blackPlinthMat, { cast: false });
      const goldPlaque = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.145, 0.155), f14Mat.goldMetal);
      goldPlaque.position.set(-0.08, 0.952, +0.08);
      goldPlaque.rotation.z = -0.32;
      awG.add(goldPlaque);
      // (5) Circular clear crystal disc award + tall twisted clear crystal tower (right)
      addBox(awG, -0.12, 0.872, +0.32, 0.055, 0.026, 0.10, blackPlinthMat, { cast: false });
      const clrDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.014, 18), clearCrystalMat);
      clrDisc.rotation.z = Math.PI * 0.5;
      clrDisc.position.set(-0.12, 0.955, +0.32);
      awG.add(clrDisc);
      addBox(awG, -0.09, 0.872, +0.47, 0.068, 0.032, 0.068, blackPlinthMat, { cast: false });
      const clrTower = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.034, 0.22, 6), clearCrystalMat);
      clrTower.position.set(-0.09, 1.01, +0.47);
      awG.add(clrTower);
      root.add(awG);

      // Shrink-Wrapped 12-Pack of Bottled Water sitting on carpet directly North (left) of credenza (Photo 1!)
      const wpG = new THREE.Group();
      wpG.position.set(westFaceX - 0.24, 0.02, Z(117.2));
      const botClearMat = new THREE.MeshPhysicalMaterial({ color: "#dcecf2", transparent: true, opacity: 0.72, roughness: 0.12 });
      const capAquaMat = new THREE.MeshStandardMaterial({ color: "#4ac2d6", roughness: 0.42 });
      const labelAquaMat = new THREE.MeshStandardMaterial({ color: "#34a6ba", roughness: 0.52 });
      for (let ix = 0; ix < 3; ix++) {
        for (let iz = 0; iz < 4; iz++) {
          const bx = (ix - 1) * 0.072;
          const bz = (iz - 1.5) * 0.072;
          const body = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.033, 0.21, 8), botClearMat);
          body.position.set(bx, 0.105, bz);
          wpG.add(body);
          const lbl = new THREE.Mesh(new THREE.CylinderGeometry(0.0335, 0.0335, 0.055, 8), labelAquaMat);
          lbl.position.set(bx, 0.088, bz);
          wpG.add(lbl);
          const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.015, 0.024, 8), capAquaMat);
          cap.position.set(bx, 0.222, bz);
          wpG.add(cap);
        }
      }
      addBox(wpG, 0, 0.01, 0, 0.23, 0.22, 0.30, new THREE.MeshPhysicalMaterial({ color: "#ffffff", transparent: true, opacity: 0.18, roughness: 0.08, depthWrite: false }), { cast: false });
      root.add(wpG);

      colliders.push({ x: lobX - 0.26, z: monoMidZ, hw: 0.16, hd: monoLen * 0.5 });
      colliders.push({ x: awX, z: awZ, hw: awD * 0.52, hd: awW * 0.52 });
    }

    // 2. WARM CHAMPAGNE-BEIGE RECEPTION BACK WALL & BUILT-IN PRINT/COPY/STORAGE ALCOVE ((311,140) -> (362,156)) — Photo 3!
    addWallSeg(root, X(311), Z(140), X(362), Z(156), recWallH, 0.20, champagneWallMat, { colliders });
    {
      const bx0 = X(311); const bz0 = Z(140);
      const bx1 = X(362); const bz1 = Z(156);
      const bLen = Math.hypot(bx1 - bx0, bz1 - bz0);
      const backRotY = -Math.atan2(bz1 - bz0, bx1 - bx0);
      const backTrimG = new THREE.Group();
      backTrimG.position.set((bx0 + bx1) * 0.5, 0, (bz0 + bz1) * 0.5);
      backTrimG.rotation.y = backRotY;
      // Lobby-facing NNE architectural seams (-Z local)
      addBox(backTrimG, 0, 0.02, -0.104, bLen, 0.085, 0.014, blackPlinthMat, { cast: false });
      addBox(backTrimG, 0, 0.88, -0.106, bLen, 0.012, 0.008, taupeSeamMat, { cast: false });
      for (const sx of [-bLen * 0.25, 0, bLen * 0.25]) {
        addBox(backTrimG, sx, 0.085, -0.106, 0.012, recWallH - 0.085, 0.008, taupeSeamMat, { cast: false });
      }

      // ── SSW-FACING (+Z local) BUILT-IN PRINT / COPY / STORAGE ALCOVE (EXACT Photo 3!) ──
      const alcTaupeMat = new THREE.MeshStandardMaterial({ color: "#685441", roughness: 0.62 });
      const alcCabMat = new THREE.MeshStandardMaterial({ color: "#c8c2b6", roughness: 0.52, metalness: 0.03 });
      const alcCounterMat = new THREE.MeshStandardMaterial({ color: "#d0c8b8", roughness: 0.44 });
      const alcSeamMat = new THREE.MeshStandardMaterial({ color: "#524d46", roughness: 0.74 });
      const alcBlueFrameMat = new THREE.MeshStandardMaterial({ color: "#1d4ca8", roughness: 0.46, metalness: 0.08 });
      const alcCubbyDarkMat = new THREE.MeshStandardMaterial({ color: "#0b1120", roughness: 0.88 });
      const alcGlassBackMat = new THREE.MeshPhysicalMaterial({ color: "#c2cbc7", roughness: 0.14, metalness: 0.14, clearcoat: 0.65 });
      const alcEndGlassMat = new THREE.MeshPhysicalMaterial({ color: "#adb3ad", roughness: 0.12, metalness: 0.18, clearcoat: 0.72 });

      const cabX0 = -bLen * 0.5 + 0.14; // West end flush against taupe return cheek
      const cabX1 = +bLen * 0.5 - 0.18; // East end flush against perpendicular taupe return wall
      const fullCabW = cabX1 - cabX0;
      const fullCabMidX = (cabX0 + cabX1) * 0.5;

      // Left taupe-brown corner cheek bridging cleanly from Awards wall corner + top bulkhead soffit above upper cabinets
      addBox(backTrimG, -bLen * 0.5 + 0.05, 0.02, 0.34, 0.18, recWallH - 0.02, 0.68, alcTaupeMat);
      addBox(backTrimG, fullCabMidX, 2.68, 0.28, fullCabW, recWallH - 2.68, 0.38, alcTaupeMat);

      // 1. 6-Door Matte Cream-Greige Upper Cabinets (y=1.88..2.68m, spanning full alcove width over counter & copier!)
      addBox(backTrimG, fullCabMidX, 1.88, 0.28, fullCabW, 0.80, 0.36, alcCabMat);
      const upDoorW = fullCabW / 6;
      for (let i = 1; i < 6; i++) {
        addBox(backTrimG, cabX0 + i * upDoorW, 1.885, 0.463, 0.008, 0.79, 0.006, alcSeamMat, { cast: false });
      }

      // 2. Continuous Royal-Blue Framed 6-Bay Open Dark Cubby Row (y=1.62..1.88m)
      addBox(backTrimG, fullCabMidX, 1.62, 0.28, fullCabW, 0.026, 0.36, alcBlueFrameMat);
      addBox(backTrimG, fullCabMidX, 1.854, 0.28, fullCabW, 0.026, 0.36, alcBlueFrameMat);
      addBox(backTrimG, fullCabMidX, 1.646, 0.14, fullCabW, 0.208, 0.06, alcCubbyDarkMat, { cast: false });
      for (let i = 0; i <= 6; i++) {
        const dx = cabX0 + i * upDoorW;
        addBox(backTrimG, dx, 1.646, 0.28, 0.026, 0.208, 0.36, alcBlueFrameMat, { cast: false });
      }

      // 3. Glossy Pale Frosted-Glass Backsplash (y=0.87..1.62m) + pinned "MCST Birthdays 2026" wall calendar
      addBox(backTrimG, fullCabMidX, 0.87, 0.112, fullCabW, 0.75, 0.018, alcGlassBackMat, { cast: false });
      for (const gx of [-0.75, 0.35]) {
        addBox(backTrimG, gx, 0.87, 0.123, 0.006, 0.75, 0.004, alcSeamMat, { cast: false });
      }
      const calTex = makeSignTexture(192, 256, (g, w, h) => {
        g.fillStyle = "#f4f6f7"; g.fillRect(0, 0, w, h);
        g.fillStyle = "#394452"; g.font = "700 16px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
        g.fillText("MCST Birthdays 2026", w * 0.5, 24);
        g.fillStyle = "#98a4b2";
        for (let r = 0; r < 4; r++) {
          for (let c = 0; c < 3; c++) {
            g.fillRect(16 + c * 56, 48 + r * 48, 44, 34);
          }
        }
      });
      addSignPlane(backTrimG, 0.26, 0.36, calTex, cabX0 + 0.66, 1.28, 0.126, 0, false);

      // 4. 6-Door Matte Cream-Greige Lower Base Cabinets (left ~2.76m of alcove) + counter props (blue folders & green canister!)
      const lowCabW = fullCabW - 0.84;
      const lowCabMidX = cabX0 + lowCabW * 0.5;
      addBox(backTrimG, lowCabMidX, 0.02, 0.34, lowCabW - 0.04, 0.06, 0.48, blackPlinthMat, { cast: false });
      addBox(backTrimG, lowCabMidX, 0.08, 0.37, lowCabW, 0.76, 0.54, alcCabMat);
      addBox(backTrimG, lowCabMidX, 0.84, 0.38, lowCabW + 0.02, 0.032, 0.56, alcCounterMat);
      const lowDoorW = lowCabW / 6;
      for (let i = 1; i < 6; i++) {
        addBox(backTrimG, cabX0 + i * lowDoorW, 0.085, 0.643, 0.008, 0.75, 0.006, alcSeamMat, { cast: false });
      }
      for (let i = 0; i < 6; i++) {
        const dx = cabX0 + (i + 0.5) * lowDoorW;
        addBox(backTrimG, dx, 0.805, 0.648, lowDoorW * 0.46, 0.012, 0.014, blackPlinthMat, { cast: false });
        addBox(backTrimG, dx - lowDoorW * 0.32, 0.775, 0.645, 0.014, 0.014, 0.006, f14Mat.chrome, { cast: false });
      }
      // Bright-blue presentation folders & dark binder on left counter + decorative green/gold canister near right counter (Photo 3!)
      addBox(backTrimG, cabX0 + 0.56, 0.872, 0.42, 0.46, 0.022, 0.30, new THREE.MeshStandardMaterial({ color: "#1c78c8", roughness: 0.42 }), { rotY: 0.08, cast: false });
      addBox(backTrimG, cabX0 + 0.24, 0.872, 0.44, 0.32, 0.028, 0.26, new THREE.MeshStandardMaterial({ color: "#5e3628", roughness: 0.58 }), { rotY: -0.05, cast: false });
      const canTex = makeSignTexture(128, 128, (g, w, h) => {
        const gr = g.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, "#c8aa58"); gr.addColorStop(0.55, "#428b52"); gr.addColorStop(1, "#266e38");
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
      });
      const canister = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.21, 14), new THREE.MeshStandardMaterial({ map: canTex, roughness: 0.45 }));
      canister.position.set(cabX0 + lowCabW - 0.54, 0.978, 0.29);
      canister.castShadow = true;
      backTrimG.add(canister);

      // 5. Low Matching Copier Plinth + Detailed Freestanding White/Black Commercial Office Copier on East End (Photo 3!)
      const copX = cabX0 + lowCabW + 0.42;
      addBox(backTrimG, copX, 0.02, 0.42, 0.78, 0.05, 0.58, blackPlinthMat, { cast: false });
      addBox(backTrimG, copX, 0.07, 0.43, 0.80, 0.29, 0.64, alcCabMat);
      addBox(backTrimG, copX, 0.36, 0.43, 0.81, 0.022, 0.65, alcCounterMat, { cast: false });
      // Commercial Multifunction Copier (white paper trays, dark recessed output bay, white ADF scanner lid & angled touchscreen)
      const copWhiteMat = new THREE.MeshStandardMaterial({ color: "#eaecf0", roughness: 0.38, metalness: 0.06 });
      addBox(backTrimG, copX, 0.382, 0.42, 0.58, 0.46, 0.54, copWhiteMat);
      for (const ty of [0.51, 0.65, 0.78]) {
        addBox(backTrimG, copX, ty, 0.692, 0.54, 0.008, 0.006, alcSeamMat, { cast: false });
      }
      // Dark recessed paper-output cavity + white upper scanner/ADF deck
      addBox(backTrimG, copX, 0.842, 0.36, 0.56, 0.20, 0.40, blackPlinthMat);
      addBox(backTrimG, copX - 0.24, 0.842, 0.42, 0.09, 0.20, 0.54, copWhiteMat);
      addBox(backTrimG, copX + 0.24, 0.842, 0.42, 0.09, 0.20, 0.54, blackPlinthMat);
      addBox(backTrimG, copX, 1.042, 0.42, 0.58, 0.16, 0.54, copWhiteMat);
      addBox(backTrimG, copX - 0.04, 1.202, 0.38, 0.46, 0.09, 0.44, copWhiteMat);
      // Angled black touchscreen operator panel on front-right corner
      addBox(backTrimG, copX + 0.22, 1.14, 0.72, 0.22, 0.12, 0.025, blackPlinthMat, { rotX: -0.55, cast: false });
      addBox(backTrimG, copX + 0.22, 1.148, 0.732, 0.18, 0.085, 0.008, f14Mat.screenGlow, { rotX: -0.55, cast: false });

      // 6. Perpendicular Matte Taupe-Brown Return Wall on East End w/ Glossy Grey Glass Band & Glowing Blue Room Tablet (Photo 3!)
      const retX = cabX1 + 0.07;
      const retD = 1.20;
      const retMidZ = 0.10 + retD * 0.5;
      addBox(backTrimG, retX, 0.02, retMidZ, 0.14, 0.085, retD, blackPlinthMat, { cast: false });
      addBox(backTrimG, retX, 0.105, retMidZ, 0.14, 0.78, retD, alcTaupeMat);
      addBox(backTrimG, retX, 0.885, retMidZ, 0.14, 0.78, retD, alcEndGlassMat);
      addBox(backTrimG, retX, 1.665, retMidZ, 0.14, recWallH - 1.665, retD, alcTaupeMat);
      // Glowing blue digital touchscreen room-booking tablet mounted on WNW (-X) face near corridor edge + white switch below
      const tabTex = makeSignTexture(160, 100, (g, w, h) => {
        g.fillStyle = "#091b42"; g.fillRect(0, 0, w, h);
        const gr = g.createLinearGradient(0, 0, w, h);
        gr.addColorStop(0, "#1c6bff"); gr.addColorStop(1, "#0d3ca8");
        g.fillStyle = gr; g.fillRect(8, 8, w - 16, h - 16);
        g.fillStyle = "#b8dcff"; g.fillRect(18, 22, 54, 14);
        g.fillStyle = "rgba(255,255,255,0.65)";
        g.fillRect(18, 44, 96, 8);
        g.fillRect(18, 58, 76, 8);
        g.fillStyle = "#4ef0ff"; g.beginPath(); g.arc(w - 28, h * 0.5, 14, 0, Math.PI * 2); g.fill();
      });
      const tabGlowMat = new THREE.MeshStandardMaterial({ map: tabTex, emissiveMap: tabTex, emissive: "#3b8cff", emissiveIntensity: 1.15, roughness: 0.18 });
      addBox(backTrimG, retX - 0.082, 1.34, 1.02, 0.024, 0.155, 0.24, blackPlinthMat, { cast: false });
      addBox(backTrimG, retX - 0.095, 1.352, 1.02, 0.008, 0.132, 0.215, tabGlowMat, { cast: false });
      addBox(backTrimG, retX - 0.078, 1.21, 1.02, 0.014, 0.082, 0.082, f14Mat.whiteMat, { cast: false });

      root.add(backTrimG);

      // 7. Walk-Mode Print Alcove Ceiling Details (strictly inside roofCapGroup!): 4-way white HVAC cassette, access hatch & 3 downlights
      const alcRoofG = new THREE.Group();
      alcRoofG.position.set((bx0 + bx1) * 0.5, 0, (bz0 + bz1) * 0.5);
      alcRoofG.rotation.y = backRotY;
      // 4-way white HVAC ceiling cassette
      addBox(alcRoofG, 0.25, WALL_H - 0.095, 1.35, 0.78, 0.036, 0.78, f14Mat.whiteMat, { cast: false });
      addBox(alcRoofG, 0.25, WALL_H - 0.102, 1.35, 0.44, 0.014, 0.44, f14Mat.greigeWall, { cast: false });
      for (const [lx, lz, lw, ld] of [
        [0, -0.30, 0.50, 0.05], [0, +0.30, 0.50, 0.05], [-0.30, 0, 0.05, 0.50], [+0.30, 0, 0.05, 0.50],
      ]) {
        addBox(alcRoofG, 0.25 + lx, WALL_H - 0.103, 1.35 + lz, lw, 0.012, ld, f14Mat.darkCharcoal, { cast: false });
      }
      // Square white ceiling access hatch next to HVAC cassette
      addBox(alcRoofG, 1.15, WALL_H - 0.088, 1.35, 0.48, 0.022, 0.48, f14Mat.whiteMat, { cast: false });
      addBox(alcRoofG, 1.15, WALL_H - 0.092, 1.35, 0.42, 0.012, 0.42, f14Mat.greigeWall, { cast: false });
      // Three recessed white LED downlights
      for (const [dx, dz] of [[-0.55, 1.15], [-0.15, 1.25], [0.85, 0.95]]) {
        const dl = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.018, 10), f14Mat.warmLed);
        dl.position.set(dx, WALL_H - 0.075, dz);
        alcRoofG.add(dl);
      }
      roofCapGroup.add(alcRoofG);

      // Tight colliders for Print Alcove base cabinets & copier plinth (leaving corridor wide open!)
      const cosR = Math.cos(backRotY);
      const sinR = Math.sin(backRotY);
      const toW = (lx, lz) => [
        (bx0 + bx1) * 0.5 + lx * cosR + lz * sinR,
        (bz0 + bz1) * 0.5 - lx * sinR + lz * cosR,
      ];
      for (const lx of [-1.25, -0.15, +0.95, +1.55]) {
        const [wx, wz] = toW(lx, 0.42);
        colliders.push({ x: wx, z: wz, hw: 0.42, hd: 0.34 });
      }
      const [rxW, rzW] = toW(retX, 0.72);
      colliders.push({ x: rxW, z: rzW, hw: 0.24, hd: 0.58 });
    }

    // 3. SLEEK MODERN RECEPTION DESK (Light Warm-Grey Desktop, Clear Glass End Legs, Angled Charcoal & Red Modesty Front, Dual Monitors, Pedestal & Portable Fin Radiator — Images 6 & 7!)
    const recDeskX = X(338.5);
    const recDeskZ = Z(129.5);
    {
      const recG = new THREE.Group();
      recG.position.set(recDeskX, 0.02, recDeskZ);
      recG.rotation.y = facadeRotY;

      const glassLegMat = new THREE.MeshPhysicalMaterial({
        color: "#d4dde0",
        transparent: true,
        opacity: 0.32,
        roughness: 0.08,
        metalness: 0.14,
        depthWrite: false,
      });
      const recPedMat = new THREE.MeshStandardMaterial({ color: "#787d84", roughness: 0.44, metalness: 0.20 });
      const deskH = 0.78;
      const deskW = 2.28;
      const deskD = 0.78;

      // Clear tempered glass vertical end-support panels on BOTH ends + brushed chrome floor shoes (Images 6 & 7!)
      for (const lx of [-deskW * 0.5 + 0.04, deskW * 0.5 - 0.04]) {
        addBox(recG, lx, 0.0, 0, 0.028, 0.022, deskD - 0.06, f14Mat.chrome, { cast: false });
        addBox(recG, lx, 0.022, 0, 0.020, deskH - 0.055, deskD - 0.06, glassLegMat, { cast: false });
      }
      // Sculpted dark charcoal-slate front modesty body (recessed slightly from glass side legs)
      addBox(recG, -0.06, 0.04, -0.10, deskW - 0.42, deskH - 0.08, 0.46, deskCharcoalMat);

      // Signature diagonal crimson-red inner angled wing panel visible through clear glass on East end (Image 6!)
      const triShape = new THREE.Shape();
      triShape.moveTo(-0.76, 0.00);
      triShape.lineTo(0.24, 0.00);
      triShape.lineTo(-0.22, 0.72);
      triShape.lineTo(-0.76, 0.72);
      triShape.closePath();
      const triGeo = new THREE.ExtrudeGeometry(triShape, { depth: 0.024, bevelEnabled: false });
      const triMesh = new THREE.Mesh(triGeo, deskRedAccentMat);
      triMesh.position.set(0.32, 0.04, -0.342);
      recG.add(triMesh);

      // Crisp overhanging light warm-grey matte laminate desktop + slim dark underside shadow reveal (Images 6 & 7!)
      addBox(recG, 0, deskH - 0.048, 0, deskW - 0.04, 0.018, deskD - 0.04, blackPlinthMat, { cast: false });
      addBox(recG, 0, deskH - 0.030, 0, deskW, 0.034, deskD, deskTopMat);

      // Matte-grey 3-drawer rolling pedestal tucked flush at far East (+X) end of Reception desk (Image 6 far right!)
      const rPedX = deskW * 0.5 - 0.24;
      addBox(recG, rPedX, 0.02, 0.14, 0.40, 0.56, 0.50, recPedMat);
      addBox(recG, rPedX, 0.58, 0.14, 0.405, 0.018, 0.505, deskTopMat, { cast: false });
      addBox(recG, rPedX + 0.12, 0.52, -0.114, 0.045, 0.020, 0.008, blackPlinthMat, { cast: false });

      // Dual wide matte-black ASUS monitors facing receptionist (backs visible to visitors in Images 6 & 7!)
      const asusBackTex = makeSignTexture(256, 128, (g, w, h) => {
        g.fillStyle = "#181a1f"; g.fillRect(0, 0, w, h);
        g.fillStyle = "#7a808a"; g.font = "700 22px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
        g.fillText("ASUS", w * 0.5, h * 0.42);
      });
      const screenLiveTex = makeSignTexture(256, 128, (g, w, h) => {
        g.fillStyle = "#18281c"; g.fillRect(0, 0, w, h);
        g.fillStyle = "#48b862"; g.fillRect(14, 16, 108, 92);
        g.fillStyle = "#d8e6dc"; g.fillRect(134, 16, 108, 92);
      });
      const screenLiveMat = new THREE.MeshStandardMaterial({ map: screenLiveTex, emissiveMap: screenLiveTex, emissive: "#88d89c", emissiveIntensity: 0.42, roughness: 0.24 });
      for (const [mx, myaw, isGreen] of [[+0.34, -0.06, false], [+0.78, -0.34, true]]) {
        const mG = new THREE.Group();
        mG.position.set(mx, deskH + 0.004, -0.06);
        mG.rotation.y = myaw;
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.115, 0.014, 14), blackPlinthMat);
        base.position.set(0, 0.007, 0.02);
        mG.add(base);
        addBox(mG, 0, 0.014, 0.02, 0.036, 0.125, 0.028, blackPlinthMat, { cast: false });
        addBox(mG, 0, 0.105, 0, 0.50, 0.31, 0.024, f14Mat.screenDark);
        addBox(mG, 0, 0.120, 0.014, 0.47, 0.275, 0.005, isGreen ? screenLiveMat : f14Mat.screenGlow, { cast: false });
        addSignPlane(mG, 0.42, 0.20, asusBackTex, 0, 0.265, -0.014, Math.PI, false);
        recG.add(mG);
      }
      // Brushed stainless insulated thermos mug & sleek black angled pen-stand on desktop (Images 6 & 7!)
      const thermos = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.19, 14), f14Mat.chrome);
      thermos.position.set(0.84, deskH + 0.098, 0.18);
      recG.add(thermos);
      addBox(recG, -0.02, deskH + 0.004, -0.04, 0.12, 0.018, 0.06, blackPlinthMat, { cast: false });
      const pen = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.14, 6), blackPlinthMat);
      pen.position.set(-0.04, deskH + 0.065, -0.04);
      pen.rotation.z = 0.52;
      recG.add(pen);

      // Two black-mesh & crimson-seat ergonomic office chairs behind Reception desk (Image 7!)
      addF14MeshRedChair(recG, +0.28, 0.72, Math.PI - 0.12);
      addF14MeshRedChair(recG, -0.46, 0.68, Math.PI + 0.18);

      // Cream/Off-White Wheeled Portable Oil-Filled Fin Radiator tucked against the taupe Reception back wall (far right of Image 7!)
      const radG = new THREE.Group();
      radG.position.set(-1.32, 0.0, 1.05);
      const radMat = new THREE.MeshStandardMaterial({ color: "#e5e0d4", roughness: 0.36, metalness: 0.14 });
      const radSeamMat = new THREE.MeshStandardMaterial({ color: "#9c9689", roughness: 0.56 });
      // 9 vertical oil-filled fins + end control panel + caster base
      for (let f = 0; f < 9; f++) {
        addBox(radG, -0.22 + f * 0.048, 0.06, 0, 0.032, 0.58, 0.145, radMat);
      }
      addBox(radG, 0.24, 0.06, 0, 0.065, 0.58, 0.15, radMat);
      addBox(radG, 0.24, 0.42, 0.078, 0.044, 0.14, 0.008, radSeamMat, { cast: false });
      for (const rx of [-0.18, 0.20]) {
        addBox(radG, rx, 0.02, 0, 0.035, 0.04, 0.22, blackPlinthMat, { cast: false });
      }
      recG.add(radG);

      root.add(recG);
    }
    colliders.push({ x: recDeskX, z: recDeskZ, hw: 1.20, hd: 0.48 });

    // 4. OVERSIZED SIGNATURE CRIMSON-RED & LIGHT-GREY OCTAGONAL FACETED ORIGAMI FELT PENDANT ON TWIN CORDS OVER RECEPTION DESK (Images 6 & 7!)
    {
      const pG = new THREE.Group();
      const pendY = 2.08;
      pG.position.set(recDeskX + 0.05, pendY, recDeskZ - 0.04);
      const feltRedMat = new THREE.MeshStandardMaterial({ color: "#982d33", roughness: 0.94, flatShading: true });
      const feltGreyMat = new THREE.MeshStandardMaterial({ color: "#8e9298", roughness: 0.95, side: THREE.DoubleSide });
      const feltSeamMat = new THREE.MeshStandardMaterial({ color: "#cfd2d6", roughness: 0.88 });

      // Twin suspension cords & ceiling canopies matching Image 7!
      const cordH = Math.max(0.25, WALL_H - pendY - 0.40);
      for (const cxC of [-0.22, 0.22]) {
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, cordH, 6), blackPlinthMat);
        cord.position.set(cxC, 0.40 + cordH * 0.5, 0);
        pG.add(cord);
        const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.036, 10), blackPlinthMat);
        canopy.position.set(cxC, WALL_H - pendY - 0.03, 0);
        pG.add(canopy);
      }

      // Oversized 8-sided sculpted crimson-red origami felt acoustic canopy
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.72, 0.36, 8), feltRedMat);
      crown.position.y = 0.24;
      crown.castShadow = true;
      pG.add(crown);
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.68, 0.12, 8), feltRedMat);
      skirt.position.y = 0.02;
      skirt.castShadow = true;
      pG.add(skirt);
      // 8 crisp white/pale-grey stitched felt piping ribs along every faceted corner
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.46, 0.026), feltSeamMat);
        rib.position.set(Math.cos(a) * 0.49, 0.23, Math.sin(a) * 0.49);
        rib.rotation.order = "YXZ";
        rib.rotation.set(0, -a, 0.78);
        pG.add(rib);
      }
      // Crisp matte light-grey acoustic felt underside liner (authentic Image 6 & 7 look!)
      const liner = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.63, 0.11, 8, 1, true), feltGreyMat);
      liner.position.y = 0.02;
      pG.add(liner);
      const underRing = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.67, 8), feltGreyMat);
      underRing.rotation.x = Math.PI * 0.5;
      underRing.position.y = -0.032;
      pG.add(underRing);
      const glowDisk = new THREE.Mesh(new THREE.CircleGeometry(0.24, 12), f14Mat.warmLed);
      glowDisk.rotation.x = Math.PI * 0.5;
      glowDisk.position.y = 0.04;
      pG.add(glowDisk);
      root.add(pG);
    }

    // 5. RECESSED CEILING DOWNLIGHTS, DIRECTIONAL WALL SPOTLIGHTS, CEILING ACCESS HATCH & SMOKE DETECTOR (inside roofCapGroup!)
    for (const [lu, lv] of [[324, 84], [344, 84], [362, 84], [326, 110], [346, 110], [328, 134], [348, 138]]) {
      const dl = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 10), f14Mat.warmLed);
      dl.position.set(X(lu), WALL_H - 0.07, Z(lv));
      roofCapGroup.add(dl);
    }
    // 2 directional white spotlights washing the bronze-taupe Reception back wall (Image 7!)
    for (const su of [328, 344]) {
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.09, 10), f14Mat.whiteMat);
      sp.position.set(X(su), WALL_H - 0.09, Z(140));
      sp.rotation.x = 0.36;
      roofCapGroup.add(sp);
    }
    // Square ceiling access panel & smoke detector dome right above Reception seating area (Images 6 & 7!)
    addBox(roofCapGroup, X(364), WALL_H - 0.065, Z(126), 0.56, 0.018, 0.56, f14Mat.whiteMat, { cast: false });
    const recSmoke = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.078, 0.042, 12), f14Mat.whiteMat);
    recSmoke.position.set(X(352), WALL_H - 0.08, Z(116));
    roofCapGroup.add(recSmoke);
    const camDome = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), f14Mat.whiteMat);
    camDome.rotation.x = Math.PI;
    camDome.position.set(X(314), WALL_H - 0.06, Z(137));
    roofCapGroup.add(camDome);

    interactives.push({
      floor: 14,
      x: recDeskX,
      z: recDeskZ - 1.15,
      label: "Greet 14th Floor Reception",
      message: "MCS Technologies · 14th Floor Executive Lobby. Welcome! Walk through the frosted glass entrance to explore the office.",
      soundKind: "chime",
    });
  }

  // ── 9. Room 2 — Large Executive Boardroom (Photorealistic Match to Reference Photos, u: 353..459, v: 136..202) ─
  {
    const brWallH = WALL_H * 0.94;
    // Procedural matte dark espresso-walnut wood-grain texture for North feature wall
    const brWalnutTex = makeSignTexture(256, 256, (g, w, h) => {
      g.fillStyle = "#3a2518";
      g.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 3) {
        g.fillStyle = y % 6 === 0 ? "rgba(24,14,8,0.28)" : "rgba(86,58,38,0.16)";
        g.fillRect(0, y, w, 2);
      }
      // Subtle vertical architectural wood panel seam reveals
      g.strokeStyle = "rgba(16,9,5,0.48)";
      g.lineWidth = 2;
      for (let x = 0; x <= w; x += 128) {
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
      }
    }, { repeat: true });
    brWalnutTex.repeat.set(3.5, 1.5);
    const brWalnutMat = new THREE.MeshStandardMaterial({ map: brWalnutTex, roughness: 0.62, metalness: 0.04 });

    // Procedural perforated matte-black metal drum pedestal texture (square grid perforations, Image 4!)
    const brPerfDrumTex = makeSignTexture(256, 256, (g, w, h) => {
      g.fillStyle = "#191b1f";
      g.fillRect(0, 0, w, h);
      g.fillStyle = "#08090c";
      for (let y = 6; y < h; y += 12) {
        for (let x = 6; x < w; x += 12) {
          g.beginPath(); g.arc(x, y, 2.2, 0, Math.PI * 2); g.fill();
        }
      }
      // Subtle brushed metallic sheen band
      const grad = g.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, "rgba(255,255,255,0.0)");
      grad.addColorStop(0.5, "rgba(255,255,255,0.045)");
      grad.addColorStop(1, "rgba(255,255,255,0.0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
    }, { repeat: true });
    brPerfDrumTex.repeat.set(3.0, 2.0);
    const brPerfDrumMat = new THREE.MeshStandardMaterial({ map: brPerfDrumTex, roughness: 0.44, metalness: 0.34 });

    const brTableTopMat = new THREE.MeshStandardMaterial({ color: "#17191d", roughness: 0.34, metalness: 0.14 });
    const brTealLeatherMat = new THREE.MeshStandardMaterial({ color: "#225b6e", roughness: 0.44, metalness: 0.06 });
    const brTealSeamMat = new THREE.MeshStandardMaterial({ color: "#174252", roughness: 0.58 });
    const brArmPadMat = new THREE.MeshStandardMaterial({ color: "#1c2026", roughness: 0.42 });
    const brRollerBlindMat = new THREE.MeshStandardMaterial({
      color: "#ecebe5",
      transparent: true,
      opacity: 0.90,
      roughness: 0.84,
      side: THREE.DoubleSide,
    });
    const brSmokedLowerGlassMat = new THREE.MeshStandardMaterial({
      color: "#141920",
      transparent: true,
      opacity: 0.80,
      roughness: 0.12,
      metalness: 0.24,
      side: THREE.DoubleSide,
    });
    const brClearDoorGlassMat = new THREE.MeshStandardMaterial({
      color: "#c8dce6",
      transparent: true,
      opacity: 0.24,
      roughness: 0.08,
      metalness: 0.12,
      side: THREE.DoubleSide,
    });
    const brFrameBlackMat = new THREE.MeshStandardMaterial({ color: "#15171c", roughness: 0.34, metalness: 0.58 });
    const brNavyFeltMat = new THREE.MeshStandardMaterial({ color: "#1d2842", roughness: 0.86, side: THREE.DoubleSide });
    const brNavyBandMat = new THREE.MeshStandardMaterial({ color: "#141d32", roughness: 0.88, side: THREE.DoubleSide });
    const brGreyFeltUnderMat = new THREE.MeshStandardMaterial({ color: "#cfd3d8", roughness: 0.90, side: THREE.DoubleSide });
    const brWhitePipingMat = new THREE.MeshStandardMaterial({ color: "#f2f4f7", roughness: 0.42 });

    const pushSegColliders = (x0, z0, x1, z1) => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (Math.abs(dz) < 0.08 || Math.abs(dx) < 0.08) {
        colliders.push({
          x: (x0 + x1) * 0.5,
          z: (z0 + z1) * 0.5,
          hw: Math.abs(dx) * 0.5 + 0.06,
          hd: Math.abs(dz) * 0.5 + 0.06,
        });
      } else {
        const steps = Math.max(2, Math.ceil(len / 0.75));
        for (let i = 0; i < steps; i++) {
          const t = (i + 0.5) / steps;
          colliders.push({ x: x0 + dx * t, z: z0 + dz * t, hw: 0.14, hd: 0.14 });
        }
      }
    };

    // Helper for black-framed glass partition with lowered roller blinds & dark smoked lower glass (Images 6 & 7)
    const addBlindedGlassSeg = (x0, z0, x1, z1, addCollider = true) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const ang = -Math.atan2(z1 - z0, x1 - x0);
      const g = new THREE.Group();
      g.position.set((x0 + x1) * 0.5, 0, (z0 + z1) * 0.5);
      g.rotation.y = ang;
      // Top & bottom matte-black aluminum tracks
      addBox(g, 0, brWallH - 0.04, 0, len, 0.06, 0.055, brFrameBlackMat, { cast: false });
      addBox(g, 0, 0.015, 0, len, 0.035, 0.055, brFrameBlackMat, { cast: false });
      // End & intermediate slim vertical mullions
      const bayCount = Math.max(1, Math.round(len / 1.12));
      for (let i = 0; i <= bayCount; i++) {
        const mx = -len * 0.5 + (i / bayCount) * len;
        addBox(g, mx, 0.02, 0, 0.042, brWallH, 0.055, brFrameBlackMat, { cast: false });
      }
      // Subtle horizontal glass seam mullion separating upper blinded pane from dark smoked lower pane
      const kickH = 0.70;
      addBox(g, 0, kickH, 0, len, 0.026, 0.048, brFrameBlackMat, { cast: false });
      // Dark glossy smoked-black lower glass pane (y = 0.02..0.70)
      addBox(g, 0, 0.03, 0, len - 0.04, kickH - 0.04, 0.016, brSmokedLowerGlassMat, { cast: false });
      // Clear outer glass behind lowered roller blind
      addBox(g, 0, kickH + 0.01, 0, len - 0.04, brWallH - kickH - 0.06, 0.014, brClearDoorGlassMat, { cast: false });
      // Lowered translucent matte off-white roller blinds per bay (mounted cleanly on Boardroom interior face)
      for (let i = 0; i < bayCount; i++) {
        const bw = len / bayCount;
        const bx = -len * 0.5 + (i + 0.5) * bw;
        // Roller tube cassette at top
        addBox(g, bx, brWallH - 0.11, -0.045, bw - 0.06, 0.06, 0.055, f14Mat.whiteMat, { cast: false });
        // Translucent fabric drop
        addBox(g, bx, kickH + 0.03, -0.042, bw - 0.07, brWallH - kickH - 0.14, 0.008, brRollerBlindMat, { cast: false });
        // Weighted slim hem bar at bottom of roller blind
        addBox(g, bx, kickH + 0.025, -0.042, bw - 0.06, 0.022, 0.016, f14Mat.whiteMat, { cast: false });
      }
      root.add(g);
      if (addCollider) pushSegColliders(x0, z0, x1, z1);
    };

    // Helper for sleek South black-framed clear glass wall with y = 2.15 m transom (Images 1, 2, 3)
    const addSouthFramedGlass = (x0, z0, x1, z1, bayDivs = 2, addCollider = true) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const ang = -Math.atan2(z1 - z0, x1 - x0);
      const g = new THREE.Group();
      g.position.set((x0 + x1) * 0.5, 0, (z0 + z1) * 0.5);
      g.rotation.y = ang;
      // Top, bottom & y=2.15 transom matte-black rails
      addBox(g, 0, brWallH - 0.04, 0, len, 0.06, 0.055, brFrameBlackMat, { cast: false });
      addBox(g, 0, 0.015, 0, len, 0.035, 0.055, brFrameBlackMat, { cast: false });
      addBox(g, 0, 2.15, 0, len, 0.036, 0.05, brFrameBlackMat, { cast: false });
      for (let i = 0; i <= bayDivs; i++) {
        const mx = -len * 0.5 + (i / bayDivs) * len;
        addBox(g, mx, 0.02, 0, 0.042, brWallH, 0.055, brFrameBlackMat, { cast: false });
      }
      addBox(g, 0, 0.03, 0, len - 0.04, brWallH - 0.08, 0.016, brClearDoorGlassMat, { cast: false });
      root.add(g);
      if (addCollider) pushSegColliders(x0, z0, x1, z1);
    };

    // 1. NORTH FEATURE WALL: Narrow glazed NW corner return (372.5,136)->(366,136) + SOLID DARK ESPRESSO-WALNUT WALL (stopped cleanly inside eGlass)
    addBlindedGlassSeg(X(372.5), Z(136), X(366), Z(136), true);
    addWallSeg(root, X(372.5), Z(136), X(456.8), Z(136), brWallH, 0.16, brWalnutMat, { colliders });
    // Sleek dark walnut floor baseboard trim along South face of North feature wall
    addBox(root, X(414.65), 0.02, Z(137.1), X(456.8) - X(372.5), 0.08, 0.025, f14Mat.darkCharcoal, { cast: false });

    // 2. MONUMENTAL 3D GEOMETRIC ARCHITECTURAL RELIEF MURAL on North Espresso-Walnut Wall (facing +Z into Boardroom, Images 1 & 4!)
    {
      const muralG = new THREE.Group();
      // Centered cleanly along the walnut feature wall (u: 378..443 -> ~4.68 m wide, y: 0.44..2.46 m)
      muralG.position.set(X(410.5), 1.46, Z(136) + 0.095);
      // Outer recessed charcoal shadow frame & espresso trim surround
      addBox(muralG, 0, -1.00, 0.0, 4.62, 1.98, 0.022, f14Mat.darkCharcoal, { cast: false });
      addBox(muralG, 0, 0.97, 0.02, 4.68, 0.04, 0.04, brWalnutMat, { cast: false });
      addBox(muralG, 0, -1.01, 0.02, 4.68, 0.04, 0.04, brWalnutMat, { cast: false });
      addBox(muralG, -2.32, -1.00, 0.02, 0.04, 2.00, 0.04, brWalnutMat, { cast: false });
      addBox(muralG, 2.32, -1.00, 0.02, 0.04, 2.00, 0.04, brWalnutMat, { cast: false });

      const mMats = {
        slateBlue: new THREE.MeshStandardMaterial({ color: "#445f74", roughness: 0.56 }),
        petrolTeal: new THREE.MeshStandardMaterial({ color: "#2d5d6b", roughness: 0.52 }),
        sageGrey: new THREE.MeshStandardMaterial({ color: "#748980", roughness: 0.62 }),
        stoneCream: new THREE.MeshStandardMaterial({ color: "#aba694", roughness: 0.64 }),
        oliveTaupe: new THREE.MeshStandardMaterial({ color: "#686654", roughness: 0.60 }),
        charcoal: new THREE.MeshStandardMaterial({ color: "#232a32", roughness: 0.50 }),
        deepNavy: new THREE.MeshStandardMaterial({ color: "#263c50", roughness: 0.54 }),
        espresso: new THREE.MeshStandardMaterial({ color: "#362317", roughness: 0.58 }),
      };

      // Architectural stepped interlocking blocks & nested geometric rectangles [cx, bottomY, w, h, depth, matKey]
      const reliefBlocks = [
        // Left architectural cluster (x: -2.24..-0.78)
        [-1.84, -0.94, 0.72, 1.18, 0.036, "slateBlue"],
        [-1.84, -0.78, 0.44, 0.84, 0.056, "petrolTeal"],
        [-1.84, -0.58, 0.22, 0.42, 0.072, "stoneCream"],
        [-1.84, 0.28, 0.72, 0.64, 0.042, "sageGrey"],
        [-1.96, 0.44, 0.34, 0.32, 0.064, "charcoal"],
        [-1.16, -0.94, 0.56, 0.58, 0.046, "stoneCream"],
        [-1.16, -0.82, 0.32, 0.34, 0.068, "espresso"],
        [-1.16, -0.32, 0.56, 1.24, 0.032, "deepNavy"],
        [-1.16, -0.14, 0.34, 0.82, 0.054, "oliveTaupe"],
        [-1.16, 0.14, 0.16, 0.34, 0.074, "slateBlue"],
        // Central sculptural interlocking composition (x: -0.78..+0.82)
        [-0.36, -0.94, 0.96, 0.44, 0.042, "charcoal"],
        [-0.36, -0.84, 0.68, 0.22, 0.066, "sageGrey"],
        [-0.50, -0.46, 0.66, 0.86, 0.048, "petrolTeal"],
        [-0.50, -0.28, 0.38, 0.48, 0.070, "stoneCream"],
        [-0.50, 0.44, 0.66, 0.48, 0.038, "slateBlue"],
        [0.32, -0.94, 0.82, 1.12, 0.036, "sageGrey"],
        [0.32, -0.72, 0.54, 0.68, 0.058, "deepNavy"],
        [0.32, -0.52, 0.26, 0.28, 0.078, "stoneCream"],
        [0.32, 0.22, 0.82, 0.70, 0.048, "oliveTaupe"],
        [0.44, 0.38, 0.44, 0.38, 0.070, "petrolTeal"],
        // Right architectural cluster (x: +0.82..+2.24)
        [1.14, -0.94, 0.72, 0.76, 0.046, "slateBlue"],
        [1.14, -0.78, 0.42, 0.44, 0.068, "charcoal"],
        [1.14, -0.14, 0.72, 1.06, 0.036, "stoneCream"],
        [1.14, 0.06, 0.44, 0.66, 0.058, "petrolTeal"],
        [1.14, 0.24, 0.20, 0.30, 0.076, "sageGrey"],
        [1.88, -0.94, 0.68, 1.24, 0.042, "deepNavy"],
        [1.88, -0.68, 0.40, 0.74, 0.064, "oliveTaupe"],
        [1.88, -0.44, 0.18, 0.32, 0.080, "stoneCream"],
        [1.88, 0.34, 0.68, 0.58, 0.046, "sageGrey"],
        [1.88, 0.48, 0.36, 0.30, 0.068, "espresso"],
        // Floating horizontal & vertical architectural accent bars tying the mural together
        [-0.86, 0.02, 1.22, 0.065, 0.082, "espresso"],
        [0.74, -0.22, 1.28, 0.065, 0.084, "espresso"],
        [-0.08, -0.62, 0.065, 1.48, 0.082, "charcoal"],
        [1.52, -0.82, 0.065, 1.62, 0.082, "charcoal"],
      ];
      for (const [cx, by, bw, bh, bd, mk] of reliefBlocks) {
        addBox(muralG, cx, by, 0.012 + bd * 0.5, bw, bh, bd, mMats[mk], { cast: false });
      }
      root.add(muralG);
    }

    // 3. WEST RECEPTION-FACING BLACK-FRAMED GLASS WALL (366,136)->(353,180) w/ lowered translucent roller blinds & dark smoked lower glass!
    addBlindedGlassSeg(X(366), Z(136), X(353), Z(180), true);

    // 4. SOUTH OPEN-OFFICE-FACING FULL-HEIGHT BLACK-FRAMED CLEAR GLASS PARTITION + WALKABLE OPEN FRAMELESS HINGED GLASS DOOR!
    // Fixed West glass sidelight (353,180)->(368,185)
    addSouthFramedGlass(X(353), Z(180), X(368), Z(185), 1, true);
    // Open Walkable Frameless Hinged Clear Glass Doorway (368,185)->(384,190) — ZERO collider in doorway opening!
    {
      const dx0 = X(368); const dz0 = Z(185);
      const dx1 = X(384); const dz1 = Z(190);
      const doorSpan = Math.hypot(dx1 - dx0, dz1 - dz0);
      const doorAng = -Math.atan2(dz1 - dz0, dx1 - dx0);
      const doorFrameG = new THREE.Group();
      doorFrameG.position.set(dx0, 0, dz0);
      doorFrameG.rotation.y = doorAng;
      // Overhead clear transom pane & matte-black transom rail above y = 2.15 m
      addBox(doorFrameG, doorSpan * 0.5, brWallH - 0.04, 0, doorSpan, 0.06, 0.055, brFrameBlackMat, { cast: false });
      addBox(doorFrameG, doorSpan * 0.5, 2.15, 0, doorSpan, 0.04, 0.055, brFrameBlackMat, { cast: false });
      addBox(doorFrameG, doorSpan * 0.5, 2.17, 0, doorSpan - 0.04, brWallH - 2.22, 0.016, brClearDoorGlassMat, { cast: false });
      // Hinged frameless clear glass door leaf swung inward (~52° toward Boardroom interior so corridor is completely open!)
      const leafW = doorSpan - 0.08;
      const leafPivot = new THREE.Group();
      leafPivot.position.set(0.04, 0, 0);
      leafPivot.rotation.y = 0.90; // swings gently inward (+NNE) into Boardroom
      addBox(leafPivot, leafW * 0.5, 0.02, 0, leafW, 2.12, 0.014, brClearDoorGlassMat, { cast: false });
      // Chrome floor & top pivot patch fittings
      addBox(leafPivot, 0.07, 0.02, 0, 0.14, 0.055, 0.032, f14Mat.chrome, { cast: false });
      addBox(leafPivot, 0.07, 2.08, 0, 0.14, 0.055, 0.032, f14Mat.chrome, { cast: false });
      // Iconic full-height vertical brushed-stainless tubular H-pull bar handles (Images 1 & 3!)
      const hx = leafW - 0.12;
      for (const side of [-1, 1]) {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.28, 12), f14Mat.stainless);
        bar.position.set(hx, 0.78, side * 0.055);
        leafPivot.add(bar);
        for (const sy of [0.22, 1.34]) {
          const standoff = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.055, 10), f14Mat.chrome);
          standoff.rotation.x = Math.PI * 0.5;
          standoff.position.set(hx, sy, side * 0.028);
          leafPivot.add(standoff);
        }
      }
      doorFrameG.add(leafPivot);
      root.add(doorFrameG);
    }
    // Fixed Mid Angled Glass (384,190)->(422,202) & East Horizontal Glass (422,202)->(456.8,202) kept inside eGlass
    addSouthFramedGlass(X(384), Z(190), X(422), Z(202), 3, true);
    addSouthFramedGlass(X(422), Z(202), X(456.8), Z(202), 3, true);

    // 5. MATTE-BLACK RACETRACK-OVAL BOARDROOM TABLE ON 2 PERFORATED DRUM PEDESTALS + 8 PETROL-TEAL CHROME EXEC CHAIRS
    const brX = X(408);
    const brZ = Z(167);
    const brGroup = new THREE.Group();
    brGroup.position.set(brX, 0.03, brZ);
    // Table oriented E-W: parallel to North dark espresso-walnut mural wall & square to East 86" Smart Display (Images 1, 2, 4!)
    {
      const tblLen = 3.55;
      const tblWid = 1.34;
      const rEnd = tblWid * 0.5;
      const straightHalf = tblLen * 0.5 - rEnd;
      const stadium = new THREE.Shape();
      stadium.absarc(straightHalf, 0, rEnd, -Math.PI * 0.5, Math.PI * 0.5, false);
      stadium.absarc(-straightHalf, 0, rEnd, Math.PI * 0.5, Math.PI * 1.5, false);
      stadium.closePath();
      const topGeo = new THREE.ExtrudeGeometry(stadium, {
        depth: 0.048,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.008,
        bevelSegments: 2,
        curveSegments: 24,
      });
      topGeo.rotateX(Math.PI * 0.5);
      const topMesh = new THREE.Mesh(topGeo, brTableTopMat);
      topMesh.position.y = 0.745;
      topMesh.castShadow = true;
      topMesh.receiveShadow = true;
      brGroup.add(topMesh);

      // Recessed gunmetal power/cable grommet cover in center of tabletop
      addBox(brGroup, 0, 0.748, 0, 0.42, 0.008, 0.14, f14Mat.stainless, { cast: false });
      addBox(brGroup, 0, 0.752, 0, 0.36, 0.006, 0.10, f14Mat.darkCharcoal, { cast: false });

      // Sleek matte-black conference speakerphone puck & notepad on table
      const spkPuck = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.11, 0.026, 18), f14Mat.darkCharcoal);
      spkPuck.position.set(0.56, 0.764, 0.02);
      brGroup.add(spkPuck);
      addBox(brGroup, -0.76, 0.752, -0.22, 0.24, 0.008, 0.17, f14Mat.whiteMat, { cast: false });

      // Two Matte-Black Perforated Cylindrical Metal Drum Pedestals (Image 4!)
      for (const pxPed of [-0.94, 0.94]) {
        const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.30, 0.69, 24), brPerfDrumMat);
        drum.position.set(pxPed, 0.355, 0);
        drum.castShadow = true;
        drum.receiveShadow = true;
        brGroup.add(drum);
        // Subtle solid floor base ring & upper mounting collar
        const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.305, 0.315, 0.028, 24), f14Mat.darkCharcoal);
        baseRing.position.set(pxPed, 0.014, 0);
        brGroup.add(baseRing);
        const topCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.305, 0.305, 0.026, 24), f14Mat.darkCharcoal);
        topCollar.position.set(pxPed, 0.695, 0);
        brGroup.add(topCollar);
      }

      // Recessed brushed-aluminum floor power/data outlet hatch on slate-navy carpet beside West pedestal (Images 1 & 4!)
      addBox(brGroup, -0.22, 0.005, 0.42, 0.22, 0.008, 0.15, f14Mat.stainless, { cast: false });
      addBox(brGroup, -0.22, 0.008, 0.42, 0.17, 0.006, 0.11, f14Mat.darkCharcoal, { cast: false });
    }

    // Custom High-Back Petrol-Teal Leather Executive Chair w/ Polished Chrome 5-Star Base & Open Chrome Loop Armrests (Images 1 & 4!)
    const addBoardroomTealExecChair = (parent, cx, cz, rotY) => {
      const cg = new THREE.Group();
      cg.position.set(cx, 0, cz);
      cg.rotation.y = rotY;
      // Central chrome gas-lift column
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.34, 12), f14Mat.chrome);
      col.position.y = 0.24;
      cg.add(col);
      // 5-star polished chrome caster base
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.022, 0.28), f14Mat.chrome);
        spoke.position.set(Math.sin(a) * 0.14, 0.075, Math.cos(a) * 0.14);
        spoke.rotation.y = a;
        spoke.rotation.x = 0.12;
        cg.add(spoke);
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.032, 10), f14Mat.darkCharcoal);
        wheel.rotation.z = Math.PI * 0.5;
        wheel.position.set(Math.sin(a) * 0.265, 0.026, Math.cos(a) * 0.265);
        cg.add(wheel);
      }
      // Contoured petrol-teal leather seat cushion + dark under-pan
      addBox(cg, 0, 0.405, 0.02, 0.46, 0.026, 0.44, f14Mat.darkCharcoal, { cast: false });
      addBox(cg, 0, 0.428, 0.02, 0.49, 0.072, 0.48, brTealLeatherMat);
      // Rounded waterfall front edge roll
      const frontRoll = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.485, 12), brTealLeatherMat);
      frontRoll.rotation.z = Math.PI * 0.5;
      frontRoll.position.set(0, 0.464, 0.255);
      cg.add(frontRoll);
      // Tall contoured high-back petrol-teal leather backrest (slightly reclined)
      const backG = new THREE.Group();
      backG.position.set(0, 0.48, -0.20);
      backG.rotation.x = -0.10;
      addBox(backG, 0, 0.0, 0, 0.47, 0.62, 0.075, brTealLeatherMat);
      // Subtle stitched horizontal lumbar & headrest seam lines
      addBox(backG, 0, 0.24, 0.038, 0.45, 0.012, 0.01, brTealSeamMat, { cast: false });
      addBox(backG, 0, 0.46, 0.038, 0.45, 0.012, 0.01, brTealSeamMat, { cast: false });
      // Soft rounded headrest crest
      const topCrest = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.465, 12), brTealLeatherMat);
      topCrest.rotation.z = Math.PI * 0.5;
      topCrest.position.set(0, 0.62, 0);
      backG.add(topCrest);
      // Side ergonomic bolster ribs
      for (const s of [-1, 1]) {
        addBox(backG, s * 0.235, 0.04, 0.022, 0.042, 0.54, 0.06, brTealLeatherMat, { cast: false });
      }
      cg.add(backG);
      // Open polished chrome loop armrests topped with slim dark leather arm pads
      for (const s of [-1, 1]) {
        const ax = s * 0.268;
        // Front vertical chrome riser
        addBox(cg, ax, 0.44, 0.14, 0.022, 0.21, 0.024, f14Mat.chrome, { cast: false });
        // Rear chrome bracket joining backrest
        addBox(cg, ax, 0.62, -0.18, 0.022, 0.026, 0.08, f14Mat.chrome, { cast: false });
        // Horizontal top chrome rail
        addBox(cg, ax, 0.635, -0.02, 0.024, 0.022, 0.34, f14Mat.chrome, { cast: false });
        // Under-seat chrome anchor bar
        addBox(cg, s * 0.21, 0.43, 0.14, 0.12, 0.02, 0.024, f14Mat.chrome, { cast: false });
        // Slim dark leather arm pad
        addBox(cg, ax, 0.654, -0.01, 0.044, 0.018, 0.24, brArmPadMat, { cast: false });
      }
      parent.add(cg);
    };

    // Exact 8 Petrol-Teal Executive Chairs (3 North mural side, 3 South glass side, 1 West head, 1 East head — Images 1, 2, 4!)
    for (const cx of [-0.94, 0.0, 0.94]) {
      addBoardroomTealExecChair(brGroup, cx, -0.84, 0);           // North side facing South
      addBoardroomTealExecChair(brGroup, cx, 0.84, Math.PI);      // South side facing North
    }
    addBoardroomTealExecChair(brGroup, -1.96, 0, Math.PI * 0.5);  // West end facing East TV
    addBoardroomTealExecChair(brGroup, 1.96, 0, -Math.PI * 0.5);  // East end facing West

    root.add(brGroup);
    colliders.push({ x: brX, z: brZ, hw: 1.78, hd: 0.68 });

    // 6. TWO OVERSIZED DARK-NAVY ORIGAMI FACETED FELT PENDANTS (Crisp white piping + matte light-grey acoustic felt underside — Images 1, 2, 4!)
    for (const [pu, pv] of [[395, 167], [421, 167]]) {
      const pG = new THREE.Group();
      const pendY = 2.02;
      pG.position.set(X(pu), pendY, Z(pv));
      const cordH = Math.max(0.35, WALL_H - pendY - 0.34);
      // Matte-black ceiling canopy + slender dark suspension cord
      const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.075, 0.045, 14), f14Mat.darkCharcoal);
      canopy.position.y = WALL_H - pendY - 0.06;
      pG.add(canopy);
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, cordH, 8), f14Mat.darkCharcoal);
      cord.position.y = 0.34 + cordH * 0.5;
      pG.add(cord);
      // 8-sided sculpted dark navy origami dome + lower skirt
      const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.58, 0.25, 8), brNavyFeltMat);
      dome.position.y = 0.21;
      dome.castShadow = true;
      pG.add(dome);
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.66, 0.14, 8, 1, true), brNavyBandMat);
      skirt.position.y = 0.025;
      skirt.castShadow = true;
      pG.add(skirt);
      // Crisp bright white piping ribs along all 8 origami facets & horizontal rim
      const midRim = new THREE.Mesh(new THREE.TorusGeometry(0.582, 0.0085, 6, 8), brWhitePipingMat);
      midRim.rotation.x = Math.PI * 0.5;
      midRim.rotation.z = Math.PI / 8;
      midRim.position.y = 0.095;
      pG.add(midRim);
      const lowRim = new THREE.Mesh(new THREE.TorusGeometry(0.662, 0.009, 6, 8), brWhitePipingMat);
      lowRim.rotation.x = Math.PI * 0.5;
      lowRim.rotation.z = Math.PI / 8;
      lowRim.position.y = -0.044;
      pG.add(lowRim);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.52, 0.011), brWhitePipingMat);
        rib.position.set(Math.cos(a) * 0.35, 0.20, Math.sin(a) * 0.35);
        rib.rotation.y = -a;
        rib.rotation.z = 1.07;
        pG.add(rib);
      }
      // Matte light-grey acoustic felt underside liner + recessed central warm-white diffuser
      const liner = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.56, 0.12, 8, 1, true), brGreyFeltUnderMat);
      liner.position.y = 0.02;
      pG.add(liner);
      const underRing = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.65, 8), brGreyFeltUnderMat);
      underRing.rotation.x = Math.PI * 0.5;
      underRing.position.y = -0.038;
      pG.add(underRing);
      const glowDisk = new THREE.Mesh(new THREE.CircleGeometry(0.22, 14), f14Mat.warmLed);
      glowDisk.rotation.x = Math.PI * 0.5;
      glowDisk.position.y = 0.05;
      pG.add(glowDisk);
      root.add(pG);
    }

    // 7. EAST PANORAMIC WINDOW WALL: GIANT 86" MATTE-BLACK INTERACTIVE SMART DISPLAY ON SLIM STAND + PARTIAL WHITE ROLLER BLINDS + RADIATOR + CORNER PLANTS
    {
      const tvX = X(452.2);
      const tvZ = Z(167);
      const tvG = new THREE.Group();
      tvG.position.set(tvX, 0.03, tvZ);
      // Twin slim matte-black tubular stand columns & weighted floor skids (Image 4!)
      for (const lz of [-0.62, 0.62]) {
        addBox(tvG, 0.04, 0.01, lz, 0.56, 0.035, 0.075, f14Mat.darkCharcoal);
        addBox(tvG, 0.08, 0.04, lz, 0.06, 1.34, 0.06, f14Mat.darkCharcoal);
      }
      // Slim matte-black media shelf ledge + white/red tissue box (Image 4 detail!)
      addBox(tvG, -0.06, 0.52, 0, 0.24, 0.028, 1.48, f14Mat.darkCharcoal);
      addBox(tvG, -0.08, 0.548, 0.22, 0.12, 0.085, 0.22, f14Mat.whiteMat, { cast: false });
      addBox(tvG, -0.08, 0.628, 0.22, 0.08, 0.014, 0.14, f14Mat.redLeather, { cast: false });
      // Giant 86" ultra-thin matte-black bezel smart display (2.26 m wide x 1.28 m tall)
      addBox(tvG, 0, 0.72, 0, 0.065, 1.32, 2.28, f14Mat.darkCharcoal);
      addBox(tvG, -0.036, 0.76, 0, 0.014, 1.22, 2.18, f14Mat.screenDark, { cast: false });
      // Subtle glossy dark screen ambient sheen
      const tvReflect = new THREE.MeshStandardMaterial({
        color: "#1b2636",
        emissive: "#111b2a",
        emissiveIntensity: 0.28,
        roughness: 0.10,
        metalness: 0.35,
      });
      addBox(tvG, -0.044, 0.78, 0, 0.008, 1.18, 2.14, tvReflect, { cast: false });
      // Top conference camera / soundbar module
      addBox(tvG, -0.02, 2.04, 0, 0.07, 0.055, 0.34, f14Mat.darkCharcoal, { cast: false });
      root.add(tvG);
      colliders.push({ x: tvX, z: tvZ, hw: 0.32, hd: 1.18 });

      // Partially lowered matte off-white roller blinds across upper East panoramic windows (kept cleanly inside eGlass)
      const eastBlindX = X(456.4);
      const eastBays = [[139, 158], [159, 179], [180, 199]];
      for (const [v0, v1] of eastBays) {
        const bw = Z(v1) - Z(v0);
        const bc = (Z(v0) + Z(v1)) * 0.5;
        addBox(root, eastBlindX, WALL_H - 0.14, bc, 0.055, 0.065, bw - 0.06, f14Mat.whiteMat, { cast: false });
        addBox(root, eastBlindX, 1.48, bc, 0.012, WALL_H - 1.62, bw - 0.08, brRollerBlindMat, { cast: false });
        addBox(root, eastBlindX, 1.465, bc, 0.024, 0.022, bw - 0.07, f14Mat.whiteMat, { cast: false });
      }

      // Low matte-black finned perimeter baseboard radiator along East window sill
      const radZ0 = Z(141);
      const radZ1 = Z(197);
      addBox(root, X(456.8), 0.04, (radZ0 + radZ1) * 0.5, 0.13, 0.42, radZ1 - radZ0, f14Mat.darkCharcoal, { cast: false });

      // NE Corner (X(447), Z(144.5)): Sculptural Bird-of-Paradise / Strelitzia broad-leaf plant in SILVER-GREY MOSAIC ROUND POT (Image 4!)
      {
        const bopG = new THREE.Group();
        bopG.position.set(X(447), 0.03, Z(144.5));
        const mosaicTex = makeSignTexture(128, 128, (g, w, h) => {
          g.fillStyle = "#8a8f96";
          g.fillRect(0, 0, w, h);
          const tones = ["#a8adb4", "#6e747c", "#c0c4ca", "#5a6068", "#949aa2"];
          for (let y = 0; y < h; y += 10) {
            for (let x = 0; x < w; x += 10) {
              g.fillStyle = tones[((x * 3 + y * 7) / 10 | 0) % tones.length];
              g.fillRect(x + 1, y + 1, 8, 8);
            }
          }
        }, { repeat: true });
        mosaicTex.repeat.set(3, 2);
        const mosaicPotMat = new THREE.MeshStandardMaterial({ map: mosaicTex, roughness: 0.42, metalness: 0.24 });
        const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.19, 0.44, 18), mosaicPotMat);
        pot.position.y = 0.22;
        pot.castShadow = true;
        bopG.add(pot);
        const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.02, 16), f14Mat.darkCharcoal);
        soil.position.y = 0.43;
        bopG.add(soil);
        const leafMat = new THREE.MeshStandardMaterial({ color: "#2d5f36", roughness: 0.46, side: THREE.DoubleSide });
        const stemMat = new THREE.MeshStandardMaterial({ color: "#3d7244", roughness: 0.60 });
        const fronds = [
          [0.0, 1.38, 0.34, 0.56, 0.24],
          [0.9, 1.54, 0.26, 0.62, 0.26],
          [1.8, 1.26, 0.44, 0.52, 0.22],
          [2.7, 1.46, 0.32, 0.58, 0.24],
          [3.6, 1.18, 0.50, 0.48, 0.20],
          [4.5, 1.62, 0.22, 0.64, 0.26],
          [5.4, 1.32, 0.40, 0.54, 0.22],
        ];
        for (const [az, hFrond, tilt, lw, lh] of fronds) {
          const fg = new THREE.Group();
          fg.position.y = 0.42;
          fg.rotation.y = az;
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.018, hFrond, 8), stemMat);
          stem.position.set(0, hFrond * 0.48, Math.sin(tilt) * hFrond * 0.32);
          stem.rotation.x = tilt;
          fg.add(stem);
          // Broad paddle-shaped Strelitzia tropical leaf blade
          const blade = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), leafMat);
          blade.scale.set(lh / 0.48, 0.055, lw / 0.48);
          blade.position.set(0, hFrond * 0.94, Math.sin(tilt) * hFrond * 0.72 + 0.14);
          blade.rotation.x = tilt + 0.46;
          blade.castShadow = true;
          fg.add(blade);
          bopG.add(fg);
        }
        root.add(bopG);
      }

      // SE Corner (X(447), Z(194)): Lush leafy indoor plant in MATTE OFF-WHITE TAPERED SQUARE PLANTER (Image 2!)
      {
        const sePlantG = new THREE.Group();
        sePlantG.position.set(X(447), 0.03, Z(194));
        const sqPot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.19, 0.46, 4), f14Mat.whiteMat);
        sqPot.rotation.y = Math.PI * 0.25;
        sqPot.position.y = 0.23;
        sqPot.castShadow = true;
        sePlantG.add(sqPot);
        const foliageMat = new THREE.MeshStandardMaterial({ color: "#356c3b", roughness: 0.54 });
        const foliageLiteMat = new THREE.MeshStandardMaterial({ color: "#4a8448", roughness: 0.52 });
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.032, 0.72, 8), brWalnutMat);
        trunk.position.y = 0.66;
        sePlantG.add(trunk);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const r = 0.16 + (i % 2) * 0.07;
          const cl = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18 + (i % 3) * 0.03, 1), i % 2 === 0 ? foliageMat : foliageLiteMat);
          cl.scale.set(1.1, 0.72, 1.1);
          cl.position.set(Math.cos(a) * r, 0.88 + (i % 3) * 0.16, Math.sin(a) * r);
          cl.castShadow = true;
          sePlantG.add(cl);
        }
        root.add(sePlantG);
      }
    }

    // 8. BOARDROOM CEILING ARCHITECTURE (strictly inside roofCapGroup!): Continuous Black Perimeter Track Lighting + 4-Way White HVAC Cassette + Access Panel + Speaker + Smoke Detector!
    {
      const cY = WALL_H - 0.068;
      // Continuous matte-black recessed perimeter light-track rectangle wrapping Boardroom ceiling (Images 1, 2, 3, 4!)
      const tx0 = X(376); const tx1 = X(448);
      const tz0 = Z(145); const tz1 = Z(192);
      const tW = tx1 - tx0;
      const tD = tz1 - tz0;
      const tCx = (tx0 + tx1) * 0.5;
      const tCz = (tz0 + tz1) * 0.5;
      addBox(roofCapGroup, tCx, cY, tz0, tW, 0.032, 0.055, f14Mat.darkCharcoal, { cast: false });
      addBox(roofCapGroup, tCx, cY, tz1, tW, 0.032, 0.055, f14Mat.darkCharcoal, { cast: false });
      addBox(roofCapGroup, tx0, cY, tCz, 0.055, 0.032, tD, f14Mat.darkCharcoal, { cast: false });
      addBox(roofCapGroup, tx1, cY, tCz, 0.055, 0.032, tD, f14Mat.darkCharcoal, { cast: false });
      // 12 miniature matte-black cylindrical track spotlights washing North mural & Boardroom table
      for (let i = 0; i < 4; i++) {
        const sx = tx0 + 0.65 + i * ((tW - 1.30) / 3);
        for (const [sz, tiltX] of [[tz0, -0.34], [tz1, 0.34]]) {
          const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.088, 10), f14Mat.darkCharcoal);
          sp.position.set(sx, cY - 0.045, sz);
          sp.rotation.x = tiltX;
          roofCapGroup.add(sp);
        }
      }
      for (const sz of [Z(158), Z(178)]) {
        for (const [sx, tiltZ] of [[tx0, 0.30], [tx1, -0.30]]) {
          const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.088, 10), f14Mat.darkCharcoal);
          sp.position.set(sx, cY - 0.045, sz);
          sp.rotation.z = tiltZ;
          roofCapGroup.add(sp);
        }
      }
      // White 4-Way Ceiling HVAC Cassette (centered between pendants, Image 1!)
      addBox(roofCapGroup, X(408), cY + 0.005, Z(154), 0.84, 0.024, 0.84, f14Mat.whiteMat, { cast: false });
      for (const [ox, oz, w, d] of [[0, -0.32, 0.56, 0.045], [0, 0.32, 0.56, 0.045], [-0.32, 0, 0.045, 0.56], [0.32, 0, 0.045, 0.56]]) {
        addBox(roofCapGroup, X(408) + ox, cY - 0.004, Z(154) + oz, w, 0.012, d, f14Mat.darkCharcoal, { cast: false });
      }
      // Square white ceiling access hatch, flush circular ceiling speaker & smoke detector dome
      addBox(roofCapGroup, X(384), cY + 0.004, Z(154), 0.54, 0.018, 0.54, f14Mat.whiteMat, { cast: false });
      const spkMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.018, 16), f14Mat.whiteMat);
      spkMesh.position.set(X(432), cY - 0.005, Z(156));
      roofCapGroup.add(spkMesh);
      const brSmoke = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.070, 0.038, 12), f14Mat.whiteMat);
      brSmoke.position.set(X(408), cY - 0.014, Z(182));
      roofCapGroup.add(brSmoke);
    }

    interactives.push({
      floor: 14,
      x: X(398),
      z: Z(183),
      label: "Inspect 14th Floor Executive Boardroom",
      message: "14th Floor Executive Boardroom — Racetrack conference table for 8, 3D walnut architectural relief mural, and 86\" smart display.",
      soundKind: "chime",
    });
  }


  // ── 10. Room 10 (Glass-Enclosed Finance Studio — Photorealistic Match to 5 Reference Photos) & Room 11 ─
  {
    const r10WallMat = new THREE.MeshStandardMaterial({ color: "#c2c5c6", roughness: 0.78 });
    const r10TaupeBandMat = new THREE.MeshStandardMaterial({ color: "#a59f99", roughness: 0.64 });
    const r10CabGreyMat = new THREE.MeshStandardMaterial({ color: "#76797d", roughness: 0.52, metalness: 0.08 });
    const r10AmberGlassMat = new THREE.MeshStandardMaterial({
      color: "#3f2e1c",
      transparent: true,
      opacity: 0.58,
      roughness: 0.14,
      metalness: 0.18,
    });
    const r10ShelfBackMat = new THREE.MeshStandardMaterial({
      color: "#8c6e44",
      emissive: "#5e431f",
      emissiveIntensity: 0.42,
      roughness: 0.72,
    });
    const r10AcrylicMat = new THREE.MeshStandardMaterial({
      color: "#2a313a",
      transparent: true,
      opacity: 0.48,
      roughness: 0.12,
      metalness: 0.14,
    });
    const r10PedMat = new THREE.MeshStandardMaterial({ color: "#686e75", roughness: 0.44, metalness: 0.22 });
    const r10CyanTopMat = new THREE.MeshStandardMaterial({ color: "#5cbcd0", roughness: 0.42, metalness: 0.04 });

    // L-shaped black-framed clear glass partition enclosing Room 10 (u: 94..204, v: 152..272) with walkable North glass doorway (u=136..152)
    addWallSeg(root, X(94), Z(152), X(94), Z(212), WALL_H * 0.94, 0.14, r10WallMat, { colliders });
    addGlassWallSeg(root, X(94), Z(152), X(136), Z(152), WALL_H * 0.94, cm.glass, cm.blackSteel);
    // Walkable glass doorway header + slim black jambs + slightly open glass door leaf (zero blocking collider!)
    const r10DoorW = X(152) - X(136);
    addBox(root, X(144), 2.58, Z(152), r10DoorW, 0.06, 0.06, cm.blackSteel);
    addBox(root, X(144), 2.64, Z(152), r10DoorW, WALL_H * 0.94 - 2.64, 0.025, cm.glass, { cast: false });
    addBox(root, X(136.3), 0.02, Z(152), 0.06, 2.58, 0.06, cm.blackSteel);
    addBox(root, X(151.7), 0.02, Z(152), 0.06, 2.58, 0.06, cm.blackSteel);
    addBox(root, X(139.2), 0.04, Z(156.2), 0.86, 2.52, 0.03, cm.glass, { rotY: -0.68, cast: false });
    addBox(root, X(142.2), 0.78, Z(159.4), 0.024, 0.78, 0.024, f14Mat.chrome, { cast: false });

    // Room 10 East Wall (u=152, v=152..198): Dual-faced solid partition!
    //   West interior (Room 10) = matte light-grey plaster + baseboard + taupe chair-rail
    //   East exterior (facing 3A) = matte dark slate-grey (#474c54) + light switch + MONUMENTAL 3D ELECTRIC-BLUE & CYAN RELIEF MURAL!
    {
      const r10H = WALL_H * 0.94;
      const mZ0 = Z(152);
      const mZ1 = Z(198);
      const mLen = mZ1 - mZ0;
      const mMidZ = (mZ0 + mZ1) * 0.5;
      const mX = X(152);

      const slateMuralWallMat = new THREE.MeshStandardMaterial({ color: "#474c54", roughness: 0.68, metalness: 0.04 });
      const slateSeamMat = new THREE.MeshStandardMaterial({ color: "#282c31", roughness: 0.82 });
      const electricBlueMat = new THREE.MeshStandardMaterial({ color: "#1d52e2", roughness: 0.36, metalness: 0.08 });
      const deepIndigoMat = new THREE.MeshStandardMaterial({ color: "#12267a", roughness: 0.44, metalness: 0.10 });
      const skyCyanMat = new THREE.MeshStandardMaterial({ color: "#29aef7", roughness: 0.32, metalness: 0.06 });
      const cobaltPillMat = new THREE.MeshStandardMaterial({ color: "#2546d6", roughness: 0.34, metalness: 0.10 });
      const cyanHighlightMat = new THREE.MeshStandardMaterial({ color: "#58ccff", roughness: 0.28, metalness: 0.08 });

      // West half (inside Room 10): matte light-grey plaster + baseboard + taupe band
      addBox(root, mX - 0.036, 0.02, mMidZ, 0.072, r10H, mLen, r10WallMat);
      addBox(root, mX - 0.074, 0.02, mMidZ, 0.012, 0.095, mLen - 0.04, f14Mat.darkCharcoal, { cast: false });
      addBox(root, mX - 0.076, 0.72, mMidZ, 0.016, 0.34, mLen - 0.12, r10TaupeBandMat, { cast: false });

      // East half (facing 3A seating area): matte dark slate-grey architectural wall
      addBox(root, mX + 0.036, 0.02, mMidZ, 0.072, r10H, mLen, slateMuralWallMat);
      addBox(root, mX + 0.074, 0.02, mMidZ, 0.014, 0.085, mLen, f14Mat.darkCharcoal, { cast: false });
      addBox(root, mX + 0.074, 0.88, mMidZ, 0.004, 0.008, mLen - 0.02, slateSeamMat, { cast: false });
      // Crisp white square light switch near North corner (visible in reference photo looking toward Kitchen!)
      addBox(root, mX + 0.076, 1.24, Z(156.5), 0.014, 0.086, 0.086, f14Mat.whiteMat, { cast: false });
      colliders.push({ x: mX, z: mMidZ, hw: 0.12, hd: mLen * 0.5 });

      // MONUMENTAL 3D ELECTRIC-BLUE & SKY-CYAN GEOMETRIC OVAL/PILL RELIEF MURAL (exact match to Photo 3!)
      const muralG = new THREE.Group();
      muralG.position.set(mX + 0.073, 0, Z(179));
      muralG.rotation.y = Math.PI * 0.5; // Local +X = S->N along wall, Local +Z = East (+X world) toward 3A!

      const cols = 4;
      const colSpan = 0.72;
      const startX = -((cols - 1) * 0.5) * colSpan;
      const rowYs = [0.96, 1.98];

      // Helper to add a vertical elliptical 3D relief disc on the mural plane
      const addOvalRelief = (ox, oy, oz, rx, ry, depth, mat, cast = false) => {
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(rx, rx, depth, 22), mat);
        disc.rotation.x = Math.PI * 0.5;
        disc.scale.set(1, 1, ry / rx);
        disc.position.set(ox, oy, oz + depth * 0.5);
        disc.castShadow = cast;
        muralG.add(disc);
      };

      // Helper to add a horizontal almond/eye petal bridging the scalloped top, center & bottom borders
      const addAlmondEye = (ax, ay, oz, rx, ry) => {
        const eyeOuter = new THREE.Mesh(new THREE.CylinderGeometry(rx, rx, 0.018, 20), electricBlueMat);
        eyeOuter.rotation.x = Math.PI * 0.5;
        eyeOuter.scale.set(1, 1, ry / rx);
        eyeOuter.position.set(ax, ay, oz + 0.009);
        muralG.add(eyeOuter);
        const eyeInner = new THREE.Mesh(new THREE.CylinderGeometry(rx * 0.72, rx * 0.72, 0.016, 18), skyCyanMat);
        eyeInner.rotation.x = Math.PI * 0.5;
        eyeInner.scale.set(1, 1, ry / rx);
        eyeInner.position.set(ax, ay, oz + 0.022);
        muralG.add(eyeInner);
      };

      // 2 stacked rows x 4 columns of interlocking electric-blue & sky-cyan medallions
      for (let r = 0; r < 2; r++) {
        const ry = rowYs[r];
        for (let c = 0; c < cols; c++) {
          const cxM = startX + c * colSpan;
          // 1. Scalloped royal-blue outer medallion frame
          addOvalRelief(cxM, ry, 0.004, 0.355, 0.49, 0.018, electricBlueMat, true);
          // 2. Recessed deep-indigo inner shadow channel
          addOvalRelief(cxM, ry, 0.020, 0.305, 0.43, 0.010, deepIndigoMat, false);
          // 3. Bright sky-cyan inner crescent glow disc
          addOvalRelief(cxM, ry, 0.026, 0.275, 0.39, 0.012, skyCyanMat, false);
          // 4. Deep indigo central shadow niche
          addOvalRelief(cxM, ry, 0.036, 0.145, 0.34, 0.008, deepIndigoMat, false);
          // 5. Alternating protruding bright-cyan central vertical oval vs cobalt beveled rectangular pill!
          if ((c + r) % 2 === 0) {
            addOvalRelief(cxM, ry, 0.042, 0.112, 0.305, 0.018, skyCyanMat, true);
            addOvalRelief(cxM, ry, 0.058, 0.074, 0.22, 0.006, cyanHighlightMat, false);
          } else {
            addBox(muralG, cxM, ry - 0.255, 0.042, 0.175, 0.51, 0.018, cobaltPillMat);
            addBox(muralG, cxM, ry - 0.225, 0.056, 0.132, 0.45, 0.010, electricBlueMat, { cast: false });
          }
          // 6. Flanking vertical cobalt rectangular pills bridging adjacent medallions!
          if (c < cols - 1) {
            const bridgeX = cxM + colSpan * 0.5;
            addOvalRelief(bridgeX, ry, 0.012, 0.145, 0.37, 0.016, electricBlueMat, false);
            addBox(muralG, bridgeX, ry - 0.24, 0.028, 0.135, 0.48, 0.020, cobaltPillMat);
            addBox(muralG, bridgeX, ry - 0.20, 0.044, 0.088, 0.40, 0.010, skyCyanMat, { cast: false });
          }
        }
      }
      // Scalloped horizontal almond-eye caps along top (y=2.50), center belt (y=1.47), and bottom (y=0.44)
      for (let c = 0; c < cols; c++) {
        const cxM = startX + c * colSpan;
        addAlmondEye(cxM, 2.50, 0.010, 0.25, 0.105);
        addAlmondEye(cxM, 1.47, 0.012, 0.24, 0.092);
        addAlmondEye(cxM, 0.44, 0.010, 0.25, 0.105);
      }
      // Subtle sculpted outer scalloped royal-blue side crescents at left & right mural edges
      for (const ry of rowYs) {
        addOvalRelief(startX - colSpan * 0.48, ry, 0.006, 0.13, 0.34, 0.018, electricBlueMat, false);
        addOvalRelief(startX + (cols - 0.52) * colSpan, ry, 0.006, 0.13, 0.34, 0.018, electricBlueMat, false);
      }
      root.add(muralG);

      // 2 white directional cylindrical ceiling spotlights washing the 3D blue mural (strictly inside roofCapGroup!)
      for (const mv of [172, 184]) {
        const spCan = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.042, 0.095, 10), f14Mat.whiteMat);
        spCan.position.set(mX + 0.38, r10H - 0.02, Z(mv));
        spCan.rotation.z = 0.36;
        roofCapGroup.add(spCan);
        const spLens = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.012, 10), f14Mat.warmLed);
        spLens.position.set(mX + 0.36, r10H - 0.068, Z(mv));
        spLens.rotation.z = 0.36;
        roofCapGroup.add(spLens);
      }
    }

    // Room 10 Front 4-Bay Full-Height Black-Framed Clear Glass Wall directly behind 3A ((152,198)->(204,214), Photo 3!)
    {
      const gx0 = X(152); const gz0 = Z(198);
      const gx1 = X(204); const gz1 = Z(214);
      const gLen = Math.hypot(gx1 - gx0, gz1 - gz0);
      const gAng = -Math.atan2(gz1 - gz0, gx1 - gx0);
      const gH = WALL_H * 0.94;
      const gBay = new THREE.Group();
      gBay.position.set((gx0 + gx1) * 0.5, 0, (gz0 + gz1) * 0.5);
      gBay.rotation.y = gAng;
      // Slim matte-black top header & bottom floor track
      addBox(gBay, 0, gH - 0.05, 0, gLen, 0.05, 0.056, cm.blackSteel, { cast: false });
      addBox(gBay, 0, 0.02, 0, gLen, 0.04, 0.056, cm.blackSteel, { cast: false });
      // Continuous panoramic clear glass sheet
      addBox(gBay, 0, 0.06, 0, gLen - 0.04, gH - 0.11, 0.014, cm.glass, { cast: false });
      // 5 crisp matte-black vertical aluminum mullions dividing wall into exact 4 equal clear glass bays!
      for (let i = 0; i <= 4; i++) {
        const mx = -gLen * 0.5 + (i / 4) * gLen;
        addBox(gBay, mx, 0.02, 0, 0.044, gH - 0.02, 0.054, cm.blackSteel, { cast: false });
      }
      root.add(gBay);
    }
    addGlassWallSeg(root, X(204), Z(214), X(204), Z(272), WALL_H * 0.94, cm.glass, cm.blackSteel);

    // West solid wall (u=94) horizontal taupe chair-rail panel band, dark baseboard & floor-level outlets (Photos 2 & 5)
    const r10WestLen = Z(212) - Z(152);
    const r10WestMidZ = (Z(152) + Z(212)) * 0.5;
    addBox(root, X(94) + 0.078, 0.02, r10WestMidZ, 0.02, 0.095, r10WestLen, f14Mat.darkCharcoal, { cast: false });
    addBox(root, X(94) + 0.082, 0.72, r10WestMidZ, 0.022, 0.34, r10WestLen - 0.12, r10TaupeBandMat, { cast: false });
    for (const ov of [168, 198]) {
      addBox(root, X(94) + 0.082, 0.24, Z(ov), 0.016, 0.085, 0.12, f14Mat.whiteMat, { cast: false });
    }

    // Column C10 ([126, 218]) East & South pier trim: horizontal taupe bumper strip, dark baseboard & twin wall outlets (Photos 3 & 5)
    addBox(root, X(126) + 0.356, 0.02, Z(218), 0.018, 0.095, 0.72, f14Mat.darkCharcoal, { cast: false });
    addBox(root, X(126) + 0.358, 0.72, Z(218), 0.02, 0.34, 0.72, r10TaupeBandMat, { cast: false });
    addBox(root, X(126) + 0.358, 0.22, Z(218) + 0.14, 0.016, 0.085, 0.15, f14Mat.whiteMat, { cast: false });
    addBox(root, X(126), 0.02, Z(218) + 0.356, 0.72, 0.095, 0.018, f14Mat.darkCharcoal, { cast: false });
    addBox(root, X(126), 0.72, Z(218) + 0.358, 0.72, 0.34, 0.02, r10TaupeBandMat, { cast: false });

    // Built-in Recessed Floor-to-Ceiling Smoked-Amber Glass Cabinetry & Tall Slate Closet along SW Wall ((95,212)->(121,219.5), Photos 2 & 5!)
    {
      const cx0 = X(95.4); const cz0 = Z(211.6);
      const cx1 = X(121.2); const cz1 = Z(219.4);
      const cabLen = Math.hypot(cx1 - cx0, cz1 - cz0);
      const cabG = new THREE.Group();
      // Place slightly inward along NNE normal so it sits flush against SW exterior wall
      const ang = -Math.atan2(cz1 - cz0, cx1 - cx0);
      cabG.position.set((cx0 + cx1) * 0.5, 0.02, (cz0 + cz1) * 0.5);
      cabG.rotation.y = ang;
      // Local +X runs W->E (West wall to Column C10), local -Z faces NNE into NW Wing!
      const cabD = 0.44;
      const zOff = -0.14 - cabD * 0.5;
      // Matte greige surround bulkhead frame above cabinets up to ceiling
      addBox(cabG, 0, 2.66, zOff, cabLen + 0.08, WALL_H * 0.94 - 2.68, cabD + 0.04, r10WallMat);

      // Left (West corner against u=94 wall): Tall matte slate-grey double-door wardrobe closet (0.50 m wide)
      const closetW = cabLen * 0.24;
      const closetX = -cabLen * 0.5 + closetW * 0.5;
      addBox(cabG, closetX, 0.06, zOff, closetW, 2.60, cabD, r10CabGreyMat);
      addBox(cabG, closetX, 0.0, zOff + 0.02, closetW, 0.06, cabD - 0.04, f14Mat.darkCharcoal, { cast: false });
      addBox(cabG, closetX, 0.08, zOff - cabD * 0.5 - 0.005, 0.012, 2.54, 0.01, f14Mat.darkCharcoal, { cast: false }); // Center door seam
      addBox(cabG, closetX - 0.04, 1.04, zOff - cabD * 0.5 - 0.012, 0.016, 0.20, 0.018, f14Mat.darkCharcoal, { cast: false });
      addBox(cabG, closetX + 0.04, 1.04, zOff - cabD * 0.5 - 0.012, 0.016, 0.20, 0.018, f14Mat.darkCharcoal, { cast: false });

      // Middle-West: Narrow 5-cubby open vertical display shelving tower (snow globe, vintage car, antique phone)
      const cubbyW = cabLen * 0.13;
      const cubbyX = -cabLen * 0.5 + closetW + cubbyW * 0.5;
      addBox(cabG, cubbyX, 0.06, zOff + cabD * 0.42, cubbyW, 2.60, 0.06, f14Mat.taupeCab);
      addBox(cabG, cubbyX - cubbyW * 0.48, 0.06, zOff, 0.024, 2.60, cabD, f14Mat.taupeCab, { cast: false });
      addBox(cabG, cubbyX + cubbyW * 0.48, 0.06, zOff, 0.024, 2.60, cabD, f14Mat.taupeCab, { cast: false });
      for (let s = 0; s <= 5; s++) {
        const sy = 0.06 + s * 0.51;
        addBox(cabG, cubbyX, sy, zOff, cubbyW, 0.024, cabD, f14Mat.taupeCab, { cast: false });
      }
      // Mini collectibles inside open cubbies (rotary telephone, classic car, crystal snow globe)
      addBox(cabG, cubbyX, 0.60, zOff - 0.04, 0.14, 0.14, 0.14, f14Mat.darkCharcoal, { cast: false });
      addBox(cabG, cubbyX, 1.11, zOff - 0.04, 0.15, 0.09, 0.12, f14Mat.redLeather, { cast: false });
      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), f14Mat.chrome);
      globe.position.set(cubbyX, 1.69, zOff - 0.04);
      cabG.add(globe);

      // East main bay (toward Column C10): 4 Lower Slate Doors + White Counter Niche + 4 Upper Smoked-Amber Glass Display Doors!
      const mainW = cabLen - closetW - cubbyW;
      const mainX = -cabLen * 0.5 + closetW + cubbyW + mainW * 0.5;
      // Lower slate-grey base cabinet (4 doors) + kick-plate + crisp cream countertop
      addBox(cabG, mainX, 0.0, zOff + 0.02, mainW, 0.06, cabD - 0.04, f14Mat.darkCharcoal, { cast: false });
      addBox(cabG, mainX, 0.06, zOff, mainW, 0.80, cabD, r10CabGreyMat);
      for (let d = 1; d < 4; d++) {
        const dx = mainX - mainW * 0.5 + (d / 4) * mainW;
        addBox(cabG, dx, 0.08, zOff - cabD * 0.5 - 0.005, 0.01, 0.76, 0.008, f14Mat.darkCharcoal, { cast: false });
      }
      addBox(cabG, mainX, 0.86, zOff - 0.01, mainW + 0.01, 0.036, cabD + 0.02, f14Mat.whiteMat);
      // Recessed counter backsplash & tabletop items (stack of white paper on East, silver coffee tamper/espresso unit & printer on West)
      addBox(cabG, mainX, 0.896, zOff + cabD * 0.44, mainW, 0.72, 0.04, r10WallMat, { cast: false });
      addBox(cabG, mainX + mainW * 0.36, 0.896, zOff - 0.02, 0.22, 0.24, 0.26, f14Mat.whiteMat, { cast: false }); // Paper stack
      addBox(cabG, mainX - mainW * 0.04, 0.896, zOff - 0.02, 0.16, 0.36, 0.18, f14Mat.stainless, { cast: false }); // Coffee apparatus
      addBox(cabG, mainX - mainW * 0.34, 0.896, zOff - 0.02, 0.24, 0.18, 0.22, f14Mat.darkCharcoal, { cast: false }); // Small printer

      // Upper 4-door black-framed smoked-amber backlit display vitrine (CATAN/CLUE boxes, framed certificates, books!)
      addBox(cabG, mainX, 1.62, zOff + cabD * 0.42, mainW, 1.04, 0.04, r10ShelfBackMat, { cast: false });
      addBox(cabG, mainX, 1.62, zOff, mainW, 0.028, cabD, f14Mat.darkCharcoal);
      addBox(cabG, mainX, 2.14, zOff, mainW, 0.024, cabD - 0.06, f14Mat.walnutWall, { cast: false });
      addBox(cabG, mainX, 2.63, zOff, mainW, 0.03, cabD, f14Mat.darkCharcoal);
      // Warm interior LED shelf strip
      addBox(cabG, mainX, 2.59, zOff - 0.04, mainW - 0.08, 0.014, 0.03, f14Mat.warmLed, { cast: false });
      // Board game boxes (CATAN red/amber box + Clue) on upper shelf, framed awards & books on lower shelf
      addBox(cabG, mainX + mainW * 0.32, 2.17, zOff + 0.02, 0.28, 0.18, 0.12, f14Mat.redLeather, { cast: false });
      addBox(cabG, mainX - mainW * 0.22, 2.17, zOff + 0.02, 0.16, 0.22, 0.10, f14Mat.goldMetal, { cast: false });
      for (const fx of [0.34, 0.14]) {
        addBox(cabG, mainX + mainW * fx, 1.65, zOff + 0.04, 0.20, 0.28, 0.03, f14Mat.goldMetal, { cast: false });
      }
      const bookCols = ["#2447b0", "#b8322c", "#d9a236", "#2b6e52", "#e8e3d8"];
      for (let b = 0; b < 5; b++) {
        addBox(cabG, mainX - mainW * 0.06 - b * 0.055, 1.65, zOff + 0.02, 0.042, 0.22 + (b % 2) * 0.04, 0.16,
          new THREE.MeshStandardMaterial({ color: bookCols[b], roughness: 0.65 }), { cast: false });
      }
      // 4 slim matte-black door mullions + smoked-amber glass doors
      for (let d = 0; d <= 4; d++) {
        const dx = mainX - mainW * 0.5 + (d / 4) * mainW;
        addBox(cabG, dx, 1.62, zOff - cabD * 0.5, 0.024, 1.04, 0.024, f14Mat.darkCharcoal, { cast: false });
      }
      addBox(cabG, mainX, 1.65, zOff - cabD * 0.5 + 0.004, mainW - 0.04, 0.98, 0.012, r10AmberGlassMat, { cast: false });

      root.add(cabG);
      colliders.push({ x: (cx0 + cx1) * 0.5, z: (cz0 + cz1) * 0.5 - 0.30, hw: 0.96, hd: 0.32 });
    }

    // Helper for Room 10's photorealistic 4-seat Cyan Workstation Islands (smoked-acrylic dividers, white-stand monitors, rolling pedestals, twin linear LEDs)
    const addRoom10CyanIsland = (uC, vC, rotY, { horizontal = true, pedEnd = 1 } = {}) => {
      const g = new THREE.Group();
      g.position.set(X(uC), 0.02, Z(vC));
      g.rotation.y = rotY;
      const w = horizontal ? 2.64 : 1.44;
      const d = horizontal ? 1.44 : 2.58;
      // Matte sky-cyan tabletop (with crisp two-desk seam)
      addBox(g, 0, 0.72, 0, w, 0.042, d, r10CyanTopMat);
      // Black steel A-frame angled legs
      const legSpan = horizontal ? w * 0.44 : d * 0.44;
      for (const s of [-1, 1]) {
        if (horizontal) {
          addBox(g, s * legSpan, 0, -d * 0.36, 0.055, 0.72, 0.055, f14Mat.darkCharcoal);
          addBox(g, s * legSpan, 0, d * 0.36, 0.055, 0.72, 0.055, f14Mat.darkCharcoal);
          addBox(g, s * legSpan, 0.66, 0, 0.045, 0.05, d * 0.78, f14Mat.darkCharcoal, { cast: false });
        } else {
          addBox(g, -w * 0.36, 0, s * legSpan, 0.055, 0.72, 0.055, f14Mat.darkCharcoal);
          addBox(g, w * 0.36, 0, s * legSpan, 0.055, 0.72, 0.055, f14Mat.darkCharcoal);
          addBox(g, 0, 0.66, s * legSpan, w * 0.78, 0.05, 0.045, f14Mat.darkCharcoal, { cast: false });
        }
      }
      // Dark smoked-acrylic centerline privacy dividers + black clamps
      if (horizontal) {
        addBox(g, 0, 0.762, 0, w - 0.16, 0.34, 0.018, r10AcrylicMat, { cast: false });
        for (const cx of [-w * 0.36, 0, w * 0.36]) {
          addBox(g, cx, 0.762, 0, 0.04, 0.06, 0.042, f14Mat.darkCharcoal, { cast: false });
        }
        // Central twin matte-grey 3-drawer rolling pedestals between seats + black mesh waste bin at East end
        addBox(g, 0, 0.0, -0.34, 0.38, 0.56, 0.46, r10PedMat);
        addBox(g, 0, 0.0, 0.34, 0.38, 0.56, 0.46, r10PedMat);
        const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.085, 0.28, 12), f14Mat.darkCharcoal);
        bin.position.set(w * 0.44, 0.14, -d * 0.38);
        g.add(bin);
        // 4 workstations (2 North facing SSW + 2 South facing NNE) with black monitors, white stands, laptops & tumblers
        for (const sx of [-w * 0.25, w * 0.25]) {
          // North seat (facing +Z)
          addBox(g, sx - 0.06, 0.764, -0.22, 0.18, 0.014, 0.16, f14Mat.whiteMat, { cast: false });
          addBox(g, sx - 0.06, 0.778, -0.20, 0.036, 0.14, 0.025, f14Mat.whiteMat, { cast: false });
          addBox(g, sx - 0.06, 0.88, -0.18, 0.48, 0.29, 0.028, f14Mat.screenDark);
          addBox(g, sx - 0.06, 0.90, -0.196, 0.44, 0.25, 0.008, f14Mat.screenGlow, { cast: false });
          addBox(g, sx + 0.30, 0.764, -0.32, 0.26, 0.018, 0.19, f14Mat.darkCharcoal, { cast: false }); // Laptop base
          addF14MeshRedChair(g, sx, -d * 0.5 - 0.34, 0);
          // South seat (facing -Z)
          addBox(g, sx + 0.06, 0.764, 0.22, 0.18, 0.014, 0.16, f14Mat.whiteMat, { cast: false });
          addBox(g, sx + 0.06, 0.778, 0.20, 0.036, 0.14, 0.025, f14Mat.whiteMat, { cast: false });
          addBox(g, sx + 0.06, 0.88, 0.18, 0.48, 0.29, 0.028, f14Mat.screenDark);
          addBox(g, sx + 0.06, 0.90, 0.196, 0.44, 0.25, 0.008, f14Mat.screenGlow, { cast: false });
          const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.034, 0.16, 10), f14Mat.whiteMat);
          mug.position.set(sx - 0.26, 0.84, 0.34);
          g.add(mug);
          addF14MeshRedChair(g, sx, d * 0.5 + 0.34, Math.PI);
        }
        // Two parallel slim white suspended linear LED light bars (exact match to Photo 4!)
        for (const bx of [-0.72, 0.72]) {
          addBox(g, bx, 2.74, 0, 1.18, 0.06, 0.075, f14Mat.whiteMat, { cast: false });
          addBox(g, bx, 2.728, 0, 1.14, 0.018, 0.055, f14Mat.ledBar, { cast: false });
          for (const ws of [-0.46, 0.46]) {
            const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, WALL_H - 2.80, 4), f14Mat.chrome);
            wire.position.set(bx + ws, 2.80 + (WALL_H - 2.80) * 0.5, 0);
            g.add(wire);
          }
        }
      } else {
        addBox(g, 0, 0.762, 0, 0.018, 0.34, d - 0.16, r10AcrylicMat, { cast: false });
        for (const cz of [-d * 0.36, 0, d * 0.36]) {
          addBox(g, 0, 0.762, cz, 0.042, 0.06, 0.04, f14Mat.darkCharcoal, { cast: false });
        }
        // Twin side-by-side matte-grey 3-drawer rolling pedestals at the South aisle end + black mesh waste bin (Photo 5!)
        addBox(g, -0.26, 0.0, pedEnd * (d * 0.5 + 0.22), 0.38, 0.58, 0.44, r10PedMat);
        addBox(g, 0.26, 0.0, pedEnd * (d * 0.5 + 0.22), 0.38, 0.58, 0.44, r10PedMat);
        const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.085, 0.28, 12), f14Mat.darkCharcoal);
        bin.position.set(0.60, 0.14, pedEnd * (d * 0.5 + 0.30));
        g.add(bin);
        // 4 workstations (2 West facing East + 2 East facing West)
        for (const sz of [-d * 0.25, d * 0.25]) {
          // West seat (facing +X)
          addBox(g, -0.22, 0.764, sz, 0.16, 0.014, 0.18, f14Mat.whiteMat, { cast: false });
          addBox(g, -0.20, 0.778, sz, 0.025, 0.14, 0.036, f14Mat.whiteMat, { cast: false });
          addBox(g, -0.18, 0.88, sz, 0.028, 0.29, 0.48, f14Mat.screenDark);
          addBox(g, -0.196, 0.90, sz, 0.008, 0.25, 0.44, f14Mat.screenGlow, { cast: false });
          addF14MeshRedChair(g, -w * 0.5 - 0.34, sz, Math.PI * 0.5);
          // East seat (facing -X)
          addBox(g, 0.22, 0.764, sz, 0.16, 0.014, 0.18, f14Mat.whiteMat, { cast: false });
          addBox(g, 0.20, 0.778, sz, 0.025, 0.14, 0.036, f14Mat.whiteMat, { cast: false });
          addBox(g, 0.18, 0.88, sz, 0.028, 0.29, 0.48, f14Mat.screenDark);
          addBox(g, 0.196, 0.90, sz, 0.008, 0.25, 0.44, f14Mat.screenGlow, { cast: false });
          const tumbler = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.22, 10), f14Mat.whiteMat);
          tumbler.position.set(0.32, 0.87, sz + 0.30);
          g.add(tumbler);
          addF14MeshRedChair(g, w * 0.5 + 0.34, sz, -Math.PI * 0.5);
        }
        // Two parallel slim white suspended linear LED light bars running N-S (exact match to Photo 2!)
        for (const bz of [-0.72, 0.72]) {
          addBox(g, 0, 2.74, bz, 0.075, 0.06, 1.18, f14Mat.whiteMat, { cast: false });
          addBox(g, 0, 2.728, bz, 0.055, 0.018, 1.14, f14Mat.ledBar, { cast: false });
          for (const ws of [-0.46, 0.46]) {
            const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, WALL_H - 2.80, 4), f14Mat.chrome);
            wire.position.set(0, 2.80 + (WALL_H - 2.80) * 0.5, bz + ws);
            g.add(wire);
          }
        }
      }
      root.add(g);
    };

    // Finance #1 (NW Wing, Photos 2 & 5): 4-seat N-S cyan workstation island beside u=94 taupe-banded wall & smoked-glass cabinetry
    addRoom10CyanIsland(117, 178, 0, { horizontal: false, pedEnd: 1 });
    colliders.push({ x: X(117), z: Z(178), hw: 0.78, hd: 1.48 });

    // Finance #2 (SW Corner Window Nook, Photos 3, 4 & 5): Matte Charcoal Sit-Stand T-Leg Executive Desk + Red Leather Chair + Oversized Red Faceted Felt Pendant!
    {
      const exX = X(141);
      const exZ = Z(236);
      const exG = new THREE.Group();
      exG.position.set(exX, 0.02, exZ);
      // Long axis runs North-South parallel to West step-out window; red executive chair sits on West window side (-X) facing East (+X) into the room!
      const deskLen = 1.60;
      const deskDep = 0.78;
      // Matte dark charcoal tabletop
      addBox(exG, 0, 0.73, 0, deskDep, 0.044, deskLen, f14Mat.slateDesk);
      // Wide charcoal sit-stand T-leg floor bars + rectangular height-adjustable columns
      for (const lz of [-deskLen * 0.43, deskLen * 0.43]) {
        addBox(exG, 0, 0.0, lz, 0.66, 0.032, 0.075, f14Mat.darkCharcoal);
        addBox(exG, 0, 0.032, lz, 0.065, 0.70, 0.09, f14Mat.darkCharcoal);
      }
      // Matte dark-grey rolling pedestal tucked neatly under South end
      addBox(exG, 0.04, 0.0, deskLen * 0.30, 0.44, 0.58, 0.38, r10PedMat);
      // Iconic white-backed Dell widescreen monitor on silver stand facing the red chair (white back faces East into the room!)
      addBox(exG, 0.14, 0.774, -0.04, 0.18, 0.014, 0.22, f14Mat.chrome, { cast: false });
      addBox(exG, 0.18, 0.788, -0.04, 0.028, 0.18, 0.055, f14Mat.chrome, { cast: false });
      addBox(exG, 0.15, 0.89, -0.04, 0.024, 0.33, 0.56, f14Mat.whiteMat); // Clean white Dell monitor rear casing
      addBox(exG, 0.134, 0.905, -0.04, 0.01, 0.30, 0.53, f14Mat.screenDark, { cast: false }); // Black display screen facing West
      // Open black laptop on silver angled riser stand + 2 ceramic coffee mugs (exact details from Photos 3 & 4!)
      addBox(exG, 0.12, 0.774, 0.38, 0.22, 0.08, 0.28, f14Mat.chrome, { cast: false });
      addBox(exG, 0.08, 0.84, 0.38, 0.22, 0.018, 0.30, f14Mat.darkCharcoal, { rotZ: -0.25, cast: false });
      for (const mz of [0.58, 0.68]) {
        const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.034, 0.095, 10), f14Mat.whiteMat);
        mug.position.set(0.22, 0.822, mz);
        exG.add(mug);
      }
      // Tall crimson-red high-back leather executive chair on West window side (-X) facing East (+X) + patterned lumbar cushion!
      addF14ExecRedChair(exG, -deskDep * 0.5 - 0.34, 0.04, Math.PI * 0.5);
      addBox(exG, -deskDep * 0.5 - 0.44, 0.50, 0.04, 0.07, 0.16, 0.38,
        new THREE.MeshStandardMaterial({ color: "#b6a27a", roughness: 0.85 }), { cast: false });
      root.add(exG);
      colliders.push({ x: exX, z: exZ, hw: 0.46, hd: 0.82 });

      // Signature Oversized Crimson-Red Octagonal Faceted Felt Acoustic Pendant Lamp directly above Executive Desk (Photos 3, 4 & 5!)
      const pG = new THREE.Group();
      const pendY = 2.28;
      pG.position.set(exX - 0.08, pendY, exZ);
      const feltRedMat = new THREE.MeshStandardMaterial({ color: "#8c242e", roughness: 0.94, flatShading: true });
      const feltSeamMat = new THREE.MeshStandardMaterial({ color: "#c6c4c0", roughness: 0.88 });
      const feltGlowMat = new THREE.MeshStandardMaterial({
        map: feltGoldTex,
        color: "#ffe49c",
        emissive: "#f4bd46",
        emissiveMap: feltGoldTex,
        emissiveIntensity: 0.88,
        roughness: 0.74,
        side: THREE.DoubleSide,
      });
      // Dual slim dark suspension cords up to ceiling canopy
      const cordH = Math.max(0.25, WALL_H - pendY - 0.42);
      for (const czC of [-0.06, 0.06]) {
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, cordH, 6), f14Mat.darkCharcoal);
        cord.position.set(0, 0.42 + cordH * 0.5, czC);
        pG.add(cord);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.03, 8), f14Mat.darkCharcoal);
        cap.position.set(0, WALL_H - pendY - 0.02, czC);
        pG.add(cap);
      }
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.62, 0.32, 8), feltRedMat);
      crown.position.y = 0.25;
      crown.castShadow = true;
      pG.add(crown);
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.58, 0.12, 8), feltRedMat);
      skirt.position.y = 0.03;
      skirt.castShadow = true;
      pG.add(skirt);
      // 8 crisp pale-grey stitched ridge seams along the octagonal crimson felt panels
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.44, 0.024), feltSeamMat);
        rib.position.set(Math.cos(a) * 0.41, 0.23, Math.sin(a) * 0.41);
        rib.rotation.order = "YXZ";
        rib.rotation.set(0, -a, 0.78);
        pG.add(rib);
      }
      // Warm glowing golden-cream faceted underside diffuser
      const underCone = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.56, 0.14, 8, 1, true), feltGlowMat);
      underCone.position.y = 0.04;
      pG.add(underCone);
      const underCap = new THREE.Mesh(new THREE.CircleGeometry(0.22, 8), feltGlowMat);
      underCap.rotation.x = Math.PI * 0.5;
      underCap.position.y = 0.10;
      pG.add(underCap);
      root.add(pG);
    }

    // Finance #3 (SE Wing, Photo 4): 4-seat Cyan Workstation Island aligned WSW-ENE parallel to South panoramic windows & perpendicular to East glass!
    addRoom10CyanIsland(180, 247, facadeRotY, { horizontal: true });
    colliders.push({ x: X(180), z: Z(247), hw: 1.32, hd: 0.84 });

    // Identical Slouchy Crimson-Red Plush Bean Bag placed right at the user's blue arrow location inside the NE glass corner (Photos 1, 4 & 5!)
    addSlouchyBeanBag(root, X(166), Z(211), 2.45, "#b52d26");

    // Walk-Mode Ceiling Details inside Room 10 (strictly inside roofCapGroup!): 2 recessed 4-way white HVAC cassettes, sensor dome & paired downlights
    for (const [hu, hv] of [[126, 178], [166, 232]]) {
      addBox(roofCapGroup, X(hu), WALL_H - 0.10, Z(hv), 0.76, 0.04, 0.76, f14Mat.whiteMat, { cast: false });
      addBox(roofCapGroup, X(hu), WALL_H - 0.106, Z(hv), 0.52, 0.016, 0.52, f14Mat.greigeWall, { cast: false });
    }
    const smokeSensor = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.05, 14), f14Mat.whiteMat);
    smokeSensor.position.set(X(158), WALL_H - 0.10, Z(222));
    roofCapGroup.add(smokeSensor);
    for (const [du, dv] of [
      [104, 166], [104, 194], [116, 206], [140, 218], [164, 212], [186, 224], [150, 244], [188, 256],
    ]) {
      const dl = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 10), f14Mat.warmLed);
      dl.position.set(X(du), WALL_H - 0.08, Z(dv));
      roofCapGroup.add(dl);
    }
  }

  // Room 11 — SW Lounge (u: 34..94, v: 152..212): Sofa on East partition facing West + 2 armchairs on West wall facing East
  addSofa(root, X(84), Z(180), 2.35, 0.72, "#4b5972", "W");
  addSofa(root, X(56), Z(165), 0.86, 0.84, "#b6875c", "E");
  addSofa(root, X(56), Z(190), 0.86, 0.84, "#b6875c", "E");
  addBox(root, X(70), 0.02, Z(178), 0.62, 0.42, 1.15, f14Mat.walnutWall);
  addPlant(root, X(42), Z(156), 1.18, "#2b2f36");

  // ── 11. Room 3 — Open Office Studio (EXACT 10 CAD Desk Groups = 30 Desks & 30 Chairs!) ─
  // 3A: Photorealistic 6-Seat Cyan Workstation Island directly in front of Room 10's 4-Bay Glass & kissing the 3D Blue Mural Wall (Photo 3!)
  {
    const iW = 4.20;
    const iD = 1.44;
    const iX = X(152) + 0.12 + iW * 0.5; // West edge sits cleanly 5cm from 3D blue mural relief; East end leaves ~1.0m aisle before Zone 13!
    const iZ = Z(171);
    const desk3AG = new THREE.Group();
    desk3AG.position.set(iX, 0.02, iZ);

    const topCyanMat = new THREE.MeshStandardMaterial({ color: "#5ec0d6", roughness: 0.40, metalness: 0.04 });
    const blackLegMat = new THREE.MeshStandardMaterial({ color: "#191c20", roughness: 0.36, metalness: 0.54 });
    const pedBodyMat = new THREE.MeshStandardMaterial({ color: "#686d73", roughness: 0.46, metalness: 0.20 });
    const pedTopMat = new THREE.MeshStandardMaterial({ color: "#9da2a8", roughness: 0.42, metalness: 0.16 });
    const pedSeamMat = new THREE.MeshStandardMaterial({ color: "#2d3136", roughness: 0.72 });
    const smokedDivMat = new THREE.MeshStandardMaterial({
      color: "#222931",
      transparent: true,
      opacity: 0.44,
      roughness: 0.12,
      metalness: 0.14,
    });
    const dellBackWhiteMat = new THREE.MeshStandardMaterial({ color: "#e6e8eb", roughness: 0.38, metalness: 0.08 });
    const dellBackBlackMat = new THREE.MeshStandardMaterial({ color: "#1b1e23", roughness: 0.34, metalness: 0.18 });
    const mugWhiteMat = new THREE.MeshStandardMaterial({ color: "#f2f0ec", roughness: 0.26 });

    // 1. Continuous Matte Sky-Cyan Tabletop (3 paired workstation modules) + subtle black module seam lines
    addBox(desk3AG, 0, 0.73, 0, iW, 0.036, iD, topCyanMat);
    for (const sx of [-iW / 6, iW / 6]) {
      addBox(desk3AG, sx, 0.749, 0, 0.008, 0.004, iD + 0.002, pedSeamMat, { cast: false });
    }
    addBox(desk3AG, 0, 0.749, 0, iW + 0.002, 0.004, 0.014, pedSeamMat, { cast: false });
    // Recessed central under-desk steel cable tray spine
    addBox(desk3AG, 0, 0.62, 0, iW - 0.18, 0.075, 0.20, blackLegMat, { cast: false });

    // 2. Signature Matte-Black Angled A-Frame / V-Legs (4 structural pairs matching Photo 3!)
    for (const lx of [-iW * 0.47, -iW * 0.165, +iW * 0.165, +iW * 0.47]) {
      // Crossbeam directly under tabletop
      addBox(desk3AG, lx, 0.695, 0, 0.044, 0.036, iD - 0.10, blackLegMat, { cast: false });
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.73, 0.044), blackLegMat);
        leg.position.set(lx, 0.365, side * (iD * 0.34));
        leg.rotation.x = side * -0.22;
        leg.castShadow = true;
        desk3AG.add(leg);
      }
    }

    // 3. Smoked Translucent Acrylic Privacy Dividers + Chrome Mounting Clips along central spine
    for (let b = 0; b < 3; b++) {
      const bx = -iW / 3 + b * (iW / 3);
      addBox(desk3AG, bx, 0.77, 0, iW / 3 - 0.08, 0.34, 0.012, smokedDivMat, { cast: false });
      for (const cx of [-0.42, 0.42]) {
        addBox(desk3AG, bx + cx, 0.755, 0, 0.04, 0.04, 0.032, f14Mat.chrome, { cast: false });
      }
    }

    // 4. Matte-Grey 3-Drawer Rolling Pedestals (4 units matching exact Photo 3 placement, including protruding East-end pedestal!)
    const addRollingPedestal = (px, pz, facingZ = -1) => {
      const pG = new THREE.Group();
      pG.position.set(px, 0, pz);
      if (facingZ > 0) pG.rotation.y = Math.PI;
      // 4 recessed casters
      addBox(pG, 0, 0.0, 0, 0.36, 0.032, 0.48, blackLegMat, { cast: false });
      // Metallic matte-grey cabinet carcass + lighter metallic-silver bevel top
      addBox(pG, 0, 0.032, 0, 0.40, 0.56, 0.54, pedBodyMat);
      addBox(pG, 0, 0.592, 0, 0.404, 0.018, 0.544, pedTopMat);
      // 3 crisp drawer fronts (top shallow pencil drawer, mid medium drawer, bottom tall file drawer) + tiny digital lock
      for (const [dy, dh] of [[0.47, 0.11], [0.32, 0.14], [0.05, 0.255]]) {
        addBox(pG, 0, dy, -0.273, 0.388, dh, 0.008, pedBodyMat, { cast: false });
        addBox(pG, 0, dy + dh + 0.003, -0.274, 0.39, 0.006, 0.006, pedSeamMat, { cast: false });
      }
      addBox(pG, -0.11, 0.535, -0.28, 0.055, 0.022, 0.008, blackLegMat, { cast: false }); // Top-right digital keypad lock
      desk3AG.add(pG);
    };
    addRollingPedestal(+iW * 0.5 + 0.08, -0.52, -1); // Protruding East-end pedestal (far-left in Photo 3!)
    addRollingPedestal(+0.08, -0.44, -1);            // Center-North rolling pedestal
    addRollingPedestal(-0.92, -0.44, -1);            // West-Center rolling pedestal
    addRollingPedestal(-1.12, +0.44, +1);            // South-West rolling pedestal

    // 5. Black Mesh Office Waste Bins + Under-Desk PC Tower at West Corner (Photo 3!)
    for (const [bx, bz] of [[+0.44, -0.54], [-0.42, +0.52]]) {
      const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.092, 0.29, 12), blackLegMat);
      bin.position.set(bx, 0.145, bz);
      bin.castShadow = true;
      desk3AG.add(bin);
    }
    // Under-desk black PC tower tucked cleanly against the West mural wall (far-right under desk in Photo 3!)
    addBox(desk3AG, -iW * 0.44, 0.02, -0.46, 0.21, 0.45, 0.44, dellBackBlackMat);

    // 6. Photorealistic Dell Monitors, Black Dell Precision Desktop PC Tower, Laptop, Rubik's Cube & Desk Props!
    const addDellMonitor = (mx, mz, facingZ, { w = 0.54, h = 0.33, whiteBack = false, yaw = 0 } = {}) => {
      const mG = new THREE.Group();
      mG.position.set(mx, 0.766, mz);
      mG.rotation.y = (facingZ > 0 ? 0 : Math.PI) + yaw;
      // Silver flat rectangular base + slim vertical stand
      addBox(mG, 0, 0, 0.01, 0.21, 0.012, 0.16, f14Mat.stainless, { cast: false });
      addBox(mG, 0, 0.012, -0.02, 0.055, 0.14, 0.03, f14Mat.stainless, { cast: false });
      // Thin-bezel black screen face + matte-white or matte-black back shell with subtle silver DELL badge
      addBox(mG, 0, 0.12, 0.008, w, h, 0.014, f14Mat.screenDark);
      addBox(mG, 0, 0.135, 0.017, w - 0.022, h - 0.028, 0.004, f14Mat.screenGlow, { cast: false });
      addBox(mG, 0, 0.125, -0.005, w - 0.01, h - 0.01, 0.014, whiteBack ? dellBackWhiteMat : dellBackBlackMat, { cast: false });
      const logo = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.005, 12), f14Mat.chrome);
      logo.rotation.x = Math.PI * 0.5;
      logo.position.set(0, 0.125 + h * 0.56, -0.013);
      mG.add(logo);
      desk3AG.add(mG);
    };

    // North-East Seat (Left in Photo 3): Black Dell Precision Tower on desktop + Dual Wide Black Monitors + Keyboard/Mouse + Mug
    addBox(desk3AG, +iW * 0.44, 0.766, -0.44, 0.18, 0.39, 0.36, dellBackBlackMat); // Dell Precision PC Tower!
    const towerBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.006, 10), f14Mat.chrome);
    towerBadge.rotation.x = Math.PI * 0.5;
    towerBadge.position.set(+iW * 0.44, 0.90, -0.622);
    desk3AG.add(towerBadge);
    addDellMonitor(+1.42, -0.25, -1, { w: 0.54, h: 0.33, yaw: -0.05 });
    addDellMonitor(+0.84, -0.25, -1, { w: 0.54, h: 0.33, yaw: 0.05 });
    addBox(desk3AG, +1.12, 0.768, -0.54, 0.42, 0.014, 0.14, f14Mat.darkCharcoal, { cast: false }); // Keyboard
    addBox(desk3AG, +0.76, 0.768, -0.54, 0.06, 0.02, 0.09, f14Mat.darkCharcoal, { cast: false });  // Mouse
    addBox(desk3AG, +1.20, 0.767, -0.60, 0.24, 0.004, 0.18, f14Mat.whiteMat, { cast: false });     // Paper sheet

    // North-Center Seat (Center in Photo 3): Single Black Dell Monitor + Open Laptop + White Mug + Colorful 3x3 Rubik's Cube!
    addDellMonitor(+0.12, -0.24, -1, { w: 0.48, h: 0.31, yaw: 0.12 });
    // Open black laptop slightly to the right (West)
    addBox(desk3AG, -0.34, 0.768, -0.48, 0.32, 0.014, 0.22, f14Mat.darkCharcoal, { cast: false });
    const lapScr = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.21, 0.010), f14Mat.screenDark);
    lapScr.position.set(-0.34, 0.87, -0.37);
    lapScr.rotation.x = 0.18;
    desk3AG.add(lapScr);
    // White ceramic mug + Colorful 3x3 Rubik's cube (iconic Photo 3 desk detail!)
    const mug1 = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.036, 0.092, 12), mugWhiteMat);
    mug1.position.set(-0.14, 0.812, -0.46);
    desk3AG.add(mug1);
    const rubikColors = ["#e53935", "#fdd835", "#1e88e5", "#43a047", "#fb8c00", "#f5f5f5"];
    const rubikG = new THREE.Group();
    rubikG.position.set(+0.40, 0.794, -0.18);
    rubikG.rotation.y = 0.28;
    addBox(rubikG, 0, -0.028, 0, 0.058, 0.058, 0.058, f14Mat.darkCharcoal, { cast: false });
    for (let ry = 0; ry < 3; ry++) {
      for (let rx = 0; rx < 3; rx++) {
        const cMat = new THREE.MeshStandardMaterial({ color: rubikColors[(rx * 3 + ry) % rubikColors.length], roughness: 0.25 });
        addBox(rubikG, -0.019 + rx * 0.019, -0.020 + ry * 0.019, -0.030, 0.015, 0.015, 0.003, cMat, { cast: false });
      }
    }
    desk3AG.add(rubikG);

    // North-West Seat (Right in Photo 3, right against Blue Mural): Large Tilted Monitor + Silver Laptop Stand + Keyboard + Water Bottle
    addDellMonitor(-1.26, -0.25, -1, { w: 0.56, h: 0.34, yaw: -0.10 });
    addBox(desk3AG, -0.92, 0.768, -0.38, 0.22, 0.012, 0.20, f14Mat.chrome, { cast: false }); // Angled silver laptop stand
    addBox(desk3AG, -1.36, 0.768, -0.54, 0.40, 0.014, 0.14, f14Mat.darkCharcoal, { cast: false });
    const bottle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.034, 0.21, 10),
      new THREE.MeshStandardMaterial({ color: "#b6e6f5", transparent: true, opacity: 0.72, roughness: 0.12 }),
    );
    bottle.position.set(-1.74, 0.87, -0.40);
    desk3AG.add(bottle);

    // South Row (3 seats facing Room 10's 4-bay glass, with iconic white-backed & black-backed Dell monitors visible over divider!)
    addDellMonitor(+1.32, +0.23, +1, { w: 0.54, h: 0.33, whiteBack: false });
    addDellMonitor(+0.78, +0.23, +1, { w: 0.54, h: 0.33, whiteBack: true });
    addDellMonitor(+0.02, +0.23, +1, { w: 0.52, h: 0.32, whiteBack: true });
    addDellMonitor(-0.82, +0.23, +1, { w: 0.54, h: 0.33, whiteBack: false });
    addDellMonitor(-1.42, +0.23, +1, { w: 0.52, h: 0.32, whiteBack: false });
    for (const sx of [+1.12, 0.0, -1.24]) {
      addBox(desk3AG, sx, 0.768, +0.52, 0.40, 0.014, 0.14, f14Mat.darkCharcoal, { cast: false });
    }

    // 7. Six Bright Red-Seated Black-Mesh Swivel Chairs (3 North, 3 South — naturally slightly staggered like Photo 3!)
    for (const [cx, cz, cyaw] of [
      [+1.16, -0.94, +0.16], [+0.02, -0.90, -0.10], [-1.32, -0.92, +0.14],
      [+1.14, +0.92, Math.PI - 0.12], [-0.04, +0.94, Math.PI + 0.08], [-1.28, +0.92, Math.PI - 0.10],
    ]) {
      addF14MeshRedChair(desk3AG, cx, cz, cyaw);
    }

    // 8. Three Aligned Suspended Slim White Linear LED Light Bars overhead (exact match to Photo 3 & Photo 5!)
    for (let b = 0; b < 3; b++) {
      const lx = -iW / 3 + b * (iW / 3);
      const barL = 1.24;
      const barY = 2.38;
      addBox(desk3AG, lx, barY, 0, barL, 0.058, 0.072, f14Mat.whiteMat, { cast: false });
      addBox(desk3AG, lx, barY - 0.008, 0, barL - 0.02, 0.014, 0.062, f14Mat.ledBar, { cast: false });
      for (const rx of [-barL * 0.40, +barL * 0.40]) {
        const wireH = WALL_H - barY - 0.05;
        const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, wireH, 5), f14Mat.chrome);
        wire.position.set(lx + rx, barY + 0.05 + wireH * 0.5, 0);
        desk3AG.add(wire);
      }
    }

    root.add(desk3AG);
    colliders.push({ x: iX, z: iZ, hw: iW * 0.5 + 0.18, hd: iD * 0.5 + 0.10 });
  }

  // 3B: Small horizontal (E-W) 2-seat cyan pod (u=222, v=220) — 2 desks, 2 chairs (1 North, 1 South)
  addF14WorkstationIsland(root, X(222), Z(220), 1.40, 1.44, 0, 1, 1, { horizontal: true, topMat: f14Mat.cyanDesk, hasLinearLight: false });
  colliders.push({ x: X(222), z: Z(220), hw: 0.76, hd: 0.78 });

  // 3C: West angled window 2-seat pod (u=240, v=266) — 2 desks, 2 chairs (1 WNW, 1 ESE)
  addF14WorkstationIsland(root, X(240), Z(266), 1.40, 1.44, facadeRotY, 1, 1, { horizontal: false, topMat: f14Mat.cyanDesk, hasLinearLight: false });
  colliders.push({ x: X(240), z: Z(266), hw: 0.78, hd: 0.78 });

  // 3D: Center-West angled 3-desk T-cluster — 2-seat pod (u=286, v=256) + attached window desk (u=280, v=273) = 3 desks, 3 chairs
  addF14WorkstationIsland(root, X(286), Z(256), 1.40, 1.44, facadeRotY, 1, 1, { horizontal: false, topMat: f14Mat.cyanDesk, hasLinearLight: false });
  addF14ExecDesk(root, X(280), Z(273), 1.44, 0.76, facadeRotY, "S");
  colliders.push({ x: X(284), z: Z(262), hw: 0.86, hd: 1.25 });

  // 3E: Center-East angled window 2-seat pod (u=336, v=292) — 2 desks, 2 chairs (1 WNW, 1 ESE)
  addF14WorkstationIsland(root, X(336), Z(292), 1.40, 1.44, facadeRotY, 1, 1, { horizontal: false, topMat: f14Mat.cyanDesk, hasLinearLight: false });
  colliders.push({ x: X(336), z: Z(292), hw: 0.78, hd: 0.78 });

  // 3F: Center-South single window desk (u=376, v=308) — 1 desk, 1 chair (South facing NNE)
  addF14ExecDesk(root, X(376), Z(308), 1.48, 0.78, facadeRotY, "S");
  addFacetedFeltPendant(root, X(376), Z(308), 2.52, { scale: 0.96 });
  colliders.push({ x: X(376), z: Z(308), hw: 0.80, hd: 0.46 });

  // 3G: Large center-east angled 6-seat cyan workstation island (u=352, v=244) — 6 desks, 6 chairs (3 WNW, 3 ESE)
  addF14WorkstationIsland(root, X(352), Z(244), 1.40, 4.15, facadeRotY, 3, 3, { horizontal: false, topMat: f14Mat.cyanDesk });
  colliders.push({ x: X(352), z: Z(244), hw: 1.05, hd: 2.05 });

  // 3H: Large east angled 6-seat cyan workstation island (u=392, v=256) — 6 desks, 6 chairs (3 WNW, 3 ESE)
  addF14WorkstationIsland(root, X(392), Z(256), 1.40, 4.15, facadeRotY, 3, 3, { horizontal: false, topMat: f14Mat.cyanDesk });
  colliders.push({ x: X(392), z: Z(256), hw: 1.05, hd: 2.05 });

  // 3I: East window single executive desk #2 (u=434, v=244) — 1 desk, 1 chair (N-S long axis, chair on East facing West)
  addF14ExecDesk(root, X(434), Z(244), 1.56, 0.80, Math.PI * 0.5, "S");
  addFacetedFeltPendant(root, X(434), Z(244), 2.52, { scale: 0.96 });
  colliders.push({ x: X(434), z: Z(244), hw: 0.46, hd: 0.82 });

  // 3J: SE corner L-shaped executive desk #1 (u=420, v=286) — 1 desk, 1 chair (West return wing extending SSW, chair in SE crook)
  addF14ExecDesk(root, X(420), Z(286), 1.68, 0.82, facadeRotY, "S", { isL: true, lSide: -1 });
  addFacetedFeltPendant(root, X(420), Z(286), 2.52, { scale: 1.02 });
  colliders.push({ x: X(420), z: Z(286), hw: 0.92, hd: 0.72 });

  // ── 12. ALL 16 CAD Structural Columns, SE Maroon Column, 5-Ball Bronze Lamp & Vase ─
  // (Column C7 [215, 123] = Two-Tone Central Maroon Column in Section 5; Column C6 [126, 123] = Dark Charcoal-Slate Kitchen Column in Section 2!)
  const cadGreyColumns = [
    // North perimeter row (v = 28)
    [36, 28], [215, 28], [311, 28], [434, 28],
    // Middle structural row (v = 123) — [311, 123] inside Reception monolith; [126, 123] custom Kitchen column
    [36, 123], [434, 123],
    // South-mid structural row
    [36, 194], [126, 218], [215, 248], [311, 216], [434, 216],
    // South window bay structural column
    [311, 274],
  ];
  const r4ColGreyMat = new THREE.MeshStandardMaterial({ color: "#797874", roughness: 0.72 });
  // Гадна хананд наалдсан баганууд гадна фасадаас цухуйхгүйн тулд дотогш шахна (бусад давхар шиг энгийн гадаргуу)
  const colHalf = 0.35;
  const colInset = 0.04;
  for (const [cu, cv] of cadGreyColumns) {
    const isBehindR4Col = cu === 311 && cv === 216;
    let cx = X(cu);
    let cz = Z(cv);
    if (cv <= 28) cz = Math.max(cz, Z(27) + colInset + colHalf); // North core wall
    if (cu <= 36) cx = Math.max(cx, X(32) + colInset + colHalf); // West wall
    if (cu >= 434 && cv <= 123) cx = Math.min(cx, X(434) - colInset - colHalf); // NE staircase East wall
    addBox(root, cx, 0.02, cz, 0.70, WALL_H * 0.94, 0.70, isBehindR4Col ? r4ColGreyMat : f14Mat.greigeWall);
    if (isBehindR4Col) {
      addBox(root, cx, 0.02, cz, 0.716, 0.078, 0.716, f14Mat.darkCharcoal, { cast: false });
    }
    colliders.push({ x: cx, z: cz, hw: 0.38, hd: 0.38 });
  }

  // 16th Column (C16: u=434, v=314) — SE Corner Deep-Maroon Paneled Column
  const marColX = X(434);
  const marColZ = Z(314);
  addBox(root, marColX, 0.02, marColZ, 0.72, WALL_H * 0.94, 0.72, f14Mat.maroonWall);
  colliders.push({ x: marColX, z: marColZ, hw: 0.40, hd: 0.40 });

  // Iconic 5-Stacked Glossy Bronze-Sphere Floor Lamp + Tall Champagne Drum Shade beside SE Maroon Column
  const lampX = X(446);
  const lampZ = Z(312);
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, 0.05, 18), f14Mat.bronzeBall);
  lampBase.position.set(lampX, 0.045, lampZ);
  root.add(lampBase);
  for (let b = 0; b < 5; b++) {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.115 - b * 0.004, 16, 12), f14Mat.bronzeBall);
    ball.position.set(lampX, 0.18 + b * 0.23, lampZ);
    ball.castShadow = true;
    root.add(ball);
  }
  const lampShade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.29, 0.42, 18, 1, true),
    new THREE.MeshStandardMaterial({ color: "#f3e2c4", emissive: "#ffdca0", emissiveIntensity: 0.68, side: THREE.DoubleSide }),
  );
  lampShade.position.set(lampX, 1.50, lampZ);
  root.add(lampShade);

  // Textured Stoneware Vase with Yellow Dried Flowers right beside the Floor Lamp
  const vaseX = X(448);
  const vaseZ = Z(302);
  const vase = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.56, 12), f14Mat.taupeCab);
  vase.position.set(vaseX, 0.30, vaseZ);
  vase.castShadow = true;
  root.add(vase);
  const driedBloomMat = new THREE.MeshStandardMaterial({ color: "#e5b842", roughness: 0.85 });
  for (const [ox, oy, oz] of [[0, 0.72, 0], [0.09, 0.66, 0.06], [-0.08, 0.68, -0.05]]) {
    const bloom = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 0), driedBloomMat);
    bloom.position.set(vaseX + ox, oy, vaseZ + oz);
    root.add(bloom);
  }

  // Accent potted plant near Lift/Reception corridor (old Kitchen plant at [142,116] replaced by sleek black tapered square planter in Section 2!)
  addPlant(root, X(300), Z(80), 1.05, "#2b2f36");

  // ── 13. Walk-Mode Architectural Ceiling Accents (strictly inside roofCapGroup!) ─
  for (const [au, av, r, rot] of [[340, 260, 3.0, 0.35], [220, 220, 2.6, -0.75]]) {
    const arc = new THREE.Mesh(new THREE.TorusGeometry(r, 0.045, 6, 28, Math.PI * 0.75), f14Mat.warmLed);
    arc.rotation.x = Math.PI * 0.5;
    arc.rotation.z = rot;
    arc.position.set(X(au), WALL_H - 0.10, Z(av));
    roofCapGroup.add(arc);
  }
  for (const [du, dv] of [
    [90, 104], [110, 104], [64, 52], [96, 56], [190, 108],
    [260, 118], [347, 102], [347, 82], [330, 184], [284, 188],
  ]) {
    const dl = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.02, 10), f14Mat.warmLed);
    dl.position.set(X(du), WALL_H - 0.10, Z(dv));
    roofCapGroup.add(dl);
  }

  root.add(frontGroup);
  root.add(roofCapGroup);
  holoGroup.visible = false;
  root.add(holoGroup);

  return {
    footprintPoly: basePoly,
    bounds: { w: 30.8, d: 29.8 },
    spawn: { x: X(347), z: Z(102), yaw: Math.PI },
    elevatorPos: { x: X(347), z: Z(74) },
    frontFacadeGroup: frontGroup,
    roofCapGroup,
    holoGroup,
  };
}

// ─── Main Exported Builder ───────────────────────────────────────────────────
export function buildCustomFloor(floorNum, root, animHandles, colliders, interactives) {
  const cm = makeCustomMats();
  let res = null;
  if (floorNum === 1) res = buildFloor1Lobby(root, cm, animHandles, colliders, interactives);
  else if (floorNum === 2) res = buildFloor2TechPack(root, cm, animHandles, colliders, interactives);
  else if (floorNum === 13) res = buildFloor13Software(root, cm, animHandles, colliders, interactives);
  else if (floorNum === 14) res = buildFloor14Executive(root, cm, animHandles, colliders, interactives);
  if (!res) return null;

  // Clickable floor pickBox matching the angled tower footprint
  const pickBox = makeSlabMesh(
    getTowerFootprintPoly(0.1),
    WALL_H + 0.35,
    new THREE.MeshBasicMaterial({ visible: false }),
    WALL_H + 0.35,
  );
  pickBox.userData.pickFloor = floorNum;
  root.add(pickBox);

  return {
    ...res,
    pickBox,
  };
}
