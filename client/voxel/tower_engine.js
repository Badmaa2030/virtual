// 17-Story Interactive Voxel Tower Engine (Three.js) — Central Park Tower Exterior
// Supports Orbit / Full Exterior / Floor Cutaway / Exploded Stack / First-Person Walk / Glass Elevator.

import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  RemotePlayerManager,
  buildCharacterAvatarRig,
  loadSavedAppearance,
  sanitizeAppearance,
} from "./character_system.js";
import {
  FLOOR_COUNT,
  FLOOR_HEIGHT,
  FLOOR_SPECS,
  PODIUM_Y,
  SLAB_THICKNESS,
  TOWER_D,
  TOWER_FRONT_Z_E,
  TOWER_FRONT_Z_W,
  TOWER_W,
  VISITABLE_FLOORS,
  createMaterialLibrary,
  getFloorElevation,
  getFloorFootprint,
  getFloorSpec,
  getTowerFootprintPoly,
  getTowerFrontInfo,
  isVisitableFloor,
} from "./tower_floors.js";
import { buildCustomFloor, isCustomFloor } from "./custom_four_floors.js";

const ELEVATOR_X = -3.4;
const ELEVATOR_Z = -6.0;
const STAIR_X = 3.4;
const STAIR_Z = -6.0;
const EYE_HEIGHT = 1.65;
const PLAYER_RADIUS = 0.42;

// Pre-allocated math helpers (zero GC inside tick)
const _v3A = new THREE.Vector3();
const _v3B = new THREE.Vector3();
const _colorTmp = new THREE.Color();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();

function detectSoftwareGl() {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") || c.getContext("webgl");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || "");
    gl.getExtension?.("WEBGL_lose_context")?.loseContext?.();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

// ─── Procedural Web Audio SFX ────────────────────────────────────────────────
let audioCtx = null;
function getAudioCtx() {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playSound(kind = "chime") {
  const ctx = getAudioCtx();
  if (!ctx || ctx.state !== "running") return;
  try {
    const playTone = (freq, start, dur, type = "triangle", peak = 0.05) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime + start);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + start);
      gain.gain.exponentialRampToValueAtTime(peak, ctx.currentTime + start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + start);
      osc.stop(ctx.currentTime + start + dur + 0.02);
    };
    if (kind === "bell" || kind === "elevator") {
      playTone(880, 0, 0.42, "sine", 0.055);
      playTone(1318.5, 0.08, 0.5, "sine", 0.04);
    } else if (kind === "piano") {
      playTone(261.63, 0, 0.65, "triangle", 0.05);
      playTone(329.63, 0.06, 0.6, "triangle", 0.045);
      playTone(392.0, 0.12, 0.6, "triangle", 0.042);
      playTone(493.88, 0.18, 0.72, "triangle", 0.04);
    } else if (kind === "arcade") {
      playTone(523.25, 0, 0.08, "square", 0.025);
      playTone(659.25, 0.07, 0.08, "square", 0.025);
      playTone(783.99, 0.14, 0.14, "square", 0.028);
      playTone(1046.5, 0.24, 0.2, "square", 0.03);
    } else if (kind === "water") {
      playTone(440, 0, 0.2, "sine", 0.032);
      playTone(587.3, 0.09, 0.24, "sine", 0.028);
      playTone(659.2, 0.19, 0.26, "sine", 0.025);
    } else if (kind === "steam" || kind === "page") {
      playTone(340, 0, 0.18, "triangle", 0.025);
      playTone(420, 0.05, 0.2, "sine", 0.022);
    } else {
      playTone(587.33, 0, 0.18, "triangle", 0.038);
      playTone(880.0, 0.06, 0.24, "triangle", 0.03);
    }
  } catch {
    // Ignore audio edge errors
  }
}

// ─── Procedural Ground, Sky & Contact Shadow Textures ────────────────────────
function createGrassTexture(maxAniso) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#76b05c";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 650; i++) {
    const x = (i * 73) % 256;
    const y = (i * 139 + 17) % 256;
    const shade = i % 3 === 0 ? "#82bc66" : i % 3 === 1 ? "#689f4e" : "#72aa57";
    g.fillStyle = shade;
    g.fillRect(x, y, 4 + (i % 4), 4 + ((i * 3) % 4));
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(34, 34);
  tex.anisotropy = maxAniso;
  return tex;
}

function createContactShadowTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(128, 128, 22, 128, 128, 120);
  grad.addColorStop(0.0, "rgba(18, 26, 18, 0.42)");
  grad.addColorStop(0.55, "rgba(18, 26, 18, 0.2)");
  grad.addColorStop(1.0, "rgba(18, 26, 18, 0.0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const LIGHTING_PRESETS = {
  day: {
    skyTop: "#6caae6",
    skyHorizon: "#d6ebfa",
    fogColor: "#cee5f6",
    fogDensity: 0.0042,
    sunColor: "#fff6e0",
    sunIntensity: 2.35,
    sunPos: [56, 108, 66],
    hemiSky: "#b9dfff",
    hemiGround: "#6f8d5a",
    hemiIntensity: 1.05,
    rimIntensity: 0.55,
    glowIntensity: 0.72,
    exposure: 1.06,
  },
  golden: {
    skyTop: "#4f7ab8",
    skyHorizon: "#f2c89c",
    fogColor: "#ecc8a6",
    fogDensity: 0.0048,
    sunColor: "#ffcf8c",
    sunIntensity: 2.55,
    sunPos: [82, 34, 48],
    hemiSky: "#f7d4b5",
    hemiGround: "#5e6a4a",
    hemiIntensity: 0.9,
    rimIntensity: 0.75,
    glowIntensity: 1.45,
    exposure: 1.08,
  },
  dusk: {
    skyTop: "#1a2847",
    skyHorizon: "#5e5074",
    fogColor: "#363856",
    fogDensity: 0.0056,
    sunColor: "#a8bef0",
    sunIntensity: 0.95,
    sunPos: [-64, 52, -48],
    hemiSky: "#4f6191",
    hemiGround: "#282b33",
    hemiIntensity: 0.72,
    rimIntensity: 0.45,
    glowIntensity: 2.35,
    exposure: 1.02,
  },
  virtual: {
    skyTop: "#03070f",
    skyHorizon: "#0b2440",
    fogColor: "#04101e",
    fogDensity: 0.0052,
    sunColor: "#7fe4ff",
    sunIntensity: 1.45,
    sunPos: [56, 82, 62],
    hemiSky: "#1f6f99",
    hemiGround: "#061626",
    hemiIntensity: 0.95,
    rimIntensity: 1.35,
    glowIntensity: 2.2,
    exposure: 1.06,
  },
};

function pointInPolyXZ(poly, x, z) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function createSkyDome() {
  const geo = new THREE.SphereGeometry(380, 32, 20);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTopColor: { value: new THREE.Color(LIGHTING_PRESETS.day.skyTop) },
      uHorizonColor: { value: new THREE.Color(LIGHTING_PRESETS.day.skyHorizon) },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.58));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  return { mesh, mat };
}

function buildLandscapedGround(scene, mats, maxAniso) {
  const disposables = [];
  const grassTex = createGrassTexture(maxAniso);
  disposables.push(grassTex);

  const groundGeo = new THREE.CircleGeometry(360, 48);
  const groundMat = new THREE.MeshStandardMaterial({
    map: grassTex,
    roughness: 0.92,
    metalness: 0.0,
  });
  disposables.push(groundGeo, groundMat);
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI * 0.5;
  ground.receiveShadow = true;
  scene.add(ground);

  // Rolling distant horizon hills (natural perimeter — no boxed world)
  const hillGeo = new THREE.ConeGeometry(42, 18, 9);
  const hillMat = new THREE.MeshStandardMaterial({ color: "#689f55", roughness: 0.94, metalness: 0.0 });
  disposables.push(hillGeo, hillMat);
  const hillCount = 16;
  const hills = new THREE.InstancedMesh(hillGeo, hillMat, hillCount);
  hills.receiveShadow = true;
  for (let i = 0; i < hillCount; i++) {
    const angle = (i / hillCount) * Math.PI * 2 + 0.14;
    const dist = 148 + (i % 3) * 28;
    const sx = 1.1 + (i % 4) * 0.35;
    const sy = 0.8 + ((i * 7) % 5) * 0.28;
    _quat.setFromAxisAngle(_v3A.set(0, 1, 0), angle);
    _scale.set(sx, sy, sx * 0.9);
    _v3B.set(Math.cos(angle) * dist, 9 * sy - 2.2, Math.sin(angle) * dist);
    _mat4.compose(_v3B, _quat, _scale);
    hills.setMatrixAt(i, _mat4);
    _colorTmp.setHSL(0.28 + (i % 3) * 0.015, 0.3, 0.42 + (i % 4) * 0.03);
    hills.setColorAt(i, _colorTmp);
  }
  hills.instanceMatrix.needsUpdate = true;
  if (hills.instanceColor) hills.instanceColor.needsUpdate = true;
  hills.computeBoundingSphere();
  scene.add(hills);

  // Warm limestone entry plaza terrace around building podium
  const plaza = new THREE.Mesh(new THREE.BoxGeometry(44, 0.14, 42), mats.travertine);
  plaza.position.set(0, 0.07, 4);
  plaza.receiveShadow = true;
  scene.add(plaza);

  // Soft contact shadow directly under the 17-story tower podium
  const shadowTex = createContactShadowTexture();
  disposables.push(shadowTex);
  const contactPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 34),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    }),
  );
  contactPlane.rotation.x = -Math.PI * 0.5;
  contactPlane.position.set(0, 0.155, 0);
  scene.add(contactPlane);

  // Grand front walkway & approach boulevard
  const walkPath = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.16, 48), mats.concreteSlab);
  walkPath.position.set(0, 0.08, 42);
  walkPath.receiveShadow = true;
  scene.add(walkPath);

  // Flanking front reflecting pools
  for (const sx of [-11.5, 11.5]) {
    const rim = new THREE.Mesh(new THREE.BoxGeometry(10.4, 0.28, 6.4), mats.concreteTrim);
    rim.position.set(sx, 0.14, 18.8);
    rim.receiveShadow = true;
    rim.castShadow = true;
    scene.add(rim);
    const pool = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.16, 5.4), mats.waterMat);
    pool.position.set(sx, 0.24, 18.8);
    scene.add(pool);
  }

  // Front grand staircase aligned cleanly with the angled South entrance facade
  const frontInfo = getTowerFrontInfo();
  const frontSteps = new THREE.Group();
  frontSteps.position.set(frontInfo.midX, 0, frontInfo.midZ);
  frontSteps.rotation.y = frontInfo.rotY;
  const step1 = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.16, 2.2), mats.concreteSlab);
  step1.position.set(0, 0.2, 1.55);
  step1.receiveShadow = true;
  frontSteps.add(step1);
  const step2 = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.28, 1.4), mats.travertine);
  step2.position.set(0, 0.28, 0.8);
  step2.receiveShadow = true;
  frontSteps.add(step2);
  scene.add(frontSteps);

  // Warm garden bollard lamps along walkway
  for (const z of [24, 32, 40]) {
    for (const x of [-5.2, 5.2]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.05, 8), mats.darkMetal);
      post.position.set(x, 0.525, z);
      post.castShadow = true;
      scene.add(post);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.22, 8), mats.warmGlow);
      cap.position.set(x, 1.12, z);
      scene.add(cap);
    }
  }

  // Instanced Park Trees (natural lush perimeter around the plaza)
  const treeCoords = [];
  for (let i = 0; i < 42; i++) {
    const a = (i / 42) * Math.PI * 2 + (i % 3) * 0.08;
    const dist = 31 + (i % 4) * 14 + (i % 2) * 5;
    const tx = Math.cos(a) * dist;
    const tz = Math.sin(a) * dist;
    if (Math.abs(tx) < 8 && tz > 12 && tz < 66) continue; // Keep entry walkway clear
    treeCoords.push([tx, tz, 0.88 + (i % 5) * 0.14]);
  }
  // Courtyard corner trees near podium
  treeCoords.push([-19.5, -8, 1.05], [19.5, -8, 1.1], [-19.5, 11, 0.96], [19.5, 11, 1.02]);

  const trunkGeo = new THREE.CylinderGeometry(0.24, 0.34, 2.6, 8);
  const crownGeo = new THREE.DodecahedronGeometry(1.9, 1);
  const crownGeo2 = new THREE.DodecahedronGeometry(1.35, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: "#5e432f", roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.82 });
  disposables.push(trunkGeo, crownGeo, crownGeo2, trunkMat, leafMat);

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCoords.length);
  const crowns1 = new THREE.InstancedMesh(crownGeo, leafMat, treeCoords.length);
  const crowns2 = new THREE.InstancedMesh(crownGeo2, leafMat, treeCoords.length);
  trunks.castShadow = true;
  crowns1.castShadow = true;
  crowns1.receiveShadow = true;
  crowns2.castShadow = true;

  treeCoords.forEach(([tx, tz, sc], idx) => {
    _quat.setFromAxisAngle(_v3A.set(0, 1, 0), idx * 1.1);
    _scale.set(sc, sc, sc);
    _v3B.set(tx, 1.3 * sc, tz);
    _mat4.compose(_v3B, _quat, _scale);
    trunks.setMatrixAt(idx, _mat4);

    _v3B.set(tx, 3.6 * sc, tz);
    _mat4.compose(_v3B, _quat, _scale);
    crowns1.setMatrixAt(idx, _mat4);

    _v3B.set(tx + 0.8 * sc, 2.9 * sc, tz + 0.55 * sc);
    _mat4.compose(_v3B, _quat, _scale);
    crowns2.setMatrixAt(idx, _mat4);

    const hue = 0.25 + ((idx * 17) % 10) * 0.011;
    const sat = 0.36 + (idx % 3) * 0.06;
    const lum = 0.34 + (idx % 4) * 0.035;
    _colorTmp.setHSL(hue, sat, lum);
    crowns1.setColorAt(idx, _colorTmp);
    _colorTmp.setHSL(hue + 0.015, sat + 0.05, lum + 0.06);
    crowns2.setColorAt(idx, _colorTmp);
  });
  trunks.instanceMatrix.needsUpdate = true;
  crowns1.instanceMatrix.needsUpdate = true;
  crowns2.instanceMatrix.needsUpdate = true;
  if (crowns1.instanceColor) crowns1.instanceColor.needsUpdate = true;
  if (crowns2.instanceColor) crowns2.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  crowns1.computeBoundingSphere();
  crowns2.computeBoundingSphere();
  scene.add(trunks, crowns1, crowns2);

  // Soft stylized drifting clouds high above the 17th floor
  const clouds = [];
  const cloudMat = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.96,
    metalness: 0.0,
    transparent: true,
    opacity: 0.88,
  });
  disposables.push(cloudMat);
  for (let i = 0; i < 9; i++) {
    const cg = new THREE.Group();
    const parts = [
      [0, 0, 0, 8, 2.6, 5.2],
      [4.5, 0.8, 0.6, 5.2, 2.4, 4.2],
      [-4.2, 0.4, -0.5, 5.6, 2.1, 4.4],
    ];
    for (const [px, py, pz, pw, ph, pd] of parts) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), cloudMat);
      m.position.set(px, py, pz);
      cg.add(m);
    }
    const baseAngle = (i / 9) * Math.PI * 2;
    const rad = 76 + (i % 3) * 34;
    cg.position.set(Math.cos(baseAngle) * rad, 92 + (i % 4) * 10, Math.sin(baseAngle) * rad);
    cg.userData.driftSpeed = 0.38 + (i % 3) * 0.16;
    scene.add(cg);
    clouds.push(cg);
  }

  return { clouds, disposables };
}

// ─── Procedural Central Park Tower Exterior Materials & Signage ─────────────
function createCentralParkExteriorMats(maxAniso) {
  const disposables = [];
  const trackTex = (canvas, { repeatX = 1, repeatY = 1, wrap = false } = {}) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    if (wrap) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
    }
    disposables.push(tex);
    return tex;
  };

  // 1. White / light-silver metallic ACP composite cladding grid (Floors 2–6 & rear wing)
  const acpCanvas = document.createElement("canvas");
  acpCanvas.width = 512;
  acpCanvas.height = 512;
  const ag = acpCanvas.getContext("2d");
  ag.fillStyle = "#dce3e8";
  ag.fillRect(0, 0, 512, 512);
  const cols = 4;
  const rows = 4;
  const pw = 512 / cols;
  const ph = 512 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const shade = 224 + (((r * 7 + c * 13) % 5) - 2) * 3;
      const gr = ag.createLinearGradient(c * pw, r * ph, (c + 1) * pw, (r + 1) * ph);
      gr.addColorStop(0, `rgb(${shade + 5}, ${shade + 9}, ${shade + 13})`);
      gr.addColorStop(1, `rgb(${shade - 6}, ${shade - 1}, ${shade + 4})`);
      ag.fillStyle = gr;
      ag.fillRect(c * pw + 2, r * ph + 2, pw - 4, ph - 4);
      // Crisp thin dark reveal seam
      ag.strokeStyle = "#5d6873";
      ag.lineWidth = 3;
      ag.strokeRect(c * pw + 0.5, r * ph + 0.5, pw - 1, ph - 1);
      // Subtle top highlight bevel
      ag.fillStyle = "rgba(255,255,255,0.42)";
      ag.fillRect(c * pw + 3, r * ph + 3, pw - 6, 2);
    }
  }
  const acpTexFront = trackTex(acpCanvas, { repeatX: 2.5, repeatY: 0.75, wrap: true });
  const acpTexWing = trackTex(acpCanvas, { repeatX: 0.75, repeatY: 0.75, wrap: true });

  const acpMat = new THREE.MeshStandardMaterial({
    map: acpTexFront,
    color: "#ffffff",
    roughness: 0.34,
    metalness: 0.28,
  });
  const acpWingMat = new THREE.MeshStandardMaterial({
    map: acpTexWing,
    color: "#eef2f5",
    roughness: 0.32,
    metalness: 0.3,
  });
  const acpFlatMat = new THREE.MeshStandardMaterial({
    color: "#dde4e9",
    roughness: 0.36,
    metalness: 0.26,
  });
  disposables.push(acpMat, acpWingMat, acpFlatMat);

  // 2. Upper Tower deep reflective emerald-blue-teal curtain wall glass (Floors 7–17)
  const gUpCanvas = document.createElement("canvas");
  gUpCanvas.width = 512;
  gUpCanvas.height = 256;
  const ug = gUpCanvas.getContext("2d");
  const uGrad = ug.createLinearGradient(0, 0, 0, 256);
  uGrad.addColorStop(0.0, "#12586c");
  uGrad.addColorStop(0.3, "#1f788c");
  uGrad.addColorStop(0.65, "#0f5363");
  uGrad.addColorStop(1.0, "#0a3644");
  ug.fillStyle = uGrad;
  ug.fillRect(0, 0, 512, 256);
  // Subtle alternating pane tint variations & sky reflections matching aerial photo
  const paneTones = [
    "rgba(195,242,255,0.20)",
    "rgba(10,36,46,0.24)",
    "rgba(110,208,228,0.12)",
    "rgba(14,56,66,0.16)",
    "rgba(175,232,248,0.16)",
    "rgba(8,32,42,0.26)",
    "rgba(85,192,216,0.11)",
    "rgba(210,246,255,0.18)",
  ];
  for (let i = 0; i < 8; i++) {
    const bx = i * 64;
    ug.fillStyle = paneTones[i % paneTones.length];
    ug.fillRect(bx + 2, 0, 60, 256);
    // Faint crisp diagonal sky sheen
    ug.fillStyle = "rgba(225,250,255,0.11)";
    ug.fillRect(bx + 2, 18 + (i % 3) * 20, 60, 34);
    // Subtle dark office blind / desk shadow lower band
    ug.fillStyle = "rgba(7,24,32,0.34)";
    ug.fillRect(bx + 2, 184, 60, 72);
    // Crisp dark vertical glass mullion seam
    ug.fillStyle = "rgba(10,22,28,0.68)";
    ug.fillRect(bx, 0, 2, 256);
  }
  // Upper spandrel shadow line & crisp thin sill reflection
  ug.fillStyle = "rgba(8,22,30,0.46)";
  ug.fillRect(0, 0, 512, 22);
  ug.fillStyle = "rgba(200,242,255,0.14)";
  ug.fillRect(0, 22, 512, 4);
  const glassUpperTex = trackTex(gUpCanvas, { repeatX: 1.5, repeatY: 1, wrap: true });

  const glassUpperMat = new THREE.MeshPhysicalMaterial({
    map: glassUpperTex,
    color: "#ffffff",
    roughness: 0.08,
    metalness: 0.6,
    transparent: true,
    opacity: 0.9,
    reflectivity: 0.92,
    clearcoat: 0.9,
    clearcoatRoughness: 0.07,
  });
  disposables.push(glassUpperMat);

  // 3. Floor 1 bright sky-cyan reflective storefront glass
  const gLobCanvas = document.createElement("canvas");
  gLobCanvas.width = 512;
  gLobCanvas.height = 256;
  const lg = gLobCanvas.getContext("2d");
  const lGrad = lg.createLinearGradient(0, 0, 512, 256);
  lGrad.addColorStop(0.0, "#7fd0e6");
  lGrad.addColorStop(0.32, "#3c9cb8");
  lGrad.addColorStop(0.66, "#65bcd4");
  lGrad.addColorStop(1.0, "#246f87");
  lg.fillStyle = lGrad;
  lg.fillRect(0, 0, 512, 256);
  // Crisp diagonal sky reflection streaks
  lg.fillStyle = "rgba(235, 252, 255, 0.24)";
  lg.beginPath();
  lg.moveTo(40, 0);
  lg.lineTo(135, 0);
  lg.lineTo(25, 256);
  lg.lineTo(-40, 256);
  lg.closePath();
  lg.fill();
  lg.beginPath();
  lg.moveTo(280, 0);
  lg.lineTo(355, 0);
  lg.lineTo(235, 256);
  lg.lineTo(175, 256);
  lg.closePath();
  lg.fill();
  // Dark interior bottom shadow gradient
  const lBot = lg.createLinearGradient(0, 145, 0, 256);
  lBot.addColorStop(0, "rgba(8,36,48,0)");
  lBot.addColorStop(1, "rgba(8,36,48,0.45)");
  lg.fillStyle = lBot;
  lg.fillRect(0, 145, 512, 111);
  const glassLobbyTex = trackTex(gLobCanvas);

  const glassLobbyMat = new THREE.MeshPhysicalMaterial({
    map: glassLobbyTex,
    color: "#ffffff",
    roughness: 0.06,
    metalness: 0.42,
    transparent: true,
    opacity: 0.62,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    depthWrite: false,
  });
  disposables.push(glassLobbyMat);

  // 4. Matte charcoal-black aluminum louver fins, mullions & Segafredo fascia
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: "#1b2229",
    roughness: 0.36,
    metalness: 0.64,
  });
  const silverTrimMat = new THREE.MeshStandardMaterial({
    color: "#b8c4ce",
    roughness: 0.28,
    metalness: 0.72,
  });
  const segafredoRedMat = new THREE.MeshStandardMaterial({
    color: "#c63028",
    roughness: 0.42,
    metalness: 0.08,
  });
  const badgeRedMat = new THREE.MeshStandardMaterial({
    color: "#d12d24",
    roughness: 0.36,
    metalness: 0.1,
  });
  const ribbonWinMat = new THREE.MeshStandardMaterial({
    color: "#1a3c4c",
    roughness: 0.14,
    metalness: 0.65,
  });
  disposables.push(darkMetalMat, silverTrimMat, segafredoRedMat, badgeRedMat, ribbonWinMat);

  // 5. South Floors 3–5 Right-Side Vertical Blue & White Banner ("faro / 7 ДАВХАР / 70007222")
  const sbCanvas = document.createElement("canvas");
  sbCanvas.width = 512;
  sbCanvas.height = 768;
  const sbg = sbCanvas.getContext("2d");
  sbg.fillStyle = "#f4f8fc";
  sbg.fillRect(0, 0, 512, 768);
  // Crisp thin blue-grey border
  sbg.strokeStyle = "#8aa5bc";
  sbg.lineWidth = 6;
  sbg.strokeRect(3, 3, 506, 762);
  // Top left curved sky-blue badge
  sbg.fillStyle = "#199ad6";
  sbg.beginPath();
  sbg.moveTo(22, 30);
  sbg.lineTo(255, 30);
  sbg.quadraticCurveTo(280, 145, 190, 215);
  sbg.lineTo(130, 245);
  sbg.quadraticCurveTo(45, 225, 22, 115);
  sbg.closePath();
  sbg.fill();
  sbg.fillStyle = "#ffffff";
  sbg.font = "bold 24px sans-serif";
  sbg.fillText("ТАНЫ ЭРҮҮЛ", 46, 98);
  sbg.fillText("МЭНДЭД", 66, 130);
  sbg.font = "18px sans-serif";
  sbg.fillStyle = "rgba(255,255,255,0.88)";
  sbg.fillText("ОЛОН УЛСЫН", 52, 166);
  // Soft silhouette figure at top right
  sbg.fillStyle = "#b8d6e8";
  sbg.beginPath();
  sbg.arc(365, 108, 42, 0, Math.PI * 2);
  sbg.fill();
  sbg.beginPath();
  sbg.ellipse(365, 232, 92, 82, 0, Math.PI, Math.PI * 2);
  sbg.fill();
  // Clean body section
  sbg.fillStyle = "#177db5";
  sbg.font = "bold 46px sans-serif";
  sbg.fillText("faro", 36, 308);
  sbg.fillStyle = "#4c7291";
  sbg.font = "bold 22px sans-serif";
  sbg.fillText("НЭГДСЭН КЛИНИК", 172, 302);
  sbg.fillStyle = "#5a7185";
  sbg.font = "18px sans-serif";
  for (let i = 0; i < 4; i++) {
    sbg.fillStyle = i % 2 === 0 ? "#8ea8bd" : "#b4c6d5";
    sbg.fillRect(42, 344 + i * 26, 260 - (i % 2) * 42, 10);
  }
  // Vibrant blue pill bar ("7 ДАВХАРТ БАЙРЛАХ faro-Р ЗОЧЛООРОЙ")
  sbg.fillStyle = "#1b91d4";
  sbg.beginPath();
  sbg.roundRect(26, 476, 460, 92, 22);
  sbg.fill();
  sbg.fillStyle = "#ffffff";
  sbg.font = "bold 26px sans-serif";
  sbg.textAlign = "center";
  sbg.fillText("7 ДАВХАРТ БАЙРЛАХ", 256, 514);
  sbg.font = "bold 28px sans-serif";
  sbg.fillText("faro-Р ЗОЧЛООРОЙ", 256, 550);
  sbg.textAlign = "left";
  // Phone number row
  sbg.fillStyle = "#124268";
  sbg.font = "bold 36px sans-serif";
  sbg.fillText("70007222", 62, 650);
  sbg.fillStyle = "#6c879d";
  sbg.font = "18px sans-serif";
  sbg.fillText("faro.mn · Central Park", 62, 686);
  // Curved mountain wave bottom right
  const wGrad = sbg.createLinearGradient(250, 590, 512, 768);
  wGrad.addColorStop(0, "#7ab4dc");
  wGrad.addColorStop(1, "#1e6fa5");
  sbg.fillStyle = wGrad;
  sbg.beginPath();
  sbg.moveTo(220, 768);
  sbg.quadraticCurveTo(310, 650, 395, 622);
  sbg.quadraticCurveTo(455, 600, 512, 650);
  sbg.lineTo(512, 768);
  sbg.closePath();
  sbg.fill();
  const southBannerTex = trackTex(sbCanvas);
  const southBannerMat = new THREE.MeshStandardMaterial({
    map: southBannerTex,
    roughness: 0.56,
    metalness: 0.04,
  });
  disposables.push(southBannerMat);

  // 6. East Floors 3–5 Glowing Landscape LED Digital Billboard (matching aerial photo)
  const bbCanvas = document.createElement("canvas");
  bbCanvas.width = 1024;
  bbCanvas.height = 512;
  const bg = bbCanvas.getContext("2d");
  // Crisp bright sky-blue & cyan water promo palette with golden-yellow top corner accent
  const bbGrad = bg.createLinearGradient(0, 0, 1024, 512);
  bbGrad.addColorStop(0.0, "#1da1f2");
  bbGrad.addColorStop(0.52, "#38c6ff");
  bbGrad.addColorStop(1.0, "#0b66c3");
  bg.fillStyle = bbGrad;
  bg.fillRect(0, 0, 1024, 512);
  // Warm golden-yellow corner banner accent at upper left
  bg.fillStyle = "#ffd644";
  bg.beginPath();
  bg.moveTo(0, 0);
  bg.lineTo(390, 0);
  bg.lineTo(240, 210);
  bg.lineTo(0, 180);
  bg.closePath();
  bg.fill();
  // Diagonal sleek white/cyan architectural pool stripes
  bg.fillStyle = "rgba(255,255,255,0.28)";
  bg.beginPath();
  bg.moveTo(310, 512);
  bg.lineTo(680, 120);
  bg.lineTo(840, 120);
  bg.lineTo(470, 512);
  bg.closePath();
  bg.fill();
  bg.fillStyle = "#e8f8ff";
  bg.beginPath();
  bg.moveTo(520, 512);
  bg.lineTo(960, 260);
  bg.lineTo(1024, 290);
  bg.lineTo(1024, 512);
  bg.closePath();
  bg.fill();
  // Glowing aqua pool wave rectangle center
  bg.fillStyle = "#00b4e6";
  bg.beginPath();
  bg.roundRect(350, 175, 420, 210, 14);
  bg.fill();
  bg.strokeStyle = "rgba(255,255,255,0.85)";
  bg.lineWidth = 8;
  bg.stroke();
  bg.fillStyle = "#ffffff";
  bg.fillRect(390, 232, 340, 12);
  bg.fillRect(390, 286, 340, 12);
  bg.fillRect(390, 340, 340, 12);
  // Crisp bottom-left promo caption matching photo
  bg.fillStyle = "#0b3d7a";
  bg.beginPath();
  bg.roundRect(38, 312, 270, 152, 16);
  bg.fill();
  bg.fillStyle = "#ffe66d";
  bg.font = "bold 46px sans-serif";
  bg.fillText("САЙН", 66, 376);
  bg.fillStyle = "#ffffff";
  bg.font = "bold 38px sans-serif";
  bg.fillText("БАССЕЙН", 66, 430);
  // Crisp white accent tag top-right
  bg.fillStyle = "#ffffff";
  bg.font = "bold 44px sans-serif";
  bg.fillText("CENTRAL", 560, 92);
  bg.fillStyle = "#dff6ff";
  bg.font = "bold 30px sans-serif";
  bg.fillText("PARK · 17F", 566, 134);
  const eastBillboardTex = trackTex(bbCanvas);
  const eastBillboardMat = new THREE.MeshStandardMaterial({
    map: eastBillboardTex,
    emissive: "#ffffff",
    emissiveMap: eastBillboardTex,
    emissiveIntensity: 0.65,
    roughness: 0.18,
    metalness: 0.08,
  });
  disposables.push(eastBillboardMat);

  // 7. Crown Backlit White "CENTRAL PARK" Signage (Floor 17 South & East — razor-sharp condensed white)
  const crCanvas = document.createElement("canvas");
  crCanvas.width = 1024;
  crCanvas.height = 256;
  const cg = crCanvas.getContext("2d");
  cg.clearRect(0, 0, 1024, 256);
  cg.textAlign = "center";
  cg.textBaseline = "middle";
  cg.shadowColor = "rgba(255, 255, 255, 0.5)";
  cg.shadowBlur = 8;
  cg.fillStyle = "#ffffff";
  cg.font = "700 124px 'Georgia', serif";
  cg.fillText("CENTRAL", 512, 86);
  cg.font = "600 68px 'Georgia', serif";
  cg.fillText("PARK", 512, 184);
  const crownSignTex = trackTex(crCanvas);
  const crownSignMat = new THREE.MeshStandardMaterial({
    map: crownSignTex,
    emissive: "#ffffff",
    emissiveMap: crownSignTex,
    emissiveIntensity: 0.72,
    transparent: true,
    alphaTest: 0.14,
    roughness: 0.2,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  disposables.push(crownSignMat);

  // 8. Rear-East Wing Crisp "CEO" Architectural Signage + Subtitle
  const ceoCanvas = document.createElement("canvas");
  ceoCanvas.width = 320;
  ceoCanvas.height = 256;
  const og = ceoCanvas.getContext("2d");
  og.clearRect(0, 0, 320, 256);
  og.textAlign = "center";
  og.textBaseline = "middle";
  og.fillStyle = "#4d5966";
  og.font = "600 94px Georgia, serif";
  og.fillText("CEO", 160, 114);
  og.fillStyle = "#6e7b88";
  og.font = "600 22px sans-serif";
  og.fillText("OFFICE CENTER", 160, 178);
  og.fillStyle = "#5b6773";
  og.fillRect(58, 152, 204, 3);
  const ceoSignTex = trackTex(ceoCanvas);
  const ceoSignMat = new THREE.MeshStandardMaterial({
    map: ceoSignTex,
    transparent: true,
    alphaTest: 0.1,
    roughness: 0.42,
    metalness: 0.18,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  disposables.push(ceoSignMat);

  // 8b. East Floor 2 White Podium "SMART [S] CENTER" Logo directly beneath the LED billboard
  const scCanvas = document.createElement("canvas");
  scCanvas.width = 1024;
  scCanvas.height = 220;
  const scg = scCanvas.getContext("2d");
  scg.clearRect(0, 0, 1024, 220);
  scg.textBaseline = "middle";
  scg.fillStyle = "#1f2730";
  scg.font = "700 62px sans-serif";
  scg.textAlign = "right";
  scg.fillText("SMART", 420, 112);
  scg.textAlign = "left";
  scg.fillText("CENTER", 604, 112);
  // Crisp outlined circular [S] monogram emblem
  scg.strokeStyle = "#1c232b";
  scg.lineWidth = 10;
  scg.beginPath();
  scg.arc(512, 112, 62, 0, Math.PI * 2);
  scg.stroke();
  scg.textAlign = "center";
  scg.font = "bold 74px Georgia, serif";
  scg.fillStyle = "#1c232b";
  scg.fillText("S", 512, 115);
  const smartCenterTex = trackTex(scCanvas);
  const smartCenterMat = new THREE.MeshStandardMaterial({
    map: smartCenterTex,
    transparent: true,
    alphaTest: 0.12,
    roughness: 0.38,
    metalness: 0.25,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  disposables.push(smartCenterMat);

  // 8c. Rear-East Wing Red 8-Petal Lotus / Flower Corporate Emblem (Floor 6)
  const weCanvas = document.createElement("canvas");
  weCanvas.width = 256;
  weCanvas.height = 256;
  const wg = weCanvas.getContext("2d");
  wg.clearRect(0, 0, 256, 256);
  wg.save();
  wg.translate(128, 98);
  for (let p = 0; p < 8; p++) {
    wg.save();
    wg.rotate((p * Math.PI) / 4);
    wg.fillStyle = p % 2 === 0 ? "#c82d26" : "#de4a42";
    wg.beginPath();
    wg.ellipse(0, -34, 13, 28, 0, 0, Math.PI * 2);
    wg.fill();
    wg.restore();
  }
  wg.fillStyle = "#ffffff";
  wg.beginPath();
  wg.arc(0, 0, 14, 0, Math.PI * 2);
  wg.fill();
  wg.restore();
  wg.fillStyle = "#b82c26";
  wg.font = "bold 28px sans-serif";
  wg.textAlign = "center";
  wg.fillText("MON-URG", 128, 198);
  wg.fillStyle = "#4d5966";
  wg.font = "600 18px sans-serif";
  wg.fillText("GROUP", 128, 226);
  const wingEmblemTex = trackTex(weCanvas);
  const wingEmblemMat = new THREE.MeshStandardMaterial({
    map: wingEmblemTex,
    transparent: true,
    alphaTest: 0.12,
    roughness: 0.4,
    metalness: 0.12,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  disposables.push(wingEmblemMat);

  // 9. Segafredo Black & Gold Fascia Sign Band (Floor 1 South-Left)
  const sfCanvas = document.createElement("canvas");
  sfCanvas.width = 1024;
  sfCanvas.height = 192;
  const fg = sfCanvas.getContext("2d");
  fg.fillStyle = "#191c20";
  fg.fillRect(0, 0, 1024, 192);
  // Subtle brushed dark horizontal band
  fg.fillStyle = "#22262c";
  fg.fillRect(0, 0, 1024, 24);
  fg.fillStyle = "#d9c27e";
  fg.font = "bold 36px sans-serif";
  fg.textAlign = "left";
  fg.textBaseline = "middle";
  fg.fillText("ESPRESSO  ·  CAPPUCCINO", 42, 118);
  fg.textAlign = "right";
  fg.font = "bold 26px sans-serif";
  fg.fillText("CAFFELATTE  ·  MEZZOMEZZO", 982, 120);
  const segafredoFasciaTex = trackTex(sfCanvas);
  const segafredoFasciaMat = new THREE.MeshStandardMaterial({
    map: segafredoFasciaTex,
    emissive: "#d9c27e",
    emissiveMap: segafredoFasciaTex,
    emissiveIntensity: 0.14,
    roughness: 0.42,
    metalness: 0.35,
  });
  disposables.push(segafredoFasciaMat);

  // 10. Oval Silver / Red "Segafredo" Medallion Sign
  const ovCanvas = document.createElement("canvas");
  ovCanvas.width = 256;
  ovCanvas.height = 160;
  const vg = ovCanvas.getContext("2d");
  vg.clearRect(0, 0, 256, 160);
  vg.fillStyle = "#d9dfe5";
  vg.strokeStyle = "#48525c";
  vg.lineWidth = 6;
  vg.beginPath();
  vg.ellipse(128, 66, 110, 52, 0, 0, Math.PI * 2);
  vg.fill();
  vg.stroke();
  vg.fillStyle = "#c92a23";
  vg.font = "italic bold 42px Georgia, serif";
  vg.textAlign = "center";
  vg.textBaseline = "middle";
  vg.fillText("Segafredo", 128, 68);
  vg.fillStyle = "#e6eaee";
  vg.beginPath();
  vg.roundRect(40, 114, 176, 36, 8);
  vg.fill();
  vg.fillStyle = "#222930";
  vg.font = "bold 22px sans-serif";
  vg.fillText("ESPRESSO", 128, 132);
  const segafredoOvalTex = trackTex(ovCanvas);
  const segafredoOvalMat = new THREE.MeshStandardMaterial({
    map: segafredoOvalTex,
    transparent: true,
    alphaTest: 0.1,
    roughness: 0.28,
    metalness: 0.45,
  });
  disposables.push(segafredoOvalMat);

  // 11. Crimson Cafe Menu Totem Boards
  const mnCanvas = document.createElement("canvas");
  mnCanvas.width = 192;
  mnCanvas.height = 512;
  const mg = mnCanvas.getContext("2d");
  mg.fillStyle = "#be342e";
  mg.fillRect(0, 0, 192, 512);
  mg.fillStyle = "#ffffff";
  mg.fillRect(14, 16, 164, 34);
  mg.fillStyle = "#be342e";
  mg.font = "bold 18px sans-serif";
  mg.textAlign = "center";
  mg.fillText("ESPRESSO BAR", 96, 39);
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 3; col++) {
      mg.fillStyle = "rgba(255,255,255,0.82)";
      mg.fillRect(24 + col * 52, 82 + row * 78, 38, 44);
      mg.fillStyle = "#5c211d";
      mg.fillRect(29 + col * 52, 110 + row * 78, 28, 10);
      mg.fillStyle = "rgba(255,255,255,0.7)";
      mg.fillRect(24 + col * 52, 134 + row * 78, 38, 6);
    }
  }
  const segafredoMenuTex = trackTex(mnCanvas);
  const segafredoMenuMat = new THREE.MeshStandardMaterial({
    map: segafredoMenuTex,
    roughness: 0.5,
    metalness: 0.05,
  });
  disposables.push(segafredoMenuMat);

  // 12. Ground-Floor "smart" cyan window logo decal
  const smCanvas = document.createElement("canvas");
  smCanvas.width = 512;
  smCanvas.height = 160;
  const smg = smCanvas.getContext("2d");
  smg.clearRect(0, 0, 512, 160);
  smg.fillStyle = "#2cd6f0";
  smg.font = "700 112px sans-serif";
  smg.textAlign = "center";
  smg.textBaseline = "middle";
  smg.fillText("smart", 256, 82);
  const smartDecalTex = trackTex(smCanvas);
  const smartDecalMat = new THREE.MeshStandardMaterial({
    map: smartDecalTex,
    emissive: "#2cd6f0",
    emissiveMap: smartDecalTex,
    emissiveIntensity: 0.25,
    transparent: true,
    alphaTest: 0.08,
    roughness: 0.2,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  disposables.push(smartDecalMat);

  // 13. Ground-Floor "JAPAN COSMETICS" window decal
  const jcCanvas = document.createElement("canvas");
  jcCanvas.width = 512;
  jcCanvas.height = 160;
  const jcg = jcCanvas.getContext("2d");
  jcg.clearRect(0, 0, 512, 160);
  jcg.fillStyle = "#86eaf8";
  jcg.font = "700 62px sans-serif";
  jcg.textAlign = "center";
  jcg.textBaseline = "middle";
  jcg.fillText("JAPAN", 256, 56);
  jcg.font = "600 44px sans-serif";
  jcg.fillText("COSMETICS", 256, 114);
  const cosmeticsDecalTex = trackTex(jcCanvas);
  const cosmeticsDecalMat = new THREE.MeshStandardMaterial({
    map: cosmeticsDecalTex,
    transparent: true,
    alphaTest: 0.08,
    roughness: 0.25,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  disposables.push(cosmeticsDecalMat);

  return {
    acpMat,
    acpWingMat,
    acpFlatMat,
    glassUpperMat,
    glassLobbyMat,
    darkMetalMat,
    silverTrimMat,
    segafredoRedMat,
    badgeRedMat,
    ribbonWinMat,
    southBannerMat,
    eastBillboardMat,
    crownSignMat,
    ceoSignMat,
    smartCenterMat,
    wingEmblemMat,
    segafredoFasciaMat,
    segafredoOvalMat,
    segafredoMenuMat,
    smartDecalMat,
    cosmeticsDecalMat,
    dispose() {
      disposables.forEach((d) => d.dispose?.());
    },
  };
}

// Helper: Extruded prism matching the tower's exact angled architectural footprint
function makeAngledPrismGeo(height, margin = 0) {
  const poly = getTowerFootprintPoly(margin);
  const shape = new THREE.Shape();
  poly.forEach(([x, z], i) => {
    if (i === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  geo.rotateX(-Math.PI * 0.5);
  geo.translate(0, -height * 0.5, 0);
  return geo;
}

// ─── 17-Story Central Park Tower Exterior Shell ──────────────────────────────
function buildUniformOuterShell(floorNum, mats, cpMats, root, shellFrontGroup, shellSideGroup, shellBackGroup, roofCapGroup) {
  const w = TOWER_W;
  const d = TOWER_D;
  const wallH = FLOOR_HEIGHT - SLAB_THICKNESS;
  const isPodium = floorNum >= 2 && floorNum <= 6;
  const isUpper = floorNum >= 7;

  // Angled South (+Z) front facade plane & shortened West (-X) side geometry
  const front = getTowerFrontInfo();
  const fw = front.len;
  const westLen = TOWER_FRONT_Z_W - (-d * 0.5); // 23.4 m from z = -15.0 to z = +8.4
  const westMidZ = (-d * 0.5 + TOWER_FRONT_Z_W) * 0.5; // -3.3 m

  const southWrap = new THREE.Group();
  southWrap.position.set(front.midX, 0, front.midZ);
  southWrap.rotation.y = front.rotY;
  shellFrontGroup.add(southWrap);

  // Structural floor slab on every story (angled polygon; recessed 3cm on custom floors to prevent Z-fighting)
  const slabDrop = isCustomFloor(floorNum) ? 0.03 : 0;
  const slabMesh = new THREE.Mesh(
    makeAngledPrismGeo(SLAB_THICKNESS, 0),
    mats.concreteSlab,
  );
  slabMesh.position.set(0, -SLAB_THICKNESS * 0.5 - slabDrop, 0);
  slabMesh.castShadow = true;
  slabMesh.receiveShadow = true;
  root.add(slabMesh);

  // Subtle metallic slab edge reveal trim following the exact angled perimeter
  const slabEdge = new THREE.Mesh(
    makeAngledPrismGeo(0.1, 0.07),
    isPodium ? cpMats.acpFlatMat : cpMats.darkMetalMat,
  );
  slabEdge.position.set(0, -0.14, 0);
  root.add(slabEdge);

  // ── Signature Full-Height Rear-East White-Silver ACP Core Wing Wall ──
  // Extends cleanly backward (-Z) flush beside the East glass facade & rises higher than Floor 17 crown
  const wingW = 0.95;
  const wingD = 4.6;
  const wingX = w * 0.5 - wingW * 0.5 + 0.14;
  const wingZ = -d * 0.5 - wingD * 0.5 + 0.08;
  const wingBlock = new THREE.Mesh(
    new THREE.BoxGeometry(wingW, FLOOR_HEIGHT + 0.02, wingD),
    cpMats.acpWingMat,
  );
  wingBlock.position.set(wingX, FLOOR_HEIGHT * 0.5 - SLAB_THICKNESS, wingZ);
  wingBlock.castShadow = true;
  wingBlock.receiveShadow = true;
  shellSideGroup.add(wingBlock);

  // Dark "CEO" signage near the top of the rear-east wing (Floor 15)
  if (floorNum === 15) {
    const ceoSign = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 3.0),
      cpMats.ceoSignMat,
    );
    ceoSign.position.set(wingX + wingW * 0.5 + 0.04, wallH * 0.55, wingZ);
    ceoSign.rotation.y = Math.PI * 0.5;
    shellSideGroup.add(ceoSign);
  }
  // Crisp red 8-petal floral corporate emblem lower on the rear-east wing (Floor 6)
  if (floorNum === 6) {
    const wingBadge = new THREE.Mesh(
      new THREE.PlaneGeometry(3.0, 3.0),
      cpMats.wingEmblemMat,
    );
    wingBadge.position.set(wingX + wingW * 0.5 + 0.04, wallH * 0.5, wingZ);
    wingBadge.rotation.y = Math.PI * 0.5;
    shellSideGroup.add(wingBadge);
  }

  // ── FLOOR 1: Ground Retail Storefront (Segafredo Café + Lobby + smart) ──
  if (floorNum === 1) {
    const fZ = -0.08;
    // Angled South reflective cyan storefront glass
    const fGlass = new THREE.Mesh(new THREE.PlaneGeometry(fw - 0.3, wallH - 0.04), cpMats.glassLobbyMat);
    fGlass.position.set(0, wallH * 0.5, fZ);
    southWrap.add(fGlass);
    // Crisp slim dark-charcoal mullions along angled South glass
    for (const mx of [-fw * 0.5 + 0.16, -13.0, -10.1, -7.1, -5.2, -3.0, 2.6, 6.4, 10.9, fw * 0.5 - 0.16]) {
      const mull = new THREE.Mesh(new THREE.BoxGeometry(0.11, wallH, 0.16), cpMats.darkMetalMat);
      mull.position.set(mx, wallH * 0.5, fZ + 0.03);
      southWrap.add(mull);
    }
    // Thin dark top header beam & base sill
    const sTopBeam = new THREE.Mesh(new THREE.BoxGeometry(fw + 0.08, 0.14, 0.2), cpMats.darkMetalMat);
    sTopBeam.position.set(0, wallH - 0.07, fZ + 0.04);
    southWrap.add(sTopBeam);
    const sBotSill = new THREE.Mesh(new THREE.BoxGeometry(fw + 0.08, 0.12, 0.22), cpMats.darkMetalMat);
    sBotSill.position.set(0, 0.06, fZ + 0.04);
    southWrap.add(sBotSill);

    // ── Segafredo Café Storefront (South-Left corner, aligned flush with angled front!) ──
    const sfCenterX = -10.55;
    const sfW = 10.5;
    const sfFascia = new THREE.Mesh(new THREE.BoxGeometry(sfW, 1.08, 0.72), cpMats.darkMetalMat);
    sfFascia.position.set(sfCenterX, 3.28, 0.28);
    sfFascia.castShadow = true;
    southWrap.add(sfFascia);
    const sfSign = new THREE.Mesh(new THREE.PlaneGeometry(sfW - 0.14, 1.02), cpMats.segafredoFasciaMat);
    sfSign.position.set(sfCenterX, 3.28, 0.65);
    southWrap.add(sfSign);
    const sfOval = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.25), cpMats.segafredoOvalMat);
    sfOval.position.set(sfCenterX, 3.68, 0.72);
    southWrap.add(sfOval);
    const sfCanopy = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.16, 1.28), cpMats.segafredoRedMat);
    sfCanopy.position.set(sfCenterX, 2.52, 0.66);
    sfCanopy.rotation.x = 0.26;
    sfCanopy.castShadow = true;
    southWrap.add(sfCanopy);
    for (const px of [sfCenterX - 4.92, sfCenterX + 4.92]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(0.62, 2.74, 0.42), cpMats.darkMetalMat);
      pier.position.set(px, 1.37, 0.12);
      southWrap.add(pier);
    }
    for (const dx of [sfCenterX - 1.0, sfCenterX, sfCenterX + 1.0]) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.48, 0.18), cpMats.darkMetalMat);
      frame.position.set(dx, 1.24, 0.04);
      southWrap.add(frame);
    }
    for (const hx of [sfCenterX - 0.17, sfCenterX + 0.17]) {
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.58, 0.08), cpMats.silverTrimMat);
      handle.position.set(hx, 1.15, 0.14);
      southWrap.add(handle);
    }
    for (const mx of [sfCenterX - 2.95, sfCenterX + 2.95]) {
      const menuFrame = new THREE.Mesh(new THREE.BoxGeometry(0.84, 2.02, 0.12), cpMats.darkMetalMat);
      menuFrame.position.set(mx, 1.01, 0.24);
      southWrap.add(menuFrame);
      const menuFace = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 1.94), cpMats.segafredoMenuMat);
      menuFace.position.set(mx, 1.01, 0.31);
      southWrap.add(menuFace);
    }

    // ── Main Lobby Entrance Doors + Glass Transom Canopy (South-Center) ──
    const lobX = -0.2;
    for (const dx of [lobX - 2.4, lobX - 1.2, lobX, lobX + 1.2, lobX + 2.4]) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.68, 0.18), cpMats.darkMetalMat);
      frame.position.set(dx, 1.34, 0.04);
      southWrap.add(frame);
    }
    const lobHeader = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.28, 0.24), cpMats.darkMetalMat);
    lobHeader.position.set(lobX, 2.68, 0.06);
    southWrap.add(lobHeader);
    const lobCanopy = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.1, 1.55), cpMats.glassLobbyMat);
    lobCanopy.position.set(lobX, 3.04, 0.72);
    southWrap.add(lobCanopy);
    const lobCanopyTrim = new THREE.Mesh(new THREE.BoxGeometry(5.7, 0.12, 0.12), cpMats.darkMetalMat);
    lobCanopyTrim.position.set(lobX, 3.04, 1.48);
    southWrap.add(lobCanopyTrim);
    const jcDecal = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.66), cpMats.cosmeticsDecalMat);
    jcDecal.position.set(-4.1, 2.95, 0.01);
    southWrap.add(jcDecal);
    const smDecal = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.36), cpMats.smartDecalMat);
    smDecal.position.set(9.3, 2.75, 0.01);
    southWrap.add(smDecal);

    // ── East (+X) Ground-Floor Storefront Glass & Entry (full 30m East depth) ──
    const eX = w * 0.5 - 0.08;
    const eGlass = new THREE.Mesh(new THREE.PlaneGeometry(d - 0.2, wallH - 0.04), cpMats.glassLobbyMat);
    eGlass.position.set(eX, wallH * 0.5, 0);
    eGlass.rotation.y = Math.PI * 0.5;
    shellSideGroup.add(eGlass);
    for (let mz = -d * 0.5 + 0.15; mz <= d * 0.5 - 0.1; mz += 3.3) {
      const em = new THREE.Mesh(new THREE.BoxGeometry(0.16, wallH, 0.11), cpMats.darkMetalMat);
      em.position.set(eX + 0.03, wallH * 0.5, mz);
      shellSideGroup.add(em);
    }
    const eTopBeam = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, d + 0.08), cpMats.darkMetalMat);
    eTopBeam.position.set(eX + 0.04, wallH - 0.07, 0);
    shellSideGroup.add(eTopBeam);
    const eCanopy = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.14, 5.2), cpMats.darkMetalMat);
    eCanopy.position.set(w * 0.5 + 0.5, 2.9, 1.2);
    shellSideGroup.add(eCanopy);

    // ── West (-X) Ground-Floor Glass + Rear Core ACP (trimmed cleanly to z = TOWER_FRONT_Z_W) ──
    const wX = -w * 0.5 + 0.08;
    const wGlassLen = westLen * 0.60;
    const wCoreLen = westLen * 0.40;
    const wGlass = new THREE.Mesh(new THREE.PlaneGeometry(wGlassLen, wallH - 0.04), cpMats.glassLobbyMat);
    wGlass.position.set(wX, wallH * 0.5, TOWER_FRONT_Z_W - wGlassLen * 0.5);
    wGlass.rotation.y = -Math.PI * 0.5;
    shellSideGroup.add(wGlass);
    const wCore = new THREE.Mesh(new THREE.BoxGeometry(0.18, wallH, wCoreLen), cpMats.acpWingMat);
    wCore.position.set(wX - 0.04, wallH * 0.5, -d * 0.5 + wCoreLen * 0.5);
    shellSideGroup.add(wCore);
    const wTopBeam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, westLen + 0.08), cpMats.darkMetalMat);
    wTopBeam.position.set(wX - 0.04, wallH - 0.07, westMidZ);
    shellSideGroup.add(wTopBeam);
  }

  // ── FLOORS 2–6: Seamless White/Silver ACP Composite Cladding Podium ──
  if (isPodium) {
    // Use outward-facing PlaneGeometry on open Floor 2 so Walk Mode retains daylight views
    const isFloor2 = floorNum === 2;
    const thick = isFloor2 ? 0.0 : 0.14;
    const zOut = isFloor2 ? 0.06 : 0.0;
    const xOut = w * 0.5 + (isFloor2 ? 0.06 : 0.0);

    // Angled South (+Z) ACP podium face
    const sAcp = isFloor2
      ? new THREE.Mesh(new THREE.PlaneGeometry(fw + 0.12, FLOOR_HEIGHT), cpMats.acpMat)
      : new THREE.Mesh(new THREE.BoxGeometry(fw + 0.12, FLOOR_HEIGHT, thick), cpMats.acpMat);
    sAcp.position.set(0, wallH * 0.5 - SLAB_THICKNESS * 0.5, zOut);
    sAcp.castShadow = !isFloor2;
    sAcp.receiveShadow = true;
    southWrap.add(sAcp);

    // East (+X) ACP podium face (full 30m depth)
    const eAcp = isFloor2
      ? new THREE.Mesh(new THREE.PlaneGeometry(d + 0.12, FLOOR_HEIGHT), cpMats.acpMat)
      : new THREE.Mesh(new THREE.BoxGeometry(thick, FLOOR_HEIGHT, d + 0.12), cpMats.acpMat);
    if (isFloor2) eAcp.rotation.y = Math.PI * 0.5;
    eAcp.position.set(xOut, wallH * 0.5 - SLAB_THICKNESS * 0.5, 0);
    eAcp.castShadow = !isFloor2;
    eAcp.receiveShadow = true;
    shellSideGroup.add(eAcp);

    // "SMART [S] CENTER" logo on Floor 2 East ACP spandrel directly beneath the LED billboard
    if (isFloor2) {
      const scSign = new THREE.Mesh(new THREE.PlaneGeometry(13.2, 2.85), cpMats.smartCenterMat);
      scSign.position.set(xOut + 0.06, wallH * 0.45, 0.8);
      scSign.rotation.y = Math.PI * 0.5;
      shellSideGroup.add(scSign);
    }

    // West (-X) ACP podium face (trimmed cleanly to angled SW corner at z = TOWER_FRONT_Z_W)
    const wAcp = isFloor2
      ? new THREE.Mesh(new THREE.PlaneGeometry(westLen + 0.12, FLOOR_HEIGHT), cpMats.acpMat)
      : new THREE.Mesh(new THREE.BoxGeometry(thick, FLOOR_HEIGHT, westLen + 0.12), cpMats.acpMat);
    if (isFloor2) wAcp.rotation.y = -Math.PI * 0.5;
    wAcp.position.set(-xOut, wallH * 0.5 - SLAB_THICKNESS * 0.5, westMidZ);
    shellSideGroup.add(wAcp);

    // North (-Z) ACP podium face
    const nAcp = isFloor2
      ? new THREE.Mesh(new THREE.PlaneGeometry(w + 0.12, FLOOR_HEIGHT), cpMats.acpMat)
      : new THREE.Mesh(new THREE.BoxGeometry(w + 0.12, FLOOR_HEIGHT, thick), cpMats.acpMat);
    if (isFloor2) nAcp.rotation.y = Math.PI;
    nAcp.position.set(0, wallH * 0.5 - SLAB_THICKNESS * 0.5, -d * 0.5 - (isFloor2 ? 0.06 : 0.0));
    shellBackGroup.add(nAcp);

    // Subtle horizontal panel seam trim line following the angled podium perimeter
    const seamBand = new THREE.Mesh(
      makeAngledPrismGeo(0.06, 0.09),
      cpMats.darkMetalMat,
    );
    seamBand.position.set(0, wallH - 0.02, 0);
    shellSideGroup.add(seamBand);

    // Subtle dark narrow recessed strip window accents on West/North closed podium floors (3–6)
    if (!isFloor2) {
      for (const wx of [-9, 0, 9]) {
        const nw = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.35), cpMats.ribbonWinMat);
        nw.position.set(wx, wallH * 0.52, -d * 0.5 - 0.09);
        nw.rotation.y = Math.PI;
        shellBackGroup.add(nw);
      }
      for (const wz of [-9.5, 1.5]) {
        const ww = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.35), cpMats.ribbonWinMat);
        ww.position.set(-w * 0.5 - 0.09, wallH * 0.52, wz);
        ww.rotation.y = -Math.PI * 0.5;
        shellSideGroup.add(ww);
      }
    }

    // ── Mounted ONCE on Floor 4 so Floor 2 cutaway stays 100% clean! ──
    if (floorNum === 4) {
      // Angled South (+Z) right-side tall light blue-and-white vertical banner (Floors 3–5)
      const banW = 10.6;
      const banH = FLOOR_HEIGHT * 2.9 - 0.2;
      const banFrame = new THREE.Mesh(
        new THREE.BoxGeometry(banW + 0.18, banH + 0.18, 0.1),
        cpMats.silverTrimMat,
      );
      banFrame.position.set(8.4, wallH * 0.5 - 0.15, 0.10);
      southWrap.add(banFrame);
      const banFace = new THREE.Mesh(
        new THREE.PlaneGeometry(banW, banH),
        cpMats.southBannerMat,
      );
      banFace.position.set(8.4, wallH * 0.5 - 0.15, 0.16);
      southWrap.add(banFace);

      // East (+X) centered glowing landscape LED digital billboard (Floors 3–5)
      const bbW = 17.6;
      const bbH = FLOOR_HEIGHT * 2.25;
      const bbBezel = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, bbH + 0.58, bbW + 0.58),
        cpMats.darkMetalMat,
      );
      bbBezel.position.set(w * 0.5 + 0.24, wallH * 0.5 - 0.1, 0.8);
      bbBezel.castShadow = true;
      shellSideGroup.add(bbBezel);
      const bbScreen = new THREE.Mesh(
        new THREE.PlaneGeometry(bbW, bbH),
        cpMats.eastBillboardMat,
      );
      bbScreen.position.set(w * 0.5 + 0.48, wallH * 0.5 - 0.1, 0.8);
      bbScreen.rotation.y = Math.PI * 0.5;
      shellSideGroup.add(bbScreen);
    }

    // Crisp dark architectural transition cornice separating Floor 6 ACP podium from Floor 7 glass tower
    if (floorNum === 6) {
      const capBand = new THREE.Mesh(
        makeAngledPrismGeo(0.2, 0.18),
        cpMats.darkMetalMat,
      );
      capBand.position.set(0, wallH + 0.04, 0);
      shellSideGroup.add(capBand);
    }
  }

  // ── FLOORS 7–17: Deep Reflective Blue-Teal Glass Curtain Wall + Dark Horizontal Louver Fins ──
  if (isUpper) {
    // ── Angled South (+Z) Curtain Wall ──
    const fZ = -0.12;
    const fGlass = new THREE.Mesh(new THREE.PlaneGeometry(fw - 1.35, wallH + 0.02), cpMats.glassUpperMat);
    fGlass.position.set(0.68, wallH * 0.5, fZ);
    southWrap.add(fGlass);
    // Slim West-South white-silver ACP flank strip (matching upward reference photo)
    const swFlank = new THREE.Mesh(new THREE.BoxGeometry(1.45, FLOOR_HEIGHT, 0.24), cpMats.acpWingMat);
    swFlank.position.set(-fw * 0.5 + 0.72, wallH * 0.5 - SLAB_THICKNESS * 0.5, fZ + 0.04);
    southWrap.add(swFlank);
    // Prominent horizontal protruding dark-charcoal spandrel louver fin along the angled face
    const sFin = new THREE.Mesh(new THREE.BoxGeometry(fw - 1.15, 0.42, 0.56), cpMats.darkMetalMat);
    sFin.position.set(0.75, -0.02, 0.14);
    sFin.castShadow = true;
    southWrap.add(sFin);
    // Slender horizontal mid-window mullion rail
    const sMidRail = new THREE.Mesh(new THREE.BoxGeometry(fw - 1.3, 0.08, 0.16), cpMats.darkMetalMat);
    sMidRail.position.set(0.68, wallH * 0.45, fZ + 0.06);
    southWrap.add(sMidRail);
    // Vertical dark aluminum curtain-wall mullions
    for (let mx = -fw * 0.5 + 4.4; mx < fw * 0.5 - 0.6; mx += 3.1) {
      const mull = new THREE.Mesh(new THREE.BoxGeometry(0.11, wallH, 0.18), cpMats.darkMetalMat);
      mull.position.set(mx, wallH * 0.5, fZ + 0.05);
      southWrap.add(mull);
    }

    // ── East (+X) Curtain Wall (full 30m depth meeting angled SE corner) ──
    const eX = w * 0.5 - 0.12;
    const eGlass = new THREE.Mesh(new THREE.PlaneGeometry(d - 2.3, wallH + 0.02), cpMats.glassUpperMat);
    eGlass.position.set(eX, wallH * 0.5, 1.1);
    eGlass.rotation.y = Math.PI * 0.5;
    shellSideGroup.add(eGlass);
    const eAcpStrip = new THREE.Mesh(new THREE.BoxGeometry(0.28, FLOOR_HEIGHT, 2.2), cpMats.acpWingMat);
    eAcpStrip.position.set(eX + 0.06, wallH * 0.5 - SLAB_THICKNESS * 0.5, -d * 0.5 + 1.1);
    shellSideGroup.add(eAcpStrip);
    const eFin = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.42, d - 1.75), cpMats.darkMetalMat);
    eFin.position.set(w * 0.5 + 0.14, -0.02, 1.15);
    eFin.castShadow = true;
    shellSideGroup.add(eFin);
    const eMidRail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, d - 2.3), cpMats.darkMetalMat);
    eMidRail.position.set(eX + 0.06, wallH * 0.45, 1.1);
    shellSideGroup.add(eMidRail);
    for (let mz = -d * 0.5 + 4.4; mz < d * 0.5 - 0.5; mz += 3.0) {
      const mull = new THREE.Mesh(new THREE.BoxGeometry(0.18, wallH, 0.11), cpMats.darkMetalMat);
      mull.position.set(eX + 0.05, wallH * 0.5, mz);
      shellSideGroup.add(mull);
    }

    // Subtle angled dark architectural awning vents on South Floor 16 (matching aerial photo)
    if (floorNum === 16) {
      for (const vx of [-7.5, -2.5, 2.5, 7.5]) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.28, 0.6), cpMats.darkMetalMat);
        vent.position.set(vx, wallH * 0.65, 0.12);
        vent.rotation.x = 0.48;
        southWrap.add(vent);
      }
    }

    // ── West (-X) Curtain Wall (trimmed cleanly to z = TOWER_FRONT_Z_W) ──
    const wX = -w * 0.5 + 0.12;
    const wGlassLen = westLen * 0.52;
    const wCoreLen = westLen * 0.48;
    const wGlass = new THREE.Mesh(new THREE.PlaneGeometry(wGlassLen, wallH + 0.02), cpMats.glassUpperMat);
    wGlass.position.set(wX, wallH * 0.5, TOWER_FRONT_Z_W - wGlassLen * 0.5);
    wGlass.rotation.y = -Math.PI * 0.5;
    shellSideGroup.add(wGlass);
    const wFin = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.38, wGlassLen + 0.35), cpMats.darkMetalMat);
    wFin.position.set(-w * 0.5 - 0.08, -0.02, TOWER_FRONT_Z_W - wGlassLen * 0.5);
    shellSideGroup.add(wFin);
    const wCore = new THREE.Mesh(new THREE.BoxGeometry(0.24, FLOOR_HEIGHT, wCoreLen), cpMats.acpWingMat);
    wCore.position.set(-w * 0.5 + 0.06, wallH * 0.5 - SLAB_THICKNESS * 0.5, -d * 0.5 + wCoreLen * 0.5);
    shellSideGroup.add(wCore);
    const wRibbon = new THREE.Mesh(new THREE.PlaneGeometry(wCoreLen * 0.70, 1.5), cpMats.ribbonWinMat);
    wRibbon.position.set(-w * 0.5 - 0.07, wallH * 0.52, -d * 0.5 + wCoreLen * 0.5);
    wRibbon.rotation.y = -Math.PI * 0.5;
    shellSideGroup.add(wRibbon);

    // ── North (-Z) Core Wall with dark horizontal ribbon windows ──
    const nCore = new THREE.Mesh(new THREE.BoxGeometry(w, FLOOR_HEIGHT, 0.24), cpMats.acpMat);
    nCore.position.set(0, wallH * 0.5 - SLAB_THICKNESS * 0.5, -d * 0.5 + 0.04);
    shellBackGroup.add(nCore);
    for (const nx of [-8.8, 0, 8.8]) {
      const nWin = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.55), cpMats.ribbonWinMat);
      nWin.position.set(nx, wallH * 0.52, -d * 0.5 - 0.09);
      nWin.rotation.y = Math.PI;
      shellBackGroup.add(nWin);
    }

    // ── Bold Backlit White "CENTRAL PARK" Crown Signage (Floor 17 Angled South & East) ──
    if (floorNum === FLOOR_COUNT) {
      const sSign = new THREE.Mesh(new THREE.PlaneGeometry(13.8, 3.45), cpMats.crownSignMat);
      sSign.position.set(0.7, wallH * 0.52, 0.14);
      southWrap.add(sSign);

      const eSign = new THREE.Mesh(new THREE.PlaneGeometry(13.8, 3.45), cpMats.crownSignMat);
      eSign.position.set(w * 0.5 + 0.14, wallH * 0.52, 0.2);
      eSign.rotation.y = Math.PI * 0.5;
      shellSideGroup.add(eSign);
    }
  }

  // Top roof parapet cap, mechanical penthouse & raised rear-east wing strictly on Floor 17
  if (floorNum === FLOOR_COUNT) {
    const roofSlab = new THREE.Mesh(
      makeAngledPrismGeo(0.38, 0.21),
      cpMats.darkMetalMat,
    );
    roofSlab.position.set(0, wallH + 0.19, 0);
    roofSlab.castShadow = true;
    roofSlab.receiveShadow = true;
    roofCapGroup.add(roofSlab);

    // Top-most protruding dark crown louver lip following angled footprint
    const crownLip = new THREE.Mesh(
      makeAngledPrismGeo(0.36, 0.34),
      cpMats.darkMetalMat,
    );
    crownLip.position.set(0, wallH + 0.44, 0);
    roofCapGroup.add(crownLip);

    // Recessed rooftop mechanical penthouse
    const mech = new THREE.Mesh(
      new THREE.BoxGeometry(11.6, 2.2, 8.8),
      cpMats.acpFlatMat,
    );
    mech.position.set(-2.5, wallH + 1.48, -3.2);
    mech.castShadow = true;
    roofCapGroup.add(mech);
    const mechTrim = new THREE.Mesh(
      new THREE.BoxGeometry(11.9, 0.22, 9.1),
      cpMats.darkMetalMat,
    );
    mechTrim.position.set(-2.5, wallH + 2.55, -3.2);
    roofCapGroup.add(mechTrim);

    // Raise rear-east ACP core wing +2.2m above the glass tower crown
    const wingCap = new THREE.Mesh(
      new THREE.BoxGeometry(wingW, 2.35, wingD),
      cpMats.acpWingMat,
    );
    wingCap.position.set(wingX, wallH + 1.05, wingZ);
    wingCap.castShadow = true;
    roofCapGroup.add(wingCap);
    const wingLip = new THREE.Mesh(
      new THREE.BoxGeometry(wingW + 0.16, 0.18, wingD + 0.16),
      cpMats.darkMetalMat,
    );
    wingLip.position.set(wingX, wallH + 2.28, wingZ);
    roofCapGroup.add(wingLip);
  } else if (floorNum === 2 || floorNum === 13 || floorNum === 14) {
    // Clean angled ceiling cap strictly on open custom floors
    const ceil = new THREE.Mesh(
      makeAngledPrismGeo(0.05, -0.15),
      mats.whitePlaster,
    );
    ceil.position.set(0, wallH + 0.005, 0);
    roofCapGroup.add(ceil);
  }

  root.add(shellFrontGroup);
  root.add(shellSideGroup);
  root.add(shellBackGroup);
  root.add(roofCapGroup);
}

// ─── Procedural Floor Builder (Central Park Exterior + Custom Interiors 1, 2, 13, 14) ───
function buildSingleFloor(floorNum, mats, cpMats, animHandles, allInteractives) {
  const spec = getFloorSpec(floorNum);
  const fp = getFloorFootprint(floorNum);
  const baseY = getFloorElevation(floorNum);

  const root = new THREE.Group();
  root.position.set(0, baseY, 0);
  root.userData.floor = floorNum;
  root.userData.baseY = baseY;

  const shellFrontGroup = new THREE.Group();
  const shellSideGroup = new THREE.Group();
  const shellBackGroup = new THREE.Group();
  const roofCapGroup = new THREE.Group();

  buildUniformOuterShell(floorNum, mats, cpMats, root, shellFrontGroup, shellSideGroup, shellBackGroup, roofCapGroup);

  // Floors 1, 2, 13, and 14: exact custom HTML-matched floor plans inside the uniform tower shell
  if (isCustomFloor(floorNum)) {
    const colliders = [];
    const custom = buildCustomFloor(floorNum, root, animHandles, colliders, allInteractives);
    const roomLight = new THREE.PointLight(spec.lightColor, spec.lightIntensity * 14, 34, 1.5);
    roomLight.position.set(0, 3.3, 0);
    roomLight.visible = false;
    root.add(roomLight);
    return {
      floor: floorNum,
      spec,
      footprint: fp,
      footprintPoly: custom.footprintPoly,
      customSpawn: custom.spawn,
      elevatorPos: custom.elevatorPos,
      isCustom: true,
      baseY,
      root,
      frontFacadeGroup: custom.frontFacadeGroup,
      shellFrontGroup,
      shellSideGroup,
      shellBackGroup,
      roofCapGroup,
      customRoofCapGroup: floorNum === 13 ? (custom.roofCapGroup || null) : null,
      holoGroup: custom.holoGroup,
      doorLeft: null,
      doorRight: null,
      roomLight,
      colliders,
      pickBox: custom.pickBox,
      currentY: baseY,
      doorOpenTarget: 0,
      doorOpenCurr: 0,
      wallMat: null,
    };
  }

  // Floors 3–12 & 15–17: Closed architectural floors (sleek dark-tinted interior core behind glass)
  const coreMat = new THREE.MeshStandardMaterial({
    color: "#38414d",
    roughness: 0.78,
    metalness: 0.12,
  });
  const core = new THREE.Mesh(
    makeAngledPrismGeo(FLOOR_HEIGHT - SLAB_THICKNESS - 0.1, -1.8),
    coreMat,
  );
  core.position.set(0, (FLOOR_HEIGHT - SLAB_THICKNESS) * 0.5, 0);
  root.add(core);

  // Subtle floor hitbox matching the angled tower footprint
  const pickBox = new THREE.Mesh(
    makeAngledPrismGeo(FLOOR_HEIGHT - 0.08, 0.1),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  pickBox.position.set(0, FLOOR_HEIGHT * 0.5, 0);
  pickBox.userData.pickFloor = floorNum;
  root.add(pickBox);

  const roomLight = new THREE.PointLight(spec.lightColor, spec.lightIntensity * 8, 28, 1.6);
  roomLight.position.set(0, 3.2, 0);
  roomLight.visible = false;
  root.add(roomLight);

  return {
    floor: floorNum,
    spec,
    footprint: fp,
    isCustom: false,
    baseY,
    root,
    frontFacadeGroup: null,
    shellFrontGroup,
    shellSideGroup,
    shellBackGroup,
    roofCapGroup,
    holoGroup: null,
    doorLeft: null,
    doorRight: null,
    roomLight,
    colliders: [],
    pickBox,
    currentY: baseY,
    doorOpenTarget: 0,
    doorOpenCurr: 0,
    wallMat: null,
  };
}

// ─── Animated Glass Elevator Cab ─────────────────────────────────────────────
function buildElevatorCab(mats) {
  const g = new THREE.Group();
  g.position.set(ELEVATOR_X, PODIUM_Y, ELEVATOR_Z);

  const floor = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.14, 2.55), mats.walnut);
  floor.position.set(0, 0.07, 0);
  g.add(floor);
  const ceil = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.16, 2.55), mats.brass);
  ceil.position.set(0, 2.66, 0);
  g.add(ceil);
  const lightPanel = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.06, 1.7), mats.warmGlow);
  lightPanel.position.set(0, 2.56, 0);
  g.add(lightPanel);
  // Glass cab panels
  const back = new THREE.Mesh(new THREE.BoxGeometry(2.65, 2.5, 0.08), mats.railGlassMat);
  back.position.set(0, 1.38, -1.24);
  g.add(back);
  for (const sx of [-1.32, 1.32]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.6, 0.1), mats.brass);
    post.position.set(sx, 1.36, 1.24);
    g.add(post);
    const postB = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.6, 0.1), mats.brass);
    postB.position.set(sx, 1.36, -1.24);
    g.add(postB);
    const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.48, 2.48), mats.railGlassMat);
    sideGlass.position.set(sx, 1.38, 0);
    g.add(sideGlass);
  }
  return g;
}

// ─── Main Exported Engine ────────────────────────────────────────────────────
export function createTowerWorldEngine(canvas, callbacks = {}, options = {}) {
  const isSoftwareGl = detectSoftwareGl();

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !isSoftwareGl,
    powerPreference: "high-performance",
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = LIGHTING_PRESETS.day.exposure;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setSize(window.innerWidth, window.innerHeight, false);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(LIGHTING_PRESETS.day.fogColor, LIGHTING_PRESETS.day.fogDensity);

  // Mandatory Studio Environment Reflections (PMREM + RoomEnvironment)
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  pmrem.dispose();

  const maxAniso = renderer.capabilities.getMaxAnisotropy?.() || 4;
  const mats = createMaterialLibrary(maxAniso);
  const cpMats = createCentralParkExteriorMats(maxAniso);

  // Atmospheric Sky Dome
  const sky = createSkyDome();
  scene.add(sky.mesh);

  // Three-point + Hemisphere lighting rig
  const hemi = new THREE.HemisphereLight(
    LIGHTING_PRESETS.day.hemiSky,
    LIGHTING_PRESETS.day.hemiGround,
    LIGHTING_PRESETS.day.hemiIntensity,
  );
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(
    LIGHTING_PRESETS.day.sunColor,
    LIGHTING_PRESETS.day.sunIntensity,
  );
  sun.position.set(...LIGHTING_PRESETS.day.sunPos);
  sun.castShadow = !isSoftwareGl;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -48;
  sun.shadow.camera.right = 48;
  sun.shadow.camera.top = 92;
  sun.shadow.camera.bottom = -34;
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 240;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  sun.target.position.set(0, 35, 0);
  scene.add(sun.target);
  scene.add(sun);

  const rim = new THREE.DirectionalLight("#a8ccff", LIGHTING_PRESETS.day.rimIntensity);
  rim.position.set(-48, 42, -52);
  scene.add(rim);

  // Camera
  const camera = new THREE.PerspectiveCamera(
    42,
    window.innerWidth / Math.max(1, window.innerHeight),
    0.35,
    600,
  );

  // Build landscaped plaza, horizon hills, pools & instanced park trees
  const envWorld = buildLandscapedGround(scene, mats, maxAniso);

  // Holographic cyan grid underneath tower (shown strictly in Virtual mode)
  const holoFloorGrid = new THREE.GridHelper(180, 36, "#39e3ff", "#0e4d69");
  holoFloorGrid.position.y = PODIUM_Y - 0.34;
  holoFloorGrid.visible = false;
  scene.add(holoFloorGrid);

  // Animation handles shared across floors
  const animHandles = {
    npcs: [],
    koi: [],
    chandeliers: [],
    sculptures: [],
    flames: [],
    beacons: [],
    observatoryDome: null,
  };
  const allInteractives = [];

  // Build all 17 floors!
  const towerGroup = new THREE.Group();
  scene.add(towerGroup);
  const floors = [];
  const pickTargets = [];
  for (let f = 1; f <= FLOOR_COUNT; f++) {
    const fl = buildSingleFloor(f, mats, cpMats, animHandles, allInteractives);
    towerGroup.add(fl.root);
    floors.push(fl);
    pickTargets.push(fl.pickBox);
  }

  // Keep an invisible placeholder elevator reference (no central brass shaft cutting through Floor 13 desks!)
  const elevatorCab = new THREE.Group();
  elevatorCab.visible = false;
  towerGroup.add(elevatorCab);

  // Player avatar & Multiplayer peers
  let localAppearance = loadSavedAppearance();
  let localAvatar = buildCharacterAvatarRig(localAppearance, { isLocalPlayer: true, scale: 0.145 });
  localAvatar.root.visible = false;
  scene.add(localAvatar.root);

  const remotePlayers = new RemotePlayerManager({
    scale: 0.145,
    getGroundHeight: () => 0,
  });
  scene.add(remotePlayers.group);

  // ── Engine State ───────────────────────────────────────────────────────────
  let activeFloor = 0; // 0 = Full Exterior Tower view, 1..17 = Specific floor selected
  let explodeAmount = 0; // 0..1 architectural stack explosion
  let explodeCurr = 0;
  let camMode = "orbit"; // "orbit" | "walk"
  let currentMood = "day";
  let hoveredFloor = 0;
  let disposed = false;

  // Elevator simulation state
  let elevCurrY = PODIUM_Y;
  let elevTargetY = PODIUM_Y;
  let ridingElevator = false;
  let rideStartY = PODIUM_Y;
  let rideDestFloor = 1;

  // Orbit camera target & spherical coordinates (smoothly damped)
  const orbit = {
    azimuth: 0.56,
    targetAzimuth: 0.56,
    polar: 1.16,
    targetPolar: 1.16,
    dist: 112,
    targetDist: 112,
    tx: 0,
    ty: 34,
    tz: 0,
    targetTx: 0,
    targetTy: 34,
    targetTz: 0,
  };

  // First-person walk state
  const walk = {
    floor: 1,
    x: 0,
    y: PODIUM_Y,
    z: 6.2,
    yaw: 0, // 0 faces -Z (into the building / core)
    pitch: 0.02,
    joyRight: 0,
    joyFwd: 0,
    bobPhase: 0,
    activePrompt: null,
  };
  const keys = new Set();

  // Pointer drag state
  let dragging = false;
  let dragMoved = false;
  let downX = 0;
  let downY = 0;
  let lastX = 0;
  let lastY = 0;

  // Raycaster for clicking/hovering floors in Full or Exploded mode
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let lastHoverCheckMs = 0;

  // Cinema screen animated painter
  let lastCinemaDrawMs = 0;
  function updateCinemaScreen(t) {
    const ctx = mats.cinemaCtx;
    if (!ctx) return;
    const w = 512;
    const h = 256;
    const grd = ctx.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, "#101b36");
    grd.addColorStop(0.55, "#4c3b6b");
    grd.addColorStop(0.82, "#df8f5b");
    grd.addColorStop(1, "#2a1e2e");
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, w, h);
    // Moving sun / planet arc
    const sx = w * (0.25 + 0.5 * (0.5 + 0.5 * Math.sin(t * 0.25)));
    const sy = 138 - Math.sin((sx / w) * Math.PI) * 58;
    ctx.fillStyle = "#ffe5a8";
    ctx.beginPath();
    ctx.arc(sx, sy, 32, 0, Math.PI * 2);
    ctx.fill();
    // Stylized mountain silhouettes
    ctx.fillStyle = "#14111d";
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, 198);
    ctx.lineTo(95, 148);
    ctx.lineTo(180, 186);
    ctx.lineTo(290, 128);
    ctx.lineTo(395, 182);
    ctx.lineTo(512, 146);
    ctx.lineTo(512, h);
    ctx.closePath();
    ctx.fill();
    mats.cinemaTex.needsUpdate = true;
  }
  updateCinemaScreen(0);

  function frameOrbitForCurrentState() {
    if (camMode === "walk") return;
    if (activeFloor === 0) {
      orbit.targetTx = 0;
      orbit.targetTy = 34 + explodeAmount * 44;
      orbit.targetTz = 0;
      orbit.targetDist = explodeAmount > 0.1 ? 132 + explodeAmount * 56 : 112;
      orbit.targetPolar = explodeAmount > 0.1 ? 1.18 : 1.16;
    } else {
      const f = activeFloor;
      const spec = getFloorSpec(f);
      const flObj = floors[f - 1];
      const fy = getFloorElevation(f) + explodeAmount * (f - 1) * 5.2;
      orbit.targetTx = 0;
      orbit.targetTy = fy + 1.4;
      orbit.targetTz = 0.6;
      orbit.targetDist = flObj?.isCustom ? 40 : spec.isOutdoor ? 32 : 34;
      orbit.targetPolar = flObj?.isCustom ? 0.94 : spec.isOutdoor ? 0.96 : 1.02;
    }
  }

  function applyLightingPreset(mood) {
    const p = LIGHTING_PRESETS[mood] || LIGHTING_PRESETS.day;
    currentMood = mood;
    sky.mat.uniforms.uTopColor.value.set(p.skyTop);
    sky.mat.uniforms.uHorizonColor.value.set(p.skyHorizon);
    scene.fog.color.set(p.fogColor);
    scene.fog.density = p.fogDensity;
    sun.color.set(p.sunColor);
    sun.intensity = p.sunIntensity;
    sun.position.set(...p.sunPos);
    hemi.color.set(p.hemiSky);
    hemi.groundColor.set(p.hemiGround);
    hemi.intensity = p.hemiIntensity;
    rim.intensity = p.rimIntensity;
    renderer.toneMappingExposure = p.exposure;
    for (const gm of mats.glowMaterials) {
      gm.emissiveIntensity = p.glowIntensity;
    }
    const isVirtual = mood === "virtual";
    holoFloorGrid.visible = isVirtual;
    if (envWorld.clouds) {
      envWorld.clouds.forEach((c) => {
        c.visible = !isVirtual;
      });
    }
    for (const fl of floors) {
      if (fl.holoGroup) fl.holoGroup.visible = isVirtual;
    }
    syncFloorVisibility();
    callbacks.onLightingChange?.(currentMood);
  }

  function syncFloorVisibility() {
    for (const fl of floors) {
      const f = fl.floor;
      const isSelected = activeFloor === f;
      const isFull = activeFloor === 0;
      const hideAbove = camMode !== "walk" && !isFull && explodeAmount < 0.05 && f > activeFloor;

      fl.root.visible = !hideAbove;

      // In cutaway orbit view of a single floor, open its outer curtain walls & ceiling cap cleanly
      const cutawayOpen = camMode !== "walk" && isSelected;
      if (fl.shellFrontGroup) fl.shellFrontGroup.visible = !cutawayOpen;
      if (fl.shellSideGroup) fl.shellSideGroup.visible = !cutawayOpen;
      if (fl.roofCapGroup) fl.roofCapGroup.visible = !cutawayOpen;
      if (fl.customRoofCapGroup) fl.customRoofCapGroup.visible = !cutawayOpen;
      if (fl.frontFacadeGroup) fl.frontFacadeGroup.visible = !cutawayOpen;

      // Dynamic local interior fill light strictly on the visited floor
      fl.roomLight.visible =
        (camMode === "walk" && walk.floor === f) ||
        (camMode !== "walk" && isSelected) ||
        (currentMood === "virtual" && fl.isCustom);
    }

    elevatorCab.visible = false;
    localAvatar.root.visible = camMode === "walk";
  }

  function setActiveFloor(floorNum, { walkInto = false, fromElevator = false } = {}) {
    const clean = Math.max(0, Math.min(FLOOR_COUNT, Math.round(floorNum || 0)));
    if (clean > 0 && !isVisitableFloor(clean)) {
      callbacks.onToast?.(`Floor ${clean} is not open — visit Floors 1, 2, 13, or 14.`);
      return;
    }
    const prevFloor = camMode === "walk" ? walk.floor : activeFloor;
    activeFloor = clean;

    if (clean > 0 && clean !== prevFloor) {
      elevTargetY = getFloorElevation(clean);
      playSound("elevator");
    }

    if (camMode === "walk") {
      if (clean === 0) {
        // Switching to "Full Tower" exits walk view smoothly into exterior orbit
        camMode = "orbit";
        callbacks.onModeChange?.("orbit");
        frameOrbitForCurrentState();
      } else if (fromElevator && clean !== walk.floor) {
        // Smooth physical elevator transition between Floors 1, 2, 13, and 14
        ridingElevator = true;
        rideStartY = walk.y;
        rideDestFloor = clean;
        elevTargetY = getFloorElevation(clean);
      } else if (clean !== walk.floor) {
        // Instant visit via floor dock while in walk mode
        walk.floor = clean;
        walk.y = getFloorElevation(clean);
        const sp = floors[clean - 1]?.customSpawn || getFloorSpec(clean).spawn;
        walk.x = sp.x;
        walk.z = sp.z;
        walk.yaw = sp.yaw;
        elevCurrY = walk.y;
        elevTargetY = walk.y;
        ridingElevator = false;
      }
    } else if (walkInto && clean > 0) {
      enterWalkMode(clean);
      return;
    } else {
      frameOrbitForCurrentState();
    }

    syncFloorVisibility();
    callbacks.onFloorChange?.(clean, clean > 0 ? getFloorSpec(clean) : null);
  }

  function enterWalkMode(floorNum) {
    const candidate = floorNum || (activeFloor > 0 ? activeFloor : 1);
    const targetF = isVisitableFloor(candidate) ? candidate : 1;
    activeFloor = targetF;
    camMode = "walk";
    walk.floor = targetF;
    const sp = floors[targetF - 1]?.customSpawn || getFloorSpec(targetF).spawn;
    walk.x = sp.x;
    walk.z = sp.z;
    walk.y = getFloorElevation(targetF);
    walk.yaw = sp.yaw;
    walk.pitch = 0.02;
    elevCurrY = walk.y;
    elevTargetY = walk.y;
    ridingElevator = false;

    syncFloorVisibility();
    callbacks.onModeChange?.("walk");
    callbacks.onFloorChange?.(targetF, getFloorSpec(targetF));
  }

  function setMode(mode) {
    if (mode === "walk") {
      enterWalkMode(activeFloor > 0 ? activeFloor : 1);
    } else {
      camMode = "orbit";
      ridingElevator = false;
      document.exitPointerLock?.();
      frameOrbitForCurrentState();
      syncFloorVisibility();
      callbacks.onModeChange?.("orbit");
    }
  }

  function setExplodeAmount(val) {
    explodeAmount = Math.max(0, Math.min(1, Number(val) || 0));
    if (camMode === "walk" && explodeAmount > 0.02) {
      setMode("orbit");
    } else {
      frameOrbitForCurrentState();
      syncFloorVisibility();
    }
  }

  function resetCamera() {
    orbit.targetAzimuth = 0.56;
    if (camMode === "walk") {
      setMode("orbit");
    }
    setActiveFloor(0);
    setExplodeAmount(0);
  }

  // ── Collision Resolver for First-Person Walking ───────────────────────────
  function resolveWalkCollisions(floorNum, nx, nz) {
    const fl = floors[floorNum - 1];
    let x = nx;
    let z = nz;

    if (fl?.isCustom && fl.footprintPoly) {
      // Keep smoothly inside the custom polygonal floor plan
      if (!pointInPolyXZ(fl.footprintPoly, x, z)) {
        if (pointInPolyXZ(fl.footprintPoly, walk.x, z)) x = walk.x;
        else if (pointInPolyXZ(fl.footprintPoly, x, walk.z)) z = walk.z;
        else {
          x = walk.x;
          z = walk.z;
        }
      }
    } else {
      const fp = getFloorFootprint(floorNum);
      const maxX = fp.w * 0.5 - 0.85;
      const maxZ = fp.d * 0.5 - 0.85;
      x = Math.max(-maxX, Math.min(maxX, x));
      z = Math.max(-maxZ, Math.min(maxZ, z));
    }

    if (fl) {
      for (const box of fl.colliders) {
        const dx = x - box.x;
        const dz = z - box.z;
        const px = box.hw + PLAYER_RADIUS - Math.abs(dx);
        const pz = box.hd + PLAYER_RADIUS - Math.abs(dz);
        if (px > 0 && pz > 0) {
          if (px < pz) x += dx >= 0 ? px : -px;
          else z += dz >= 0 ? pz : -pz;
        }
      }
    }
    return [x, z];
  }

  function checkNearbyInteraction() {
    if (camMode !== "walk" || ridingElevator) return null;

    // 1. Check Elevator Door prompt (cycles strictly through VISITABLE_FLOORS: 1 -> 2 -> 13 -> 14 -> 1)
    const curFl = floors[walk.floor - 1];
    const ex = curFl?.elevatorPos ? curFl.elevatorPos.x : ELEVATOR_X;
    const ez = curFl?.elevatorPos ? curFl.elevatorPos.z : ELEVATOR_Z + 1.8;
    const dElev = Math.hypot(walk.x - ex, walk.z - ez);
    if (dElev < 2.8) {
      const idx = VISITABLE_FLOORS.indexOf(walk.floor);
      const nextF = VISITABLE_FLOORS[(idx + 1) % VISITABLE_FLOORS.length];
      return {
        kind: "elevator",
        keyHint: "E",
        label: nextF === 1 ? "Ride Lift to Lobby (F1)" : `Ride Lift to Floor ${nextF}`,
        destFloor: nextF,
      };
    }

    // 3. Check themed floor interactive prop
    for (const item of allInteractives) {
      if (item.floor !== walk.floor) continue;
      const dist = Math.hypot(walk.x - item.x, walk.z - item.z);
      if (dist < 2.65) {
        return {
          kind: "prop",
          keyHint: "E",
          label: item.label,
          message: item.message,
          soundKind: item.soundKind,
        };
      }
    }
    return null;
  }

  function triggerActiveInteraction() {
    const p = walk.activePrompt;
    if (!p) return;
    if (p.kind === "elevator") {
      setActiveFloor(p.destFloor, { fromElevator: true });
      callbacks.onToast?.(`Riding glass elevator to Floor ${p.destFloor} · ${getFloorSpec(p.destFloor).name}`);
    } else if (p.kind === "stair") {
      setActiveFloor(p.destFloor);
      playSound("page");
      callbacks.onToast?.(`Floor ${p.destFloor} · ${getFloorSpec(p.destFloor).name}`);
    } else if (p.kind === "prop") {
      playSound(p.soundKind || "chime");
      callbacks.onToast?.(p.message);
    }
  }

  // ── Input Handlers ────────────────────────────────────────────────────────
  function updatePointerNdc(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    pointerNdc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
  }

  function onPointerDown(e) {
    dragging = true;
    dragMoved = false;
    downX = e.clientX;
    downY = e.clientY;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture?.(e.pointerId);
  }

  function onPointerMove(e) {
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;

    if (dragging) {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 4) dragMoved = true;
      if (camMode === "walk") {
        walk.yaw -= dx * 0.0045;
        walk.pitch = Math.max(-0.62, Math.min(0.62, walk.pitch - dy * 0.004));
      } else {
        orbit.targetAzimuth -= dx * 0.0065;
        orbit.targetPolar = Math.max(0.28, Math.min(1.46, orbit.targetPolar - dy * 0.0055));
      }
      return;
    }

    // Hover floor preview in Full / Exploded view (throttled)
    if (camMode !== "walk" && (activeFloor === 0 || explodeAmount > 0.1)) {
      const now = performance.now();
      if (now - lastHoverCheckMs > 60) {
        lastHoverCheckMs = now;
        updatePointerNdc(e.clientX, e.clientY);
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObjects(pickTargets, false);
        const hitFloor = hits.length ? hits[0].object.userData.pickFloor : 0;
        if (hitFloor !== hoveredFloor) {
          hoveredFloor = hitFloor;
          const canVisit = hitFloor > 0 && isVisitableFloor(hitFloor);
          canvas.style.cursor = canVisit ? "pointer" : "grab";
          callbacks.onHoverFloor?.(
            hitFloor > 0
              ? {
                  ...getFloorSpec(hitFloor),
                  tagline: canVisit ? getFloorSpec(hitFloor).tagline : "Not open for visits",
                  locked: !canVisit,
                }
              : null,
            e.clientX,
            e.clientY,
          );
        } else if (hitFloor > 0) {
          const canVisit = isVisitableFloor(hitFloor);
          callbacks.onHoverFloor?.(
            {
              ...getFloorSpec(hitFloor),
              tagline: canVisit ? getFloorSpec(hitFloor).tagline : "Not open for visits",
              locked: !canVisit,
            },
            e.clientX,
            e.clientY,
          );
        }
      }
    } else if (hoveredFloor !== 0) {
      hoveredFloor = 0;
      canvas.style.cursor = "grab";
      callbacks.onHoverFloor?.(null, 0, 0);
    }
  }

  function onPointerUp(e) {
    canvas.releasePointerCapture?.(e.pointerId);
    const wasClick = dragging && !dragMoved;
    dragging = false;
    if (wasClick && camMode !== "walk") {
      updatePointerNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(pickTargets, false);
      if (hits.length > 0) {
        const picked = hits[0].object.userData.pickFloor;
        if (picked >= 1 && picked <= FLOOR_COUNT) {
          if (!isVisitableFloor(picked)) {
            callbacks.onToast?.(`Floor ${picked} is not open — visit Floors 1, 2, 13, or 14.`);
          } else if (picked !== activeFloor) {
            setActiveFloor(picked);
            callbacks.onToast?.(`Floor ${picked} · ${getFloorSpec(picked).name}`);
          } else {
            callbacks.onToast?.(`Floor ${picked} · ${getFloorSpec(picked).tagline}`);
          }
        }
      }
    }
  }

  function onWheel(e) {
    if (camMode === "walk") return;
    e.preventDefault();
    const minDist = activeFloor === 0 ? 44 : 14;
    const maxDist = activeFloor === 0 ? 220 : 78;
    orbit.targetDist = Math.max(minDist, Math.min(maxDist, orbit.targetDist + e.deltaY * 0.065));
  }

  function onKeyDown(e) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const k = e.key.toLowerCase();
    keys.add(k);
    if (k === "e" && camMode === "walk" && walk.activePrompt) {
      e.preventDefault();
      triggerActiveInteraction();
    } else if (k === "escape" && camMode === "walk") {
      e.preventDefault();
      setMode("orbit");
    } else if (k === "arrowup" && camMode !== "walk" && activeFloor > 0) {
      const idx = VISITABLE_FLOORS.indexOf(activeFloor);
      if (idx >= 0 && idx < VISITABLE_FLOORS.length - 1) {
        setActiveFloor(VISITABLE_FLOORS[idx + 1]);
      }
    } else if (k === "arrowdown" && camMode !== "walk" && activeFloor > 0) {
      const idx = VISITABLE_FLOORS.indexOf(activeFloor);
      if (idx > 0) {
        setActiveFloor(VISITABLE_FLOORS[idx - 1]);
      }
    }
  }

  function onKeyUp(e) {
    keys.delete(e.key.toLowerCase());
  }

  function onResize() {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  canvas.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("resize", onResize);

  // Initial state: Full dramatic exterior view of all 17 stories!
  frameOrbitForCurrentState();
  orbit.azimuth = orbit.targetAzimuth;
  orbit.polar = orbit.targetPolar;
  orbit.dist = orbit.targetDist;
  orbit.tx = orbit.targetTx;
  orbit.ty = orbit.targetTy;
  orbit.tz = orbit.targetTz;
  syncFloorVisibility();

  // Pre-warm shaders on GPU
  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  // ── Frame Loop (GPU rAF / Software-WebGL afterDraw Pacing) ───────────────
  let frameId = 0;
  let lastTimeMs = performance.now();
  const elapsedStart = lastTimeMs;

  function afterDraw(cb) {
    const gl = renderer.getContext();
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function tick() {
    if (disposed) return;
    const nowMs = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastTimeMs) * 0.001));
    lastTimeMs = nowMs;
    const t = (nowMs - elapsedStart) * 0.001;

    // 1. Animate explode separation & floor positions
    explodeCurr = THREE.MathUtils.damp(explodeCurr, explodeAmount, 5.2, dt);
    for (const fl of floors) {
      const f = fl.floor;
      const targetY = fl.baseY + explodeCurr * (f - 1) * 5.2;
      fl.currentY = THREE.MathUtils.damp(fl.currentY, targetY, 6.5, dt);
      fl.root.position.y = fl.currentY;

      // Elevator sliding doors open smoothly when cab stops at this floor
      if (fl.doorLeft && fl.doorRight) {
        const atThisFloor = Math.abs(elevCurrY - fl.baseY) < 0.35;
        fl.doorOpenTarget = atThisFloor && (activeFloor === f || (camMode === "walk" && walk.floor === f)) ? 1 : 0;
        fl.doorOpenCurr = THREE.MathUtils.damp(fl.doorOpenCurr, fl.doorOpenTarget, 6.0, dt);
        fl.doorLeft.position.x = -0.6 - fl.doorOpenCurr * 0.72;
        fl.doorRight.position.x = 0.6 + fl.doorOpenCurr * 0.72;
      }
    }

    // 2. Animate glass elevator cab
    if (activeFloor === 0 && !ridingElevator) {
      // Gentle scenic patrol in Full Tower view so elevator visibly glides across stories!
      elevTargetY = PODIUM_Y + (0.5 + 0.5 * Math.sin(t * 0.24)) * ((FLOOR_COUNT - 1) * FLOOR_HEIGHT);
      elevCurrY = THREE.MathUtils.damp(elevCurrY, elevTargetY, 2.2, dt);
    } else if (ridingElevator) {
      const destY = getFloorElevation(rideDestFloor);
      elevCurrY = THREE.MathUtils.damp(elevCurrY, destY, 2.8, dt);
      walk.y = elevCurrY;
      if (Math.abs(elevCurrY - destY) < 0.08) {
        elevCurrY = destY;
        walk.y = destY;
        walk.floor = rideDestFloor;
        ridingElevator = false;
        playSound("bell");
        const destFl = floors[rideDestFloor - 1];
        if (destFl?.customSpawn) {
          walk.x = destFl.customSpawn.x;
          walk.z = destFl.customSpawn.z;
          walk.yaw = destFl.customSpawn.yaw;
        } else {
          walk.z = ELEVATOR_Z + 2.3;
        }
        syncFloorVisibility();
      }
    } else {
      const floorElev = getFloorElevation(activeFloor) + explodeCurr * (activeFloor - 1) * 5.2;
      elevTargetY = floorElev;
      elevCurrY = THREE.MathUtils.damp(elevCurrY, elevTargetY, 4.2, dt);
    }
    elevatorCab.position.y = elevCurrY;

    // 3. Ambient floor animations (NPC subtle breathing, koi swim, fire flicker, dome turn, clouds, cinema)
    for (const npc of animHandles.npcs) {
      npc.rotation.y = npc.userData.baseRotY + Math.sin(t * 0.6 + npc.userData.phase) * 0.14;
    }
    for (const koi of animHandles.koi) {
      const p = koi.userData.phase + t * 0.55;
      const r = koi.userData.orbitR;
      const cx = koi.userData.pondCenter.x;
      const cz = koi.userData.pondCenter.z;
      koi.position.x = cx + Math.cos(p) * r;
      koi.position.z = cz + Math.sin(p) * r * 0.62;
      koi.rotation.y = -p;
    }
    for (const flm of animHandles.flames) {
      flm.scale.y = 0.86 + Math.sin(t * 9.0) * 0.16;
      flm.rotation.y = t * 1.4;
    }
    for (const ch of animHandles.chandeliers) {
      ch.rotation.y = t * 0.12;
    }
    for (const sc of animHandles.sculptures) {
      sc.rotation.y = t * 0.38;
    }
    for (const bc of animHandles.beacons) {
      bc.scale.setScalar(0.92 + 0.14 * Math.sin(t * 2.6));
    }
    if (animHandles.observatoryDome) {
      animHandles.observatoryDome.rotation.y = Math.sin(t * 0.18) * 0.55;
    }
    for (const cg of envWorld.clouds) {
      cg.position.x += cg.userData.driftSpeed * dt;
      if (cg.position.x > 165) cg.position.x = -165;
    }
    if (nowMs - lastCinemaDrawMs > 180 && (activeFloor === 12 || activeFloor === 0 || explodeCurr > 0.1)) {
      lastCinemaDrawMs = nowMs;
      updateCinemaScreen(t);
    }

    // 4. Update Camera (First-Person Walk vs Smooth Orbit/Cutaway)
    if (camMode === "walk") {
      if (!ridingElevator) {
        let fwd = walk.joyFwd;
        let right = walk.joyRight;
        if (keys.has("w") || keys.has("arrowup")) fwd += 1;
        if (keys.has("s") || keys.has("arrowdown")) fwd -= 1;
        if (keys.has("d") || keys.has("arrowright")) right += 1;
        if (keys.has("a") || keys.has("arrowleft")) right -= 1;

        const len = Math.hypot(fwd, right);
        if (len > 0.01) {
          fwd /= Math.max(1, len);
          right /= Math.max(1, len);
          const speed = keys.has("shift") ? 7.6 : 5.1;
          const sinY = Math.sin(walk.yaw);
          const cosY = Math.cos(walk.yaw);
          const nx = walk.x + (-sinY * fwd + cosY * right) * speed * dt;
          const nz = walk.z + (-cosY * fwd - sinY * right) * speed * dt;
          const [rx, rz] = resolveWalkCollisions(walk.floor, nx, nz);
          walk.x = rx;
          walk.z = rz;
          walk.bobPhase += dt * (keys.has("shift") ? 11.5 : 8.2);
        }
      }

      const bob = Math.sin(walk.bobPhase) * 0.032;
      camera.position.set(walk.x, walk.y + EYE_HEIGHT + bob, walk.z);
      camera.rotation.order = "YXZ";
      camera.rotation.set(walk.pitch, walk.yaw, 0);

      localAvatar.root.position.set(walk.x, walk.y, walk.z);
      localAvatar.applyPose?.({
        dt,
        t,
        yaw: walk.yaw,
        pitch: walk.pitch,
        speed: ridingElevator ? 0 : (Math.hypot(walk.joyFwd, walk.joyRight) > 0.1 || keys.has("w") || keys.has("s") || keys.has("a") || keys.has("d") || keys.has("arrowup") || keys.has("arrowdown") || keys.has("arrowleft") || keys.has("arrowright") ? (keys.has("shift") ? 7.6 : 5.1) : 0),
        isFirstPerson: true,
      });

      const prompt = checkNearbyInteraction();
      const changed =
        (prompt?.label || "") !== (walk.activePrompt?.label || "") ||
        Boolean(prompt) !== Boolean(walk.activePrompt);
      walk.activePrompt = prompt;
      if (changed) {
        callbacks.onInteractionPromptChange?.(prompt);
      }
    } else {
      if (walk.activePrompt) {
        walk.activePrompt = null;
        callbacks.onInteractionPromptChange?.(null);
      }
      orbit.azimuth = THREE.MathUtils.damp(orbit.azimuth, orbit.targetAzimuth, 7.5, dt);
      orbit.polar = THREE.MathUtils.damp(orbit.polar, orbit.targetPolar, 7.5, dt);
      orbit.dist = THREE.MathUtils.damp(orbit.dist, orbit.targetDist, 6.2, dt);
      orbit.tx = THREE.MathUtils.damp(orbit.tx, orbit.targetTx, 6.2, dt);
      orbit.ty = THREE.MathUtils.damp(orbit.ty, orbit.targetTy, 6.2, dt);
      orbit.tz = THREE.MathUtils.damp(orbit.tz, orbit.targetTz, 6.2, dt);

      const sinP = Math.sin(orbit.polar);
      camera.position.set(
        orbit.tx + orbit.dist * sinP * Math.sin(orbit.azimuth),
        Math.max(1.2, orbit.ty + orbit.dist * Math.cos(orbit.polar)),
        orbit.tz + orbit.dist * sinP * Math.cos(orbit.azimuth),
      );
      camera.lookAt(orbit.tx, orbit.ty, orbit.tz);
    }

    // 5. Update remote multiplayer peers
    remotePlayers.step(dt, t, { isFirstPerson: camMode === "walk" });

    // 6. Render frame
    renderer.render(scene, camera);

    if (isSoftwareGl) afterDraw(tick);
    else frameId = requestAnimationFrame(tick);
  }

  frameId = requestAnimationFrame(tick);

  return {
    setActiveFloor,
    getActiveFloor: () => activeFloor,
    getFloors: () => FLOOR_SPECS,
    setMode,
    getMode: () => camMode,
    isFirstPerson: () => camMode === "walk",
    setExplodeAmount,
    setLightingMood: applyLightingPreset,
    getLightingMood: () => currentMood,
    resetCamera,
    triggerActiveInteraction,
    setJoystickInput(r, f) {
      walk.joyRight = Number(r) || 0;
      walk.joyFwd = Number(f) || 0;
    },
    setLocalAppearance(app) {
      localAppearance = sanitizeAppearance(app);
      localAvatar.setAppearance?.(localAppearance);
    },
    getLocalAppearance: () => localAppearance,
    getLocalMultiplayerPose() {
      return {
        x: walk.x,
        y: walk.y,
        z: walk.z,
        yaw: walk.yaw,
        mode: camMode === "walk" ? "walk" : "orbit",
        interiorId: activeFloor > 0 ? `floor_${activeFloor}` : null,
      };
    },
    syncMultiplayerWelcome(players) {
      remotePlayers.clear();
      if (Array.isArray(players)) {
        players.forEach((p) => remotePlayers.upsertPeer(p));
      }
    },
    upsertRemotePlayer(p) {
      remotePlayers.upsertPeer(p);
    },
    updateRemotePlayerPose(msg) {
      remotePlayers.updatePeerPose(msg);
    },
    updateRemotePlayerProfile(msg) {
      remotePlayers.updatePeerProfile(msg);
    },
    triggerRemotePlayerEmote(msg) {
      remotePlayers.triggerPeerEmote(msg);
    },
    removeRemotePlayer(id) {
      remotePlayers.removePeer(id);
    },
    triggerLocalWave() {
      // Optional local wave gesture
    },
    releaseWalkPointerLock() {
      document.exitPointerLock?.();
    },
    getCameraState() {
      return {
        mode: camMode,
        activeFloor,
        explodeAmount,
        azimuth: orbit.azimuth,
        polar: orbit.polar,
        dist: orbit.dist,
      };
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      canvas.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("resize", onResize);
      envWorld.disposables.forEach((d) => d.dispose?.());
      cpMats.dispose();
      mats.dispose();
      envTex.dispose();
      renderer.dispose();
    },
  };
}
