import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

import { SoundEngine } from "./audio.js?v=5";
import { createVolumeNoiseTexture } from "./noise3d.js";
import { createBombAssembly } from "./bomb.js";
import { createFloorAndCrater } from "./crater.js";
import { createVFXSystem } from "./vfx.js?v=5";
import { createRangeGame } from "./game.js?v=5";

const container = document.getElementById("canvas-container");
const actionBtn = document.getElementById("actionBtn");
const actionLabel = document.getElementById("actionLabel");
const rangeBtn = document.getElementById("rangeBtn");
const rangeLabel = document.getElementById("rangeLabel");
const gravBtn = document.getElementById("gravBtn");
const gravLabel = document.getElementById("gravLabel");
const gameStatsEl = document.getElementById("gameStats");
const waveValEl = document.getElementById("waveVal");
const scoreValEl = document.getElementById("scoreVal");
const bestValEl = document.getElementById("bestVal");
const calloutLayer = document.getElementById("callouts");
const statusEl = document.getElementById("status");
const flashEl = document.getElementById("flash");
const soundBtn = document.getElementById("soundBtn");
const soundLabel = document.getElementById("soundLabel");
const soundIconOff = document.getElementById("soundIconOff");
const soundIconOn = document.getElementById("soundIconOn");
const detCounter = document.getElementById("detCounter");

const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
const VOID_HEX = 0x06070a;

// --- Renderer ---
const renderer = new THREE.WebGLRenderer({
  antialias: false, // EffectComposer MSAA owns anti-aliasing
  powerPreference: "high-performance",
});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobile ? 1.25 : 1.5));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

// --- Scene & Telephoto Studio Camera (34 deg FOV for weighty museum sculpture look) ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(VOID_HEX);
scene.fog = new THREE.FogExp2(VOID_HEX, 0.024);

const DEFAULT_CAM_POS = new THREE.Vector3(0.45, 1.55, 8.8);
const DEFAULT_CAM_TARGET = new THREE.Vector3(0.0, -0.05, 0.0);
const RANGE_CAM_POS = new THREE.Vector3(0.0, 4.35, 12.6);
const RANGE_CAM_TARGET = new THREE.Vector3(0.0, 0.25, -2.6);

const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.1, 160);
camera.position.copy(DEFAULT_CAM_POS);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 3.6;
controls.maxDistance = 26.0;
controls.maxPolarAngle = Math.PI * 0.485;
controls.target.copy(DEFAULT_CAM_TARGET);

// --- Studio Chiaroscuro Light Rig (Balanced Dark Oiled Iron + Wide Softbox Shadow Penumbra) ---
scene.add(new THREE.HemisphereLight(0x465c82, 0x06080c, 0.32));

const keyLight = new THREE.DirectionalLight(0xffe9d0, 2.75);
keyLight.position.set(4.8, 7.8, 4.4);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024); // Wider soft PCF kernel for progressive studio shadow penumbra
keyLight.shadow.camera.near = 1.0;
keyLight.shadow.camera.far = 22.0;
keyLight.shadow.camera.left = -4.8;
keyLight.shadow.camera.right = 4.8;
keyLight.shadow.camera.top = 4.8;
keyLight.shadow.camera.bottom = -4.8;
keyLight.shadow.bias = -0.00045;
keyLight.shadow.radius = 12.0;
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0x78b2f8, 2.25);
rimLight.position.set(-5.4, 3.8, -4.8);
scene.add(rimLight);

// Restrained front fill & lower-right rim kicker (keeps iron deep oiled black across idle, closeup & armed!)
const frontFill = new THREE.DirectionalLight(0x9fb5d6, 0.24);
frontFill.position.set(0.8, 2.2, 6.0);
scene.add(frontFill);

const lowerRightKicker = new THREE.DirectionalLight(0x6480ad, 0.48);
lowerRightKicker.position.set(4.6, -0.45, -3.4);
scene.add(lowerRightKicker);

const explosionLight = new THREE.PointLight(0xffcb82, 0, 14.5, 1.9);
explosionLight.position.set(0, 0.25, 0);
scene.add(explosionLight);

// --- Load Local CC0 Poly Haven HDRI + Active PBR Texture Sets ---
let hdriReady = false;
let pendingTextures = 0;

const pmrem = new THREE.PMREMGenerator(renderer);
pmrem.compileEquirectangularShader();

new RGBELoader().load(
  "./assets/studio_small_08_256.hdr",
  (hdr) => {
    const envRT = pmrem.fromEquirectangular(hdr);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.70;
    hdr.dispose();
    pmrem.dispose();
    hdriReady = true;
    renderFrame();
  },
  undefined,
  (err) => {
    console.warn("HDRI load fallback:", err);
    hdriReady = true;
  }
);

const texLoader = new THREE.TextureLoader();
function loadTex(path) {
  pendingTextures += 1;
  const t = texLoader.load(
    path,
    () => {
      pendingTextures = Math.max(0, pendingTextures - 1);
      if (pendingTextures === 0 && hdriReady) renderFrame();
    },
    undefined,
    () => { pendingTextures = Math.max(0, pendingTextures - 1); }
  );
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}

const textures = {
  floorDiff: loadTex("./assets/floor_diff.webp"),
  floorArm: loadTex("./assets/floor_arm.webp"),
  floorNor: loadTex("./assets/floor_nor.webp"),
  ropeDiff: loadTex("./assets/rope_diff.webp"),
  ropeArm: loadTex("./assets/rope_arm.webp"),
  ropeNor: loadTex("./assets/rope_nor.webp"),
};

// --- Fast Pre-baked Seamless 32^3 Hardware Volume Noise Texture (<10ms CPU startup!) ---
const noise3D = createVolumeNoiseTexture(32);

// --- Scene Assemblies ---
const floorCrater = createFloorAndCrater(textures, noise3D);
scene.add(floorCrater.group);

const bomb = createBombAssembly(textures, noise3D);
scene.add(bomb.group);

const vfx = createVFXSystem(scene, floorCrater.floorY, noise3D);

// --- Trajectory Aiming Arc + Landing Reticle (shown while grabbing/aiming bomb) ---
const TRAJ_DOT_COUNT = 18;
const trajGroup = new THREE.Group();
trajGroup.visible = false;
scene.add(trajGroup);

const trajDotGeo = new THREE.SphereGeometry(0.042, 8, 8);
const trajDotMat = new THREE.MeshBasicMaterial({
  color: 0xff8c3c,
  transparent: true,
  opacity: 0.78,
  toneMapped: false,
});
const trajDots = [];
for (let i = 0; i < TRAJ_DOT_COUNT; i++) {
  const m = new THREE.Mesh(trajDotGeo, trajDotMat);
  m.scale.setScalar(1.0 - (i / TRAJ_DOT_COUNT) * 0.55);
  trajGroup.add(m);
  trajDots.push(m);
}

const landingRing = new THREE.Mesh(
  new THREE.RingGeometry(0.48, 0.56, 36),
  new THREE.MeshBasicMaterial({
    color: 0xff8c3c,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
);
landingRing.rotation.x = -Math.PI / 2;
landingRing.position.y = floorCrater.floorY + 0.015;
trajGroup.add(landingRing);

// Generous invisible grab sphere around bomb so catching it mid-bounce feels effortless
const grabSphere = new THREE.Mesh(
  new THREE.SphereGeometry(1.12, 12, 12),
  new THREE.MeshBasicMaterial({ visible: false })
);
bomb.group.add(grabSphere);

// --- Multisampled HDR EffectComposer + Offscreen Volumetric Pyro Composite + Restrained Bloom ---
const renderTarget = new THREE.WebGLRenderTarget(
  window.innerWidth,
  window.innerHeight,
  {
    type: THREE.HalfFloatType,
    samples: isMobile ? 0 : 2,
  }
);

// Offscreen 0.40x target for the hardware-texture volumetric raymarcher -> locked 60+ FPS!
const volScale = isMobile ? 0.32 : 0.40;
const volTarget = new THREE.WebGLRenderTarget(
  Math.max(1, Math.round(window.innerWidth * volScale)),
  Math.max(1, Math.round(window.innerHeight * volScale)),
  {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  }
);

const VolCompositeShader = {
  uniforms: {
    tDiffuse: { value: null },
    tVol: { value: volTarget.texture },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tVol;
    varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec4 vol = texture2D(tVol, vUv);
      // Premultiplied alpha composite directly in linear HDR space (feeds cleanly into UnrealBloomPass!)
      gl_FragColor = vec4(base.rgb * (1.0 - vol.a) + vol.rgb, base.a);
    }
  `,
};

const composer = new EffectComposer(renderer, renderTarget);
composer.addPass(new RenderPass(scene, camera));

const volCompositePass = new ShaderPass(VolCompositeShader);
volCompositePass.uniforms.tVol.value = volTarget.texture;
volCompositePass.enabled = false;
composer.addPass(volCompositePass);

const prevClearColor = new THREE.Color();
function renderFrame() {
  if (vfx.isVolumetricActive()) {
    const prevAlpha = renderer.getClearAlpha();
    renderer.getClearColor(prevClearColor);
    renderer.setRenderTarget(volTarget);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(vfx.volScene, camera);
    renderer.setRenderTarget(null);
    renderer.setClearColor(prevClearColor, prevAlpha);
    volCompositePass.enabled = true;
  } else {
    volCompositePass.enabled = false;
  }
  composer.render();
}

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth * 0.5, window.innerHeight * 0.5),
  0.26, // restrained cinematic bloom
  0.38, // tight halo radius
  1.26  // strictly HDR embers, sparks & hottest fire veins only
);
composer.addPass(bloomPass);

const CinematicShockShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uAspect: { value: window.innerWidth / window.innerHeight },
    uShockCenter: { value: new THREE.Vector2(0.5, 0.5) },
    uShockProgress: { value: 0.0 },
    uShockStrength: { value: 0.0 },
    uChroma: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uAspect;
    uniform vec2 uShockCenter;
    uniform float uShockProgress;
    uniform float uShockStrength;
    uniform float uChroma;
    varying vec2 vUv;

    float rand(vec2 co) {
      return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 uv = vUv;
      vec2 offset = vec2(0.0);

      if (uShockStrength > 0.001) {
        vec2 diff = uv - uShockCenter;
        vec2 aspectDiff = vec2(diff.x * uAspect, diff.y);
        float dist = length(aspectDiff);
        float radius = uShockProgress * 1.15;
        float band = 0.065;
        float ring = exp(-pow((dist - radius) / band, 2.0));
        vec2 dir = dist > 0.0001 ? normalize(diff) : vec2(0.0);
        offset = dir * ring * uShockStrength * 0.014;
      }

      vec2 fromCenter = uv - 0.5;
      vec2 chromaShift = fromCenter * uChroma + offset * 0.04;
      float r = texture2D(tDiffuse, clamp(uv + offset + chromaShift, 0.001, 0.999)).r;
      float g = texture2D(tDiffuse, clamp(uv + offset, 0.001, 0.999)).g;
      float b = texture2D(tDiffuse, clamp(uv + offset - chromaShift, 0.001, 0.999)).b;
      vec3 col = vec3(r, g, b);

      float vig = 1.0 - dot(fromCenter * 1.10, fromCenter * 1.10) * 0.28;
      col *= clamp(vig, 0.70, 1.0);
      float grain = (rand(uv * 2.0 + fract(uTime)) - 0.5) * 0.008;
      col += grain;

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};
const cinematicPass = new ShaderPass(CinematicShockShader);
composer.addPass(cinematicPass);
composer.addPass(new OutputPass());

// --- Audio, Range Mini-Game & State Machine ---
const sound = new SoundEngine();

const rangeGame = createRangeGame({
  scene,
  floorY: floorCrater.floorY,
  vfx,
  sound,
  camera,
  calloutLayer,
  onHudUpdate: ({ active, score, best, wave }) => {
    gameStatsEl.classList.toggle("visible", active);
    waveValEl.textContent = String(wave).padStart(2, "0");
    scoreValEl.textContent = String(score).padStart(4, "0");
    bestValEl.textContent = String(best).padStart(4, "0");
  },
});

soundBtn.addEventListener("click", () => {
  const on = sound.toggle();
  soundBtn.classList.toggle("active", on);
  soundBtn.setAttribute("aria-pressed", String(on));
  soundLabel.textContent = on ? "SOUND ON" : "SOUND OFF";
  soundIconOff.style.display = on ? "none" : "block";
  soundIconOn.style.display = on ? "block" : "none";
  if (on && state === "burning") sound.startFuse();
});

let state = "idle"; // "idle" | "burning" | "exploded"
let craterActive = false;
let fuseProgress = 1.0;
const FUSE_DURATION = 2.6;
let expTime = 0;
let shake = 0;
let userOrbited = false;
let lowGravity = false;
let detonations = Number(localStorage.getItem("slop_booms") || "0");

// --- 3D Bomb Throw Physics State (Slingshot Pull-Back Aiming) ---
const bombVel = new THREE.Vector3();
const bombAngVel = new THREE.Vector3();
let isDraggingBomb = false;
let isBombMoving = false;
let dragStartPos = new THREE.Vector2();
let dragCurrPos = new THREE.Vector2();
let dragAnchorWorld = new THREE.Vector3();
let dragDistPx = 0;
let launchPreviewVel = new THREE.Vector3();
const ARENA_LIMIT = 18.5;

function getGravity() {
  return lowGravity ? -5.8 : -21.0;
}

controls.addEventListener("start", () => { userOrbited = true; });

function formatCount(n) {
  return String(n).padStart(3, "0");
}
detCounter.textContent = formatCount(detonations);

const blastOrigin = new THREE.Vector3(0, -0.25, 0);
const projVec = new THREE.Vector3();
const tipLocal = new THREE.Vector3();
const tipWorld = new THREE.Vector3();

// Cinematic blast framing pull-back (keeps 0.78s mushroom cap 12%+ below top HUD & base cleanly ABOVE bottom nav!)
const blastCamStartPos = new THREE.Vector3();
const blastCamStartTarget = new THREE.Vector3();
const blastCamGoalPos = new THREE.Vector3();
const blastCamGoalTarget = new THREE.Vector3();

function lightFuse() {
  if (state !== "idle") return;
  state = "burning";
  bomb.fuseUniforms.uArmed.value = 1.0;
  bomb.coalMesh.visible = true;
  bomb.fuseCurve.getPointAt(fuseProgress, tipLocal);
  bomb.coalMesh.position.copy(tipLocal);
  bomb.emberLight.position.copy(tipLocal);
  bomb.coalMesh.getWorldPosition(tipWorld);
  vfx.emitIgnitionBurst(tipWorld);

  sound.startFuse();
  actionBtn.classList.add("armed");
  actionLabel.textContent = "DETONATE";
  statusEl.textContent = "FUSE IGNITED · THROW OR DETONATE";
}

function triggerExplosion() {
  isDraggingBomb = false;
  controls.enabled = true;
  trajGroup.visible = false;

  const isAirburst = bomb.group.position.y > bomb.baseCenterY + 0.45;
  blastOrigin.copy(bomb.group.position);

  state = "exploded";
  expTime = 0;
  shake = 0.28;
  userOrbited = false;
  detonations += 1;
  localStorage.setItem("slop_booms", String(detonations));
  detCounter.textContent = formatCount(detonations);

  sound.playExplosion();
  bomb.group.visible = false;
  bomb.coalMesh.visible = false;
  bomb.emberLight.intensity = 0;

  // Only reveal the center sculpted crater + pit glow when detonated near origin
  craterActive = Math.hypot(blastOrigin.x, blastOrigin.z) < 2.2 && !isAirburst;
  if (craterActive) {
    floorCrater.revealCrater();
  }

  explosionLight.position.set(blastOrigin.x, blastOrigin.y + 0.5, blastOrigin.z);
  vfx.triggerBlast(blastOrigin);
  rangeGame.evaluateBlast(blastOrigin, { radius: 3.3, isAirburst });

  // Pull back slightly in sandbox mode; keep steady arena framing in Range Mode
  blastCamStartPos.copy(camera.position);
  blastCamStartTarget.copy(controls.target);
  if (rangeGame.isActive()) {
    blastCamGoalPos.copy(camera.position);
    blastCamGoalTarget.copy(controls.target);
  } else {
    const viewDir = new THREE.Vector3().subVectors(camera.position, controls.target).normalize();
    blastCamGoalPos.copy(camera.position).addScaledVector(viewDir, 2.8);
    blastCamGoalPos.y = Math.max(blastCamGoalPos.y, 2.35);
    blastCamGoalTarget.set(blastOrigin.x * 0.4, 0.05, blastOrigin.z * 0.4);
  }

  explosionLight.intensity = 34;
  flashEl.style.opacity = "0.62";
  setTimeout(() => { flashEl.style.opacity = "0"; }, 110);

  projVec.copy(blastOrigin).project(camera);
  cinematicPass.uniforms.uShockCenter.value.set(projVec.x * 0.5 + 0.5, projVec.y * 0.5 + 0.5);
  cinematicPass.uniforms.uShockProgress.value = 0.0;
  cinematicPass.uniforms.uShockStrength.value = 0.72;
  cinematicPass.uniforms.uChroma.value = 0.0018;

  actionBtn.classList.remove("armed");
  actionBtn.classList.add("hidden-cta");
  actionLabel.textContent = "REARM";
  statusEl.textContent = isAirburst ? "AIRBURST DETONATION" : "DETONATED";
}

function resetBomb(keepCamera = false) {
  sound.stopFuse();
  state = "idle";
  craterActive = false;
  fuseProgress = 1.0;
  isDraggingBomb = false;
  isBombMoving = false;
  controls.enabled = true;
  trajGroup.visible = false;
  bombVel.set(0, 0, 0);
  bombAngVel.set(0, 0, 0);

  bomb.fuseUniforms.uBurnT.value = 1.0;
  bomb.fuseUniforms.uArmed.value = 0.0;
  bomb.coalMesh.visible = false;
  bomb.emberLight.intensity = 0;
  bomb.group.visible = true;
  bomb.group.position.set(0, bomb.baseCenterY + (rangeGame.isActive() ? 0.65 : 0), rangeGame.isActive() ? 1.8 : 0);
  bomb.group.rotation.set(0, 0, 0);
  if (rangeGame.isActive()) {
    isBombMoving = true; // crisp drop-in onto launch pad
    bombVel.set(0, -1.5, 0);
  }

  explosionLight.intensity = 0;
  cinematicPass.uniforms.uShockStrength.value = 0.0;
  cinematicPass.uniforms.uChroma.value = 0.0;
  floorCrater.resetFloor();
  vfx.reset();

  if (!keepCamera) {
    if (rangeGame.isActive()) {
      camera.position.copy(RANGE_CAM_POS);
      controls.target.copy(RANGE_CAM_TARGET);
    } else {
      camera.position.copy(DEFAULT_CAM_POS);
      controls.target.copy(DEFAULT_CAM_TARGET);
    }
    controls.update();
  }

  actionBtn.classList.remove("armed");
  actionBtn.classList.remove("hidden-cta");
  actionLabel.textContent = "LIGHT FUSE";
  statusEl.textContent = rangeGame.isActive()
    ? "PULL BACK ON BOMB TO AIM & THROW · SPACE FOR AIRBURST"
    : "PULL BACK ON BOMB TO THROW · CLICK TO ARM";
}

actionBtn.addEventListener("click", () => {
  if (state === "idle") lightFuse();
  else if (state === "burning") triggerExplosion();
  else resetBomb();
});

function toggleRangeMode() {
  if (rangeGame.isActive()) {
    rangeGame.stop();
    rangeBtn.classList.remove("active");
    rangeLabel.textContent = "PLAY TARGETS";
    resetBomb(false);
  } else {
    rangeGame.start();
    rangeBtn.classList.add("active");
    rangeLabel.textContent = "EXIT TARGETS";
    resetBomb(false);
  }
}

function toggleLowGravity() {
  lowGravity = !lowGravity;
  gravBtn.classList.toggle("active", lowGravity);
  gravLabel.textContent = lowGravity ? "GRAVITY: MOON" : "GRAVITY: EARTH";
}

rangeBtn.addEventListener("click", toggleRangeMode);
gravBtn.addEventListener("click", toggleLowGravity);

window.addEventListener("keydown", (e) => {
  if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
  if (e.code === "Space") {
    e.preventDefault();
    if (state === "idle") lightFuse();
    else if (state === "burning") triggerExplosion();
    else resetBomb(rangeGame.isActive());
  } else if (e.key === "r" || e.key === "R") {
    resetBomb(rangeGame.isActive());
  } else if (e.key === "g" || e.key === "G") {
    toggleRangeMode();
  } else if (e.key === "m" || e.key === "M") {
    toggleLowGravity();
  }
});

// --- Slingshot Grab, Aim, Throw & Juggle Pointer Controls ---
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const camRight = new THREE.Vector3();
const camForwardFlat = new THREE.Vector3();
const camDir = new THREE.Vector3();

function setPointerFromEvent(e) {
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
}

function isPointerOnBomb(e) {
  setPointerFromEvent(e);
  raycaster.setFromCamera(pointer, camera);
  return raycaster.intersectObjects([bomb.shellMesh, grabSphere], false).length > 0;
}

function computeSlingshotVelocity(pullX, pullY) {
  // pullX = startX - currX, pullY = currY - startY (pulling DOWN on screen = positive forward power!)
  camera.getWorldDirection(camDir);
  camForwardFlat.set(camDir.x, 0, camDir.z).normalize();
  camRight.crossVectors(camForwardFlat, THREE.Object3D.DEFAULT_UP).normalize();

  const power = Math.hypot(pullX, pullY);
  if (power < 14) {
    return new THREE.Vector3(0, 0, 0);
  }
  const scale = lowGravity ? 0.032 : 0.058;
  const side = THREE.MathUtils.clamp(pullX * scale * 0.95, -13.5, 13.5);
  // Pull down -> throw forward into arena; pull up -> toss backward
  const fwd = THREE.MathUtils.clamp(pullY * scale * 1.15, -8.5, lowGravity ? 12.5 : 19.5);
  const up = THREE.MathUtils.clamp(
    (lowGravity ? 2.6 : 4.2) + power * (lowGravity ? 0.018 : 0.032),
    2.2,
    lowGravity ? 8.2 : 13.0
  );

  return new THREE.Vector3()
    .addScaledVector(camRight, side)
    .addScaledVector(camForwardFlat, fwd)
    .add(new THREE.Vector3(0, up, 0));
}

function updateTrajectoryPreview(startPos, vel) {
  const g = getGravity();
  const simPos = startPos.clone();
  const simVel = vel.clone();
  const stepDt = 0.055;
  let landed = false;
  const landPos = startPos.clone();

  for (let i = 0; i < TRAJ_DOT_COUNT; i++) {
    simVel.y += g * stepDt;
    simPos.addScaledVector(simVel, stepDt);
    if (!landed && simPos.y <= bomb.baseCenterY) {
      landed = true;
      landPos.set(simPos.x, floorCrater.floorY + 0.02, simPos.z);
    }
    trajDots[i].visible = !landed;
    trajDots[i].position.copy(simPos);
  }
  landingRing.visible = landed;
  if (landed) {
    landingRing.position.copy(landPos);
  }
}

// Use capture: true so we intercept bomb grabs BEFORE OrbitControls can capture the pointer!
renderer.domElement.addEventListener("pointerdown", (e) => {
  if (state === "exploded") return;
  if (!isPointerOnBomb(e)) return;

  e.stopImmediatePropagation();
  e.preventDefault();

  isDraggingBomb = true;
  isBombMoving = false;
  controls.enabled = false;
  dragStartPos.set(e.clientX, e.clientY);
  dragCurrPos.set(e.clientX, e.clientY);
  dragAnchorWorld.copy(bomb.group.position);
  dragDistPx = 0;
  bombVel.set(0, 0, 0);
  bombAngVel.set(0, 0, 0);
  container.style.cursor = "grabbing";
}, { capture: true });

window.addEventListener("pointermove", (e) => {
  if (!isDraggingBomb) {
    if (state !== "exploded") {
      container.style.cursor = isPointerOnBomb(e) ? "grab" : "";
    }
    return;
  }

  dragCurrPos.set(e.clientX, e.clientY);
  const pullX = dragStartPos.x - dragCurrPos.x;
  const pullY = dragCurrPos.y - dragStartPos.y;
  dragDistPx = Math.hypot(pullX, pullY);

  // Pull bomb slightly back along aim vector for tactile slingshot feedback
  camera.getWorldDirection(camDir);
  camForwardFlat.set(camDir.x, 0, camDir.z).normalize();
  camRight.crossVectors(camForwardFlat, THREE.Object3D.DEFAULT_UP).normalize();
  const pullBack = Math.min(1.0, dragDistPx / 180);
  bomb.group.position
    .copy(dragAnchorWorld)
    .addScaledVector(camRight, -THREE.MathUtils.clamp(pullX * 0.004, -0.75, 0.75))
    .addScaledVector(camForwardFlat, -THREE.MathUtils.clamp(pullY * 0.0045, -0.45, 0.95));
  bomb.group.position.y = Math.max(bomb.baseCenterY, dragAnchorWorld.y + pullBack * 0.35);

  if (dragDistPx > 14) {
    launchPreviewVel.copy(computeSlingshotVelocity(pullX, pullY));
    trajGroup.visible = true;
    updateTrajectoryPreview(bomb.group.position, launchPreviewVel);
    statusEl.textContent = "RELEASE TO THROW · AIM WITH ARC";
  } else {
    trajGroup.visible = false;
  }
});

window.addEventListener("pointerup", () => {
  if (!isDraggingBomb) return;
  isDraggingBomb = false;
  controls.enabled = true;
  trajGroup.visible = false;
  container.style.cursor = "";

  const pullX = dragStartPos.x - dragCurrPos.x;
  const pullY = dragCurrPos.y - dragStartPos.y;

  if (dragDistPx <= 14) {
    bomb.group.position.copy(dragAnchorWorld);
    if (state === "idle") {
      if (bomb.group.position.y > bomb.baseCenterY + 0.25) {
        isBombMoving = true;
        bombVel.set((Math.random() - 0.5) * 2.2, lowGravity ? 5.2 : 9.2, (Math.random() - 0.5) * 1.6);
        bombAngVel.set((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);
        sound.playBounce(0.75);
        vfx.emitSparksAt(bomb.group.position, 14, 1.2, 4.8);
      } else {
        lightFuse();
      }
    } else if (state === "burning") {
      triggerExplosion();
    }
    return;
  }

  // Launch bomb along exact slingshot arc!
  const v = computeSlingshotVelocity(pullX, pullY);
  bombVel.copy(v);
  bombAngVel.set(-v.z * 0.75, (Math.random() - 0.5) * 4.5, v.x * 0.75);
  isBombMoving = true;
  sound.playThrow();
  statusEl.textContent = state === "burning" ? "IN FLIGHT · SPACE FOR AIRBURST" : "IN FLIGHT · CLICK BOMB TO JUGGLE";

  if (rangeGame.isActive() && state === "idle" && v.length() > 2.2) {
    lightFuse();
  }
});

// Debug hook for automated Playwright visual QA screenshots
let simElapsed = 0;
let qaPaused = false;
window.__slopDebug = {
  isReady() {
    return hdriReady && pendingTextures === 0;
  },
  renderNow() {
    controls.update();
    renderFrame();
  },
  pause() { qaPaused = true; },
  resume() { qaPaused = false; },
  setCamera(x, y, z, tx = 0, ty = 0, tz = 0) {
    userOrbited = true;
    camera.position.set(x, y, z);
    controls.target.set(tx, ty, tz);
    controls.update();
    renderFrame();
  },
  resetCamera() {
    userOrbited = false;
    camera.position.copy(DEFAULT_CAM_POS);
    controls.target.copy(DEFAULT_CAM_TARGET);
    controls.update();
    renderFrame();
  },
  armAndStep(seconds) {
    if (state === "idle") lightFuse();
    const steps = Math.max(1, Math.round(seconds / 0.033));
    for (let i = 0; i < steps; i++) stepFrame(0.033);
    controls.update();
    renderFrame();
  },
  detonateAndStepTo(targetExpSeconds) {
    if (state !== "exploded") triggerExplosion();
    flashEl.style.opacity = "0";
    while (expTime < targetExpSeconds) {
      stepFrame(0.033);
    }
    controls.update();
    renderFrame();
  },
  getState: () => ({ state, expTime, fuseProgress }),
};

// Compile main scene immediately; defer volumetric explosion shader compile off the critical first-paint path!
renderer.compile(scene, camera);
setTimeout(() => { renderer.compile(vfx.volScene, camera); }, 450);

const clock = new THREE.Clock();

function stepBombPhysics(dt) {
  if (isDraggingBomb || !isBombMoving || state === "exploded") return;
  const g = getGravity();
  bombVel.y += g * dt;
  bomb.group.position.addScaledVector(bombVel, dt);
  bomb.group.rotation.x += bombAngVel.x * dt;
  bomb.group.rotation.y += bombAngVel.y * dt;
  bomb.group.rotation.z += bombAngVel.z * dt;

  // Floor bounce with sparks + iron thud
  if (bomb.group.position.y <= bomb.baseCenterY) {
    bomb.group.position.y = bomb.baseCenterY;
    const impactSpeed = Math.abs(bombVel.y);
    if (impactSpeed > 1.35) {
      bombVel.y = impactSpeed * (lowGravity ? 0.58 : 0.44);
      bombVel.x *= 0.80;
      bombVel.z *= 0.80;
      bombAngVel.multiplyScalar(0.76);
      const intensity = Math.min(1, impactSpeed / 12.0);
      sound.playBounce(intensity);
      if (impactSpeed > 3.2) {
        vfx.emitSparksAt(
          new THREE.Vector3(bomb.group.position.x, floorCrater.floorY + 0.06, bomb.group.position.z),
          Math.round(8 + intensity * 16),
          1.2,
          5.0
        );
      }
    } else {
      bombVel.y = 0;
      bombVel.x *= Math.pow(0.08, dt);
      bombVel.z *= Math.pow(0.08, dt);
      bombAngVel.multiplyScalar(Math.pow(0.06, dt));
      if (Math.hypot(bombVel.x, bombVel.z) < 0.08) {
        bombVel.set(0, 0, 0);
        bombAngVel.set(0, 0, 0);
        isBombMoving = false;
      }
    }
  }

  // Soft arena wall bounce so bomb never flies into oblivion
  if (Math.abs(bomb.group.position.x) > ARENA_LIMIT) {
    bomb.group.position.x = Math.sign(bomb.group.position.x) * ARENA_LIMIT;
    bombVel.x *= -0.52;
    sound.playBounce(0.45);
  }
  if (Math.abs(bomb.group.position.z) > ARENA_LIMIT) {
    bomb.group.position.z = Math.sign(bomb.group.position.z) * ARENA_LIMIT;
    bombVel.z *= -0.52;
    sound.playBounce(0.45);
  }

  // Direct bowling strike check against Range Mode targets!
  rangeGame.checkBombCollision(bomb.group.position, bombVel);
}

function stepFrame(dt) {
  simElapsed += dt;
  const elapsed = simElapsed;
  cinematicPass.uniforms.uTime.value = elapsed;

  stepBombPhysics(dt);

  if (state === "idle") {
    if (!isDraggingBomb && !isBombMoving) {
      bomb.group.rotation.y += dt * 0.14;
    }
    bomb.coalMesh.visible = false;
    bomb.emberLight.intensity = 0.0;
  } else if (state === "burning") {
    if (!isDraggingBomb && !isBombMoving) {
      bomb.group.rotation.y += dt * 0.42;
    }
    fuseProgress -= dt / FUSE_DURATION;
    if (fuseProgress <= 0.02) {
      triggerExplosion();
    } else {
      bomb.fuseUniforms.uBurnT.value = fuseProgress;
      const remain = Math.max(0, fuseProgress * FUSE_DURATION);
      actionLabel.textContent = `DETONATE · T-${remain.toFixed(2)}`;
      const heat = 1.0 - fuseProgress;
      if (!isDraggingBomb && !isBombMoving) {
        const vib = heat > 0.55 ? Math.pow((heat - 0.55) / 0.45, 2) * 0.026 : 0;
        bomb.group.position.y = bomb.baseCenterY + (Math.random() - 0.5) * vib * 0.4;
      }

      const clampedT = Math.max(0.02, fuseProgress);
      bomb.fuseCurve.getPointAt(clampedT, tipLocal);
      bomb.coalMesh.position.copy(tipLocal);
      bomb.emberLight.position.copy(tipLocal);
      bomb.coalMesh.visible = true;

      const flicker = 0.82 + Math.random() * 0.42;
      bomb.coalMesh.scale.setScalar(1.18 * flicker);
      bomb.coalMat.color.setRGB(4.4 * flicker, 3.0 * flicker, 1.25 * flicker);
      bomb.emberLight.intensity = 6.4 * flicker;

      bomb.coalMesh.getWorldPosition(tipWorld);
      vfx.emitFuseEffects(dt, tipWorld, true);
    }
  } else if (state === "exploded") {
    expTime += dt;
    explosionLight.intensity = Math.max(0, 34 * Math.exp(-expTime * 3.8));

    if (!userOrbited && !rangeGame.isActive() && expTime <= 1.25) {
      const k = 1.0 - Math.pow(1.0 - Math.min(1.0, expTime / 0.78), 3.0);
      camera.position.lerpVectors(blastCamStartPos, blastCamGoalPos, k);
      controls.target.lerpVectors(blastCamStartTarget, blastCamGoalTarget, k);
    }

    // In Range Mode, auto-rearm snappily after 1.55s so you keep throwing!
    if (rangeGame.isActive() && expTime >= 1.55) {
      resetBomb(true);
    } else if (!rangeGame.isActive() && expTime >= 2.25 && actionBtn.classList.contains("hidden-cta")) {
      actionBtn.classList.remove("hidden-cta");
      statusEl.textContent = "DETONATED · ORBIT CRATER OR REARM";
    }

    if (cinematicPass.uniforms.uShockStrength.value > 0.001) {
      cinematicPass.uniforms.uShockProgress.value = expTime * 2.5;
      cinematicPass.uniforms.uShockStrength.value = Math.max(0, 0.72 - expTime * 3.0);
    }
    if (cinematicPass.uniforms.uChroma.value > 0.00005) {
      cinematicPass.uniforms.uChroma.value *= Math.pow(0.0005, dt);
    }
  }

  vfx.update(dt, elapsed, state, expTime);
  floorCrater.update(dt, elapsed, expTime, state === "exploded" && craterActive, camera);
  rangeGame.update(dt, elapsed, getGravity());

  if (shake > 0.0015) {
    camera.position.x += (Math.random() - 0.5) * shake;
    camera.position.y += (Math.random() - 0.5) * shake;
    shake *= Math.pow(0.035, dt);
  }
}

function animate() {
  requestAnimationFrame(animate);
  if (qaPaused) return;
  const dt = Math.min(clock.getDelta(), 0.05);
  stepFrame(dt);
  controls.update();
  renderFrame();
}
animate();

window.addEventListener("resize", () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  volTarget.setSize(Math.max(1, Math.round(w * volScale)), Math.max(1, Math.round(h * volScale)));
  bloomPass.resolution.set(w * 0.5, h * 0.5);
  cinematicPass.uniforms.uAspect.value = w / h;
});
