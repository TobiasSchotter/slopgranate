import * as THREE from "three";

// Pre-baked seamless tileable 64x64x64 RGBA 3D volume noise texture (generated once in ~15ms on CPU).
// Replaces ~100+ sin()-based procedural 3D noise ALU ops per pixel with 1-2 hardware GPU trilinear texture() fetches!
// Channels:
//   R = 3-octave smooth periodic FBM
//   G = 3-octave crisp inverted-ridge cauliflower billow
//   B = high-frequency detail billow
//   A = phase-shifted warp noise
export function createVolumeNoiseTexture(size = 64) {
  const data = new Uint8Array(size * size * size * 4);

  function hash3(ix, iy, iz, p) {
    const x = ((ix % p) + p) % p;
    const y = ((iy % p) + p) % p;
    const z = ((iz % p) + p) % p;
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  function tileNoise3(u, v, w, period) {
    const fx = u * period;
    const fy = v * period;
    const fz = w * period;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const ty = fy - iy;
    const tz = fz - iz;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const sz = tz * tz * (3 - 2 * tz);

    const n000 = hash3(ix, iy, iz, period);
    const n100 = hash3(ix + 1, iy, iz, period);
    const n010 = hash3(ix, iy + 1, iz, period);
    const n110 = hash3(ix + 1, iy + 1, iz, period);
    const n001 = hash3(ix, iy, iz + 1, period);
    const n101 = hash3(ix + 1, iy, iz + 1, period);
    const n011 = hash3(ix, iy + 1, iz + 1, period);
    const n111 = hash3(ix + 1, iy + 1, iz + 1, period);

    const x00 = n000 + (n100 - n000) * sx;
    const x10 = n010 + (n110 - n010) * sx;
    const x01 = n001 + (n101 - n001) * sx;
    const x11 = n011 + (n111 - n011) * sx;
    const y0 = x00 + (x10 - x00) * sy;
    const y1 = x01 + (x11 - x01) * sy;
    return y0 + (y1 - y0) * sz;
  }

  let idx = 0;
  for (let z = 0; z < size; z++) {
    const w = z / size;
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;

        const o1 = tileNoise3(u, v, w, 4);
        const o2 = tileNoise3(u + 0.13, v + 0.29, w + 0.41, 8);
        const o3 = tileNoise3(u + 0.37, v + 0.17, w + 0.63, 16);

        // R: Smooth periodic 3-octave FBM
        const fbm = o1 * 0.54 + o2 * 0.30 + o3 * 0.16;

        // G: Crisp inverted-ridge cauliflower billow (puffy convex knuckles + tight crevices)
        const b1 = 1.0 - Math.abs(o1 * 2.0 - 1.0);
        const b2 = 1.0 - Math.abs(o2 * 2.0 - 1.0);
        const b3 = 1.0 - Math.abs(o3 * 2.0 - 1.0);
        const billow = (b1 * b1) * 0.52 + (b2 * b2) * 0.32 + (b3 * b3) * 0.16;

        // B: High-frequency fine billow detail
        const hi = tileNoise3(u + 0.51, v + 0.73, w + 0.19, 16);
        const hiB = 1.0 - Math.abs(hi * 2.0 - 1.0);
        const fine = hiB * hiB * 0.7 + o3 * 0.3;

        // A: Phase-shifted warp noise
        const warp =
          tileNoise3(u + 0.47, v + 0.83, w + 0.23, 4) * 0.65 +
          tileNoise3(u + 0.19, v + 0.61, w + 0.77, 8) * 0.35;

        data[idx++] = Math.max(0, Math.min(255, Math.round(fbm * 255)));
        data[idx++] = Math.max(0, Math.min(255, Math.round(billow * 255)));
        data[idx++] = Math.max(0, Math.min(255, Math.round(fine * 255)));
        data[idx++] = Math.max(0, Math.min(255, Math.round(warp * 255)));
      }
    }
  }

  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}
