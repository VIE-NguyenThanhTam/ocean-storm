// Custom GLSL North Atlantic Storm Ocean & 31-Meter Curling Rogue Wave Shader
// - Exact Gerstner + 31m curling rogue wave vertex displacement
// - Hull interior dry cutout via uBoatInvMatrix (zero water clipping inside 3m wooden boat!)
// - Multi-scale chaotic wind-whipped micro-normals (no tiled bullseyes!)
// - Dark menacing North Atlantic palette with subtle backlit cold jade translucency on upper lip
// - Authentic underwater Snell's window + Total Internal Reflection underside (strictly when submerged!)

export const oceanVertexShader = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uRogueZ;
  uniform float uRogueHeight;
  uniform float uTroughDepth;
  uniform float uBreakAmount;
  uniform float uFrontWidth;
  uniform float uBackWidth;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vFoamMask;
  varying float vCrestFactor;
  varying float vWallFactor;
  varying float vU;
  varying vec2 vOrigXZ;

  float smoothstepLocal(float e0, float e1, float x) {
    float t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
  }

  float getCrestBend(float x, float t) {
    return sin(x * 0.017 + 0.35 + t * 0.08) * 4.8
         + cos(x * 0.041 - 0.7 - t * 0.12) * 2.1
         + sin(x * 0.085 + 1.4) * 0.85;
  }

  struct WaveEval {
    vec3 pos;
    float foam;
    float crest;
    float wall;
    float u;
  };

  WaveEval evalWave(float x0, float z0, float t) {
    float dx = 0.0;
    float dy = 0.0;
    float dz = 0.0;
    float jacobianCompress = 0.0;

    float bend = getCrestBend(x0, t);
    float u = z0 - (uRogueZ + bend);

    float wallZone = exp(-pow((u - 5.0) / 22.0, 2.0));
    float gerstnerAtten = 1.0 - 0.34 * wallZone;

    vec4 waves[6];
    waves[0] = vec4( 0.14, 0.99, 0.20, 48.0);
    waves[1] = vec4(-0.28, 0.96, 0.18, 31.0);
    waves[2] = vec4( 0.44, 0.90, 0.16, 19.5);
    waves[3] = vec4(-0.55, 0.83, 0.15, 12.8);
    waves[4] = vec4( 0.72, 0.69, 0.14,  7.6);
    waves[5] = vec4(-0.18, 0.98, 0.13,  4.9);

    float spds[6];
    spds[0] = 1.08; spds[1] = 1.12; spds[2] = 1.15;
    spds[3] = 1.22; spds[4] = 1.28; spds[5] = 1.35;

    float phs[6];
    phs[0] = 2.55; phs[1] = 0.45; phs[2] = 3.8;
    phs[3] = 1.1;  phs[4] = 2.4;  phs[5] = 4.7;

    for (int i = 0; i < 6; i++) {
      vec2 dir = waves[i].xy;
      float steep = waves[i].z;
      float wl = waves[i].w;
      float k = 6.28318530718 / wl;
      float c = sqrt(9.81 / k) * spds[i];
      float phase = k * (dir.x * x0 + dir.y * z0 - c * t) + phs[i];
      float a = (steep / k) * gerstnerAtten;
      float cosP = cos(phase);
      float sinP = sin(phase);
      dx += dir.x * a * cosP;
      dz += dir.y * a * cosP;
      dy += a * sinP;
      jacobianCompress += steep * sinP;
    }

    // --- 31-Meter Rogue Wave Profile ---
    float latEnv = exp(-pow(abs(x0) / 320.0, 4.0));
    float localH = uRogueHeight * latEnv * (
      1.0 + 0.055 * sin(x0 * 0.055 + t * 0.4) + 0.03 * cos(x0 * 0.13 - t * 0.6)
    );

    float rogueY = 0.0;
    float rogueZ = 0.0;

    if (u >= 0.0) {
      float s = max(u / uFrontWidth, 0.0001);
      rogueY += localH * exp(-pow(s, 1.58));

      float troughCenter = uFrontWidth * 2.25;
      float troughSigma  = uFrontWidth * 1.15;
      float dt = (u - troughCenter) / troughSigma;
      rogueY -= uTroughDepth * latEnv * exp(-dt * dt);
    } else {
      float s = max(-u / uBackWidth, 0.0001);
      rogueY += localH * exp(-pow(s, 1.38));
    }

    // Forward steepening & overhanging curling barrel lip near the top of the crest!
    float crestBand = exp(-pow((u - 1.2) / 7.8, 2.0));
    float lipBand   = exp(-pow((u - 0.4) / 3.4, 2.0));

    rogueZ += (6.2 + 9.4 * uBreakAmount) * crestBand * latEnv;
    float plunge = smoothstepLocal(0.45, 1.0, uBreakAmount);
    rogueZ += 5.2 * plunge * lipBand * latEnv;
    rogueY -= 5.8 * plunge * lipBand * smoothstepLocal(0.62, 1.0, uBreakAmount) * latEnv;

    // Dramatic vertical ribs & cross-swells sucked up the 31m wall
    float faceMask = exp(-pow((u - 11.0) / 12.0, 2.0)) * latEnv;
    float ribs = (
      sin(x0 * 0.31 + u * 0.09 + t * 1.4) * 0.55 +
      cos(x0 * 0.67 - u * 0.14 - t * 2.1) * 0.28
    ) * faceMask;

    // Foam masks: boiling breaking lip + upper crest roll + Gerstner whitecaps + post-break churn
    float crestFoam = smoothstepLocal(0.14, 0.80, lipBand * (0.55 + 1.05 * uBreakAmount)) * latEnv;
    float upperFoam = smoothstepLocal(0.42, 0.92, crestBand) * (0.40 + 0.72 * uBreakAmount) * latEnv;
    float whitecap  = smoothstepLocal(0.42, 0.90, jacobianCompress);
    float wakeZone  = smoothstepLocal(13.2, 14.5, t) * exp(-pow((u + 8.0) / 28.0, 2.0)) * latEnv;

    WaveEval res;
    res.pos = vec3(x0 + dx, dy + rogueY + ribs, z0 + dz + rogueZ);
    res.foam = clamp(crestFoam * 1.2 + upperFoam * 0.72 + whitecap * 0.42 + wakeZone * 0.75, 0.0, 1.0);
    res.crest = clamp(rogueY / max(uRogueHeight, 1.0), 0.0, 1.0);
    res.wall = faceMask;
    res.u = u;
    return res;
  }

  void main() {
    float x0 = position.x;
    float z0 = position.z;

    WaveEval c = evalWave(x0, z0, uTime);

    float eps = mix(0.32, 1.6, clamp(length(vec2(x0, z0)) / 260.0, 0.0, 1.0));
    WaveEval px = evalWave(x0 + eps, z0, uTime);
    WaveEval mx = evalWave(x0 - eps, z0, uTime);
    WaveEval pz = evalWave(x0, z0 + eps, uTime);
    WaveEval mz = evalWave(x0, z0 - eps, uTime);

    vec3 dX = px.pos - mx.pos;
    vec3 dZ = pz.pos - mz.pos;
    vec3 n = normalize(cross(dZ, dX));

    vWorldPos = c.pos;
    vNormal = n;
    vFoamMask = c.foam;
    vCrestFactor = c.crest;
    vWallFactor = c.wall;
    vU = c.u;
    vOrigXZ = vec2(x0, z0);

    gl_Position = projectionMatrix * viewMatrix * vec4(c.pos, 1.0);
  }
`;

export const oceanFragmentShader = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform vec3 uCameraPos;
  uniform float uLightningIntensity;
  uniform float uCloudGlow;
  uniform vec3 uLightningPos;
  uniform float uUnderwaterFactor;
  uniform float uCameraDepth;
  uniform float uBreakAmount;
  uniform mat4 uBoatInvMatrix;
  uniform float uBoatIntact;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vFoamMask;
  varying float vCrestFactor;
  varying float vWallFactor;
  varying float vU;
  varying vec2 vOrigXZ;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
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
    float v = 0.0;
    float a = 0.5;
    mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * noise2(p);
      p = m * p * 2.03 + vec2(13.1, 7.7);
      a *= 0.5;
    }
    return v;
  }

  // Exact parametric half-beam matching boat.js so ocean never pokes inside dry hull!
  float boatHalfBeamLocal(float z) {
    float u = clamp((z + 1.5) / 3.0, 0.0, 1.0);
    float bowCurve = pow(max(sin(min(u * 1.38, 1.0) * 1.5707963), 0.0001), 0.72);
    float sternTaper = 1.0 - 0.30 * pow(max((u - 0.52) / 0.48, 0.0001), 1.85);
    return 0.625 * bowCurve * sternTaper;
  }

  // Multi-scale chaotic wind-whipped North Atlantic ocean micro-surface (zero tiled rings!)
  float microWaveHeight(vec2 p, float t, float distFade) {
    float h = 0.0;
    // Short-crested chaotic directional storm chop (wavelengths 1.2m - 4m)
    vec2 pRot1 = mat2(0.86, 0.51, -0.51, 0.86) * p;
    vec2 pRot2 = mat2(0.42, -0.91, 0.91, 0.42) * p;
    h += sin(pRot1.x * 0.95 + pRot1.y * 1.65 - t * 3.8 + noise2(p * 0.25) * 2.4) * 0.20;
    h += sin(pRot2.x * 1.45 - pRot2.y * 2.05 - t * 4.9 + noise2(p * 0.45) * 2.0) * 0.14;

    // Multi-octave wind-driven capillary wavelets & rough stormy ocean skin
    vec2 uv1 = p * 0.34 + vec2(t * 0.42, -t * 1.25);
    vec2 uv2 = p * 0.96 + vec2(-t * 0.78, -t * 2.10);
    vec2 uv3 = p * 2.45 + vec2(t * 1.35, -t * 3.20);
    vec2 uv4 = p * 5.80 + vec2(-t * 2.10, -t * 4.60);

    h += (noise2(uv1) - 0.5) * 0.38;
    h += (noise2(uv2) - 0.5) * 0.20 * distFade;
    h += (noise2(uv3) - 0.5) * 0.085 * distFade;
    h += (noise2(uv4) - 0.5) * 0.032 * distFade * distFade;
    return h;
  }

  // Analytical storm sky & lightning reflection model coupled to skyShader.js
  vec3 evalStormSkyReflection(vec3 R) {
    float elev = max(R.y, 0.0001);
    vec3 hor = vec3(0.022, 0.036, 0.052);
    vec3 zen = vec3(0.005, 0.010, 0.020);
    vec3 col = mix(hor, zen, pow(elev, 0.52));

    // Faint storm moon silver sheen
    vec3 moonDir = normalize(vec3(-0.35, 0.44, -0.82));
    float mCos = max(dot(R, moonDir), 0.0001);
    col += vec3(0.055, 0.082, 0.115) * pow(mCos, 9.0);

    // Volumetric cloud luminance variation reflected across dark swells
    vec2 cloudUV = R.xz / (elev + 0.18) * 0.68 + vec2(uTime * 0.055, uTime * 0.11);
    float cTex = fbm2(cloudUV);
    col *= 0.55 + 0.85 * cTex;

    // Electric blue-white lightning reflection sweeping across the entire North Atlantic!
    vec3 lDir = normalize(uLightningPos - vWorldPos);
    float lCos = max(dot(R, lDir), 0.0001);
    float lGlow = pow(lCos, 5.0) * 1.35 + pow(lCos, 38.0) * 4.8 + 0.22;
    vec3 lTint = vec3(0.66, 0.85, 1.15);
    col += lTint * uCloudGlow * lGlow * (0.55 + 0.65 * cTex);
    col += vec3(0.92, 0.98, 1.30) * uLightningIntensity * pow(lCos, 85.0) * 8.5;
    return col;
  }

  void main() {
    // Prevent ocean geometry from clipping inside the dry interior of the 3m wooden boat!
    if (uBoatIntact > 0.5 && uUnderwaterFactor < 0.2) {
      vec3 bp = (uBoatInvMatrix * vec4(vWorldPos, 1.0)).xyz;
      if (bp.z > -1.49 && bp.z < 1.49 && bp.y > -0.18 && bp.y < 0.58) {
        float hb = boatHalfBeamLocal(bp.z);
        if (abs(bp.x) < hb * 0.96) {
          discard;
        }
      }
    }

    vec3 toCam = uCameraPos - vWorldPos;
    float dist = length(toCam);
    vec3 V = toCam / max(dist, 0.0001);

    vec3 baseN = normalize(vNormal);
    if (!gl_FrontFacing) baseN = -baseN;

    float distFade = clamp(1.0 - dist / 150.0, 0.10, 1.0);
    // Flowing surface coordinates so the near-vertical 31m wave wall stays ultra-detailed!
    vec2 surfCoord = vec2(vOrigXZ.x, vOrigXZ.y - vWorldPos.y * 0.65);
    float eps = 0.085;
    float h0 = microWaveHeight(surfCoord, uTime, distFade);
    float hx = microWaveHeight(surfCoord + vec2(eps, 0.0), uTime, distFade);
    float hz = microWaveHeight(surfCoord + vec2(0.0, eps), uTime, distFade);

    vec3 upRef = abs(baseN.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 T = normalize(cross(upRef, baseN));
    vec3 B = normalize(cross(baseN, T));

    float bumpStrength = mix(0.50, 0.98, distFade);
    vec3 N = normalize(baseN + (T * (h0 - hx) + B * (h0 - hz)) * (bumpStrength / eps) * 0.44);

    // =========================================================================
    // BRANCH A: STRICTLY UNDERWATER VIEW OF OCEAN UNDERSIDE (Snell's Window + TIR!)
    // Guarded by uUnderwaterFactor > 0.35 so overhanging curling lips above water
    // NEVER accidentally render as bright cyan underwater backfaces!
    // =========================================================================
    if (uUnderwaterFactor > 0.35) {
      vec3 Ndown = baseN.y > 0.0 ? -N : N;
      float cosTheta = clamp(dot(Ndown, V), 0.0, 1.0);

      // Smooth continuous underwater Snell's window refraction (ZERO binary TIR step contours!)
      float snellWindow = smoothstep(0.28, 0.88, cosTheta);
      vec3 refractedDir = normalize(vec3(
        -V.x * 0.72 + Ndown.x * 0.42,
        abs(-V.y) * 0.85 + 0.30,
        -V.z * 0.72 + Ndown.z * 0.42
      ));

      vec3 aboveSky = evalStormSkyReflection(refractedDir);
      vec3 transmitted = (vec3(0.022, 0.088, 0.130) + aboveSky * vec3(0.34, 0.68, 0.86))
                       * (1.05 + uCloudGlow * 1.85 + uLightningIntensity * 0.95);

      // Total Internal Reflection (TIR): pitch dark abyssal cold navy-teal around edges
      vec3 tirCol = vec3(0.003, 0.015, 0.028) + vec3(0.014, 0.052, 0.078) * pow(max(1.0 - cosTheta, 0.0001), 1.6);
      tirCol += vec3(0.024, 0.084, 0.125) * uCloudGlow * 0.55;

      // Silky animated silver-cyan caustic waves shimmering across underside of storm ocean
      float c1 = fbm2(vWorldPos.xz * 0.24 + vec2(uTime * 0.42, -uTime * 0.72));
      float c2 = fbm2(vWorldPos.xz * 0.68 - vec2(uTime * 0.36, uTime * 0.58));
      float rippleCaustic = pow(max(c1 * 0.56 + c2 * 0.52, 0.0001), 2.2);

      vec3 col = mix(tirCol, transmitted, snellWindow);
      col += vec3(0.080, 0.24, 0.32) * rippleCaustic * (0.45 + uCloudGlow * 1.65) * (0.35 + 0.65 * snellWindow);

      // Soft cloudy aerated whitewater patches clinging smoothly to the turbulent broken surface
      float fCloud1 = fbm2(vWorldPos.xz * 0.30 - vec2(0.0, uTime * 0.75));
      float fCloud2 = fbm2(vWorldPos.xz * 0.95 + vec2(uTime * 0.32, -uTime * 1.05));
      float underFoam = smoothstep(0.28, 0.88, vFoamMask * 0.52 + fCloud1 * 0.55 + fCloud2 * 0.30);
      underFoam = underFoam * underFoam;
      vec3 foamLight = vec3(0.055, 0.15, 0.21) + vec3(0.30, 0.58, 0.74) * (uCloudGlow * 0.95 + uLightningIntensity * 0.55);
      col = mix(col, foamLight, underFoam * 0.48);

      // Exponential deep-sea Beer-Lambert absorption
      vec3 absorb = exp(-dist * vec3(0.19, 0.072, 0.050));
      vec3 deepFog = vec3(0.002, 0.011, 0.022) * (1.0 + uCloudGlow * 0.48) * exp(-max(uCameraDepth, 0.0) * 0.056);
      col = col * absorb + deepFog * (1.0 - absorb);

      gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
      return;
    }

    // =========================================================================
    // BRANCH B: ABOVE-SURFACE DARK NORTH ATLANTIC STORM OCEAN
    // =========================================================================
    float NdotV = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = 0.02 + 0.98 * pow(max(1.0 - NdotV, 0.0001), 5.0);
    fresnel = clamp(fresnel * 1.06, 0.02, 0.95);

    // Cold, deep, terrifying North Atlantic black-petrol seawater (NOT tropical turquoise!)
    vec3 deepWater   = vec3(0.003, 0.010, 0.017);
    vec3 upperSteel  = vec3(0.007, 0.024, 0.032);
    vec3 waterBody   = mix(deepWater, upperSteel, vCrestFactor * 0.65);

    // Subtle, photorealistic dark cold-jade subsurface scattering ONLY in the thinnest upper crest!
    vec3 lightDir = normalize(uLightningPos - vWorldPos);
    vec3 stormBackDir = normalize(vec3(-0.15, 0.52, -0.84));
    float sssBack = pow(clamp(dot(V, -lightDir + N * 0.42), 0.0001, 1.0), 3.2);
    float sssAmb  = pow(clamp(dot(V, -stormBackDir + N * 0.45), 0.0001, 1.0), 2.5);
    float thinness = smoothstep(0.62, 0.97, vCrestFactor) * (1.0 - vFoamMask * 0.72);

    vec3 sssCol = vec3(0.010, 0.068, 0.072) * thinness * (
      0.22 + 0.42 * sssAmb + (0.95 + 1.95 * sssBack) * uCloudGlow
    );

    // Smoothly soft-clamped Sky & Lightning reflection (zero hard horizon reflection creases!)
    vec3 R = reflect(-V, N);
    R.y = max(R.y, 0.0) + 0.045 * exp(-max(R.y, 0.0) * 10.0);
    R = normalize(R);
    vec3 reflCol = evalStormSkyReflection(R);

    // Direct specular glints across millions of stormy micro-facets
    float NdotL = max(dot(N, lightDir), 0.0);
    vec3 H = normalize(lightDir + V);
    float specWide  = pow(max(dot(N, H), 0.0001), 40.0);
    float specSharp = pow(max(dot(N, H), 0.0001), 260.0);

    vec3 lightningLight = vec3(0.72, 0.88, 1.18) * (uCloudGlow * 0.68 + uLightningIntensity * 1.25);
    vec3 directSpec = lightningLight * (specWide * 0.42 + specSharp * 4.2);

    vec3 waterCol = mix(waterBody + sssCol, reflCol, fresnel) + directSpec;

    // Subtle stormy skylight bounce
    float skyFill = 0.5 + 0.5 * N.y;
    waterCol += vec3(0.008, 0.015, 0.022) * skyFill * (1.0 + uCloudGlow * 1.25);
    waterCol += vec3(0.022, 0.042, 0.060) * NdotL * uCloudGlow * 0.48;

    // Deep crushing shadow under the overhanging wave wall & inside the deep trough!
    float troughShadow = smoothstep(-5.5, 4.5, vWorldPos.y);
    float wallShadow = 1.0 - 0.42 * vWallFactor * (1.0 - vCrestFactor);
    float overhangShadow = (!gl_FrontFacing) ? 0.48 : 1.0;
    waterCol *= mix(0.52, 1.0, troughShadow) * wallShadow * overhangShadow;

    // --- HIGH-RESOLUTION LACY NORTH ATLANTIC SEA FOAM (Crisp even 4m from lens!) ---
    vec2 foamUV1 = vec2(vOrigXZ.x * 0.34, (vOrigXZ.y - vWorldPos.y * 0.78) * 0.34) + vec2(0.0, -uTime * 0.40);
    vec2 foamUV2 = vec2(vOrigXZ.x * 1.35, (vOrigXZ.y - vWorldPos.y * 1.05) * 1.35) - vec2(uTime * 0.25, uTime * 0.85);
    vec2 foamUV3 = vec2(vOrigXZ.x * 3.60, (vOrigXZ.y - vWorldPos.y * 1.40) * 3.60) + vec2(uTime * 0.50, -uTime * 1.45);
    float fNoise1 = fbm2(foamUV1);
    float fNoise2 = fbm2(foamUV2);
    float fNoise3 = noise2(foamUV3);
    float lacyDetail = fNoise1 * 0.48 + fNoise2 * 0.36 + fNoise3 * 0.26;
    float lacyFoam = smoothstep(0.24, 0.72, vFoamMask * 1.15 + (lacyDetail - 0.52));

    // Fine lacy vertical foam veins & torn lace tendrils sucked up the colossal 31m wall!
    vec2 streakUV = vec2(vOrigXZ.x * 0.68 + sin(vWorldPos.y * 0.18) * 0.65, (vOrigXZ.y - vWorldPos.y * 1.25) * 0.11 + uTime * 0.08);
    float streaks = fbm2(streakUV);
    float fineWeb = fbm2(vec2(vOrigXZ.x * 2.40, (vOrigXZ.y - vWorldPos.y * 1.50) * 0.45));
    float wallStreaks = smoothstep(0.54, 0.82, streaks * 0.65 + fineWeb * 0.42 + fNoise3 * 0.14)
                      * (0.28 + 0.72 * vWallFactor)
                      * smoothstep(0.10, 0.78, vCrestFactor);

    // Open-ocean gale windrows across dark swells
    float openWindrows = smoothstep(0.66, 0.86, fbm2(vec2(vOrigXZ.x * 0.34, vOrigXZ.y * 0.075 - uTime * 0.08)) * 0.78 + fNoise2 * 0.30) * 0.38;

    float totalFoam = clamp(max(lacyFoam, max(wallStreaks * 0.88, openWindrows)), 0.0, 1.0);

    float foamBump = fNoise2 * 0.62 + fNoise1 * 0.38;
    vec3 foamShadow = vec3(0.045, 0.072, 0.095);
    vec3 foamLit    = vec3(0.24, 0.31, 0.37) + vec3(0.68, 0.82, 1.05) * (uCloudGlow * (0.80 + 0.55 * NdotL) + uLightningIntensity * 0.35);
    vec3 foamCol    = mix(foamShadow, foamLit, clamp(0.32 + 0.46 * skyFill + 0.36 * foamBump, 0.0, 1.0));

    vec3 col = mix(waterCol, foamCol, totalFoam);

    // Heavier dark North Atlantic night rain-haze before the reveal flash so distant monster hides until lightning!
    float preRevealDark = 1.0 - smoothstep(2.9, 3.3, uTime);
    float fogDensity = mix(0.0052, 0.0115, preRevealDark);
    float fogFactor = clamp(1.0 - exp(-pow(max(dist * fogDensity, 0.0001), 1.32)), 0.0, 0.97);

    float lFogCos = max(dot(-V, normalize(uLightningPos)), 0.0001);
    vec3 fogCol = vec3(0.015, 0.025, 0.038)
                + vec3(0.20, 0.30, 0.45) * uCloudGlow * (0.28 + 0.72 * pow(lFogCos, 3.0));
    col = mix(col, fogCol, fogFactor);

    gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  }
`;
