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
    label: "Visit Segafredo Espresso",
    message: "Segafredo Espresso · Ground-floor Italian coffee bar with direct street entrance.",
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
    label: "Check in at Reception",
    message: "Central Park Office Center · Reception welcomes you to Floors 1, 2, 13 & 14.",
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
  // West perimeter wall matching exterior West window opening (z = -12.14..-8.29 framed multi-pane window, solid flanks)
  const [lxWin0, lzWestWall] = invF2(A.xW + 0.16, A.westWinZ0);
  const [lxWin1] = invF2(A.xW + 0.16, A.westWinZ1);
  addWallSeg(root, pNW[0], lzWestWall, lxWin0, lzWestWall, WALL_H, 0.24, cm.wallSoft, { colliders: f2Colliders });
  {
    const winMidX = (lxWin0 + lxWin1) * 0.5;
    const winSpanX = Math.abs(lxWin1 - lxWin0);
    // Solid sill & header continuous with flanking white walls (in root so visible in both Orbit & Walk views)
    addBox(root, winMidX, 0, lzWestWall, winSpanX, 0.67, 0.24, cm.wallSoft);
    addBox(root, winMidX, 3.06, lzWestWall, winSpanX, WALL_H - 3.06, 0.24, cm.wallSoft);
    // Tinted transparent window glazing
    const westGlassMat = new THREE.MeshPhysicalMaterial({
      color: "#c8e3f6",
      transparent: true,
      opacity: 0.42,
      roughness: 0.08,
      metalness: 0.12,
      depthWrite: false,
    });
    addBox(root, winMidX, 0.72, lzWestWall, winSpanX - 0.08, 2.34, 0.05, westGlassMat, { cast: false });
    // Black-steel outer frame, horizontal transom (matching North windows at y=1.62), and 2 vertical mullions (3 panes)
    addBox(root, winMidX, 0.67, lzWestWall, winSpanX + 0.04, 0.08, 0.22, cm.blackSteel);
    addBox(root, winMidX, 3.02, lzWestWall, winSpanX + 0.04, 0.08, 0.20, cm.blackSteel);
    addBox(root, winMidX, 1.62, lzWestWall, winSpanX - 0.06, 0.07, 0.14, cm.blackSteel, { cast: false });
    for (const f of [0, 1 / 3, 2 / 3, 1]) {
      const mx = lxWin0 + (lxWin1 - lxWin0) * f;
      const isEdge = f === 0 || f === 1;
      addBox(root, mx, 0.71, lzWestWall, isEdge ? 0.08 : 0.06, 2.35, isEdge ? 0.18 : 0.13, cm.blackSteel, { cast: isEdge });
    }
    f2Colliders.push({ x: winMidX, z: lzWestWall, hw: winSpanX * 0.5, hd: 0.15 });
  }
  addWallSeg(root, lxWin1, lzWestWall, pWW[0], lzWestWall, WALL_H, 0.24, cm.wallSoft, { colliders: f2Colliders });

  // 4 tall black-framed 2-pane windows on North wall (West of stacked Elevator Shaft, matching exterior North rhythm)
  const winCityTex = makeSignTexture(256, 384, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#7cb0dc");
    grad.addColorStop(0.55, "#b7d6ee");
    grad.addColorStop(1, "#dbe6ee");
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    const bldgs = [
      [8, 130, 58, 254, "#6886a3"],
      [74, 92, 66, 292, "#7f9bb8"],
      [148, 148, 52, 236, "#5e7a96"],
      [206, 114, 46, 270, "#8aa4be"],
    ];
    for (const [bx, by, bw, bh, bc] of bldgs) {
      g.fillStyle = bc;
      g.fillRect(bx, by, bw, bh);
      g.fillStyle = "rgba(218,238,255,0.45)";
      for (let ry = by + 10; ry < h - 10; ry += 18) {
        for (let rx = bx + 6; rx < bx + bw - 8; rx += 12) {
          g.fillRect(rx, ry, 7, 10);
        }
      }
    }
  });
  const winGlassMat = new THREE.MeshStandardMaterial({
    map: winCityTex,
    emissiveMap: winCityTex,
    emissive: "#a8d2f0",
    emissiveIntensity: 0.24,
    roughness: 0.14,
    metalness: 0.12,
  });
  for (const wxWin of [2.1, -2.5, -7.1, -11.7]) {
    const [, wz] = invF2(wxWin, A.zN + 0.16);
    addBox(root, pNW[0] + 0.12, 0.72, wz, 0.06, 2.38, 1.84, winGlassMat, { cast: false });
    addBox(root, pNW[0] + 0.16, 3.06, wz, 0.14, 0.09, 1.98, cm.blackSteel);
    addBox(root, pNW[0] + 0.16, 0.67, wz, 0.16, 0.08, 2.02, cm.blackSteel);
    addBox(root, pNW[0] + 0.16, 0.72, wz - 0.94, 0.14, 2.38, 0.08, cm.blackSteel);
    addBox(root, pNW[0] + 0.16, 0.72, wz + 0.94, 0.14, 2.38, 0.08, cm.blackSteel);
    addBox(root, pNW[0] + 0.16, 1.62, wz, 0.12, 0.07, 1.86, cm.blackSteel, { cast: false });
    addBox(root, pNW[0] + 0.16, 0.72, wz, 0.11, 2.38, 0.06, cm.blackSteel, { cast: false });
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
    label: "Greet 2nd Floor Reception",
    message: "TechPack Group · Welcome! Straight ahead to Dressing Room, right to Open Studio, Conference & Kitchen.",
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
  const makeTechPackBandTex = () => makeSignTexture(512, 256, (g, w, h) => {
    g.fillStyle = "rgba(222,226,222,0.74)";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#2b3036";
    const drawLogoUnit = (cxL, cyL) => {
      g.save();
      g.translate(cxL, cyL);
      g.strokeStyle = "#262b30";
      g.lineWidth = 4.5;
      g.beginPath();
      g.moveTo(-24, -18); g.lineTo(-4, 0); g.lineTo(-24, 18);
      g.lineTo(-14, 18); g.lineTo(0, 4); g.lineTo(14, 18);
      g.lineTo(24, 18); g.lineTo(4, 0); g.lineTo(24, -18);
      g.lineTo(14, -18); g.lineTo(0, -4); g.lineTo(-14, -18);
      g.closePath();
      g.stroke();
      g.fillStyle = "#3a4046";
      g.fill();
      g.fillStyle = "#22272c";
      g.font = "700 32px sans-serif";
      g.textAlign = "left";
      g.textBaseline = "middle";
      g.fillText("TechPack", 36, -3);
      g.fillStyle = "#4d545c";
      g.font = "600 11px sans-serif";
      g.fillText("MCS SOFTWARE GROUP", 38, 19);
      g.restore();
    };
    drawLogoUnit(164, h * 0.5);
  });
  const tpFrostTex = makeTechPackBandTex();
  const tpFrostMat = new THREE.MeshStandardMaterial({
    map: tpFrostTex,
    transparent: true,
    opacity: 0.88,
    roughness: 0.52,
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
  for (const bz of [divZStart, divZStart + divSpan * 0.5, divZEnd]) {
    addBox(root, divX, 0.02, bz, 0.068, divH, 0.065, divBronzeMat, { cast: false });
  }
  // Frosted horizontal logo band across both glazed bays
  for (let b = 0; b < 2; b++) {
    const bw = divSpan * 0.5 - 0.03;
    const bcz = divZStart + (b + 0.5) * divSpan * 0.5;
    const band = new THREE.Mesh(new THREE.PlaneGeometry(bw, 0.84), tpFrostMat);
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
      label: "Brew Tea or Coffee",
      message: "TechPack 2nd Floor Tea Room · Fresh coffee, warm fluted oak and sunlit high-top seating.",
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

  // ── Conference / Meeting Room (right-sized to match actual floor plan & red reference curve) ──
  {
    const cfX0 = px(667); // -3.78 m
    const cfX1 = px(884); // +3.01 m (trimmed cleanly inward per red reference curve)
    const cfZ0 = pz(292); // -6.06 m (flush with shortened Reception desk)
    const cfZ1 = pz(394); // -2.87 m (reduced depth to match floor plan proportions)
    const cfWallMat = new THREE.MeshStandardMaterial({ color: "#e6dfd3", roughness: 0.88, metalness: 0.0 });
    const cfBaseboardMat = new THREE.MeshStandardMaterial({ color: "#cfc6b8", roughness: 0.72, metalness: 0.04 });
    const cfTallGlassMat = new THREE.MeshPhysicalMaterial({
      color: "#d9e0d8",
      transparent: true,
      opacity: 0.24,
      roughness: 0.08,
      metalness: 0.14,
      depthWrite: false,
    });
    const wallThick = 0.16;

    // Single-pane tall floor-to-ceiling dark-bronze-framed viewing window helper (no 3-tier muntins!)
    const addTallBronzeWindow = (x0, z0, x1, z1, h = f2PartH) => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      const g = new THREE.Group();
      g.position.set((x0 + x1) * 0.5, 0.02, (z0 + z1) * 0.5);
      g.rotation.y = -Math.atan2(dz, dx);
      // Seamless full-height clear/tinted glass sheet
      addBox(g, 0, 0.03, 0, len - 0.06, h - 0.06, 0.028, cfTallGlassMat, { cast: false });
      // Thin dark-bronze steel outer perimeter frame
      addBox(g, 0, h - 0.045, 0, len + 0.02, 0.052, 0.11, f2BronzeMat, { cast: false });
      addBox(g, 0, 0, 0, len + 0.02, 0.044, 0.11, f2BronzeMat, { cast: false });
      addBox(g, -len * 0.5 + 0.024, 0, 0, 0.05, h, 0.11, f2BronzeMat, { cast: false });
      addBox(g, len * 0.5 - 0.024, 0, 0, 0.05, h, 0.11, f2BronzeMat, { cast: false });
      // Subtle low bronze reflection/mullion line matching the photo's tall window detail
      addBox(g, 0, 0.56, 0, len - 0.04, 0.016, 0.048, f2BronzeMat, { cast: false });
      root.add(g);
    };

    // North 3-tier dark-bronze glass partition (leaving east side open for entrance walkway)
    addF2GlassSeg(cfX0, cfZ0, px(856), cfZ0, f2PartH, true);

    // West solid warm-cream wall spanning down to curve entry (holds TV + wood backing panel)
    const arcZJoin = pz(340);
    addWallSeg(root, cfX0, cfZ0, cfX0, arcZJoin, f2PartH, wallThick, cfWallMat, { colliders });

    // South front facade coordinate breaks (curved left corner → tall pane → solid cream sofa wall → tall pane → curved right corner)
    const winL0X = -2.95;
    const winL1X = -1.65;
    const winR0X = 1.25;
    const winR1X = 2.28;

    // Smooth curved solid cream west return from (cfX0, arcZJoin) to (winL0X, cfZ1)
    const westCurvePts = [];
    const wSteps = 6;
    for (let i = 0; i <= wSteps; i++) {
      const t = i / wSteps;
      const ang = Math.PI - t * (Math.PI * 0.5);
      westCurvePts.push([
        winL0X + Math.cos(ang) * (winL0X - cfX0),
        arcZJoin + Math.sin(ang) * (cfZ1 - arcZJoin),
      ]);
    }
    for (let i = 0; i < westCurvePts.length - 1; i++) {
      addWallSeg(root, westCurvePts[i][0], westCurvePts[i][1], westCurvePts[i + 1][0], westCurvePts[i + 1][1], f2PartH, wallThick, cfWallMat);
    }

    // Left tall floor-to-ceiling single-pane dark-bronze-framed viewing window
    addTallBronzeWindow(winL0X, cfZ1, winL1X, cfZ1, f2PartH);

    // Center wide solid warm-cream drywall panel behind the two lounge sofas + subtle recessed baseboard
    addWallSeg(root, winL1X, cfZ1, winR0X, cfZ1, f2PartH, wallThick, cfWallMat, { colliders });
    addBox(root, (winL1X + winR0X) * 0.5, 0.02, cfZ1 + wallThick * 0.5 + 0.012, winR0X - winL1X, 0.095, 0.022, cfBaseboardMat, { cast: false });

    // Right tall floor-to-ceiling single-pane dark-bronze-framed viewing window
    addTallBronzeWindow(winR0X, cfZ1, winR1X, cfZ1, f2PartH);

    // Smooth curved solid cream east return from (winR1X, cfZ1) sweeping northward to (cfX1, arcZJoin), leaving east entrance wide open
    const eastCurvePts = [];
    const eSteps = 6;
    for (let i = 0; i <= eSteps; i++) {
      const t = i / eSteps;
      const ang = Math.PI * 0.5 - t * (Math.PI * 0.5);
      eastCurvePts.push([
        winR1X + Math.cos(ang) * (cfX1 - winR1X),
        arcZJoin + Math.sin(ang) * (cfZ1 - arcZJoin),
      ]);
    }
    for (let i = 0; i < eastCurvePts.length - 1; i++) {
      addWallSeg(root, eastCurvePts[i][0], eastCurvePts[i][1], eastCurvePts[i + 1][0], eastCurvePts[i + 1][1], f2PartH, wallThick, cfWallMat);
    }

    // Modular 3-section orange conference table (#e07b39) proportioned cleanly inside the right-sized room
    const tbX = (cfX0 + cfX1) * 0.5 - 0.12;
    const tbZ = (cfZ0 + cfZ1) * 0.5;
    const tbW = 3.55;
    const tbD = 0.84;
    const orangeTopMat = new THREE.MeshStandardMaterial({ color: "#df7935", roughness: 0.38, metalness: 0.03 });
    addBox(root, tbX, 0.72, tbZ, tbW, 0.048, tbD, orangeTopMat);
    for (const sx of [-tbW / 6, tbW / 6]) {
      addBox(root, tbX + sx, 0.768, tbZ, 0.015, 0.008, tbD - 0.04, f2WireMat, { cast: false });
    }
    for (const gx of [-1.12, 0, 1.12]) {
      addBox(root, tbX + gx, 0.768, tbZ, 0.20, 0.012, 0.10, f2WireMat, { cast: false });
    }
    for (const lx of [-1.56, 0, 1.56]) {
      for (const lz of [-0.31, 0.31]) {
        addBox(root, tbX + lx, 0.02, tbZ + lz, 0.05, 0.70, 0.05, f2WireMat);
      }
    }
    // 6 black ergonomic mesh chairs tucked snugly around the orange conference table (3N + 3S)
    for (const dxC of [-1.12, 0, 1.12]) {
      addMeshOfficeChair(root, tbX + dxC, tbZ - 0.64, 0);
      addMeshOfficeChair(root, tbX + dxC, tbZ + 0.64, Math.PI);
    }

    // Wall-mounted TV centered on warm wood backing panel on the solid west wall
    addBox(root, cfX0 + 0.22, 1.02, tbZ, 0.10, 1.32, 1.25, cm.wallWood);
    addBox(root, cfX0 + 0.30, 1.14, tbZ, 0.045, 0.86, 1.14, new THREE.MeshStandardMaterial({ color: "#12151c", roughness: 0.18, metalness: 0.35 }));
    // Elongated acoustic felt pill pendant hovering proportionally over the orange table
    addAcousticPillPendant(tbX, tbZ, 2.38, 1.28, 0);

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
      // Slim matte-black tubular 4-leg base frame + side stretchers
      const legH = 0.21;
      const lxOff = 0.34;
      const lzOff = 0.31;
      for (const lx of [-lxOff, lxOff]) {
        for (const lz of [-lzOff, lzOff]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.011, legH, 8), sofaFrameMat);
          leg.position.set(lx, legH * 0.5, lz);
          g.add(leg);
        }
        // Horizontal side rail connecting front & back legs
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, lzOff * 2, 8), sofaFrameMat);
        rail.rotation.x = Math.PI * 0.5;
        rail.position.set(lx, legH - 0.015, 0);
        g.add(rail);
      }
      // Front & rear crossbars
      for (const lz of [-lzOff, lzOff]) {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, lxOff * 2, 8), sofaFrameMat);
        bar.rotation.z = Math.PI * 0.5;
        bar.position.set(0, legH - 0.015, lz);
        g.add(bar);
      }
      // Deep bulbous rounded seat cushion (ExtrudeGeometry with generous soft bevels)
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
      // Soft pillow-like rounded oval backrest cushion slightly reclined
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

    const sofaZ = cfZ1 + 0.50; // Flush in front of tighter solid center cream drywall
    const sofaMidX = (winL1X + winR0X) * 0.5;
    addPlushLoungeSofa(sofaMidX - 0.76, sofaZ, 0.06);
    addPlushLoungeSofa(sofaMidX + 0.76, sofaZ, -0.06);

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
    // Small red/charcoal hardcover book/tissue box accent resting neatly on the triangular side table
    addBox(root, triX - 0.04, 0.394, triZ + 0.01, 0.17, 0.038, 0.12, new THREE.MeshStandardMaterial({ color: "#9c2f2f", roughness: 0.72 }), { rotY: 0.18, cast: false });
    addBox(root, triX - 0.04, 0.432, triZ + 0.01, 0.15, 0.026, 0.10, new THREE.MeshStandardMaterial({ color: "#e8e4dc", roughness: 0.8 }), { rotY: 0.08, cast: false });

    // Flanking indoor potted leafy plants pulled inward cleanly with the resized Conference Room
    addPlant(root, -3.35, cfZ1 + 0.38, 1.24, "#63686e");
    addPlant(root, -2.92, cfZ1 + 0.52, 0.88, "#35393f");
    addPlant(root, sofaMidX + 1.56, cfZ1 + 0.48, 1.18, "#3b4046");

    // Ceiling AC cassette & recessed LEDs inside roofCapGroup
    addBox(roofCapGroup, tbX, WALL_H - 0.06, tbZ, 0.86, 0.05, 0.86, f2WhiteMat, { cast: false });
    for (const [lx, lz] of [[tbX - 1.5, tbZ - 0.6], [tbX + 1.5, tbZ - 0.6], [tbX - 1.5, tbZ + 0.6], [tbX + 1.5, tbZ + 0.6]]) {
      const dl = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 10), cm.warmLed);
      dl.position.set(lx, WALL_H - 0.07, lz);
      roofCapGroup.add(dl);
    }
    colliders.push({ x: tbX, z: tbZ, hw: tbW * 0.5, hd: tbD * 0.5 + 0.08 });
    colliders.push({ x: sofaMidX, z: sofaZ, hw: 1.32, hd: 0.44 });
    colliders.push({ x: (winL0X + winL1X) * 0.5, z: cfZ1, hw: (winL1X - winL0X) * 0.5, hd: 0.12 });
    colliders.push({ x: (winR0X + winR1X) * 0.5, z: cfZ1, hw: (winR1X - winR0X) * 0.5, hd: 0.12 });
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

  // Plush grey bean bags: 2 positioned comfortably inside NE corner below Reception wall + 1 in NW corner
  const addGreyBeanBag = (bx, bz, rotY = 0, shade = "#7d848b", scale = 1.0) => {
    const g = new THREE.Group();
    g.position.set(bx, 0.02, bz);
    g.rotation.y = rotY;
    g.scale.setScalar(scale);
    const mat = new THREE.MeshStandardMaterial({ color: shade, roughness: 0.94, metalness: 0.0 });
    const seamMat = new THREE.MeshStandardMaterial({ color: "#5c6269", roughness: 0.96, metalness: 0.0 });

    // Grounded plush base cushion
    const base = new THREE.Mesh(new THREE.SphereGeometry(0.46, 18, 12), mat);
    base.scale.set(1.06, 0.56, 1.12);
    base.position.set(0, 0.22, 0.04);
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    // Slouched teardrop backrest puff
    const back = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 12), mat);
    back.scale.set(1.08, 1.02, 0.82);
    back.position.set(0, 0.44, -0.22);
    back.rotation.x = -0.28;
    back.castShadow = true;
    back.receiveShadow = true;
    g.add(back);

    // Subtle center top seam accent band
    const seam = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.014, 6, 18, Math.PI), seamMat);
    seam.position.set(0, 0.34, -0.02);
    seam.rotation.x = Math.PI * 0.25;
    seam.rotation.y = Math.PI * 0.5;
    g.add(seam);

    root.add(g);
  };
  addGreyBeanBag(px(506), pz(394), 0.16, "#7f868d", 0.85);
  addGreyBeanBag(px(566), pz(394), -0.16, "#727980", 0.85);
  addGreyBeanBag(px(482), pz(842), 0.55, "#787f86", 0.90);

  // North-wall PP055 smart parcel locker (nudged cleanly clear of Row 5 & North window)
  addPPBoxLocker(root, px(458), pz(798), Math.PI * 0.5, "PP055", colliders, { scaleXZ: 0.80, scaleY: 0.96 });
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
    label: "Throw a dart",
    message: "Bullseye! Right on the TechPack 2nd Floor pink-ring target board.",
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
  // Pink-framed full-height Lift Lobby Mirror mounted on NE Staircase West wall facing into the Lift Lobby
  const wsjTex = makeSignTexture(256, 384, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, "#cfd6dc");
    grad.addColorStop(0.5, "#9ea8b2");
    grad.addColorStop(1, "#bfc7cf");
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#e8a8b2";
    g.lineWidth = 18;
    g.strokeRect(9, 9, w - 18, h - 18);
    g.fillStyle = "#ffffff";
    g.font = "700 20px Georgia, serif";
    g.textAlign = "center";
    g.fillText("THE WALL STREET", w * 0.5, 48);
    g.fillText("JOURNAL", w * 0.5, 72);
    g.fillStyle = "#2b3036";
    g.font = "italic 600 17px Georgia, serif";
    g.fillText("Mongolia's First", w * 0.5, h - 54);
    g.fillText("Forex Billionaire", w * 0.5, h - 32);
  });
  addSignPlane(root, 1.72, 2.44, wsjTex, A.stairX0 - 0.15, 1.54, -8.2, -Math.PI * 0.5);
  addBox(root, A.stairX0 - 0.14, 2.98, -8.2, 0.04, 0.50, 0.70, f13WhiteMat, { cast: false });

  // ── 3. Entrance Vestibule (x: +1.6..+4.71, z: -9.6..neZ) — "TechPack Logo" Wall + Blue "Entrance door" ──
  addWallSeg(root, 1.6, -9.6, 1.6, neZ, WALL_H, 0.22, greyPanelMat, { colliders });
  const tp13Tex = makeSignTexture(512, 192, (g, w, h) => {
    g.fillStyle = "#626461";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#284fc2";
    g.beginPath(); g.moveTo(46, 52); g.lineTo(126, 96); g.lineTo(46, 140); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(144, 52); g.lineTo(64, 96); g.lineTo(144, 140); g.closePath(); g.fill();
    g.fillStyle = "#f2f5ff";
    g.beginPath(); g.moveTo(56, 66); g.lineTo(100, 96); g.lineTo(56, 126); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(134, 66); g.lineTo(90, 96); g.lineTo(134, 126); g.closePath(); g.fill();
    g.textAlign = "left";
    g.font = "800 56px sans-serif";
    g.fillStyle = "#16181c";
    g.fillText("Tech", 162, 104);
    g.fillStyle = "#5c6ee8";
    g.fillText("Pack", 302, 104);
    g.fillStyle = "#1e2024";
    g.font = "700 18px sans-serif";
    g.fillText("MCS SOFTWARE GROUP", 166, 134);
  });
  addSignPlane(root, 2.8, 1.08, tp13Tex, 1.73, 1.78, -7.8, Math.PI * 0.5, true);
  interactives.push({
    floor: 13, x: 3.15, z: -7.8,
    label: "TechPack Welcome Wall",
    message: "Welcome to TechPack · MCS Software Group (13th Floor).",
    soundKind: "chime",
  });

  // South Vestibule Wall (z = neZ): Blue "Entrance door" (frosted EM POWER iNTEL glass doorway + blue header + keypad)
  addWallSeg(root, A.elevShaftX0, neZ, 4.15, neZ, WALL_H, 0.22, greyPanelMat, { colliders });
  addWallSeg(root, 2.15, neZ, 1.6, neZ, WALL_H, 0.22, greyPanelMat, { colliders });
  addBox(root, 3.15, 2.54, neZ, 2.0, WALL_H - 2.54, 0.22, greySolidMat);
  const entBlueMat = new THREE.MeshStandardMaterial({ color: "#284fc2", roughness: 0.36, metalness: 0.22 });
  addBox(root, 3.15, 2.50, neZ, 2.04, 0.08, 0.26, entBlueMat, { cast: false });
  addBox(root, 2.17, 0.02, neZ, 0.07, 2.50, 0.26, entBlueMat, { cast: false });
  addBox(root, 4.13, 0.02, neZ, 0.07, 2.50, 0.26, entBlueMat, { cast: false });
  const emDoorTex = makeSignTexture(256, 384, (g, w, h) => {
    g.fillStyle = "rgba(218,224,226,0.72)";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#485258";
    g.font = "700 38px sans-serif";
    g.textAlign = "center";
    g.fillText("EM", 66, 200);
    g.strokeStyle = "#42a8b8";
    g.lineWidth = 5;
    g.beginPath(); g.arc(108, 174, 12, 0, Math.PI * 2); g.stroke();
    g.fillStyle = "#2b5db0";
    g.beginPath(); g.moveTo(132, 180); g.lineTo(156, 162); g.lineTo(156, 206); g.closePath(); g.fill();
    g.fillStyle = "#3f464b";
    g.font = "700 20px sans-serif";
    g.fillText("POWER", 198, 186);
    g.fillText("iNTEL", 198, 210);
  });
  addSignPlane(root, 1.76, 1.40, emDoorTex, 3.15, 1.48, neZ - 0.10, Math.PI);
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
    label: "Play Foosball",
    message: "Goal! Quick break at the 13th Floor TechPack Software Group foosball table.",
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
    label: "Grab Coffee",
    message: "Fresh coffee and lunch break in the 13th Floor TechPack kitchen!",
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
    g.fillStyle = "#1f3c94";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "rgba(14,26,72,0.45)";
    g.lineWidth = 2;
    for (let x = 0; x <= w; x += 64) {
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
    }
    g.fillStyle = "rgba(11,22,62,0.52)";
    for (let y = 8; y < h; y += 14) {
      for (let x = 8; x < w; x += 14) {
        g.beginPath(); g.arc(x, y, 2.2, 0, Math.PI * 2); g.fill();
      }
    }
  }, { repeat: true });
  bluePerfTex.repeat.set(3, 2);

  const f14Mat = {
    flutedBronze: new THREE.MeshStandardMaterial({ map: flutedBronzeTex, roughness: 0.44, metalness: 0.28 }),
    granite: new THREE.MeshStandardMaterial({ map: graniteTex, roughness: 0.16, metalness: 0.22 }),
    charcoalCab: new THREE.MeshStandardMaterial({ color: "#2d3036", roughness: 0.42, metalness: 0.14 }),
    darkCharcoal: new THREE.MeshStandardMaterial({ color: "#1d1f24", roughness: 0.36, metalness: 0.22 }),
    stainless: new THREE.MeshStandardMaterial({ color: "#c8cfd6", roughness: 0.24, metalness: 0.78 }),
    chrome: new THREE.MeshStandardMaterial({ color: "#dce2e8", roughness: 0.16, metalness: 0.88 }),
    bluePerf: new THREE.MeshStandardMaterial({ map: bluePerfTex, roughness: 0.78, metalness: 0.04 }),
    royalBlue: new THREE.MeshStandardMaterial({ color: "#2243a4", roughness: 0.68 }),
    cobaltBaffle: new THREE.MeshStandardMaterial({ color: "#2447b0", roughness: 0.56 }),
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
    darkCarpet: new THREE.MeshStandardMaterial({ color: "#3a3d46", roughness: 0.92 }),
    goldMetal: new THREE.MeshStandardMaterial({ color: "#c69e54", roughness: 0.26, metalness: 0.78 }),
    bronzeBall: new THREE.MeshStandardMaterial({ color: "#9c7848", roughness: 0.18, metalness: 0.86 }),
  };

  // ── Room Floor Finishes (offset >= 0.026 w/ polygonOffset — zero Z-fighting) ─
  const polyUV = (pts) => pts.map(([u, v]) => [X(u), Z(v)]);
  root.add(makeFloorTintMesh(polyUV([[34, 28], [126, 28], [126, 126], [74, 126], [74, 108], [34, 108]]), "#4a3a34", 0.028, { map: darkWoodTex, roughness: 0.52 })); // Room 9 Tea Room
  root.add(makeFloorTintMesh(polyUV([[126, 28], [186, 28], [204, 58], [204, 100], [126, 100]]), "#263882", 0.028, { roughness: 0.86 })); // Room 8 Blue Open Space
  root.add(makeFloorTintMesh(polyUV([[186, 28], [308, 28], [308, 96], [204, 96], [204, 58]]), "#cdc7ba", 0.026, { map: restroomTileTex, roughness: 0.42 })); // Rooms 7, 6, 5 Dressing & Restrooms
  root.add(makeFloorTintMesh(polyUV([[366, 136], [458, 136], [458, 202], [422, 202], [353, 180]]), "#4c5d7e", 0.028, { roughness: 0.85 })); // Room 2 Boardroom
  root.add(makeFloorTintMesh(polyUV([[266, 160], [314, 174], [302, 214], [254, 200]]), "#d99a74", 0.032, { roughness: 0.82 })); // Room 4 Angled Peach Meeting Room
  root.add(makeFloorTintMesh(polyUV([[226, 156], [258, 156], [258, 198], [226, 198]]), "#243b8c", 0.029, { roughness: 0.86 })); // Zone 13 Cobalt Cozy Alcove
  root.add(makeFloorTintMesh(polyUV([[311, 72], [382, 72], [382, 136], [366, 136], [362, 156], [311, 140]]), "#e8e4dd", 0.027, { map: marbleLobbyTex, roughness: 0.24 })); // Room 1 Marble Lobby & Reception
  root.add(makeFloorTintMesh(polyUV([[34, 152], [94, 152], [94, 212], [34, 194]]), "#68584d", 0.026, { map: darkWoodTex, roughness: 0.65 })); // Room 11 Angled SW Lounge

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

  function addScallopedDomePendant(parent, x, z, y) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const cordH = Math.max(0.25, WALL_H - y - 0.22);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, cordH, 6), f14Mat.darkCharcoal);
    cord.position.y = 0.20 + cordH * 0.5;
    g.add(cord);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
      new THREE.MeshStandardMaterial({ color: "#1c1f25", roughness: 0.52, flatShading: true }),
    );
    dome.position.y = 0.02;
    dome.castShadow = true;
    g.add(dome);
    const innerGold = new THREE.Mesh(
      new THREE.CircleGeometry(0.245, 14),
      new THREE.MeshStandardMaterial({ color: "#f6c968", emissive: "#f2b844", emissiveIntensity: 0.72, side: THREE.DoubleSide }),
    );
    innerGold.rotation.x = Math.PI * 0.5;
    innerGold.position.y = 0.01;
    g.add(innerGold);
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
    for (const [lx, lz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.014, 0.44, 6), f14Mat.darkCharcoal);
      leg.position.set(lx, 0.22, lz);
      g.add(leg);
    }
    addBox(g, 0, 0.42, 0, 0.46, 0.08, 0.44, f14Mat.plumChair);
    addBox(g, 0, 0.50, -0.19, 0.46, 0.38, 0.07, f14Mat.plumChair);
    addBox(g, -0.21, 0.50, -0.03, 0.06, 0.24, 0.34, f14Mat.plumChair);
    addBox(g, 0.21, 0.50, -0.03, 0.06, 0.24, 0.34, f14Mat.plumChair);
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
  // Angled South (+Z) panoramic curtain glass (u=459,v=350 -> u=126,v=248) + short West step-out glass (u=126,v=248 -> u=126,v=222)
  addGlassWallSeg(frontGroup, X(459), Z(350), X(126), Z(248), WALL_H, cm.glass, cm.blackSteel);
  addWindowTrim(frontGroup, X(459), Z(350), X(126), Z(248), { radiators: true });
  addWallSeg(root, X(459), Z(350), X(126), Z(248), 0.24, 0.16, f14Mat.whiteMat);
  addGlassWallSeg(frontGroup, X(126), Z(248), X(126), Z(222), WALL_H, cm.glass, cm.blackSteel);

  // Angled SW solid exterior wall along Room 10 & Room 11 (u=126,v=222 -> u=32,v=194) with window bay at Room 10 (u=122..96)
  addGlassWallSeg(root, X(124), Z(221), X(95), Z(212), WALL_H, cm.glass, cm.blackSteel);
  addWallSeg(root, X(95), Z(212), X(32), Z(194), WALL_H, 0.26, f14Mat.greigeWall, { colliders });

  // West exterior wall (u=32): solid behind Room 11 & Room 12, window opening at Tea Room (v=98..60), solid at NW corner
  addWallSeg(root, X(32), Z(194), X(32), Z(98), WALL_H, 0.26, f14Mat.greigeWall, { colliders });
  addGlassWallSeg(root, X(32), Z(98), X(32), Z(56), WALL_H, cm.glass, cm.blackSteel);
  addWindowTrim(root, X(34), Z(98), X(34), Z(56), { radiators: false });
  addWallSeg(root, X(32), Z(56), X(32), Z(27), WALL_H, 0.26, f14Mat.greigeWall, { colliders });

  // North back core wall (v=27, u=32..434) with recessed architectural window openings matching CAD plan
  addWallSeg(root, X(32), Z(27), X(434), Z(27), WALL_H, 0.26, f14Mat.greigeWall, { colliders });

  // NE Staircase solid East wall (u=434, v=27..123) + step-out glass return (u=434..459, v=123) + East panoramic glass (u=459, v=123..350)
  addWallSeg(root, X(434), Z(27), X(434), Z(123), WALL_H, 0.26, f14Mat.greigeWall, { colliders });
  addGlassWallSeg(frontGroup, X(434), Z(123), X(459), Z(123), WALL_H, cm.glass, cm.blackSteel);
  addGlassWallSeg(frontGroup, X(459), Z(123), X(459), Z(350), WALL_H, cm.glass, cm.blackSteel);
  addWindowTrim(frontGroup, X(457), Z(128), X(457), Z(348), { radiators: true });

  // ── 2. Room 9 — Kitchen / Tea Room (u: 34..126, v: 28..126) ────────────────
  // Fluted champagne-bronze South wall (u=74..126, v=126) & North backing wall (u=36..125, v=29)
  addWallSeg(root, X(74), Z(126), X(126), Z(126), WALL_H * 0.94, 0.18, f14Mat.flutedBronze, { colliders });
  addWallSeg(root, X(36), Z(29), X(124), Z(29), WALL_H * 0.94, 0.10, f14Mat.flutedBronze);
  // Deep maroon East wall (u=126) with glass doorway opening at v=90..108
  addWallSeg(root, X(126), Z(28), X(126), Z(90), WALL_H * 0.94, 0.18, f14Mat.maroonWall, { colliders });
  addWallSeg(root, X(126), Z(108), X(126), Z(126), WALL_H * 0.94, 0.18, f14Mat.maroonWall, { colliders });
  // Maroon-framed kitchen glass door (v=90..108) + stainless pull bar + glowing green EXIT sign
  const kDoorLen = Z(108) - Z(90);
  addBox(root, X(126), 2.55, Z(99), 0.22, WALL_H * 0.94 - 2.55, kDoorLen + 0.14, f14Mat.maroonWall);
  addBox(root, X(126), 0.02, Z(90.5), 0.22, 2.55, 0.10, f14Mat.maroonWall);
  addBox(root, X(126), 0.02, Z(107.5), 0.22, 2.55, 0.10, f14Mat.maroonWall);
  addBox(root, X(122.5), 0.02, Z(94), 0.68, 2.48, 0.04, cm.glass, { rotY: 0.42, cast: false });
  addBox(root, X(119.5), 0.72, Z(96), 0.03, 0.95, 0.03, f14Mat.chrome, { cast: false });
  const exitTex = makeSignTexture(160, 64, (g, w, h) => {
    g.fillStyle = "#0e5c34"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#5ff5a2"; g.lineWidth = 4; g.strokeRect(3, 3, w - 6, h - 6);
    g.fillStyle = "#e8fff2"; g.font = "700 34px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("EXIT", w * 0.5, h * 0.5 + 1);
  });
  addSignPlane(root, 0.48, 0.20, exitTex, X(124.2), 2.74, Z(99), -Math.PI * 0.5, true);
  // East Kitchen wall-mounted TV facing West into Tea Room
  addBox(root, X(124.2), 1.48, Z(64), 0.07, 0.82, 1.44, f14Mat.screenDark);
  addBox(root, X(123.5), 1.52, Z(64), 0.02, 0.74, 1.36, f14Mat.screenGlow, { cast: false });

  // T-Shaped Black-and-Gold Veined Granite Island along West window (u=40..72, v=64..92 — exact CAD shape!)
  addBox(root, X(53), 0.02, Z(78), 1.85, 0.92, 0.72, f14Mat.darkCharcoal);
  addBox(root, X(53), 0.94, Z(78), 1.96, 0.07, 0.84, f14Mat.granite);
  addBox(root, X(68), 0.02, Z(78), 0.68, 0.92, 2.35, f14Mat.darkCharcoal);
  addBox(root, X(68), 0.94, Z(78), 0.82, 0.07, 2.48, f14Mat.granite);
  const islandSignTex = makeSignTexture(256, 128, (g, w, h) => {
    g.fillStyle = "#52141c"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#18181c"; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = "#d9c6a3"; g.font = "700 22px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("INTRODUCING", w * 0.5, h * 0.34);
    g.fillText("WORLD", w * 0.5, h * 0.56);
    g.fillText("STANDARDS", w * 0.5, h * 0.78);
  });
  addSignPlane(root, 0.88, 0.44, islandSignTex, X(73.2), 0.48, Z(78), Math.PI * 0.5, false);
  addBox(root, X(66), 1.01, Z(74), 0.14, 0.10, 0.22, f14Mat.whiteMat, { cast: false });
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.042, 0.11, 10), f14Mat.royalBlue);
  mug.position.set(X(68), 1.065, Z(82));
  root.add(mug);
  colliders.push({ x: X(58), z: Z(78), hw: 1.35, hd: 1.15 });
  addFacetedFeltPendant(root, X(68), Z(70), 2.42, { scale: 1.12 });
  addFacetedFeltPendant(root, X(68), Z(86), 2.42, { scale: 1.12 });

  // South Kitchen Cabinetry Wall (u=76..124, v=119): fridge, charcoal base, granite worktop/backsplash, sink, water dispenser, uppers, microwave, 50L bin
  addBox(root, X(81), 0.02, Z(119), 0.78, 2.02, 0.66, f14Mat.stainless);
  addBox(root, X(81), 1.06, Z(115), 0.76, 0.03, 0.03, f14Mat.darkCharcoal, { cast: false });
  addBox(root, X(104), 0.02, Z(119), 2.55, 0.90, 0.64, f14Mat.charcoalCab);
  addBox(root, X(104), 0.92, Z(118.8), 2.60, 0.055, 0.70, f14Mat.granite);
  addBox(root, X(104), 0.97, Z(123.6), 2.55, 0.72, 0.04, f14Mat.granite, { cast: false });
  addBox(root, X(112), 0.975, Z(119), 0.54, 0.025, 0.42, f14Mat.darkCharcoal, { cast: false });
  addBox(root, X(112), 0.98, Z(122), 0.035, 0.30, 0.035, f14Mat.darkCharcoal, { cast: false });
  addBox(root, X(112), 1.26, Z(121), 0.035, 0.03, 0.16, f14Mat.darkCharcoal, { cast: false });
  addBox(root, X(92), 0.98, Z(119), 0.30, 0.44, 0.30, f14Mat.whiteMat);
  addBox(root, X(92), 1.18, Z(117), 0.16, 0.12, 0.02, f14Mat.royalBlue, { cast: false });
  addBox(root, X(102), 0.98, Z(119), 0.22, 0.24, 0.22, f14Mat.whiteMat);
  addBox(root, X(104), 1.68, Z(121), 2.55, 0.96, 0.44, f14Mat.charcoalCab);
  addBox(root, X(108), 1.74, Z(118), 1.55, 0.82, 0.03, f14Mat.smokedGlass, { cast: false });
  addBox(root, X(93), 1.76, Z(118), 0.54, 0.34, 0.08, f14Mat.screenDark, { cast: false });
  addBox(root, X(122), 0.02, Z(119), 0.32, 0.58, 0.32, f14Mat.greigeWall);
  addBox(root, X(122), 0.60, Z(119), 0.34, 0.16, 0.34, f14Mat.whiteMat);

  // 2 Square Café Tables in South Tea Room (u=90, v=104 & u=110, v=104 — exact CAD positions!) + Red Banquette & Pendants
  addBox(root, X(100), 0.02, Z(113), 2.15, 0.32, 0.44, f14Mat.darkCharcoal);
  addBox(root, X(100), 0.34, Z(113), 2.18, 0.15, 0.48, f14Mat.redLeather);
  for (const bu of [90, 110]) {
    addBox(root, X(bu), 0.02, Z(104), 0.38, 0.04, 0.38, f14Mat.darkCharcoal, { cast: false });
    addBox(root, X(bu), 0.06, Z(104), 0.07, 0.68, 0.07, f14Mat.darkCharcoal);
    addBox(root, X(bu), 0.74, Z(104), 0.62, 0.045, 0.62, f14Mat.darkCharcoal);
    addFacetedFeltPendant(root, X(bu), Z(104), 2.38, { scale: 1.02 });
  }

  // East-Side High-Top Café Tables & Stools (u=114, v=62 & v=73 & v=84 — exact CAD squares!)
  for (const hv of [60, 72, 83]) {
    addBox(root, X(114), 0.02, Z(hv), 0.38, 0.04, 0.38, f14Mat.darkCharcoal, { cast: false });
    addBox(root, X(114), 0.06, Z(hv), 0.07, 0.92, 0.07, f14Mat.darkCharcoal);
    addBox(root, X(114), 0.98, Z(hv), 0.60, 0.045, 0.60, f14Mat.darkCharcoal);
  }
  addF14BarStool(root, X(106), Z(60), "#d4282e");
  addF14BarStool(root, X(106), Z(72), "#26282c");
  addF14BarStool(root, X(106), Z(83), "#d4282e");

  // North Coffee & Awards Bar (u=88..124, v=34..42 — exact CAD position!)
  addBox(root, X(106), 0.02, Z(36), 2.55, 0.92, 0.68, f14Mat.charcoalCab);
  addBox(root, X(106), 0.94, Z(36.4), 2.60, 0.055, 0.74, f14Mat.granite);
  addBox(root, X(114), 0.12, Z(40.2), 1.02, 0.72, 0.04, f14Mat.smokedGlass, { cast: false });
  addBox(root, X(93), 1.00, Z(36), 0.38, 0.42, 0.36, f14Mat.whiteMat);
  addBox(root, X(93), 1.14, Z(38.2), 0.18, 0.16, 0.03, f14Mat.screenDark, { cast: false });
  addBox(root, X(103), 1.00, Z(36), 0.50, 0.24, 0.40, f14Mat.stainless);
  addBox(root, X(103), 1.25, Z(36), 0.50, 0.24, 0.40, f14Mat.stainless);
  for (const sy of [1.72, 2.18]) {
    addBox(root, X(106), sy, Z(31.5), 2.35, 0.045, 0.20, f14Mat.darkCharcoal);
  }
  const awardColors = ["#7a2638", "#d6b05c", "#2443a4", "#ebe8e0", "#4b6952", "#8e2d3c"];
  for (let i = 0; i < 6; i++) {
    const au = 91 + i * 5.8;
    const shelfY = i % 2 === 0 ? 1.77 : 2.23;
    addBox(root, X(au), shelfY, Z(31.5), 0.22, 0.30, 0.06, new THREE.MeshStandardMaterial({ color: awardColors[i], roughness: 0.45 }));
  }
  addBox(root, X(121), 2.92, Z(32), 0.22, 0.34, 0.20, f14Mat.darkCharcoal);

  interactives.push({
    floor: 14, x: X(90), z: Z(78),
    label: "Visit the Tea Room",
    message: "TechPack 14th Floor Tea Room · Granite island, espresso bar & awards wall.",
    soundKind: "water",
  });

  // ── 3. Room 8 — Blue Open Space / Amphitheater Lounge (u: 126..204, v: 28..100) ─
  // Deep royal-blue perforated acoustic walls lining the lounge + chamfered NE divider wall to Room 7
  addWallSeg(root, X(128), Z(29), X(128), Z(90), WALL_H * 0.94, 0.08, f14Mat.bluePerf);
  addWallSeg(root, X(128), Z(108), X(128), Z(126), WALL_H * 0.94, 0.08, f14Mat.bluePerf);
  addWallSeg(root, X(127), Z(29), X(184), Z(29), WALL_H * 0.94, 0.10, f14Mat.bluePerf);
  addWallSeg(root, X(184), Z(28), X(204), Z(58), WALL_H * 0.94, 0.14, f14Mat.bluePerf, { colliders });
  addWallSeg(root, X(204), Z(58), X(204), Z(98), WALL_H * 0.94, 0.14, f14Mat.bluePerf, { colliders });

  // Tiered Two-Level Dark-Charcoal Carpeted Chamfered Amphitheater Bench hugging NE wall (exact CAD geometry!)
  const ampTier1 = polyUV([[134, 30], [183, 30], [203, 58], [203, 98], [184, 98], [184, 64], [170, 44], [134, 44]]);
  const ampTier2 = polyUV([[136, 30], [183, 30], [203, 58], [203, 98], [193, 98], [193, 61], [176, 38], [136, 38]]);
  root.add(makeSlabMesh(ampTier1, 0.42, f14Mat.darkCarpet, 0.44));
  root.add(makeSlabMesh(ampTier2, 0.42, f14Mat.darkCarpet, 0.86));
  colliders.push({ x: X(192), z: Z(74), hw: 0.72, hd: 1.85 });

  // Exact 4 Crimson-Red Round Bean Bags / Lounge Poufs shown on CAD plan + Rolling TV + Plant
  addBeanBag(root, X(148), Z(56), "#cc2936");
  addBeanBag(root, X(145), Z(70), "#cc2936");
  addBeanBag(root, X(170), Z(66), "#cc2936");
  addBeanBag(root, X(166), Z(80), "#cc2936");
  addRollingTV(root, X(138), Z(36), 0.72, cm);
  addPlant(root, X(134), Z(116), 1.28, "#2a2d34");

  // 3 Matte-Black Scalloped Dome Pendants with Warm Gold Interiors
  addScallopedDomePendant(root, X(150), Z(62), 2.52);
  addScallopedDomePendant(root, X(170), Z(62), 2.52);
  addScallopedDomePendant(root, X(168), Z(86), 2.52);

  // Three Signature Glowing Neon Wall Signs in Room 8!
  const neonFaceTex = makeSignTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#142152"; g.fillRect(0, 0, w, h);
    g.lineWidth = 5; g.shadowBlur = 14;
    g.strokeStyle = "#4fe6ff"; g.shadowColor = "#38d9ff";
    g.beginPath(); g.arc(w * 0.46, h * 0.44, 58, 0.3, Math.PI * 1.85); g.stroke();
    g.strokeStyle = "#ff5bb5"; g.shadowColor = "#ff3fa6";
    g.beginPath(); g.moveTo(46, 178); g.quadraticCurveTo(100, 128, 168, 172); g.stroke();
    g.beginPath(); g.arc(w * 0.62, h * 0.46, 30, 0, Math.PI * 1.4); g.stroke();
    g.strokeStyle = "#ffd65c"; g.shadowColor = "#ffc430";
    g.beginPath(); g.moveTo(156, 48); g.lineTo(208, 92); g.lineTo(172, 128); g.stroke();
  });
  addSignPlane(root, 1.02, 1.02, neonFaceTex, X(129.5), 2.15, Z(76), Math.PI * 0.5, true);

  const unpackNeonTex = makeSignTexture(512, 160, (g, w, h) => {
    g.fillStyle = "#16245c"; g.fillRect(0, 0, w, h);
    g.shadowColor = "#ff45a8"; g.shadowBlur = 18;
    g.strokeStyle = "#ff85c8"; g.lineWidth = 4;
    g.strokeRect(10, 10, w - 20, h - 20);
    g.beginPath(); g.arc(64, h * 0.5, 28, 0, Math.PI * 2); g.stroke();
    g.fillStyle = "#ff9ad2"; g.font = "700 38px sans-serif"; g.textAlign = "left"; g.textBaseline = "middle";
    g.fillText("UNPACK YOUR", 112, h * 0.38);
    g.fillStyle = "#ffd6ee"; g.font = "800 44px sans-serif";
    g.fillText("IDEAS", 112, h * 0.72);
  });
  addSignPlane(root, 2.15, 0.70, unpackNeonTex, X(129.5), 2.16, Z(52), Math.PI * 0.5, true);

  const loyaltyNeonTex = makeSignTexture(512, 256, (g, w, h) => {
    g.fillStyle = "#14245c"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "rgba(180,210,255,0.45)"; g.lineWidth = 4; g.strokeRect(8, 8, w - 16, h - 16);
    g.textAlign = "center"; g.textBaseline = "middle";
    g.shadowColor = "#42b8ff"; g.shadowBlur = 16;
    g.fillStyle = "#7ed8ff"; g.font = "800 42px sans-serif";
    g.fillText("BLOOD", w * 0.5, h * 0.22);
    g.fillStyle = "#d8f0ff"; g.font = "500 24px sans-serif";
    g.fillText("makes you RELATED", w * 0.5, h * 0.42);
    g.shadowColor = "#ff4da6"; g.shadowBlur = 18;
    g.fillStyle = "#ff7ec2"; g.font = "800 42px sans-serif";
    g.fillText("LOYALTY", w * 0.5, h * 0.66);
    g.fillStyle = "#ffe0f0"; g.font = "500 24px sans-serif";
    g.fillText("makes you FAMILY", w * 0.5, h * 0.86);
  });
  addSignPlane(root, 2.40, 1.18, loyaltyNeonTex, X(156), 2.16, Z(30.5), 0, true);

  // Sculpted 3D Royal-Blue Undulating Wave-Lattice Ceiling Baffle Grid (strictly inside roofCapGroup!)
  for (let i = 0; i < 6; i++) {
    const bv = 34 + i * 11;
    const waveH = 0.24 + Math.sin(i * 0.85) * 0.08;
    addBox(roofCapGroup, X(162), WALL_H - waveH - 0.08, Z(bv), 4.6, waveH, 0.08, f14Mat.cobaltBaffle, { cast: false });
  }
  for (let j = 0; j < 6; j++) {
    const bu = 134 + j * 12;
    const waveH = 0.22 + Math.cos(j * 0.95) * 0.07;
    addBox(roofCapGroup, X(bu), WALL_H - waveH - 0.08, Z(64), 0.08, waveH, 5.6, f14Mat.cobaltBaffle, { cast: false });
  }

  // ── 4. Rooms 7, 6, 5 — Dressing Room & Restrooms (u: 186..311, v: 28..96) ─
  // Partition walls matching exact CAD layout
  addWallSeg(root, X(226), Z(28), X(226), Z(96), WALL_H * 0.94, 0.16, f14Mat.greigeWall, { colliders });
  addWallSeg(root, X(268), Z(28), X(268), Z(96), WALL_H * 0.94, 0.16, f14Mat.greigeWall, { colliders });
  addWallSeg(root, X(308), Z(28), X(308), Z(96), WALL_H * 0.94, 0.16, f14Mat.greigeWall, { colliders });
  // Seamless warm greige flush South corridor wall along v=96 with flush doors & brushed chrome levers
  addWallSeg(root, X(204), Z(96), X(308), Z(96), WALL_H * 0.94, 0.16, f14Mat.greigeWall, { colliders });
  const corridorDoors = [
    { u: 215, title: "DRESSING ROOM", kind: "hanger" },
    { u: 247, title: "WOMEN", kind: "women" },
    { u: 288, title: "MEN", kind: "men" },
  ];
  for (const cd of corridorDoors) {
    addBox(root, X(cd.u), 0.02, Z(97.1), 0.92, 2.38, 0.03, f14Mat.greigeDoor, { cast: false });
    addBox(root, X(cd.u) + 0.34, 1.04, Z(97.5), 0.14, 0.04, 0.05, f14Mat.chrome, { cast: false });
    const iconTex = makeSignTexture(192, 128, (g, w, h) => {
      g.fillStyle = "#b6afa2"; g.fillRect(0, 0, w, h);
      g.fillStyle = "#1c1e22"; g.strokeStyle = "#1c1e22"; g.lineWidth = 5;
      if (cd.kind === "hanger") {
        g.beginPath(); g.arc(w * 0.5, 32, 10, Math.PI, Math.PI * 2.3); g.stroke();
        g.beginPath(); g.moveTo(w * 0.5, 42); g.lineTo(w * 0.28, 66); g.lineTo(w * 0.72, 66); g.closePath(); g.stroke();
      } else if (cd.kind === "women") {
        g.beginPath(); g.arc(w * 0.5, 28, 10, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.moveTo(w * 0.5, 40); g.lineTo(w * 0.36, 74); g.lineTo(w * 0.64, 74); g.closePath(); g.fill();
      } else {
        g.beginPath(); g.arc(w * 0.5, 28, 10, 0, Math.PI * 2); g.fill();
        g.fillRect(w * 0.42, 42, w * 0.16, 32);
      }
      g.font = "700 18px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(cd.title, w * 0.5, 102);
    });
    addSignPlane(root, 0.46, 0.30, iconTex, X(cd.u) - 0.70, 1.62, Z(97.2), 0, false);
  }
  // Dressing wardrobe along East wall of Room 7 + Twin restroom vanities in Rooms 6 & 5 (exact CAD locations!)
  addBox(root, X(220), 0.02, Z(62), 0.52, 2.20, 5.20, f14Mat.taupeCab);
  addBox(root, X(261), 0.02, Z(82), 0.56, 0.84, 1.45, f14Mat.whiteMat);
  addBox(root, X(275), 0.02, Z(82), 0.56, 0.84, 1.45, f14Mat.whiteMat);

  // ── 5. Central Maroon Column (C7: u=215, v=123) & Asymmetric Flanking Credenzas ─
  // Two-tone structural column (deep maroon on South office face, greige on sides) + PA speaker
  addBox(root, X(215), 0.02, Z(123), 0.72, WALL_H * 0.94, 0.72, f14Mat.greigeWall);
  addBox(root, X(215), 0.02, Z(123) + 0.38, 0.72, WALL_H * 0.94, 0.06, f14Mat.maroonWall, { cast: false });
  addBox(root, X(215), 2.86, Z(123) + 0.44, 0.18, 0.24, 0.16, f14Mat.greigeDoor);
  // West credenza (u=190..210) & longer East credenza (u=220..258) with rose-maroon tops — matching CAD zB_mid!
  const wCredW = X(210) - X(190);
  const eCredW = X(258) - X(220);
  addBox(root, X(200), 0.02, Z(123), wCredW, 0.86, 0.58, f14Mat.taupeCab);
  addBox(root, X(200), 0.88, Z(123), wCredW + 0.04, 0.055, 0.62, f14Mat.roseTop);
  addBox(root, X(239), 0.02, Z(123), eCredW, 0.86, 0.58, f14Mat.taupeCab);
  addBox(root, X(239), 0.88, Z(123), eCredW + 0.04, 0.055, 0.62, f14Mat.roseTop);
  addBox(root, X(200), 0.935, Z(123), 0.24, 0.07, 0.24, f14Mat.walnutWall, { cast: false });
  const sculp = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 1), f14Mat.whiteMat);
  sculp.scale.set(0.85, 1.35, 0.85);
  sculp.position.set(X(200), 1.13, Z(123));
  root.add(sculp);
  addFacetedFeltPendant(root, X(200), Z(123), 2.50, { scale: 0.96 });
  addFacetedFeltPendant(root, X(239), Z(123), 2.50, { scale: 0.96 });
  colliders.push({ x: X(224), z: Z(123), hw: (X(258) - X(190)) * 0.5, hd: 0.36 });

  // ── 6. Room 4 — Angled Peach Meeting Room & Zone 13 Cobalt Cozy Alcove ─────
  // Exact CAD angled rectangle: NW(266,160), NE(314,174), SE(302,214), SW(254,200) — parallel to South facade!
  // Solid peach interior walls on West (266,160 -> 254,200) & South (254,200 -> 302,214)
  addWallSeg(root, X(266), Z(160), X(254), Z(200), WALL_H * 0.88, 0.14, f14Mat.peachWall, { colliders });
  addWallSeg(root, X(254), Z(200), X(302), Z(214), WALL_H * 0.88, 0.14, f14Mat.peachWall, { colliders });
  // Black-framed glass walls on North & East with sliding entry gap on North-East
  addGlassWallSeg(root, X(266), Z(160), X(296), Z(169), WALL_H * 0.88, cm.glass, cm.blackSteel);
  addGlassWallSeg(root, X(314), Z(174), X(302), Z(214), WALL_H * 0.88, cm.glass, cm.blackSteel);
  addBox(root, X(299), 0.72, Z(170), 0.03, 0.85, 0.03, f14Mat.chrome, { cast: false });
  // Low storage credenza flush along South exterior of Room 4 (exact CAD hatched cabinet at [254,204]-[302,218])
  addBox(root, X(277), 0.02, Z(211), 3.25, 0.82, 0.44, f14Mat.taupeCab, { rotY: facadeRotY });

  // Signature 3D Graduated Concentric Layered Oval Wall Sculpture across BOTH peach interior walls!
  const addConcentricOvalArt = (x0, z0, x1, z1, inwardSign) => {
    const dx = x1 - x0; const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const ang = -Math.atan2(dz, dx);
    const artG = new THREE.Group();
    artG.position.set((x0 + x1) * 0.5, 1.56, (z0 + z1) * 0.5);
    artG.rotation.y = ang;
    const offZ = inwardSign * 0.095;
    addBox(artG, 0, -0.08, offZ * 0.88, len * 0.80, 0.16, 0.025, f14Mat.darkCharcoal, { cast: false });
    const ringColors = ["#f3e9d8", "#cbb08a", "#e6d7be", "#b59670"];
    const ovals = [[-0.32, 0.22, 0.15], [-0.10, 0.28, 0.20], [0.10, 0.24, 0.17], [0.32, 0.26, 0.19]];
    for (const [u, rx, ry] of ovals) {
      for (let layer = 0; layer < 4; layer++) {
        const sc = 1 - layer * 0.21;
        const disc = new THREE.Mesh(
          new THREE.CylinderGeometry(rx * sc, rx * sc, 0.024, 18),
          new THREE.MeshStandardMaterial({ color: ringColors[layer], roughness: 0.76 }),
        );
        disc.rotation.x = Math.PI * 0.5;
        disc.scale.set(1, 1, ry / rx);
        disc.position.set(u * len, (layer % 2 ? 0.03 : -0.02), offZ + inwardSign * (0.016 * (layer + 1)));
        artG.add(disc);
      }
    }
    root.add(artG);
  };
  addConcentricOvalArt(X(254), Z(200), X(266), Z(160), 1);
  addConcentricOvalArt(X(302), Z(214), X(254), Z(200), 1);

  // Round blush/peach table + EXACT 4 plum chairs arranged symmetrically around table (CAD zC_ne!)
  const r4X = X(285);
  const r4Z = Z(187);
  const r4Top = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.055, 24), f14Mat.blushTop);
  r4Top.position.set(r4X, 0.74, r4Z);
  r4Top.castShadow = true;
  r4Top.receiveShadow = true;
  root.add(r4Top);
  const r4Ped = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.26, 0.72, 4), f14Mat.darkCharcoal);
  r4Ped.position.set(r4X, 0.36, r4Z);
  root.add(r4Ped);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 - facadeRotY + Math.PI * 0.25;
    addF14PlumChair(root, r4X + Math.cos(a) * 0.88, r4Z + Math.sin(a) * 0.88, -a - Math.PI * 0.5);
  }
  const r4Bin = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.08, 0.26, 10), f14Mat.darkCharcoal);
  r4Bin.position.set(X(262), 0.15, Z(194));
  root.add(r4Bin);
  colliders.push({ x: r4X, z: r4Z, hw: 0.68, hd: 0.68 });

  // Zone 13 — Cobalt-Blue Cozy Bench Alcove (u: 230..256, v: 158..194 — exact CAD layout!)
  // Vertical N-S royal-blue sofa on West (u=236, v=176, facing East) + slight-angled low bench/table opposite (u=250, v=178)
  addSofa(root, X(235), Z(176), 2.25, 0.62, "#2243a4", "E");
  addBox(root, X(249), 0.02, Z(178), 0.52, 0.42, 1.55, f14Mat.royalBlue, { rotY: -0.10 });
  const drumA = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.36, 18), f14Mat.darkCharcoal);
  drumA.position.set(X(243), 0.20, Z(172));
  drumA.castShadow = true;
  root.add(drumA);
  colliders.push({ x: X(242), z: Z(176), hw: 0.82, hd: 1.15 });

  // ── 7. Room 12 — Print & Copy Alcove (u: 34..74, v: 108..152) ─────────────
  addWallSeg(root, X(34), Z(108), X(74), Z(108), WALL_H * 0.94, 0.14, f14Mat.greigeWall, { colliders });
  addWallSeg(root, X(34), Z(152), X(74), Z(152), WALL_H * 0.94, 0.14, f14Mat.greigeWall, { colliders });
  addWallSeg(root, X(74), Z(108), X(74), Z(134), WALL_H * 0.94, 0.14, f14Mat.greigeWall);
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

  // NE Staircase Enclosure (u: 382..434, v: 28..123) with lobby doorway at v=102..118
  addWallSeg(root, X(382), Z(28), X(382), Z(102), WALL_H * 0.94, 0.16, f14Mat.greigeWall, { colliders });
  addWallSeg(root, X(382), Z(118), X(382), Z(123), WALL_H * 0.94, 0.16, f14Mat.greigeWall, { colliders });
  addWallSeg(root, X(382), Z(123), X(434), Z(123), WALL_H * 0.94, 0.16, f14Mat.greigeWall, { colliders });
  for (let s = 0; s < 9; s++) {
    addBox(root, X(408), 0.12 + s * 0.21, Z(112 - s * 8.2), 2.15, 0.12, 0.56, f14Mat.greigeWall);
  }
  addBox(root, X(392), 1.65, Z(78), 0.06, 0.06, 5.20, f14Mat.darkCharcoal, { cast: false });

  // Frosted-logo full-height glass wall West of Lobby (u=311, v=72..123; sliding door gap v=86..104)
  addGlassWallSeg(root, X(311), Z(72), X(311), Z(86), WALL_H * 0.92, cm.glass, cm.blackSteel);
  addGlassWallSeg(root, X(311), Z(104), X(311), Z(123), WALL_H * 0.92, cm.glass, cm.blackSteel);
  const logoBandTex = makeSignTexture(512, 64, (g, w, h) => {
    g.fillStyle = "rgba(232,238,244,0.88)"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#34445a"; g.font = "700 22px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("EM   ·   FreshPack   ·   TechPack   ·   POWER INTEL", w * 0.5, h * 0.5);
  });
  addSignPlane(root, Z(86) - Z(72) - 0.12, 0.34, logoBandTex, X(310.2), 1.32, Z(79), -Math.PI * 0.5, false);
  addSignPlane(root, Z(123) - Z(104) - 0.12, 0.34, logoBandTex, X(310.2), 1.32, Z(113.5), -Math.PI * 0.5, false);

  // 3-Door Greige Trophy Cabinet beside Column C8 (u: 300..310, v: 122..136 — exact CAD credenza!)
  addBox(root, X(303), 0.02, Z(129), 0.52, 0.88, 1.24, f14Mat.taupeCab);
  addBox(root, X(303), 0.90, Z(129), 0.56, 0.045, 1.28, f14Mat.whiteMat);
  for (let i = 0; i < 5; i++) {
    const fz = Z(124 + i * 2.5);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.34, 6), f14Mat.chrome);
    mast.position.set(X(303.6), 1.11, fz);
    root.add(mast);
    addBox(root, X(303.6), 1.16, fz + 0.05, 0.012, 0.08, 0.10, f14Mat.whiteMat, { cast: false });
  }
  addBox(root, X(303), 0.945, Z(130.5), 0.16, 0.16, 0.24, f14Mat.darkCharcoal);
  addBox(root, X(303), 1.11, Z(130.5), 0.09, 0.12, 0.18, f14Mat.chrome);
  addBox(root, X(303), 0.945, Z(133.5), 0.08, 0.26, 0.12, f14Mat.goldMetal);
  colliders.push({ x: X(303), z: Z(129), hw: 0.32, hd: 0.66 });

  // Reception: deep maroon angled back wall (311,140)-(362,156) parallel to South facade + illuminated sign + angled desk + 2 chairs
  addWallSeg(root, X(311), Z(140), X(362), Z(156), WALL_H * 0.92, 0.20, f14Mat.maroonWall, { colliders });
  const recepLogoTex = makeSignTexture(384, 96, (g, w, h) => {
    g.fillStyle = "#682530"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#f2e6d0"; g.font = "800 36px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("TechPack GROUP", w * 0.5, h * 0.44);
    g.fillStyle = "#d9b778"; g.font = "600 16px sans-serif";
    g.fillText("14TH FLOOR · EXECUTIVE", w * 0.5, h * 0.78);
  });
  addSignPlane(root, 2.20, 0.54, recepLogoTex, X(337), 2.18, Z(146), Math.PI + facadeRotY, true);
  {
    const recG = new THREE.Group();
    recG.position.set(X(342), 0.02, Z(130));
    recG.rotation.y = facadeRotY;
    addBox(recG, 0, 0, 0, 2.35, 0.98, 0.86, f14Mat.whiteMat);
    addBox(recG, 0, 0, -0.45, 2.28, 0.88, 0.08, f14Mat.walnutWall, { cast: false }); // Wood front apron facing NNE
    addBox(recG, -0.45, 0.98, -0.10, 0.46, 0.28, 0.04, f14Mat.screenDark);
    addBox(recG, 0.48, 0.98, -0.10, 0.46, 0.28, 0.04, f14Mat.screenDark);
    // Exact 2 receptionist chairs behind desk facing NNE toward elevators
    addF14MeshRedChair(recG, -0.52, 0.74, Math.PI);
    addF14MeshRedChair(recG, 0.52, 0.74, Math.PI);
    addPerson(recG, -0.52, 0.76, "#eef2f8", Math.PI);
    root.add(recG);
  }
  colliders.push({ x: X(342), z: Z(130), hw: 1.15, hd: 0.56 });

  // ── 9. Room 2 — Large Executive Boardroom (u: 353..459, v: 136..202) ─────────
  // North glass wall (366,136)-(459,136), West angled glass wall (366,136)-(353,180) with South entry door (357,165)-(353,180)
  addGlassWallSeg(root, X(366), Z(136), X(459), Z(136), WALL_H * 0.92, cm.glass, cm.blackSteel);
  addGlassWallSeg(root, X(366), Z(136), X(357), Z(165), WALL_H * 0.92, cm.glass, cm.blackSteel);
  // South angled wall: solid dark walnut segment (353,180)-(388,191) + angled glass (388,191)-(422,202) + horizontal glass (422,202)-(459,202)
  addWallSeg(root, X(353), Z(180), X(388), Z(191), WALL_H * 0.92, 0.16, f14Mat.walnutWall, { colliders });
  addGlassWallSeg(root, X(388), Z(191), X(422), Z(202), WALL_H * 0.92, cm.glass, cm.blackSteel);
  addGlassWallSeg(root, X(422), Z(202), X(459), Z(202), WALL_H * 0.92, cm.glass, cm.blackSteel);
  // 3D Mondrian-style geometric relief mural on Boardroom South-West walnut wall facing NNE into Boardroom
  {
    const ax = X(353); const az = Z(180);
    const bx = X(388); const bz = Z(191);
    const len = Math.hypot(bx - ax, bz - az);
    const ang = -Math.atan2(bz - az, bx - ax);
    const muralG = new THREE.Group();
    muralG.position.set((ax + bx) * 0.5, 1.62, (az + bz) * 0.5);
    muralG.rotation.y = ang;
    const palette = ["#2a5d63", "#4c8a8d", "#c6be88", "#272c32", "#698a7c", "#d6cfb0", "#395266"];
    addBox(muralG, 0, -0.82, -0.09, len * 0.86, 1.64, 0.03, f14Mat.darkCharcoal, { cast: false });
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 3; j++) {
        const bw = (len * 0.80) / 6;
        const bh = 0.48;
        const pxM = -len * 0.40 + (i + 0.5) * bw;
        const pyM = -0.52 + j * 0.52;
        const depth = 0.03 + ((i + j) % 2) * 0.025;
        addBox(muralG, pxM, pyM - bh * 0.46, -0.11 - depth * 0.5, bw - 0.035, bh - 0.035, depth,
          new THREE.MeshStandardMaterial({ color: palette[(i * 5 + j * 3) % palette.length], roughness: 0.62 }), { cast: false });
      }
    }
    root.add(muralG);
  }

  // Iconic 3D Cobalt & Sky-Blue Sculpted Oval/Pill Wall Relief on South wall of NE Staircase (u: 384..432, v: 124.5)
  addBox(root, X(408), 0.18, Z(124.4), 3.30, 2.55, 0.08, f14Mat.slateDesk);
  const blueReliefMats = [
    new THREE.MeshStandardMaterial({ color: "#2258d6", roughness: 0.48 }),
    new THREE.MeshStandardMaterial({ color: "#42a4ef", roughness: 0.44 }),
    new THREE.MeshStandardMaterial({ color: "#1943a8", roughness: 0.52 }),
  ];
  for (let c = 0; c < 2; c++) {
    for (let r = 0; r < 3; r++) {
      const bx = X(397 + c * 22);
      const by = 0.72 + r * 0.72;
      addBox(root, bx, by - 0.24, Z(125.1), 1.36, 0.52, 0.08, blueReliefMats[0], { cast: false });
      addBox(root, bx, by - 0.18, Z(125.7), 1.08, 0.40, 0.07, blueReliefMats[1], { cast: false });
      const pill = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 16), blueReliefMats[2]);
      pill.rotation.x = Math.PI * 0.5;
      pill.scale.set(2.1, 1, 1);
      pill.position.set(bx, by, Z(126.3));
      root.add(pill);
    }
  }

  // Matte-Black Oval Boardroom Table (aligned WSW-ENE parallel to South facade!) + EXACT 10 Petrol-Teal Chairs (5 North, 5 South)
  const brX = X(408);
  const brZ = Z(168);
  const brGroup = new THREE.Group();
  brGroup.position.set(brX, 0.02, brZ);
  brGroup.rotation.y = facadeRotY + Math.PI * 0.5;
  const brTop = new THREE.Mesh(new THREE.CylinderGeometry(1.04, 1.04, 0.075, 32), f14Mat.darkCharcoal);
  brTop.scale.set(0.84, 1, 1.98);
  brTop.position.y = 0.74;
  brTop.castShadow = true;
  brTop.receiveShadow = true;
  brGroup.add(brTop);
  for (const pzPed of [-1.02, 1.02]) {
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.29, 0.72, 18), f14Mat.darkCharcoal);
    ped.position.set(0, 0.36, pzPed);
    brGroup.add(ped);
  }
  for (let i = -2; i <= 2; i++) {
    const cz = i * 0.72;
    addF14TealBoardChair(brGroup, -1.14, cz, Math.PI * 0.5);
    addF14TealBoardChair(brGroup, 1.14, cz, -Math.PI * 0.5);
  }
  root.add(brGroup);
  colliders.push({ x: brX, z: brZ, hw: 2.05, hd: 1.05 });

  // 2 Large Dark-Navy Faceted Felt Pendants with Crisp White Piping over Boardroom Table
  addFacetedFeltPendant(root, X(392), Z(163), 2.48, {
    outerTop: "#273756", outerBand: "#1a243a", rimColor: "#f2f4f8", innerColor: "#cfd8e6", scale: 1.25,
  });
  addFacetedFeltPendant(root, X(424), Z(173), 2.48, {
    outerTop: "#273756", outerBand: "#1a243a", rimColor: "#f2f4f8", innerColor: "#cfd8e6", scale: 1.25,
  });

  // Large Black Presentation TV on AV Console along East Panoramic Glass + Broadleaf Corner Plants
  addBox(root, X(452), 0.02, Z(168), 0.44, 0.62, 2.10, f14Mat.darkCharcoal);
  addBox(root, X(452.5), 0.72, Z(168), 0.08, 1.32, 2.32, f14Mat.screenDark);
  addBox(root, X(451.8), 0.78, Z(168), 0.02, 1.20, 2.20, f14Mat.screenGlow, { cast: false });
  addPlant(root, X(449), Z(145), 1.35, "#252930");
  addPlant(root, X(449), Z(194), 1.24, "#ebe6dc");

  // ── 10. Room 10 (Finance Department — EXACT 9 Desks/9 Chairs) & Room 11 (SW Lounge) ─
  // L-shaped CAD glass partition enclosing Finance (u: 94..204, v: 152..272) with North door gap u=136..152
  addWallSeg(root, X(94), Z(152), X(94), Z(212), WALL_H * 0.92, 0.14, f14Mat.greigeWall, { colliders });
  addGlassWallSeg(root, X(94), Z(152), X(136), Z(152), WALL_H * 0.92, cm.glass, cm.blackSteel);
  addGlassWallSeg(root, X(152), Z(152), X(152), Z(198), WALL_H * 0.92, cm.glass, cm.blackSteel);
  addGlassWallSeg(root, X(152), Z(198), X(204), Z(214), WALL_H * 0.92, cm.glass, cm.blackSteel);
  addGlassWallSeg(root, X(204), Z(214), X(204), Z(272), WALL_H * 0.92, cm.glass, cm.blackSteel);

  // Finance #1: North vertical (N-S) 4-seat cyan workstation island (u=116, v=176) — 4 desks, 4 chairs
  addF14WorkstationIsland(root, X(116), Z(176), 1.40, 2.65, 0, 2, 2, { horizontal: false, topMat: f14Mat.cyanDesk });
  colliders.push({ x: X(116), z: Z(176), hw: 0.78, hd: 1.38 });
  // Finance #2: Single horizontal (E-W) desk beside Column C11 (u=144, v=225) — 1 desk, 1 chair (South facing North)
  addF14ExecDesk(root, X(144), Z(225), 1.44, 0.76, 0, "S");
  colliders.push({ x: X(144), z: Z(225), hw: 0.76, hd: 0.44 });
  // Finance #3: SE vertical (N-S) 4-seat cyan workstation island (u=176, v=244) — 4 desks, 4 chairs
  addF14WorkstationIsland(root, X(176), Z(244), 1.40, 2.65, 0, 2, 2, { horizontal: false, topMat: f14Mat.cyanDesk });
  colliders.push({ x: X(176), z: Z(244), hw: 0.78, hd: 1.38 });

  // Room 11 — SW Lounge (u: 34..94, v: 152..212): Sofa on East partition facing West + 2 armchairs on West wall facing East
  addSofa(root, X(84), Z(180), 2.35, 0.72, "#4b5972", "W");
  addSofa(root, X(56), Z(165), 0.86, 0.84, "#b6875c", "E");
  addSofa(root, X(56), Z(190), 0.86, 0.84, "#b6875c", "E");
  addBox(root, X(70), 0.02, Z(178), 0.62, 0.42, 1.15, f14Mat.walnutWall);
  addPlant(root, X(42), Z(156), 1.18, "#2b2f36");

  // ── 11. Room 3 — Open Office Studio (EXACT 10 CAD Desk Groups = 30 Desks & 30 Chairs!) ─
  // 3A: Central horizontal (E-W) 6-seat cyan workstation island (u=186, v=166) — 6 desks, 6 chairs (3 North, 3 South)
  addF14WorkstationIsland(root, X(186), Z(166), 4.05, 1.44, 0, 3, 3, { horizontal: true, topMat: f14Mat.cyanDesk });
  colliders.push({ x: X(186), z: Z(166), hw: 2.08, hd: 0.78 });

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
  // (Column C7 at [215, 123] is already placed as the Central Maroon Column in Section 5)
  // Exact remaining 14 grey structural columns (0.70 x 0.70 m) at CAD grid intersections:
  const cadGreyColumns = [
    // North perimeter row (v = 28)
    [36, 28], [215, 28], [311, 28], [434, 28],
    // Middle structural row (v = 123)
    [36, 123], [126, 123], [311, 123], [434, 123],
    // South-mid structural row
    [36, 194], [126, 218], [215, 248], [311, 216], [434, 216],
    // South window bay structural column
    [311, 274],
  ];
  for (const [cu, cv] of cadGreyColumns) {
    addBox(root, X(cu), 0.02, Z(cv), 0.70, WALL_H * 0.94, 0.70, f14Mat.greigeWall);
    colliders.push({ x: X(cu), z: Z(cv), hw: 0.38, hd: 0.38 });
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

  // Accent potted plants around open office & corridor
  addPlant(root, X(142), Z(116), 1.15, "#ebe6dc");
  addPlant(root, X(300), Z(80), 1.05, "#2b2f36");

  // ── 13. Walk-Mode Architectural Ceiling Accents (strictly inside roofCapGroup!) ─
  for (const [au, av, r, rot] of [[340, 260, 3.0, 0.35], [220, 220, 2.6, -0.75], [190, 166, 2.4, 0.2]]) {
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
