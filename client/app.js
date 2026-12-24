import { createTowerWorldEngine } from "./voxel/tower_engine.js";
import { createCharacterBuilderController } from "./character_builder.js";
import { createMultiplayerClient } from "./multiplayer_client.js";

const worldCanvas = document.getElementById("world-canvas");

const floorReadoutEl = document.getElementById("floor-readout");
const dockFloorTitleEl = document.getElementById("dock-floor-title");
const dockFloorDescEl = document.getElementById("dock-floor-desc");
const floorButtonsList = document.getElementById("floor-buttons-list");
const allFloorsBtn = document.querySelector('.floor-btn[data-floor="0"]');
const visitFloorBtn = document.getElementById("visit-floor-btn");
const explodeSlider = document.getElementById("explode-slider");
const moodButtons = Array.from(document.querySelectorAll(".mood-btn"));

const dockWrap = document.getElementById("tower-dock-wrap");
const dockToggleBtn = document.getElementById("dock-toggle-btn");
const dockToggleLabel = document.getElementById("dock-toggle-label");
// Name from the MCS portal link (?name=С.Цацрал): shown on this player's nameplate and
// locked, so nobody can rename their character to someone else's name
const portalName =
  new URLSearchParams(location.search).get("name")?.trim() || "";
const withPortalName = (app) =>
  portalName ? { ...app, name: portalName } : app;

// Back to the MCS portal. The portal opens us in a new tab, so its address comes from the
// referrer (only the origin, by the browser's default referrer policy); kept for reloads.
const BACK_URL_KEY = "virtual-back-url";
function resolveBackUrl() {
  try {
    const ref = document.referrer ? new URL(document.referrer) : null;
    if (ref && /^https?:$/.test(ref.protocol) && ref.origin !== location.origin) {
      sessionStorage.setItem(BACK_URL_KEY, `${ref.origin}/`);
    }
    return sessionStorage.getItem(BACK_URL_KEY);
  } catch {
    return null; // storage blocked (private mode): no back button
  }
}

const backUrl = resolveBackUrl();
const backLink = document.getElementById("back-link");
if (backLink && backUrl) {
  backLink.href = backUrl;
  backLink.hidden = false;
  backLink.addEventListener("click", (event) => {
    // Opened as a new tab: close it so the portal tab underneath comes back.
    // Browsers may refuse to close; then just go to the portal in this tab.
    if (history.length > 1) return;
    event.preventDefault();
    window.close();
    window.setTimeout(() => location.assign(backUrl), 300);
  });
}

const camOrbitBtn = document.getElementById("cam-orbit-btn");
const camWalkBtn = document.getElementById("cam-walk-btn");
const recenterBtn = document.getElementById("recenter-btn");
const splitBtn = document.getElementById("split-btn");
const splitLabels = document.getElementById("split-labels");
const avatarBtn = document.getElementById("avatar-btn");
const avatarSwatchDot = document.getElementById("avatar-swatch-dot");
const onlinePill = document.getElementById("online-pill");
const onlineCountEl = document.getElementById("online-count");
const avatarDialog = document.getElementById("avatar-dialog");

const hoverCard = document.getElementById("hover-card");
const hoverName = document.getElementById("hover-name");
const hoverStatus = document.getElementById("hover-status");
const weaveToast = document.getElementById("weave-toast");

const walkEscHintBtn = document.getElementById("walk-esc-hint");
const interactPromptBtn = document.getElementById("interact-prompt");
const interactKeyEl = document.getElementById("interact-key");
const interactLabelEl = document.getElementById("interact-label");

const walkJoystick = document.getElementById("walk-joystick");
const emoteBar = document.getElementById("emote-bar");
const minimap = document.getElementById("minimap");
const walkJoystickKnob = document.getElementById("walk-joystick-knob");
const walkJoyUp = document.getElementById("walk-joy-up");
const walkJoyDown = document.getElementById("walk-joy-down");
const walkJoyLeft = document.getElementById("walk-joy-left");
const walkJoyRight = document.getElementById("walk-joy-right");

let toastTimer = null;
let currentMode = "orbit";
let activeFloor = 0;
let dockExpanded = true;
let sawTouchInput = false;
let joyPointerId = null;
let mpClient = null;
let autoWalkOn = false;

function showToast(text, durationMs = 3600) {
  if (!text || !weaveToast) return;
  weaveToast.textContent = text;
  weaveToast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    weaveToast.hidden = true;
  }, durationMs);
}

function isMobileViewport() {
  if (sawTouchInput) return true;
  if (window.matchMedia?.("(pointer: coarse)")?.matches) return true;
  return window.innerWidth <= 768;
}

function walkHint() {
  return isMobileViewport()
    ? "Joystick-оор алхаж, дэлгэцийг чирж эргэн тойрноо харна · Давхар солих бол доорх товчийг дарна"
    : "WASD / сумаар алхаж, хулганаар чирж харна · Лифтний дэргэд E дарна · Доорх товчоор давхар солино";
}

function resetWalkJoystick() {
  joyPointerId = null;
  walkJoystick?.classList.remove("is-active");
  walkJoystickKnob?.setAttribute("transform", "translate(0 0)");
  walkJoyUp?.classList.remove("is-lit");
  walkJoyDown?.classList.remove("is-lit");
  walkJoyLeft?.classList.remove("is-lit");
  walkJoyRight?.classList.remove("is-lit");
  engine?.setJoystickInput(0, 0);
}

function syncWalkUI() {
  const isWalk = currentMode === "walk";
  if (camOrbitBtn) {
    camOrbitBtn.classList.toggle("is-active", !isWalk);
    camOrbitBtn.setAttribute("aria-pressed", !isWalk ? "true" : "false");
  }
  if (camWalkBtn) {
    camWalkBtn.classList.toggle("is-active", isWalk);
    camWalkBtn.setAttribute("aria-pressed", isWalk ? "true" : "false");
  }
  if (walkEscHintBtn) {
    walkEscHintBtn.hidden = !isWalk || isMobileViewport();
  }
  // Phones keep only the floor buttons while walking, so switching floors stays one tap away
  document.body.classList.toggle("is-walking", isWalk);
  if (emoteBar) emoteBar.hidden = !isWalk;
  if (!isWalk && autoWalkOn) setAutoWalk(false);
  if (minimap) minimap.hidden = !isWalk;
  if (walkJoystick) {
    walkJoystick.hidden = !(isWalk && isMobileViewport());
    if (walkJoystick.hidden) resetWalkJoystick();
  }
}

function syncFloorUI(floorNum, spec) {
  activeFloor = floorNum;
  const allBtns = document.querySelectorAll(".floor-btn");
  allBtns.forEach((btn) => {
    const bf = Number(btn.dataset.floor);
    const active = bf === floorNum;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });

  if (floorNum === 0 || !spec) {
    if (floorReadoutEl)
      floorReadoutEl.textContent = "Нээлттэй 4 давхар · 1, 2, 13, 14";
    if (dockFloorTitleEl)
      dockFloorTitleEl.textContent = "Давхраа сонгоод дотор нь алхаарай";
    if (dockFloorDescEl)
      dockFloorDescEl.textContent = "1, 2, 13, 14-р давхарт зочлох боломжтой";
    if (visitFloorBtn) visitFloorBtn.hidden = true;
  } else {
    if (floorReadoutEl)
      floorReadoutEl.textContent = `${spec.floor}-р давхар · ${spec.name}`;
    if (dockFloorTitleEl)
      dockFloorTitleEl.textContent = `${spec.floor}-р давхар: ${spec.name}`;
    if (dockFloorDescEl) dockFloorDescEl.textContent = spec.tagline;
    if (visitFloorBtn) {
      visitFloorBtn.hidden = false;
      visitFloorBtn.textContent =
        currentMode === "walk" ? "Гаднаас харах" : "Дотор нь алхах";
    }
  }
}

const engine = createTowerWorldEngine(worldCanvas, {
  onFloorChange(floorNum, spec) {
    syncFloorUI(floorNum, spec);
    hoverCard.hidden = true;
    mpClient?.forcePoseSync?.();
  },
  onModeChange(mode) {
    currentMode = mode;
    syncWalkUI();
    syncFloorUI(
      activeFloor,
      activeFloor > 0 ? engine.getFloors()[activeFloor - 1] : null,
    );
  },
  onHoverFloor(spec, clientX, clientY) {
    if (!spec || currentMode === "walk") {
      hoverCard.hidden = true;
      return;
    }
    // Closed floors only have their English placeholder names, so they show the number alone
    hoverName.textContent = spec.locked
      ? `${spec.floor}-р давхар`
      : `${spec.floor}-р давхар · ${spec.name}`;
    hoverStatus.textContent = spec.tagline;
    hoverCard.style.left = `${clientX}px`;
    hoverCard.style.top = `${clientY}px`;
    hoverCard.hidden = false;
  },
  onInteractionPromptChange(promptInfo) {
    if (!interactPromptBtn) return;
    if (!promptInfo) {
      interactPromptBtn.hidden = true;
      return;
    }
    if (interactKeyEl) interactKeyEl.textContent = promptInfo.keyHint || "E";
    if (interactLabelEl)
      interactLabelEl.textContent = promptInfo.label || "Үйлдэл";
    interactPromptBtn.hidden = false;
  },
  onLightingChange(mood) {
    document.body.dataset.mood = mood;
    moodButtons.forEach((b) => {
      b.classList.toggle("is-active", b.dataset.mood === mood);
    });
  },
  onToast(msg) {
    showToast(msg);
  },
  onSplitViewChange(isSplit) {
    splitBtn?.classList.toggle("is-active", isSplit);
    splitBtn?.setAttribute("aria-pressed", isSplit ? "true" : "false");
    if (splitLabels) splitLabels.hidden = !isSplit;
    if (!isSplit) return;
    document
      .querySelectorAll(".floor-btn")
      .forEach((btn) => btn.classList.remove("is-active"));
    if (dockFloorTitleEl)
      dockFloorTitleEl.textContent = "4 давхрыг зэрэг харж байна";
    if (dockFloorDescEl)
      dockFloorDescEl.textContent = "Аль нэг давхар дээр дарж нээнэ";
  },
});

window.__geminIslandEngine = engine;
engine.setMinimapElement(minimap);
window.__geminIslandCam = () => engine.getCameraState();

// One button per open floor (1, 2, 13, 14): the number with the floor's short name under it
const floorSpecs = engine.getFloors();
if (floorButtonsList) {
  floorSpecs.forEach((spec) => {
    if (!spec.featured) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "floor-btn is-featured";
    btn.dataset.floor = String(spec.floor);
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", "false");
    btn.title = `${spec.floor}-р давхар: ${spec.name}`;
    const numberEl = document.createElement("span");
    numberEl.className = "floor-btn-num";
    numberEl.textContent = `${spec.floor}-р давхар`;
    const captionEl = document.createElement("span");
    captionEl.className = "floor-btn-cap";
    captionEl.textContent = spec.short;
    btn.append(numberEl, captionEl);
    btn.addEventListener("click", () => {
      if (currentMode === "walk" && spec.floor !== activeFloor) {
        engine.setActiveFloor(spec.floor, { fromElevator: true });
        showToast(
          `Лифтээр ${spec.floor}-р давхар руу явж байна · ${spec.name}`,
        );
      } else {
        engine.setActiveFloor(spec.floor);
        if (
          explodeSlider &&
          Number(explodeSlider.value) > 0 &&
          currentMode === "walk"
        ) {
          explodeSlider.value = "0";
          engine.setExplodeAmount(0);
        }
      }
    });
    floorButtonsList.appendChild(btn);
  });
}

if (splitLabels) {
  engine.getSplitFloors().forEach((floorNum) => {
    const spec = floorSpecs[floorNum - 1];
    const cell = document.createElement("div");
    cell.className = "split-cell";
    const label = document.createElement("span");
    label.className = "split-label";
    label.textContent = `${spec.floor}-р давхар · ${spec.name}`;
    cell.appendChild(label);
    splitLabels.appendChild(cell);
  });
}

splitBtn?.addEventListener("click", () => {
  engine.setSplitView(!engine.isSplitView());
});

allFloorsBtn?.addEventListener("click", () => {
  engine.setActiveFloor(0);
});

visitFloorBtn?.addEventListener("click", () => {
  if (currentMode === "walk") {
    engine.setMode("orbit");
  } else {
    if (explodeSlider) explodeSlider.value = "0";
    engine.setExplodeAmount(0);
    engine.setMode("walk");
    showToast(walkHint());
  }
});

explodeSlider?.addEventListener("input", () => {
  const pct = Number(explodeSlider.value) / 100;
  engine.setExplodeAmount(pct);
});

moodButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    engine.setLightingMood(btn.dataset.mood || "day");
  });
});

/** Others see the emote on our avatar; we see it in the first-person view moving with the body */
function playEmote(kind) {
  engine.playLocalEmote(kind);
  mpClient?.sendEmote?.(kind);
}

emoteBar?.querySelectorAll(".emote-btn[data-emote]").forEach((btn) => {
  btn.addEventListener("click", () => {
    playEmote(btn.dataset.emote);
    btn.blur(); // Space/Enter must keep moving the player, not press the button again
  });
});

// Auto mode: the character wanders the floor and greets people now and then, without controls
const autoWalkBtn = document.getElementById("auto-walk-btn");
const AUTO_EMOTES = ["wave", "cheer", "jump", "dance"];
let autoEmoteTimer = null;

function scheduleAutoEmote() {
  autoEmoteTimer = window.setTimeout(() => {
    playEmote(AUTO_EMOTES[Math.floor(Math.random() * AUTO_EMOTES.length)]);
    scheduleAutoEmote();
  }, 10000 + Math.random() * 8000);
}

function setAutoWalk(on) {
  autoWalkOn = on;
  engine.setAutoWalk(on);
  autoWalkBtn?.classList.toggle("is-active", on);
  autoWalkBtn?.setAttribute("aria-pressed", on ? "true" : "false");
  window.clearTimeout(autoEmoteTimer);
  autoEmoteTimer = null;
  if (on) scheduleAutoEmote();
}

autoWalkBtn?.addEventListener("click", () => {
  autoFromIdle = false; // chosen by hand: stays on until turned off by hand
  const on = !autoWalkOn;
  setAutoWalk(on);
  showToast(on ? "Авто горим асалаа" : "Авто горим унтарлаа", 1400);
  autoWalkBtn.blur(); // Space/Enter must keep moving the player, not press the button again
});

// Idle visitors: after 30 s without any input, walk in and switch to auto mode so the office feels alive.
// Any input hands control back.
const IDLE_TO_AUTO_MS = 30000;
let idleTimer = null;
let autoFromIdle = false;

function startIdleAuto() {
  if (autoWalkOn || document.visibilityState !== "visible") return restartIdleTimer();
  if (currentMode !== "walk") {
    if (explodeSlider) explodeSlider.value = "0";
    engine.setExplodeAmount(0);
    engine.setMode("walk");
  }
  setAutoWalk(true);
  autoFromIdle = true;
  showToast("Авто горим асалаа · хөдөлгөхөд унтарна", 2200);
}

function restartIdleTimer() {
  window.clearTimeout(idleTimer);
  idleTimer = window.setTimeout(startIdleAuto, IDLE_TO_AUTO_MS);
}

function handleUserActivity() {
  if (autoFromIdle) {
    autoFromIdle = false;
    setAutoWalk(false);
  }
  restartIdleTimer();
}

for (const type of ["pointerdown", "keydown", "wheel", "touchstart"]) {
  window.addEventListener(type, handleUserActivity, { passive: true, capture: true });
}
restartIdleTimer();

function setDockExpanded(expanded) {
  dockExpanded = expanded;
  dockWrap?.classList.toggle("is-collapsed", !dockExpanded);
  dockToggleBtn?.setAttribute("aria-expanded", dockExpanded ? "true" : "false");
  if (dockToggleLabel) {
    dockToggleLabel.textContent = dockExpanded
      ? "Давхруудыг нуух"
      : "Давхруудыг харуулах";
  }
}

dockToggleBtn?.addEventListener("click", () => setDockExpanded(!dockExpanded));

camOrbitBtn?.addEventListener("click", () => {
  engine.setMode("orbit");
});

camWalkBtn?.addEventListener("click", () => {
  if (currentMode === "walk") {
    engine.setMode("orbit");
  } else {
    if (explodeSlider) explodeSlider.value = "0";
    engine.setExplodeAmount(0);
    const f = activeFloor > 0 ? activeFloor : 1;
    engine.setActiveFloor(f, { walkInto: true });
    showToast(walkHint());
  }
});

recenterBtn?.addEventListener("click", () => {
  if (explodeSlider) explodeSlider.value = "0";
  engine.resetCamera();
});

walkEscHintBtn?.addEventListener("click", () => {
  engine.setMode("orbit");
});

interactPromptBtn?.addEventListener("click", (e) => {
  e.stopPropagation();
  engine.triggerActiveInteraction();
});

worldCanvas.addEventListener("pointerleave", () => {
  hoverCard.hidden = true;
});

// Keyboard shortcut H to toggle bottom dock
window.addEventListener("keydown", (e) => {
  if (
    e.target instanceof HTMLInputElement ||
    e.target instanceof HTMLTextAreaElement
  )
    return;
  if (e.key.toLowerCase() === "h") {
    dockToggleBtn?.click();
  }
});

// Character Customizer
function syncAvatarSwatchDot(app) {
  if (!avatarSwatchDot || !app) return;
  const col = app.topColor || app.hatColor || "#4c82d4";
  avatarSwatchDot.style.backgroundColor = col;
}

const characterBuilder = createCharacterBuilderController({
  dialogEl: avatarDialog,
  onChange(app) {
    app = withPortalName(app);
    engine.setLocalAppearance(app);
    syncAvatarSwatchDot(app);
  },
  onSave(app) {
    app = withPortalName(app);
    engine.setLocalAppearance(app);
    syncAvatarSwatchDot(app);
    mpClient?.sendProfile?.(app);
  },
});

// Set before the multiplayer client starts, so the first "hello" already carries the name
if (portalName) {
  engine.setLocalAppearance(withPortalName(engine.getLocalAppearance()));
  const nameInput = avatarDialog?.querySelector(".cb-name-input");
  if (nameInput) {
    nameInput.readOnly = true;
    nameInput.title = "Нэр MCS аккаунтаас ирнэ";
  }
}

syncAvatarSwatchDot(engine.getLocalAppearance());

avatarBtn?.addEventListener("click", () => {
  avatarBtn.blur();
  hoverCard.hidden = true;
  resetWalkJoystick();
  engine.releaseWalkPointerLock();
  characterBuilder.open(engine.getLocalAppearance());
});

// Mobile Walk Joystick
function updateWalkJoystickFromPoint(clientX, clientY) {
  if (!walkJoystick) return;
  const rect = walkJoystick.getBoundingClientRect();
  const cx = rect.left + rect.width * 0.5;
  const cy = rect.top + rect.height * 0.5;
  const maxPx = Math.max(24, rect.width * 0.31);
  const dx = clientX - cx;
  const dy = clientY - cy;
  const dist = Math.hypot(dx, dy);
  const clampedPx = Math.min(maxPx, dist);
  const ux = dist > 1e-4 ? dx / dist : 0;
  const uy = dist > 1e-4 ? dy / dist : 0;
  const maxSvg = 34;
  walkJoystickKnob?.setAttribute(
    "transform",
    `translate(${(ux * (clampedPx / maxPx) * maxSvg).toFixed(1)} ${(uy * (clampedPx / maxPx) * maxSvg).toFixed(1)})`,
  );
  const rawMag = clampedPx / maxPx;
  const eff = rawMag <= 0.08 ? 0 : (rawMag - 0.08) / 0.92;
  const moveRight = ux * eff;
  const moveFwd = -uy * eff;
  walkJoyUp?.classList.toggle("is-lit", moveFwd > 0.28);
  walkJoyDown?.classList.toggle("is-lit", moveFwd < -0.28);
  walkJoyLeft?.classList.toggle("is-lit", moveRight < -0.28);
  walkJoyRight?.classList.toggle("is-lit", moveRight > 0.28);
  engine.setJoystickInput(moveRight, moveFwd);
}

if (walkJoystick) {
  walkJoystick.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (joyPointerId !== null) return;
    joyPointerId = e.pointerId;
    walkJoystick.setPointerCapture?.(e.pointerId);
    updateWalkJoystickFromPoint(e.clientX, e.clientY);
  });
  walkJoystick.addEventListener("pointermove", (e) => {
    if (joyPointerId !== e.pointerId) return;
    e.stopPropagation();
    e.preventDefault();
    updateWalkJoystickFromPoint(e.clientX, e.clientY);
  });
  const endJoy = (e) => {
    if (joyPointerId !== e.pointerId) return;
    e.stopPropagation();
    resetWalkJoystick();
  };
  walkJoystick.addEventListener("pointerup", endJoy);
  walkJoystick.addEventListener("pointercancel", endJoy);
  walkJoystick.addEventListener("lostpointercapture", endJoy);
}

window.addEventListener(
  "pointerdown",
  (e) => {
    if (e.pointerType === "touch" && !sawTouchInput) {
      sawTouchInput = true;
      syncWalkUI();
    }
  },
  { passive: true },
);

window.addEventListener("resize", syncWalkUI);

// Multiplayer Peer Presence Sync
function updateOnlinePill(count) {
  if (!onlinePill || typeof count !== "number" || count < 1) {
    if (onlinePill) onlinePill.hidden = true;
    return;
  }
  if (onlineCountEl)
    onlineCountEl.textContent = String(Math.max(1, Math.trunc(count)));
  onlinePill.hidden = false;
}

// Who is online: the count opens a list of names; tapping someone on a floor walks you up to them
const onlineList = document.getElementById("online-list");
let onlineListTimer = null;

function renderOnlineList() {
  if (!onlineList) return;
  const players = engine
    .getOnlinePlayers()
    .sort((a, b) => a.name.localeCompare(b.name, "mn"));
  const rows = [];

  const selfRow = document.createElement("div");
  selfRow.className = "online-list-item";
  const selfName = document.createElement("span");
  selfName.className = "online-list-name";
  selfName.textContent = `${engine.getLocalAppearance()?.name || "Та"} (та)`;
  selfRow.append(selfName);
  rows.push(selfRow);

  for (const player of players) {
    const row = document.createElement(player.floor ? "button" : "div");
    row.className = "online-list-item";
    const name = document.createElement("span");
    name.className = "online-list-name";
    name.textContent = player.name || "Зочин";
    const where = document.createElement("span");
    where.className = "online-list-where";
    where.textContent = player.floor ? `${player.floor}-р давхар` : "Гаднаас харж байна";
    row.append(name, where);
    if (player.floor) {
      row.type = "button";
      row.title = `${player.name || "Зочин"}-ийн өмнө очих`;
      row.addEventListener("click", () => {
        if (autoWalkOn) setAutoWalk(false);
        if (engine.goToPlayer(player.id)) setOnlineListOpen(false);
        else showToast("Энэ хүн давхраас гарсан байна", 1600);
      });
    }
    rows.push(row);
  }
  onlineList.replaceChildren(...rows);
}

function setOnlineListOpen(open) {
  if (!onlineList) return;
  onlineList.hidden = !open;
  onlinePill?.setAttribute("aria-expanded", open ? "true" : "false");
  window.clearInterval(onlineListTimer);
  onlineListTimer = null;
  if (open) {
    renderOnlineList();
    // Floors change as people walk around: keep the list fresh while it is open
    onlineListTimer = window.setInterval(renderOnlineList, 2000);
  }
}

onlinePill?.addEventListener("click", (event) => {
  event.stopPropagation();
  setOnlineListOpen(onlineList?.hidden ?? false);
});

document.addEventListener("click", (event) => {
  if (onlineList && !onlineList.hidden && !onlineList.contains(event.target)) {
    setOnlineListOpen(false);
  }
});

function startMultiplayer() {
  mpClient = createMultiplayerClient({
    multiplayerEnabled: true,
    getLocalPose: () => engine.getLocalMultiplayerPose(),
    getLocalProfile: () => engine.getLocalAppearance(),
    onWelcome(msg) {
      engine.syncMultiplayerWelcome(msg?.players || []);
      if (typeof msg?.onlineCount === "number") updateOnlinePill(msg.onlineCount);
    },
    onPeerJoin(player, msg) {
      engine.upsertRemotePlayer(player);
      if (typeof msg?.onlineCount === "number") updateOnlinePill(msg.onlineCount);
    },
    onPeerPose(poseMsg) {
      engine.updateRemotePlayerPose(poseMsg);
    },
    onPeerProfile(profileMsg) {
      engine.updateRemotePlayerProfile(profileMsg);
    },
    onPeerEmote(emoteMsg) {
      engine.triggerRemotePlayerEmote(emoteMsg);
    },
    onPeerLeave(id, msg) {
      engine.removeRemotePlayer(id);
      if (typeof msg?.onlineCount === "number") updateOnlinePill(msg.onlineCount);
    },
    onOnlineCountChange: updateOnlinePill,
  });
}

// One player per browser: the newest tab takes over, older tabs drop their connection so the
// same person is not shown twice. The older tab can take it back with the dialog's button.
const tabTakenDialog = document.getElementById("tab-taken-dialog");
const officeTabs =
  typeof BroadcastChannel === "function" ? new BroadcastChannel("virtual-office-tabs") : null;

function claimThisTab() {
  if (!mpClient) startMultiplayer();
  officeTabs?.postMessage("takeover");
}

officeTabs?.addEventListener("message", (event) => {
  if (event.data !== "takeover" || !mpClient) return;
  mpClient.dispose();
  mpClient = null;
  engine.syncMultiplayerWelcome([]);
  updateOnlinePill(0);
  tabTakenDialog?.showModal?.();
});

document.getElementById("tab-taken-continue")?.addEventListener("click", () => {
  tabTakenDialog?.close();
  claimThisTab();
});

claimThisTab();

syncWalkUI();
syncFloorUI(0, null);
