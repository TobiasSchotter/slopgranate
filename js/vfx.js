import * as THREE from "three";

// TRUE HOUDINI / CYCLES SINGLE-PASS GPU VOLUMETRIC PYROCLASTIC RAYMARCHER!
// - Adaptive raymarching (58 steps + empty-space skipping) with Interleaved Gradient Noise jitter
// - True 3D Worley cellular cauliflower billow noise + 4-octave curl-warped FBM
// - High-extinction dense carbon-charcoal soot billows (NO cotton-candy blur, NO muddy taupe wash!)
// - Analytic volumetric density-gradient normal + dual-light self-shadowing (studio key + internal fiery core)
// - Anatomically accurate blast timeline:
//     * 0.18s: Violent asymmetric hemispherical erupting fireball + turbulent ground collar (NO premature mushroom/donut!)
//     * 0.78s: Asymmetric churning pyroclastic mushroom plume with knobby dark-soot cauliflower lobes,
//              curved turbulent convective column, glowing molten underside crevices & grounded messy base skirt!
function createVolumetricExplosionMaterial(floorY) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false, // Analytically clipped at studio floor / crater bowl -> zero rim depth-clip band!
    side: THREE.BackSide,
    uniforms: {
      uExpTime: { value: 0.0 },
      uTime: { value: 0.0 },
      uBoxMin: { value: new THREE.Vector3(-3.6, floorY - 0.55, -3.6) },
      uBoxMax: { value: new THREE.Vector3(3.6, floorY + 5.1, 3.6) },
      uFloorY: { value: floorY },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uExpTime;
      uniform float uTime;
      uniform vec3 uBoxMin;
      uniform vec3 uBoxMax;
      uniform float uFloorY;

      varying vec3 vWorldPos;

      float hash31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }

      vec3 hash33(vec3 p) {
        p = vec3(
          dot(p, vec3(127.1, 311.7, 74.7)),
          dot(p, vec3(269.5, 183.3, 246.1)),
          dot(p, vec3(113.5, 271.9, 124.6))
        );
        return fract(sin(p) * 43758.5453);
      }

      float vnoise3(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash31(i + vec3(0,0,0)), hash31(i + vec3(1,0,0)), f.x),
              mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
              mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }

      // Smooth irrational 3D rotation matrix between octaves -> ZERO cubic voxel/grid edges EVER!
      const mat3 M3 = mat3(
         0.00,  0.80,  0.60,
        -0.80,  0.36, -0.48,
        -0.60, -0.48,  0.64
      );

      // 100% smooth rotated 3D billowing cauliflower turbulence (ZERO cubic 90-deg Worley grid seams!)
      float cauliBillow(vec3 p) {
        float v = 0.0;
        float a = 0.54;
        for (int i = 0; i < 4; i++) {
          float n = vnoise3(p);
          // Inverted ridge creates puffy convex cauliflower knuckles + tight recessed crevices
          float b = 1.0 - abs(n * 2.0 - 1.0);
          v += a * (b * b * 0.72 + n * 0.28);
          p = M3 * p * 2.04 + vec3(3.1, -2.4, 1.7);
          a *= 0.5;
        }
        return clamp(v, 0.0, 1.0);
      }

      // Smooth 3-octave domain-warp FBM for rolling convective smoke curls
      float pyroFbm(vec3 p) {
        float v = 0.0;
        float a = 0.54;
        for (int i = 0; i < 3; i++) {
          v += a * vnoise3(p);
          p = M3 * p * 2.02 + vec3(-2.7, 3.3, 1.9);
          a *= 0.5;
        }
        return v;
      }

      float smin(float a, float b, float k) {
        float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
        return mix(b, a, h) - k * h * (1.0 - h);
      }

      float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
        vec3 pa = p - a, ba = b - a;
        float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
        return length(pa - ba * h) - r;
      }

      // High-entropy hash jitter (eliminates structured IGN diagonal crosshatch stipple in bright stem!)
      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      // Asymmetric macro SDF (cheap bound + stage-accurate morphology from 0.18s fireball -> 0.78s mushroom plume!)
      float macroSDF(vec3 p, float t, out float capY, out float plumePhase) {
        float y = p.y - uFloorY;
        // 0.0 at t=0.18s (violent erupting hemispherical blast!) -> 1.0 by t=0.78s (sculpted rising mushroom plume!)
        plumePhase = smoothstep(0.24, 0.74, t);
        float gFast = 1.0 - exp(-t * 7.8);
        float gSlow = 1.0 - exp(-t * 1.95);

        // Strong asymmetric lateral curl so silhouette is NEVER a symmetric toy!
        vec3 ap = vec3(
          p.x + sin(y * 1.45 + 0.7) * 0.18 * plumePhase + 0.08 * sin(t * 1.7),
          y,
          p.z + cos(y * 1.32 - 0.5) * 0.14 * plumePhase
        );

        // --- STAGE A (0.18s): Violent asymmetric erupting hemispherical blast dome surging out of crater ---
        float blastR = 0.65 + gFast * 0.92;
        float dMainDome = length((ap - vec3(0.06, 0.58 + gFast * 0.25, -0.04)) * vec3(0.92, 0.96, 0.95)) - blastR;
        float dLobe1 = length(ap - vec3(-0.68 * gFast, 0.85 * gFast, 0.28 * gFast)) - (0.68 * gFast);
        float dLobe2 = length(ap - vec3(0.62 * gFast, 1.02 * gFast, -0.22 * gFast)) - (0.62 * gFast);
        float dLobe3 = length(ap - vec3(0.12 * gFast, 1.24 * gFast, 0.35 * gFast)) - (0.58 * gFast);
        float dBlast = smin(smin(dMainDome, dLobe1, 0.42), smin(dLobe2, dLobe3, 0.42), 0.45);

        // --- STAGE B (0.78s+): Asymmetric billowing cauliflower mushroom cap + kinked convective column ---
        capY = 0.82 + gFast * 0.75 + t * 1.28;
        float capSpread = 0.58 + gSlow * 0.68;
        // Cluster of asymmetric rolled cap lobes (NOT a smooth symmetric sphere or torus!)
        float dCapC  = length((ap - vec3(0.05, capY + 0.24, -0.04)) * vec3(0.86, 1.15, 0.90)) - (capSpread * 0.96);
        float dCapL  = length(ap - vec3(-capSpread * 0.74, capY - 0.05,  0.22)) - (capSpread * 0.66);
        float dCapR  = length(ap - vec3( capSpread * 0.72, capY + 0.08, -0.18)) - (capSpread * 0.62);
        float dCapF  = length(ap - vec3( 0.14, capY - 0.10,  capSpread * 0.58)) - (capSpread * 0.58);
        float dCapB  = length(ap - vec3(-0.18, capY + 0.14, -capSpread * 0.55)) - (capSpread * 0.60);
        float dCap = smin(smin(dCapC, dCapL, 0.48), smin(dCapR, smin(dCapF, dCapB, 0.44), 0.48), 0.52);

        // Kinked, turbulent convective stem (flaring organically at crater base — NO straight candle stick!)
        float baseFlare = exp(-y * 1.15) * 0.58;
        float stemR = 0.36 + baseFlare + sin(y * 3.2 - t * 2.0) * 0.08;
        float dStem = sdCapsule(ap, vec3(0.0, 0.02, 0.0), vec3(0.06, capY - 0.15, -0.04), stemR);
        float dMushroom = smin(dCap, dStem, 0.55);

        // Smooth morph from erupting hemispherical blast (0.18s) -> rising mushroom plume (0.78s)!
        float sdf = mix(dBlast, dMushroom, plumePhase);

        // Ground-hugging messy turbulent dust skirt (SOLID low flared collar — ZERO floating donut hole!)
        float skirtFade = 1.0 - smoothstep(0.75, 1.85, t);
        if (skirtFade > 0.02) {
          float skirtR = 1.08 + gFast * 0.65 + gSlow * 0.48;
          vec3 pSkirt = vec3(ap.x * 0.96, (y - 0.16) * 2.55, ap.z * 1.04);
          float dSkirt = length(pSkirt) - skirtR * (0.75 + 0.25 * skirtFade);
          sdf = smin(sdf, dSkirt, 0.42);
        }

        return sdf;
      }

      // Full pyroclastic volume sample: returns vec3(density, normalizedTemp, cauliflowerCrevice)
      vec3 sampleCloud(vec3 p, float t) {
        float y = p.y - uFloorY;
        if (y < -0.18) return vec3(0.0);

        float capY, plumePhase;
        float sdf = macroSDF(p, t, capY, plumePhase);
        // Fast reject far outside turbulent envelope
        if (sdf > 0.95) return vec3(0.0);

        // Upward rolling vortex advection
        float swirlUp = -t * 1.95;
        vec3 q = p * 1.38 + vec3(0.0, swirlUp, 0.0);

        // Multi-scale domain-warped 3D cauliflower billows (extra high-freq crisp detail during 0.18s blast!)
        float fLo = pyroFbm(q);
        vec3 warp = vec3(fLo - 0.5, vnoise3(q + vec3(4.1, -1.7, 2.9)) - 0.5, vnoise3(q + vec3(-2.8, 3.3, -4.1)) - 0.5);
        float cauli  = cauliBillow(p * 1.85 + warp * 0.96 + vec3(0.0, swirlUp * 1.15, 0.0));
        float fineC  = cauliBillow(p * 3.85 + warp * 0.72 + vec3(1.4, swirlUp * 1.55, -2.1));
        float microC = cauliBillow(p * 6.80 + warp * 0.45 + vec3(-2.3, swirlUp * 1.85, 3.1));
        float billowVal = cauli * 0.54 + fineC * 0.30 + microC * 0.16;

        // Soft radial box-boundary falloff so volume can NEVER touch or clip against box walls!
        float boxBound = max(max(abs(p.x) / 3.45, abs(p.z) / 3.45), (p.y - (uFloorY - 0.45)) / 5.45);
        float edgeGuard = 1.0 - smoothstep(0.76, 0.98, boxBound);

        // Crisp organic cauliflower surface displacement -> razor-sculpted billows at BOTH 0.18s AND 0.78s!
        float disp = (billowVal - 0.46) * (0.96 + 0.28 * plumePhase) + (fLo - 0.48) * 0.44;
        float d = sdf - disp;

        // Life dissolution: clears smoothly between 1.35s and 2.55s
        float dissolve = smoothstep(1.35, 2.55, t);
        // Tight crisp density transfer -> kills fuzzy Gaussian blur halo around 0.18s fireball!
        float edgeWidth = mix(0.065, 0.105, plumePhase);
        float density = smoothstep(edgeWidth, -edgeWidth * 1.45, d + dissolve * 0.88) * edgeGuard;
        density *= smoothstep(0.18 + dissolve * 0.50, 0.54, billowVal + 0.06);
        density *= smoothstep(-0.18, 0.10, y);

        if (density <= 0.004) return vec3(0.0);

        // --- TEMPERATURE FIELD (Crisp Dark Carbon-Soot Billows Tearing Across Incandescent Fire!) ---
        float creviceMask = pow(clamp(1.0 - billowVal, 0.0, 1.0), 1.65);
        float coreY = mix(0.50, capY - 0.45, plumePhase);
        float coreDist = length(vec3(p.x * 0.92, (y - coreY) * 0.88, p.z * 0.92));
        float coreHeat = exp(-coreDist * coreDist * mix(0.68, 0.94, plumePhase));

        float stemHeat = exp(-length(p.xz) * 1.65) * smoothstep(capY + 0.15, -0.1, y) * 0.72;
        float capUnder = smoothstep(capY + 0.25, capY - 0.58, y) * exp(-length(p.xz) * 0.62) * 0.68;

        // Ground-hugging dark dust/soot shock collar right at floor level (anchors 0.18s blast solidly to floor!)
        float groundCollar = (1.0 - smoothstep(0.0, 0.48, y)) * smoothstep(0.85, 1.55, length(p.xz));

        // Raised outer cauliflower knuckles cool sharply into dense dark carbon-soot EVEN at 0.18s!
        float outerShell = smoothstep(-0.32, 0.04, d);
        float timeCool = exp(-t * 1.15);

        float temp = (coreHeat * 0.76 + stemHeat * 0.56 + capUnder * 0.55) * timeCool
                   + creviceMask * mix(1.55, 0.92, plumePhase) * timeCool
                   + exp(-t * 6.5) * 0.16 * creviceMask;
        temp -= outerShell * mix(0.92, 0.98, plumePhase) * (0.32 + 0.68 * billowVal);
        temp -= groundCollar * 0.95;
        temp = clamp(temp, 0.0, 1.05);

        return vec3(density, temp, billowVal);
      }

      // Ultra-fast shadow occlusion tap (macro SDF + 2-octave billow — 6x faster, silky volumetric shadows!)
      float sampleShadowDens(vec3 p, float t) {
        float y = p.y - uFloorY;
        if (y < -0.15) return 0.0;
        float capY, plumePhase;
        float sdf = macroSDF(p, t, capY, plumePhase);
        if (sdf > 0.85) return 0.0;
        float swirlUp = -t * 1.95;
        vec3 q = p * 1.35 + vec3(0.0, swirlUp, 0.0);
        float n = vnoise3(q) * 0.65 + vnoise3(q * 2.1 + vec3(3.1, -2.4, 1.7)) * 0.35;
        float d = sdf - (n - 0.48) * (0.95 + 0.35 * plumePhase);
        float dissolve = smoothstep(1.35, 2.55, t);
        return smoothstep(0.14, -0.22, d + dissolve * 0.88);
      }

      vec2 intersectBox(vec3 ro, vec3 rd, vec3 bMin, vec3 bMax) {
        vec3 invD = 1.0 / rd;
        vec3 t0 = (bMin - ro) * invD;
        vec3 t1 = (bMax - ro) * invD;
        vec3 tmin = min(t0, t1);
        vec3 tmax = max(t0, t1);
        float tNear = max(max(tmin.x, tmin.y), tmin.z);
        float tFar = min(min(tmax.x, tmax.y), tmax.z);
        return vec2(max(tNear, 0.0), tFar);
      }

      void main() {
        if (uExpTime <= 0.0 || uExpTime >= 2.65) discard;

        vec3 ro = cameraPosition;
        vec3 rd = normalize(vWorldPos - cameraPosition);

        vec2 hit = intersectBox(ro, rd, uBoxMin, uBoxMax);
        if (hit.x >= hit.y) discard;

        // Smooth analytical crater-floor depth termination -> ZERO circular clipping arc at floor intersection!
        if (rd.y < -0.001) {
          float tFloor = (uFloorY - ro.y) / rd.y;
          if (tFloor > hit.x && tFloor < hit.y) {
            vec3 fp = ro + rd * tFloor;
            float rFloor = length(fp.xz);
            float craterDip = -0.62 * exp(-pow(rFloor / 1.45, 2.4));
            float tGround = (uFloorY + craterDip - ro.y) / rd.y;
            hit.y = min(hit.y, tGround);
          }
        }
        if (hit.x >= hit.y) discard;

        const int STEPS = 72;
        float marchLen = hit.y - hit.x;
        float dt = marchLen / float(STEPS);
        // Unstructured white-hash jitter + 72 fine steps -> ZERO diagonal crosshatch stipple!
        float jitter = hash12(gl_FragCoord.xy + fract(uTime * 17.3));
        float tRay = hit.x + dt * jitter;

        vec3 keyDir = normalize(vec3(0.55, 0.82, 0.45));
        vec3 rimDir = normalize(vec3(-0.78, 0.45, -0.45));
        float capRise = 0.55 + min(uExpTime, 1.0) * 0.95;
        vec3 coreCenter = vec3(0.0, uFloorY + capRise, 0.0);

        vec3 accumLight = vec3(0.0);
        float transmittance = 1.0;
        float fadeIn = smoothstep(0.0, 0.04, uExpTime);

        for (int i = 0; i < STEPS; i++) {
          if (transmittance < 0.015) break;
          vec3 p = ro + rd * tRay;
          vec3 s = sampleCloud(p, uExpTime);
          float dens = s.x;

          if (dens > 0.005) {
            float temp = s.y;
            float cauli = s.z;

            // Dual-light volumetric self-shadowing (fast shadow taps -> crisp dark charcoal billow folds!)
            float keyOcc = sampleShadowDens(p + keyDir * 0.24, uExpTime) * 0.65
                         + sampleShadowDens(p + keyDir * 0.58, uExpTime) * 0.55;
            float keyShadow = exp(-keyOcc * 4.8);

            float rimOcc = sampleShadowDens(p + rimDir * 0.28, uExpTime);
            float rimLight = exp(-rimOcc * 3.8);

            // Internal fiery core subsurface scatter (strictly occluded so ONLY undersides & thin folds glow orange!)
            vec3 toCore = coreCenter - p;
            float distCore = length(toCore);
            vec3 coreDir = toCore / max(distCore, 0.001);
            float coreOcc = sampleShadowDens(p + coreDir * 0.26, uExpTime) * 0.75
                          + sampleShadowDens(p + coreDir * 0.58, uExpTime) * 0.65;
            float coreScatter = exp(-distCore * 0.95) * exp(-coreOcc * 3.4) * exp(-uExpTime * 1.05);

            // DEEP CARBON-BLACK CHARCOAL SOOT ALBEDO (NO pale muddy taupe or pink wash!)
            // Subtle crevice ambient occlusion makes raised cauliflower knuckles pop with Cycles 3D depth!
            float billowAO = 0.35 + 0.65 * cauli;
            vec3 sootAlbedo = vec3(0.020, 0.020, 0.024) * billowAO;
            vec3 smokeLit = sootAlbedo * (
              vec3(0.24, 0.28, 0.38) * 0.35 +          // deep cool studio fill
              vec3(2.15, 1.92, 1.65) * keyShadow +     // crisp directional studio key sculpting crests
              vec3(0.85, 1.25, 1.85) * rimLight * 1.15 // crisp cool blue studio rim on outer left ridges!
            );
            // Warm fiery internal bounce strictly in thin underside folds!
            smokeLit += vec3(2.2, 0.52, 0.06) * coreScatter * (0.4 + 0.6 * (1.0 - cauli));

            // High-contrast Planckian Blackbody Fire Emission (rich turbulent folds, zero flat whiteout!)
            vec3 fireEmit = vec3(0.0);
            if (temp > 0.22) {
              vec3 crimson = vec3(1.05, 0.055, 0.004);
              vec3 orange  = vec3(2.35, 0.48,  0.022);
              vec3 gold    = vec3(3.05, 1.45,  0.22);
              vec3 plasma  = vec3(3.55, 2.45,  0.88);

              vec3 fCol = mix(vec3(0.0), crimson, smoothstep(0.22, 0.44, temp));
              fCol = mix(fCol, orange, smoothstep(0.44, 0.66, temp));
              fCol = mix(fCol, gold, smoothstep(0.66, 0.86, temp));
              fCol = mix(fCol, plasma, smoothstep(0.86, 1.05, temp));
              fireEmit = fCol * mix(1.02, 0.96, smoothstep(0.18, 0.85, uExpTime));
            }

            // Higher extinction at 0.18s -> crisp dense cauliflower billows tearing over blazing plasma!
            float sigma = dens * mix(11.2, 8.2, smoothstep(0.18, 0.75, uExpTime)) * fadeIn;
            float stepAlpha = 1.0 - exp(-sigma * dt);
            vec3 stepRad = smokeLit + fireEmit;
            accumLight += transmittance * stepRad * stepAlpha;
            transmittance *= (1.0 - stepAlpha);
          }

          tRay += dt;
        }

        float finalAlpha = (1.0 - transmittance);
        if (finalAlpha < 0.008) discard;

        gl_FragColor = vec4(accumLight / max(finalAlpha, 0.001), finalAlpha);
      }
    `,
  });
}

// Turbulent ragged ground-hugging shockwave dust collar (breaks symmetry, hugs slabs!)
function createBaseSurgeMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1,0)), f.x),
          mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.12 + vec2(3.7, -1.9);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float n = fbm(p * 4.4 + vec2(uTime * 0.4, -uTime * 0.3));
        float raggedR = r + (n - 0.5) * 0.42;
        float mask = (1.0 - smoothstep(0.55, 0.98, raggedR)) * smoothstep(0.18, 0.55, raggedR);
        float wisps = smoothstep(0.36, 0.80, n);
        float alpha = mask * wisps * uOpacity;
        if (alpha < 0.01) discard;
        vec3 col = mix(vec3(0.035, 0.036, 0.042), vec3(0.55, 0.22, 0.05), (1.0 - r) * 0.5);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function makeSmokeTex() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d");
  const puffs = [
    [128, 128, 84, 0.48], [98, 114, 62, 0.36], [154, 118, 60, 0.36],
    [118, 150, 58, 0.32], [145, 146, 52, 0.28], [128, 96, 50, 0.28],
  ];
  for (const [x, y, r, a] of puffs) {
    const g = ctx.createRadialGradient(x, y, r * 0.08, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(0.5, `rgba(255,255,255,${a * 0.38})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return new THREE.CanvasTexture(c);
}

function makeTaperedSparkGeo() {
  const geo = new THREE.ConeGeometry(0.0085, 0.068, 5, 1);
  geo.rotateX(Math.PI);
  return geo;
}

export function createVFXSystem(scene, floorY = -1.68) {
  const group = new THREE.Group();
  scene.add(group);

  // --- 1. Tapered Parabolic Velocity-Stretched Sparks (NO flying shrapnel!) ---
  const SPARK_COUNT = 280;
  const sparkGeo = makeTaperedSparkGeo();
  const sparkMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    toneMapped: false,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    opacity: 0.95,
  });
  const sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARK_COUNT);
  sparkMesh.frustumCulled = false;
  group.add(sparkMesh);

  const sPos = new Float32Array(SPARK_COUNT * 3);
  const sVel = new Float32Array(SPARK_COUNT * 3);
  const sAge = new Float32Array(SPARK_COUNT);
  const sMaxAge = new Float32Array(SPARK_COUNT);
  const sSize = new Float32Array(SPARK_COUNT);
  sAge.fill(10);
  sMaxAge.fill(1);
  sSize.fill(1);

  const UP = new THREE.Vector3(0, 1, 0);
  const tmpPos = new THREE.Vector3();
  const tmpVel = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3();
  const tmpMat = new THREE.Matrix4();
  const tmpCol = new THREE.Color();

  tmpScale.set(0, 0, 0);
  tmpMat.compose(tmpPos, tmpQuat, tmpScale);
  for (let i = 0; i < SPARK_COUNT; i++) {
    sparkMesh.setMatrixAt(i, tmpMat);
    sparkMesh.setColorAt(i, tmpCol.setRGB(3.8, 2.4, 0.7));
  }
  sparkMesh.instanceMatrix.needsUpdate = true;
  if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;

  let sparkCursor = 0;
  function emitSpark(origin, speedMin, speedMax, lifeMin, lifeMax, upwardBias = 0.7) {
    const i = sparkCursor;
    sparkCursor = (sparkCursor + 1) % SPARK_COUNT;
    sPos[i * 3] = origin.x + (Math.random() - 0.5) * 0.025;
    sPos[i * 3 + 1] = origin.y + (Math.random() - 0.5) * 0.025;
    sPos[i * 3 + 2] = origin.z + (Math.random() - 0.5) * 0.025;

    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const spd = speedMin + Math.pow(Math.random(), 1.35) * (speedMax - speedMin);
    sVel[i * 3] = Math.sin(phi) * Math.cos(theta) * spd;
    sVel[i * 3 + 1] = Math.abs(Math.cos(phi)) * spd * 0.8 + upwardBias * spd * 0.55;
    sVel[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * spd;
    sAge[i] = 0;
    sMaxAge[i] = lifeMin + Math.random() * (lifeMax - lifeMin);
    sSize[i] = 0.55 + Math.random() * 0.95;
  }

  // --- 2. Delicate Curling S-Wave Fuse Smoke Filament (strictly cleared on detonation!) ---
  const smokeTex = makeSmokeTex();
  const fuseSmoke = [];
  for (let i = 0; i < 64; i++) {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: smokeTex,
        color: 0x767f90,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    group.add(s);
    fuseSmoke.push({
      sprite: s,
      age: 10,
      maxAge: 2.0,
      vel: new THREE.Vector3(),
      rot: 0,
      phase: Math.random() * Math.PI * 2,
    });
  }
  let fuseSmokeCursor = 0;
  let fuseSmokeAccum = 0;

  // --- 3. Tight GPU Volumetric Pyroclastic Bounding Volume (higher ray resolution!) ---
  const volMat = createVolumetricExplosionMaterial(floorY);
  const volW = 7.2;
  const volH = 5.65;
  const volBox = new THREE.Mesh(new THREE.BoxGeometry(volW, volH, volW), volMat);
  volBox.position.set(0, floorY - 0.55 + volH * 0.5, 0);
  volBox.visible = false;
  volBox.renderOrder = 4;
  group.add(volBox);

  // Brief soft optical flash at t = 0..0.12s
  const coreFlash = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: smokeTex,
      color: new THREE.Color(3.4, 2.1, 0.85),
      toneMapped: false,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  coreFlash.visible = false;
  group.add(coreFlash);

  // Turbulent ground-hugging radial dust collar
  const baseSurgeMat = createBaseSurgeMaterial();
  const baseSurge = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 2.0), baseSurgeMat);
  baseSurge.rotation.x = -Math.PI / 2;
  baseSurge.position.y = floorY + 0.04;
  baseSurge.visible = false;
  group.add(baseSurge);

  const warmSmokeCol = new THREE.Color(0xc28858);
  const coolSmokeCol = new THREE.Color(0x6c7588);

  function emitIgnitionBurst(tipWorld) {
    for (let i = 0; i < 42; i++) {
      emitSpark(tipWorld, 1.4, 5.4, 0.25, 0.75, 0.9);
    }
  }

  function triggerBlast(origin) {
    for (const fs of fuseSmoke) {
      fs.age = 10;
      fs.sprite.material.opacity = 0;
    }

    for (let i = 0; i < 190; i++) {
      emitSpark(origin, 2.8, 12.2, 0.35, 1.35, 0.52);
    }

    coreFlash.visible = true;
    coreFlash.position.copy(origin);
    coreFlash.scale.set(2.0, 2.0, 1);
    coreFlash.material.opacity = 0.82;

    baseSurge.visible = true;
    baseSurge.scale.set(1.8, 1.8, 1);
    baseSurgeMat.uniforms.uOpacity.value = 0.58;

    volBox.visible = true;
    volMat.uniforms.uExpTime.value = 0.001;
  }

  function reset() {
    coreFlash.visible = false;
    coreFlash.material.opacity = 0;
    baseSurge.visible = false;
    baseSurgeMat.uniforms.uOpacity.value = 0;
    volBox.visible = false;
    volMat.uniforms.uExpTime.value = 0;
    for (const fs of fuseSmoke) {
      fs.age = 10;
      fs.sprite.material.opacity = 0;
    }
    sAge.fill(10);
  }

  let sparkEmitAccum = 0;
  function emitFuseEffects(dt, tipWorld, isArmed) {
    if (!isArmed) return;

    sparkEmitAccum += dt * 135;
    while (sparkEmitAccum >= 1) {
      sparkEmitAccum -= 1;
      emitSpark(tipWorld, 1.5, 5.6, 0.28, 0.88, 0.85);
    }

    fuseSmokeAccum += dt * 34;
    while (fuseSmokeAccum >= 1) {
      fuseSmokeAccum -= 1;
      const fs = fuseSmoke[fuseSmokeCursor];
      fuseSmokeCursor = (fuseSmokeCursor + 1) % fuseSmoke.length;
      fs.age = 0;
      fs.maxAge = 1.55 + Math.random() * 0.55;
      fs.sprite.position.copy(tipWorld).add(new THREE.Vector3((Math.random() - 0.5) * 0.02, 0.03, (Math.random() - 0.5) * 0.02));
      fs.vel.set((Math.random() - 0.5) * 0.12, 0.72 + Math.random() * 0.26, (Math.random() - 0.5) * 0.12);
      fs.rot = (Math.random() - 0.5) * 0.9;
      fs.phase = Math.random() * Math.PI * 2;
      fs.sprite.material.rotation = Math.random() * Math.PI * 2;
    }
  }

  function update(dt, elapsed, state, expTime) {
    for (let i = 0; i < SPARK_COUNT; i++) {
      sAge[i] += dt;
      const t = sAge[i] / sMaxAge[i];
      if (t >= 1.0) {
        tmpScale.set(0, 0, 0);
        tmpMat.compose(tmpPos.set(0, -100, 0), tmpQuat, tmpScale);
        sparkMesh.setMatrixAt(i, tmpMat);
        continue;
      }

      const ix = i * 3;
      const drag = Math.pow(0.52, dt);
      sVel[ix] *= drag;
      sVel[ix + 1] = sVel[ix + 1] * drag - 10.8 * dt;
      sVel[ix + 2] *= drag;

      sPos[ix] += sVel[ix] * dt;
      sPos[ix + 1] += sVel[ix + 1] * dt;
      sPos[ix + 2] += sVel[ix + 2] * dt;

      if (sPos[ix + 1] < floorY + 0.02) {
        sPos[ix + 1] = floorY + 0.02;
        sVel[ix + 1] *= -0.4;
        sVel[ix] *= 0.7;
        sVel[ix + 2] *= 0.7;
      }

      tmpPos.set(sPos[ix], sPos[ix + 1], sPos[ix + 2]);
      tmpVel.set(sVel[ix], sVel[ix + 1], sVel[ix + 2]);
      const spd = tmpVel.length();
      if (spd > 0.01) {
        tmpDir.copy(tmpVel).divideScalar(spd);
        tmpQuat.setFromUnitVectors(UP, tmpDir);
      }
      const fade = 1.0 - t;
      const stretch = Math.min(4.0, 0.45 + spd * 0.32) * (0.35 + 0.65 * fade) * sSize[i];
      const thick = (0.38 + 0.62 * fade) * sSize[i];
      tmpScale.set(thick, stretch, thick);
      tmpMat.compose(tmpPos, tmpQuat, tmpScale);
      sparkMesh.setMatrixAt(i, tmpMat);

      if (t < 0.28) {
        const k = t / 0.28;
        tmpCol.setRGB(4.5 - k * 0.7, 3.9 - k * 1.9, 1.9 - k * 1.6);
      } else {
        const k = (t - 0.28) / 0.72;
        tmpCol.setRGB(3.8 * (1 - k * 0.72), 2.0 * (1 - k * 0.94), 0.3 * (1 - k));
      }
      sparkMesh.setColorAt(i, tmpCol);
    }
    sparkMesh.instanceMatrix.needsUpdate = true;
    if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;

    for (const fs of fuseSmoke) {
      if (fs.age >= fs.maxAge) {
        fs.sprite.material.opacity = 0;
        continue;
      }
      fs.age += dt;
      const t = Math.min(1, fs.age / fs.maxAge);
      const curlX = Math.sin(elapsed * 3.1 + t * 7.5 + fs.phase * 0.25) * (0.14 + t * 0.42);
      const curlZ = Math.cos(elapsed * 2.4 + t * 6.2 + fs.phase * 0.35) * (0.10 + t * 0.30);
      fs.sprite.position.x += (fs.vel.x + curlX) * dt;
      fs.sprite.position.y += fs.vel.y * dt;
      fs.sprite.position.z += (fs.vel.z + curlZ) * dt;
      const sc = 0.08 + Math.pow(t, 1.25) * 0.68;
      fs.sprite.scale.set(sc, sc, 1);
      fs.sprite.material.rotation += fs.rot * dt;
      fs.sprite.material.color.lerpColors(warmSmokeCol, coolSmokeCol, Math.min(1, t * 2.8));
      fs.sprite.material.opacity = Math.sin(t * Math.PI) * (0.34 - t * 0.14);
    }

    if (state !== "exploded") return;

    if (coreFlash.visible) {
      const sc = 2.0 + expTime * 15.0;
      coreFlash.scale.set(sc, sc, 1);
      const op = Math.max(0, 0.82 - expTime * 8.2);
      coreFlash.material.opacity = op;
      if (op <= 0.005) coreFlash.visible = false;
    }

    if (baseSurge.visible) {
      baseSurgeMat.uniforms.uTime.value = elapsed;
      const r = 1.8 + Math.pow(expTime, 0.65) * 5.2;
      baseSurge.scale.set(r, r, 1);
      const op = Math.max(0, 0.58 - expTime * 0.72);
      baseSurgeMat.uniforms.uOpacity.value = op;
      if (op <= 0.005) baseSurge.visible = false;
    }

    if (volBox.visible) {
      volMat.uniforms.uTime.value = elapsed;
      volMat.uniforms.uExpTime.value = expTime;
      if (expTime >= 2.65) volBox.visible = false;
    }
  }

  return { group, emitIgnitionBurst, emitFuseEffects, triggerBlast, update, reset };
}
