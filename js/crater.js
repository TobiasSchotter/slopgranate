import * as THREE from "three";

// High-res non-linear Cartesian floor mesh (ZERO polar center star-pinch, ZERO radial spokes!)
function buildWarpedCartesianFloor(gridN = 144, extent = 48) {
  const count = (gridN + 1) * (gridN + 1);
  const positions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const indices = [];

  function warpCoord(u) {
    const s = Math.sign(u);
    const a = Math.abs(u);
    return s * extent * (0.12 * a + 0.88 * Math.pow(a, 2.45));
  }

  let pIdx = 0;
  let uIdx = 0;
  for (let iz = 0; iz <= gridN; iz++) {
    const vz = (iz / gridN) * 2 - 1;
    const z = warpCoord(vz);
    for (let ix = 0; ix <= gridN; ix++) {
      const vx = (ix / gridN) * 2 - 1;
      const x = warpCoord(vx);
      positions[pIdx++] = x;
      positions[pIdx++] = 0;
      positions[pIdx++] = z;
      uvs[uIdx++] = x * 0.28;
      uvs[uIdx++] = z * 0.28;
    }
  }

  const row = gridN + 1;
  for (let iz = 0; iz < gridN; iz++) {
    for (let ix = 0; ix < gridN; ix++) {
      const a = iz * row + ix;
      const b = a + 1;
      const c = a + row + 1;
      const d = a + row;
      indices.push(a, d, b, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function h2(ix, iy) {
  const s = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}
function n2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = h2(ix, iy), b = h2(ix + 1, iy);
  const c = h2(ix, iy + 1), d = h2(ix + 1, iy + 1);
  return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
}
function fbm2Cpu(x, y) {
  let v = 0, a = 0.5;
  for (let i = 0; i < 4; i++) {
    v += a * n2(x, y);
    const nx = x * 1.95 - y * 0.65 + 4.3;
    const ny = x * 0.65 + y * 1.95 - 2.7;
    x = nx; y = ny;
    a *= 0.5;
  }
  return v;
}

// Sculpt a genuine deep 3D excavated blast pit with steep spalled inner cliff walls & upturned jagged lip!
function precomputeCraterDisplacement(flatGeo) {
  const posAttr = flatGeo.attributes.position;
  const flatPos = new Float32Array(posAttr.array);
  const flatNorm = new Float32Array(flatGeo.attributes.normal.array);
  const craterPos = new Float32Array(posAttr.array);

  for (let i = 0; i < posAttr.count; i++) {
    const x = craterPos[i * 3];
    const z = craterPos[i * 3 + 2];
    const r = Math.hypot(x, z);
    if (r > 6.0) continue;

    // Asymmetric jagged blast perimeter
    const wx = x + (fbm2Cpu(x * 0.78 + 1.4, z * 0.78 - 2.1) - 0.5) * 0.68;
    const wz = z + (fbm2Cpu(x * 0.78 - 3.1, z * 0.78 + 1.8) - 0.5) * 0.68;
    const effR = Math.hypot(wx, wz);

    // Steep, deeply excavated concave bowl (reads unmistakably as a 3D hole, NOT a flat decal!)
    const bowlSteep = Math.exp(-Math.pow(effR / 1.46, 3.0));
    const innerStep = Math.exp(-Math.pow(effR / 0.85, 2.4)) * 0.24;
    const spallStep = Math.sin(bowlSteep * Math.PI * 3.0) * 0.042 * bowlSteep;
    const pit = -1.08 * bowlSteep - innerStep + spallStep;

    // Sharp raised upturned broken concrete rim lip catching oblique studio key + rim light
    const rimVar = 0.72 + 0.58 * fbm2Cpu(x * 1.05 + 5.2, z * 1.05 + 1.1);
    const rim = 0.36 * rimVar * Math.exp(-Math.pow((effR - 1.74) / 0.42, 2.0));

    // Craggy spalled rocky ledges & broken concrete shelves along the inner pit slope (ZERO smooth bowl!)
    const ledgeWave = Math.sin((bowlSteep * 4.5 + fbm2Cpu(x * 1.4, z * 1.4) * 1.6) * Math.PI) * 0.055 * bowlSteep;
    const crag = (fbm2Cpu(x * 2.8 + 3.0, z * 2.8 - 4.0) - 0.48) * 0.28;
    const chip = (fbm2Cpu(x * 7.8 - 1.2, z * 7.8 + 2.8) - 0.5) * 0.085;
    const mask = Math.exp(-Math.pow(r / 4.6, 3.8));

    craterPos[i * 3 + 1] = (pit + rim + ledgeWave + (crag + chip) * (0.42 + bowlSteep * 1.15 + rim * 2.5)) * mask;
  }

  posAttr.array.set(craterPos);
  flatGeo.computeVertexNormals();
  const craterNorm = new Float32Array(flatGeo.attributes.normal.array);

  posAttr.array.set(flatPos);
  flatGeo.attributes.normal.array.set(flatNorm);
  posAttr.needsUpdate = true;
  flatGeo.attributes.normal.needsUpdate = true;

  return { flatPos, flatNorm, craterPos, craterNorm };
}

// Progressive studio softbox shadow decal: ultra-tight pitch-black contact pole (r ~ 0.35*R) + wide Gaussian penumbra!
function makeLayeredStudioShadowTex() {
  const size = 512;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");

  // Wide, gently diffused directional key-light penumbra
  const g1 = ctx.createRadialGradient(212, 212, 8, 212, 212, 240);
  g1.addColorStop(0.0, "rgba(0,0,0,0.56)");
  g1.addColorStop(0.28, "rgba(0,0,0,0.34)");
  g1.addColorStop(0.58, "rgba(0,0,0,0.12)");
  g1.addColorStop(0.85, "rgba(0,0,0,0.025)");
  g1.addColorStop(1.0, "rgba(0,0,0,0)");
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, size, size);

  // Ultra-tight pitch-black contact AO core right beneath the base pole (r ~ 0.35 * bombRadius)
  const g2 = ctx.createRadialGradient(264, 264, 2, 264, 264, 72);
  g2.addColorStop(0.0, "rgba(0,0,0,0.98)");
  g2.addColorStop(0.32, "rgba(0,0,0,0.84)");
  g2.addColorStop(0.68, "rgba(0,0,0,0.24)");
  g2.addColorStop(1.0, "rgba(0,0,0,0)");
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, size, size);

  return new THREE.CanvasTexture(c);
}

// High-detail subdivided fractured concrete/basalt rock slabs (NO coarse low-poly flat blocks!)
function makeFracturedConcreteSlabGeo(seed = 1.0, flatSlab = true) {
  // Detail 3 icosahedron (1280 tris!) gives crisp organic chipped rock edges & micro-facets!
  const baseGeo = new THREE.IcosahedronGeometry(flatSlab ? 0.34 : 0.22, flatSlab ? 3 : 2);
  const pos = baseGeo.attributes.position;

  const planes = [];
  for (let p = 0; p < 10; p++) {
    const ang = (p / 10) * Math.PI * 2 + h2(seed * 13 + p, 3) * 0.9;
    const tilt = (h2(seed * 17 + p, 7) - 0.42) * 0.85;
    const n = new THREE.Vector3(Math.cos(ang), tilt, Math.sin(ang)).normalize();
    const d = (flatSlab ? 0.14 : 0.10) + h2(seed * 23 + p, 11) * (flatSlab ? 0.18 : 0.11);
    planes.push({ n, d });
  }
  planes.push({ n: new THREE.Vector3(0.08 * (h2(seed, 2) - 0.5), 1, 0.08 * (h2(seed, 5) - 0.5)).normalize(), d: flatSlab ? 0.072 : 0.12 });
  planes.push({ n: new THREE.Vector3(0, -1, 0), d: flatSlab ? 0.068 : 0.10 });

  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i));
    v.x *= 1.18 + h2(seed, 19) * 0.32;
    v.z *= 0.82 + h2(seed, 29) * 0.35;
    for (const pl of planes) {
      const dist = v.dot(pl.n) - pl.d;
      if (dist > 0) {
        v.addScaledVector(pl.n, -dist * 0.95);
      }
    }
    // Multi-scale jagged chipped concrete fracture micro-displacement
    const crag1 = (fbm2Cpu(v.x * 8.5 + seed * 3.1, v.z * 8.5 - seed * 2.4) - 0.5) * 0.095;
    const crag2 = (fbm2Cpu(v.x * 22.0 - seed * 4.2, v.y * 22.0 + v.z * 22.0) - 0.5) * 0.042;
    v.x += crag1 + crag2;
    v.y += (crag1 * 0.5 + crag2 * 0.65);
    v.z -= crag1 * 0.8 - crag2;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  baseGeo.computeVertexNormals();
  return baseGeo;
}

function makeSoftCloudTex() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d");
  const puffs = [
    [128, 128, 86, 0.44], [98, 114, 62, 0.32], [154, 118, 60, 0.32],
    [118, 148, 58, 0.30], [144, 144, 52, 0.26], [128, 98, 50, 0.26],
  ];
  for (const [x, y, r, a] of puffs) {
    const g = ctx.createRadialGradient(x, y, r * 0.12, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(0.52, `rgba(255,255,255,${a * 0.38})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return new THREE.CanvasTexture(c);
}

// Anisotropic irregular glowing ash flakes & micro-sparks (ZERO uniform circular bokeh dots!)
function createAshFlakeMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uOpacity: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aMeta; // (temp, seed, stretch)
      varying vec2 vUv;
      varying vec3 vMeta;
      void main() {
        vUv = uv;
        vMeta = aMeta;
        vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vMeta;

      float h1(float n) { return fract(sin(n) * 43758.5453); }

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        // Stretch slightly vertically + irregular jagged angular ash-flake silhouette!
        p.x *= vMeta.z;
        float ang = atan(p.y, p.x);
        float jagged = 0.72 + 0.26 * sin(ang * 3.0 + vMeta.y * 6.0) + 0.14 * cos(ang * 5.0 - vMeta.y * 4.0);
        float d = length(p) / jagged;
        if (d > 1.0) discard;

        float core = exp(-d * d * 7.5);
        float halo = exp(-d * d * 2.4);
        // Varied temperatures: white-gold micro-sparks down to cooling dull cherry-red ash flakes!
        vec3 coolRed = vec3(1.15, 0.14, 0.01);
        vec3 warmOrg = vec3(2.55, 0.68, 0.06);
        vec3 hotGold = vec3(4.1,  2.55, 0.78);
        vec3 baseCol = mix(coolRed, warmOrg, vMeta.x);
        vec3 col = mix(baseCol, hotGold, core * vMeta.x);
        float alpha = (core * 0.85 + halo * 0.35) * uOpacity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function createFloorAndCrater(textures) {
  const floorY = -1.68;
  const group = new THREE.Group();
  group.position.y = floorY;

  const floorGeo = buildWarpedCartesianFloor(144, 48);
  const buffers = precomputeCraterDisplacement(floorGeo);

  for (const t of [textures.floorDiff, textures.floorArm, textures.floorNor]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
  }
  textures.floorDiff.colorSpace = THREE.SRGBColorSpace;

  const craterUniforms = {
    uCraterReveal: { value: 0.0 },
    uCraterHeat: { value: 0.0 },
    uTime: { value: 0.0 },
    uVoidColor: { value: new THREE.Color(0x06070a) },
  };

  const floorMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x272b35),
    map: textures.floorDiff,
    aoMap: textures.floorArm,
    aoMapIntensity: 1.0,
    roughnessMap: textures.floorArm,
    roughness: 0.88,
    metalnessMap: textures.floorArm,
    metalness: 0.06,
    normalMap: textures.floorNor,
    normalScale: new THREE.Vector2(1.05, 1.05),
  });

  floorMat.onBeforeCompile = (shader) => {
    shader.uniforms.uCraterReveal = craterUniforms.uCraterReveal;
    shader.uniforms.uCraterHeat = craterUniforms.uCraterHeat;
    shader.uniforms.uTime = craterUniforms.uTime;
    shader.uniforms.uVoidColor = craterUniforms.uVoidColor;

    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFloorLocal;\nvarying mat3 vFloorToView;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFloorLocal = position;\nvFloorToView = normalMatrix;");

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uCraterReveal;
        uniform float uCraterHeat;
        uniform float uTime;
        uniform vec3 uVoidColor;
        varying vec3 vFloorLocal;
        varying mat3 vFloorToView;

        vec2 hash22(vec2 p) {
          p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
          return fract(sin(p) * 43758.5453);
        }

        float hash21(vec2 p) {
          p = fract(p * vec2(234.34, 435.345));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbm2(vec2 p) {
          float s = 0.0;
          float a = 0.5;
          mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            s += a * vnoise(p);
            p = m * p * 2.04 + vec2(7.3, -4.1);
            a *= 0.5;
          }
          return s;
        }

        // True 3D world-space rock/ash noise (ZERO radial UV stretching on steep crater walls!)
        float hash3f(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }
        float vnoise3f(vec3 x) {
          vec3 i = floor(x), f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(hash3f(i+vec3(0,0,0)), hash3f(i+vec3(1,0,0)), f.x),
                mix(hash3f(i+vec3(0,1,0)), hash3f(i+vec3(1,1,0)), f.x), f.y),
            mix(mix(hash3f(i+vec3(0,0,1)), hash3f(i+vec3(1,0,1)), f.x),
                mix(hash3f(i+vec3(0,1,1)), hash3f(i+vec3(1,1,1)), f.x), f.y),
            f.z
          );
        }
        float rockFbm3(vec3 p) {
          float s = 0.0, a = 0.52;
          for (int i = 0; i < 4; i++) {
            float n = vnoise3f(p);
            s += a * (0.65 * n + 0.35 * (1.0 - abs(n * 2.0 - 1.0)));
            p = p * 2.12 + vec3(4.1, -2.7, 3.3);
            a *= 0.5;
          }
          return s;
        }

        // True Voronoi cellular charred crust plates with smooth, anti-aliased variable-width magma cracks!
        // Returns vec2(edgeDist, cellRand) -> ZERO 2D vector squiggles, ZERO dotted aliasing!
        vec2 voronoiCrust(vec2 x) {
          vec2 n = floor(x);
          vec2 f = fract(x);
          vec2 mg, mr;
          float md = 8.0;
          float cellId = 0.0;
          for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
              vec2 g = vec2(float(i), float(j));
              vec2 o = hash22(n + g);
              vec2 r = g + o - f;
              float d = dot(r, r);
              if (d < md) {
                md = d;
                mr = r;
                mg = g;
                cellId = o.x;
              }
            }
          }
          md = 8.0;
          for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
              vec2 g = mg + vec2(float(i), float(j));
              vec2 o = hash22(n + g);
              vec2 r = g + o - f;
              if (dot(mr - r, mr - r) > 0.0001) {
                md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
              }
            }
          }
          return vec2(md, cellId);
        }`
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        float dist = length(vFloorLocal.xz);
        if (uCraterReveal > 0.01) {
          float ashNoise = fbm2(vFloorLocal.xz * 2.4);
          float fineSoot = fbm2(vFloorLocal.xz * 7.2);
          float ang = atan(vFloorLocal.z, vFloorLocal.x);
          // Radial blast-scorch rays fading naturally into the studio slate floor
          float rayNoise = fbm2(vec2(cos(ang) * 2.8 + dist * 0.18, sin(ang) * 2.8 + dist * 0.18));
          float blastRays = smoothstep(0.25, 0.85, rayNoise);
          float blastApron = (1.0 - smoothstep(1.3, 5.6, dist)) * (0.45 + 0.55 * blastRays) * uCraterReveal;

          // PURE 3D world-space fractured basalt/charred concrete inside the crater (100% eliminates radial UV stretch!)
          float pitMask = (1.0 - smoothstep(0.95, 2.45, dist)) * uCraterReveal;
          float wallMask = smoothstep(0.35, 1.35, dist) * (1.0 - smoothstep(1.45, 2.55, dist)) * uCraterReveal;

          float coarseRock = rockFbm3(vFloorLocal * 2.6 + vec3(1.2, -0.7, 2.4));
          float fineGrit   = rockFbm3(vFloorLocal * 8.5 + vec3(-3.1, 2.3, -1.8));
          float microAsh   = vnoise3f(vFloorLocal * 24.0);
          float sootPatch  = smoothstep(0.28, 0.76, rockFbm3(vFloorLocal * 1.6 + vec3(5.1, 0.0, -3.2)));

          vec3 charredPit  = vec3(0.011, 0.011, 0.013) * (0.40 + 1.05 * coarseRock) * (0.65 + 0.55 * microAsh);
          vec3 spalledWall = vec3(0.024, 0.025, 0.029) * (0.35 + 1.15 * coarseRock) * (0.45 + 0.85 * fineGrit);
          spalledWall = mix(spalledWall, vec3(0.009, 0.009, 0.011), sootPatch * 0.62);

          // Recessed pitch-black charred crust border immediately flanking the glowing Voronoi magma splits!
          vec2 cWarp = vec2(fbm2(vFloorLocal.xz * 1.9 + vec2(1.4, -2.3)), fbm2(vFloorLocal.xz * 1.9 + vec2(-3.1, 4.2)));
          vec2 cVor = voronoiCrust(vFloorLocal.xz * 2.45 + (cWarp - 0.5) * 1.15);
          float crustEdgeAO = smoothstep(0.04, 0.28, cVor.x);
          charredPit *= (0.18 + 0.82 * crustEdgeAO);

          diffuseColor.rgb = mix(diffuseColor.rgb, charredPit, pitMask * 0.98);
          diffuseColor.rgb = mix(diffuseColor.rgb, spalledWall, wallMask * 0.94);
          diffuseColor.rgb *= mix(1.0, 0.22, blastApron * 0.86);
        }`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `// Suppress planar XZ floor normalMap inside the steep crater bowl so ZERO radial UV smear can appear!
        float craterFlatMask = (1.0 - smoothstep(1.25, 2.45, length(vFloorLocal.xz))) * uCraterReveal;
        vec3 baseGeoNormal = normal;
        #include <normal_fragment_maps>
        normal = normalize(mix(normal, baseGeoNormal, craterFlatMask));
        if (uCraterReveal > 0.01) {
          float dWall = length(vFloorLocal.xz);
          float wallBumpMask = (1.0 - smoothstep(1.55, 3.3, dWall)) * uCraterReveal;
          if (wallBumpMask > 0.005) {
            // Pure 3D world-space analytic fractured concrete/basalt rock spall normal relief (ZERO UV stretch!)
            const float e = 0.028;
            vec3 p3 = vFloorLocal * 3.8;
            float hC = rockFbm3(p3) * 0.62 + vnoise3f(p3 * 3.2) * 0.38;
            float hX = rockFbm3(p3 + vec3(e, 0.0, 0.0)) * 0.62 + vnoise3f((p3 + vec3(e, 0.0, 0.0)) * 3.2) * 0.38;
            float hY = rockFbm3(p3 + vec3(0.0, e, 0.0)) * 0.62 + vnoise3f((p3 + vec3(0.0, e, 0.0)) * 3.2) * 0.38;
            float hZ = rockFbm3(p3 + vec3(0.0, 0.0, e)) * 0.62 + vnoise3f((p3 + vec3(0.0, 0.0, e)) * 3.2) * 0.38;
            vec3 rockGrad = vec3(hX - hC, hY - hC, hZ - hC) / e;
            // Carve physical beveled lip along Voronoi crust cracks in the deep pit!
            if (dWall < 1.45) {
              vec2 cw = vec2(fbm2(vFloorLocal.xz * 1.9 + vec2(1.4, -2.3)), fbm2(vFloorLocal.xz * 1.9 + vec2(-3.1, 4.2)));
              vec2 q0 = vFloorLocal.xz * 2.45 + (cw - 0.5) * 1.15;
              float c0 = smoothstep(0.0, 0.18, voronoiCrust(q0).x);
              float cX = smoothstep(0.0, 0.18, voronoiCrust(q0 + vec2(0.045, 0.0)).x);
              float cZ = smoothstep(0.0, 0.18, voronoiCrust(q0 + vec2(0.0, 0.045)).x);
              float pitB = 1.0 - smoothstep(0.4, 1.38, dWall);
              rockGrad.x += ((cX - c0) / 0.045) * 0.85 * pitB;
              rockGrad.z += ((cZ - c0) / 0.045) * 0.85 * pitB;
            }
            vec3 vGrad = vFloorToView * rockGrad;
            vec3 tGrad = vGrad - normal * dot(vGrad, normal);
            normal = normalize(normal - tGrad * 0.24 * wallBumpMask);
          }
        }`
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        if (uCraterReveal > 0.01) {
          float rMask = (1.0 - smoothstep(1.2, 4.6, length(vFloorLocal.xz))) * uCraterReveal;
          roughnessFactor = mix(roughnessFactor, 0.95, rMask);
        }`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        if (uCraterHeat > 0.01 && uCraterReveal > 0.01) {
          float dPit = length(vFloorLocal.xz);
          float pitMask = 1.0 - smoothstep(0.18, 1.36, dPit);
          if (pitMask > 0.001) {
            // Patchy non-uniform fractured crust splits: jagged molten pockets + fine dying cherry-red hairlines + dead charcoal breaks!
            vec2 warp = vec2(fbm2(vFloorLocal.xz * 1.9 + vec2(1.4, -2.3)), fbm2(vFloorLocal.xz * 1.9 + vec2(-3.1, 4.2)));
            vec2 q = vFloorLocal.xz * 2.45 + (warp - 0.5) * 1.15;
            vec2 vor = voronoiCrust(q);
            float edgeD = vor.x;

            float centerHeat = 1.0 - smoothstep(0.0, 1.22, dPit);
            // Multi-scale irregular heat pockets so brightness & width vary organically (NOT a uniform glowing vector web!)
            float heatIsland = fbm2(vFloorLocal.xz * 2.3 + vec2(-2.4, 3.7));
            float hotPool = smoothstep(0.46, 0.78, heatIsland + centerHeat * 0.25);
            float fineBranch = smoothstep(0.24, 0.62, fbm2(vFloorLocal.xz * 4.5 + vec2(3.2, -1.9)));

            float crackW = mix(0.010, 0.165, hotPool * centerHeat) + fineBranch * 0.022 * centerHeat;
            float aa = max(fwidth(edgeD) * 1.35, 0.010);
            float fissureMask = 1.0 - smoothstep(crackW * 0.15, crackW + aa, edgeD);
            float deepCore = 1.0 - smoothstep(0.0, crackW * 0.36 + aa * 0.4, edgeD);

            // Asymmetric dead-ash occlusion breaks up continuity so it feels like real smashed cooling crust
            float ashBreak = smoothstep(0.34, 0.74, fbm2(vFloorLocal.xz * 2.1 + vec2(5.2, -1.8)) + hotPool * 0.38);
            float pulse = 0.85 + 0.15 * sin(uTime * 1.9 + vor.y * 6.28);

            float intensity = fissureMask * ashBreak * pitMask * uCraterHeat * pulse * (0.28 + 0.95 * hotPool);
            vec3 cherryEdge = vec3(0.95, 0.05, 0.004);
            vec3 moltenOrg  = vec3(2.35, 0.52, 0.03);
            vec3 hotYellow  = vec3(3.65, 2.05, 0.40);
            vec3 crackCol = mix(cherryEdge, moltenOrg, smoothstep(0.18, 0.78, fissureMask * (0.4 + 0.6 * hotPool)));
            crackCol = mix(crackCol, hotYellow, deepCore * hotPool * centerHeat);

            // Patchy glowing ember bed deep in the hottest central pockets
            float bedGlow = pow(max(0.0, 1.0 - dPit / 0.78), 2.4) * hotPool * ashBreak * 0.65;
            totalEmissiveRadiance += crackCol * intensity * 1.48 + vec3(1.45, 0.28, 0.02) * bedGlow * uCraterHeat;
          }
        }`
      )
      .replace(
        "#include <dithering_fragment>",
        `// Post-lighting quadratic radial void fade -> ZERO horizon edge even during bright explosions!
        float distFade = 1.0 - smoothstep(3.8, 12.6, length(vFloorLocal.xz));
        gl_FragColor.rgb = mix(uVoidColor, gl_FragColor.rgb, distFade * distFade);
        #include <dithering_fragment>`
      );
  };

  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.receiveShadow = true;
  group.add(floorMesh);

  // Dual-zone progressive studio shadow + tight pitch-black contact AO under the intact bomb
  const contactAO = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 5.6),
    new THREE.MeshBasicMaterial({
      map: makeLayeredStudioShadowTex(),
      transparent: true,
      depthWrite: false,
      opacity: 0.98,
    })
  );
  contactAO.rotation.x = -Math.PI / 2;
  contactAO.position.set(-0.22, 0.003, -0.16);
  group.add(contactAO);

  // --- 3 Scales of Static Fractured Concrete/Basalt Rim Slabs & Inner-Slope Rubble (ZERO smooth grey blocks!) ---
  const slabMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x21242d),
    map: textures.floorDiff,
    roughnessMap: textures.floorArm,
    roughness: 0.94,
    metalness: 0.02,
    normalMap: textures.floorNor,
    normalScale: new THREE.Vector2(1.35, 1.35),
    envMapIntensity: 0.22,
  });

  // High-frequency 3D concrete aggregate roughness + 3D stone normal bump + blast-facing soot scorching!
  slabMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSlabWorld;\nvarying vec3 vSlabNormW;\nvarying mat3 vSlabToView;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec4 sWp = modelMatrix * vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          sWp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
          vSlabNormW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        #else
          vSlabNormW = normalize(mat3(modelMatrix) * objectNormal);
        #endif
        vSlabWorld = sWp.xyz;
        vSlabToView = mat3(viewMatrix);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vSlabWorld;
        varying vec3 vSlabNormW;
        varying mat3 vSlabToView;
        float sHash(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }
        float sNoise(vec3 x) {
          vec3 i = floor(x), f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(sHash(i+vec3(0,0,0)), sHash(i+vec3(1,0,0)), f.x),
                mix(sHash(i+vec3(0,1,0)), sHash(i+vec3(1,1,0)), f.x), f.y),
            mix(mix(sHash(i+vec3(0,0,1)), sHash(i+vec3(1,0,1)), f.x),
                mix(sHash(i+vec3(0,1,1)), sHash(i+vec3(1,1,1)), f.x), f.y),
            f.z
          );
        }
        float slabRockH(vec3 p) {
          return sNoise(p * 11.0) * 0.55 + sNoise(p * 28.0 + vec3(3.1, -1.7, 2.3)) * 0.30 + sNoise(p * 62.0) * 0.15;
        }`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        // Rich fractured concrete/basalt aggregate speckle + deep blast-facing soot scorching!
        float agg = slabRockH(vSlabWorld);
        float dustEdge = smoothstep(0.62, 0.90, agg);
        vec3 baseStone = vec3(0.042, 0.044, 0.052) * (0.42 + 1.15 * agg);
        baseStone += vec3(0.032, 0.031, 0.030) * dustEdge;
        vec3 toCenter = normalize(vec3(-vSlabWorld.x, -0.35, -vSlabWorld.z) + vec3(1e-5));
        float blastFacing = clamp(dot(normalize(vSlabNormW), toCenter) * 0.65 + 0.35, 0.0, 1.0);
        float bottomChar = 1.0 - smoothstep(-1.72, -1.32, vSlabWorld.y);
        float scorch = clamp(blastFacing * 0.68 + bottomChar * 0.60, 0.0, 0.88);
        diffuseColor.rgb = baseStone * (1.0 - scorch * 0.78);`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `// Pure 3D fractured concrete micro-bump (kills smooth flat-shaded low-poly look!)
        const float se = 0.014;
        float shC = slabRockH(vSlabWorld);
        float shX = slabRockH(vSlabWorld + vec3(se, 0.0, 0.0));
        float shY = slabRockH(vSlabWorld + vec3(0.0, se, 0.0));
        float shZ = slabRockH(vSlabWorld + vec3(0.0, 0.0, se));
        vec3 sGradW = vec3(shX - shC, shY - shC, shZ - shC) / se;
        vec3 sGradV = vSlabToView * sGradW;
        vec3 sTang = sGradV - normal * dot(sGradV, normal);
        normal = normalize(normal - sTang * 0.14);`
      );
  };

  // 1) Hero Fractured Tilted Concrete Floor Slabs
  const heroSlabCount = 18;
  const heroSlabGeo = makeFracturedConcreteSlabGeo(1.7, true);
  const heroSlabs = new THREE.InstancedMesh(heroSlabGeo, slabMat, heroSlabCount);
  heroSlabs.castShadow = true;
  heroSlabs.receiveShadow = true;
  heroSlabs.visible = false;

  // 2) Medium Angular Chipped Concrete Chunks (including scattered charred chunks along the inner pit slope!)
  const medChunkCount = 54;
  const medChunkGeo = makeFracturedConcreteSlabGeo(4.3, false);
  const medChunks = new THREE.InstancedMesh(medChunkGeo, slabMat, medChunkCount);
  medChunks.castShadow = true;
  medChunks.receiveShadow = true;
  medChunks.visible = false;

  // 3) Fine Gravel & Fractured Ash Pebbles across rim, inner slope & scorched ejecta apron
  const gravelCount = 120;
  const gravelGeo = makeFracturedConcreteSlabGeo(8.9, false);
  const gravelMesh = new THREE.InstancedMesh(gravelGeo, slabMat, gravelCount);
  gravelMesh.receiveShadow = true;
  gravelMesh.visible = false;

  const dummy = new THREE.Object3D();
  const clusterAngles = [0.18, 1.12, 2.08, 3.18, 4.35, 5.42];

  for (let i = 0; i < heroSlabCount; i++) {
    const a = clusterAngles[i % clusterAngles.length] + (h2(i, 7) - 0.5) * 0.72;
    const rad = 1.66 + h2(i, 19) * 0.44;
    const sx = 0.85 + h2(i, 29) * 1.15;
    const sy = 0.72 + h2(i, 37) * 0.70;
    const sz = 0.80 + h2(i, 43) * 1.05;
    // Seat outer skirts slightly deeper into the torn concrete lip!
    dummy.position.set(Math.cos(a) * rad, 0.07 + h2(i, 53) * 0.09, Math.sin(a) * rad);
    dummy.rotation.set(0, -a + (h2(i, 61) - 0.5) * 0.65, 0);
    dummy.rotateZ(0.32 + h2(i, 67) * 0.36);
    dummy.rotateX((h2(i, 71) - 0.5) * 0.30);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    heroSlabs.setMatrixAt(i, dummy.matrix);
  }
  heroSlabs.instanceMatrix.needsUpdate = true;
  group.add(heroSlabs);

  for (let i = 0; i < medChunkCount; i++) {
    const a = h2(i, 11) * Math.PI * 2;
    const isInnerSlope = i < 18;
    const rad = isInnerSlope
      ? 0.68 + h2(i, 23) * 0.88
      : 1.48 + Math.pow(h2(i, 23), 0.75) * 1.85;
    const sc = isInnerSlope ? 0.18 + h2(i, 31) * 0.32 : 0.26 + h2(i, 31) * 0.50;
    const yPos = isInnerSlope
      ? -1.02 * Math.exp(-Math.pow(rad / 1.46, 3.0)) + 0.04
      : 0.02 + h2(i, 41) * 0.07 - (rad > 2.4 ? 0.04 : 0);
    dummy.position.set(Math.cos(a) * rad, yPos, Math.sin(a) * rad);
    dummy.rotation.set(h2(i, 47) * 2.0, h2(i, 59) * Math.PI * 2, h2(i, 61) * 2.0);
    dummy.scale.set(sc * (0.8 + h2(i, 73) * 0.6), sc * 0.62, sc * (0.8 + h2(i, 79) * 0.5));
    dummy.updateMatrix();
    medChunks.setMatrixAt(i, dummy.matrix);
  }
  medChunks.instanceMatrix.needsUpdate = true;
  group.add(medChunks);

  for (let i = 0; i < gravelCount; i++) {
    const a = h2(i, 101) * Math.PI * 2;
    const isInner = i < 36;
    const rad = isInner
      ? 0.45 + h2(i, 103) * 1.18
      : 1.38 + Math.pow(h2(i, 103), 0.72) * 3.15;
    const sc = 0.065 + h2(i, 107) * 0.15;
    const yBase = isInner
      ? -1.05 * Math.exp(-Math.pow(rad / 1.46, 3.0)) + 0.02
      : (rad < 1.95 ? 0.09 : 0.0);
    dummy.position.set(Math.cos(a) * rad, yBase, Math.sin(a) * rad);
    dummy.rotation.set(h2(i, 109) * 3.1, h2(i, 113) * 6.2, h2(i, 127) * 3.1);
    dummy.scale.set(sc * 1.2, sc * 0.72, sc);
    dummy.updateMatrix();
    gravelMesh.setMatrixAt(i, dummy.matrix);
  }
  gravelMesh.instanceMatrix.needsUpdate = true;
  group.add(gravelMesh);

  // Strong warm molten pit bounce light illuminating the steep inner walls & underside of tilted concrete slabs!
  const pitLight = new THREE.PointLight(0xff5214, 0, 7.5, 1.75);
  pitLight.position.set(0, 0.18, 0);
  group.add(pitLight);

  // Layered curling warm-underlit translucent heat-smoke wisps drifting lazily out of the glowing fissures!
  const cloudTex = makeSoftCloudTex();
  const warmWispCol = new THREE.Color(0x885c42);
  const coolWispCol = new THREE.Color(0x4b5262);
  const wisps = [];
  for (let i = 0; i < 18; i++) {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: cloudTex,
        color: 0x525968,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    group.add(s);
    wisps.push({
      sprite: s,
      age: (i / 18) * 4.5,
      maxAge: 3.6 + (i % 5) * 0.42,
      dx: (h2(i, 91) - 0.5) * 0.24,
      dz: (h2(i, 97) - 0.5) * 0.24,
      rot: (h2(i, 101) - 0.5) * 0.4,
      phase: i * 1.41,
      ribbon: i % 3,
    });
  }

  // Anisotropic jagged glowing ash flakes & micro-sparks (ZERO uniform bokeh circles!)
  const ashCount = 42;
  const ashGeo = new THREE.PlaneGeometry(0.075, 0.115);
  const ashMetaArr = new Float32Array(ashCount * 3);
  for (let i = 0; i < ashCount; i++) {
    ashMetaArr[i * 3] = 0.25 + h2(i, 149) * 0.75; // temperature (dull red -> bright gold)
    ashMetaArr[i * 3 + 1] = h2(i, 151) * 10.0;   // shape seed
    ashMetaArr[i * 3 + 2] = 1.15 + h2(i, 157) * 1.1; // anisotropic elongation
  }
  ashGeo.setAttribute("aMeta", new THREE.InstancedBufferAttribute(ashMetaArr, 3));

  const ashMat = createAshFlakeMaterial();
  const ashMesh = new THREE.InstancedMesh(ashGeo, ashMat, ashCount);
  ashMesh.visible = false;
  ashMesh.frustumCulled = false;
  group.add(ashMesh);

  const ashState = Array.from({ length: ashCount }, (_, i) => ({
    age: (i / ashCount) * 3.8,
    maxAge: 2.4 + h2(i, 107) * 2.3,
    x: (h2(i, 109) - 0.5) * 1.35,
    z: (h2(i, 113) - 0.5) * 1.35,
    phase: h2(i, 127) * Math.PI * 2,
    speed: 0.34 + h2(i, 131) * 0.44,
    size: 0.35 + h2(i, 137) * 0.95,
  }));

  function revealCrater() {
    floorGeo.attributes.position.array.set(buffers.craterPos);
    floorGeo.attributes.normal.array.set(buffers.craterNorm);
    floorGeo.attributes.position.needsUpdate = true;
    floorGeo.attributes.normal.needsUpdate = true;
    contactAO.visible = false;
    heroSlabs.visible = true;
    medChunks.visible = true;
    gravelMesh.visible = true;
    ashMesh.visible = true;
    craterUniforms.uCraterReveal.value = 1.0;
    craterUniforms.uCraterHeat.value = 1.35;
    pitLight.intensity = 7.2;
  }

  function resetFloor() {
    floorGeo.attributes.position.array.set(buffers.flatPos);
    floorGeo.attributes.normal.array.set(buffers.flatNorm);
    floorGeo.attributes.position.needsUpdate = true;
    floorGeo.attributes.normal.needsUpdate = true;
    contactAO.visible = true;
    heroSlabs.visible = false;
    medChunks.visible = false;
    gravelMesh.visible = false;
    ashMesh.visible = false;
    craterUniforms.uCraterReveal.value = 0.0;
    craterUniforms.uCraterHeat.value = 0.0;
    pitLight.intensity = 0;
    ashMat.uniforms.uOpacity.value = 0;
    for (const w of wisps) w.sprite.material.opacity = 0;
  }

  function update(dt, elapsed, expTime, isExploded, camera) {
    craterUniforms.uTime.value = elapsed;
    if (!isExploded) return;

    const heat = 0.62 + 0.85 * Math.exp(-expTime * 0.22);
    craterUniforms.uCraterHeat.value = heat;
    pitLight.intensity = 2.6 + 4.8 * Math.exp(-expTime * 0.35);

    const wispRamp = Math.min(1.0, Math.max(0.0, (expTime - 1.5) * 0.68));
    for (const w of wisps) {
      w.age += dt;
      if (w.age >= w.maxAge) {
        w.age = 0;
        const rOff = (w.ribbon - 1) * 0.35;
        w.sprite.position.set(rOff + (Math.random() - 0.5) * 0.45, -0.45, (Math.random() - 0.5) * 0.55);
        w.sprite.material.rotation = Math.random() * Math.PI * 2;
      }
      const t = w.age / w.maxAge;
      const curl = Math.sin(elapsed * 0.9 + w.phase + t * 3.8) * 0.18;
      w.sprite.position.x += (w.dx + curl) * dt;
      w.sprite.position.y = -0.45 + t * 3.1;
      w.sprite.position.z += (w.dz - curl * 0.7) * dt;
      const sc = 0.48 + t * 1.95;
      w.sprite.scale.set(sc, sc * 1.15, 1);
      w.sprite.material.rotation += w.rot * dt;
      w.sprite.material.color.lerpColors(warmWispCol, coolWispCol, Math.min(1, t * 2.1));
      w.sprite.material.opacity = wispRamp * Math.sin(t * Math.PI) * 0.28;
    }

    ashMat.uniforms.uOpacity.value = wispRamp * 0.95;
    for (let i = 0; i < ashCount; i++) {
      const a = ashState[i];
      a.age += dt;
      if (a.age >= a.maxAge) {
        a.age = 0;
        a.x = (Math.random() - 0.5) * 1.3;
        a.z = (Math.random() - 0.5) * 1.3;
      }
      const t = a.age / a.maxAge;
      const swirl = elapsed * 1.35 + a.phase;
      dummy.position.set(
        a.x + Math.sin(swirl + t * 2.8) * 0.34 * t,
        -0.38 + t * a.speed * 4.3,
        a.z + Math.cos(swirl * 0.85 + t * 2.3) * 0.34 * t
      );
      dummy.quaternion.copy(camera.quaternion);
      const pulse = 0.72 + 0.28 * Math.sin(elapsed * 7.5 + a.phase);
      dummy.scale.setScalar(Math.sin(t * Math.PI) * a.size * pulse);
      dummy.updateMatrix();
      ashMesh.setMatrixAt(i, dummy.matrix);
    }
    ashMesh.instanceMatrix.needsUpdate = true;
  }

  return { group, floorY, revealCrater, resetFloor, update };
}
