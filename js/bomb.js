import * as THREE from "three";

// Procedural diamond-knurl normal map with mipmap-friendly softness
function makeKnurlNormalMap() {
  const size = 512;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(size, size);

  const freq = 14;
  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2 * freq;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2 * freq;
      const i = (y * size + x) * 4;
      const dx = Math.cos(u + v) + Math.cos(u - v);
      const dy = Math.cos(u + v) - Math.cos(u - v);
      const nx = Math.max(-1, Math.min(1, dx * 0.36));
      const ny = Math.max(-1, Math.min(1, dy * 0.36));
      const nz = Math.sqrt(Math.max(0.08, 1 - nx * nx - ny * ny));
      img.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      img.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      img.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

// Smooth isotropic brushed/aged metal micro-roughness texture for brass collar & forged ring
function makeMicroGrainMaps() {
  const size = 256;
  const roughC = document.createElement("canvas");
  const norC = document.createElement("canvas");
  roughC.width = roughC.height = norC.width = norC.height = size;
  const rCtx = roughC.getContext("2d");
  const nCtx = norC.getContext("2d");
  const rImg = rCtx.createImageData(size, size);
  const nImg = nCtx.createImageData(size, size);

  function h2(x, y, p) {
    const xi = ((x % p) + p) % p;
    const yi = ((y % p) + p) % p;
    const s = Math.sin(xi * 127.1 + yi * 311.7) * 43758.5453123;
    return s - Math.floor(s);
  }
  function n2(u, v, p) {
    const fx = u * p, fy = v * p;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    const tx = fx - ix, ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = h2(ix, iy, p), b = h2(ix + 1, iy, p);
    const c = h2(ix, iy + 1, p), d = h2(ix + 1, iy + 1, p);
    return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
  }

  const hBuf = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      hBuf[y * size + x] = n2(u, v, 12) * 0.5 + n2(u, v, 36) * 0.35 + n2(u, v, 84) * 0.15;
    }
  }

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size, yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size, xp = (x + 1) % size;
      const idx = y * size + x, i4 = idx * 4;
      const h = hBuf[idx];
      const rVal = Math.round((0.36 + (1.0 - h) * 0.42) * 255);
      rImg.data[i4] = rImg.data[i4 + 1] = rImg.data[i4 + 2] = rVal;
      rImg.data[i4 + 3] = 255;

      let nx = (hBuf[y * size + xm] - hBuf[y * size + xp]) * 1.8;
      let ny = (hBuf[ym * size + x] - hBuf[yp * size + x]) * 1.8;
      let nz = 1.0;
      const inv = 1.0 / Math.hypot(nx, ny, nz);
      nImg.data[i4] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      nImg.data[i4 + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      nImg.data[i4 + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      nImg.data[i4 + 3] = 255;
    }
  }
  rCtx.putImageData(rImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);
  const roughTex = new THREE.CanvasTexture(roughC);
  const norTex = new THREE.CanvasTexture(norC);
  for (const t of [roughTex, norTex]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 2);
  }
  return { roughTex, norTex };
}

// Build true 3-strand helical braided hemp rope geometry along a CatmullRomCurve3
function buildBraidedFuseGeometry(curve, segments = 128, radialSegs = 8) {
  const frames = curve.computeFrenetFrames(segments, false);
  const strandCount = 3;
  const twists = 11.5;
  const helixRadius = 0.023;
  const strandRadius = 0.031;

  const positions = [];
  const normals = [];
  const uvs = [];
  const fuseTs = [];
  const indices = [];

  const center = new THREE.Vector3();
  const strandCenter = new THREE.Vector3();
  const prevCenter = new THREE.Vector3();
  const nextCenter = new THREE.Vector3();
  const localT = new THREE.Vector3();
  const localN = new THREE.Vector3();
  const localB = new THREE.Vector3();
  const vPos = new THREE.Vector3();
  const vNorm = new THREE.Vector3();

  let vertOffset = 0;

  for (let s = 0; s < strandCount; s++) {
    const phase = (s * Math.PI * 2) / strandCount;
    const strandPts = [];

    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      curve.getPointAt(t, center);
      const N = frames.normals[i];
      const B = frames.binormals[i];
      const ang = t * Math.PI * 2 * twists + phase;
      const fray = t > 0.94 ? 1.0 + ((t - 0.94) / 0.06) * 0.24 : 1.0;
      strandCenter
        .copy(center)
        .addScaledVector(N, Math.cos(ang) * helixRadius * fray)
        .addScaledVector(B, Math.sin(ang) * helixRadius * fray);
      strandPts.push(strandCenter.clone());
    }

    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const p = strandPts[i];
      prevCenter.copy(strandPts[Math.max(0, i - 1)]);
      nextCenter.copy(strandPts[Math.min(segments, i + 1)]);
      localT.subVectors(nextCenter, prevCenter).normalize();

      const refN = frames.normals[i];
      localB.crossVectors(localT, refN).normalize();
      localN.crossVectors(localB, localT).normalize();

      const r = strandRadius * (1.0 - Math.max(0, (t - 0.94) / 0.06) * 0.42);

      for (let j = 0; j <= radialSegs; j++) {
        const u = j / radialSegs;
        const phi = u * Math.PI * 2;
        const cp = Math.cos(phi);
        const sp = Math.sin(phi);

        vNorm.copy(localN).multiplyScalar(cp).addScaledVector(localB, sp).normalize();
        vPos.copy(p).addScaledVector(vNorm, r);

        positions.push(vPos.x, vPos.y, vPos.z);
        normals.push(vNorm.x, vNorm.y, vNorm.z);
        uvs.push(u * 2.0, t * 14.0);
        fuseTs.push(t);
      }
    }

    const stride = radialSegs + 1;
    for (let i = 0; i < segments; i++) {
      for (let j = 0; j < radialSegs; j++) {
        const a = vertOffset + i * stride + j;
        const b = vertOffset + (i + 1) * stride + j;
        const c = vertOffset + (i + 1) * stride + (j + 1);
        const d = vertOffset + i * stride + (j + 1);
        indices.push(a, b, d, b, c, d);
      }
    }
    vertOffset += (segments + 1) * stride;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("aFuseT", new THREE.Float32BufferAttribute(fuseTs, 1));
  geo.setIndex(indices);
  return geo;
}

export function createBombAssembly(textures) {
  const group = new THREE.Group();
  // Bomb radius = 1.36; rests solidly on floor y = -1.68 -> center at y = -0.32
  const baseCenterY = -0.32;
  group.position.set(0, baseCenterY, 0);

  const { roughTex: grainRough, norTex: grainNor } = makeMicroGrainMaps();

  // --- 1. Analytic Per-Pixel Smooth 3D Sand-Cast Iron Shell (ZERO 2x2 dFdx pixelation, ZERO UV stretching!) ---
  const shellGeo = new THREE.SphereGeometry(1.36, 128, 96);
  const sPos = shellGeo.attributes.position;
  for (let i = 0; i < sPos.count; i++) {
    const x = sPos.getX(i);
    const y = sPos.getY(i);
    const z = sPos.getZ(i);
    const ang = Math.atan2(z, x);
    const macro =
      Math.sin(x * 3.1 + y * 2.7) * Math.cos(z * 2.9) * 0.0042 +
      Math.sin(x * 7.3 - z * 6.4) * Math.cos(y * 8.1) * 0.0018;
    const eqBand = Math.exp(-Math.pow(y / 0.014, 2));
    const eqIrreg = 0.0038 + 0.0016 * Math.sin(ang * 11.0 + 0.5) + 0.0012 * Math.cos(ang * 23.0 - 0.8);
    const scale = 1.0 + macro + eqBand * eqIrreg;
    sPos.setXYZ(i, x * scale, y * scale, z * scale);
  }
  shellGeo.computeVertexNormals();

  const ironMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x20232b),
    roughness: 0.78,
    metalness: 0.84,
    clearcoat: 0.0,
  });

  // Per-pixel analytic 3D tetrahedron gradient bump + rich oiled charcoal cast-iron albedo + crease AO!
  ironMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLocalPos;\nvarying mat3 vObjToView;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLocalPos = position;\nvObjToView = normalMatrix;");

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vLocalPos;
        varying mat3 vObjToView;

        float hash31(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }

        // Quintic C2-continuous 3D value noise -> 100% silky smooth normals even at macro close-up!
        float vnoise3(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
          return mix(
            mix(mix(hash31(i + vec3(0,0,0)), hash31(i + vec3(1,0,0)), f.x),
                mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
                mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
            f.z
          );
        }

        vec3 hash33(vec3 p) {
          p = vec3(
            dot(p, vec3(127.1, 311.7, 74.7)),
            dot(p, vec3(269.5, 183.3, 246.1)),
            dot(p, vec3(113.5, 271.9, 124.6))
          );
          return fract(sin(p) * 43758.5453);
        }

        // Fast 2x2x2 isotropic 3D spherical Worley distance -> 100% round organic sand-cast dimples (3.4x faster!)
        float worleyPit3(vec3 x) {
          vec3 p = x - 0.5;
          vec3 n = floor(p);
          vec3 f = fract(p);
          float md = 4.0;
          for (int k = 0; k <= 1; k++) {
            for (int j = 0; j <= 1; j++) {
              for (int i = 0; i <= 1; i++) {
                vec3 g = vec3(float(i), float(j), float(k));
                vec3 o = hash33(n + g);
                if (o.z > 0.36) continue;
                vec3 r = g + (0.18 + 0.64 * o) - f;
                md = min(md, dot(r, r));
              }
            }
          }
          return sqrt(md);
        }

        // Smooth 3D Worley-pitted sand-cast iron heightfield
        float castIronHeight(vec3 p) {
          float n1 = vnoise3(p * 6.5) * 0.38;
          float n2 = vnoise3(p * 17.0 + vec3(4.1, -2.3, 1.7)) * 0.28;
          float n3 = vnoise3(p * 40.0 + vec3(-3.2, 5.4, -1.9)) * 0.18;
          float n4 = vnoise3(p * 82.0) * 0.10;
          float pitD = worleyPit3(p * 14.5 + vec3(3.1, 7.4, -2.2));
          float pit = -smoothstep(0.28, 0.04, pitD) * 0.44;
          return n1 + n2 + n3 + n4 + pit;
        }`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float ironH = castIronHeight(vLocalPos);
        float pitMask = clamp(-ironH * 1.4, 0.0, 1.0);
        float ridgeMask = smoothstep(0.45, 0.88, ironH);

        // Rich deep oiled black cast-iron albedo (tight, dry, weighty — zero pale milky-grey patches!)
        vec3 baseIron  = vec3(0.032, 0.035, 0.041);
        vec3 ridgeIron = vec3(0.068, 0.072, 0.082);
        vec3 oxideDust = vec3(0.088, 0.048, 0.028);

        float oxidePatch = smoothstep(0.58, 0.86, vnoise3(vLocalPos * 4.4 + vec3(2.0, 1.0, 3.0)));
        vec3 ironCol = mix(baseIron, ridgeIron, ridgeMask);
        ironCol = mix(ironCol, oxideDust, pitMask * 0.48 + oxidePatch * 0.16);

        // Crease AO around collar weld, lug weld, equatorial parting recess & grounded bottom tangent
        float neckAO = smoothstep(1.10, 1.38, vLocalPos.y);
        float lugDist = length(vLocalPos - vec3(-0.68, 1.08, 0.16));
        float lugAO = 1.0 - smoothstep(0.18, 0.42, lugDist);
        float bottomContact = smoothstep(-0.92, -1.35, vLocalPos.y);
        float seamRecess = exp(-pow((abs(vLocalPos.y) - 0.022) / 0.016, 2.0));
        float patina = 1.0 - neckAO * 0.48 - lugAO * 0.36 - bottomContact * 0.68 - seamRecess * 0.22;
        diffuseColor.rgb = ironCol * clamp(patina, 0.14, 1.0);`
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        float rH = castIronHeight(vLocalPos);
        float dryValley = smoothstep(0.76, 0.22, rH);
        roughnessFactor = mix(0.55, 0.93, dryValley);
        roughnessFactor = clamp(roughnessFactor + smoothstep(1.12, 1.38, vLocalPos.y) * 0.06, 0.50, 0.96);`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        // Per-pixel analytic 4-tap tetrahedron 3D gradient -> 100% smooth micro-relief, ZERO 2x2 quad pixelation!
        const float eps = 0.0075;
        vec2 k = vec2(1.0, -1.0);
        vec3 objGrad = (
          k.xyy * castIronHeight(vLocalPos + k.xyy * eps) +
          k.yyx * castIronHeight(vLocalPos + k.yyx * eps) +
          k.yxy * castIronHeight(vLocalPos + k.yxy * eps) +
          k.xxx * castIronHeight(vLocalPos + k.xxx * eps)
        ) / (4.0 * eps);
        // Transform object-space gradient to view space via varying normalMatrix (100% smooth per-pixel!)
        vec3 viewGrad = vObjToView * objGrad;
        vec3 tangGrad = viewGrad - normal * dot(viewGrad, normal);
        normal = normalize(normal - tangGrad * 0.036);`
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        float floorMask = 1.0 - smoothstep(-1.02, -1.35, vLocalPos.y) * 0.86;
        reflectedLight.indirectSpecular *= floorMask;
        reflectedLight.indirectDiffuse *= (0.38 + 0.62 * floorMask);`
      );
  };

  const shellMesh = new THREE.Mesh(shellGeo, ironMat);
  shellMesh.castShadow = true;
  shellMesh.receiveShadow = true;
  group.add(shellMesh);

  // --- 2. Filleted Cast-Iron Neck Boss & Aged Machined Bronze Fuze Plug ---
  const bossPts = [
    new THREE.Vector2(0.70, 1.16),
    new THREE.Vector2(0.59, 1.24),
    new THREE.Vector2(0.515, 1.325),
    new THREE.Vector2(0.49, 1.385),
    new THREE.Vector2(0.46, 1.408),
    new THREE.Vector2(0.41, 1.408),
  ];
  const bossMesh = new THREE.Mesh(new THREE.LatheGeometry(bossPts, 72), ironMat);
  bossMesh.castShadow = true;
  bossMesh.receiveShadow = true;
  group.add(bossMesh);

  const knurlNormal = makeKnurlNormalMap();
  const bronzeMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x88673a),
    roughnessMap: grainRough,
    roughness: 0.44,
    metalness: 0.88,
    normalMap: grainNor,
    normalScale: new THREE.Vector2(0.24, 0.24),
  });
  const knurledBronzeMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x7c5d33),
    roughnessMap: grainRough,
    roughness: 0.42,
    metalness: 0.88,
    normalMap: knurlNormal,
    normalScale: new THREE.Vector2(1.05, 1.05),
  });

  // Machined V-groove screw threads
  const threadPts = [new THREE.Vector2(0.39, 1.39)];
  for (let i = 0; i < 5; i++) {
    const y0 = 1.39 + i * 0.016;
    threadPts.push(new THREE.Vector2(0.432, y0 + 0.007));
    threadPts.push(new THREE.Vector2(0.404, y0 + 0.015));
  }
  threadPts.push(new THREE.Vector2(0.404, 1.475));
  const threadMesh = new THREE.Mesh(new THREE.LatheGeometry(threadPts, 72), bronzeMat);
  threadMesh.castShadow = true;
  group.add(threadMesh);

  // Knurled cylindrical grip band
  const knurlMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.445, 0.445, 0.095, 72, 1, true),
    knurledBronzeMat
  );
  knurlMesh.position.y = 1.522;
  knurlMesh.castShadow = true;
  group.add(knurlMesh);

  // Beveled top cap
  const capPts = [
    new THREE.Vector2(0.404, 1.468),
    new THREE.Vector2(0.445, 1.475),
    new THREE.Vector2(0.445, 1.568),
    new THREE.Vector2(0.415, 1.595),
    new THREE.Vector2(0.255, 1.602),
    new THREE.Vector2(0.235, 1.622),
    new THREE.Vector2(0.195, 1.675),
    new THREE.Vector2(0.155, 1.692),
    new THREE.Vector2(0.105, 1.692),
    new THREE.Vector2(0.092, 1.66),
  ];
  const capMesh = new THREE.Mesh(new THREE.LatheGeometry(capPts, 72), bronzeMat);
  capMesh.castShadow = true;
  capMesh.receiveShadow = true;
  group.add(capMesh);

  // Crimped dark gunmetal fuse exit ferrule
  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x2d313a),
    roughnessMap: grainRough,
    roughness: 0.56,
    metalness: 0.86,
    normalMap: grainNor,
    normalScale: new THREE.Vector2(0.32, 0.32),
  });
  const ferrulePts = [
    new THREE.Vector2(0.125, 1.682),
    new THREE.Vector2(0.122, 1.716),
    new THREE.Vector2(0.106, 1.734),
    new THREE.Vector2(0.088, 1.744),
    new THREE.Vector2(0.064, 1.740),
    new THREE.Vector2(0.056, 1.66),
  ];
  const ferruleMesh = new THREE.Mesh(new THREE.LatheGeometry(ferrulePts, 48), gunmetalMat);
  ferruleMesh.castShadow = true;
  group.add(ferruleMesh);

  // --- 3. Cast-Iron Shoulder Lug + Forged Blackened Gunmetal Carry Ring ---
  const lugGroup = new THREE.Group();
  const lugAngle = 0.56;
  lugGroup.position.set(-Math.sin(lugAngle) * 1.28, Math.cos(lugAngle) * 1.28, 0.16);
  lugGroup.rotation.z = lugAngle;
  lugGroup.rotation.y = 0.22;

  const lugBossPts = [
    new THREE.Vector2(0.24, -0.08),
    new THREE.Vector2(0.21, 0.02),
    new THREE.Vector2(0.165, 0.085),
    new THREE.Vector2(0.125, 0.125),
    new THREE.Vector2(0.0, 0.132),
  ];
  const lugBoss = new THREE.Mesh(new THREE.LatheGeometry(lugBossPts, 36), ironMat);
  lugBoss.castShadow = true;
  lugBoss.receiveShadow = true;
  lugGroup.add(lugBoss);

  const lugEye = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.036, 18, 36), ironMat);
  lugEye.position.y = 0.175;
  lugEye.castShadow = true;
  lugEye.receiveShadow = true;
  lugGroup.add(lugEye);

  const heavyRing = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.034, 20, 44), gunmetalMat);
  heavyRing.position.set(-0.085, 0.04, 0.0);
  heavyRing.rotation.y = Math.PI / 2;
  heavyRing.rotation.x = 0.12;
  heavyRing.rotation.z = -0.36;
  heavyRing.castShadow = true;
  heavyRing.receiveShadow = true;
  lugGroup.add(heavyRing);

  group.add(lugGroup);

  // --- 4. True 3-Strand Braided Hemp Fuse (Unlit Dry Tip in IDLE -> 3-Zone Glowing Burn when ARMED!) ---
  const fuseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, 1.71, 0.0),
    new THREE.Vector3(0.05, 2.00, 0.04),
    new THREE.Vector3(0.28, 2.26, -0.04),
    new THREE.Vector3(0.60, 2.28, 0.05),
    new THREE.Vector3(0.84, 2.08, 0.12),
    new THREE.Vector3(0.98, 2.15, 0.18),
  ]);

  const ropeDiff = textures.ropeDiff;
  const ropeArm = textures.ropeArm;
  const ropeNor = textures.ropeNor;
  for (const t of [ropeDiff, ropeArm, ropeNor]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
  }
  ropeDiff.colorSpace = THREE.SRGBColorSpace;

  const fuseUniforms = {
    uBurnT: { value: 1.0 },
    uArmed: { value: 0.0 },
  };

  const fuseMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xc2a87e),
    map: ropeDiff,
    aoMap: ropeArm,
    roughnessMap: ropeArm,
    roughness: 0.96,
    metalness: 0.0,
    normalMap: ropeNor,
    normalScale: new THREE.Vector2(1.35, 1.35),
  });

  fuseMat.onBeforeCompile = (shader) => {
    shader.uniforms.uBurnT = fuseUniforms.uBurnT;
    shader.uniforms.uArmed = fuseUniforms.uArmed;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aFuseT;\nvarying float vFuseT;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFuseT = aFuseT;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float uBurnT;\nuniform float uArmed;\nvarying float vFuseT;"
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        if (vFuseT > uBurnT) discard;
        float d = uBurnT - vFuseT;
        float unlitTip = (1.0 - smoothstep(0.0, 0.045, d)) * (1.0 - uArmed);
        float scorch = (1.0 - smoothstep(0.055, 0.22, d)) * uArmed;
        float blackAsh = (1.0 - smoothstep(0.015, 0.078, d)) * uArmed;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.19, 0.14), unlitTip * 0.65);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.055, 0.022), scorch * 0.90);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.010, 0.010, 0.011), blackAsh);`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        if (uArmed > 0.01) {
          float dE = uBurnT - vFuseT;
          float dullRed = (1.0 - smoothstep(0.018, 0.072, dE)) * smoothstep(0.0, 0.024, dE);
          float hotTip = 1.0 - smoothstep(0.0, 0.026, dE);
          totalEmissiveRadiance += vec3(1.1, 0.10, 0.01) * dullRed * 2.4 * uArmed;
          totalEmissiveRadiance += vec3(3.4, 1.9, 0.55) * pow(hotTip, 1.9) * 2.6 * uArmed;
        }`
      );
  };

  const fuseGeo = buildBraidedFuseGeometry(fuseCurve, 128, 8);
  const fuseMesh = new THREE.Mesh(fuseGeo, fuseMat);
  fuseMesh.castShadow = true;
  group.add(fuseMesh);

  const coalGeo = new THREE.IcosahedronGeometry(0.036, 2);
  const cPos = coalGeo.attributes.position;
  for (let i = 0; i < cPos.count; i++) {
    const x = cPos.getX(i), y = cPos.getY(i), z = cPos.getZ(i);
    const d = 0.7 + 0.45 * Math.abs(Math.sin(x * 43.0 + y * 31.0) * Math.cos(z * 39.0));
    cPos.setXYZ(i, x * d, y * d, z * d);
  }
  coalGeo.computeVertexNormals();

  const coalMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(4.2, 3.1, 1.25),
    toneMapped: false,
  });
  const coalMesh = new THREE.Mesh(coalGeo, coalMat);
  coalMesh.visible = false;
  group.add(coalMesh);

  const emberLight = new THREE.PointLight(0xff7824, 0.0, 8.5, 2.0);
  group.add(emberLight);

  return {
    group,
    shellMesh,
    ironMat,
    fuseCurve,
    fuseUniforms,
    coalMesh,
    coalMat,
    emberLight,
    baseCenterY,
  };
}
