import * as THREE from 'three';
import { smoothstep } from './waveField.js';

function sRand(seed) {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

// =============================================================================
// 1. 3D JAGGED FORKED LIGHTNING BOLT + ATMOSPHERIC PLASMA CORONA
// =============================================================================
export function createLightningBoltSystem(sharedUniforms) {
  const group = new THREE.Group();
  const boltMeshes = [];

  const boltMat = new THREE.ShaderMaterial({
    uniforms: {
      uBoltOpacity: { value: 0.0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aCore;
      varying float vCore;
      varying vec2 vUv;
      void main() {
        vCore = aCore;
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uBoltOpacity;
      varying float vCore;
      varying vec2 vUv;
      void main() {
        float across = abs(vUv.x * 2.0 - 1.0);
        float core = exp(-across * across * 20.0);
        float halo = exp(-across * 3.2) * 0.62;
        vec3 col = mix(vec3(0.52, 0.78, 1.35), vec3(1.8, 2.0, 2.5), core) * vCore;
        float alpha = clamp((core + halo) * uBoltOpacity * vCore, 0.0, 1.0);
        gl_FragColor = vec4(col * (1.3 + uBoltOpacity * 1.6), alpha);
      }
    `,
  });

  function addRibbonSegment(positions, uvs, cores, indices, pA, pB, halfWidth, brightness) {
    const dir = new THREE.Vector3().subVectors(pB, pA);
    const perp = new THREE.Vector3(-dir.y, dir.x, 0);
    if (perp.lengthSq() < 0.0001) perp.set(1, 0, 0);
    perp.normalize().multiplyScalar(halfWidth);

    const baseIdx = positions.length / 3;
    const verts = [
      pA.clone().sub(perp),
      pA.clone().add(perp),
      pB.clone().sub(perp),
      pB.clone().add(perp),
    ];
    for (const v of verts) positions.push(v.x, v.y, v.z);
    uvs.push(0, 0, 1, 0, 0, 1, 1, 1);
    cores.push(brightness, brightness, brightness, brightness);
    indices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx + 1, baseIdx + 3, baseIdx + 2);
  }

  for (let s = 1; s <= 6; s++) {
    const positions = [];
    const uvs = [];
    const cores = [];
    const indices = [];

    // Main jagged trunk tearing down from storm cloud ceiling (y=+105) straight to sea level (y=-5)
    const segs = 24;
    const mainPts = [];
    let cx = 0;
    let cz = 0;
    for (let i = 0; i <= segs; i++) {
      const f = i / segs;
      const y = 105.0 - f * 110.0;
      if (i > 0 && i < segs) {
        cx += (sRand(s * 97 + i * 13) - 0.5) * 15.0;
        cz += (sRand(s * 53 + i * 19) - 0.5) * 6.0;
      }
      mainPts.push(new THREE.Vector3(cx, y, cz));
    }

    for (let i = 0; i < segs; i++) {
      const taper = 1.0 - (i / segs) * 0.30;
      addRibbonSegment(positions, uvs, cores, indices, mainPts[i], mainPts[i + 1], 1.85 * taper, 1.0);
    }

    // 7 sharp jagged electric forks randomly branching both left & right across the storm sky
    for (let b = 0; b < 7; b++) {
      const startIdx = 2 + Math.floor(sRand(s * 31 + b * 7) * 14);
      let bp = mainPts[startIdx].clone();
      const sideDir = b % 2 === 0 ? 1 : -1;
      const bSegs = 5;
      for (let j = 0; j < bSegs; j++) {
        const zig = (sRand(s * 47 + b * 19 + j * 11) - 0.32) * sideDir;
        const nextP = bp.clone().add(
          new THREE.Vector3(
            zig * (4.5 + sRand(s * 41 + b * 17 + j * 3) * 7.5),
            -(5.5 + sRand(s * 29 + b * 23 + j * 5) * 6.5),
            (sRand(s * 11 + b * 13 + j * 7) - 0.5) * 4.0
          )
        );
        const fade = 0.76 * (1.0 - j / bSegs);
        addRibbonSegment(positions, uvs, cores, indices, bp, nextP, 0.85 * fade, fade);
        bp = nextP;
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setAttribute('aCore', new THREE.Float32BufferAttribute(cores, 1));
    geom.setIndex(indices);

    const mesh = new THREE.Mesh(geom, boltMat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    group.add(mesh);
    boltMeshes.push(mesh);
  }

  function update(lightningState, underwaterFactor) {
    const activeIdx = Math.max(0, Math.min(boltMeshes.length - 1, Math.round(lightningState.boltSeed) - 1));
    const vis = lightningState.boltVisible * (1.0 - smoothstep(0.15, 0.55, underwaterFactor));
    boltMat.uniforms.uBoltOpacity.value = vis;

    for (let i = 0; i < boltMeshes.length; i++) {
      const isCur = i === activeIdx && vis > 0.02;
      boltMeshes[i].visible = isCur;
      if (isCur) {
        boltMeshes[i].position.set(
          lightningState.pos[0],
          lightningState.pos[1] - 72.0,
          lightningState.pos[2]
        );
      }
    }
  }

  return { group, update };
}

// =============================================================================
// 2. ROLLING BREAKING-CREST WHITE FOAM LIP & PLUNGING WATERFALL CURTAIN
// =============================================================================
export function createBreakingLipFoam(sharedUniforms) {
  const xSegs = 180;
  const rSegs = 22;
  const geom = new THREE.PlaneGeometry(1, 1, xSegs, rSegs);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedUniforms.uTime,
      uRogueZ: sharedUniforms.uRogueZ,
      uRogueHeight: sharedUniforms.uRogueHeight,
      uBreakAmount: sharedUniforms.uBreakAmount,
      uCloudGlow: sharedUniforms.uCloudGlow,
      uLightningIntensity: sharedUniforms.uLightningIntensity,
      uLightningPos: sharedUniforms.uLightningPos,
      uCameraPos: sharedUniforms.uCameraPos,
      uUnderwaterFactor: sharedUniforms.uUnderwaterFactor,
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      precision highp float;

      uniform float uTime;
      uniform float uRogueZ;
      uniform float uRogueHeight;
      uniform float uBreakAmount;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vRollPhase;
      varying float vFade;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      float getCrestBend(float x, float t) {
        return sin(x * 0.017 + 0.35 + t * 0.08) * 4.8
             + cos(x * 0.041 - 0.7 - t * 0.12) * 2.1
             + sin(x * 0.085 + 1.4) * 0.85;
      }

      void main() {
        vUv = uv;
        float x0 = (uv.x - 0.5) * 280.0;
        float latEnv = exp(-pow(abs(x0) / 320.0, 4.0));
        float bend = getCrestBend(x0, uTime);

        float localH = uRogueHeight * latEnv * (
          1.0 + 0.055 * sin(x0 * 0.055 + uTime * 0.4) + 0.03 * cos(x0 * 0.13 - uTime * 0.6)
        );

        float plunge = smoothstep(0.45, 1.0, uBreakAmount);
        float crash  = smoothstep(0.75, 1.0, uBreakAmount);

        float crestZ = uRogueZ + bend + (6.2 + 9.4 * uBreakAmount + 5.2 * plunge) * latEnv;
        float crestY = localH - 5.2 * plunge * smoothstep(0.62, 1.0, uBreakAmount) * latEnv;

        // Boiling frothy white-water lip tucked organically along the curling 31m crest!
        float breakVis = smoothstep(0.35, 0.96, uBreakAmount);
        float theta = uv.y * 4.2 - 0.85;
        float n1 = noise2(vec2(x0 * 0.28 + uTime * 0.55, uv.y * 5.0 - uTime * 3.6));
        float n2 = noise2(vec2(x0 * 0.78 - uTime * 1.10, uv.y * 10.0 - uTime * 5.4));
        float radius = mix(0.65, 3.2, breakVis) * (0.72 + 0.45 * n1);

        float rollZ = sin(theta) * radius + smoothstep(0.35, 1.0, uv.y) * (3.2 * plunge + 6.8 * crash);
        float rollY = (cos(theta) - 0.35) * radius * 0.55 - smoothstep(0.32, 1.0, uv.y) * (4.4 * plunge + 16.0 * crash);

        float billow = (n1 * 0.62 + n2 * 0.38 - 0.48) * mix(0.55, 2.6, breakVis);

        vec3 wp = vec3(
          x0 + (n2 - 0.5) * 0.9,
          crestY - 0.6 + rollY + billow * 0.65,
          crestZ + rollZ + billow * 0.85
        );

        vWorldPos = wp;
        vNormal = normalize(vec3((n1 - 0.5) * 0.45, cos(theta) + 0.35, sin(theta) + 0.70));
        vRollPhase = uv.y;
        vFade = latEnv * smoothstep(0.0, 0.08, uv.x) * smoothstep(1.0, 0.92, uv.x);

        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      uniform float uTime;
      uniform float uBreakAmount;
      uniform float uCloudGlow;
      uniform float uLightningIntensity;
      uniform vec3 uLightningPos;
      uniform vec3 uCameraPos;
      uniform float uUnderwaterFactor;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vRollPhase;
      varying float vFade;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise2(p);
          p *= 2.04;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 uv1 = vec2(vWorldPos.x * 0.20, vRollPhase * 5.0 - uTime * 2.4);
        vec2 uv2 = vec2(vWorldPos.x * 0.62, vRollPhase * 13.0 - uTime * 4.4);
        float f1 = fbm(uv1);
        float f2 = fbm(uv2);
        float froth = f1 * 0.60 + f2 * 0.48;

        float edgeMask = pow(max(smoothstep(0.0, 0.24, vRollPhase) * smoothstep(1.0, 0.52, vRollPhase), 0.0001), 1.35);
        float breakFade = smoothstep(0.32, 0.85, uBreakAmount);
        float camDist = length(uCameraPos - vWorldPos);
        float nearFade = smoothstep(2.4, 7.8, camDist);
        float alpha = smoothstep(0.24, 0.72, froth * edgeMask * (0.65 + 0.95 * uBreakAmount)) * vFade * breakFade * nearFade;
        alpha *= (1.0 - smoothstep(0.32, 0.80, uUnderwaterFactor));
        if (alpha < 0.015) discard;

        vec3 N = normalize(vNormal);
        vec3 lDir = normalize(uLightningPos - vWorldPos);
        float NdotL = max(dot(N, lDir), 0.0);
        float upLit = 0.5 + 0.5 * N.y;

        vec3 V = normalize(uCameraPos - vWorldPos);
        float backGlow = pow(max(dot(-V, lDir), 0.0001), 3.0);

        // High-contrast turbulent white-water billows: dark wet undersides + crisp bright frothy crests!
        vec3 shadowCol = vec3(0.055, 0.088, 0.118);
        vec3 brightCol = vec3(0.42, 0.51, 0.58)
                       + vec3(0.75, 0.90, 1.15) * (uCloudGlow * (0.85 + 0.70 * backGlow) + uLightningIntensity * 0.70);

        float shade = clamp(0.22 + 0.48 * upLit + 0.42 * f2 + 0.25 * NdotL, 0.0, 1.0);
        vec3 col = mix(shadowCol, brightCol, shade);

        float dist = length(uCameraPos - vWorldPos);
        float fogF = clamp(1.0 - exp(-pow(max(dist * 0.0046, 0.0001), 1.32)), 0.0, 0.92);
        vec3 fogCol = vec3(0.015, 0.025, 0.038) + vec3(0.20, 0.30, 0.45) * uCloudGlow * 0.5;
        col = mix(col, fogCol, fogF);

        gl_FragColor = vec4(max(col, vec3(0.0)), alpha * 0.94);
      }
    `,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}

// =============================================================================
// 3. WIND-BLOWN SPINDRIFT / STEAM PLUMES + FINE SPLASHING SPRAY DROPLETS (GPU)
// =============================================================================
export function createSpindriftAndSpray(sharedUniforms) {
  const count = 1650;
  const geom = new THREE.BufferGeometry();

  const seeds = new Float32Array(count * 4);
  const roles = new Float32Array(count); // 0 = crest wind-blown steam/spindrift, 1 = fine splashing spray droplets
  const dummyPos = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    seeds[i * 4 + 0] = sRand(i * 11 + 1);
    seeds[i * 4 + 1] = sRand(i * 11 + 2);
    seeds[i * 4 + 2] = sRand(i * 11 + 3);
    seeds[i * 4 + 3] = sRand(i * 11 + 4);
    roles[i] = i < 1100 ? 0.0 : 1.0;
  }

  geom.setAttribute('position', new THREE.BufferAttribute(dummyPos, 3));
  geom.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geom.setAttribute('aRole', new THREE.BufferAttribute(roles, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedUniforms.uTime,
      uRogueZ: sharedUniforms.uRogueZ,
      uRogueHeight: sharedUniforms.uRogueHeight,
      uBreakAmount: sharedUniforms.uBreakAmount,
      uCloudGlow: sharedUniforms.uCloudGlow,
      uLightningIntensity: sharedUniforms.uLightningIntensity,
      uLightningPos: sharedUniforms.uLightningPos,
      uBoatPos: sharedUniforms.uBoatPos,
      uUnderwaterFactor: sharedUniforms.uUnderwaterFactor,
      uPixelRatio: sharedUniforms.uPixelRatio,
    },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      precision highp float;

      attribute vec4 aSeed;
      attribute float aRole;

      uniform float uTime;
      uniform float uRogueZ;
      uniform float uRogueHeight;
      uniform float uBreakAmount;
      uniform vec3 uBoatPos;
      uniform float uUnderwaterFactor;
      uniform float uPixelRatio;

      varying float vAlpha;
      varying float vRole;
      varying float vSeed;
      varying vec3 vWorldPos;

      float getCrestBend(float x, float t) {
        return sin(x * 0.017 + 0.35 + t * 0.08) * 4.8
             + cos(x * 0.041 - 0.7 - t * 0.12) * 2.1
             + sin(x * 0.085 + 1.4) * 0.85;
      }

      void main() {
        vRole = aRole;
        vSeed = aSeed.z;

        vec3 wp;
        float sizeWorld;
        float lifeAlpha;

        if (aRole < 0.5) {
          // DRAMATIC WIND-BLOWN STEAM / SPINDRIFT STREAMING OFF THE 31m WAVE CREST!
          float sx = (aSeed.x * 2.0 - 1.0);
          float x0 = sign(sx) * pow(max(abs(sx), 0.0001), 1.35) * 125.0;
          float latEnv = exp(-pow(abs(x0) / 320.0, 4.0));
          float bend = getCrestBend(x0, uTime);
          float localH = uRogueHeight * latEnv * (
            1.0 + 0.055 * sin(x0 * 0.055 + uTime * 0.4) + 0.03 * cos(x0 * 0.13 - uTime * 0.6)
          );

          float plunge = smoothstep(0.45, 1.0, uBreakAmount);
          float crestZ = uRogueZ + bend + (6.2 + 9.4 * uBreakAmount + 4.2 * plunge) * latEnv;
          float crestY = localH - 2.4 * plunge * smoothstep(0.62, 1.0, uBreakAmount) * latEnv;

          float life = fract(uTime * (0.48 + 0.38 * aSeed.z) + aSeed.y);
          // Fierce 70-knot gale wind rips long misty white steam/spindrift plumes backward & upward off the 31m crest!
          float windBlowZ = -life * (20.0 + 24.0 * aSeed.w) + life * life * 4.5;
          float windBlowX = (aSeed.w - 0.28) * life * 18.0 + sin(uTime * 2.0 + aSeed.y * 14.0) * 1.6;
          float liftY = life * (6.2 + 9.2 * aSeed.z) - life * life * 2.8;

          wp = vec3(x0 + windBlowX, crestY + liftY - 0.1, crestZ + windBlowZ);
          sizeWorld = mix(3.4, 13.5, life) * (0.65 + 0.65 * aSeed.z);
          // Hide distant crest spindrift in dark pre-reveal haze; surge vividly as wave approaches & breaks!
          float revealMask = smoothstep(3.0, 5.2, uTime);
          lifeAlpha = sin(life * 3.14159265) * (0.28 + 0.58 * uBreakAmount) * latEnv * revealMask;
        } else {
          // FINE CRISP SPLASHING SEA SPRAY DROPLETS (NOT giant snowballs!)
          float life = fract(uTime * (1.25 + 1.0 * aSeed.z) + aSeed.y);
          float crashBoost = smoothstep(11.6, 13.5, uTime);

          float spreadX = (aSeed.x - 0.5) * mix(4.2, 14.0, crashBoost);
          float spreadZ = -1.8 - aSeed.w * mix(4.5, 13.0, crashBoost);
          vec3 origin = uBoatPos + vec3(spreadX, mix(0.25, 5.2, crashBoost), spreadZ);

          vec3 vel = vec3(
            (aSeed.x - 0.5) * 4.2 + 2.2,
            mix(2.2, 4.8, aSeed.z) - crashBoost * 6.5,
            mix(4.8, 12.0, aSeed.w)
          );
          wp = origin + vel * life + vec3(0.0, -5.2 * life * life, 0.0);

          // Tiny crisp spray droplets (3cm-14cm real world size -> realistic fine mist/droplets!)
          sizeWorld = mix(0.025, 0.11, aSeed.z) * (1.0 + crashBoost * 1.4);
          lifeAlpha = sin(life * 3.14159265) * mix(0.32, 0.68, crashBoost);
        }

        vWorldPos = wp;
        vAlpha = lifeAlpha * (1.0 - smoothstep(0.18, 0.62, uUnderwaterFactor));

        vec4 mvPos = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPos;
        float dist = max(-mvPos.z, 0.8);
        // Strictly reject ultra-close particles right in front of the lens so no giant circles pop in!
        if (aRole > 0.5 && dist < 1.35) vAlpha *= smoothstep(0.75, 1.35, dist);
        gl_PointSize = clamp((sizeWorld * 520.0 * uPixelRatio) / dist, 1.4, aRole < 0.5 ? 190.0 : 12.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      uniform float uCloudGlow;
      uniform float uLightningIntensity;

      varying float vAlpha;
      varying float vRole;
      varying float vSeed;
      varying vec3 vWorldPos;

      void main() {
        if (vAlpha < 0.008) discard;
        vec2 p = gl_PointCoord * 2.0 - 1.0;

        float shape;
        if (vRole < 0.5) {
          // Wind-sheared wispy steam/spindrift plume stretched diagonally by storm wind
          vec2 q = vec2(p.x * 0.62 - p.y * 0.25, p.y * 1.35);
          float r2 = dot(q, q);
          shape = exp(-r2 * 2.9) * smoothstep(1.0, 0.12, sqrt(max(r2, 0.0001)));
          float wisp = 0.72 + 0.28 * sin(p.x * 6.0 + vSeed * 19.0) * cos(p.y * 5.0 - vSeed * 13.0);
          shape *= wisp;
        } else {
          // Crisp tiny glistening spray droplet
          float r = length(p);
          shape = pow(max(smoothstep(1.0, 0.05, r), 0.0001), 2.2);
        }

        float a = shape * vAlpha;
        if (a < 0.008) discard;

        vec3 baseCol = vRole < 0.5
          ? vec3(0.18, 0.25, 0.32) + vec3(0.68, 0.84, 1.08) * (uCloudGlow * 1.05 + uLightningIntensity * 0.65)
          : vec3(0.28, 0.38, 0.48) + vec3(0.78, 0.94, 1.20) * (uCloudGlow * 1.05 + uLightningIntensity * 0.85);

        gl_FragColor = vec4(baseCol, a);
      }
    `,
  });

  const points = new THREE.Points(geom, mat);
  points.frustumCulled = false;
  points.renderOrder = 4;
  return points;
}

// =============================================================================
// 4. DRIVING NORTH ATLANTIC RAINSTORM (Velocity-Stretched Slanted Streaks)
// =============================================================================
export function createRainstorm(sharedUniforms) {
  const dropCount = 3000;
  const baseOffsets = new Float32Array(dropCount * 2 * 3);
  const endpoints = new Float32Array(dropCount * 2);
  const speeds = new Float32Array(dropCount * 2);

  for (let i = 0; i < dropCount; i++) {
    const ox = (sRand(i * 17 + 1) - 0.5) * 32.0;
    const oy = (sRand(i * 17 + 2) - 0.5) * 22.0;
    const oz = (sRand(i * 17 + 3) - 0.5) * 32.0;
    const sp = 0.80 + sRand(i * 17 + 4) * 0.55;

    for (let k = 0; k < 2; k++) {
      const idx = i * 2 + k;
      baseOffsets[idx * 3 + 0] = ox;
      baseOffsets[idx * 3 + 1] = oy;
      baseOffsets[idx * 3 + 2] = oz;
      endpoints[idx] = k;
      speeds[idx] = sp;
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(baseOffsets, 3));
  geom.setAttribute('aEnd', new THREE.BufferAttribute(endpoints, 1));
  geom.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedUniforms.uTime,
      uCameraPos: sharedUniforms.uCameraPos,
      uCloudGlow: sharedUniforms.uCloudGlow,
      uLightningIntensity: sharedUniforms.uLightningIntensity,
      uUnderwaterFactor: sharedUniforms.uUnderwaterFactor,
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      precision highp float;

      attribute float aEnd;
      attribute float aSpeed;

      uniform float uTime;
      uniform vec3 uCameraPos;
      uniform float uUnderwaterFactor;

      varying float vEnd;
      varying float vDistFade;

      void main() {
        vec3 fallVel = vec3(7.5, -23.0, 12.0) * aSpeed;
        vec3 boxSize = vec3(32.0, 22.0, 32.0);

        vec3 p = position + fallVel * uTime;
        vec3 rel = mod(p - uCameraPos + boxSize * 0.5, boxSize) - boxSize * 0.5;
        vec3 wp = uCameraPos + rel;

        wp -= normalize(fallVel) * aEnd * (0.72 + 0.48 * aSpeed);

        vEnd = aEnd;
        float dist = length(rel);
        vDistFade = smoothstep(17.0, 2.8, dist) * smoothstep(0.85, 2.0, dist) * (1.0 - smoothstep(0.05, 0.42, uUnderwaterFactor));

        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      uniform float uCloudGlow;
      uniform float uLightningIntensity;

      varying float vEnd;
      varying float vDistFade;

      void main() {
        if (vDistFade < 0.01) discard;
        float streakAlpha = (1.0 - vEnd * 0.88) * vDistFade;
        vec3 col = vec3(0.20, 0.30, 0.40) + vec3(0.75, 0.90, 1.18) * (uCloudGlow * 0.95 + uLightningIntensity * 0.80);
        gl_FragColor = vec4(col, streakAlpha * 0.38);
      }
    `,
  });

  const lines = new THREE.LineSegments(geom, mat);
  lines.frustumCulled = false;
  lines.renderOrder = 5;
  return lines;
}

// =============================================================================
// 5. UNDERWATER VOLUMETRIC LIGHT SHAFTS (Dim Lightning Penetrating Deep Water!)
//    100% NaN-safe math: strictly clamped pow() bases & soft volumetric falloff!
// =============================================================================
export function createUnderwaterGodRays(sharedUniforms) {
  const group = new THREE.Group();

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedUniforms.uTime,
      uCloudGlow: sharedUniforms.uCloudGlow,
      uLightningIntensity: sharedUniforms.uLightningIntensity,
      uUnderwaterFactor: sharedUniforms.uUnderwaterFactor,
      uCameraDepth: sharedUniforms.uCameraDepth,
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      uniform float uTime;
      uniform float uCloudGlow;
      uniform float uLightningIntensity;
      uniform float uUnderwaterFactor;
      uniform float uCameraDepth;

      varying vec2 vUv;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        if (uUnderwaterFactor < 0.08) discard;

        // Strictly positive smooth horizontal & vertical envelope (ZERO NaN at UV edges!)
        float sx = clamp(sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265), 0.0, 1.0);
        float horizFade = sx * sx;
        float sy = clamp(vUv.y, 0.0, 1.0);
        float vertFade = sy * sy * smoothstep(1.0, 0.82, sy);

        float beam1 = noise2(vec2(vUv.x * 6.0 + uTime * 0.35, vUv.y * 1.2 - uTime * 0.10));
        float beam2 = noise2(vec2(vUv.x * 13.0 - uTime * 0.55, vUv.y * 2.0));
        float rawRay = clamp(beam1 * 0.62 + beam2 * 0.48, 0.0, 1.0);
        float rays = rawRay * rawRay * rawRay;

        // Dim ethereal volumetric shafts pulsing noticeably when surface lightning strikes!
        float intensity = (0.09 + 0.48 * uCloudGlow + 0.35 * uLightningIntensity)
                        * exp(-max(uCameraDepth, 0.0) * 0.042);

        vec3 col = mix(vec3(0.04, 0.24, 0.32), vec3(0.36, 0.78, 0.94), clamp(uCloudGlow * 0.85, 0.0, 1.0));
        float alpha = clamp(horizFade * vertFade * rays * intensity * smoothstep(0.15, 0.68, uUnderwaterFactor), 0.0, 0.42);
        if (alpha < 0.002) discard;

        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });

  // 20 soft volumetric ray curtains radiating slightly downward from Snell's window overhead
  for (let i = 0; i < 20; i++) {
    const w = 5.5 + sRand(i * 19 + 1) * 8.5;
    const h = 24.0 + sRand(i * 19 + 2) * 10.0;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    const angle = (i / 20) * Math.PI * 2.0 + sRand(i * 19 + 3) * 0.45;
    const rad = 2.4 + sRand(i * 19 + 4) * 10.5;
    plane.position.set(Math.cos(angle) * rad, -h * 0.48, Math.sin(angle) * rad - 4.5);
    plane.rotation.y = angle + Math.PI * 0.5 + (sRand(i * 19 + 5) - 0.5) * 0.5;
    plane.rotation.z = (sRand(i * 19 + 6) - 0.5) * 0.24;
    plane.rotation.x = (sRand(i * 19 + 7) - 0.5) * 0.20;
    plane.frustumCulled = false;
    plane.renderOrder = 6;
    group.add(plane);
  }

  function update(anchorPos, surfaceY, underwaterFactor) {
    group.visible = underwaterFactor > 0.08;
    group.position.set(anchorPos.x, surfaceY + 1.2, anchorPos.z);
  }

  return { group, update };
}

// =============================================================================
// 6. UNDERWATER RISING AIR BUBBLES & TURBULENT MICRO-BUBBLE VORTEX
// =============================================================================
export function createUnderwaterBubbles(sharedUniforms) {
  const count = 2600;
  const geom = new THREE.BufferGeometry();
  const seeds = new Float32Array(count * 4);
  const sizes = new Float32Array(count);
  const dummyPos = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    seeds[i * 4 + 0] = sRand(i * 23 + 1);
    seeds[i * 4 + 1] = sRand(i * 23 + 2);
    seeds[i * 4 + 2] = sRand(i * 23 + 3);
    seeds[i * 4 + 3] = sRand(i * 23 + 4);
    // Rich hierarchy: crisp hero glistening bubbles + dense sparkling micro-bubble clouds!
    sizes[i] = i < 520 ? 0.048 + sRand(i * 29) * 0.135 : 0.015 + sRand(i * 29) * 0.036;
  }

  geom.setAttribute('position', new THREE.BufferAttribute(dummyPos, 3));
  geom.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geom.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedUniforms.uTime,
      uCameraPos: sharedUniforms.uCameraPos,
      uCloudGlow: sharedUniforms.uCloudGlow,
      uLightningIntensity: sharedUniforms.uLightningIntensity,
      uUnderwaterFactor: sharedUniforms.uUnderwaterFactor,
      uCameraDepth: sharedUniforms.uCameraDepth,
      uPixelRatio: sharedUniforms.uPixelRatio,
      uSurfaceY: { value: 0.0 },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      precision highp float;

      attribute vec4 aSeed;
      attribute float aSize;

      uniform float uTime;
      uniform vec3 uCameraPos;
      uniform float uUnderwaterFactor;
      uniform float uPixelRatio;
      uniform float uSurfaceY;

      varying float vAlpha;
      varying float vSize;
      varying float vDist;

      void main() {
        vSize = aSize;

        // Concentrate dense churning vortex bubble streams right around camera during crash (t=13.5..16s),
        // then expand smoothly into rising streams as camera sinks deeper into the abyss!
        float uwt = max(uTime - 13.48, 0.0);
        float crashVortex = exp(-uwt * 0.85);
        float angle = aSeed.x * 6.2831853 + crashVortex * uwt * (1.8 + aSeed.w * 2.0);
        float rad = mix(0.45, mix(10.5, 4.8, crashVortex), pow(max(aSeed.z, 0.0001), 0.72));
        float riseSpeed = mix(1.6, 4.4, aSeed.w) * (0.75 + 4.2 * aSize);

        float spanY = mix(18.0, 9.5, crashVortex);
        float rawY = aSeed.y * spanY + uTime * riseSpeed;
        float relY = mod(rawY - uCameraPos.y + spanY * 0.5, spanY) - spanY * 0.5;

        float wobX = sin(uTime * (2.5 + aSeed.w * 2.6) + aSeed.x * 20.0) * (0.22 + 0.35 * aSeed.z);
        float wobZ = cos(uTime * (2.1 + aSeed.w * 2.2) + aSeed.y * 20.0) * (0.22 + 0.35 * aSeed.z);

        vec3 wp = vec3(
          uCameraPos.x + cos(angle) * rad + wobX,
          uCameraPos.y + relY,
          uCameraPos.z + sin(angle) * rad - mix(2.2, 1.4, crashVortex) + wobZ
        );

        float belowSurf = smoothstep(uSurfaceY + 0.25, uSurfaceY - 0.55, wp.y);

        vec4 mvPos = viewMatrix * vec4(wp, 1.0);
        float dist = max(-mvPos.z, 0.30);
        vDist = dist;

        float surgeBoost = 1.0 + 1.35 * crashVortex;
        vAlpha = smoothstep(13.5, 1.4, dist) * smoothstep(0.28, 0.75, dist)
               * smoothstep(0.08, 0.42, uUnderwaterFactor) * belowSurf * clamp(surgeBoost, 0.90, 2.1);

        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp((aSize * 560.0 * uPixelRatio) / dist, 1.8, 36.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      uniform float uCloudGlow;
      uniform float uLightningIntensity;
      uniform float uCameraDepth;

      varying float vAlpha;
      varying float vSize;
      varying float vDist;

      void main() {
        if (vAlpha < 0.01) discard;
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        p.y *= 1.12;
        float r = length(p);
        if (r > 1.0) discard;

        float rim = smoothstep(0.42, 0.92, r) * smoothstep(1.0, 0.86, r);
        float spec = exp(-dot(p - vec2(-0.22, -0.36), p - vec2(-0.22, -0.36)) * 18.0);
        float bottomRefr = exp(-dot(p - vec2(0.12, 0.45), p - vec2(0.12, 0.45)) * 9.0) * 0.40;

        float depthAtten = exp(-max(uCameraDepth, 0.0) * 0.038);
        float lit = (0.85 + 1.50 * uCloudGlow + 0.95 * uLightningIntensity) * depthAtten;

        vec3 bubbleCol = vec3(0.08, 0.28, 0.36) * 0.55
                       + vec3(0.38, 0.78, 0.90) * (rim * 0.90 + bottomRefr) * lit
                       + vec3(0.86, 0.98, 1.18) * spec * (0.95 + 1.15 * lit);

        vec3 absorb = exp(-vDist * vec3(0.16, 0.068, 0.048));
        bubbleCol *= absorb;

        float alpha = clamp((0.18 + rim * 0.75 + spec * 0.92) * vAlpha, 0.0, 0.94);
        gl_FragColor = vec4(max(bubbleCol, vec3(0.0)), alpha);
      }
    `,
  });

  const points = new THREE.Points(geom, mat);
  points.frustumCulled = false;
  points.renderOrder = 7;
  return { points, material: mat };
}
