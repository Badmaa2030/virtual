// 17-Story Interactive Tower — Floor Definitions, Procedural Textures & Furnishings
// Pure procedural Three.js builders (zero external asset dependencies).

import * as THREE from "three";

export const FLOOR_COUNT = 17;
export const TOWER_W = 30.7;
export const TOWER_D = 29.63;
// Unified 8-vertex architectural footprint derived directly from the 14th-floor CAD plan:
// - North core wall: z = -14.80, x = -15.35..+13.55
// - NE staircase setback notch: x = +13.55 (z = -14.80..-5.99), step-out to East curtain wall x = +15.35
// - East panoramic curtain wall: x = +15.35, z = -5.99..+14.83
// - Main angled South panoramic curtain wall: (-8.59, +5.47) -> (+15.35, +14.83) (~21.35 deg)
// - SW glass step-in return: (-8.59, +5.47) -> (-8.59, +3.09)
// - SW angled wing facade: (-15.35, +0.52) -> (-8.59, +3.09) (~20.8 deg)
// - West wall: x = -15.35, z = -14.80..+0.52 (panoramic window bay z = -12.14..-8.29)
export const TOWER_FRONT_Z_W = 0.52;
export const TOWER_FRONT_Z_E = 14.83;
export const TOWER_ARCH = Object.freeze({
  xW: -15.35,
  xE: 15.35,
  zN: -14.8,
  zSE: 14.83,
  // NE staircase setback notch
  neX: 13.55,
  neZ: -5.99,
  // SW step-in & angled wing
  swStepX: -8.59,
  swStepZMain: 5.47,
  swStepZWing: 3.09,
  swWingZW: 0.52,
  // West panoramic window bay (matches Tea Room / Kitchen window opening)
  westWinZ0: -12.14,
  westWinZ1: -8.29,
  // Vertical core shafts stacked identically across Floors 1, 2, 13, and 14
  elevShaftX0: 4.71,
  elevShaftX1: 9.81,
  elevDoorZ: -10.67,
  liftBX: 6.0,
  liftAX: 8.56,
  liftDoorW: 2.24,
  stairX0: 9.81,
  stairX1: 13.55,
  stairZ0: -14.8,
  stairZ1: -5.99,
  // Master 16 structural column grid (0.70 x 0.70 m) from 14th-floor CAD plan
  columns: Object.freeze([
    // North perimeter row
    [-15.06, -14.71],
    [-2.19, -14.71],
    [4.71, -14.71],
    [13.55, -14.71],
    // Mid structural spine (aligns with NE notch & core corridors)
    [-15.06, -5.99],
    [-8.59, -5.99],
    [-2.19, -5.99],
    [4.71, -5.99],
    [13.55, -5.99],
    // South-mid structural row
    [-15.06, 0.52],
    [-8.59, 2.72],
    [-2.19, 5.47],
    [4.71, 2.54],
    [13.55, 2.54],
    // South window bay structural columns
    [4.71, 7.86],
    [13.55, 11.53],
  ]),
});
export const PODIUM_Y = 0.42;
export const FLOOR_HEIGHT = 4.2;
export const SLAB_THICKNESS = 0.36;
export const VISITABLE_FLOORS = Object.freeze([1, 2, 13, 14]);
export function isVisitableFloor(floorNum) {
  return VISITABLE_FLOORS.includes(Math.round(floorNum));
}

export function getTowerFrontZ(x) {
  const A = TOWER_ARCH;
  if (x < A.swStepX) {
    const tW = (x - A.xW) / (A.swStepX - A.xW);
    return A.swWingZW + tW * (A.swStepZWing - A.swWingZW);
  }
  const tM = (x - A.swStepX) / (A.xE - A.swStepX);
  return A.swStepZMain + tM * (A.zSE - A.swStepZMain);
}

export function getTowerFrontInfo() {
  const A = TOWER_ARCH;
  const xW = A.swStepX;
  const xE = A.xE;
  const zW = A.swStepZMain;
  const zE = A.zSE;
  const dx = xE - xW;
  const dz = zE - zW;
  const len = Math.hypot(dx, dz);
  // Outward unit normal pointing SSW (+Z, -X)
  const nx = -dz / len;
  const nz = dx / len;
  // Rotation around Y so local +X runs from West->East along main South glass and local +Z faces outward
  const rotY = -Math.atan2(dz, dx);

  const wDx = A.swStepX - A.xW;
  const wDz = A.swStepZWing - A.swWingZW;
  const wLen = Math.hypot(wDx, wDz);
  const wRotY = -Math.atan2(wDz, wDx);

  return {
    xW,
    zW,
    xE,
    zE,
    midX: (xW + xE) * 0.5,
    midZ: (zW + zE) * 0.5,
    len,
    nx,
    nz,
    rotY,
    slope: dz / dx,
    swWing: {
      xW: A.xW,
      zW: A.swWingZW,
      xE: A.swStepX,
      zE: A.swStepZWing,
      midX: (A.xW + A.swStepX) * 0.5,
      midZ: (A.swWingZW + A.swStepZWing) * 0.5,
      len: wLen,
      nx: -wDz / wLen,
      nz: wDx / wLen,
      rotY: wRotY,
      slope: wDz / wDx,
    },
    neNotch: {
      xInner: A.neX,
      xOuter: A.xE,
      zNorth: A.zN,
      zReturn: A.neZ,
    },
  };
}

export function getTowerFootprintPoly(margin = 0) {
  const A = TOWER_ARCH;
  const info = getTowerFrontInfo();
  const secMain = 1 / info.nz;
  const secWing = 1 / info.swWing.nz;
  const xW = A.xW - margin;
  const xE = A.xE + margin;
  const zN = A.zN - margin;
  const neX = A.neX + margin;
  const neZ = A.neZ - margin;
  const swX = A.swStepX - margin;
  const zMainAt = (x) => A.swStepZMain + ((x - A.swStepX) / (A.xE - A.swStepX)) * (A.zSE - A.swStepZMain) + margin * secMain;
  const zWingAt = (x) => A.swWingZW + ((x - A.xW) / (A.swStepX - A.xW)) * (A.swStepZWing - A.swWingZW) + margin * secWing;

  return [
    [xW, zN],
    [neX, zN],
    [neX, neZ],
    [xE, neZ],
    [xE, zMainAt(xE)],
    [swX, zMainAt(swX)],
    [swX, zWingAt(swX)],
    [xW, zWingAt(xW)],
  ];
}

export function getFloorElevation(floorNum) {
  const f = Math.max(1, Math.min(FLOOR_COUNT, Math.round(floorNum)));
  return PODIUM_Y + (f - 1) * FLOOR_HEIGHT;
}

export function getFloorFootprint(_floorNum) {
  return { w: TOWER_W, d: TOWER_D, terrace: 0 };
}

export const FLOOR_SPECS = Object.freeze([
  {
    floor: 1,
    name: "Central Park Lobby",
    short: "Lobby",
    tagline: "Reception, Mont Blanc boutique, Segafredo 2-storey cafe, Smart Store & twin lifts",
    floorStyle: "marble",
    accent: "#d9a640",
    wallColor: "#ece5d6",
    trimColor: "#1d2128",
    facadeTint: "#ded5c5",
    lightColor: "#fff1d6",
    lightIntensity: 1.45,
    isOutdoor: false,
    featured: true,
    npcCount: 3,
    spawn: { x: -1.3, z: -4.4, yaw: Math.PI },
  },
  {
    floor: 2,
    name: "TechPack · 2nd Floor",
    short: "2F",
    tagline: "Oak open studio, orange conference room, curved reception, kitchen & dartboard",
    floorStyle: "oak",
    accent: "#e37f38",
    wallColor: "#f0ebde",
    trimColor: "#3a3530",
    facadeTint: "#dfd0bd",
    lightColor: "#ffe8c8",
    lightIntensity: 1.38,
    isOutdoor: false,
    featured: true,
    npcCount: 3,
    spawn: { x: -8.8, z: -9.3, yaw: -Math.PI * 0.5 },
  },
  {
    floor: 3,
    name: "Botanical Library",
    short: "Library",
    tagline: "Walnut bookshelves, brass banker lamps, reading tables & quiet armchairs",
    floorStyle: "oak_dark",
    accent: "#2d6a4f",
    wallColor: "#e8dfd1",
    trimColor: "#3b2c20",
    facadeTint: "#d5cbb9",
    lightColor: "#ffe8c6",
    lightIntensity: 1.15,
    isOutdoor: false,
    npcCount: 2,
    spawn: { x: 0, z: 4.2, yaw: Math.PI },
  },
  {
    floor: 4,
    name: "Design Studio",
    short: "Studio",
    tagline: "Drafting desks, prototype plinths, color wall & makerspace workbenches",
    floorStyle: "terrazzo",
    accent: "#3d6cb9",
    wallColor: "#f0f2f4",
    trimColor: "#2e3640",
    facadeTint: "#d7dde2",
    lightColor: "#f5f8ff",
    lightIntensity: 1.25,
    isOutdoor: false,
    npcCount: 2,
    spawn: { x: 0, z: 4.0, yaw: Math.PI },
  },
  {
    floor: 5,
    name: "Arcade Lounge",
    short: "Arcade",
    tagline: "Retro glowing cabinets, table tennis, claw machine & lounge seating",
    floorStyle: "slate",
    accent: "#e05a47",
    wallColor: "#292e3b",
    trimColor: "#1b1f29",
    facadeTint: "#c8ced8",
    lightColor: "#ffd8b8",
    lightIntensity: 1.1,
    isOutdoor: false,
    npcCount: 3,
    spawn: { x: 0, z: 4.2, yaw: Math.PI },
  },
  {
    floor: 6,
    name: "Sky Conservatory",
    short: "Garden",
    tagline: "Glass-walled greenhouse, terraced planters & animated koi reflecting pond",
    floorStyle: "stone_garden",
    accent: "#388e5c",
    wallColor: "#e4efe4",
    trimColor: "#2f4f38",
    facadeTint: "#c9dccb",
    lightColor: "#effff0",
    lightIntensity: 1.4,
    isOutdoor: false,
    npcCount: 2,
    spawn: { x: 0, z: 5.0, yaw: Math.PI },
  },
  {
    floor: 7,
    name: "Wellness & Spa",
    short: "Spa",
    tagline: "Cedar sauna alcove, warm plunge pool, yoga studio & sunlit bamboo screen",
    floorStyle: "limestone",
    accent: "#4a8c8b",
    wallColor: "#ebeae3",
    trimColor: "#7c654d",
    facadeTint: "#dcd9cf",
    lightColor: "#fff0da",
    lightIntensity: 1.2,
    isOutdoor: false,
    npcCount: 2,
    spawn: { x: 0, z: 4.2, yaw: Math.PI },
  },
  {
    floor: 8,
    name: "Engineering Hub",
    short: "Workspace",
    tagline: "Collaborative desk pods, glass conference suite & acoustic timber ceiling",
    floorStyle: "terrazzo",
    accent: "#2e5f88",
    wallColor: "#edf0f3",
    trimColor: "#353c45",
    facadeTint: "#d5dce3",
    lightColor: "#f6f9ff",
    lightIntensity: 1.25,
    isOutdoor: false,
    npcCount: 3,
    spawn: { x: 0, z: 4.2, yaw: Math.PI },
  },
  {
    floor: 9,
    name: "Art Gallery",
    short: "Gallery",
    tagline: "Sculpture plinths, framed geometric canvases & minimalist viewing benches",
    floorStyle: "gallery_white",
    accent: "#a44a3f",
    wallColor: "#f6f5f2",
    trimColor: "#2b2b2b",
    facadeTint: "#e6e4de",
    lightColor: "#fffcf5",
    lightIntensity: 1.4,
    isOutdoor: false,
    npcCount: 2,
    spawn: { x: 0, z: 4.5, yaw: Math.PI },
  },
  {
    floor: 10,
    name: "Music Lounge",
    short: "Music",
    tagline: "Grand piano, vinyl listening wall, recording booth & velvet sofa",
    floorStyle: "oak_dark",
    accent: "#8f4f6b",
    wallColor: "#3b3036",
    trimColor: "#241d21",
    facadeTint: "#d6c8cc",
    lightColor: "#ffe0c2",
    lightIntensity: 1.1,
    isOutdoor: false,
    npcCount: 2,
    spawn: { x: 0, z: 4.0, yaw: Math.PI },
  },
  {
    floor: 11,
    name: "Culinary Hall",
    short: "Dining",
    tagline: "Chef's island kitchen, copper pot rack, herb wall & long banquet table",
    floorStyle: "oak",
    accent: "#b56a3b",
    wallColor: "#f1e8dc",
    trimColor: "#4b382a",
    facadeTint: "#ded2c2",
    lightColor: "#ffe4c0",
    lightIntensity: 1.3,
    isOutdoor: false,
    npcCount: 3,
    spawn: { x: 0, z: 4.0, yaw: Math.PI },
  },
  {
    floor: 12,
    name: "Screening Suite",
    short: "Cinema",
    tagline: "Tiered velvet seating, animated wide projection screen & popcorn bar",
    floorStyle: "carpet_dark",
    accent: "#a8323e",
    wallColor: "#252028",
    trimColor: "#171419",
    facadeTint: "#c6bec8",
    lightColor: "#ffccd0",
    lightIntensity: 0.9,
    isOutdoor: false,
    npcCount: 2,
    spawn: { x: 0, z: 4.0, yaw: Math.PI },
  },
  {
    floor: 13,
    name: "TechPack · Software",
    short: "13F",
    tagline: "Software Group open rows, foosball lounge, standing desks & wood wall unit",
    floorStyle: "oak",
    accent: "#2f56c7",
    wallColor: "#ece5d6",
    trimColor: "#3a3f4a",
    facadeTint: "#dbd4c8",
    lightColor: "#eef4ff",
    lightIntensity: 1.35,
    isOutdoor: false,
    featured: true,
    npcCount: 2,
    spawn: { x: -8.4, z: 3.6, yaw: Math.PI * 0.5 },
  },
  {
    floor: 14,
    name: "TechPack · 14th Floor",
    short: "14F",
    tagline: "Granite island tea room, neon lounge, teal team desks & executive boardroom",
    floorStyle: "deck",
    accent: "#ff5ea8",
    wallColor: "#e6dfd4",
    trimColor: "#4a3a34",
    facadeTint: "#d9d3c9",
    lightColor: "#fff0dc",
    lightIntensity: 1.45,
    isOutdoor: false,
    featured: true,
    npcCount: 2,
    spawn: { x: 6.4, z: 6.8, yaw: Math.PI * 0.5 },
  },
  {
    floor: 15,
    name: "Executive Suites",
    short: "15F",
    tagline: "Upper glass-tower offices with panoramic skyline views",
    floorStyle: "terrazzo",
    accent: "#1f6b8a",
    wallColor: "#edf1f4",
    trimColor: "#1d2329",
    facadeTint: "#dfe5ea",
    lightColor: "#eef6ff",
    lightIntensity: 1.25,
    isOutdoor: false,
    npcCount: 2,
    spawn: { x: 0, z: 4.2, yaw: Math.PI },
  },
  {
    floor: 16,
    name: "Skyline Offices",
    short: "16F",
    tagline: "High-floor glass office level overlooking central Ulaanbaatar",
    floorStyle: "terrazzo",
    accent: "#1f6b8a",
    wallColor: "#edf1f4",
    trimColor: "#1d2329",
    facadeTint: "#dfe5ea",
    lightColor: "#eef6ff",
    lightIntensity: 1.25,
    isOutdoor: false,
    npcCount: 2,
    spawn: { x: 0, z: 4.2, yaw: Math.PI },
  },
  {
    floor: 17,
    name: "Penthouse Crown",
    short: "17F",
    tagline: "Top floor beneath the illuminated Central Park crown",
    floorStyle: "slate",
    accent: "#1f6b8a",
    wallColor: "#e8edf2",
    trimColor: "#1d2329",
    facadeTint: "#dfe5ea",
    lightColor: "#eef6ff",
    lightIntensity: 1.3,
    isOutdoor: false,
    npcCount: 2,
    spawn: { x: 0, z: 4.2, yaw: Math.PI },
  },
]);

export function getFloorSpec(floorNum) {
  const f = Math.max(1, Math.min(FLOOR_COUNT, Math.round(floorNum)));
  return FLOOR_SPECS[f - 1];
}

// ─── Procedural Canvas Textures (Zero External Files) ────────────────────────
function configureTex(canvas, repeatX = 1, repeatY = 1, maxAniso = 4) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAniso;
  return tex;
}

export function createMaterialLibrary(maxAniso = 4) {
  const textures = [];
  const materials = [];
  const trackTex = (t) => {
    textures.push(t);
    return t;
  };
  const trackMat = (m) => {
    materials.push(m);
    return m;
  };

  // Helper to create patterned floor textures
  const makeFloorTex = (style, rx = 4, ry = 4) => {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    const g = c.getContext("2d");

    if (style === "marble" || style === "gallery_white") {
      g.fillStyle = style === "gallery_white" ? "#f2f1ed" : "#ebe6dc";
      g.fillRect(0, 0, 256, 256);
      // Tile grid
      g.strokeStyle = style === "gallery_white" ? "rgba(180,176,168,0.35)" : "rgba(150,140,124,0.35)";
      g.lineWidth = 2;
      for (let i = 0; i <= 256; i += 64) {
        g.beginPath();
        g.moveTo(i, 0);
        g.lineTo(i, 256);
        g.stroke();
        g.beginPath();
        g.moveTo(0, i);
        g.lineTo(256, i);
        g.stroke();
      }
      if (style === "marble") {
        // Subtle veins
        g.strokeStyle = "rgba(170,162,148,0.22)";
        g.lineWidth = 1.6;
        for (let k = 0; k < 10; k++) {
          g.beginPath();
          let vx = (k * 47) % 256;
          let vy = 0;
          g.moveTo(vx, vy);
          for (let s = 0; s < 6; s++) {
            vx += Math.sin(k + s * 1.4) * 28;
            vy += 45;
            g.lineTo(vx, vy);
          }
          g.stroke();
        }
        // Brass diamond corner inlays
        g.fillStyle = "rgba(184,138,68,0.45)";
        for (let x = 0; x <= 256; x += 128) {
          for (let y = 0; y <= 256; y += 128) {
            g.beginPath();
            g.moveTo(x, y - 5);
            g.lineTo(x + 5, y);
            g.lineTo(x, y + 5);
            g.lineTo(x - 5, y);
            g.closePath();
            g.fill();
          }
        }
      }
    } else if (style === "oak" || style === "oak_dark" || style === "deck") {
      const base =
        style === "oak_dark"
          ? ["#6e4c33", "#64442d", "#78543a"]
          : style === "deck"
            ? ["#a68460", "#9c7a57", "#b08e68"]
            : ["#c59b6d", "#bc9163", "#cfab7e"];
      const plankH = style === "deck" ? 24 : 32;
      for (let row = 0; row < 256 / plankH; row++) {
        const y = row * plankH;
        const shift = (row % 2) * 64;
        for (let col = -1; col < 3; col++) {
          const x = col * 128 + shift;
          g.fillStyle = base[(row * 7 + col * 3 + 9) % base.length];
          g.fillRect(x, y, 128, plankH);
          g.strokeStyle = "rgba(40,24,10,0.28)";
          g.lineWidth = 1.5;
          g.strokeRect(x, y, 128, plankH);
          // Fine grain
          g.strokeStyle = "rgba(255,235,205,0.08)";
          for (let s = 4; s < plankH; s += 6) {
            g.beginPath();
            g.moveTo(x + 2, y + s);
            g.lineTo(x + 126, y + s + Math.sin(row + s) * 1.2);
            g.stroke();
          }
        }
      }
    } else if (style === "terrazzo" || style === "limestone" || style === "stone_garden") {
      g.fillStyle =
        style === "stone_garden" ? "#b9c4b5" : style === "limestone" ? "#dfd8cb" : "#e3e5e6";
      g.fillRect(0, 0, 256, 256);
      const colors =
        style === "terrazzo"
          ? ["#7d8b96", "#c69c72", "#4e6d8a", "#ffffff", "#b8b0a4"]
          : style === "stone_garden"
            ? ["#8ca086", "#d2d8cc", "#6d7d69", "#a89f8f"]
            : ["#cbc3b5", "#ece6dc", "#b5aa98"];
      for (let i = 0; i < (style === "terrazzo" ? 180 : 90); i++) {
        const px = (i * 73) % 256;
        const py = (i * 137 + 19) % 256;
        const r = 1.5 + (i % 4) * 1.1;
        g.fillStyle = colors[i % colors.length];
        g.globalAlpha = style === "terrazzo" ? 0.55 : 0.25;
        g.fillRect(px, py, r, r * 0.9);
      }
      g.globalAlpha = 1;
      g.strokeStyle = "rgba(90,92,85,0.18)";
      g.lineWidth = 2;
      for (let i = 0; i <= 256; i += 64) {
        g.beginPath();
        g.moveTo(i, 0);
        g.lineTo(i, 256);
        g.stroke();
        g.beginPath();
        g.moveTo(0, i);
        g.lineTo(256, i);
        g.stroke();
      }
    } else if (style === "slate" || style === "carpet_dark") {
      g.fillStyle = style === "carpet_dark" ? "#3b232a" : "#3a404c";
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 420; i++) {
        const px = (i * 59) % 256;
        const py = (i * 97 + 13) % 256;
        g.fillStyle = style === "carpet_dark" ? "rgba(255,200,210,0.06)" : "rgba(255,255,255,0.05)";
        g.fillRect(px, py, 3, 3);
      }
      if (style === "slate") {
        g.strokeStyle = "rgba(20,24,32,0.35)";
        g.lineWidth = 2;
        for (let i = 0; i <= 256; i += 64) {
          g.beginPath();
          g.moveTo(i, 0);
          g.lineTo(i, 256);
          g.stroke();
          g.beginPath();
          g.moveTo(0, i);
          g.lineTo(256, i);
          g.stroke();
        }
      }
    }
    return trackTex(configureTex(c, rx, ry, maxAniso));
  };

  // Floor materials
  const floors = {
    marble: trackMat(
      new THREE.MeshStandardMaterial({
        map: makeFloorTex("marble", 5, 4),
        roughness: 0.28,
        metalness: 0.06,
      }),
    ),
    oak: trackMat(
      new THREE.MeshStandardMaterial({
        map: makeFloorTex("oak", 5, 4),
        roughness: 0.56,
        metalness: 0.02,
      }),
    ),
    oak_dark: trackMat(
      new THREE.MeshStandardMaterial({
        map: makeFloorTex("oak_dark", 5, 4),
        roughness: 0.54,
        metalness: 0.04,
      }),
    ),
    terrazzo: trackMat(
      new THREE.MeshStandardMaterial({
        map: makeFloorTex("terrazzo", 5, 4),
        roughness: 0.42,
        metalness: 0.05,
      }),
    ),
    slate: trackMat(
      new THREE.MeshStandardMaterial({
        map: makeFloorTex("slate", 5, 4),
        roughness: 0.62,
        metalness: 0.08,
      }),
    ),
    stone_garden: trackMat(
      new THREE.MeshStandardMaterial({
        map: makeFloorTex("stone_garden", 5, 4),
        roughness: 0.78,
        metalness: 0.02,
      }),
    ),
    limestone: trackMat(
      new THREE.MeshStandardMaterial({
        map: makeFloorTex("limestone", 5, 4),
        roughness: 0.68,
        metalness: 0.02,
      }),
    ),
    gallery_white: trackMat(
      new THREE.MeshStandardMaterial({
        map: makeFloorTex("gallery_white", 5, 4),
        roughness: 0.34,
        metalness: 0.03,
      }),
    ),
    carpet_dark: trackMat(
      new THREE.MeshStandardMaterial({
        map: makeFloorTex("carpet_dark", 6, 5),
        roughness: 0.92,
        metalness: 0.0,
      }),
    ),
    deck: trackMat(
      new THREE.MeshStandardMaterial({
        map: makeFloorTex("deck", 6, 5),
        roughness: 0.72,
        metalness: 0.02,
      }),
    ),
  };

  // Shared architectural PBR materials (varied roughness & metalness)
  const concreteSlab = trackMat(
    new THREE.MeshStandardMaterial({ color: "#dad4c8", roughness: 0.84, metalness: 0.02 }),
  );
  const concreteTrim = trackMat(
    new THREE.MeshStandardMaterial({ color: "#c4bcae", roughness: 0.78, metalness: 0.04 }),
  );
  const travertine = trackMat(
    new THREE.MeshStandardMaterial({ color: "#e8e0d2", roughness: 0.74, metalness: 0.02 }),
  );
  const cedar = trackMat(
    new THREE.MeshStandardMaterial({ color: "#a87246", roughness: 0.66, metalness: 0.02 }),
  );
  const walnut = trackMat(
    new THREE.MeshStandardMaterial({ color: "#543826", roughness: 0.56, metalness: 0.04 }),
  );
  const oakLight = trackMat(
    new THREE.MeshStandardMaterial({ color: "#c69e6d", roughness: 0.62, metalness: 0.02 }),
  );
  const brass = trackMat(
    new THREE.MeshStandardMaterial({ color: "#c99a4a", roughness: 0.28, metalness: 0.86 }),
  );
  const darkMetal = trackMat(
    new THREE.MeshStandardMaterial({ color: "#2d3238", roughness: 0.42, metalness: 0.74 }),
  );
  const brushedSteel = trackMat(
    new THREE.MeshStandardMaterial({ color: "#b9c2cc", roughness: 0.3, metalness: 0.85 }),
  );
  const terracotta = trackMat(
    new THREE.MeshStandardMaterial({ color: "#b96446", roughness: 0.82, metalness: 0.02 }),
  );
  const whitePlaster = trackMat(
    new THREE.MeshStandardMaterial({ color: "#f4f2ec", roughness: 0.86, metalness: 0.0 }),
  );
  const creamFabric = trackMat(
    new THREE.MeshStandardMaterial({ color: "#ece5d8", roughness: 0.92, metalness: 0.0 }),
  );
  const sageFabric = trackMat(
    new THREE.MeshStandardMaterial({ color: "#6e8a72", roughness: 0.9, metalness: 0.0 }),
  );
  const velvetRed = trackMat(
    new THREE.MeshStandardMaterial({ color: "#8c2c38", roughness: 0.88, metalness: 0.02 }),
  );
  const navyFabric = trackMat(
    new THREE.MeshStandardMaterial({ color: "#324966", roughness: 0.9, metalness: 0.0 }),
  );
  const leafDark = trackMat(
    new THREE.MeshStandardMaterial({ color: "#3c6f46", roughness: 0.78, metalness: 0.0 }),
  );
  const leafBright = trackMat(
    new THREE.MeshStandardMaterial({ color: "#5e9855", roughness: 0.76, metalness: 0.0 }),
  );
  const soil = trackMat(
    new THREE.MeshStandardMaterial({ color: "#5a4232", roughness: 0.96, metalness: 0.0 }),
  );
  const waterMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: "#3f9eb5",
      roughness: 0.08,
      metalness: 0.08,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    }),
  );
  const glassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#cbe6f5",
      roughness: 0.09,
      metalness: 0.14,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const railGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#d4ecfa",
      roughness: 0.1,
      metalness: 0.12,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const warmGlow = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#fff3d1",
      emissive: new THREE.Color("#ffb85e"),
      emissiveIntensity: 1.15,
      roughness: 0.3,
    }),
  );
  const coolGlow = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#e6f5ff",
      emissive: new THREE.Color("#7dc4ff"),
      emissiveIntensity: 0.95,
      roughness: 0.25,
    }),
  );
  const brickMat = trackMat(
    new THREE.MeshStandardMaterial({ color: "#9c4e38", roughness: 0.88, metalness: 0.02 }),
  );
  const pianoBlack = trackMat(
    new THREE.MeshStandardMaterial({ color: "#1c1e22", roughness: 0.16, metalness: 0.3 }),
  );
  const ceramicWhite = trackMat(
    new THREE.MeshStandardMaterial({ color: "#f6f6f2", roughness: 0.25, metalness: 0.06 }),
  );

  // Procedural Paintings for Art Gallery
  const makePaintingMat = (seed) => {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 192;
    const g = c.getContext("2d");
    const palettes = [
      ["#f3ead8", "#c85a3a", "#264e70", "#d4a34c"],
      ["#1f2c3d", "#e38b5b", "#f0e6d2", "#51828e"],
      ["#eef0eb", "#2f6a4f", "#d66853", "#1e272e"],
      ["#f5ede0", "#8b4f6b", "#3a6b88", "#e0a94c"],
    ];
    const pal = palettes[seed % palettes.length];
    g.fillStyle = pal[0];
    g.fillRect(0, 0, 256, 192);
    g.fillStyle = pal[1];
    g.beginPath();
    g.arc(72 + (seed * 31) % 90, 96, 56, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = pal[2];
    g.fillRect(110 - (seed * 17) % 40, 32, 118, 92);
    g.fillStyle = pal[3];
    g.beginPath();
    g.moveTo(40, 160);
    g.lineTo(140, 74);
    g.lineTo(220, 160);
    g.closePath();
    g.fill();
    const tex = trackTex(configureTex(c, 1, 1, maxAniso));
    return trackMat(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72, metalness: 0.0 }));
  };

  // Floor directory canvas
  const makeDirectoryMat = () => {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 384;
    const g = c.getContext("2d");
    g.fillStyle = "#1f2422";
    g.fillRect(0, 0, 512, 384);
    g.strokeStyle = "#c99a4a";
    g.lineWidth = 6;
    g.strokeRect(12, 12, 488, 360);
    g.fillStyle = "#f2eadc";
    g.font = "bold 24px system-ui, sans-serif";
    g.fillText("TOWER DIRECTORY", 34, 52);
    g.strokeStyle = "rgba(201,154,74,0.5)";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(34, 66);
    g.lineTo(478, 66);
    g.stroke();

    g.font = "600 17px system-ui, sans-serif";
    for (let i = 0; i < 14; i++) {
      const col = i < 7 ? 0 : 1;
      const row = i % 7;
      const x = 36 + col * 234;
      const y = 104 + row * 38;
      const spec = FLOOR_SPECS[i];
      g.fillStyle = "#c99a4a";
      g.fillText(String(spec.floor).padStart(2, "0"), x, y);
      g.fillStyle = "#f0ebe1";
      g.fillText(spec.name, x + 32, y);
    }
    const tex = trackTex(configureTex(c, 1, 1, maxAniso));
    return trackMat(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, metalness: 0.1 }));
  };

  // Cinema screen animated canvas
  const cinemaCanvas = document.createElement("canvas");
  cinemaCanvas.width = 512;
  cinemaCanvas.height = 256;
  const cinemaCtx = cinemaCanvas.getContext("2d");
  const cinemaTex = trackTex(configureTex(cinemaCanvas, 1, 1, maxAniso));
  cinemaTex.wrapS = THREE.ClampToEdgeWrapping;
  cinemaTex.wrapT = THREE.ClampToEdgeWrapping;
  const cinemaMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: cinemaTex,
      emissiveMap: cinemaTex,
      emissive: new THREE.Color("#ffffff"),
      emissiveIntensity: 0.9,
      roughness: 0.35,
    }),
  );

  // Floor badge texture factory (for elevator door transom)
  const floorSignCache = new Map();
  const getFloorSignMat = (floorNum) => {
    if (floorSignCache.has(floorNum)) return floorSignCache.get(floorNum);
    const spec = getFloorSpec(floorNum);
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 64;
    const g = c.getContext("2d");
    g.fillStyle = "#1c201e";
    g.fillRect(0, 0, 256, 64);
    g.fillStyle = "#d9a959";
    g.font = "bold 32px system-ui, sans-serif";
    g.textAlign = "left";
    g.textBaseline = "middle";
    g.fillText(`${String(floorNum).padStart(2, "0")}`, 18, 33);
    g.fillStyle = "#f2ede4";
    g.font = "600 22px system-ui, sans-serif";
    g.fillText(spec.short.toUpperCase(), 74, 33);
    const tex = trackTex(configureTex(c, 1, 1, maxAniso));
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    const mat = trackMat(
      new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: new THREE.Color("#fff5e0"),
        emissiveIntensity: 0.35,
        roughness: 0.4,
      }),
    );
    floorSignCache.set(floorNum, mat);
    return mat;
  };

  return {
    floors,
    concreteSlab,
    concreteTrim,
    travertine,
    cedar,
    walnut,
    oakLight,
    brass,
    darkMetal,
    brushedSteel,
    terracotta,
    whitePlaster,
    creamFabric,
    sageFabric,
    velvetRed,
    navyFabric,
    leafDark,
    leafBright,
    soil,
    waterMat,
    glassMat,
    railGlassMat,
    warmGlow,
    coolGlow,
    brickMat,
    pianoBlack,
    ceramicWhite,
    paintingMats: [0, 1, 2, 3].map(makePaintingMat),
    directoryMat: makeDirectoryMat(),
    cinemaCanvas,
    cinemaCtx,
    cinemaTex,
    cinemaMat,
    getFloorSignMat,
    glowMaterials: [warmGlow, coolGlow],
    dispose() {
      textures.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

// ─── Small Reusable Furniture Helpers (Bottom-Center Grounded at y = 0) ──────
function addBox(parent, w, h, d, mat, x, y, z, shadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h * 0.5, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function addCyl(parent, rt, rb, h, mat, x, y, z, segs = 12, shadow = true) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segs), mat);
  m.position.set(x, y + h * 0.5, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function addPlant(parent, mats, x, z, scale = 1, yBase = 0) {
  const g = new THREE.Group();
  g.position.set(x, yBase, z);
  addCyl(g, 0.34 * scale, 0.26 * scale, 0.52 * scale, mats.terracotta, 0, 0, 0, 10);
  addCyl(g, 0.3 * scale, 0.3 * scale, 0.08 * scale, mats.soil, 0, 0.48 * scale, 0, 10, false);
  addCyl(g, 0.06 * scale, 0.08 * scale, 0.9 * scale, mats.walnut, 0, 0.5 * scale, 0, 8);
  const foliage = [
    [0, 1.35, 0, 0.52],
    [0.26, 1.15, 0.16, 0.36],
    [-0.24, 1.2, -0.14, 0.34],
    [0.08, 1.65, -0.06, 0.32],
  ];
  for (const [fx, fy, fz, fr] of foliage) {
    const b = new THREE.Mesh(
      new THREE.IcosahedronGeometry(fr * scale, 0),
      fy > 1.3 ? mats.leafBright : mats.leafDark,
    );
    b.position.set(fx * scale, fy * scale, fz * scale);
    b.castShadow = true;
    b.receiveShadow = true;
    g.add(b);
  }
  parent.add(g);
  return g;
}

function addTree(parent, mats, x, z, scale = 1, yBase = 0) {
  const g = new THREE.Group();
  g.position.set(x, yBase, z);
  addCyl(g, 0.18 * scale, 0.24 * scale, 1.6 * scale, mats.walnut, 0, 0, 0, 8);
  const clusters = [
    [0, 2.05, 0, 0.92, mats.leafDark],
    [0.48, 1.75, 0.32, 0.62, mats.leafBright],
    [-0.45, 1.85, -0.25, 0.66, mats.leafDark],
    [0.05, 2.55, -0.15, 0.58, mats.leafBright],
  ];
  for (const [cx, cy, cz, cr, cm] of clusters) {
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(cr * scale, 0), cm);
    m.position.set(cx * scale, cy * scale, cz * scale);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  parent.add(g);
  return g;
}

function addChair(parent, mats, x, z, rotY = 0, fabricMat = null) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rotY;
  const seatMat = fabricMat || mats.creamFabric;
  for (const [lx, lz] of [
    [-0.22, -0.22],
    [0.22, -0.22],
    [-0.22, 0.22],
    [0.22, 0.22],
  ]) {
    addBox(g, 0.06, 0.44, 0.06, mats.walnut, lx, 0, lz);
  }
  addBox(g, 0.52, 0.09, 0.52, seatMat, 0, 0.42, 0);
  addBox(g, 0.52, 0.46, 0.08, seatMat, 0, 0.48, -0.22);
  parent.add(g);
  return g;
}

function addSofa(parent, mats, x, z, rotY = 0, width = 2.6, fabricMat = null) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rotY;
  const fm = fabricMat || mats.sageFabric;
  addBox(g, width, 0.14, 0.92, mats.walnut, 0, 0, 0);
  addBox(g, width - 0.1, 0.34, 0.88, fm, 0, 0.14, 0);
  addBox(g, width, 0.55, 0.18, fm, 0, 0.44, -0.37);
  addBox(g, 0.2, 0.42, 0.9, fm, -width * 0.5 + 0.1, 0.14, 0);
  addBox(g, 0.2, 0.42, 0.9, fm, width * 0.5 - 0.1, 0.14, 0);
  parent.add(g);
  return g;
}

function addPendantLamp(parent, mats, x, z, ceilingY = FLOOR_HEIGHT - SLAB_THICKNESS) {
  const g = new THREE.Group();
  const cordLen = 1.05;
  addCyl(g, 0.015, 0.015, cordLen, mats.darkMetal, x, ceilingY - cordLen, z, 6, false);
  addCyl(g, 0.08, 0.26, 0.18, mats.brass, x, ceilingY - cordLen - 0.14, z, 10, false);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), mats.warmGlow);
  bulb.position.set(x, ceilingY - cordLen - 0.18, z);
  g.add(bulb);
  parent.add(g);
}

function addTable(parent, mats, x, z, w = 1.4, d = 1.0, topMat = null) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  addBox(g, w, 0.08, d, topMat || mats.oakLight, 0, 0.72, 0);
  for (const [lx, lz] of [
    [-w * 0.42, -d * 0.38],
    [w * 0.42, -d * 0.38],
    [-w * 0.42, d * 0.38],
    [w * 0.42, d * 0.38],
  ]) {
    addBox(g, 0.07, 0.72, 0.07, mats.darkMetal, lx, 0, lz);
  }
  parent.add(g);
  return g;
}

function addRug(parent, x, z, w, d, color) {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(w, 0.03, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.96, metalness: 0.0 }),
  );
  m.position.set(x, 0.015, z);
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function addMiniNpc(parent, x, z, rotY, shirtColor, pantsColor, skinColor = "#e7bfa0", hairColor = "#3c2a1e") {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rotY;
  const skinMat = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.78 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.8 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: pantsColor, roughness: 0.86 });
  const hairMat = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.88 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: "#262322", roughness: 0.7 });

  addBox(g, 0.16, 0.1, 0.24, shoeMat, -0.11, 0, 0.02);
  addBox(g, 0.16, 0.1, 0.24, shoeMat, 0.11, 0, 0.02);
  addBox(g, 0.16, 0.54, 0.16, pantsMat, -0.11, 0.1, 0);
  addBox(g, 0.16, 0.54, 0.16, pantsMat, 0.11, 0.1, 0);
  addBox(g, 0.44, 0.58, 0.26, shirtMat, 0, 0.64, 0);
  addBox(g, 0.14, 0.52, 0.14, shirtMat, -0.29, 0.68, 0);
  addBox(g, 0.14, 0.52, 0.14, shirtMat, 0.29, 0.68, 0);
  addBox(g, 0.4, 0.4, 0.38, skinMat, 0, 1.24, 0);
  addBox(g, 0.44, 0.14, 0.42, hairMat, 0, 1.56, -0.01);
  addBox(g, 0.44, 0.28, 0.08, hairMat, 0, 1.34, -0.19);
  const eyeMat = new THREE.MeshStandardMaterial({ color: "#1c1c1e", roughness: 0.4 });
  addBox(g, 0.05, 0.06, 0.02, eyeMat, -0.09, 1.4, 0.2, false);
  addBox(g, 0.05, 0.06, 0.02, eyeMat, 0.09, 1.4, 0.2, false);

  g.userData.isNpc = true;
  g.userData.baseRotY = rotY;
  g.userData.phase = (x * 1.7 + z * 2.3) % (Math.PI * 2);
  parent.add(g);
  return g;
}

// ─── Core Builder: Floor Furnishings by Floor Number (1..14) ────────────────
export function populateFloorInterior(floorNum, interiorGroup, mats, animHandles, colliders, interactives) {
  const f = floorNum;
  const fp = getFloorFootprint(f);
  const hw = fp.w * 0.5 - 1.0;
  const hd = fp.d * 0.5 - 1.0;

  const addCol = (cx, cz, w, d) => {
    colliders.push({ x: cx, z: cz, hw: w * 0.5, hd: d * 0.5 });
  };
  const addProp = (x, y, z, label, message, soundKind = "chime") => {
    interactives.push({ floor: f, x, y, z, label, message, soundKind });
  };

  if (f === 1) {
    // ── Floor 1: Grand Atrium & Lobby ──
    addRug(interiorGroup, 0, 4.2, 6.2, 5.2, "#8f3c33");
    // Curved/grand reception desk
    addBox(interiorGroup, 6.4, 1.06, 1.25, mats.walnut, -7.2, 0, 2.2);
    addBox(interiorGroup, 6.6, 0.12, 1.45, mats.travertine, -7.2, 1.06, 2.2);
    addBox(interiorGroup, 0.7, 0.36, 0.08, mats.darkMetal, -7.6, 1.18, 2.0);
    addCyl(interiorGroup, 0.1, 0.12, 0.18, mats.brass, -5.8, 1.18, 2.55, 10);
    addCol(-7.2, 2.2, 6.6, 1.5);
    addProp(-5.8, 1.3, 2.55, "Ring Concierge Bell", "Ding! Welcome to the 17-story tower — ride the glass elevator on the back-left to visit any open floor.", "bell");

    // Cafe espresso kiosk on East side
    addBox(interiorGroup, 4.6, 1.02, 1.2, mats.cedar, 7.6, 0, 1.6);
    addBox(interiorGroup, 4.8, 0.1, 1.38, mats.ceramicWhite, 7.6, 1.02, 1.6);
    addBox(interiorGroup, 1.0, 0.55, 0.65, mats.brushedSteel, 8.2, 1.12, 1.5);
    addCol(7.6, 1.6, 4.8, 1.4);

    // Directory sign board near core
    const dirBoard = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.2, 0.16), [
      mats.brass,
      mats.brass,
      mats.brass,
      mats.brass,
      mats.directoryMat,
      mats.walnut,
    ]);
    dirBoard.position.set(8.2, 2.1, -6.2);
    dirBoard.castShadow = true;
    interiorGroup.add(dirBoard);
    addProp(8.2, 1.6, -5.6, "Read Directory", "17-story Central Park Tower — open floors: Lobby (1), Office (2), Suites (13), and Sky Deck (14).", "chime");

    // Lobby seating islands
    addSofa(interiorGroup, mats, -7.2, 7.0, Math.PI, 3.0, mats.sageFabric);
    addTable(interiorGroup, mats, -7.2, 5.2, 1.7, 0.9, mats.travertine);
    addCol(-7.2, 7.0, 3.0, 1.0);
    addSofa(interiorGroup, mats, 7.2, 6.8, Math.PI, 3.0, mats.creamFabric);
    addTable(interiorGroup, mats, 7.2, 5.1, 1.7, 0.9, mats.travertine);
    addCol(7.2, 6.8, 3.0, 1.0);

    // Signature brass ring chandelier
    const chand = new THREE.Group();
    chand.position.set(0, 3.15, 2.5);
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.06, 8, 24), mats.brass);
    ring1.rotation.x = Math.PI * 0.5;
    chand.add(ring1);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), mats.warmGlow);
      orb.position.set(Math.cos(a) * 1.8, -0.06, Math.sin(a) * 1.8);
      chand.add(orb);
    }
    interiorGroup.add(chand);
    animHandles.chandeliers.push(chand);

    // Olive trees flanking atrium
    addPlant(interiorGroup, mats, -10.8, 8.6, 1.35);
    addPlant(interiorGroup, mats, 10.8, 8.6, 1.35);
    addPlant(interiorGroup, mats, -10.8, -2.5, 1.15);
    addPlant(interiorGroup, mats, 10.8, -2.5, 1.15);

    animHandles.npcs.push(
      addMiniNpc(interiorGroup, -7.2, 1.0, 0.15, "#2f4e42", "#222426"),
      addMiniNpc(interiorGroup, 7.6, 0.4, -0.2, "#b96446", "#353942"),
      addMiniNpc(interiorGroup, 2.4, 5.8, -2.1, "#4c6fa8", "#3a3530"),
    );
  } else if (f === 2) {
    // ── Floor 2: Artisan Bakery & Roastery ──
    addRug(interiorGroup, -5.8, 2.5, 5.2, 3.8, "#d4b491");
    // Pastry counter + espresso bar
    addBox(interiorGroup, 7.2, 1.02, 1.25, mats.walnut, -6.2, 0, -1.2);
    addBox(interiorGroup, 7.4, 0.1, 1.4, mats.travertine, -6.2, 1.02, -1.2);
    addBox(interiorGroup, 2.2, 0.6, 0.85, mats.glassMat, -4.4, 1.12, -1.2, false);
    // Pastries inside glass display
    for (let i = 0; i < 4; i++) {
      addCyl(interiorGroup, 0.16, 0.14, 0.12, mats.terracotta, -5.1 + i * 0.46, 1.14, -1.2, 8);
    }
    // Espresso machine
    addBox(interiorGroup, 1.2, 0.62, 0.7, mats.brushedSteel, -8.2, 1.12, -1.2);
    addCol(-6.2, -1.2, 7.4, 1.4);
    addProp(-8.2, 1.5, -0.5, "Brew Espresso", "Freshly pulled espresso aroma fills Floor 2!", "steam");

    // Brick pizza / bread hearth oven (East wall)
    addBox(interiorGroup, 2.4, 2.2, 2.0, mats.brickMat, 8.8, 0, -2.4);
    addCyl(interiorGroup, 0.3, 0.3, 1.6, mats.darkMetal, 8.8, 2.2, -2.4, 10);
    const fire = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.55, 0.2), mats.warmGlow);
    fire.position.set(8.8, 0.95, -1.36);
    interiorGroup.add(fire);
    addCol(8.8, -2.4, 2.6, 2.2);

    // Cafe tables & chairs
    const tables = [
      [-6.5, 4.4],
      [-1.5, 4.4],
      [3.6, 4.4],
      [7.6, 2.4],
    ];
    for (const [tx, tz] of tables) {
      addTable(interiorGroup, mats, tx, tz, 1.2, 1.2, mats.oakLight);
      addChair(interiorGroup, mats, tx - 0.95, tz, Math.PI * 0.5, mats.terracotta);
      addChair(interiorGroup, mats, tx + 0.95, tz, -Math.PI * 0.5, mats.terracotta);
      addPendantLamp(interiorGroup, mats, tx, tz);
      addCol(tx, tz, 1.3, 1.3);
    }
    addPlant(interiorGroup, mats, -10.2, 6.8, 1.0);
    addPlant(interiorGroup, mats, 10.2, 6.8, 1.0);
    animHandles.npcs.push(
      addMiniNpc(interiorGroup, -6.4, -2.4, 0, "#ffffff", "#3a322a"),
      addMiniNpc(interiorGroup, -1.5, 3.3, 0.1, "#c46d43", "#2b3038"),
      addMiniNpc(interiorGroup, 3.6, 5.5, Math.PI, "#567d62", "#473b31"),
    );
  } else if (f === 3) {
    // ── Floor 3: Botanical Library & Reading Room ──
    addRug(interiorGroup, 0, 2.8, 11.5, 6.8, "#3e5948");
    const bookColors = ["#8e3b35", "#355a7c", "#c9963f", "#4a6e4d", "#6e4e6e", "#b56a44"];
    const makeShelf = (sx, sz, rotY) => {
      const g = new THREE.Group();
      g.position.set(sx, 0, sz);
      g.rotation.y = rotY;
      addBox(g, 3.6, 2.75, 0.52, mats.walnut, 0, 0, 0);
      for (let row = 0; row < 4; row++) {
        for (let b = 0; b < 9; b++) {
          const bm = new THREE.MeshStandardMaterial({
            color: bookColors[(row * 5 + b * 3) % bookColors.length],
            roughness: 0.78,
          });
          addBox(g, 0.28, 0.44 + ((b + row) % 2) * 0.08, 0.34, bm, -1.42 + b * 0.35, 0.2 + row * 0.62, 0.09, false);
        }
      }
      interiorGroup.add(g);
    };
    makeShelf(-8.8, -2.0, Math.PI * 0.5);
    makeShelf(-8.8, 2.4, Math.PI * 0.5);
    makeShelf(8.8, -2.0, -Math.PI * 0.5);
    makeShelf(8.8, 2.4, -Math.PI * 0.5);
    addCol(-8.8, 0.2, 0.9, 8.2);
    addCol(8.8, 0.2, 0.9, 8.2);

    // Long reading tables + green banker lamps
    for (const tz of [1.2, 4.4]) {
      addTable(interiorGroup, mats, -2.6, tz, 3.8, 1.35, mats.walnut);
      addTable(interiorGroup, mats, 3.2, tz, 3.8, 1.35, mats.walnut);
      addBox(interiorGroup, 0.24, 0.34, 0.24, mats.brass, -2.6, 0.8, tz);
      addBox(interiorGroup, 0.36, 0.14, 0.2, mats.leafDark, -2.6, 1.14, tz);
      addBox(interiorGroup, 0.24, 0.34, 0.24, mats.brass, 3.2, 0.8, tz);
      addBox(interiorGroup, 0.36, 0.14, 0.2, mats.leafDark, 3.2, 1.14, tz);
      addChair(interiorGroup, mats, -3.5, tz - 1.0, 0, mats.sageFabric);
      addChair(interiorGroup, mats, -1.7, tz + 1.0, Math.PI, mats.sageFabric);
      addChair(interiorGroup, mats, 2.3, tz - 1.0, 0, mats.sageFabric);
      addChair(interiorGroup, mats, 4.1, tz + 1.0, Math.PI, mats.sageFabric);
      addCol(-2.6, tz, 3.8, 1.4);
      addCol(3.2, tz, 3.8, 1.4);
    }
    addProp(-2.6, 1.2, 1.2, "Browse Botanical Archive", "You open a vintage pressed-flora atlas cataloguing 140 alpine and coastal species.", "page");
    addPlant(interiorGroup, mats, -6.2, 6.2, 1.15);
    addPlant(interiorGroup, mats, 6.8, 6.2, 1.15);
    animHandles.npcs.push(
      addMiniNpc(interiorGroup, -3.5, 0.2, 0, "#5e6e58", "#3d332c"),
      addMiniNpc(interiorGroup, 4.1, 5.4, Math.PI, "#7a5338", "#2d343d"),
    );
  } else if (f === 4) {
    // ── Floor 4: Design & Makerspace Studio ──
    // Drafting tables
    for (const [dx, dz] of [
      [-6.8, 0.6],
      [-6.8, 4.6],
      [-1.8, 2.6],
    ]) {
      addTable(interiorGroup, mats, dx, dz, 2.4, 1.4, mats.whitePlaster);
      const sheet = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.02, 0.9), mats.coolGlow);
      sheet.position.set(dx, 0.81, dz);
      interiorGroup.add(sheet);
      addChair(interiorGroup, mats, dx, dz + 1.05, Math.PI, mats.navyFabric);
      addCol(dx, dz, 2.5, 1.5);
    }
    // 3D Printer & Prototype Display Bays (East)
    for (let i = 0; i < 3; i++) {
      const pz = -2.2 + i * 2.8;
      addBox(interiorGroup, 1.6, 0.95, 1.2, mats.walnut, 7.6, 0, pz);
      addBox(interiorGroup, 0.85, 0.85, 0.8, mats.darkMetal, 7.6, 0.95, pz);
      addBox(interiorGroup, 0.62, 0.56, 0.62, mats.glassMat, 7.6, 1.06, pz + 0.08, false);
      addBox(interiorGroup, 0.28, 0.22 + i * 0.08, 0.28, i === 1 ? mats.terracotta : mats.brass, 7.6, 1.08, pz);
    }
    addCol(7.6, 0.6, 1.8, 7.6);
    // Central Architectural Scale Model Plinth
    addBox(interiorGroup, 2.2, 0.95, 2.2, mats.travertine, 2.8, 0, 2.6);
    addBox(interiorGroup, 0.75, 1.35, 0.65, mats.cedar, 2.8, 0.95, 2.6);
    addBox(interiorGroup, 0.6, 0.8, 0.5, mats.glassMat, 2.8, 2.3, 2.6, false);
    addCol(2.8, 2.6, 2.3, 2.3);
    addProp(2.8, 1.6, 2.6, "Inspect Tower Model", "A 1:50 scale study model of this 17-story Central Park Tower sits on the studio plinth.", "chime");

    addPlant(interiorGroup, mats, 9.6, 6.4, 1.0);
    animHandles.npcs.push(
      addMiniNpc(interiorGroup, -1.8, 3.6, Math.PI, "#3d6cb9", "#2a2d32"),
      addMiniNpc(interiorGroup, 6.2, 0.6, Math.PI * 0.5, "#d88a3c", "#30363e"),
    );
  } else if (f === 5) {
    // ── Floor 5: Arcade & Game Lounge ──
    addRug(interiorGroup, 4.2, 4.2, 6.2, 4.2, "#463142");
    // Row of retro glowing arcade cabinets
    const cabColors = ["#c84b31", "#3a6ea5", "#2d936c", "#b87d2e", "#7d4f8a"];
    for (let i = 0; i < 5; i++) {
      const cx = -9.0 + i * 2.0;
      const cabMat = new THREE.MeshStandardMaterial({ color: cabColors[i], roughness: 0.45, metalness: 0.2 });
      addBox(interiorGroup, 1.0, 2.15, 0.95, cabMat, cx, 0, -1.8);
      const scr = new THREE.Mesh(
        new THREE.BoxGeometry(0.76, 0.58, 0.06),
        i % 2 === 0 ? mats.coolGlow : mats.warmGlow,
      );
      scr.position.set(cx, 1.42, -1.31);
      scr.rotation.x = -0.18;
      interiorGroup.add(scr);
      addBox(interiorGroup, 0.88, 0.14, 0.42, mats.darkMetal, cx, 0.98, -1.2);
    }
    addCol(-5.0, -1.8, 9.4, 1.4);
    addProp(-5.0, 1.4, -0.8, "Play Arcade Cabinet", "High score logged! Neon chiptunes echo across Floor 5.", "arcade");

    // Table tennis table
    addBox(interiorGroup, 3.6, 0.1, 2.0, new THREE.MeshStandardMaterial({ color: "#2d6a4f", roughness: 0.52 }), 4.6, 0.78, 0.4);
    addBox(interiorGroup, 0.06, 0.24, 2.04, mats.whitePlaster, 4.6, 0.88, 0.4);
    addBox(interiorGroup, 0.16, 0.78, 0.16, mats.darkMetal, 3.1, 0, -0.35);
    addBox(interiorGroup, 0.16, 0.78, 0.16, mats.darkMetal, 6.1, 0, -0.35);
    addBox(interiorGroup, 0.16, 0.78, 0.16, mats.darkMetal, 3.1, 0, 1.15);
    addBox(interiorGroup, 0.16, 0.78, 0.16, mats.darkMetal, 6.1, 0, 1.15);
    addCol(4.6, 0.4, 3.8, 2.2);

    // Lounge sofas + coffee table
    addSofa(interiorGroup, mats, -5.8, 4.8, 0, 3.4, mats.navyFabric);
    addTable(interiorGroup, mats, -5.8, 6.3, 1.8, 0.9, mats.darkMetal);
    addSofa(interiorGroup, mats, 4.6, 5.2, Math.PI, 3.2, mats.velvetRed);
    addCol(-5.8, 4.8, 3.5, 1.1);
    addCol(4.6, 5.2, 3.3, 1.1);

    animHandles.npcs.push(
      addMiniNpc(interiorGroup, -5.0, -0.5, Math.PI, "#e05a47", "#23262e"),
      addMiniNpc(interiorGroup, 2.2, 0.4, Math.PI * 0.5, "#3a86a8", "#2d3036"),
      addMiniNpc(interiorGroup, 7.0, 0.4, -Math.PI * 0.5, "#d8a24a", "#26282f"),
    );
  } else if (f === 6) {
    // ── Floor 6: Sky Conservatory & Greenhouse ──
    // Central Koi Reflecting Pond
    addBox(interiorGroup, 7.8, 0.36, 4.8, mats.limestone, 0, 0, 2.2);
    const poolWater = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.16, 4.0), mats.waterMat);
    poolWater.position.set(0, 0.28, 2.2);
    interiorGroup.add(poolWater);
    // Stepping stones
    for (const sx of [-1.8, 0, 1.8]) {
      addCyl(interiorGroup, 0.46, 0.48, 0.22, mats.travertine, sx, 0.18, 2.2, 10);
    }
    // Animated Koi fish
    for (let k = 0; k < 4; k++) {
      const koi = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.1, 0.14),
        new THREE.MeshStandardMaterial({ color: k % 2 === 0 ? "#e86f38" : "#f2e7d0", roughness: 0.4 }),
      );
      koi.position.set(-2 + k, 0.32, 1.6 + (k % 2) * 1.2);
      koi.userData.pondCenter = { x: 0, z: 2.2 };
      koi.userData.orbitR = 1.6 + (k % 2) * 0.7;
      koi.userData.phase = k * 1.57;
      interiorGroup.add(koi);
      animHandles.koi.push(koi);
    }
    addProp(0, 0.6, 2.2, "Feed Koi Fish", "Golden and white koi ripple across the Sky Conservatory pond!", "water");

    // Terraced botanical planter beds around perimeter
    const beds = [
      [-8.4, 2.0, 3.2, 7.8],
      [8.4, 2.0, 3.2, 7.8],
      [-5.6, 7.6, 6.2, 2.2],
      [5.6, 7.6, 6.2, 2.2],
    ];
    for (const [bx, bz, bw, bd] of beds) {
      addBox(interiorGroup, bw, 0.56, bd, mats.cedar, bx, 0, bz);
      addBox(interiorGroup, bw - 0.3, 0.08, bd - 0.3, mats.soil, bx, 0.54, bz, false);
      addCol(bx, bz, bw, bd);
    }
    addTree(interiorGroup, mats, -8.4, -0.4, 0.85, 0.56);
    addTree(interiorGroup, mats, 8.4, 3.6, 0.82, 0.56);
    addPlant(interiorGroup, mats, -8.4, 4.0, 1.15, 0.56);
    addPlant(interiorGroup, mats, 8.4, -0.4, 1.1, 0.56);
    addPlant(interiorGroup, mats, -5.6, 7.6, 1.0, 0.56);
    addPlant(interiorGroup, mats, 5.6, 7.6, 1.0, 0.56);

    animHandles.npcs.push(
      addMiniNpc(interiorGroup, -4.8, 2.2, Math.PI * 0.5, "#3f7d52", "#473c32"),
      addMiniNpc(interiorGroup, 4.8, 1.8, -Math.PI * 0.5, "#c9964f", "#3a453b"),
    );
  } else if (f === 7) {
    // ── Floor 7: Wellness Spa & Fitness Loft ──
    // Warm plunge pool (West)
    addBox(interiorGroup, 5.4, 0.42, 4.6, mats.travertine, -6.2, 0, 2.2);
    const spaPool = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.16, 3.8), mats.waterMat);
    spaPool.position.set(-6.2, 0.34, 2.2);
    interiorGroup.add(spaPool);
    addCol(-6.2, 2.2, 5.4, 4.6);

    // Cedar sauna alcove (West-North)
    addBox(interiorGroup, 4.4, 2.6, 2.8, mats.cedar, -6.4, 0, -2.4);
    addBox(interiorGroup, 1.4, 2.0, 0.12, mats.glassMat, -5.0, 0, -0.95, false);
    addCol(-6.4, -2.4, 4.4, 2.8);
    addProp(-5.0, 1.2, -0.5, "Step Into Cedar Sauna", "Warm eucalyptus steam gently resets the mind on Floor 7.", "steam");

    // Yoga studio mats (East)
    const matColors = ["#6e8a72", "#9bb0a0", "#c29979", "#5c7c8a"];
    for (let i = 0; i < 4; i++) {
      addRug(interiorGroup, 2.2 + (i % 2) * 2.2, 1.2 + Math.floor(i / 2) * 2.6, 1.1, 2.1, matColors[i]);
    }
    // Treadmill pair (Far East)
    for (const tz of [-0.6, 1.8]) {
      addBox(interiorGroup, 1.8, 0.22, 0.85, mats.darkMetal, 7.8, 0, tz);
      addBox(interiorGroup, 0.18, 1.25, 0.85, mats.brushedSteel, 8.6, 0.18, tz);
      addBox(interiorGroup, 0.12, 0.34, 0.65, mats.coolGlow, 8.5, 1.25, tz);
    }
    addCol(8.1, 0.6, 2.0, 3.6);
    addPlant(interiorGroup, mats, -9.2, 6.2, 1.15);
    addPlant(interiorGroup, mats, 8.8, 6.2, 1.05);
    animHandles.npcs.push(
      addMiniNpc(interiorGroup, 2.2, 1.2, 0, "#5e8e78", "#2d3436"),
      addMiniNpc(interiorGroup, 4.4, 3.8, 0, "#b88a78", "#2d3436"),
    );
  } else if (f === 8) {
    // ── Floor 8: Coworking & Engineering Hub ──
    // Modular desk pods with dual glowing monitors
    for (const [px, pz] of [
      [-6.0, 0.8],
      [-6.0, 4.4],
      [-0.6, 3.2],
    ]) {
      addTable(interiorGroup, mats, px, pz, 3.2, 1.35, mats.oakLight);
      for (const ox of [-0.8, 0.8]) {
        addBox(interiorGroup, 0.68, 0.42, 0.06, mats.darkMetal, px + ox, 0.88, pz - 0.35);
        addBox(interiorGroup, 0.62, 0.36, 0.02, mats.coolGlow, px + ox, 0.91, pz - 0.31, false);
        addChair(interiorGroup, mats, px + ox, pz + 0.95, Math.PI, mats.darkMetal);
      }
      addCol(px, pz, 3.3, 1.4);
    }
    // Glass-walled conference room (East)
    addTable(interiorGroup, mats, 5.8, 1.8, 4.2, 1.8, mats.walnut);
    addCol(5.8, 1.8, 4.4, 2.0);
    for (const ox of [-1.2, 0, 1.2]) {
      addChair(interiorGroup, mats, 5.8 + ox, 0.35, 0, mats.navyFabric);
      addChair(interiorGroup, mats, 5.8 + ox, 3.25, Math.PI, mats.navyFabric);
    }
    // Whiteboard
    addBox(interiorGroup, 0.14, 1.8, 3.4, mats.whitePlaster, 9.2, 0.9, 1.8);
    addBox(interiorGroup, 0.16, 0.08, 3.5, mats.darkMetal, 9.2, 2.7, 1.8);
    addProp(9.0, 1.6, 1.8, "Review Sprint Board", "Floor 8 whiteboard: 'Ship the rooftop sky observatory by sunset!'", "chime");

    addPlant(interiorGroup, mats, -9.2, 6.2, 1.0);
    addPlant(interiorGroup, mats, 9.0, 5.8, 1.0);
    animHandles.npcs.push(
      addMiniNpc(interiorGroup, -6.8, 1.7, Math.PI, "#2e5f88", "#2d3035"),
      addMiniNpc(interiorGroup, -0.6, 4.1, Math.PI, "#6a5f8a", "#26282e"),
      addMiniNpc(interiorGroup, 5.8, 0.3, 0, "#3b7a5e", "#2d3138"),
    );
  } else if (f === 9) {
    // ── Floor 9: Contemporary Art Gallery ──
    // Framed procedural paintings along perimeter walls
    const wallFrames = [
      [-9.2, 2.0, -2.0, Math.PI * 0.5, 0],
      [-9.2, 2.0, 2.8, Math.PI * 0.5, 1],
      [9.2, 2.0, -2.0, -Math.PI * 0.5, 2],
      [9.2, 2.0, 2.8, -Math.PI * 0.5, 3],
    ];
    for (const [wx, wy, wz, rotY, pIdx] of wallFrames) {
      const g = new THREE.Group();
      g.position.set(wx, wy, wz);
      g.rotation.y = rotY;
      addBox(g, 2.6, 1.9, 0.12, mats.walnut, 0, -0.95, 0);
      const canvasMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.34, 1.64), mats.paintingMats[pIdx]);
      canvasMesh.position.set(0, 0, 0.07);
      g.add(canvasMesh);
      interiorGroup.add(g);
    }

    // Minimalist white plinths with vibrant sculptural forms
    const sculpts = [
      [-4.2, 1.4, mats.terracotta, "torus"],
      [0, 2.6, mats.brass, "octa"],
      [4.2, 1.4, mats.navyFabric, "arch"],
    ];
    for (const [sx, sz, smat, kind] of sculpts) {
      addBox(interiorGroup, 1.3, 1.05, 1.3, mats.whitePlaster, sx, 0, sz);
      if (kind === "torus") {
        const sc = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.16, 10, 20), smat);
        sc.position.set(sx, 1.62, sz);
        sc.castShadow = true;
        interiorGroup.add(sc);
        animHandles.sculptures.push(sc);
      } else if (kind === "octa") {
        const sc = new THREE.Mesh(new THREE.OctahedronGeometry(0.58, 0), smat);
        sc.position.set(sx, 1.78, sz);
        sc.castShadow = true;
        interiorGroup.add(sc);
        animHandles.sculptures.push(sc);
      } else {
        const sc = new THREE.Mesh(new THREE.TorusKnotGeometry(0.36, 0.12, 48, 8), smat);
        sc.position.set(sx, 1.68, sz);
        sc.castShadow = true;
        interiorGroup.add(sc);
        animHandles.sculptures.push(sc);
      }
      addCol(sx, sz, 1.4, 1.4);
    }
    addProp(0, 1.8, 2.6, "Read Gallery Plaque", "'Equilibrium in Brass' — Permanent collection, Floor 9.", "chime");

    // Minimalist gallery bench
    addBox(interiorGroup, 3.6, 0.14, 0.9, mats.walnut, 0, 0.36, 5.4);
    addBox(interiorGroup, 0.16, 0.36, 0.72, mats.darkMetal, -1.5, 0, 5.4);
    addBox(interiorGroup, 0.16, 0.36, 0.72, mats.darkMetal, 1.5, 0, 5.4);
    addCol(0, 5.4, 3.6, 1.0);

    animHandles.npcs.push(
      addMiniNpc(interiorGroup, -7.2, 2.8, -Math.PI * 0.5, "#1f2428", "#6e6a64"),
      addMiniNpc(interiorGroup, 2.2, 4.4, -0.4, "#a44a3f", "#2f333a"),
    );
  } else if (f === 10) {
    // ── Floor 10: Music Studio & Listening Lounge ──
    addRug(interiorGroup, -2.5, 2.4, 6.4, 4.8, "#5d3445");
    // Grand Piano (Center-West)
    const pg = new THREE.Group();
    pg.position.set(-4.2, 0, 2.0);
    addBox(pg, 1.85, 0.24, 2.25, mats.pianoBlack, 0, 0.76, -0.2);
    addCyl(pg, 0.06, 0.05, 0.76, mats.pianoBlack, -0.78, 0, 0.78, 8);
    addCyl(pg, 0.06, 0.05, 0.76, mats.pianoBlack, 0.78, 0, 0.78, 8);
    addCyl(pg, 0.06, 0.05, 0.76, mats.pianoBlack, 0, 0, -1.1, 8);
    // Keys
    addBox(pg, 1.55, 0.08, 0.34, mats.ceramicWhite, 0, 0.74, 0.94);
    // Open piano lid
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.06, 1.95), mats.pianoBlack);
    lid.position.set(0.18, 1.38, -0.25);
    lid.rotation.z = 0.42;
    lid.castShadow = true;
    pg.add(lid);
    interiorGroup.add(pg);
    addCol(-4.2, 2.0, 2.0, 2.4);
    addProp(-4.2, 1.2, 3.2, "Play Grand Piano", "Warm jazzy chords drift down the stairwell from Floor 10!", "piano");

    // Vinyl listening wall + turntable console (East)
    addBox(interiorGroup, 4.2, 0.95, 0.95, mats.walnut, 5.2, 0, -1.6);
    addCyl(interiorGroup, 0.34, 0.34, 0.06, mats.pianoBlack, 4.4, 0.95, -1.6, 16);
    addCyl(interiorGroup, 0.34, 0.34, 0.06, mats.pianoBlack, 6.0, 0.95, -1.6, 16);
    addBox(interiorGroup, 0.8, 1.45, 0.65, mats.darkMetal, 2.5, 0, -1.6);
    addBox(interiorGroup, 0.8, 1.45, 0.65, mats.darkMetal, 7.9, 0, -1.6);
    addCol(5.2, -1.6, 6.4, 1.1);

    // Velvet listening sofa
    addSofa(interiorGroup, mats, 5.2, 3.6, Math.PI, 3.6, mats.velvetRed);
    addTable(interiorGroup, mats, 5.2, 1.8, 1.8, 0.8, mats.walnut);
    addCol(5.2, 3.6, 3.7, 1.0);

    addPendantLamp(interiorGroup, mats, -4.2, 2.0);
    animHandles.npcs.push(
      addMiniNpc(interiorGroup, -4.2, 3.4, Math.PI, "#232229", "#3b3235"),
      addMiniNpc(interiorGroup, 5.2, -0.4, 0, "#8f4f6b", "#26282e"),
    );
  } else if (f === 11) {
    // ── Floor 11: Culinary Kitchen & Dining Hall ──
    addRug(interiorGroup, 3.8, 2.2, 6.6, 4.2, "#c6b59f");
    // Chef's island kitchen (West)
    addBox(interiorGroup, 5.2, 1.0, 1.65, mats.walnut, -4.8, 0, 1.2);
    addBox(interiorGroup, 5.4, 0.12, 1.85, mats.travertine, -4.8, 1.0, 1.2);
    // Overhead brushed steel range hood
    addBox(interiorGroup, 2.2, 0.65, 1.1, mats.brushedSteel, -4.8, 2.8, 1.2);
    addCyl(interiorGroup, 0.24, 0.24, 0.5, mats.brushedSteel, -4.8, 3.45, 1.2, 10);
    addCol(-4.8, 1.2, 5.5, 1.9);
    addProp(-4.8, 1.3, 1.2, "Taste Chef's Special", "Saffron risotto & wood-fired sourdough fresh from Floor 11.", "chime");

    // Long communal banquet table (East)
    addTable(interiorGroup, mats, 3.8, 2.2, 5.4, 1.75, mats.oakLight);
    for (const cx of [1.8, 3.8, 5.8]) {
      addChair(interiorGroup, mats, cx, 0.85, 0, mats.creamFabric);
      addChair(interiorGroup, mats, cx, 3.55, Math.PI, mats.creamFabric);
    }
    addPendantLamp(interiorGroup, mats, 2.3, 2.2);
    addPendantLamp(interiorGroup, mats, 5.3, 2.2);
    addCol(3.8, 2.2, 5.5, 1.85);

    addPlant(interiorGroup, mats, -8.2, 5.2, 1.0);
    addPlant(interiorGroup, mats, 8.2, 5.2, 1.0);
    animHandles.npcs.push(
      addMiniNpc(interiorGroup, -4.8, -0.3, 0, "#ffffff", "#2c2a28"),
      addMiniNpc(interiorGroup, 3.8, 0.8, 0, "#b56a3b", "#353942"),
      addMiniNpc(interiorGroup, 5.8, 3.6, Math.PI, "#4c6fa8", "#3a3530"),
    );
  } else if (f === 12) {
    // ── Floor 12: Cinema & Screening Suite ──
    // Giant illuminated cinema screen on West wall
    addBox(interiorGroup, 0.24, 2.95, 7.2, mats.darkMetal, -8.5, 0.55, 1.2);
    const screenPlane = new THREE.Mesh(new THREE.PlaneGeometry(6.7, 2.55), mats.cinemaMat);
    screenPlane.position.set(-8.36, 2.02, 1.2);
    screenPlane.rotation.y = Math.PI * 0.5;
    interiorGroup.add(screenPlane);
    addCol(-8.5, 1.2, 0.8, 7.4);

    // Tiered velvet theater rows facing West (-X)
    const rowXs = [-3.0, -0.6, 1.8];
    rowXs.forEach((rx, rIdx) => {
      const riserH = rIdx * 0.28;
      if (riserH > 0) {
        addBox(interiorGroup, 2.1, riserH, 7.2, mats.darkMetal, rx, 0, 1.2);
      }
      for (const sz of [-1.4, 0.2, 1.8, 3.4]) {
        const seatG = new THREE.Group();
        seatG.position.set(rx, riserH, sz);
        addBox(seatG, 0.82, 0.42, 0.82, mats.velvetRed, 0, 0, 0);
        addBox(seatG, 0.22, 0.78, 0.82, mats.velvetRed, 0.34, 0.26, 0);
        interiorGroup.add(seatG);
      }
      addCol(rx, 1.2, 1.1, 6.4);
    });

    // Popcorn & concession bar (East)
    addBox(interiorGroup, 1.2, 1.0, 4.2, mats.walnut, 7.2, 0, 1.2);
    addBox(interiorGroup, 0.7, 0.78, 0.7, mats.brass, 7.2, 1.0, 0.2);
    addBox(interiorGroup, 0.56, 0.52, 0.56, mats.warmGlow, 7.2, 1.1, 0.2, false);
    addCol(7.2, 1.2, 1.4, 4.4);
    addProp(6.2, 1.3, 0.2, "Grab Fresh Popcorn", "Butter popcorn & a glowing sunset film loop on Floor 12!", "chime");

    animHandles.npcs.push(
      addMiniNpc(interiorGroup, -3.0, 0.2, -Math.PI * 0.5, "#324966", "#23252b"),
      addMiniNpc(interiorGroup, 6.0, 1.2, Math.PI * 0.5, "#a8323e", "#2b272a"),
    );
  } else if (f === 13) {
    // ── Floor 13: Boutique Hotel Penthouse Suites ──
    addRug(interiorGroup, -4.4, 1.6, 5.4, 4.8, "#c9bfa8");
    // King platform bed (West)
    addBox(interiorGroup, 3.0, 0.32, 3.2, mats.walnut, -5.2, 0, 1.4);
    addBox(interiorGroup, 2.7, 0.36, 2.9, mats.whitePlaster, -5.2, 0.32, 1.4);
    addBox(interiorGroup, 2.72, 0.16, 1.8, mats.sageFabric, -5.2, 0.62, 2.0);
    addBox(interiorGroup, 0.9, 0.2, 0.5, mats.creamFabric, -5.9, 0.68, 0.35);
    addBox(interiorGroup, 0.9, 0.2, 0.5, mats.creamFabric, -4.5, 0.68, 0.35);
    addCol(-5.2, 1.4, 3.2, 3.4);

    // Nightstands + glowing lamps
    for (const nx of [-7.2, -3.2]) {
      addBox(interiorGroup, 0.65, 0.54, 0.65, mats.walnut, nx, 0, 0.4);
      addCyl(interiorGroup, 0.16, 0.22, 0.32, mats.warmGlow, nx, 0.54, 0.4, 10, false);
    }

    // Lounge & soaking tub alcove (East)
    addSofa(interiorGroup, mats, 4.6, 1.6, -Math.PI * 0.5, 3.0, mats.creamFabric);
    addTable(interiorGroup, mats, 2.6, 1.6, 1.0, 1.6, mats.travertine);
    addCol(4.6, 1.6, 1.2, 3.1);
    // Freestanding soaking tub overlooking panorama
    addCyl(interiorGroup, 0.85, 0.72, 0.62, mats.ceramicWhite, 6.8, 0, 4.6, 16);
    addCyl(interiorGroup, 0.74, 0.68, 0.08, mats.waterMat, 6.8, 0.5, 4.6, 14, false);
    addCol(6.8, 4.6, 1.7, 1.7);
    addProp(6.8, 0.9, 4.6, "Admire Penthouse View", "Floor 13 overlooks the entire valley, reflecting pools & horizon.", "water");

    addPlant(interiorGroup, mats, -7.8, 5.2, 1.1);
    addPlant(interiorGroup, mats, 2.4, 5.2, 0.95);
    animHandles.npcs.push(addMiniNpc(interiorGroup, 2.0, 3.4, -Math.PI * 0.3, "#6c7a62", "#3e3730"));
  } else if (f === 14) {
    // ── Floor 14: Rooftop Observatory & Sky Deck ──
    // Infinity-edge sky reflecting pool (South-East)
    addBox(interiorGroup, 7.2, 0.32, 3.6, mats.limestone, 4.2, 0, 4.2);
    const skyPool = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.14, 3.0), mats.waterMat);
    skyPool.position.set(4.2, 0.25, 4.2);
    interiorGroup.add(skyPool);
    addCol(4.2, 4.2, 7.2, 3.6);

    // Cedar Pergola + Warm String Lights (West)
    const px = -4.6;
    const pz = 2.6;
    for (const [ox, oz] of [
      [-2.4, -2.0],
      [2.4, -2.0],
      [-2.4, 2.0],
      [2.4, 2.0],
    ]) {
      addBox(interiorGroup, 0.22, 3.1, 0.22, mats.cedar, px + ox, 0, pz + oz);
    }
    for (let i = 0; i <= 5; i++) {
      addBox(interiorGroup, 5.4, 0.14, 0.16, mats.cedar, px, 3.1, pz - 2.0 + i * 0.8);
      if (i < 5) {
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), mats.warmGlow);
        bulb.position.set(px - 1.6 + i * 0.8, 2.92, pz + (i % 2 === 0 ? -0.9 : 0.9));
        interiorGroup.add(bulb);
      }
    }

    // Sunset Firepit Lounge under pergola
    addCyl(interiorGroup, 0.92, 0.85, 0.42, mats.concreteTrim, px, 0, pz, 12);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.65, 7), mats.warmGlow);
    flame.position.set(px, 0.68, pz);
    interiorGroup.add(flame);
    animHandles.flames.push(flame);
    addSofa(interiorGroup, mats, px, pz + 1.85, Math.PI, 2.8, mats.creamFabric);
    addSofa(interiorGroup, mats, px, pz - 1.85, 0, 2.8, mats.creamFabric);
    addCol(px, pz, 2.0, 2.0);
    addProp(px, 0.8, pz, "Warm Up by Firepit", "A golden-hour breeze & crackling sky firepit crown Floor 14.", "chime");

    // Brass Observatory Dome & Refracting Telescope (North-East deck)
    const domeBase = new THREE.Group();
    domeBase.position.set(5.6, 0, -1.2);
    addCyl(domeBase, 1.95, 2.05, 1.5, mats.travertine, 0, 0, 0, 16);
    const domeGroup = new THREE.Group();
    domeGroup.position.set(0, 1.5, 0);
    const domeSphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.98, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      mats.brass,
    );
    domeSphere.castShadow = true;
    domeGroup.add(domeSphere);
    // Telescope barrel protruding skyward
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 2.5, 12), mats.brushedSteel);
    scope.position.set(0.65, 1.15, 0.65);
    scope.rotation.z = -0.68;
    scope.rotation.y = -0.45;
    domeGroup.add(scope);
    domeBase.add(domeGroup);
    interiorGroup.add(domeBase);
    animHandles.observatoryDome = domeGroup;
    addCol(5.6, -1.2, 4.1, 4.1);
    addProp(5.6, 1.5, 0.9, "Look Through Telescope", "Crystal-clear panoramic horizon from 55 meters above the park!", "bell");

    // Rooftop trees in planters
    addBox(interiorGroup, 1.8, 0.5, 1.8, mats.cedar, -8.0, 0, 5.2);
    addTree(interiorGroup, mats, -8.0, 5.2, 0.88, 0.5);
    addBox(interiorGroup, 1.8, 0.5, 1.8, mats.cedar, 8.2, 0, 0.8);
    addTree(interiorGroup, mats, 8.2, 0.8, 0.8, 0.5);

    animHandles.npcs.push(
      addMiniNpc(interiorGroup, -4.6, 3.6, Math.PI, "#d48c3b", "#2a303a"),
      addMiniNpc(interiorGroup, 3.6, -0.4, 0.6, "#324966", "#3d352e"),
    );
  }
}
