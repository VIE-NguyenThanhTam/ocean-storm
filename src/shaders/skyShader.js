// Custom GLSL Dynamic Volumetric Storm Cloud Sky Dome Shader
// Dark, oppressive North Atlantic night-storm thunderheads with dramatic
// multi-layer raymarched cloud volume & electric internal lightning scatter.

export const skyVertexShader = /* glsl */ `
  varying vec3 vWorldDir;
  varying vec3 vWorldPos;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const skyFragmentShader = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uLightningIntensity;
  uniform float uCloudGlow;
  uniform vec3 uLightningPos;
  uniform float uUnderwaterFactor;

  varying vec3 vWorldDir;
  varying vec3 vWorldPos;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);

    float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
    float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

    float nx00 = mix(n000, n100, f.x);
    float nx10 = mix(n010, n110, f.x);
    float nx01 = mix(n001, n101, f.x);
    float nx11 = mix(n011, n111, f.x);

    return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
  }

  float fbmClouds(vec3 p) {
    float v = 0.0;
    float a = 0.52;
    mat3 rot = mat3(
      0.80,  0.60,  0.00,
     -0.60,  0.80,  0.00,
      0.00,  0.00,  1.00
    );
    for (int i = 0; i < 5; i++) {
      v += a * noise3(p);
      p = rot * p * 2.04 + vec3(0.17, -0.09, 0.23);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 rd = normalize(vWorldDir);
    vec3 lightDir = normalize(uLightningPos);

    // Below-horizon abyssal ocean color
    if (rd.y < -0.06) {
      vec3 abyss = mix(vec3(0.005, 0.013, 0.022), vec3(0.002, 0.008, 0.016), smoothstep(-0.06, -0.45, rd.y));
      abyss += vec3(0.010, 0.026, 0.042) * uCloudGlow * 0.25;
      gl_FragColor = vec4(abyss, 1.0);
      return;
    }

    // Dark, ominous North Atlantic storm night sky (low ambient so lightning feels blinding!)
    float elev = max(rd.y, 0.0001);
    vec3 horizonBase = vec3(0.018, 0.030, 0.045);
    vec3 zenithBase  = vec3(0.004, 0.008, 0.016);
    vec3 skyCol = mix(horizonBase, zenithBase, pow(elev, 0.55));

    // Faint diffused silver storm-moon break behind high cloud gaps
    vec3 moonDir = normalize(vec3(-0.35, 0.44, -0.82));
    float moonCos = max(dot(rd, moonDir), 0.0001);
    skyCol += vec3(0.028, 0.044, 0.064) * pow(moonCos, 6.0);

    // Volumetric raymarched cumulonimbus storm deck
    float ySafe = max(rd.y, 0.032);
    vec3 windOffset = vec3(uTime * 0.055, uTime * 0.007, uTime * 0.11);

    vec4 cloudAccum = vec4(0.0);
    float tStart = min(1.05 / ySafe, 20.0);
    float tEnd   = min(3.35 / ySafe, 44.0);

    const int STEPS = 16;
    float dt = (tEnd - tStart) / float(STEPS);

    float cosL = max(dot(rd, lightDir), 0.0001);
    float mieFlash = pow(cosL, 5.0) * 1.45 + pow(cosL, 26.0) * 3.4 + 0.18;

    vec3 lightningTint = vec3(0.64, 0.82, 1.12);
    vec3 cloudDark = vec3(0.007, 0.012, 0.020);
    vec3 cloudMid  = vec3(0.032, 0.048, 0.068);

    for (int i = 0; i < STEPS; i++) {
      float fi = (float(i) + 0.5) / float(STEPS);
      float dist = mix(tStart, tEnd, fi);
      vec3 sp = rd * dist * 0.44;

      float slabShape = max(sin(fi * 3.14159265), 0.0);
      float billow = fbmClouds(sp * vec3(0.90, 1.5, 0.90) + windOffset);
      float detail = fbmClouds(sp * vec3(2.4, 2.8, 2.4) - windOffset * 1.45);
      // High-contrast turbulent thunderhead billows with dramatic bright/dark crevices
      float rawD = billow * 0.84 + detail * 0.28 - 0.12 * (1.0 - slabShape);
      float density = smoothstep(0.28, 0.76, rawD) * slabShape;
      density *= smoothstep(0.0, 0.12, rd.y + 0.02);

      if (density > 0.002) {
        float topFactor = smoothstep(0.08, 0.92, fi);
        float crevice = smoothstep(0.64, 0.24, detail);

        // Dark ominous undersides contrasting with pale moon-grazed upper cloud edges
        vec3 baseShade = mix(cloudDark, cloudMid, topFactor * 0.65 + crevice * 0.35);

        // Dramatic internal volumetric Mie scatter from lightning bolts inside the clouds!
        float internalTrans = exp(-density * 2.8) * (0.35 + 1.15 * crevice);
        float bottomScatter = 0.60 + 0.60 * (1.0 - fi);
        vec3 flashLit = lightningTint * uCloudGlow * mieFlash * internalTrans * bottomScatter * 1.35;

        // Broad atmospheric cloud bounce
        vec3 bounce = vec3(0.11, 0.18, 0.28) * uCloudGlow * (0.22 + 0.55 * crevice);

        vec3 stepCol = baseShade + flashLit + bounce;
        float alpha = clamp(density * dt * 0.36, 0.0, 0.86);
        cloudAccum.rgb += (1.0 - cloudAccum.a) * stepCol * alpha;
        cloudAccum.a   += (1.0 - cloudAccum.a) * alpha;
        if (cloudAccum.a > 0.97) break;
      }
    }

    // Electric sky glow behind cloud rifts during lightning strikes
    vec3 skyFlash = lightningTint * uCloudGlow * (pow(cosL, 4.0) * 0.85 + pow(cosL, 20.0) * 1.85 + 0.10);
    vec3 finalCol = skyCol + skyFlash;
    finalCol = finalCol * (1.0 - cloudAccum.a) + cloudAccum.rgb;

    // Dense dark North Atlantic horizon rain-mist band
    float mistBand = exp(-max(rd.y, 0.0) * 10.5);
    vec3 mistCol = vec3(0.016, 0.026, 0.039) + vec3(0.19, 0.29, 0.44) * uCloudGlow * (0.28 + 0.72 * pow(cosL, 3.0));
    finalCol = mix(finalCol, mistCol, mistBand * 0.84);

    // Subtle slanting rain squall curtains descending under storm base
    float curtain = fbmClouds(vec3(rd.x * 11.0 + uTime * 0.18, rd.y * 1.5, rd.z * 11.0));
    float curtainMask = smoothstep(0.46, 0.82, curtain) * smoothstep(0.30, 0.02, rd.y);
    finalCol = mix(finalCol, mistCol * 0.82, curtainMask * 0.42);

    finalCol *= mix(1.0, 0.82, uUnderwaterFactor);
    gl_FragColor = vec4(max(finalCol, vec3(0.0)), 1.0);
  }
`;
