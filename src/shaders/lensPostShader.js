// Custom GLSL Fullscreen Cinematographic Camera Lens, Transparent Refractive Water Droplets,
// Dynamic Surface-to-Underwater Meniscus Transition, Optical Halation & ACES Filmic Grading.

export const lensPostVertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const lensPostFragmentShader = /* glsl */ `
  precision highp float;

  uniform sampler2D tDiffuse;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uCloudGlow;
  uniform float uLightningIntensity;
  uniform float uUnderwaterFactor;
  uniform float uWaterlineY;
  uniform float uImpactTurbulence;
  uniform float uCameraDepth;
  uniform float uSprayIntensity;

  varying vec2 vUv;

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

  float fbm2(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise2(p);
      p *= 2.05;
      a *= 0.5;
    }
    return v;
  }

  // Realistic TRANSPARENT refractive glass water droplets (zero opaque white dots!):
  // Returns vec4(refrOffsetX, refrOffsetY, thinRimSpec, subtleDarkEdge)
  vec4 glassDropletLayer(vec2 uv, float t, float scale, float speed, float seedShift, float edgeBias) {
    vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
    vec2 st = uv * aspect * scale;
    st.x += st.y * 0.12;
    st.y += t * speed;

    vec2 id = floor(st);
    vec2 gv = fract(st) - 0.5;

    float n = hash21(id + seedShift);
    // Sparse natural raindrops mostly around outer camera lens, keeping center crisp!
    float radialKeep = mix(0.92, 0.76, edgeBias);
    float present = step(radialKeep, n);
    if (present < 0.5) return vec4(0.0);

    float phase = t * (0.55 + n * 1.1) + n * 6.2831;
    float xShift = (hash21(id + seedShift + 19.3) - 0.5) * 0.50 + sin(phase * 1.1) * 0.04;
    float yShift = sin(phase) * 0.22 - 0.05;

    vec2 dPos = gv - vec2(xShift, yShift);
    vec2 dropUv = vec2(dPos.x * 1.14, dPos.y * 0.86);
    float r = length(dropUv);
    float rad = 0.062 + 0.055 * hash21(id + seedShift + 41.7);

    float inside = smoothstep(rad, rad * 0.65, r);
    vec2 normal2D = dropUv / max(rad, 0.001);
    vec2 refr = -normal2D * inside * 0.018;

    float rimCurve = smoothstep(rad * 0.58, rad * 0.90, r) * smoothstep(rad * 1.03, rad * 0.88, r);
    float topCrescent = smoothstep(0.22, 0.88, dot(normalize(normal2D + vec2(0.0001)), normalize(vec2(-0.42, 0.88))));
    float glint = rimCurve * topCrescent;

    float bottomRim = rimCurve * smoothstep(0.18, 0.88, dot(normalize(normal2D + vec2(0.0001)), normalize(vec2(0.25, -0.92))));

    return vec4(refr, glint, bottomRim);
  }

  vec3 acesFilm(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  void main() {
    vec2 uv = vUv;
    vec2 texel = 1.0 / uResolution;
    vec2 fromCenter = uv - 0.5;
    float radial = length(fromCenter);

    // =========================================================================
    // 1. DYNAMIC SURFACE-TO-UNDERWATER MENISCUS / WATERLINE
    // =========================================================================
    // Organic tilted turbulent liquid waterline meniscus sweeping across camera glass!
    float tiltSlope = (uv.x - 0.5) * 0.22 * sin(uTime * 2.4 + 0.6);
    float waveLine = sin(uv.x * 8.5 + uTime * 7.4) * 0.024
                   + cos(uv.x * 19.0 - uTime * 11.2) * 0.012
                   + (noise2(vec2(uv.x * 18.0, uTime * 5.2)) - 0.5) * 0.030
                   + tiltSlope;
    float activeMeniscus = smoothstep(0.01, 0.12, uWaterlineY) * smoothstep(0.99, 0.88, uWaterlineY);
    float meniscusY = uWaterlineY + waveLine * activeMeniscus;

    float pixelSubmerged = smoothstep(meniscusY + 0.028, meniscusY - 0.028, uv.y);
    float meniscusBand = exp(-pow((uv.y - meniscusY) / 0.032, 2.0)) * activeMeniscus;
    float localUW = clamp(max(pixelSubmerged, uUnderwaterFactor), 0.0, 1.0);

    // =========================================================================
    // 2. TRANSPARENT REFRACTIVE LENS DROPLETS + LIQUID UNDERWATER DISTORTION
    // =========================================================================
    float airWeight = (1.0 - localUW) * uSprayIntensity;
    float edgeBias = smoothstep(0.18, 0.68, radial);

    vec4 d1 = glassDropletLayer(uv, uTime, 6.2, 0.28, 3.1, edgeBias);
    vec4 d2 = glassDropletLayer(uv, uTime, 11.5, 0.44, 14.7, edgeBias);
    vec4 d3 = glassDropletLayer(uv, uTime, 19.0, 0.19, 31.3, edgeBias * 0.9);

    vec2 dropOffset = (d1.xy * 1.1 + d2.xy * 0.8 + d3.xy * 0.5) * airWeight;
    float dropGlint = clamp((d1.z + d2.z * 0.85 + d3.z * 0.65) * airWeight, 0.0, 1.0);
    float dropDarkRim = clamp((d1.w + d2.w * 0.8 + d3.w * 0.5) * airWeight, 0.0, 1.0);

    vec2 uwRipple = vec2(
      sin(uv.y * 17.0 + uTime * 3.2) + cos(uv.x * 12.0 - uTime * 2.5),
      cos(uv.x * 15.0 + uTime * 2.9) - sin(uv.y * 13.0 + uTime * 2.3)
    ) * (0.0020 + 0.0070 * uImpactTurbulence) * localUW;

    vec2 meniscusWarp = vec2(
      (noise2(vec2(uv.x * 22.0, uTime * 9.5)) - 0.5) * 0.032,
      -0.026
    ) * meniscusBand;

    vec2 sampleUv = clamp(uv + dropOffset + uwRipple + meniscusWarp, vec2(0.002), vec2(0.998));

    // =========================================================================
    // 3. CHROMATIC DISPERSION (Real dome port / lens optics)
    // =========================================================================
    float chromaAmt = 0.0008 * radial
                    + 0.0038 * radial * localUW
                    + 0.0068 * meniscusBand
                    + 0.0025 * uImpactTurbulence;
    vec2 chromaDir = normalize(fromCenter + vec2(0.0001)) * chromaAmt;

    float r = texture2D(tDiffuse, clamp(sampleUv + chromaDir, vec2(0.001), vec2(0.999))).r;
    float g = texture2D(tDiffuse, sampleUv).g;
    float b = texture2D(tDiffuse, clamp(sampleUv - chromaDir, vec2(0.001), vec2(0.999))).b;
    vec3 col = max(vec3(r, g, b), vec3(0.0));

    // Subtle natural glass droplet rim & micro-crescent highlight
    col *= 1.0 - dropDarkRim * 0.15;
    col += vec3(0.62, 0.80, 1.05) * dropGlint * (0.12 + 0.38 * uCloudGlow + 0.32 * uLightningIntensity);

    // =========================================================================
    // 4. OPTICAL HALATION / BLOOM ON LIGHTNING & BACKLIT FOAM
    // =========================================================================
    vec3 bloom = vec3(0.0);
    float bRad = 4.2 + 3.2 * uCloudGlow;
    vec2 bOff[8];
    bOff[0] = vec2( 1.0,  0.0); bOff[1] = vec2(-1.0,  0.0);
    bOff[2] = vec2( 0.0,  1.0); bOff[3] = vec2( 0.0, -1.0);
    bOff[4] = vec2( 0.7,  0.7); bOff[5] = vec2(-0.7,  0.7);
    bOff[6] = vec2( 0.7, -0.7); bOff[7] = vec2(-0.7, -0.7);

    for (int i = 0; i < 8; i++) {
      vec3 s1 = max(texture2D(tDiffuse, clamp(sampleUv + bOff[i] * texel * bRad, vec2(0.001), vec2(0.999))).rgb, vec3(0.0));
      vec3 s2 = max(texture2D(tDiffuse, clamp(sampleUv + bOff[i] * texel * bRad * 2.4, vec2(0.001), vec2(0.999))).rgb, vec3(0.0));
      float lum1 = dot(s1, vec3(0.2126, 0.7152, 0.0722));
      float lum2 = dot(s2, vec3(0.2126, 0.7152, 0.0722));
      bloom += s1 * smoothstep(0.45, 1.30, lum1) * 0.082;
      bloom += s2 * smoothstep(0.55, 1.50, lum2) * 0.052;
    }
    col += bloom * (0.85 + 0.55 * uCloudGlow);

    // =========================================================================
    // 5. FINE TURBULENT AERATED FOAM VEIL & CRISP WATERLINE MENISCUS RIDGE
    // =========================================================================
    if (uImpactTurbulence > 0.01) {
      // High-frequency fine aerated whitewater streaks & micro-froth (NO blurry blobs!)
      float swirl1 = fbm2(uv * vec2(16.0, 26.0) + vec2(uTime * 4.5, -uTime * 7.5));
      float swirl2 = fbm2(uv * vec2(38.0, 52.0) - vec2(uTime * 7.0, uTime * 11.0));
      float foamVeil = smoothstep(0.32, 0.88, swirl1 * 0.58 + swirl2 * 0.52) * uImpactTurbulence;
      vec3 foamTone = mix(vec3(0.24, 0.36, 0.44), vec3(0.09, 0.28, 0.36), localUW) * (1.0 + uCloudGlow * 0.90);
      col = mix(col, foamTone, clamp(foamVeil * 0.68, 0.0, 0.72));
    }

    if (meniscusBand > 0.01) {
      float ridgeTex = fbm2(vec2(uv.x * 32.0, uTime * 11.0));
      vec3 ridgeCol = vec3(0.38, 0.68, 0.82) * (0.55 + 0.95 * ridgeTex) * (1.0 + uCloudGlow * 0.95);
      col = mix(col, ridgeCol, meniscusBand * 0.56);
    }

    // =========================================================================
    // 6. DEEP-SEA UNDERWATER GRADING & CRUSHING THALASSOPHOBIA VIGNETTE
    // =========================================================================
    if (localUW > 0.005) {
      float depthFactor = clamp(uCameraDepth / 15.0, 0.0, 1.0);
      vec3 uwTint = mix(vec3(0.62, 0.94, 1.05), vec3(0.32, 0.72, 0.88), depthFactor);
      vec3 gradedUW = col * uwTint;

      vec3 scatterHaze = vec3(0.004, 0.024, 0.040) * (1.0 + uCloudGlow * 0.95) * exp(-depthFactor * 0.85);
      gradedUW = mix(gradedUW, scatterHaze, 0.12 + 0.15 * depthFactor);

      // Claustrophobic deep-sea darkness closing in around edges & lower abyss
      float abyssVig = smoothstep(0.26, 0.94, radial * 1.15) * (0.48 + 0.40 * depthFactor);
      float bottomAbyss = smoothstep(0.45, 0.0, uv.y) * (0.28 + 0.36 * depthFactor);
      gradedUW *= clamp(1.0 - abyssVig - bottomAbyss * 0.55, 0.16, 1.0);

      col = mix(col, gradedUW, localUW);
    }

    // Subtle cinema lens vignette
    float vig = 1.0 - smoothstep(0.44, 1.18, radial * 1.18) * mix(0.42, 0.56, localUW);
    col *= vig;

    // Cinematic exposure + ACES Filmic tone mapping + sRGB gamma
    col *= mix(1.16, 1.24, localUW);
    col = acesFilm(col);
    col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));

    // Subtle 35mm cinema grain
    float grain = (hash21(gl_FragCoord.xy + fract(uTime * 37.13) * 100.0) - 0.5) * 0.017;
    col = clamp(col + grain, 0.0, 1.0);

    gl_FragColor = vec4(col, 1.0);
  }
`;
