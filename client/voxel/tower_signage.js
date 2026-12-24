// Central Park Tower-ийн гадна талын лого болон LED дэлгэц — new-year-user вэбийн хотын
// tower-той ижил харагдана (src/components/city/cityEngine.ts).
import * as THREE from "three";

// Шоу эхлэх мөч = шинэ оны үдэшлэг (new-year-user/src/components/portal/Countdown.tsx)
const SHOW_START_MS = Date.parse("2026-12-24T18:00:00+08:00");

/** Дээрээс доош: давхар бүрийн зүүн (+x) талын цагаан шатны хана дээр нэг лого */
export const TOWER_LOGOS = [
  { floor: 17, url: "/assets/logos/tower/mcs.png", size: [48, 20] },
  { floor: 16, url: "/assets/logos/tower/techpack.png", size: [48, 13], techpack: true },
  { floor: 15, url: "/assets/logos/tower/artiors.svg", size: [20, 20] },
  { floor: 14, url: "/assets/logos/tower/powerintel.svg", size: [28, 18] },
  { floor: 13, url: "/assets/logos/tower/em.svg", size: [28, 16] },
];
/** `size`-ийн нэг нэгжийн хэмжээ (метр): MCS лого 8.8 м шатны ханыг ~8 м, 3.84 м давхрын өндрийг ~3.5 м дүүргэнэ */
const LOGO_TEXEL = 0.16;
const LOGO_RES = 20;

function makeCanvas(w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext("2d") };
}

/**
 * Том дэлгэц: 4 секунд тутам "MCSTECHNIGHT · S5" ↔ шоу хүртэлх тоолол, шоу эхэлсний дараа "HAPPY 2027".
 * new-year-user-ийн LED-ийн контент, гэхдээ гөлгөр үсгээр (пиксел биш).
 * Canvas-ийн харьцаа нь дэлгэцийн (15.6 x 9.45 м) харьцаатай ижил.
 */
export function createLedScreen(maxAniso = 4) {
  const W = 1024;
  const H = 620;
  const { canvas, ctx } = makeCanvas(W, H);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  const material = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  let lastSecond = -1;

  /** Centred, softly glowing line of text */
  function drawLine(text, y, size, color, weight = 800) {
    ctx.font = `${weight} ${size}px "Helvetica Neue", Arial, sans-serif`;
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = size * 0.35;
    ctx.fillText(text, W / 2, y);
    ctx.shadowBlur = 0;
  }

  function draw() {
    const gradient = ctx.createLinearGradient(0, 0, W, 0);
    gradient.addColorStop(0, "#1d3570");
    gradient.addColorStop(1, "#0d1a3d");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const secondsLeft = Math.max(0, Math.ceil((SHOW_START_MS - Date.now()) / 1000));
    if (secondsLeft > 0 && Math.floor(Date.now() / 4000) % 2 === 0) {
      drawLine("MCSTECHNIGHT", H * 0.4, 112, "#fff1d6");
      drawLine("· S5 ·", H * 0.66, 96, "#e8b54a", 700);
    } else {
      const head = secondsLeft > 0 ? "SHOW IN" : "HAPPY 2027";
      drawLine(head, H * 0.3, 96, "#fff1d6", 700);
      const pad = (v) => String(v).padStart(2, "0");
      const text = secondsLeft === 0
        ? "2027!"
        : `${pad(Math.floor(secondsLeft / 86400))}:${pad(Math.floor(secondsLeft / 3600) % 24)}:${pad(Math.floor(secondsLeft / 60) % 60)}:${pad(secondsLeft % 60)}`;
      drawLine(text, H * 0.62, 150, "#e8b54a");
    }
    tex.needsUpdate = true;
  }

  draw();
  return {
    material,
    /** Хүрээ бүрт дуудна; секунд солигдоход л дахин зурна */
    update() {
      const second = Math.floor(Date.now() / 1000);
      if (second === lastSecond) return;
      lastSecond = second;
      draw();
    },
    dispose() {
      tex.dispose();
      material.dispose();
    },
  };
}

// LED-ийн дулаан цагаан гэрэл: логоны хар/саарал хэсэг үүгээр асна
const LED_WHITE = [255, 252, 245];
const TECHPACK_WHITE = [255, 244, 222];

/** Өнгийг LED шиг тод болгоно: ханалт бараг бүрэн, гэрэлтэлт нь логоноос хамаарна */
function vividLed(r, g, b, techpack) {
  const color = new THREE.Color(r / 255, g / 255, b / 255);
  const hsl = { h: 0, s: 0, l: 0 };
  color.getHSL(hsl);
  const lightness = techpack
    ? Math.min(0.58, Math.max(hsl.l, 0.45))
    : Math.min(0.78, Math.max(hsl.l, b > r ? 0.72 : 0.62));
  color.setHSL(hsl.h, Math.min(1, Math.max(hsl.s * 1.6, 0.9)), lightness);
  return [Math.round(color.r * 255), Math.round(color.g * 255), Math.round(color.b * 255)];
}

/** Логог LED гэрэл шиг болгоно: хар/саарал хэсэг цагаан гэрэл, өнгөт хэсэг нь тод болно */
function ledLogo(img, w, h, techpack) {
  const white = techpack ? TECHPACK_WHITE : LED_WHITE;
  const { canvas, ctx } = makeCanvas(w, h);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, w, h);
  try {
    const frame = ctx.getImageData(0, 0, w, h);
    const d = frame.data;
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const chroma = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
      const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
      if (chroma < 48 && (!techpack || lum < 0.4)) {
        d[i] = white[0]; d[i + 1] = white[1]; d[i + 2] = white[2];
      } else {
        const [r, g, b] = vividLed(d[i], d[i + 1], d[i + 2], techpack);
        d[i] = r; d[i + 1] = g; d[i + 2] = b;
      }
    }
    ctx.putImageData(frame, 0, 0);
  } catch {
    // Canvas уншигдахгүй бол (taint) бүхэлдээ цагаан гэрлээр будна
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = `rgb(${white.join(",")})`;
    ctx.fillRect(0, 0, w, h);
  }
  return canvas;
}

/**
 * Лого бүрийн material + хэмжээ (метр). Зураг ачаалагдмагц LED хэлбэрээр зурна;
 * ачаалагдах хүртэл тунгалаг.
 */
export function createTowerLogoMats(maxAniso) {
  const disposables = [];
  const logos = TOWER_LOGOS.map((logo) => {
    const [w, h] = logo.size;
    const pad = 1;
    const { canvas, ctx } = makeCanvas((w + pad * 2) * LOGO_RES, (h + pad * 2) * LOGO_RES);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    const material = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      alphaTest: 0.02,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    disposables.push(tex, material);

    const img = new Image();
    img.onload = () => {
      const techpack = Boolean(logo.techpack);
      const led = ledLogo(img, w * LOGO_RES, h * LOGO_RES, techpack);
      ctx.save();
      // new-year-user-тэй ижил гэрэлтэлт: TechPack дулаан туяатай, бусад нь бараан хүрээтэй
      ctx.shadowColor = techpack ? "rgba(255, 236, 196, 0.55)" : "rgba(9, 15, 42, 0.95)";
      ctx.shadowBlur = LOGO_RES * (techpack ? 1.1 : 0.38);
      ctx.drawImage(led, pad * LOGO_RES, pad * LOGO_RES);
      ctx.shadowBlur = techpack ? LOGO_RES * 0.3 : 0;
      if (!techpack) ctx.shadowColor = "transparent";
      ctx.drawImage(led, pad * LOGO_RES, pad * LOGO_RES);
      ctx.restore();
      tex.needsUpdate = true;
    };
    img.src = logo.url;

    return {
      floor: logo.floor,
      material,
      width: (w + pad * 2) * LOGO_TEXEL,
      height: (h + pad * 2) * LOGO_TEXEL,
    };
  });

  return {
    forFloor: (floorNum) => logos.find((logo) => logo.floor === floorNum) ?? null,
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
