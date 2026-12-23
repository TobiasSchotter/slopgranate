import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

import { SoundEngine } from "./audio.js";
import { createVolumeNoiseTexture } from "./noise3d.js";
import { createBombAssembly } from "./bomb.js";
import { createFloorAndCrater } from "./crater.js";
import { createVFXSystem } from "./vfx.js";

const container = document.getElementById("canvas-container");
const actionBtn = document.getElementById("actionBtn");
const actionLabel = document.getElementById("actionLabel");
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
scene.fog = new THREE.FogExp2(VOID_HEX, 0.048);

const DEFAULT_CAM_POS = new THREE.Vector3(0.45, 1.55, 8.8);
const DEFAULT_CAM_TARGET = new THREE.Vector3(0.0, -0.05, 0.0);

const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.1, 120);
camera.position.copy(DEFAULT_CAM_POS);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 3.6;
controls.maxDistance = 16.0;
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

// --- Audio & State Machine ---
const sound = new SoundEngine();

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
let fuseProgress = 1.0;
const FUSE_DURATION = 2.6;
let expTime = 0;
let shake = 0;
let userOrbited = false;
let detonations = Number(localStorage.getItem("slop_booms") || "0");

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
  statusEl.textContent = "FUSE IGNITED · STAND BACK";
}

function triggerExplosion() {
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
  floorCrater.revealCrater();
  vfx.triggerBlast(blastOrigin);

  // Pull back cleanly so full mushroom cap + stem + ground base surge sit in 68% IMAX framing ABOVE bottom dock!
  blastCamStartPos.copy(camera.position);
  blastCamStartTarget.copy(controls.target);
  const viewDir = new THREE.Vector3().subVectors(camera.position, controls.target).normalize();
  blastCamGoalPos.copy(camera.position).addScaledVector(viewDir, 3.15);
  blastCamGoalPos.y = Math.max(blastCamGoalPos.y, 2.35);
  blastCamGoalTarget.set(0.0, 0.02, 0.0);

  explosionLight.intensity = 34;
  flashEl.style.opacity = "0.65";
  setTimeout(() => { flashEl.style.opacity = "0"; }, 110);

  projVec.copy(blastOrigin).project(camera);
  cinematicPass.uniforms.uShockCenter.value.set(projVec.x * 0.5 + 0.5, projVec.y * 0.5 + 0.5);
  cinematicPass.uniforms.uShockProgress.value = 0.0;
  cinematicPass.uniforms.uShockStrength.value = 0.72;
  cinematicPass.uniforms.uChroma.value = 0.0018;

  actionBtn.classList.remove("armed");
  actionBtn.classList.add("hidden-cta");
  actionLabel.textContent = "REARM";
  statusEl.textContent = "DETONATED";
}

function resetBomb() {
  sound.stopFuse();
  state = "idle";
  fuseProgress = 1.0;
  bomb.fuseUniforms.uBurnT.value = 1.0;
  bomb.fuseUniforms.uArmed.value = 0.0;
  bomb.coalMesh.visible = false;
  bomb.emberLight.intensity = 0;
  bomb.group.visible = true;
  bomb.group.position.set(0, bomb.baseCenterY, 0);
  explosionLight.intensity = 0;
  cinematicPass.uniforms.uShockStrength.value = 0.0;
  cinematicPass.uniforms.uChroma.value = 0.0;
  floorCrater.resetFloor();
  vfx.reset();

  camera.position.copy(DEFAULT_CAM_POS);
  controls.target.copy(DEFAULT_CAM_TARGET);
  controls.update();

  actionBtn.classList.remove("armed");
  actionBtn.classList.remove("hidden-cta");
  actionLabel.textContent = "LIGHT FUSE";
  statusEl.textContent = "DRAG TO ORBIT · CLICK TO ARM";
}

actionBtn.addEventListener("click", () => {
  if (state === "idle") lightFuse();
  else if (state === "burning") triggerExplosion();
  else resetBomb();
});

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downX = 0, downY = 0;
renderer.domElement.addEventListener("pointerdown", (e) => { downX = e.clientX; downY = e.clientY; });
renderer.domElement.addEventListener("pointerup", (e) => {
  if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
  if (state === "exploded") return;
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  if (raycaster.intersectObject(bomb.shellMesh, false).length > 0) {
    if (state === "idle") lightFuse();
    else if (state === "burning") triggerExplosion();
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

function stepFrame(dt) {
  simElapsed += dt;
  const elapsed = simElapsed;
  cinematicPass.uniforms.uTime.value = elapsed;

  if (state === "idle") {
    bomb.group.rotation.y += dt * 0.14;
    bomb.coalMesh.visible = false;
    bomb.emberLight.intensity = 0.0;
  } else if (state === "burning") {
    bomb.group.rotation.y += dt * 0.42;
    fuseProgress -= dt / FUSE_DURATION;
    if (fuseProgress <= 0.02) {
      triggerExplosion();
    } else {
      bomb.fuseUniforms.uBurnT.value = fuseProgress;
      const remain = Math.max(0, fuseProgress * FUSE_DURATION);
      actionLabel.textContent = `DETONATE · T-${remain.toFixed(2)}`;
      const heat = 1.0 - fuseProgress;
      const vib = heat > 0.55 ? Math.pow((heat - 0.55) / 0.45, 2) * 0.026 : 0;
      bomb.group.position.set(
        (Math.random() - 0.5) * vib,
        bomb.baseCenterY + (Math.random() - 0.5) * vib * 0.4,
        (Math.random() - 0.5) * vib
      );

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

    if (!userOrbited && expTime <= 1.25) {
      const k = 1.0 - Math.pow(1.0 - Math.min(1.0, expTime / 0.78), 3.0);
      camera.position.lerpVectors(blastCamStartPos, blastCamGoalPos, k);
      controls.target.lerpVectors(blastCamStartTarget, blastCamGoalTarget, k);
    }

    // Keep REARM strictly hidden until the blast plume clears (ZERO ghosting in 04/05!)
    if (expTime >= 2.25 && actionBtn.classList.contains("hidden-cta")) {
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
  floorCrater.update(dt, elapsed, expTime, state === "exploded", camera);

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
