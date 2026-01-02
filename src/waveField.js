// Shared deterministic storm & 31-meter rogue wave physics + choreography
// Exact analytical mirror of the GLSL ocean vertex shader so the 3m wooden boat
// and first-person eye-height camera couple accurately to the wave wall.

export const DURATION = 20.0;

export function clamp(x, a, b) {
  return x < a ? a : x > b ? b : x;
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

export function mix(a, b, t) {
  return a + (b - a) * t;
}

// 6 primary Gerstner wave trains mirrored identically in oceanShader.js
// Phase-tuned so t=3.3s gives a clear sweeping sightline across dark storm chop
// straight toward the 31-meter rogue wave wall & forked lightning reveal!
export const GERSTNER_WAVES = [
  [0.14, 0.99, 0.20, 48.0, 1.08, 2.55],
  [-0.28, 0.96, 0.18, 31.0, 1.12, 0.45],
  [0.44, 0.90, 0.16, 19.5, 1.15, 3.8],
  [-0.55, 0.83, 0.15, 12.8, 1.22, 1.1],
  [0.72, 0.69, 0.14, 7.6, 1.28, 2.4],
  [-0.18, 0.98, 0.13, 4.9, 1.35, 4.7],
];

// Rogue wave longitudinal crest Z position (advancing from -Z toward +Z)
export function getRogueWaveParams(t) {
  // Smooth C1 piecewise progression:
  // t=0.0  -> zCrest = -156m (shrouded in dark night storm haze)
  // t=3.35 -> zCrest = -95m  (LIGHTNING REVEAL: colossal 29.5m wall at z ≈ -82m across entire horizon!)
  // t=6.2  -> zCrest = -54m  (approaching fast, covering >50% of sky)
  // t=7.9  -> zCrest = -34.5m (trough right under boat -> sucked deep into base pit!)
  // t=10.9 -> zCrest = -19.8m (boat crawling steeply up near-vertical wall + 2nd lightning!)
  // t=12.5 -> zCrest = -15.4m (directly under overhanging rolling white foam & blown steam!)
  // t=13.7 -> zCrest = -1.6m  (breaking lip crashes straight overhead -> submersion!)
  // t=16.0 -> zCrest = +34m   (wave sweeps past while camera sinks deep underwater)
  // t=20.0 -> zCrest = +94m
  let zCrest;
  if (t < 7.9) {
    const p = t / 7.9;
    zCrest = -168.0 + 133.5 * (p * 0.92 + Math.sin(p * Math.PI * 0.5) * 0.08);
  } else if (t < 12.6) {
    const p = (t - 7.9) / 4.7;
    const ease = 1.0 - Math.pow(1.0 - p, 1.55);
    zCrest = -34.5 + 17.5 * ease;
  } else if (t < 14.3) {
    const p = (t - 12.6) / 1.7;
    const ease = p * p * (1.8 - 0.8 * p);
    zCrest = -17.0 + 29.0 * ease;
  } else {
    const p = (t - 14.3) / 5.7;
    zCrest = 12.0 + 82.0 * p;
  }

  // Height rises to full 31.0m at peak before collapsing cleanly post-break
  const buildUp = smoothstep(0.0, 5.2, t);
  const collapse = smoothstep(13.5, 16.0, t);
  const height = mix(24.0, 31.0, buildUp) * mix(1.0, 0.14, collapse);

  // Trough suction ahead of the rogue wave (-5.5m drawdown at base)
  const troughDepth = mix(3.2, 5.5, smoothstep(1.5, 7.2, t)) * (1.0 - 0.92 * collapse);

  // Overhanging breaking curl progression (0 -> steep wall, 1 -> full plunging barrel lip)
  const breakAmount =
    smoothstep(5.4, 13.45, t) * (1.0 - 0.88 * smoothstep(14.0, 16.2, t));

  // Front face half-width tightens into a near-vertical sheer wall
  const frontWidth = mix(21.0, 14.2, smoothstep(2.5, 11.8, t)) + 14.0 * collapse;
  const backWidth = mix(46.0, 38.0, smoothstep(3.0, 12.0, t));

  return {
    zCrest,
    height,
    troughDepth,
    breakAmount,
    frontWidth,
    backWidth,
  };
}

// Organic lateral curvature of the 31m rogue wave crest along X
export function getCrestBend(x, t) {
  return (
    Math.sin(x * 0.017 + 0.35 + t * 0.08) * 4.8 +
    Math.cos(x * 0.041 - 0.7 - t * 0.12) * 2.1 +
    Math.sin(x * 0.085 + 1.4) * 0.85
  );
}

// Evaluate exact displaced surface point from undeformed horizontal coords (x0, z0)
// Matches oceanShader.js vertex displacement 1-to-1
export function evalOceanDisplacement(x0, z0, t) {
  const rw = getRogueWaveParams(t);

  let dx = 0.0;
  let dy = 0.0;
  let dz = 0.0;

  // Attenuate base Gerstner chop slightly right on the smooth sucked-up vertical wall
  // so the 31m monster reads cleanly as a colossal coherent water wall with secondary texture
  const bend = getCrestBend(x0, t);
  const u = z0 - (rw.zCrest + bend);

  const wallZone = Math.exp(-Math.pow((u - 5.0) / 22.0, 2.0));
  const gerstnerAtten = 1.0 - 0.32 * wallZone;

  for (let i = 0; i < GERSTNER_WAVES.length; i++) {
    const [wx, wz, steep, wl, spd, ph0] = GERSTNER_WAVES[i];
    const k = (Math.PI * 2.0) / wl;
    const c = Math.sqrt(9.81 / k) * spd;
    const phase = k * (wx * x0 + wz * z0 - c * t) + ph0;
    const a = (steep / k) * gerstnerAtten;
    const cosP = Math.cos(phase);
    const sinP = Math.sin(phase);
    dx += wx * a * cosP;
    dz += wz * a * cosP;
    dy += a * sinP;
  }

  // --- 31-Meter Rogue Wave Profile ---
  // Lateral envelope: spans >480m wide across the horizon so it feels boundless
  const latEnv = Math.exp(-Math.pow(x0 / 320.0, 4.0));
  const localH =
    rw.height *
    latEnv *
    (1.0 + 0.055 * Math.sin(x0 * 0.055 + t * 0.4) + 0.03 * Math.cos(x0 * 0.13 - t * 0.6));

  let rogueY = 0.0;
  let rogueZ = 0.0;

  if (u >= 0.0) {
    // Front face rising steeply toward u = 0
    const s = u / rw.frontWidth;
    rogueY += localH * Math.exp(-Math.pow(s, 1.58));

    // Leading trough suction drawdown centered around u ≈ 35m ahead of crest
    const troughCenter = rw.frontWidth * 2.25;
    const troughSigma = rw.frontWidth * 1.15;
    const dt = (u - troughCenter) / troughSigma;
    rogueY -= rw.troughDepth * latEnv * Math.exp(-dt * dt);
  } else {
    // Massive trailing back slope
    const s = -u / rw.backWidth;
    rogueY += localH * Math.exp(-Math.pow(s, 1.38));
  }

  // Forward steepening & overhanging curling barrel lip near the top of the crest!
  // Vertices around u in [-5, +10] surge forward (+Z) creating an almost-vertical wall
  // and curling overhang right at the peak.
  const crestBand = Math.exp(-Math.pow((u - 1.2) / 7.8, 2.0));
  const lipBand = Math.exp(-Math.pow((u - 0.4) / 3.4, 2.0));

  // Forward surge pulls upper face into 70°-88° vertical + overhang
  rogueZ += (6.2 + 9.4 * rw.breakAmount) * crestBand * latEnv;
  // Plunging curl tip dives forward & slightly downward at peak break
  const plunge = smoothstep(0.45, 1.0, rw.breakAmount);
  rogueZ += 5.2 * plunge * lipBand * latEnv;
  rogueY -= 5.8 * plunge * lipBand * smoothstep(0.62, 1.0, rw.breakAmount) * latEnv;

  // Secondary vertical striations / ribs being sucked up the face of the giant wave
  const faceMask = Math.exp(-Math.pow((u - 11.0) / 12.0, 2.0)) * latEnv;
  const ribs =
    (Math.sin(x0 * 0.31 + u * 0.09 + t * 1.4) * 0.55 +
      Math.cos(x0 * 0.67 - u * 0.14 - t * 2.1) * 0.28) *
    faceMask;

  return {
    x: x0 + dx,
    y: dy + rogueY + ribs,
    z: z0 + dz + rogueZ,
    u,
    rogueY,
  };
}

// Invert horizontal displacement (x0, z0) -> (worldX, worldZ) on the rideable ocean face
// so the 3-meter wooden boat sits cleanly on the exact GPU surface.
export function sampleOceanAtWorld(worldX, worldZ, t) {
  let x0 = worldX;
  let z0 = worldZ;
  // 4 damped fixed-point iterations converge tightly on the non-folded front face
  for (let iter = 0; iter < 4; iter++) {
    const d = evalOceanDisplacement(x0, z0, t);
    const errX = worldX - d.x;
    const errZ = worldZ - d.z;
    x0 += errX * 0.65;
    z0 += errZ * 0.55;
  }
  const p = evalOceanDisplacement(x0, z0, t);
  // Central difference normal around (x0, z0)
  const eps = 0.45;
  const px = evalOceanDisplacement(x0 + eps, z0, t);
  const mx = evalOceanDisplacement(x0 - eps, z0, t);
  const pz = evalOceanDisplacement(x0, z0 + eps, t);
  const mz = evalOceanDisplacement(x0, z0 - eps, t);

  const txX = px.x - mx.x;
  const txY = px.y - mx.y;
  const txZ = px.z - mx.z;

  const tzX = pz.x - mz.x;
  const tzY = pz.y - mz.y;
  const tzZ = pz.z - mz.z;

  // Normal = cross(tz, tx) so upward is +Y
  let nx = tzY * txZ - tzZ * txY;
  let ny = tzZ * txX - tzX * txZ;
  let nz = tzX * txY - tzY * txX;
  const len = Math.hypot(nx, ny, nz) || 1.0;
  nx /= len;
  ny /= len;
  nz /= len;
  if (ny < 0.0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }

  return {
    x: p.x,
    y: p.y,
    z: p.z,
    nx,
    ny,
    nz,
    u: p.u,
    rogueY: p.rogueY,
  };
}

// Choreographed multi-bolt North Atlantic lightning timeline
// Returns primary bolt intensity, sheet cloud glow, world bolt position, and active bolt seed
export function getLightningState(t) {
  // Pulse helper: crisp electric onset, multi-flicker restrike decay
  const pulse = (time, start, dur, restrikeOffset = 0.16, restrikeAmp = 0.72) => {
    const dt = time - start;
    if (dt < 0.0 || dt > dur) return 0.0;
    const main = Math.exp(-dt * 11.0) * smoothstep(0.0, 0.025, dt);
    const dt2 = dt - restrikeOffset;
    const sec =
      dt2 > 0.0
        ? restrikeAmp * Math.exp(-dt2 * 14.0) * smoothstep(0.0, 0.02, dt2)
        : 0.0;
    const dt3 = dt - restrikeOffset * 2.15;
    const tri =
      dt3 > 0.0
        ? restrikeAmp * 0.48 * Math.exp(-dt3 * 16.0) * smoothstep(0.0, 0.015, dt3)
        : 0.0;
    return clamp(main + sec + tri, 0.0, 1.35);
  };

  // Keep t=0..3.2s pitch-dark brooding storm until the blinding Reveal Bolt strikes at t=3.25s!
  const sheet0 = 0.0;

  // Beat 2 (3.25s - 4.4s): MASSIVE REVEAL BOLT lighting up the entire North Atlantic
  // revealing the 31m rogue wave rushing straight ahead!
  const revealBolt = pulse(t, 3.25, 1.15, 0.21, 0.92) * 1.35;

  // Beat 3 (7.6s): dramatic flicker as the boat is sucked down into the wave's base trough
  const troughFlash = pulse(t, 7.55, 0.85, 0.18, 0.65) * 0.85;

  // Beat 4 (10.75s - 11.7s): HUGE CLOSE BOLT while climbing the near-vertical wall,
  // backlighting the rolling white foam and wind-blown steam overhead!
  const wallBolt = pulse(t, 10.75, 1.05, 0.19, 0.88) * 1.28;

  // Beat 5 (13.3s): sharp flash right as the lip breaks overhead
  const crashFlash = pulse(t, 13.25, 0.65, 0.14, 0.55) * 0.9;

  // Beat 6 (15.65s) & Beat 7 (18.05s): Surface lightning dimly penetrating the deep sea!
  const uwFlash1 = pulse(t, 15.65, 1.1, 0.22, 0.85) * 1.25;
  const uwFlash2 = pulse(t, 18.0, 1.05, 0.18, 0.78) * 1.1;

  const boltIntensity = Math.max(
    revealBolt,
    wallBolt,
    troughFlash * 0.75,
    crashFlash * 0.6,
    uwFlash1,
    uwFlash2
  );
  const cloudGlow = clamp(
    sheet0 +
      revealBolt * 1.15 +
      troughFlash * 0.85 +
      wallBolt * 1.15 +
      crashFlash * 0.9 +
      uwFlash1 * 1.15 +
      uwFlash2 * 1.05,
    0.0,
    1.6
  );

  // Position of the active lightning bolt in world space
  let posX = 18.0;
  let posY = 95.0;
  let posZ = -240.0;
  let boltVisible = 0.0;
  let boltSeed = 1.0;

  if (t >= 3.1 && t < 5.0) {
    // Strikes right behind the 31m rogue wave crest so the bolt visibly forks down into the wave silhouette!
    posX = 12.0;
    posY = 112.0;
    posZ = -175.0;
    boltVisible = clamp(revealBolt * 1.4, 0.0, 1.5);
    boltSeed = 1.0;
  } else if (t >= 7.4 && t < 8.8) {
    posX = -32.0;
    posY = 118.0;
    posZ = -185.0;
    boltVisible = clamp(troughFlash * 1.1, 0.0, 1.2);
    boltSeed = 2.0;
  } else if (t >= 10.6 && t < 12.2) {
    // High overhead behind the curling 31m foam crest!
    posX = -10.0;
    posY = 138.0;
    posZ = -135.0;
    boltVisible = clamp(wallBolt * 1.35, 0.0, 1.5);
    boltSeed = 3.0;
  } else if (t >= 13.1 && t < 14.2) {
    posX = 20.0;
    posY = 122.0;
    posZ = -105.0;
    boltVisible = clamp(crashFlash * 0.95, 0.0, 1.1);
    boltSeed = 4.0;
  } else if (t >= 15.5 && t < 17.1) {
    posX = -5.0;
    posY = 92.0;
    posZ = -16.0;
    boltVisible = clamp(uwFlash1, 0.0, 1.3);
    boltSeed = 5.0;
  } else if (t >= 17.8 && t <= 20.0) {
    posX = 10.0;
    posY = 94.0;
    posZ = -12.0;
    boltVisible = clamp(uwFlash2, 0.0, 1.2);
    boltSeed = 6.0;
  }

  return {
    boltIntensity,
    cloudGlow,
    boltVisible,
    boltSeed,
    pos: [posX, posY, posZ],
  };
}

// Compute the exact crest world point right along x for spawning foam, breaking lip, & spindrift
export function getCrestTipPosition(x0, t) {
  // Peak curling lip sits around u ≈ 0.35
  const rw = getRogueWaveParams(t);
  const bend = getCrestBend(x0, t);
  const z0 = rw.zCrest + bend + 0.35;
  return evalOceanDisplacement(x0, z0, t);
}
