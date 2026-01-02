import * as THREE from 'three';
import { clamp, smoothstep } from './waveField.js';

// Custom GLSL Wet Weathered Timber Shader for the 3m North Atlantic wooden boat
// & its shattered underwater floating debris fragments.
export function createWetWoodMaterial(sharedUniforms, tintHex = 0x5c3c24, isRope = false) {
  const baseColor = new THREE.Color(tintHex);
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedUniforms.uTime,
      uLightningIntensity: sharedUniforms.uLightningIntensity,
      uCloudGlow: sharedUniforms.uCloudGlow,
      uLightningPos: sharedUniforms.uLightningPos,
      uCameraPos: sharedUniforms.uCameraPos,
      uUnderwaterFactor: sharedUniforms.uUnderwaterFactor,
      uCameraDepth: sharedUniforms.uCameraDepth,
      uBaseColor: { value: baseColor },
      uIsRope: { value: isRope ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vLocalPos;
      varying vec2 vUv;

      void main() {
        vLocalPos = position;
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      uniform float uTime;
      uniform float uLightningIntensity;
      uniform float uCloudGlow;
      uniform vec3 uLightningPos;
      uniform vec3 uCameraPos;
      uniform float uUnderwaterFactor;
      uniform float uCameraDepth;
      uniform vec3 uBaseColor;
      uniform float uIsRope;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vLocalPos;
      varying vec2 vUv;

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
          p *= 2.05;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 N = normalize(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 toCam = uCameraPos - vWorldPos;
        float dist = length(toCam);
        vec3 V = toCam / max(dist, 0.0001);

        vec3 albedo = uBaseColor;
        float wetness = 0.90;
        if (uIsRope > 0.5) {
          float twist = sin(vLocalPos.x * 55.0 + vLocalPos.z * 55.0 + vLocalPos.y * 28.0) * 0.5 + 0.5;
          float fibers = fbm(vLocalPos.xz * 35.0);
          albedo *= 0.68 + 0.55 * twist * (0.7 + 0.4 * fibers);
          wetness = 0.32;
        } else {
          vec2 gCoord = vec2(vLocalPos.x * 16.0 + vLocalPos.y * 16.0, vLocalPos.z * 3.5);
          float warp = fbm(gCoord * 1.1) * 2.2;
          float rings = sin(gCoord.x * 4.5 + warp * 3.8) * 0.5 + 0.5;
          float fineGrain = noise2(vec2(gCoord.x * 24.0, gCoord.y * 5.0));
          float seam = smoothstep(0.0, 0.14, abs(fract(vLocalPos.y * 8.5) - 0.5));
          float soakDark = mix(0.58, 1.05, smoothstep(0.05, 0.55, vLocalPos.y));
          albedo *= (0.64 + 0.50 * rings) * (0.86 + 0.26 * fineGrain) * (0.58 + 0.42 * seam) * soakDark;
        }

        // Cool North Atlantic storm ambient fill
        float skyAmt = 0.5 + 0.5 * N.y;
        vec3 amb = mix(vec3(0.022, 0.032, 0.044), vec3(0.10, 0.14, 0.19), skyAmt) * (1.0 + uCloudGlow * 1.55);

        vec3 moonDir = normalize(vec3(-0.35, 0.65, -0.68));
        vec3 lDir = normalize(uLightningPos - vWorldPos);

        float diffMoon = max(dot(N, moonDir), 0.0);
        float diffBolt = max(dot(N, lDir), 0.0);

        vec3 Hmoon = normalize(moonDir + V);
        vec3 Hbolt = normalize(lDir + V);
        float fresnel = 0.04 + 0.96 * pow(max(1.0 - max(dot(N, V), 0.0), 0.0001), 5.0);

        float specMoon = pow(max(dot(N, Hmoon), 0.0001), 42.0) * 0.36;
        float specBolt = pow(max(dot(N, Hbolt), 0.0001), 68.0) * (1.55 + 2.4 * uLightningIntensity);
        float rimGlow  = fresnel * (0.24 + 0.95 * uCloudGlow) * skyAmt;

        vec3 col = albedo * (amb + vec3(0.11, 0.16, 0.21) * diffMoon + vec3(0.75, 0.90, 1.18) * diffBolt * (uCloudGlow * 1.0 + uLightningIntensity * 0.8));
        col += vec3(0.42, 0.58, 0.74) * specMoon * wetness;
        col += vec3(0.76, 0.92, 1.22) * specBolt * wetness * (0.35 + 0.65 * fresnel);
        col += vec3(0.18, 0.30, 0.44) * rimGlow * wetness;

        // Underwater caustic shading + rim silhouette against bright surface overhead!
        if (uUnderwaterFactor > 0.01) {
          float uwCaustic = pow(max(fbm(vWorldPos.xz * 1.3 + vec2(uTime * 0.75, -uTime * 0.55)), 0.0001), 1.9);
          vec3 uwLit = albedo * (
            vec3(0.08, 0.22, 0.27) * (0.45 + 0.55 * skyAmt) +
            vec3(0.32, 0.72, 0.88) * uwCaustic * max(N.y, 0.0) * (0.8 + 2.0 * uCloudGlow)
          );
          // Crisp bright backlit cyan rim from Snell's window overhead so floating planks pop!
          float topRim = pow(max(1.0 - max(dot(N, V), 0.0), 0.0001), 2.2) * smoothstep(-0.35, 0.85, N.y);
          uwLit += vec3(0.24, 0.58, 0.72) * topRim * (0.75 + 1.65 * uCloudGlow);

          vec3 absorb = exp(-dist * vec3(0.18, 0.068, 0.046));
          vec3 deepFog = vec3(0.002, 0.014, 0.026) * (1.0 + uCloudGlow * 0.5) * exp(-max(uCameraDepth, 0.0) * 0.055);
          uwLit = uwLit * absorb + deepFog * (1.0 - absorb);

          col = mix(col, uwLit, clamp(uUnderwaterFactor, 0.0, 1.0));
        }

        gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
      }
    `,
    side: THREE.DoubleSide,
  });
}

function boatHalfBeam(z) {
  const u = clamp((z + 1.5) / 3.0, 0.0, 1.0);
  const bowCurve = Math.pow(Math.sin(Math.min(u * 1.38, 1.0) * Math.PI * 0.5), 0.72);
  const sternTaper = 1.0 - 0.30 * Math.pow(Math.max(u - 0.52, 0.0) / 0.48, 1.85);
  return 0.63 * bowCurve * sternTaper;
}

function boatSheerHeight(z) {
  const u = clamp((z + 1.5) / 3.0, 0.0, 1.0);
  const bowRise = 0.17 * Math.pow(1.0 - u, 2.2);
  const sternRise = 0.07 * Math.pow(u, 2.5);
  return 0.52 + bowRise + sternRise;
}

function boatKeelHeight(z) {
  const u = clamp((z + 1.5) / 3.0, 0.0, 1.0);
  const bowLift = 0.12 * Math.pow(Math.max(0.28 - u, 0.0) / 0.28, 2.1);
  const sternLift = 0.06 * Math.pow(Math.max(u - 0.75, 0.0) / 0.25, 2.0);
  return bowLift + sternLift;
}

function buildClinkerHullGeometry() {
  const zSegs = 40;
  const sSegs = 28;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iz = 0; iz <= zSegs; iz++) {
    const fz = iz / zSegs;
    const z = -1.5 + fz * 3.0;
    const hb = boatHalfBeam(z);
    const sheer = boatSheerHeight(z);
    const keel = boatKeelHeight(z);

    for (let is = 0; is <= sSegs; is++) {
      const fs = is / sSegs;
      const side = fs * 2.0 - 1.0;
      const absS = Math.abs(side);

      const clinkerStep = Math.sin(absS * Math.PI * 10.0) * 0.008 * Math.min(hb / 0.25, 1.0);
      const x = Math.sign(side) * hb * Math.pow(absS, 0.74) + Math.sign(side) * clinkerStep;
      const y = keel + (sheer - keel) * Math.pow(absS, 1.72);

      positions.push(x, y, z);
      uvs.push(fs, fz);
    }
  }

  const stride = sSegs + 1;
  for (let iz = 0; iz < zSegs; iz++) {
    for (let is = 0; is < sSegs; is++) {
      const a = iz * stride + is;
      const b = a + 1;
      const c = (iz + 1) * stride + is;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

function buildGunwaleRailGeometry(sideSign) {
  const pts = [];
  for (let i = 0; i <= 32; i++) {
    const z = -1.49 + (i / 32) * 2.98;
    const x = sideSign * (boatHalfBeam(z) + 0.012);
    const y = boatSheerHeight(z) + 0.012;
    pts.push(new THREE.Vector3(x, y, z));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 36, 0.026, 8, false);
}

function buildCurvedRibGeometry(z) {
  const hb = boatHalfBeam(z);
  const sheer = boatSheerHeight(z);
  const keel = boatKeelHeight(z);
  const pts = [];
  for (let i = 0; i <= 18; i++) {
    const side = (i / 18) * 2.0 - 1.0;
    const absS = Math.abs(side);
    const x = Math.sign(side) * (hb * Math.pow(absS, 0.74) - 0.014 * Math.sign(absS || 1));
    const y = keel + 0.02 + (sheer - keel - 0.03) * Math.pow(absS, 1.72);
    pts.push(new THREE.Vector3(x, y, z));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.018, 6, false);
}

export function createWoodenBoat(sharedUniforms) {
  const group = new THREE.Group();

  const hullMat = createWetWoodMaterial(sharedUniforms, 0x623f25, false);
  const trimMat = createWetWoodMaterial(sharedUniforms, 0x3e2514, false);
  const benchMat = createWetWoodMaterial(sharedUniforms, 0x744d30, false);
  const oarMat = createWetWoodMaterial(sharedUniforms, 0x825b39, false);
  const ropeMat = createWetWoodMaterial(sharedUniforms, 0x8f7a56, true);
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x262a30,
    roughness: 0.45,
    metalness: 0.85,
  });

  group.add(new THREE.Mesh(buildClinkerHullGeometry(), hullMat));

  const transomShape = new THREE.Shape();
  const zS = 1.49;
  const hbS = boatHalfBeam(zS);
  const shS = boatSheerHeight(zS);
  const klS = boatKeelHeight(zS);
  transomShape.moveTo(-hbS, shS);
  for (let i = 0; i <= 14; i++) {
    const s = -1 + (i / 14) * 2;
    const a = Math.abs(s);
    transomShape.lineTo(Math.sign(s) * hbS * Math.pow(a, 0.74), klS + (shS - klS) * Math.pow(a, 1.72));
  }
  transomShape.closePath();
  const transomMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(transomShape, { depth: 0.035, bevelEnabled: false }),
    trimMat
  );
  transomMesh.position.z = 1.465;
  group.add(transomMesh);

  group.add(new THREE.Mesh(buildGunwaleRailGeometry(-1), trimMat));
  group.add(new THREE.Mesh(buildGunwaleRailGeometry(1), trimMat));

  const stemCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.10, -1.20),
    new THREE.Vector3(0, 0.34, -1.42),
    new THREE.Vector3(0, 0.73, -1.52),
  ]);
  group.add(new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 14, 0.036, 8, false), trimMat));

  const hookShape = new THREE.Shape();
  hookShape.moveTo(0, -1.48);
  hookShape.lineTo(-0.27, -1.04);
  hookShape.lineTo(0.27, -1.04);
  hookShape.closePath();
  const hookGeom = new THREE.ExtrudeGeometry(hookShape, { depth: 0.032, bevelEnabled: false });
  hookGeom.rotateX(Math.PI / 2);
  const hookMesh = new THREE.Mesh(hookGeom, trimMat);
  hookMesh.position.y = 0.635;
  group.add(hookMesh);

  const bowRing = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.008, 8, 16), ironMat);
  bowRing.position.set(0, 0.65, -1.25);
  bowRing.rotation.x = Math.PI * 0.42;
  group.add(bowRing);

  const ribZs = [-1.08, -0.78, -0.48, -0.18, 0.12, 0.42, 0.72, 1.02, 1.28];
  for (const rz of ribZs) {
    group.add(new THREE.Mesh(buildCurvedRibGeometry(rz), trimMat));
  }

  for (let i = -2; i <= 2; i++) {
    const slatLen = i === 0 ? 2.15 : Math.abs(i) === 1 ? 1.85 : 1.35;
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.02, slatLen), benchMat);
    slat.position.set(i * 0.105, 0.085, 0.05);
    group.add(slat);
  }

  const fwdWidth = boatHalfBeam(-0.42) * 1.92;
  const fwdThwart = new THREE.Mesh(new THREE.BoxGeometry(fwdWidth, 0.034, 0.24), benchMat);
  fwdThwart.position.set(0, 0.345, -0.42);
  group.add(fwdThwart);

  const aftWidth = boatHalfBeam(0.55) * 1.90;
  const aftThwart = new THREE.Mesh(new THREE.BoxGeometry(aftWidth, 0.034, 0.26), benchMat);
  aftThwart.position.set(0, 0.35, 0.55);
  group.add(aftThwart);

  const ropeGroup = new THREE.Group();
  for (let r = 0; r < 4; r++) {
    const rad = 0.095 + r * 0.024;
    const coil = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.013, 8, 22), ropeMat);
    coil.rotation.x = Math.PI / 2 + (r % 2 === 0 ? 0.08 : -0.06);
    coil.position.y = r * 0.012;
    ropeGroup.add(coil);
  }
  ropeGroup.position.set(0.14, 0.15, -0.92);
  group.add(ropeGroup);

  const oarGroup = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 1.72, 10), oarMat);
  shaft.rotation.x = Math.PI / 2;
  oarGroup.add(shaft);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.018, 0.52), oarMat);
  blade.position.set(0, 0, -1.04);
  blade.rotation.z = 0.24;
  oarGroup.add(blade);
  oarGroup.position.set(-0.36, 0.39, -0.10);
  oarGroup.rotation.y = -0.14;
  oarGroup.rotation.x = 0.06;
  group.add(oarGroup);

  for (const side of [-1, 1]) {
    const lock = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.008, 8, 14, Math.PI * 1.2), ironMat);
    lock.position.set(side * (boatHalfBeam(0.05) + 0.012), boatSheerHeight(0.05) + 0.05, 0.05);
    lock.rotation.z = Math.PI * 0.9;
    lock.rotation.y = Math.PI * 0.5;
    group.add(lock);
  }

  // Shallow dark sloshing bilge water inside hull bottom
  const bilgeMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedUniforms.uTime,
      uCloudGlow: sharedUniforms.uCloudGlow,
    },
    transparent: true,
    vertexShader: /* glsl */ `
      uniform float uTime;
      void main() {
        vec3 p = position;
        p.y += sin(p.x * 9.0 + uTime * 5.2) * 0.010 + cos(p.z * 5.5 - uTime * 4.1) * 0.010;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uCloudGlow;
      void main() {
        vec3 col = vec3(0.009, 0.022, 0.032) + vec3(0.08, 0.13, 0.19) * uCloudGlow;
        gl_FragColor = vec4(col, 0.80);
      }
    `,
  });
  const bilgeMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 1.72, 10, 18), bilgeMat);
  bilgeMesh.rotation.x = -Math.PI / 2;
  bilgeMesh.position.set(0, 0.125, 0.04);
  group.add(bilgeMesh);

  return { group, bilgeMesh };
}

// =============================================================================
// SHATTERED WOODEN BOAT DEBRIS (Hero floating wooden planks, broken hull section,
// snapped oar, ribs rising steadily upward past the sinking camera!)
// =============================================================================
function seededRandom(seed) {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

export function createBoatDebris(sharedUniforms) {
  const group = new THREE.Group();
  const plankMat1 = createWetWoodMaterial(sharedUniforms, 0x6b4528, false);
  const plankMat2 = createWetWoodMaterial(sharedUniforms, 0x4b2e19, false);
  const oarMat = createWetWoodMaterial(sharedUniforms, 0x86603c, false);

  const pieces = [];
  const count = 34;

  for (let i = 0; i < count; i++) {
    let mesh;
    const r0 = seededRandom(i * 7 + 1);
    const r1 = seededRandom(i * 7 + 2);
    const r2 = seededRandom(i * 7 + 3);
    const r3 = seededRandom(i * 7 + 4);
    const r4 = seededRandom(i * 7 + 5);
    const r5 = seededRandom(i * 7 + 6);

    if (i === 0) {
      // Hero snapped wooden oar floating slowly upward in foreground-midground!
      const oarFrag = new THREE.Group();
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 1.35, 8), oarMat);
      s.rotation.x = Math.PI / 2;
      oarFrag.add(s);
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.022, 0.58), oarMat);
      b.position.z = -0.82;
      oarFrag.add(b);
      mesh = oarFrag;
    } else if (i === 1 || i === 2) {
      // Hero fractured clinker hull section (3 planks still held together by a snapped curved rib!)
      const chunk = new THREE.Group();
      for (let k = -1; k <= 1; k++) {
        const pl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.026, 1.15 + k * 0.14), plankMat1);
        pl.position.set(k * 0.145, k * 0.02, k * 0.06);
        pl.rotation.z = k * 0.16;
        chunk.add(pl);
      }
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.042, 0.055), plankMat2);
      rib.position.set(0, 0.03, 0.12);
      chunk.add(rib);
      mesh = chunk;
    } else if (i < 9) {
      // Curved broken oak ribs
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.42, 0.18, 0),
        new THREE.Vector3(0.0, 0.0, 0.02),
        new THREE.Vector3(0.38, 0.22, -0.02),
      ]);
      mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.026, 6, false), plankMat2);
    } else {
      // Varied splintered hull planks & seat boards (wider, more legible silhouettes!)
      const len = 0.55 + r0 * 1.15;
      const wid = 0.11 + r1 * 0.18;
      const thk = 0.022 + r2 * 0.022;
      const geom = new THREE.BoxGeometry(wid, thk, len, 2, 1, 4);
      const posAttr = geom.attributes.position;
      for (let v = 0; v < posAttr.count; v++) {
        const vz = posAttr.getZ(v);
        if (Math.abs(vz) > len * 0.34) {
          const jag = (seededRandom(i * 31 + v * 13) - 0.5) * 0.12;
          posAttr.setZ(v, vz + jag);
          posAttr.setX(v, posAttr.getX(v) * (0.58 + 0.42 * seededRandom(i * 19 + v)));
        }
      }
      geom.computeVertexNormals();
      mesh = new THREE.Mesh(geom, i % 2 === 0 ? plankMat1 : plankMat2);
    }

    // Frame hero pieces right inside the upward-looking underwater view cone!
    const isHero = i < 12;
    const angle = (i / count) * Math.PI * 2.0 + (r0 - 0.5) * 0.7;
    const rad = isHero ? 0.65 + r1 * 2.4 : 2.1 + r1 * 5.2;

    pieces.push({
      mesh,
      // Camera looks steeply UP & slightly forward (-Z) underwater -> center cone around z = -2.2..-5.5!
      offsetX: Math.cos(angle) * rad * (isHero ? 0.95 : 1.15),
      offsetZ: (isHero ? -2.2 : -3.4) + Math.sin(angle) * rad * 0.75,
      // Stagger initial depths so debris streams continuously upward past camera from t=14.2s to t=20s!
      startRelDepth: isHero ? 1.8 + r3 * 6.5 : 1.2 + r3 * 9.0,
      buoyancySpeed: 0.75 + r4 * 0.85,
      driftX: (r5 - 0.5) * 0.42,
      driftZ: (r0 - 0.5) * 0.36,
      rotInit: [r1 * 6.28, r2 * 6.28, r3 * 6.28],
      rotVel: [(r4 - 0.5) * 1.05, (r5 - 0.5) * 0.90, (r0 - 0.5) * 0.95],
      wobblePhase: r3 * 6.28,
    });

    group.add(mesh);
  }

  group.visible = false;

  // Anchor debris relative to camera XZ & surfaceY so fragments genuinely float upward
  // right through the viewer's field of view as the viewer sinks deeper!
  function update(t, impactTime, camPos, surfaceY) {
    const dt = t - impactTime;
    if (dt < 0.0) {
      group.visible = false;
      return;
    }
    group.visible = true;

    // Brief violent downward blast from breaking lip (0..0.6s), then steady buoyant rise toward surface!
    // Anchor initial fragments right in front of the submerged camera (t=13.7..15.0s) so splintered
    // planks immediately tumble past your eyes and then float upward toward the glowing surface!
    const blastDown = -1.6 * (1.0 - Math.exp(-dt * 3.5)) * Math.exp(-dt * 1.15);

    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      // Start near camera depth immediately after crash, then buoyantly ascend above camera toward surfaceY!
      const ascent = p.buoyancySpeed * Math.max(dt - 0.12, 0.0);
      const baseDepth = p.startRelDepth * (0.45 + 0.55 * smoothstep(0.0, 2.2, dt));
      const rawY = surfaceY - baseDepth + blastDown + ascent;
      const capY = surfaceY - 0.35 - (i % 6) * 0.22;
      const y = Math.min(rawY, capY);

      const wobbleX = Math.sin(dt * 1.45 + p.wobblePhase) * 0.38;
      const wobbleZ = Math.cos(dt * 1.18 + p.wobblePhase * 1.3) * 0.32;

      p.mesh.position.set(
        camPos.x + p.offsetX + p.driftX * dt + wobbleX,
        y,
        camPos.z + p.offsetZ + p.driftZ * dt + wobbleZ
      );

      const damp = 1.0 - 0.35 * smoothstep(0.0, 5.5, dt);
      p.mesh.rotation.set(
        p.rotInit[0] + p.rotVel[0] * dt * damp,
        p.rotInit[1] + p.rotVel[1] * dt * damp,
        p.rotInit[2] + p.rotVel[2] * dt * damp
      );
    }
  }

  return { group, update };
}
