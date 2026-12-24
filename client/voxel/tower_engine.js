// 17-Story Interactive Voxel Tower Engine (Three.js) — Central Park Tower Exterior
// Supports Orbit / Full Exterior / Floor Cutaway / Exploded Stack / First-Person Walk / Glass Elevator.

import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  DANCE_SECONDS,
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
  TOWER_ARCH,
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
import { createLedScreen, createTowerLogoMats } from "./tower_signage.js";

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

  // Front grand staircase aligned cleanly with the angled South entrance facade & Lobby Main Entrance
  const frontInfo = getTowerFrontInfo();
  const frontSteps = new THREE.Group();
  frontSteps.position.set(frontInfo.midX, 0, frontInfo.midZ);
  frontSteps.rotation.y = frontInfo.rotY;
  const step1 = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.16, 2.2), mats.concreteSlab);
  step1.position.set(-1.6, 0.2, 1.55);
  step1.receiveShadow = true;
  frontSteps.add(step1);
  const step2 = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.28, 1.4), mats.travertine);
  step2.position.set(0 - 1.6, 0.28, 0.8);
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

  // 6. East Floors 3–5 billboard: new-year-user хотын tower-ийн дэлгэцтэй ижил контент (гөлгөр үсгээр)
  const ledScreen = createLedScreen(maxAniso);
  disposables.push(ledScreen);
  const eastBillboardMat = ledScreen.material;

  // Арын зүүн далавч дээрх компаниудын лого (new-year-user хотын tower-ийн логонууд)
  const towerLogos = createTowerLogoMats(maxAniso);
  disposables.push(towerLogos);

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
    eastBillboardMat,
    towerLogos,
    updateLedScreen: () => ledScreen.update(),
    crownSignMat,
    segafredoFasciaMat,
    segafredoMenuMat,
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

// ─── 17-Story Central Park Tower Exterior Shell (Exact 8-Vertex Floor-14 Architectural Footprint) ──
function buildUniformOuterShell(floorNum, mats, cpMats, root, shellFrontGroup, shellSideGroup, shellBackGroup, roofCapGroup) {
  const A = TOWER_ARCH;
  const wallH = FLOOR_HEIGHT - SLAB_THICKNESS;
  const isPodium = floorNum >= 2 && floorNum <= 6;
  const isUpper = floorNum >= 7;

  // Exact 8-vertex architectural geometry from the 14th-floor CAD reference
  const front = getTowerFrontInfo();
  const fw = front.len; // Main South angled panoramic facade (-8.59, 5.47) -> (+15.35, 14.83)
  const wing = front.swWing; // SW angled wing (-15.35, 0.52) -> (-8.59, 3.09)
  const swLen = wing.len;
  const swStepLen = A.swStepZMain - A.swStepZWing; // 2.38 m glass step-in at x = -8.59
  const swStepMidZ = (A.swStepZMain + A.swStepZWing) * 0.5;
  const eastGlassLen = A.zSE - A.neZ; // 20.82 m East curtain wall (z = -5.99..+14.83)
  const eastGlassMidZ = (A.zSE + A.neZ) * 0.5;
  const neStairLen = A.neZ - A.zN; // 8.81 m NE staircase solid ACP east face (x = +13.55)
  const neStairMidZ = (A.neZ + A.zN) * 0.5;
  const neReturnLen = A.xE - A.neX; // 1.80 m NE step-out return (z = -5.99)
  const neReturnMidX = (A.xE + A.neX) * 0.5;
  const northLen = A.neX - A.xW; // 28.90 m North back core wall (z = -14.80)
  const northMidX = (A.neX + A.xW) * 0.5;
  const westLen = A.swWingZW - A.zN; // 15.32 m West exterior wall (x = -15.35)
  const westMidZ = (A.swWingZW + A.zN) * 0.5;

  const southWrap = new THREE.Group();
  southWrap.position.set(front.midX, 0, front.midZ);
  southWrap.rotation.y = front.rotY;
  shellFrontGroup.add(southWrap);

  const swWingWrap = new THREE.Group();
  swWingWrap.position.set(wing.midX, 0, wing.midZ);
  swWingWrap.rotation.y = wing.rotY;
  shellFrontGroup.add(swWingWrap);

  // Structural floor slab on every story (exact 8-vertex polygon; recessed 3cm on custom floors to prevent Z-fighting)
  const slabDrop = isCustomFloor(floorNum) ? 0.03 : 0;
  const slabMesh = new THREE.Mesh(
    makeAngledPrismGeo(SLAB_THICKNESS, 0),
    mats.concreteSlab,
  );
  slabMesh.position.set(0, -SLAB_THICKNESS * 0.5 - slabDrop, 0);
  slabMesh.castShadow = true;
  slabMesh.receiveShadow = true;
  root.add(slabMesh);

  // Subtle metallic slab edge reveal trim following the exact 8-vertex perimeter
  const slabEdge = new THREE.Mesh(
    makeAngledPrismGeo(0.1, 0.07),
    isPodium ? cpMats.acpFlatMat : cpMats.darkMetalMat,
  );
  slabEdge.position.set(0, -0.14, 0);
  root.add(slabEdge);

  // ── Signature Full-Height Rear-East White-Silver ACP Core Wing Wall (aligned flush with NE Staircase at x = +13.55) ──
  const wingW = 0.95;
  const wingD = 4.6;
  const wingX = A.neX - wingW * 0.5 + 0.12;
  const wingZ = A.zN - wingD * 0.5 + 0.08;
  const wingBlock = new THREE.Mesh(
    new THREE.BoxGeometry(wingW, FLOOR_HEIGHT + 0.02, wingD),
    cpMats.acpWingMat,
  );
  wingBlock.position.set(wingX, FLOOR_HEIGHT * 0.5 - SLAB_THICKNESS, wingZ);
  wingBlock.castShadow = true;
  wingBlock.receiveShadow = true;
  shellSideGroup.add(wingBlock);

  // Компанийн лого: 17–13 давхарт тус бүр нэг, өргөн цагаан шатны хана (+x) дээр
  const towerLogo = cpMats.towerLogos.forFloor(floorNum);
  if (towerLogo) {
    const logoMesh = new THREE.Mesh(new THREE.PlaneGeometry(towerLogo.width, towerLogo.height), towerLogo.material);
    logoMesh.position.set(A.neX + 0.12, wallH * 0.5, neStairMidZ);
    logoMesh.rotation.y = Math.PI * 0.5;
    shellSideGroup.add(logoMesh);
  }

  // ── FLOOR 1: Ground Retail Storefront (Main Lobby Entrance + Smart Store + SW Segafredo Café) ──
  if (floorNum === 1) {
    const fZ = -0.06;
    // 1. Main Angled South Reflective Storefront Glass (-8.59, 5.47) -> (+15.35, 14.83)
    const fGlass = new THREE.Mesh(new THREE.PlaneGeometry(fw - 0.24, wallH - 0.04), cpMats.glassLobbyMat);
    fGlass.position.set(0, wallH * 0.5, fZ);
    southWrap.add(fGlass);
    for (const mx of [-fw * 0.5 + 0.14, -9.6, -6.2, -4.4, 1.2, 4.6, 8.4, fw * 0.5 - 0.14]) {
      const mull = new THREE.Mesh(new THREE.BoxGeometry(0.11, wallH, 0.16), cpMats.darkMetalMat);
      mull.position.set(mx, wallH * 0.5, fZ + 0.03);
      southWrap.add(mull);
    }
    const sTopBeam = new THREE.Mesh(new THREE.BoxGeometry(fw + 0.08, 0.14, 0.2), cpMats.darkMetalMat);
    sTopBeam.position.set(0, wallH - 0.07, fZ + 0.04);
    southWrap.add(sTopBeam);
    const sBotSill = new THREE.Mesh(new THREE.BoxGeometry(fw + 0.08, 0.12, 0.22), cpMats.darkMetalMat);
    sBotSill.position.set(0, 0.06, fZ + 0.04);
    southWrap.add(sBotSill);

    // Main Lobby Entrance Doors + Glass Transom Canopy (aligned cleanly to Floor 1 interior Main Entrance!)
    const lobX = -1.6;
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

    // 2. SW Glass Step-In Return (x = -8.59, z = 3.09..5.47)
    const stepGlass = new THREE.Mesh(new THREE.PlaneGeometry(swStepLen, wallH - 0.04), cpMats.glassLobbyMat);
    stepGlass.position.set(A.swStepX - 0.04, wallH * 0.5, swStepMidZ);
    stepGlass.rotation.y = -Math.PI * 0.5;
    shellFrontGroup.add(stepGlass);
    const stepTop = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, swStepLen + 0.1), cpMats.darkMetalMat);
    stepTop.position.set(A.swStepX - 0.04, wallH - 0.07, swStepMidZ);
    shellFrontGroup.add(stepTop);

    // 3. SW Angled Wing — Segafredo Café Exterior Storefront (aligned flush with Floor 1 interior Segafredo!)
    const sfW = swLen - 0.08;
    const sfGlass = new THREE.Mesh(new THREE.PlaneGeometry(sfW, wallH - 0.04), cpMats.glassLobbyMat);
    sfGlass.position.set(0, wallH * 0.5, -0.04);
    swWingWrap.add(sfGlass);
    const sfFascia = new THREE.Mesh(new THREE.BoxGeometry(sfW, 0.96, 0.68), cpMats.darkMetalMat);
    sfFascia.position.set(0, 3.34, 0.28);
    sfFascia.castShadow = true;
    swWingWrap.add(sfFascia);
    const sfSign = new THREE.Mesh(new THREE.PlaneGeometry(sfW - 0.14, 0.90), cpMats.segafredoFasciaMat);
    sfSign.position.set(0, 3.34, 0.63);
    swWingWrap.add(sfSign);
    const sfCanopy = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.14, 1.12), cpMats.segafredoRedMat);
    sfCanopy.position.set(0, 2.52, 0.58);
    sfCanopy.rotation.x = 0.26;
    sfCanopy.castShadow = true;
    swWingWrap.add(sfCanopy);
    for (const px of [-sfW * 0.5 + 0.28, sfW * 0.5 - 0.28]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(0.54, 2.86, 0.36), cpMats.darkMetalMat);
      pier.position.set(px, 1.43, 0.10);
      swWingWrap.add(pier);
    }
    for (const mx of [-2.15, 2.15]) {
      const menuFrame = new THREE.Mesh(new THREE.BoxGeometry(0.76, 1.92, 0.10), cpMats.darkMetalMat);
      menuFrame.position.set(mx, 0.96, 0.20);
      swWingWrap.add(menuFrame);
      const menuFace = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 1.84), cpMats.segafredoMenuMat);
      menuFace.position.set(mx, 0.96, 0.26);
      swWingWrap.add(menuFace);
    }

    // 4. East (+X) Ground-Floor Storefront Glass (z = -5.99..+14.83) + NE Setback Core
    const eX = A.xE - 0.06;
    const eGlass = new THREE.Mesh(new THREE.PlaneGeometry(eastGlassLen - 0.16, wallH - 0.04), cpMats.glassLobbyMat);
    eGlass.position.set(eX, wallH * 0.5, eastGlassMidZ);
    eGlass.rotation.y = Math.PI * 0.5;
    shellSideGroup.add(eGlass);
    for (let mz = A.neZ + 0.15; mz <= A.zSE - 0.1; mz += 3.4) {
      const em = new THREE.Mesh(new THREE.BoxGeometry(0.16, wallH, 0.11), cpMats.darkMetalMat);
      em.position.set(eX + 0.03, wallH * 0.5, mz);
      shellSideGroup.add(em);
    }
    const eTopBeam = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, eastGlassLen + 0.08), cpMats.darkMetalMat);
    eTopBeam.position.set(eX + 0.04, wallH - 0.07, eastGlassMidZ);
    shellSideGroup.add(eTopBeam);
    const eCanopy = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.14, 5.0), cpMats.darkMetalMat);
    eCanopy.position.set(A.xE + 0.5, 2.9, 4.4);
    shellSideGroup.add(eCanopy);
    // NE setback glass return + solid ACP staircase wall
    const neRetGlass = new THREE.Mesh(new THREE.PlaneGeometry(neReturnLen, wallH - 0.04), cpMats.glassLobbyMat);
    neRetGlass.position.set(neReturnMidX, wallH * 0.5, A.neZ - 0.04);
    neRetGlass.rotation.y = Math.PI;
    shellSideGroup.add(neRetGlass);
    const neStairWall = new THREE.Mesh(new THREE.BoxGeometry(0.22, wallH, neStairLen), cpMats.acpWingMat);
    neStairWall.position.set(A.neX + 0.04, wallH * 0.5, neStairMidZ);
    shellSideGroup.add(neStairWall);

    // 5. West (-X) Ground-Floor Wall (aligned to Floor 14 West window opening z = -12.14..-8.29)
    const wX = A.xW + 0.06;
    const nwSolidLen = A.westWinZ0 - A.zN;
    const winBayLen = A.westWinZ1 - A.westWinZ0;
    const swSolidLen = A.swWingZW - A.westWinZ1;
    const wNW = new THREE.Mesh(new THREE.BoxGeometry(0.18, wallH, nwSolidLen), cpMats.acpWingMat);
    wNW.position.set(wX - 0.06, wallH * 0.5, A.zN + nwSolidLen * 0.5);
    shellSideGroup.add(wNW);
    const wWin = new THREE.Mesh(new THREE.PlaneGeometry(winBayLen, wallH - 0.04), cpMats.glassLobbyMat);
    wWin.position.set(wX - 0.02, wallH * 0.5, (A.westWinZ0 + A.westWinZ1) * 0.5);
    wWin.rotation.y = -Math.PI * 0.5;
    shellSideGroup.add(wWin);
    const wSW = new THREE.Mesh(new THREE.BoxGeometry(0.18, wallH, swSolidLen), cpMats.acpWingMat);
    wSW.position.set(wX - 0.06, wallH * 0.5, A.westWinZ1 + swSolidLen * 0.5);
    shellSideGroup.add(wSW);
    const wTopBeam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, westLen + 0.08), cpMats.darkMetalMat);
    wTopBeam.position.set(wX - 0.06, wallH - 0.07, westMidZ);
    shellSideGroup.add(wTopBeam);

    // 6. North (-Z) Solid Core Wall (x = -15.35..+13.55)
    const nCore1 = new THREE.Mesh(new THREE.BoxGeometry(northLen, wallH, 0.22), cpMats.acpMat);
    nCore1.position.set(northMidX, wallH * 0.5, A.zN - 0.04);
    shellBackGroup.add(nCore1);
  }

  // ── FLOORS 2–6: Seamless White/Silver ACP Composite Cladding Podium (Exact 8-Vertex Wrap) ──
  if (isPodium) {
    const isFloor2 = floorNum === 2;
    const thick = isFloor2 ? 0.0 : 0.14;
    const zOut = isFloor2 ? 0.06 : 0.0;
    const xOut = A.xE + (isFloor2 ? 0.06 : 0.0);

    // 1. Main Angled South (+Z) ACP podium face
    const sAcp = isFloor2
      ? new THREE.Mesh(new THREE.PlaneGeometry(fw + 0.12, FLOOR_HEIGHT), cpMats.acpMat)
      : new THREE.Mesh(new THREE.BoxGeometry(fw + 0.12, FLOOR_HEIGHT, thick), cpMats.acpMat);
    sAcp.position.set(0, wallH * 0.5 - SLAB_THICKNESS * 0.5, zOut);
    sAcp.castShadow = !isFloor2;
    sAcp.receiveShadow = true;
    southWrap.add(sAcp);

    // 2. SW Step-In Return ACP face (x = -8.59, z = 3.09..5.47)
    const stepAcp = isFloor2
      ? new THREE.Mesh(new THREE.PlaneGeometry(swStepLen + 0.12, FLOOR_HEIGHT), cpMats.acpMat)
      : new THREE.Mesh(new THREE.BoxGeometry(thick, FLOOR_HEIGHT, swStepLen + 0.12), cpMats.acpMat);
    if (isFloor2) stepAcp.rotation.y = -Math.PI * 0.5;
    stepAcp.position.set(A.swStepX - (isFloor2 ? 0.06 : 0.0), wallH * 0.5 - SLAB_THICKNESS * 0.5, swStepMidZ);
    shellFrontGroup.add(stepAcp);

    // 3. SW Angled Wing ACP face (-15.35, 0.52) -> (-8.59, 3.09)
    const swAcp = isFloor2
      ? new THREE.Mesh(new THREE.PlaneGeometry(swLen + 0.12, FLOOR_HEIGHT), cpMats.acpMat)
      : new THREE.Mesh(new THREE.BoxGeometry(swLen + 0.12, FLOOR_HEIGHT, thick), cpMats.acpMat);
    swAcp.position.set(0, wallH * 0.5 - SLAB_THICKNESS * 0.5, zOut);
    swAcp.castShadow = !isFloor2;
    swAcp.receiveShadow = true;
    swWingWrap.add(swAcp);

    // 4. East (+X) ACP podium face (z = -5.99..+14.83)
    const eAcp = isFloor2
      ? new THREE.Mesh(new THREE.PlaneGeometry(eastGlassLen + 0.12, FLOOR_HEIGHT), cpMats.acpMat)
      : new THREE.Mesh(new THREE.BoxGeometry(thick, FLOOR_HEIGHT, eastGlassLen + 0.12), cpMats.acpMat);
    if (isFloor2) eAcp.rotation.y = Math.PI * 0.5;
    eAcp.position.set(xOut, wallH * 0.5 - SLAB_THICKNESS * 0.5, eastGlassMidZ);
    eAcp.castShadow = !isFloor2;
    eAcp.receiveShadow = true;
    shellSideGroup.add(eAcp);

    // 5. NE Setback Return + NE Staircase East ACP wall
    const neRetAcp = isFloor2
      ? new THREE.Mesh(new THREE.PlaneGeometry(neReturnLen + 0.12, FLOOR_HEIGHT), cpMats.acpMat)
      : new THREE.Mesh(new THREE.BoxGeometry(neReturnLen + 0.12, FLOOR_HEIGHT, thick), cpMats.acpMat);
    if (isFloor2) neRetAcp.rotation.y = Math.PI;
    neRetAcp.position.set(neReturnMidX, wallH * 0.5 - SLAB_THICKNESS * 0.5, A.neZ - (isFloor2 ? 0.06 : 0.0));
    shellSideGroup.add(neRetAcp);

    const neStairAcp = isFloor2
      ? new THREE.Mesh(new THREE.PlaneGeometry(neStairLen + 0.12, FLOOR_HEIGHT), cpMats.acpWingMat)
      : new THREE.Mesh(new THREE.BoxGeometry(thick, FLOOR_HEIGHT, neStairLen + 0.12), cpMats.acpWingMat);
    if (isFloor2) neStairAcp.rotation.y = Math.PI * 0.5;
    neStairAcp.position.set(A.neX + (isFloor2 ? 0.06 : 0.0), wallH * 0.5 - SLAB_THICKNESS * 0.5, neStairMidZ);
    shellSideGroup.add(neStairAcp);

    // 6. West (-X) ACP podium face (z = -14.80..+0.52)
    const wAcp = isFloor2
      ? new THREE.Mesh(new THREE.PlaneGeometry(westLen + 0.12, FLOOR_HEIGHT), cpMats.acpMat)
      : new THREE.Mesh(new THREE.BoxGeometry(thick, FLOOR_HEIGHT, westLen + 0.12), cpMats.acpMat);
    if (isFloor2) wAcp.rotation.y = -Math.PI * 0.5;
    wAcp.position.set(A.xW - (isFloor2 ? 0.06 : 0.0), wallH * 0.5 - SLAB_THICKNESS * 0.5, westMidZ);
    shellSideGroup.add(wAcp);

    // 7. North (-Z) ACP podium face (x = -15.35..+13.55)
    const nAcp = isFloor2
      ? new THREE.Mesh(new THREE.PlaneGeometry(northLen + 0.12, FLOOR_HEIGHT), cpMats.acpMat)
      : new THREE.Mesh(new THREE.BoxGeometry(northLen + 0.12, FLOOR_HEIGHT, thick), cpMats.acpMat);
    if (isFloor2) nAcp.rotation.y = Math.PI;
    nAcp.position.set(northMidX, wallH * 0.5 - SLAB_THICKNESS * 0.5, A.zN - (isFloor2 ? 0.06 : 0.0));
    shellBackGroup.add(nAcp);

    // Subtle horizontal panel seam trim line following the exact 8-vertex podium perimeter
    const seamBand = new THREE.Mesh(makeAngledPrismGeo(0.06, 0.09), cpMats.darkMetalMat);
    seamBand.position.set(0, wallH - 0.02, 0);
    shellSideGroup.add(seamBand);

    // Narrow recessed strip window accents aligned to interior North/West window bays on closed podium floors (3–6)
    if (!isFloor2) {
      for (const wx of [-11.5, -4.5, 2.2]) {
        const nw = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.35), cpMats.ribbonWinMat);
        nw.position.set(wx, wallH * 0.52, A.zN - 0.09);
        nw.rotation.y = Math.PI;
        shellBackGroup.add(nw);
      }
      const ww = new THREE.Mesh(new THREE.PlaneGeometry(3.85, 1.45), cpMats.ribbonWinMat);
      ww.position.set(A.xW - 0.09, wallH * 0.52, (A.westWinZ0 + A.westWinZ1) * 0.5);
      ww.rotation.y = -Math.PI * 0.5;
      shellSideGroup.add(ww);
    }

    // Mounted ONCE on Floor 4 so Floor 2 cutaway stays 100% clean
    if (floorNum === 4) {
      // East (+X) centered glowing landscape LED digital billboard (aligned cleanly to East curtain wall span)
      const bbW = 15.6;
      const bbH = FLOOR_HEIGHT * 2.25;
      const bbBezel = new THREE.Mesh(new THREE.BoxGeometry(0.46, bbH + 0.58, bbW + 0.58), cpMats.darkMetalMat);
      bbBezel.position.set(A.xE + 0.24, wallH * 0.5 - 0.1, eastGlassMidZ);
      bbBezel.castShadow = true;
      shellSideGroup.add(bbBezel);
      const bbScreen = new THREE.Mesh(new THREE.PlaneGeometry(bbW, bbH), cpMats.eastBillboardMat);
      bbScreen.position.set(A.xE + 0.48, wallH * 0.5 - 0.1, eastGlassMidZ);
      bbScreen.rotation.y = Math.PI * 0.5;
      shellSideGroup.add(bbScreen);
    }

    if (floorNum === 6) {
      const capBand = new THREE.Mesh(makeAngledPrismGeo(0.2, 0.18), cpMats.darkMetalMat);
      capBand.position.set(0, wallH + 0.04, 0);
      shellSideGroup.add(capBand);
    }
  }

  // ── FLOORS 7–17: Deep Reflective Blue-Teal Glass Curtain Wall + Dark Louver Fins (Exact 8-Vertex Match!) ──
  if (isUpper) {
    // 1. Main Angled South (+Z) Panoramic Curtain Wall (-8.59, 5.47) -> (+15.35, 14.83)
    const fZ = -0.10;
    const fGlass = new THREE.Mesh(new THREE.PlaneGeometry(fw - 0.16, wallH + 0.02), cpMats.glassUpperMat);
    fGlass.position.set(0, wallH * 0.5, fZ);
    southWrap.add(fGlass);
    const sFin = new THREE.Mesh(new THREE.BoxGeometry(fw + 0.24, 0.42, 0.56), cpMats.darkMetalMat);
    sFin.position.set(0, -0.02, 0.14);
    sFin.castShadow = true;
    southWrap.add(sFin);
    const sMidRail = new THREE.Mesh(new THREE.BoxGeometry(fw - 0.12, 0.08, 0.16), cpMats.darkMetalMat);
    sMidRail.position.set(0, wallH * 0.45, fZ + 0.06);
    southWrap.add(sMidRail);
    for (let mx = -fw * 0.5 + 0.12; mx <= fw * 0.5 - 0.05; mx += fw / 8) {
      const mull = new THREE.Mesh(new THREE.BoxGeometry(0.11, wallH, 0.18), cpMats.darkMetalMat);
      mull.position.set(mx, wallH * 0.5, fZ + 0.05);
      southWrap.add(mull);
    }

    // 2. SW Glass Step-In Return (x = -8.59, z = 3.09..5.47)
    const stepGlass = new THREE.Mesh(new THREE.PlaneGeometry(swStepLen, wallH + 0.02), cpMats.glassUpperMat);
    stepGlass.position.set(A.swStepX + 0.08, wallH * 0.5, swStepMidZ);
    stepGlass.rotation.y = -Math.PI * 0.5;
    shellFrontGroup.add(stepGlass);
    const stepFin = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, swStepLen + 0.24), cpMats.darkMetalMat);
    stepFin.position.set(A.swStepX - 0.10, -0.02, swStepMidZ);
    shellFrontGroup.add(stepFin);

    // 3. SW Angled Wing Facade (-15.35, 0.52) -> (-8.59, 3.09):
    // Matches Floor 14 & Floor 13 architecture — solid white-silver ACP flank on West half (Room 11 / F13 Walnut wall)
    // + reflective blue-teal window bay on East half (Room 10 Finance window bay)!
    const swSolidLen = swLen * 0.62;
    const swGlassLen = swLen - swSolidLen;
    const swSolid = new THREE.Mesh(new THREE.BoxGeometry(swSolidLen, FLOOR_HEIGHT, 0.24), cpMats.acpWingMat);
    swSolid.position.set(-swLen * 0.5 + swSolidLen * 0.5, wallH * 0.5 - SLAB_THICKNESS * 0.5, fZ + 0.02);
    swWingWrap.add(swSolid);
    const swGlass = new THREE.Mesh(new THREE.PlaneGeometry(swGlassLen, wallH + 0.02), cpMats.glassUpperMat);
    swGlass.position.set(swLen * 0.5 - swGlassLen * 0.5, wallH * 0.5, fZ);
    swWingWrap.add(swGlass);
    const swFin = new THREE.Mesh(new THREE.BoxGeometry(swGlassLen + 0.28, 0.42, 0.52), cpMats.darkMetalMat);
    swFin.position.set(swLen * 0.5 - swGlassLen * 0.5, -0.02, 0.12);
    swWingWrap.add(swFin);

    // 4. East (+X) Panoramic Curtain Wall (z = -5.99..+14.83)
    const eX = A.xE - 0.10;
    const eGlass = new THREE.Mesh(new THREE.PlaneGeometry(eastGlassLen - 0.12, wallH + 0.02), cpMats.glassUpperMat);
    eGlass.position.set(eX, wallH * 0.5, eastGlassMidZ);
    eGlass.rotation.y = Math.PI * 0.5;
    shellSideGroup.add(eGlass);
    const eFin = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.42, eastGlassLen + 0.24), cpMats.darkMetalMat);
    eFin.position.set(A.xE + 0.14, -0.02, eastGlassMidZ);
    eFin.castShadow = true;
    shellSideGroup.add(eFin);
    const eMidRail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, eastGlassLen - 0.12), cpMats.darkMetalMat);
    eMidRail.position.set(eX + 0.06, wallH * 0.45, eastGlassMidZ);
    shellSideGroup.add(eMidRail);
    for (let mz = A.neZ + 0.12; mz <= A.zSE - 0.05; mz += eastGlassLen / 7) {
      const mull = new THREE.Mesh(new THREE.BoxGeometry(0.18, wallH, 0.11), cpMats.darkMetalMat);
      mull.position.set(eX + 0.05, wallH * 0.5, mz);
      shellSideGroup.add(mull);
    }

    // 5. NE Setback Glass Return (z = -5.99, x = 13.55..15.35) + NE Staircase Solid ACP East Wall (x = 13.55)
    const neRetGlass = new THREE.Mesh(new THREE.PlaneGeometry(neReturnLen, wallH + 0.02), cpMats.glassUpperMat);
    neRetGlass.position.set(neReturnMidX, wallH * 0.5, A.neZ + 0.08);
    neRetGlass.rotation.y = Math.PI;
    shellSideGroup.add(neRetGlass);
    const neRetFin = new THREE.Mesh(new THREE.BoxGeometry(neReturnLen + 0.24, 0.42, 0.44), cpMats.darkMetalMat);
    neRetFin.position.set(neReturnMidX, -0.02, A.neZ - 0.08);
    shellSideGroup.add(neRetFin);
    const neStairCore = new THREE.Mesh(new THREE.BoxGeometry(0.26, FLOOR_HEIGHT, neStairLen), cpMats.acpWingMat);
    neStairCore.position.set(A.neX - 0.04, wallH * 0.5 - SLAB_THICKNESS * 0.5, neStairMidZ);
    shellSideGroup.add(neStairCore);

    if (floorNum === 16) {
      for (const vx of [-7.5, -2.5, 2.5, 7.5]) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.28, 0.6), cpMats.darkMetalMat);
        vent.position.set(vx, wallH * 0.65, 0.12);
        vent.rotation.x = 0.48;
        southWrap.add(vent);
      }
    }

    // 6. West (-X) Exterior Wall (exact match to Floor 14 Tea Room window opening z = -12.14..-8.29 + NW/SW ACP flanks)
    const wX = A.xW + 0.10;
    const nwSolidLen = A.westWinZ0 - A.zN;
    const winBayLen = A.westWinZ1 - A.westWinZ0;
    const wSouthSolidLen = A.swWingZW - A.westWinZ1;
    const wNWCore = new THREE.Mesh(new THREE.BoxGeometry(0.24, FLOOR_HEIGHT, nwSolidLen), cpMats.acpWingMat);
    wNWCore.position.set(A.xW + 0.06, wallH * 0.5 - SLAB_THICKNESS * 0.5, A.zN + nwSolidLen * 0.5);
    shellSideGroup.add(wNWCore);
    const wGlass = new THREE.Mesh(new THREE.PlaneGeometry(winBayLen, wallH + 0.02), cpMats.glassUpperMat);
    wGlass.position.set(wX, wallH * 0.5, (A.westWinZ0 + A.westWinZ1) * 0.5);
    wGlass.rotation.y = -Math.PI * 0.5;
    shellSideGroup.add(wGlass);
    const wFin = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.38, winBayLen + 0.24), cpMats.darkMetalMat);
    wFin.position.set(A.xW - 0.08, -0.02, (A.westWinZ0 + A.westWinZ1) * 0.5);
    shellSideGroup.add(wFin);
    const wSWCore = new THREE.Mesh(new THREE.BoxGeometry(0.24, FLOOR_HEIGHT, wSouthSolidLen), cpMats.acpWingMat);
    wSWCore.position.set(A.xW + 0.06, wallH * 0.5 - SLAB_THICKNESS * 0.5, A.westWinZ1 + wSouthSolidLen * 0.5);
    shellSideGroup.add(wSWCore);
    const wRibbon = new THREE.Mesh(new THREE.PlaneGeometry(wSouthSolidLen * 0.58, 1.5), cpMats.ribbonWinMat);
    wRibbon.position.set(A.xW - 0.07, wallH * 0.52, A.westWinZ1 + wSouthSolidLen * 0.52);
    wRibbon.rotation.y = -Math.PI * 0.5;
    shellSideGroup.add(wRibbon);

    // 7. North (-Z) Core Wall (x = -15.35..+13.55) with dark horizontal ribbon windows aligned to interior North rooms
    const nCore = new THREE.Mesh(new THREE.BoxGeometry(northLen, FLOOR_HEIGHT, 0.24), cpMats.acpMat);
    nCore.position.set(northMidX, wallH * 0.5 - SLAB_THICKNESS * 0.5, A.zN + 0.04);
    shellBackGroup.add(nCore);
    for (const nx of [-11.5, -4.5, 2.2]) {
      const nWin = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.55), cpMats.ribbonWinMat);
      nWin.position.set(nx, wallH * 0.52, A.zN - 0.09);
      nWin.rotation.y = Math.PI;
      shellBackGroup.add(nWin);
    }

    // Bold Backlit White "CENTRAL PARK" Crown Signage (Floor 17 Main South & East curtain walls)
    if (floorNum === FLOOR_COUNT) {
      const sSign = new THREE.Mesh(new THREE.PlaneGeometry(13.4, 3.4), cpMats.crownSignMat);
      sSign.position.set(0.0, wallH * 0.52, 0.16);
      southWrap.add(sSign);

      const eSign = new THREE.Mesh(new THREE.PlaneGeometry(13.2, 3.4), cpMats.crownSignMat);
      eSign.position.set(A.xE + 0.16, wallH * 0.52, eastGlassMidZ);
      eSign.rotation.y = Math.PI * 0.5;
      shellSideGroup.add(eSign);
    }
  }

  // Top roof parapet cap & mechanical penthouse strictly on Floor 17
  if (floorNum === FLOOR_COUNT) {
    const roofSlab = new THREE.Mesh(makeAngledPrismGeo(0.38, 0.21), cpMats.darkMetalMat);
    roofSlab.position.set(0, wallH + 0.19, 0);
    roofSlab.castShadow = true;
    roofSlab.receiveShadow = true;
    roofCapGroup.add(roofSlab);

    const crownLip = new THREE.Mesh(makeAngledPrismGeo(0.36, 0.34), cpMats.darkMetalMat);
    crownLip.position.set(0, wallH + 0.44, 0);
    roofCapGroup.add(crownLip);

    // Recessed rooftop mechanical penthouse aligned over the central elevator/core spine
    const mech = new THREE.Mesh(new THREE.BoxGeometry(11.6, 2.2, 8.2), cpMats.acpFlatMat);
    mech.position.set(1.2, wallH + 1.48, -6.4);
    mech.castShadow = true;
    roofCapGroup.add(mech);
    const mechTrim = new THREE.Mesh(new THREE.BoxGeometry(11.9, 0.22, 8.5), cpMats.darkMetalMat);
    mechTrim.position.set(1.2, wallH + 2.55, -6.4);
    roofCapGroup.add(mechTrim);
  } else if (floorNum === 1 || floorNum === 2 || floorNum === 13 || floorNum === 14) {
    // Clean exact 8-vertex ceiling cap strictly on open custom floors
    const ceil = new THREE.Mesh(makeAngledPrismGeo(0.05, -0.15), mats.whitePlaster);
    ceil.position.set(0, wallH + 0.005, 0);
    roofCapGroup.add(ceil);
  }

  root.add(shellFrontGroup);
  root.add(shellSideGroup);
  root.add(shellBackGroup);
  root.add(roofCapGroup);
}

/** Seats marked by custom_four_floors (markSeat): floor-relative position and the way a sitter faces */
function collectSeats(root) {
  root.updateMatrixWorld(true);
  const seats = [];
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const forward = new THREE.Vector3();
  root.traverse((obj) => {
    if (!obj.userData.isSeat) return;
    obj.getWorldPosition(pos);
    obj.getWorldQuaternion(quat);
    forward.set(0, 0, 1).applyQuaternion(quat);
    seats.push({
      x: pos.x - root.position.x,
      z: pos.z - root.position.z,
      // Engine yaw: 0 looks toward -Z, so facing `forward` means yaw = atan2(-fx, -fz)
      yaw: Math.atan2(-forward.x, -forward.z),
    });
  });
  return seats;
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
      seats: collectSeats(root),
      isCustom: true,
      baseY,
      root,
      frontFacadeGroup: custom.frontFacadeGroup,
      shellFrontGroup,
      shellSideGroup,
      shellBackGroup,
      roofCapGroup,
      customRoofCapGroup: custom.roofCapGroup || null,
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
  // Floor props (reception, foosball…) are still described by the floor builders, but they have
  // no real action yet, so walking up to them shows no prompt; only the elevator is interactive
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

  // Split view (desktop): the four open floors cut away side by side, in reading order 2×2
  const SPLIT_FLOORS = [13, 14, 1, 2];
  // Exploded view separates only the four visitable floors; the floors between them move as solid blocks
  const EXPLODE_GAP = 12;
  const EXPLODE_BOUNDARIES = new Set(
    SPLIT_FLOORS.flatMap((f) => [f - 1, f]).filter((b) => b >= 1 && b < FLOOR_COUNT),
  );
  /** How many explode gaps lie below floor `f` */
  function explodeSteps(f) {
    let steps = 0;
    for (const boundary of EXPLODE_BOUNDARIES) if (boundary < f) steps++;
    return steps;
  }
  const ORBIT_NAME_HEIGHT_PX = 28; // names stay readable although the floor is seen from far away
  const splitSize = new THREE.Vector2();
  let splitView = false;
  let splitZoom = 1;

  // Walk mini map: a top-down camera just under the current floor's ceiling, drawn into the
  // corner the app marks with minimapEl; the arrow shows where the player is and faces
  const MINIMAP_CEILING_GAP = 0.2;
  const ORBIT_FOV = camera.fov;
  const minimapCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, FLOOR_HEIGHT);
  minimapCam.up.set(0, 0, -1); // north (-Z) at the top of the map
  const minimapBoundsByFloor = new Map();
  const MINIMAP_BACKGROUND = new THREE.Color("#e4ebe4"); // outside the floor plan
  const savedClearColor = new THREE.Color();
  const minimapMarker = createMinimapMarker();
  scene.add(minimapMarker);
  let minimapEl = null;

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
    moving: false,
    seat: null, // the chair we sit on, or null while standing
    activePrompt: null,
  };
  const SEAT_REACH = 1.2; // how close a chair must be for the "Суух" prompt
  const SEATED_EYE_HEIGHT = 1.15;
  const SEAT_TAKEN_RADIUS = 0.35; // someone sitting this close to a seat's centre has it
  const STAND_UP_DISTANCE = 0.7; // standing up steps this far forward off the chair
  // Auto mode: the player wanders the floor by themselves; any manual input takes over while held
  const autoWalk = {
    on: false,
    targetYaw: 0,
    turnInSec: 0, // when to pick a new heading
    pauseSec: 0, // standing still (looking around) before walking on
    escapeSec: 0, // walking blind out of a tight spot, ignoring the look-ahead
    progressSec: 0, // time since the last progress check
    progressX: 0,
    progressZ: 0,
    sitSec: 0, // auto mode: how long to stay seated
    sitCooldownSec: 0, // auto mode: wait before taking another seat
  };
  const AUTO_WALK_FWD = 0.55;
  // Our own emotes: the first-person view moves with the body (jump lifts the eyes, dance sways them)
  const localEmote = {
    waveTimer: 0,
    danceTimer: 0,
    jumpY: 0,
    jumpVy: 0,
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
      orbit.targetTy = 34 + explodeAmount * 30; // half of the total explode lift (5 gaps)
      orbit.targetTz = 0;
      orbit.targetDist = explodeAmount > 0.1 ? 132 + explodeAmount * 40 : 112;
      orbit.targetPolar = explodeAmount > 0.1 ? 1.18 : 1.16;
    } else {
      const framing = floorOrbitFraming(activeFloor);
      orbit.targetTx = 0;
      orbit.targetTy = framing.ty;
      orbit.targetTz = 0.6;
      orbit.targetDist = framing.dist;
      orbit.targetPolar = framing.polar;
    }
  }

  // Where the orbit camera looks at a single floor; shared by the single and split views
  function floorOrbitFraming(f) {
    const spec = getFloorSpec(f);
    const flObj = floors[f - 1];
    return {
      ty: getFloorElevation(f) + explodeAmount * explodeSteps(f) * EXPLODE_GAP + 1.4,
      dist: flObj?.isCustom ? 40 : spec.isOutdoor ? 32 : 34,
      polar: flObj?.isCustom ? 0.94 : spec.isOutdoor ? 0.96 : 1.02,
    };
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

  // viewFloor: the floor being drawn; the split view draws each of its floors in turn
  function syncFloorVisibility(viewFloor = activeFloor) {
    for (const fl of floors) {
      const f = fl.floor;
      const isSelected = viewFloor === f;
      const isFull = viewFloor === 0;
      const hideAbove = camMode !== "walk" && !isFull && explodeAmount < 0.05 && f > viewFloor;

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
      callbacks.onToast?.(`${clean}-р давхар хаалттай · 1, 2, 13, 14-р давхарт зочилно уу`);
      return;
    }
    leaveSplitView();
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
        walk.seat = null;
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
    leaveSplitView();
    const candidate = floorNum || (activeFloor > 0 ? activeFloor : 1);
    const targetF = isVisitableFloor(candidate) ? candidate : 1;
    activeFloor = targetF;
    camMode = "walk";
    walk.seat = null;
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
    if (explodeAmount > 0.02) leaveSplitView();
    if (camMode === "walk" && explodeAmount > 0.02) {
      setMode("orbit");
    } else {
      frameOrbitForCurrentState();
      syncFloorVisibility();
    }
  }

  function setSplitView(on) {
    if (!on) {
      leaveSplitView();
      return;
    }
    if (splitView) return;
    if (camMode === "walk") setMode("orbit");
    explodeAmount = 0;
    activeFloor = 0;
    splitView = true;
    splitZoom = 1;
    frameOrbitForCurrentState();
    orbit.targetPolar = 1.02;
    syncFloorVisibility();
    hoveredFloor = 0;
    callbacks.onHoverFloor?.(null, 0, 0);
    callbacks.onFloorChange?.(0, null);
    callbacks.onSplitViewChange?.(true);
  }

  function leaveSplitView() {
    if (!splitView) return;
    splitView = false;
    callbacks.onSplitViewChange?.(false);
  }

  const WORLD_ORIGIN = { x: 0, y: 0, z: 0 };
  const floorRoom = (floorNum) => `floor_${floorNum}`;
  /** "floor_13" → 13; null when the player is not walking on a floor */
  const roomFloor = (room) => {
    const match = /^floor_(\d+)$/.exec(room || "");
    return match ? Number(match[1]) : null;
  };
  // How far in front of a player "go to" puts you, so you face them rather than stand inside them
  const MEET_DISTANCE = 1.6;

  // Other players are drawn only on the floor(s) on screen, never through floors or ceilings
  function viewedFloorRooms() {
    if (camMode === "walk") return new Set([floorRoom(walk.floor)]);
    if (splitView) return new Set(SPLIT_FLOORS.map(floorRoom));
    if (activeFloor > 0) return new Set([floorRoom(activeFloor)]);
    return new Set();
  }

  // Seen from outside, a floor is far away: size names for the screen instead of the world
  function orbitNameplateHeight() {
    if (camMode === "walk" || activeFloor === 0) return null;
    renderer.getSize(splitSize);
    const visibleWorldHeight = 2 * orbit.dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    return (ORBIT_NAME_HEIGHT_PX / Math.max(1, splitSize.y)) * visibleWorldHeight;
  }

  function splitFloorAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const col = clientX - rect.left < rect.width / 2 ? 0 : 1;
    const row = clientY - rect.top < rect.height / 2 ? 0 : 1;
    return SPLIT_FLOORS[row * 2 + col];
  }

  // Draws the scene once per open floor into its quarter of the canvas
  function renderSplitView() {
    renderer.getSize(splitSize);
    const halfW = Math.floor(splitSize.x / 2);
    const halfH = Math.floor(splitSize.y / 2);
    camera.aspect = halfW / Math.max(1, halfH);
    camera.updateProjectionMatrix();
    renderer.setScissorTest(true);

    SPLIT_FLOORS.forEach((floorNum, index) => {
      const col = index % 2;
      const row = Math.floor(index / 2);
      // WebGL viewports start at the bottom-left, so the top row sits at halfH
      const x = col * halfW;
      const y = (1 - row) * halfH;
      renderer.setViewport(x, y, halfW, halfH);
      renderer.setScissor(x, y, halfW, halfH);

      syncFloorVisibility(floorNum);
      remotePlayers.setVisibleRooms(new Set([floorRoom(floorNum)]));
      const framing = floorOrbitFraming(floorNum);
      const dist = framing.dist * splitZoom;
      const sinP = Math.sin(orbit.polar);
      camera.position.set(
        dist * sinP * Math.sin(orbit.azimuth),
        framing.ty + dist * Math.cos(orbit.polar),
        0.6 + dist * sinP * Math.cos(orbit.azimuth),
      );
      camera.lookAt(0, framing.ty, 0.6);
      const visibleWorldHeight = 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      remotePlayers.setNameplateWorldHeight((ORBIT_NAME_HEIGHT_PX / halfH) * visibleWorldHeight);
      renderer.render(scene, camera);
    });
    remotePlayers.setNameplateWorldHeight(null);

    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, splitSize.x, splitSize.y);
    camera.aspect = splitSize.x / Math.max(1, splitSize.y);
    camera.updateProjectionMatrix();
    syncFloorVisibility();
    remotePlayers.setVisibleRooms(viewedFloorRooms());
  }

  function createMinimapMarker() {
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, 1);
    arrowShape.lineTo(0.7, -0.7);
    arrowShape.lineTo(0, -0.3);
    arrowShape.lineTo(-0.7, -0.7);
    arrowShape.closePath();
    const onTop = { depthTest: false, depthWrite: false };
    const ring = new THREE.Mesh(
      new THREE.CircleGeometry(1.25, 24),
      new THREE.MeshBasicMaterial({ color: "#ffffff", ...onTop }),
    );
    const arrow = new THREE.Mesh(
      new THREE.ShapeGeometry(arrowShape),
      new THREE.MeshBasicMaterial({ color: "#e8452c", ...onTop }),
    );
    arrow.position.z = 0.01;
    // Shapes are drawn in XY; lay them flat with the arrow tip pointing to -Z (yaw 0)
    const flat = new THREE.Group();
    flat.rotation.x = -Math.PI / 2;
    flat.add(ring, arrow);
    const marker = new THREE.Group();
    marker.add(flat);
    marker.renderOrder = 999;
    ring.renderOrder = 999;
    arrow.renderOrder = 1000;
    marker.visible = false;
    return marker;
  }

  function minimapBounds(floorNum) {
    if (!minimapBoundsByFloor.has(floorNum)) {
      const poly = floors[floorNum - 1]?.footprintPoly;
      let minX = -TOWER_W / 2;
      let maxX = TOWER_W / 2;
      let minZ = -TOWER_D / 2;
      let maxZ = TOWER_D / 2;
      if (poly?.length) {
        minX = Math.min(...poly.map(([x]) => x));
        maxX = Math.max(...poly.map(([x]) => x));
        minZ = Math.min(...poly.map(([, z]) => z));
        maxZ = Math.max(...poly.map(([, z]) => z));
      }
      const margin = 1;
      minimapBoundsByFloor.set(floorNum, {
        cx: (minX + maxX) / 2,
        cz: (minZ + maxZ) / 2,
        w: maxX - minX + margin * 2,
        d: maxZ - minZ + margin * 2,
      });
    }
    return minimapBoundsByFloor.get(floorNum);
  }

  function renderMinimap() {
    const rect = minimapEl.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (w < 8 || h < 8) return;
    renderer.getSize(splitSize);
    const x = Math.round(rect.left - canvasRect.left);
    const y = Math.round(splitSize.y - (rect.top - canvasRect.top) - h); // WebGL counts from the bottom

    const bounds = minimapBounds(walk.floor);
    const aspect = w / h;
    let halfW = bounds.w / 2;
    let halfH = bounds.d / 2;
    if (halfW / halfH > aspect) halfH = halfW / aspect;
    else halfW = halfH * aspect;
    minimapCam.left = -halfW;
    minimapCam.right = halfW;
    minimapCam.top = halfH;
    minimapCam.bottom = -halfH;
    minimapCam.updateProjectionMatrix();

    const floorBaseY = floors[walk.floor - 1].root.position.y;
    const camY = floorBaseY + FLOOR_HEIGHT - SLAB_THICKNESS - MINIMAP_CEILING_GAP;
    minimapCam.position.set(bounds.cx, camY, bounds.cz);
    minimapCam.lookAt(bounds.cx, camY - 1, bounds.cz);

    minimapMarker.position.set(walk.x, floorBaseY + 0.3, walk.z);
    minimapMarker.rotation.y = walk.yaw;
    minimapMarker.scale.setScalar(Math.max(bounds.w, bounds.d) / 18);
    minimapMarker.visible = true;

    // Reuse this frame's shadow map instead of rendering it a second time
    const shadowAutoUpdate = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.getClearColor(savedClearColor);
    const savedClearAlpha = renderer.getClearAlpha();
    renderer.setClearColor(MINIMAP_BACKGROUND, 1);
    renderer.setScissorTest(true);
    renderer.setViewport(x, y, w, h);
    renderer.setScissor(x, y, w, h);
    renderer.render(scene, minimapCam);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, splitSize.x, splitSize.y);
    renderer.shadowMap.autoUpdate = shadowAutoUpdate;
    renderer.setClearColor(savedClearColor, savedClearAlpha);
    minimapMarker.visible = false;
  }

  // Portrait phones are narrow: widen the walk camera so about 60° is visible side to side
  function walkFov(aspect) {
    // Portrait phones get a wider view (more of the room on a narrow screen); desktop stays at 60°
    const portrait = aspect < 1;
    const MAX_FOV = portrait ? 108 : 90;
    const wantedHorizontal = THREE.MathUtils.degToRad(portrait ? 72 : 60);
    const vertical = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(wantedHorizontal / 2) / aspect));
    return Math.max(ORBIT_FOV, Math.min(MAX_FOV, vertical));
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

  /** Nearest chair on this floor within `maxDist` that nobody else is sitting on */
  function findFreeSeat(maxDist) {
    const seats = floors[walk.floor - 1]?.seats ?? [];
    const sitters = remotePlayers
      .listPeers()
      .filter((peer) => peer.anim === "sit" && peer.room === floorRoom(walk.floor));
    let best = null;
    let bestDist = maxDist;
    for (const seat of seats) {
      const dist = Math.hypot(seat.x - walk.x, seat.z - walk.z);
      if (dist >= bestDist) continue;
      if (sitters.some((peer) => Math.hypot(peer.x - seat.x, peer.z - seat.z) < SEAT_TAKEN_RADIUS)) continue;
      best = seat;
      bestDist = dist;
    }
    return best;
  }

  function sitOn(seat) {
    walk.seat = seat;
    walk.x = seat.x;
    walk.z = seat.z;
    walk.yaw = seat.yaw;
    walk.pitch = 0.02;
    walk.moving = false;
  }

  function standUp() {
    const seat = walk.seat;
    if (!seat) return;
    walk.seat = null;
    // Step forward off the chair; collisions keep us out of the desk in front of it
    const [x, z] = resolveWalkCollisions(
      walk.floor,
      seat.x - Math.sin(seat.yaw) * STAND_UP_DISTANCE,
      seat.z - Math.cos(seat.yaw) * STAND_UP_DISTANCE,
    );
    walk.x = x;
    walk.z = z;
    autoWalk.sitCooldownSec = 20 + Math.random() * 20;
  }

  function checkNearbyInteraction() {
    if (camMode !== "walk" || ridingElevator) return null;
    if (walk.seat) return { kind: "stand", keyHint: "E", label: "Босох" };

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
        label: nextF === 1 ? "Лифтээр лобби руу (1-р давхар)" : `Лифтээр ${nextF}-р давхар руу`,
        destFloor: nextF,
      };
    }

    const seat = findFreeSeat(SEAT_REACH);
    if (seat) return { kind: "sit", keyHint: "E", label: "Суух", seat };

    return null;
  }

  function triggerActiveInteraction() {
    const p = walk.activePrompt;
    if (!p) return;
    if (p.kind === "elevator") {
      setActiveFloor(p.destFloor, { fromElevator: true });
      callbacks.onToast?.(`Лифтээр ${p.destFloor}-р давхар руу явж байна · ${getFloorSpec(p.destFloor).name}`);
    } else if (p.kind === "sit") {
      sitOn(p.seat);
    } else if (p.kind === "stand") {
      standUp();
    } else if (p.kind === "stair") {
      setActiveFloor(p.destFloor);
      playSound("page");
      callbacks.onToast?.(`${p.destFloor}-р давхар · ${getFloorSpec(p.destFloor).name}`);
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
    if (!splitView && camMode !== "walk" && (activeFloor === 0 || explodeAmount > 0.1)) {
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
                  tagline: canVisit ? getFloorSpec(hitFloor).tagline : "Зочлох боломжгүй",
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
              tagline: canVisit ? getFloorSpec(hitFloor).tagline : "Зочлох боломжгүй",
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
    if (wasClick && splitView) {
      const picked = splitFloorAt(e.clientX, e.clientY);
      setActiveFloor(picked);
      callbacks.onToast?.(`${picked}-р давхар · ${getFloorSpec(picked).name}`);
    } else if (wasClick && camMode !== "walk") {
      updatePointerNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(pickTargets, false);
      if (hits.length > 0) {
        const picked = hits[0].object.userData.pickFloor;
        if (picked >= 1 && picked <= FLOOR_COUNT) {
          if (!isVisitableFloor(picked)) {
            callbacks.onToast?.(`${picked}-р давхар хаалттай · 1, 2, 13, 14-р давхарт зочилно уу`);
          } else if (picked !== activeFloor) {
            setActiveFloor(picked);
            callbacks.onToast?.(`${picked}-р давхар · ${getFloorSpec(picked).name}`);
          } else {
            callbacks.onToast?.(`${picked}-р давхар · ${getFloorSpec(picked).tagline}`);
          }
        }
      }
    }
  }

  function onWheel(e) {
    if (camMode === "walk") return;
    e.preventDefault();
    if (splitView) {
      splitZoom = Math.max(0.6, Math.min(1.8, splitZoom + e.deltaY * 0.0012));
      return;
    }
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

  // Auto mode keeps this far from walls, windows and furniture, so it never rubs along them
  const AUTO_WALL_MARGIN = 0.8;
  const AUTO_FURNITURE_MARGIN = 0.4;
  const AUTO_LOOK_STEP = 0.4;
  const AUTO_LOOK_MAX = 4;
  const AUTO_MIN_FREE = 0.8; // re-plan when the way ahead is shorter than this
  const AUTO_PROGRESS_WINDOW = 1.5; // seconds
  const AUTO_MIN_PROGRESS = 0.3; // metres per window, below this counts as stuck

  /** Is (x, z) on the current floor with room to spare around it? */
  function isAutoWalkClear(x, z) {
    const fl = floors[walk.floor - 1];
    if (fl?.isCustom && fl.footprintPoly) {
      const m = AUTO_WALL_MARGIN;
      const probes = [[x, z], [x + m, z], [x - m, z], [x, z + m], [x, z - m]];
      if (!probes.every(([px, pz]) => pointInPolyXZ(fl.footprintPoly, px, pz))) return false;
    } else {
      const fp = getFloorFootprint(walk.floor);
      if (Math.abs(x) > fp.w * 0.5 - 0.85 - AUTO_WALL_MARGIN) return false;
      if (Math.abs(z) > fp.d * 0.5 - 0.85 - AUTO_WALL_MARGIN) return false;
    }
    for (const box of fl?.colliders ?? []) {
      const nearX = Math.abs(x - box.x) < box.hw + AUTO_FURNITURE_MARGIN;
      const nearZ = Math.abs(z - box.z) < box.hd + AUTO_FURNITURE_MARGIN;
      if (nearX && nearZ) return false;
    }
    return true;
  }

  /** How far (metres, up to AUTO_LOOK_MAX) the player can walk along `yaw` before getting too close to something */
  function autoFreeDistance(yaw) {
    for (let dist = AUTO_LOOK_STEP; dist <= AUTO_LOOK_MAX; dist += AUTO_LOOK_STEP) {
      if (!isAutoWalkClear(walk.x - Math.sin(yaw) * dist, walk.z - Math.cos(yaw) * dist)) {
        return dist - AUTO_LOOK_STEP;
      }
    }
    return AUTO_LOOK_MAX;
  }

  /** A random open heading; in a tight spot, the most open one; boxed in completely, escape blind */
  function pickAutoHeading() {
    const headings = [];
    for (let i = 0; i < 16; i++) {
      const yaw = walk.yaw + (i / 16) * Math.PI * 2;
      headings.push({ yaw, free: autoFreeDistance(yaw) });
    }
    const open = headings.filter((h) => h.free >= 2);
    if (open.length) return open[Math.floor(Math.random() * open.length)].yaw;
    const best = headings.reduce((a, b) => (b.free > a.free ? b : a));
    if (best.free >= AUTO_MIN_FREE) return best.yaw;
    startAutoEscape();
    return autoWalk.targetYaw;
  }

  /** Walk ~1 s in a random direction ignoring the look-ahead; wall collisions still slide the player */
  function startAutoEscape() {
    autoWalk.targetYaw = walk.yaw + Math.PI * (0.5 + Math.random());
    autoWalk.escapeSec = 1.2;
  }

  /** One auto-mode step: turns toward an open heading and returns the forward input (0 while turning or paused) */
  function stepAutoWalk(dt) {
    walk.pitch = THREE.MathUtils.damp(walk.pitch, 0.02, 2, dt);
    if (autoWalk.pauseSec > 0) {
      autoWalk.pauseSec -= dt;
      walk.yaw += Math.sin(performance.now() * 0.0012) * 0.4 * dt; // glance around
      // Standing still on purpose is not being stuck
      autoWalk.progressSec = 0;
      autoWalk.progressX = walk.x;
      autoWalk.progressZ = walk.z;
      return 0;
    }

    // Safety net: whatever the reason, no real progress for a while means break out
    autoWalk.progressSec += dt;
    if (autoWalk.progressSec >= AUTO_PROGRESS_WINDOW) {
      const moved = Math.hypot(walk.x - autoWalk.progressX, walk.z - autoWalk.progressZ);
      if (moved < AUTO_MIN_PROGRESS && autoWalk.escapeSec <= 0) startAutoEscape();
      autoWalk.progressSec = 0;
      autoWalk.progressX = walk.x;
      autoWalk.progressZ = walk.z;
    }

    // Now and then take a free chair we pass by
    autoWalk.sitCooldownSec -= dt;
    if (autoWalk.sitCooldownSec <= 0 && autoWalk.escapeSec <= 0) {
      const seat = findFreeSeat(1.5);
      if (seat) {
        sitOn(seat);
        autoWalk.sitSec = 10 + Math.random() * 10;
        return 0;
      }
    }

    autoWalk.turnInSec -= dt;
    if (autoWalk.turnInSec <= 0 && autoWalk.escapeSec <= 0) {
      autoWalk.targetYaw = pickAutoHeading();
      autoWalk.turnInSec = 3 + Math.random() * 4;
      if (Math.random() < 0.3) autoWalk.pauseSec = 1.5 + Math.random() * 2;
    }
    // Shortest signed angle to the target heading, eased so the view turns smoothly
    const diff = Math.atan2(Math.sin(autoWalk.targetYaw - walk.yaw), Math.cos(autoWalk.targetYaw - walk.yaw));
    walk.yaw += diff * Math.min(1, dt * 2.6);
    // Turn on the spot first; only walk once facing the new way
    if (Math.abs(diff) > 0.3) return 0;
    if (autoWalk.escapeSec > 0) {
      autoWalk.escapeSec -= dt;
      return AUTO_WALK_FWD;
    }
    if (autoFreeDistance(walk.yaw) < AUTO_MIN_FREE) {
      autoWalk.targetYaw = pickAutoHeading();
      autoWalk.turnInSec = 3 + Math.random() * 4;
      return 0;
    }
    return AUTO_WALK_FWD;
  }

  function tick() {
    if (disposed) return;
    const nowMs = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastTimeMs) * 0.001));
    lastTimeMs = nowMs;
    const t = (nowMs - elapsedStart) * 0.001;
    cpMats.updateLedScreen();

    // 1. Animate explode separation & floor positions
    explodeCurr = THREE.MathUtils.damp(explodeCurr, explodeAmount, 5.2, dt);
    for (const fl of floors) {
      const f = fl.floor;
      const targetY = fl.baseY + explodeCurr * explodeSteps(f) * EXPLODE_GAP;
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
          walk.seat = null;
          walk.x = destFl.customSpawn.x;
          walk.z = destFl.customSpawn.z;
          walk.yaw = destFl.customSpawn.yaw;
        } else {
          walk.z = ELEVATOR_Z + 2.3;
        }
        syncFloorVisibility();
      }
    } else {
      const floorElev = getFloorElevation(activeFloor) + explodeCurr * explodeSteps(activeFloor) * EXPLODE_GAP;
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

        const manual = Math.hypot(fwd, right) > 0.01;
        if (walk.seat) {
          // Seated: moving stands us up; auto mode gets up by itself after a while
          if (manual) standUp();
          else if (autoWalk.on && (autoWalk.sitSec -= dt) <= 0) standUp();
          fwd = 0;
          right = 0;
        } else if (autoWalk.on && !manual) {
          fwd = stepAutoWalk(dt);
        }

        const len = Math.hypot(fwd, right);
        walk.moving = len > 0.01;
        if (walk.moving) {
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
      } else {
        walk.moving = false;
      }

      const fov = walkFov(camera.aspect);
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }

      // Same jump physics as remote avatars (character_system), so what others see matches our view
      localEmote.waveTimer = Math.max(0, localEmote.waveTimer - dt);
      localEmote.danceTimer = Math.max(0, localEmote.danceTimer - dt);
      if (localEmote.jumpY > 0 || localEmote.jumpVy > 0) {
        localEmote.jumpY += localEmote.jumpVy * dt;
        localEmote.jumpVy -= 15.5 * dt;
        if (localEmote.jumpY <= 0) {
          localEmote.jumpY = 0;
          localEmote.jumpVy = 0;
        }
      }
      // Dance: eyes bounce on the beat and the head rolls side to side, fading in and out
      const danceWeight = Math.min(1, localEmote.danceTimer * 2, (DANCE_SECONDS - localEmote.danceTimer) * 2);
      const danceBeat = t * 7.5;
      const danceBob = localEmote.danceTimer > 0 ? Math.abs(Math.sin(danceBeat)) * 0.07 * danceWeight : 0;
      const danceRoll = localEmote.danceTimer > 0 ? Math.sin(danceBeat * 0.5) * 0.07 * danceWeight : 0;

      const bob = Math.sin(walk.bobPhase) * 0.032;
      const eyeHeight = walk.seat ? SEATED_EYE_HEIGHT : EYE_HEIGHT;
      camera.position.set(walk.x, walk.y + eyeHeight + bob + localEmote.jumpY + danceBob, walk.z);
      camera.rotation.order = "YXZ";
      camera.rotation.set(walk.pitch, walk.yaw, danceRoll);

      localAvatar.root.position.set(walk.x, walk.y + localEmote.jumpY, walk.z);
      localAvatar.applyPose?.({
        dt,
        t,
        yaw: walk.yaw,
        pitch: walk.pitch,
        speed: walk.moving ? (keys.has("shift") ? 7.6 : 5.1) : 0,
        anim: walk.seat ? "sit" : "idle",
        jumpY: localEmote.jumpY,
        waveTimer: localEmote.waveTimer,
        danceTimer: localEmote.danceTimer,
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
      if (camera.fov !== ORBIT_FOV) {
        camera.fov = ORBIT_FOV;
        camera.updateProjectionMatrix();
      }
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
    remotePlayers.step(dt, t, {
      isFirstPerson: camMode === "walk",
      interiorOrigin: WORLD_ORIGIN, // floor rooms already send world coordinates
      visibleRooms: viewedFloorRooms(),
    });

    // 6. Render frame
    if (splitView && camMode !== "walk") {
      renderSplitView();
    } else {
      remotePlayers.setNameplateWorldHeight(orbitNameplateHeight());
      renderer.render(scene, camera);
    }
    if (camMode === "walk" && minimapEl && !minimapEl.hidden) renderMinimap();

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
    setSplitView,
    setMinimapElement(el) {
      minimapEl = el || null;
    },
    isSplitView: () => splitView,
    getSplitFloors: () => SPLIT_FLOORS,
    setLightingMood: applyLightingPreset,
    getLightingMood: () => currentMood,
    resetCamera,
    triggerActiveInteraction,
    /** Play one of our own emotes in the first-person view (others get it via multiplayer) */
    playLocalEmote(kind) {
      if (kind === "dance") {
        localEmote.danceTimer = DANCE_SECONDS;
      } else if (kind === "wave") {
        localEmote.waveTimer = 2.2;
      } else if (kind === "jump" || kind === "cheer") {
        localEmote.jumpVy = kind === "jump" ? 5.4 : 5.0;
        localEmote.jumpY = Math.max(localEmote.jumpY, 0.02);
        if (kind === "cheer") localEmote.waveTimer = 2.4;
      }
    },
    setAutoWalk(on) {
      autoWalk.on = Boolean(on);
      autoWalk.targetYaw = walk.yaw;
      autoWalk.turnInSec = 0;
      autoWalk.pauseSec = 0;
      autoWalk.escapeSec = 0;
      autoWalk.sitSec = 10 + Math.random() * 10; // already seated: stay a little before wandering off
      autoWalk.progressSec = 0;
      autoWalk.progressX = walk.x;
      autoWalk.progressZ = walk.z;
    },
    setJoystickInput(r, f) {
      walk.joyRight = Number(r) || 0;
      walk.joyFwd = Number(f) || 0;
    },
    setLocalAppearance(app) {
      localAppearance = sanitizeAppearance(app);
      localAvatar.setAppearance?.(localAppearance);
    },
    getLocalAppearance: () => localAppearance,
    /** Online players with the floor they walk on (null = looking from outside) */
    getOnlinePlayers() {
      return remotePlayers.listPeers().map((peer) => ({
        id: peer.id,
        name: peer.name,
        floor: roomFloor(peer.room),
      }));
    },
    /** Walk to stand in front of a player, facing them. Returns false if they are not on a floor. */
    goToPlayer(id) {
      const peer = remotePlayers.listPeers().find((p) => p.id === id);
      const floorNum = roomFloor(peer?.room);
      if (!peer || !floorNum || !isVisitableFloor(floorNum)) return false;
      enterWalkMode(floorNum);
      // Start from the player's own spot so collisions slide us out of walls, never through them
      walk.x = peer.x;
      walk.z = peer.z;
      const [x, z] = resolveWalkCollisions(
        floorNum,
        peer.x - Math.sin(peer.yaw) * MEET_DISTANCE,
        peer.z - Math.cos(peer.yaw) * MEET_DISTANCE,
      );
      walk.x = x;
      walk.z = z;
      walk.yaw = Math.atan2(-(peer.x - x), -(peer.z - z));
      walk.pitch = 0.02;
      return true;
    },
    getLocalMultiplayerPose() {
      return {
        x: walk.x,
        y: walk.y,
        z: walk.z,
        yaw: walk.yaw,
        mode: camMode === "walk" ? "walk" : "orbit",
        anim: camMode === "walk" && walk.seat ? "sit" : "idle",
        // Only a walking player stands on a floor; browsing from outside puts them nowhere
        room: camMode === "walk" ? floorRoom(walk.floor) : null,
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
