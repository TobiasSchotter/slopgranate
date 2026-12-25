import * as THREE from "three";

// SLOPGRANATE RANGE — Industrial-brutalist 3D target arena, chain-reaction cores,
// hovering bonus drones, bowling impacts, shattering debris & wave progression.

export function createRangeGame({
  scene,
  floorY,
  vfx,
  sound,
  camera,
  calloutLayer,
  onHudUpdate,
}) {
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  // Subtle floor arena range ring (architectural hairline circles on concrete)
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xe87630,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  for (const r of [2.6, 5.2, 7.6, 11.5]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.025, r + 0.025, 72), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = floorY + 0.006;
    group.add(ring);
  }

  // Shared materials matching obsidian / brushed steel / ember aesthetic
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x20252f,
    metalness: 0.72,
    roughness: 0.36,
  });
  const emberTrimMat = new THREE.MeshStandardMaterial({
    color: 0xe87630,
    emissive: 0xe87630,
    emissiveIntensity: 1.65,
    roughness: 0.28,
    metalness: 0.2,
  });
  const fuelMat = new THREE.MeshStandardMaterial({
    color: 0x3b1714,
    emissive: 0xff3b18,
    emissiveIntensity: 0.9,
    metalness: 0.55,
    roughness: 0.35,
  });
  const fuelBandMat = new THREE.MeshStandardMaterial({
    color: 0xff5a24,
    emissive: 0xff4518,
    emissiveIntensity: 2.3,
    roughness: 0.25,
  });
  const droneMat = new THREE.MeshStandardMaterial({
    color: 0xf0b254,
    emissive: 0xe08d28,
    emissiveIntensity: 1.35,
    metalness: 0.85,
    roughness: 0.22,
  });

  // Reusable geometries
  const monoGeo = new THREE.BoxGeometry(0.76, 1.15, 0.76);
  const monoTrimGeo = new THREE.BoxGeometry(0.80, 0.09, 0.80);
  const fuelGeo = new THREE.CylinderGeometry(0.38, 0.42, 1.05, 16);
  const fuelBandGeo = new THREE.TorusGeometry(0.41, 0.04, 10, 24);
  const droneGeo = new THREE.OctahedronGeometry(0.46, 0);
  const shardGeo = new THREE.TetrahedronGeometry(0.18, 0);

  let active = false;
  let score = 0;
  let best = Number(localStorage.getItem("slop_highscore") || "0");
  let wave = 1;
  let targets = [];
  let debris = [];
  let pendingChains = [];
  let waveRespawnTimer = 0;

  const proj = new THREE.Vector3();

  function spawnCallout(worldPos, text, accent = "#f0b254") {
    if (!calloutLayer) return;
    proj.copy(worldPos).project(camera);
    if (proj.z > 1) return;
    const x = (proj.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-proj.y * 0.5 + 0.5) * window.innerHeight;
    const el = document.createElement("div");
    el.className = "callout";
    el.textContent = text;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.color = accent;
    calloutLayer.appendChild(el);
    setTimeout(() => el.remove(), 1150);
  }

  function emitHud() {
    if (onHudUpdate) {
      onHudUpdate({ active, score, best, wave, remaining: targets.length });
    }
  }

  function addScore(pts) {
    score += pts;
    if (score > best) {
      best = score;
      localStorage.setItem("slop_highscore", String(best));
    }
    emitHud();
  }

  function clearTargets() {
    for (const t of targets) group.remove(t.mesh);
    targets = [];
    pendingChains = [];
  }

  function makeTarget(kind, x, z, yOffset = 0, motion = null) {
    const root = new THREE.Group();
    let radius = 0.56;
    let points = 100;
    let baseY = floorY + 0.58 + yOffset;

    if (kind === "monolith") {
      const body = new THREE.Mesh(monoGeo, steelMat);
      body.castShadow = true;
      body.receiveShadow = true;
      const trim = new THREE.Mesh(monoTrimGeo, emberTrimMat);
      trim.position.y = 0.34;
      root.add(body, trim);
      radius = 0.58;
      points = 100;
    } else if (kind === "fuel") {
      const cyl = new THREE.Mesh(fuelGeo, fuelMat);
      cyl.castShadow = true;
      cyl.receiveShadow = true;
      const b1 = new THREE.Mesh(fuelBandGeo, fuelBandMat);
      b1.rotation.x = Math.PI / 2;
      b1.position.y = 0.22;
      const b2 = b1.clone();
      b2.position.y = -0.22;
      root.add(cyl, b1, b2);
      radius = 0.54;
      points = 150;
      baseY = floorY + 0.525 + yOffset;
    } else if (kind === "drone") {
      const oct = new THREE.Mesh(droneGeo, droneMat);
      oct.castShadow = true;
      const halo = new THREE.Mesh(fuelBandGeo, emberTrimMat);
      halo.scale.setScalar(1.18);
      halo.rotation.x = Math.PI / 2;
      root.add(oct, halo);
      radius = 0.56;
      points = 250;
      baseY = floorY + 1.85 + yOffset;
    }

    root.position.set(x, baseY, z);
    group.add(root);

    const tObj = {
      kind,
      mesh: root,
      radius,
      points,
      alive: true,
      baseX: x,
      baseY,
      baseZ: z,
      motion,
      phase: Math.random() * Math.PI * 2,
    };
    targets.push(tObj);
    return tObj;
  }

  function spawnWave(waveNum) {
    clearTargets();
    wave = waveNum;
    waveRespawnTimer = 0;

    if (waveNum === 1) {
      // Classic semi-circle range: 3 monoliths + 1 center fuel barrel
      makeTarget("monolith", -2.9, -3.2);
      makeTarget("fuel", 0.0, -4.0);
      makeTarget("monolith", 2.9, -3.2);
      makeTarget("monolith", -1.45, -4.4);
      makeTarget("monolith", 1.45, -4.4);
    } else if (waveNum === 2) {
      // Stacked twin towers + hovering gold drone
      makeTarget("monolith", -3.2, -3.6, 0);
      makeTarget("monolith", -3.2, -3.6, 1.16);
      makeTarget("fuel", -1.8, -3.8, 0);
      makeTarget("monolith", 3.2, -3.6, 0);
      makeTarget("monolith", 3.2, -3.6, 1.16);
      makeTarget("fuel", 1.8, -3.8, 0);
      makeTarget("drone", 0.0, -4.6, 0.25, { ampX: 2.2, speed: 1.15 });
    } else {
      // Procedural escalating wave: fuel cores + clusters + moving drones
      const count = Math.min(10, 5 + waveNum);
      for (let i = 0; i < count; i++) {
        const angle = -Math.PI * 0.85 + (i / (count - 1)) * Math.PI * 0.7;
        const dist = 3.2 + (i % 3) * 1.45;
        const x = Math.cos(angle) * dist;
        const z = Math.sin(angle) * dist - 0.6;
        if (i % 4 === 1) {
          makeTarget("fuel", x, z);
        } else if (i % 3 === 2) {
          makeTarget("drone", x * 0.75, z, 0.3 + (i % 2) * 0.6, {
            ampX: 1.8 + (waveNum % 3) * 0.5,
            speed: 1.0 + waveNum * 0.14,
          });
        } else {
          makeTarget("monolith", x, z);
          if (waveNum >= 4 && i % 2 === 0) {
            makeTarget("monolith", x, z, 1.16);
          }
        }
      }
    }

    spawnCallout(new THREE.Vector3(0, floorY + 2.3, -2.5), `WAVE ${String(waveNum).padStart(2, "0")}`, "#eceef2");
    emitHud();
  }

  function shatterTarget(t, impulseOrigin, impulseForce = 9.5) {
    if (!t.alive) return;
    t.alive = false;
    const pos = t.mesh.position.clone();
    group.remove(t.mesh);
    vfx.emitSparksAt(pos, t.kind === "fuel" ? 42 : 22, 1.8, 8.5);

    const shardMat = t.kind === "drone" ? droneMat : (t.kind === "fuel" ? fuelBandMat : steelMat);
    const shardCount = t.kind === "fuel" ? 9 : 7;
    for (let i = 0; i < shardCount; i++) {
      const m = new THREE.Mesh(shardGeo, shardMat);
      m.position.copy(pos).add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 0.55,
          (Math.random() - 0.5) * 0.55,
          (Math.random() - 0.5) * 0.55
        )
      );
      const dir = m.position.clone().sub(impulseOrigin);
      if (dir.lengthSq() < 0.01) dir.set(Math.random() - 0.5, 1, Math.random() - 0.5);
      dir.normalize();
      const spd = impulseForce * (0.55 + Math.random() * 0.75);
      group.add(m);
      debris.push({
        mesh: m,
        vel: new THREE.Vector3(
          dir.x * spd + (Math.random() - 0.5) * 3.0,
          Math.abs(dir.y) * spd * 0.75 + 2.8 + Math.random() * 3.5,
          dir.z * spd + (Math.random() - 0.5) * 3.0
        ),
        rot: new THREE.Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14
        ),
        age: 0,
        maxAge: 1.6 + Math.random() * 0.8,
      });
    }

    if (t.kind === "fuel") {
      pendingChains.push({ pos, delay: 0.14 });
    }
  }

  function evaluateBlast(origin, { radius = 3.25, isAirburst = false, isChain = false } = {}) {
    if (!active) return 0;
    const hitList = [];
    for (const t of targets) {
      if (!t.alive) continue;
      if (t.mesh.position.distanceTo(origin) <= radius + t.radius) {
        hitList.push(t);
      }
    }
    if (!hitList.length) return 0;

    const multi = hitList.length;
    const multFactor = (isAirburst ? 2 : 1) * (multi >= 3 ? 2 : 1);
    let totalPts = 0;

    hitList.forEach((t, idx) => {
      const pts = t.points * multFactor;
      totalPts += pts;
      shatterTarget(t, origin, isChain ? 10.5 : 12.5);
      sound.playTargetHit(idx + 1);
      const tag = isChain
        ? `+${pts} CHAIN`
        : isAirburst
          ? `+${pts} AIRBURST`
          : `+${pts}`;
      spawnCallout(t.mesh.position, tag, t.kind === "drone" ? "#f5c469" : "#ff8f4c");
    });

    targets = targets.filter((t) => t.alive);
    addScore(totalPts);

    if (multi >= 2 && !isChain) {
      spawnCallout(
        origin.clone().add(new THREE.Vector3(0, 1.35, 0)),
        `MULTI-HIT ×${multi}`,
        "#6ee7b7"
      );
    }

    if (targets.length === 0 && pendingChains.length === 0) {
      const waveBonus = wave * 250;
      addScore(waveBonus);
      sound.playWaveClear();
      spawnCallout(
        new THREE.Vector3(0, floorY + 2.6, -2.0),
        `WAVE CLEAR +${waveBonus}`,
        "#6ee7b7"
      );
      waveRespawnTimer = 1.8;
    }
    return multi;
  }

  // Direct bowling impact when the thrown heavy iron bomb smashes into a target!
  function checkBombCollision(bombPos, bombVel, bombRadius = 0.62) {
    if (!active) return false;
    const speed = bombVel.length();
    if (speed < 2.2) return false;

    for (const t of targets) {
      if (!t.alive) continue;
      const dist = t.mesh.position.distanceTo(bombPos);
      if (dist <= bombRadius + t.radius) {
        shatterTarget(t, bombPos, Math.min(14, speed * 1.1));
        sound.playTargetHit(2);
        sound.playBounce(0.9);
        const pts = t.points + 50;
        addScore(pts);
        spawnCallout(t.mesh.position, `+${pts} STRIKE!`, "#6ee7b7");
        targets = targets.filter((x) => x.alive);
        // Deflect bomb slightly on impact
        bombVel.multiplyScalar(0.68);
        bombVel.y = Math.max(bombVel.y, 2.2);
        if (targets.length === 0 && pendingChains.length === 0) {
          const waveBonus = wave * 250;
          addScore(waveBonus);
          sound.playWaveClear();
          spawnCallout(new THREE.Vector3(0, floorY + 2.6, -2.0), `WAVE CLEAR +${waveBonus}`, "#6ee7b7");
          waveRespawnTimer = 1.6;
        }
        return true;
      }
    }
    return false;
  }

  function start() {
    active = true;
    score = 0;
    group.visible = true;
    spawnWave(1);
    emitHud();
  }

  function stop() {
    active = false;
    group.visible = false;
    clearTargets();
    for (const d of debris) group.remove(d.mesh);
    debris = [];
    emitHud();
  }

  function update(dt, elapsed, gravity) {
    if (!active && debris.length === 0) return;

    // Animate targets (hovering drones + subtle breathing glow)
    for (const t of targets) {
      if (!t.alive) continue;
      if (t.kind === "drone") {
        t.mesh.rotation.y += dt * 1.7;
        t.mesh.position.y = t.baseY + Math.sin(elapsed * 2.4 + t.phase) * 0.24;
        if (t.motion) {
          t.mesh.position.x = t.baseX + Math.sin(elapsed * t.motion.speed + t.phase) * t.motion.ampX;
        }
      } else if (t.kind === "fuel") {
        t.mesh.rotation.y += dt * 0.35;
      }
    }

    // Process delayed chain-reaction fuel barrels
    for (let i = pendingChains.length - 1; i >= 0; i--) {
      pendingChains[i].delay -= dt;
      if (pendingChains[i].delay <= 0) {
        const c = pendingChains.splice(i, 1)[0];
        vfx.emitSparksAt(c.pos, 75, 2.5, 11.5);
        sound.playBounce(1.0);
        spawnCallout(c.pos.clone().add(new THREE.Vector3(0, 0.9, 0)), "CHAIN BLAST!", "#ff5a24");
        evaluateBlast(c.pos, { radius: 3.1, isChain: true });
      }
    }

    // Wave clear -> next wave timer
    if (active && waveRespawnTimer > 0) {
      waveRespawnTimer -= dt;
      if (waveRespawnTimer <= 0 && targets.length === 0) {
        spawnWave(wave + 1);
      }
    }

    // Update flying debris shards
    for (let i = debris.length - 1; i >= 0; i--) {
      const d = debris[i];
      d.age += dt;
      if (d.age >= d.maxAge) {
        group.remove(d.mesh);
        debris.splice(i, 1);
        continue;
      }
      d.vel.y += gravity * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.rot.x * dt;
      d.mesh.rotation.y += d.rot.y * dt;
      d.mesh.rotation.z += d.rot.z * dt;
      if (d.mesh.position.y < floorY + 0.12) {
        d.mesh.position.y = floorY + 0.12;
        d.vel.y = Math.abs(d.vel.y) * 0.42;
        d.vel.x *= 0.78;
        d.vel.z *= 0.78;
      }
      const fade = 1 - Math.max(0, (d.age - d.maxAge * 0.65) / (d.maxAge * 0.35));
      d.mesh.scale.setScalar(Math.max(0.01, fade));
    }
  }

  return {
    isActive: () => active,
    start,
    stop,
    evaluateBlast,
    checkBombCollision,
    update,
    getStats: () => ({ active, score, best, wave }),
  };
}
