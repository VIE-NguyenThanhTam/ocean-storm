import * as THREE from 'three';
import {
  DURATION,
  clamp,
  smoothstep,
  mix,
  getRogueWaveParams,
  sampleOceanAtWorld,
  getLightningState,
} from './waveField.js';
import { skyVertexShader, skyFragmentShader } from './shaders/skyShader.js';
import { oceanVertexShader, oceanFragmentShader } from './shaders/oceanShader.js';
import { lensPostVertexShader, lensPostFragmentShader } from './shaders/lensPostShader.js';
import { createWoodenBoat, createBoatDebris } from './boat.js';
import {
  createLightningBoltSystem,
  createBreakingLipFoam,
  createSpindriftAndSpray,
  createRainstorm,
  createUnderwaterGodRays,
  createUnderwaterBubbles,
} from './effects.js';

// =============================================================================
// 1. HIGH-DENSITY STATIC ADAPTIVE OCEAN MESH
// =============================================================================
function buildAdaptiveOceanGeometry() {
  const nx = 210;
  const nz = 320;

  const xs = new Float32Array(nx + 1);
  for (let i = 0; i <= nx; i++) {
    const s = (i / nx) * 2.0 - 1.0;
    xs[i] = Math.sign(s) * (Math.abs(s) * 44.0 + Math.pow(Math.abs(s), 3.2) * 716.0);
  }

  const zs = new Float32Array(nz + 1);
  for (let j = 0; j <= nz; j++) {
    const f = j / nz;
    let z;
    if (f < 0.14) {
      const p = f / 0.14;
      z = -185.0 - Math.pow(1.0 - p, 2.3) * 665.0;
    } else if (f < 0.84) {
      const p = (f - 0.14) / 0.70;
      const baseZ = -185.0 + p * 240.0;
      const shift = Math.tanh((baseZ + 12.0) / 55.0) * 18.0;
      z = baseZ - shift * 0.45;
    } else {
      const p = (f - 0.84) / 0.16;
      z = 55.0 + Math.pow(p, 2.2) * 505.0;
    }
    zs[j] = z;
  }

  const positions = new Float32Array((nx + 1) * (nz + 1) * 3);
  let ptr = 0;
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      positions[ptr++] = xs[i];
      positions[ptr++] = 0.0;
      positions[ptr++] = zs[j];
    }
  }

  const indices = new Uint32Array(nx * nz * 6);
  let idx = 0;
  const stride = nx + 1;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * stride + i;
      const b = a + 1;
      const c = (j + 1) * stride + i;
      const d = c + 1;
      indices[idx++] = a;
      indices[idx++] = c;
      indices[idx++] = b;
      indices[idx++] = b;
      indices[idx++] = c;
      indices[idx++] = d;
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  return geom;
}

// =============================================================================
// 2. PRE-INTEGRATED 120Hz COUPLED BOAT + FIRST-PERSON EYE-HEIGHT CAMERA PHYSICS
// =============================================================================
const IMPACT_TIME = 13.48;

function buildPhysicsTrajectory() {
  const hz = 120;
  const dt = 1.0 / hz;
  const steps = Math.ceil(DURATION * hz) + 2;
  const frames = new Array(steps);

  let bx = 0.0;
  let by = 0.0;
  let bz = 0.0;
  let bvx = 0.0;
  let bvy = 0.0;
  let bvz = 0.0;

  let bPitch = 0.0;
  let bRoll = 0.0;
  let bYaw = 0.0;
  let bPitchV = 0.0;
  let bRollV = 0.0;
  let bYawV = 0.0;

  let headPitch = 0.08;
  let headRoll = 0.0;
  let headYaw = 0.0;
  let headPitchV = 0.0;
  let headRollV = 0.0;
  let headYawV = 0.0;

  let uwPos = new THREE.Vector3();
  let uwVel = new THREE.Vector3();
  let capturedImpact = false;

  const initSurf = sampleOceanAtWorld(0, 0, 0);
  by = initSurf.y - 0.03;

  const tmpQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const tmpEyeLocal = new THREE.Vector3();
  const tmpEyeWorld = new THREE.Vector3();

  for (let i = 0; i < steps; i++) {
    const t = i * dt;

    // Horizontal wave-orbital sway & surge:
    // Sucked toward wave base into the trough (t=6..8.3s), then carried smoothly up the dramatic steep face
    // staying just beneath the towering rolling white-foam crest (t=9.5..12.8s) until overhead crash!
    const targetBx = Math.sin(t * 0.72) * 0.42 + Math.cos(t * 1.65) * 0.16;
    const troughPull = -2.2 * smoothstep(5.0, 8.1, t) * (1.0 - smoothstep(8.8, 11.6, t));
    const wallCarry = 5.4 * smoothstep(9.0, 12.8, t);
    const targetBz = troughPull + wallCarry + Math.sin(t * 1.15) * 0.45;

    const sCenter = sampleOceanAtWorld(bx, bz, t);
    const sBow = sampleOceanAtWorld(bx, bz - 1.38, t);
    const sStern = sampleOceanAtWorld(bx, bz + 1.38, t);
    const sPort = sampleOceanAtWorld(bx - 0.58, bz, t);
    const sStbd = sampleOceanAtWorld(bx + 0.58, bz, t);

    const avgY = sCenter.y * 0.36 + sBow.y * 0.24 + sStern.y * 0.24 + sPort.y * 0.08 + sStbd.y * 0.08;
    // Slight buoyancy elevation + hull cutout in ocean shader guarantees crisp dry floorboards!
    const draftOffset = 0.04;

    const rawPitch = Math.atan2(sBow.y - sStern.y, 2.76);
    const rawRoll = Math.atan2(sPort.y - sStbd.y, 1.16);

    const wallClimbMask = smoothstep(8.6, 12.6, t) * (1.0 - smoothstep(13.2, 13.7, t));
    const clampedPitch = clamp(rawPitch, -0.32, 0.96) + 0.10 * wallClimbMask;

    // Dynamic storm roll that stays visually centered enough so the wooden bow anchors lower frame!
    const stormRollBias =
      Math.sin(t * 1.85) * 0.10 +
      Math.sin(t * 3.1 + 0.8) * 0.055 +
      Math.cos(t * 4.7) * 0.025 * wallClimbMask;
    const targetRoll = clamp(rawRoll * 0.62 + stormRollBias, -0.32, 0.32);
    const targetYaw =
      Math.sin(t * 0.62) * 0.075 +
      Math.cos(t * 1.55) * 0.038 +
      Math.sin(t * 2.9) * 0.02 * wallClimbMask;

    // High-frequency vertical & horizontal storm hull shudder
    const chopEnergy = 0.48 + 0.92 * smoothstep(3.0, 12.8, t);
    const slapY = (Math.sin(t * 13.7) * 0.032 + Math.cos(t * 21.3) * 0.020) * chopEnergy;
    const slapX = (Math.sin(t * 11.4 + 1.2) * 0.038 + Math.cos(t * 19.1) * 0.022) * chopEnergy;
    const slapRoll = (Math.sin(t * 9.8) * 0.028 + Math.cos(t * 16.5) * 0.016) * chopEnergy;

    bvx += ((targetBx + slapX - bx) * 6.5 - bvx * 3.8) * dt;
    bvz += ((targetBz - bz) * 6.5 - bvz * 3.8) * dt;
    bvy += ((avgY - draftOffset + slapY - by) * 38.0 - bvy * 9.2) * dt;

    bx += bvx * dt;
    by += bvy * dt;
    bz += bvz * dt;

    if (t < IMPACT_TIME - 0.15) {
      by = Math.max(by, avgY - 0.12);
    }

    bPitchV += ((clampedPitch - bPitch) * 22.0 - bPitchV * 6.2) * dt;
    bRollV += ((targetRoll + slapRoll - bRoll) * 20.0 - bRollV * 6.0) * dt;
    bYawV += ((targetYaw - bYaw) * 14.0 - bYawV * 5.0) * dt;

    bPitch += bPitchV * dt;
    bRoll += bRollV * dt;
    bYaw += bYawV * dt;

    // Seated person eye height inside the 3m wooden boat (0.86m above keel, sitting at aft thwart)
    tmpEuler.set(bPitch, bYaw, bRoll, 'YXZ');
    tmpQuat.setFromEuler(tmpEuler);

    const torsoLagX = clamp(-bRollV * 0.04 + Math.sin(t * 2.1) * 0.016, -0.07, 0.07);
    const torsoLagY = clamp(-bvy * 0.010, -0.04, 0.04);
    tmpEyeLocal.set(torsoLagX, 0.86 + torsoLagY, 0.48);
    tmpEyeWorld.copy(tmpEyeLocal).applyQuaternion(tmpQuat).add(new THREE.Vector3(bx, by, bz));

    // Natural human gaze choreography:
    // - 0..3.1s: scanning dark stormy sea across the pitching wooden bow
    // - 3.2..5.5s: startled upward look as lightning reveals the 31m monster wave!
    // - 5.5..8.8s: watching the giant wall swallow the sky from deep inside the trough
    // - 8.8..13.1s: looking steeply UP past the sky-tilted wooden bow right at rolling white foam & blown steam!
    const revealLookUp = 0.18 * smoothstep(3.0, 3.6, t);
    const troughLookUp = 0.16 * smoothstep(6.2, 8.5, t);
    const crestLookUp = 0.16 * smoothstep(9.4, 12.4, t);
    const crashFlinch = -0.05 * smoothstep(12.95, 13.45, t);

    // Keeps wooden bow boldly framed in bottom 22% while craning eyes right up to the rolling crest & blown steam!
    const targetHeadPitch =
      bPitch * 0.46 + 0.07 + revealLookUp + troughLookUp + crestLookUp + crashFlinch;
    const targetHeadRoll = bRoll * 0.55 + Math.sin(t * 1.4) * 0.025;
    const targetHeadYaw =
      bYaw * 0.72 +
      Math.sin(t * 0.78) * 0.045 * (1.0 - smoothstep(3.1, 4.4, t)) +
      Math.sin(t * 2.3) * 0.018;

    const windShakeP = (Math.sin(t * 15.2) * 0.007 + Math.cos(t * 27.4) * 0.004) * chopEnergy;
    const windShakeR = (Math.cos(t * 13.1) * 0.009 + Math.sin(t * 23.8) * 0.005) * chopEnergy;
    const lightningJolt =
      Math.exp(-Math.max(t - 3.28, 0) * 9.0) * (t >= 3.28 ? 0.028 : 0.0) * Math.sin((t - 3.28) * 30.0);

    headPitchV += ((targetHeadPitch + windShakeP + lightningJolt - headPitch) * 24.0 - headPitchV * 6.8) * dt;
    headRollV += ((targetHeadRoll + windShakeR - headRoll) * 20.0 - headRollV * 6.2) * dt;
    headYawV += ((targetHeadYaw - headYaw) * 18.0 - headYawV * 5.8) * dt;

    headPitch += headPitchV * dt;
    headRoll += headRollV * dt;
    headYaw += headYawV * dt;

    let camPos = tmpEyeWorld.clone();
    let camPitch = headPitch;
    let camRoll = headRoll;
    let camYaw = headYaw;
    let underwaterFactor = 0.0;
    let waterlineY = -0.15;
    let impactTurbulence = 0.0;
    let cameraDepth = 0.0;
    let boatIntact = true;

    // Breaking wave lip engulfs bow & starts sweeping waterline across lens (12.95s..13.48s)
    if (t >= 12.95 && t < IMPACT_TIME) {
      const preP = (t - 12.95) / (IMPACT_TIME - 12.95);
      impactTurbulence = smoothstep(0.0, 1.0, preP) * 0.58;
      camPitch += Math.sin(t * 34.0) * 0.04 * preP;
      camRoll += Math.cos(t * 29.0) * 0.055 * preP;
      waterlineY = mix(-0.15, 0.14, smoothstep(0.35, 1.0, preP));
    }

    if (t >= IMPACT_TIME) {
      boatIntact = false;
      const uwt = t - IMPACT_TIME; // 0.0 -> 6.52s underwater!

      if (!capturedImpact) {
        capturedImpact = true;
        uwPos.copy(tmpEyeWorld);
        uwVel.set(0.35, -9.5, 2.2);
      }

      const surfAbove = sampleOceanAtWorld(uwPos.x, uwPos.z, t);
      const localSurfaceY = surfAbove.y;

      // Plunge decisively underwater right after wave impact, then sink hauntingly deeper!
      // uwt=0.4s -> depth ~2.0m, uwt=1.0s -> 4.4m, uwt=2.5s -> 7.6m, uwt=4.8s -> 12.2m, uwt=6.5s -> 15.8m
      const targetDepth = 3.2 * (1.0 - Math.exp(-uwt * 2.6)) + uwt * 2.02;
      const targetUwY = localSurfaceY - targetDepth;

      uwVel.x += (Math.sin(uwt * 1.15) * 0.50 - uwVel.x * 1.8) * dt;
      uwVel.z += (Math.cos(uwt * 0.85) * 0.42 - uwVel.z * 1.8) * dt;
      uwVel.y += ((targetUwY - uwPos.y) * 7.2 - uwVel.y * 2.9) * dt;

      uwPos.addScaledVector(uwVel, dt);
      if (uwt > 0.25) {
        uwPos.y = Math.min(uwPos.y, localSurfaceY - 0.95);
      }

      camPos.copy(uwPos);
      cameraDepth = Math.max(localSurfaceY - uwPos.y, 0.0);

      // Natural undulating waterline meniscus sweeps cleanly up across glass lens (0.0s..0.62s)
      const subP = clamp(uwt / 0.62, 0.0, 1.0);
      waterlineY = mix(0.14, 1.24, smoothstep(0.0, 1.0, subP));
      underwaterFactor = smoothstep(0.0, 0.68, uwt);

      // Whitewater crash foam clears cleanly after ~0.85s so swirling bubbles & tumbling planks shine immediately!
      impactTurbulence = Math.exp(-uwt * 2.45) * 0.72 + 0.06 * Math.exp(-uwt * 0.65);

      // Disoriented underwater tumble settling into eerie upward gaze toward Snell's window & rising debris!
      const tumbleDecay = Math.exp(-uwt * 1.75);
      const uwTargetPitch = 0.96 + Math.sin(uwt * 0.82) * 0.08;
      const uwTargetRoll =
        0.46 * tumbleDecay * Math.sin(uwt * 3.8 + 0.5) +
        Math.sin(uwt * 0.66) * 0.14;
      const uwTargetYaw = headYaw * tumbleDecay + Math.sin(uwt * 0.50) * 0.20;

      const blendUw = smoothstep(0.0, 1.05, uwt);
      camPitch = mix(headPitch + 0.30 * Math.sin(uwt * 5.0) * tumbleDecay, uwTargetPitch, blendUw);
      camRoll = mix(headRoll + 0.55 * Math.sin(uwt * 4.2) * tumbleDecay, uwTargetRoll, blendUw);
      camYaw = mix(headYaw, uwTargetYaw, blendUw);
    }

    const overheadSurfY = sampleOceanAtWorld(camPos.x, camPos.z, t).y;

    frames[i] = {
      boatPos: [bx, by, bz],
      boatRot: [bPitch, bYaw, bRoll],
      camPos: [camPos.x, camPos.y, camPos.z],
      camRot: [camPitch, camYaw, camRoll],
      underwaterFactor,
      waterlineY,
      impactTurbulence,
      cameraDepth,
      boatIntact,
      overheadSurfY,
    };
  }

  return { frames, hz };
}

// =============================================================================
// 3. MAIN THREE.JS RENDERER, SCENE ASSEMBLY & DETERMINISTIC 20s CONTINUOUS LOOP
// =============================================================================
function init() {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.NoToneMapping;
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.08, 1800);

  const makeRenderTarget = (w, h) =>
    new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.HalfFloatType,
      samples: 4,
    });

  let renderTarget = makeRenderTarget(
    Math.floor(window.innerWidth * pixelRatio),
    Math.floor(window.innerHeight * pixelRatio)
  );

  const sharedUniforms = {
    uTime: { value: 0.0 },
    uRogueZ: { value: -182.0 },
    uRogueHeight: { value: 23.5 },
    uTroughDepth: { value: 3.2 },
    uBreakAmount: { value: 0.0 },
    uFrontWidth: { value: 21.5 },
    uBackWidth: { value: 46.0 },
    uCameraPos: { value: new THREE.Vector3() },
    uBoatPos: { value: new THREE.Vector3() },
    uBoatInvMatrix: { value: new THREE.Matrix4() },
    uBoatIntact: { value: 1.0 },
    uLightningIntensity: { value: 0.0 },
    uCloudGlow: { value: 0.0 },
    uLightningPos: { value: new THREE.Vector3(14, 122, -195) },
    uUnderwaterFactor: { value: 0.0 },
    uCameraDepth: { value: 0.0 },
    uPixelRatio: { value: pixelRatio },
  };

  // --- A. Volumetric Storm Sky Dome ---
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedUniforms.uTime,
      uLightningIntensity: sharedUniforms.uLightningIntensity,
      uCloudGlow: sharedUniforms.uCloudGlow,
      uLightningPos: sharedUniforms.uLightningPos,
      uUnderwaterFactor: sharedUniforms.uUnderwaterFactor,
    },
    vertexShader: skyVertexShader,
    fragmentShader: skyFragmentShader,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(1100, 48, 32), skyMat);
  skyDome.frustumCulled = false;
  scene.add(skyDome);

  // --- B. North Atlantic Ocean & 31m Curling Rogue Wave ---
  const oceanGeom = buildAdaptiveOceanGeometry();
  const oceanMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedUniforms.uTime,
      uRogueZ: sharedUniforms.uRogueZ,
      uRogueHeight: sharedUniforms.uRogueHeight,
      uTroughDepth: sharedUniforms.uTroughDepth,
      uBreakAmount: sharedUniforms.uBreakAmount,
      uFrontWidth: sharedUniforms.uFrontWidth,
      uBackWidth: sharedUniforms.uBackWidth,
      uCameraPos: sharedUniforms.uCameraPos,
      uLightningIntensity: sharedUniforms.uLightningIntensity,
      uCloudGlow: sharedUniforms.uCloudGlow,
      uLightningPos: sharedUniforms.uLightningPos,
      uUnderwaterFactor: sharedUniforms.uUnderwaterFactor,
      uCameraDepth: sharedUniforms.uCameraDepth,
      uBoatInvMatrix: sharedUniforms.uBoatInvMatrix,
      uBoatIntact: sharedUniforms.uBoatIntact,
    },
    vertexShader: oceanVertexShader,
    fragmentShader: oceanFragmentShader,
    side: THREE.DoubleSide,
  });
  const oceanMesh = new THREE.Mesh(oceanGeom, oceanMat);
  oceanMesh.frustumCulled = false;
  scene.add(oceanMesh);

  // --- C. 3-Meter Wooden Boat + Shattered Underwater Debris ---
  const boat = createWoodenBoat(sharedUniforms);
  scene.add(boat.group);

  const debris = createBoatDebris(sharedUniforms);
  scene.add(debris.group);

  const hemiLight = new THREE.HemisphereLight(0x4b6a88, 0x091620, 0.8);
  scene.add(hemiLight);
  const boltPointLight = new THREE.DirectionalLight(0xc2ddff, 0.0);
  boltPointLight.position.set(14, 122, -195);
  scene.add(boltPointLight);

  // --- D. Storm & Underwater VFX ---
  const lightningBolts = createLightningBoltSystem(sharedUniforms);
  scene.add(lightningBolts.group);

  const breakingLipFoam = createBreakingLipFoam(sharedUniforms);
  scene.add(breakingLipFoam);

  const spindriftSpray = createSpindriftAndSpray(sharedUniforms);
  scene.add(spindriftSpray);

  const rainstorm = createRainstorm(sharedUniforms);
  scene.add(rainstorm);

  const godRays = createUnderwaterGodRays(sharedUniforms);
  scene.add(godRays.group);

  const bubbles = createUnderwaterBubbles(sharedUniforms);
  scene.add(bubbles.points);

  // --- E. Fullscreen Lens Post-Processing Pass ---
  const postScene = new THREE.Scene();
  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const postMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: renderTarget.texture },
      uResolution: {
        value: new THREE.Vector2(
          Math.floor(window.innerWidth * pixelRatio),
          Math.floor(window.innerHeight * pixelRatio)
        ),
      },
      uTime: sharedUniforms.uTime,
      uCloudGlow: sharedUniforms.uCloudGlow,
      uLightningIntensity: sharedUniforms.uLightningIntensity,
      uUnderwaterFactor: sharedUniforms.uUnderwaterFactor,
      uWaterlineY: { value: -0.15 },
      uImpactTurbulence: { value: 0.0 },
      uCameraDepth: sharedUniforms.uCameraDepth,
      uSprayIntensity: { value: 0.65 },
    },
    vertexShader: lensPostVertexShader,
    fragmentShader: lensPostFragmentShader,
    depthTest: false,
    depthWrite: false,
  });
  postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat));

  const physics = buildPhysicsTrajectory();
  const camEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  function samplePhysicsFrame(t) {
    const clampedT = clamp(t, 0.0, DURATION);
    const fIdx = clampedT * physics.hz;
    const i0 = Math.min(Math.floor(fIdx), physics.frames.length - 1);
    const i1 = Math.min(i0 + 1, physics.frames.length - 1);
    const frac = fIdx - i0;
    const a = physics.frames[i0];
    const b = physics.frames[i1];

    return {
      boatPos: [
        mix(a.boatPos[0], b.boatPos[0], frac),
        mix(a.boatPos[1], b.boatPos[1], frac),
        mix(a.boatPos[2], b.boatPos[2], frac),
      ],
      boatRot: [
        mix(a.boatRot[0], b.boatRot[0], frac),
        mix(a.boatRot[1], b.boatRot[1], frac),
        mix(a.boatRot[2], b.boatRot[2], frac),
      ],
      camPos: [
        mix(a.camPos[0], b.camPos[0], frac),
        mix(a.camPos[1], b.camPos[1], frac),
        mix(a.camPos[2], b.camPos[2], frac),
      ],
      camRot: [
        mix(a.camRot[0], b.camRot[0], frac),
        mix(a.camRot[1], b.camRot[1], frac),
        mix(a.camRot[2], b.camRot[2], frac),
      ],
      underwaterFactor: mix(a.underwaterFactor, b.underwaterFactor, frac),
      waterlineY: mix(a.waterlineY, b.waterlineY, frac),
      impactTurbulence: mix(a.impactTurbulence, b.impactTurbulence, frac),
      cameraDepth: mix(a.cameraDepth, b.cameraDepth, frac),
      boatIntact: clampedT < IMPACT_TIME,
      overheadSurfY: mix(a.overheadSurfY, b.overheadSurfY, frac),
    };
  }

  function renderAtTime(t) {
    const simT = ((t % DURATION) + DURATION) % DURATION;
    const rw = getRogueWaveParams(simT);
    const lState = getLightningState(simT);
    const st = samplePhysicsFrame(simT);

    sharedUniforms.uTime.value = simT;
    sharedUniforms.uRogueZ.value = rw.zCrest;
    sharedUniforms.uRogueHeight.value = rw.height;
    sharedUniforms.uTroughDepth.value = rw.troughDepth;
    sharedUniforms.uBreakAmount.value = rw.breakAmount;
    sharedUniforms.uFrontWidth.value = rw.frontWidth;
    sharedUniforms.uBackWidth.value = rw.backWidth;

    sharedUniforms.uLightningIntensity.value = lState.boltIntensity;
    sharedUniforms.uCloudGlow.value = lState.cloudGlow;
    sharedUniforms.uLightningPos.value.set(lState.pos[0], lState.pos[1], lState.pos[2]);

    sharedUniforms.uUnderwaterFactor.value = st.underwaterFactor;
    sharedUniforms.uCameraDepth.value = st.cameraDepth;
    sharedUniforms.uBoatPos.value.set(st.boatPos[0], st.boatPos[1], st.boatPos[2]);
    sharedUniforms.uBoatIntact.value = st.boatIntact ? 1.0 : 0.0;

    camera.position.set(st.camPos[0], st.camPos[1], st.camPos[2]);
    camEuler.set(st.camRot[0], st.camRot[1], st.camRot[2], 'YXZ');
    camera.quaternion.setFromEuler(camEuler);
    sharedUniforms.uCameraPos.value.copy(camera.position);

    const targetFov =
      mix(64.0, 56.0, st.underwaterFactor) +
      3.5 * smoothstep(7.5, 12.8, simT) * (1.0 - st.underwaterFactor);
    if (Math.abs(camera.fov - targetFov) > 0.01) {
      camera.fov = targetFov;
      camera.updateProjectionMatrix();
    }

    skyDome.position.copy(camera.position);

    boat.group.visible = st.boatIntact;
    if (st.boatIntact) {
      boat.group.position.set(st.boatPos[0], st.boatPos[1], st.boatPos[2]);
      boat.group.rotation.order = 'YXZ';
      boat.group.rotation.set(st.boatRot[0], st.boatRot[1], st.boatRot[2]);
      boat.group.updateMatrixWorld(true);
      sharedUniforms.uBoatInvMatrix.value.copy(boat.group.matrixWorld).invert();

      boat.bilgeMesh.rotation.y = -st.boatRot[2] * 0.45;
      boat.bilgeMesh.rotation.x = -Math.PI / 2 - st.boatRot[0] * 0.35;
    }

    boltPointLight.intensity = lState.cloudGlow * 3.8;
    boltPointLight.position.set(lState.pos[0], lState.pos[1], lState.pos[2]);

    lightningBolts.update(lState, st.underwaterFactor);
    debris.update(simT, IMPACT_TIME, camera.position, st.overheadSurfY);
    godRays.update(camera.position, st.overheadSurfY, st.underwaterFactor);
    bubbles.material.uniforms.uSurfaceY.value = st.overheadSurfY;

    postMat.uniforms.uWaterlineY.value = st.waterlineY;
    postMat.uniforms.uImpactTurbulence.value = st.impactTurbulence;
    postMat.uniforms.uSprayIntensity.value = mix(0.60, 1.05, smoothstep(2.0, 12.6, simT));

    renderer.setRenderTarget(renderTarget);
    renderer.render(scene, camera);

    renderer.setRenderTarget(null);
    renderer.render(postScene, postCamera);
  }

  window.addEventListener('resize', () => {
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();

    const w = Math.floor(window.innerWidth * pr);
    const h = Math.floor(window.innerHeight * pr);
    renderTarget.dispose();
    renderTarget = makeRenderTarget(w, h);
    postMat.uniforms.tDiffuse.value = renderTarget.texture;
    postMat.uniforms.uResolution.value.set(w, h);
    sharedUniforms.uPixelRatio.value = pr;
  });

  const params = new URLSearchParams(window.location.search);
  const manualMode = params.get('manual') === '1';
  const startParam = parseFloat(params.get('t'));

  let currentTime = Number.isFinite(startParam) ? clamp(startParam, 0.0, DURATION) : 0.0;
  let lastWall = performance.now();
  let running = !manualMode;

  window.__sim = {
    duration: DURATION,
    impactTime: IMPACT_TIME,
    setTime(t) {
      running = false;
      currentTime = clamp(t, 0.0, DURATION - 0.0001);
      renderAtTime(currentTime);
    },
    captureJpegBase64(t, quality = 0.90) {
      running = false;
      currentTime = clamp(t, 0.0, DURATION - 0.0001);
      renderAtTime(currentTime);
      return renderer.domElement.toDataURL('image/jpeg', quality).slice(23);
    },
    play() {
      running = true;
      lastWall = performance.now();
    },
    pause() {
      running = false;
    },
    getState(t = currentTime) {
      const st = samplePhysicsFrame(t);
      const rw = getRogueWaveParams(t);
      const ls = getLightningState(t);
      return {
        t,
        rogueZ: rw.zCrest,
        rogueHeight: rw.height,
        breakAmount: rw.breakAmount,
        cloudGlow: ls.cloudGlow,
        boltVisible: ls.boltVisible,
        boatPos: st.boatPos,
        boatRotDeg: st.boatRot.map((r) => (r * 180) / Math.PI),
        camPos: st.camPos,
        camRotDeg: st.camRot.map((r) => (r * 180) / Math.PI),
        underwaterFactor: st.underwaterFactor,
        waterlineY: st.waterlineY,
        cameraDepth: st.cameraDepth,
        boatIntact: st.boatIntact,
      };
    },
  };

  function animate(now) {
    requestAnimationFrame(animate);
    if (running) {
      const dtWall = Math.min((now - lastWall) * 0.001, 0.05);
      lastWall = now;
      currentTime = (currentTime + dtWall) % DURATION;
      renderAtTime(currentTime);
    }
  }

  renderAtTime(currentTime);
  requestAnimationFrame(animate);
}

init();
