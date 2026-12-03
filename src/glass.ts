import {
  Camera,
  Color,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
} from "three";
import type { PerspectiveCamera, Texture, WebGLRenderer } from "three";

const MAX_RELIEF_SIZE = 4096;
/** Relief texels per screen pixel of a head-on pane, for some zoom headroom. */
const RELIEF_OVERSAMPLING = 1.2;

const FULLSCREEN_VERTEX = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/** Bakes the hammered relief of the pane: rg = surface slope, b = height. */
const RELIEF_FRAGMENT = /* glsl */ `
  uniform vec2 uSize; // pane size in world units
  uniform float uFrequency; // relief cells per world unit
  uniform float uPxPerUnit;

  varying vec2 vUv;

  vec2 hash2(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
  }

  float gnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(
      mix(dot(hash2(i), f), dot(hash2(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0)), u.x),
      mix(
        dot(hash2(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0)),
        dot(hash2(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0)),
        u.x
      ),
      u.y
    );
  }

  float height(vec2 p, float fine) {
    vec2 warp = vec2(gnoise(p * 0.45 + 13.7), gnoise(p * 0.45 - 8.3));
    vec2 q = p + warp * 0.9;
    float h = gnoise(q) * 0.62;
    h += (0.5 - abs(gnoise(q * 1.37 + 31.0))) * 0.3;
    h += gnoise(q * 2.3 + 5.1) * 0.2 * fine;
    return h;
  }

  void main() {
    vec2 p = (vUv - 0.5) * uSize * uFrequency;
    float cellPx = uPxPerUnit / uFrequency;
    // Drop the finest octave when it would alias on low-density screens.
    float fine = smoothstep(2.5, 6.0, cellPx);
    float e = 0.5 / cellPx;
    float h = height(p, fine);
    float hx = height(p + vec2(e, 0.0), fine) - height(p - vec2(e, 0.0), fine);
    float hy = height(p + vec2(0.0, e), fine) - height(p - vec2(0.0, e), fine);
    gl_FragColor = vec4(vec2(hx, hy) / (2.0 * e), h, 1.0);
  }
`;

const GLASS_VERTEX = /* glsl */ `
  varying vec3 vWorld;
  varying float vViewDepth;

  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vec4 view = viewMatrix * world;
    vWorld = world.xyz;
    vViewDepth = -view.z;
    gl_Position = projectionMatrix * view;
  }
`;

/** The pane lies in the z = 0 plane, centred on the origin, facing +z. */
const GLASS_FRAGMENT = /* glsl */ `
  uniform sampler2D tScene; // what lies behind: rgb = colour, a = distance to the pane
  uniform sampler2D tRelief;
  uniform vec2 uTexel;
  uniform float uFocalPx;
  uniform vec2 uPaneSize;
  uniform vec3 uLight;
  uniform vec3 uLightColor;
  uniform float uLamp;
  uniform float uRoomLight; // how bright the room is, 1 by day
  uniform float uRain;
  uniform float uTime;

  uniform float uDiffusion;
  uniform float uMinBlur; // world units
  uniform float uMaxBlur; // pixels
  uniform float uRefract;
  uniform float uRefractBase; // world units
  uniform float uBump;
  uniform float uEmboss;
  uniform float uOpacity;

  uniform float uWirePitch;
  uniform float uWireHalfWidth; // world units
  uniform float uWireOpacity;
  uniform vec3 uWireColor;

  uniform float uGlint;
  uniform float uGlintPower;
  uniform float uSheen;
  uniform float uSheenPower;
  uniform float uHaze;

  varying vec3 vWorld;
  varying float vViewDepth;

  const int TAPS = 40;
  const float GOLDEN_ANGLE = 2.39996323;
  // Radial law of the spiral: 0.5 is uniform, higher packs taps near the centre.
  const float RADIAL = 0.75;
  const float TAP_AREA = 6.2831853 * RADIAL / float(TAPS);

  // Set per pixel: the smear, in pixels, of something infinitely far behind
  // the pane, the smear of something touching it, and how far the pane is.
  float spreadGain;
  float minSpread;
  float paneDepth;

  float interleavedNoise(vec2 p) {
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
  }

  // Radius, in pixels, over which the pane smears something d units behind
  // it. The pane scatters by a fixed angle, so the smear grows with depth at
  // first and then levels off: a far hill is no blurrier than a far tree.
  float spread(float d) {
    return min(minSpread + spreadGain * d / (paneDepth + d), uMaxBlur);
  }

  float hash1(float n) {
    return fract(sin(n * 91.345) * 47453.5453);
  }

  float hash2(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  // Rain running down the pane in columns of the given cell size (metres):
  // a fat drop per cell that slides in fits and starts, leaving beads behind.
  // Returns the slope the water adds (xy) and how wet the glass is (z).
  vec3 runningDrops(vec2 p, float t, vec2 cellSize, float amount) {
    float column = floor(p.x / cellSize.x);
    float pace = 0.5 + 0.9 * hash1(column + 3.1);
    float slide = t * pace + 0.3 * sin(t * pace * 2.3 + column);
    float cy = p.y / cellSize.y + slide + hash1(column) * 9.0;
    float seed = hash2(vec2(column, floor(cy)));
    if (seed > 0.6 * amount) return vec3(0.0);

    vec2 f = vec2(fract(p.x / cellSize.x), fract(cy));
    float cx = 0.25 + 0.5 * fract(seed * 7.3) + 0.05 * sin(cy * 6.0 + seed * 40.0);
    vec2 d = (f - vec2(cx, 0.22)) * cellSize;
    float r = 0.0026 + 0.0034 * fract(seed * 17.0);
    float body = 1.0 - smoothstep(r * 0.55, r, length(d * vec2(1.0, 0.8)));

    float above = d.y;
    float fade = smoothstep(cellSize.y * 0.75, 0.0, above) * step(0.0, above);
    float spacing = r * 2.6;
    vec2 toBead = vec2(d.x, (fract(above / spacing) - 0.5) * spacing);
    float beadRadius = max(r * 0.45 * fade, 1e-5);
    float beads = (1.0 - smoothstep(beadRadius * 0.5, beadRadius, length(toBead))) * step(r, above);

    return vec3(body * d / r + beads * toBead / beadRadius, max(body, beads));
  }

  // Everything the rain does to the pane at p (metres), at strength 0 to 1.
  vec3 rainOnPane(vec2 p, float amount) {
    vec3 water = runningDrops(p, uTime * 0.35, vec2(0.05, 0.19), amount);
    water += runningDrops(p + 3.7, uTime * 0.5, vec2(0.027, 0.11), amount);
    // A mist of small drops that cling without moving.
    vec2 cell = floor(p / 0.011);
    float seed = hash2(cell + 19.0);
    vec2 d = (fract(p / 0.011) - 0.3 - 0.4 * vec2(seed, fract(seed * 9.1))) * 0.011;
    float r = 0.0009 + 0.0016 * fract(seed * 31.0);
    float still = (1.0 - smoothstep(r * 0.5, r, length(d))) * step(seed, 0.55 * amount);
    water += vec3(still * d / r, still);
    return vec3(water.xy, min(water.z, 1.0));
  }

  // Gathers what the pane scatters towards the eye. Whatever sits closer to
  // the glass than the point straight behind only reaches within its own,
  // smaller, spread and is composited over the rest, so leaves touching the
  // pane stay crisp while the depths dissolve.
  vec3 frosted(vec2 uv, float rotation) {
    vec4 straight = textureLod(tScene, uv, 0.0);
    float r0 = spread(straight.a);
    // Clear glass: nothing to gather.
    if (r0 <= 1.001) return straight.rgb;
    vec3 farSum = vec3(0.0);
    float farWeight = 0.0;
    vec3 nearSum = vec3(0.0);
    float nearCover = 0.0;

    for (int i = 0; i < TAPS; i++) {
      float t = (float(i) + 0.5) / float(TAPS);
      float radius = r0 * pow(t, RADIAL);
      float angle = float(i) * GOLDEN_ANGLE + rotation;
      float area = TAP_AREA * r0 * r0 * pow(t, 2.0 * RADIAL - 1.0);
      float lod = max(0.5 * log2(area) - 1.0, 0.0);
      vec4 tap = textureLod(tScene, uv + vec2(cos(angle), sin(angle)) * radius * uTexel, lod);

      float rq = spread(tap.a);
      float nearer = smoothstep(0.05, 0.35, (r0 - rq) / r0);

      float wFar = area * (1.0 - nearer);
      farSum += tap.rgb * wFar;
      farWeight += wFar;

      float reach = clamp((rq - radius) / max(1.0, 0.3 * rq) + 0.5, 0.0, 1.0);
      float wNear = nearer * reach * area / (3.14159265 * rq * rq);
      nearSum += tap.rgb * wNear;
      nearCover += wNear;
    }

    vec3 farColor = farSum / max(farWeight, 1e-5);
    vec3 nearColor = nearSum / max(nearCover, 1e-5);
    return mix(farColor, nearColor, clamp(nearCover, 0.0, 1.0));
  }

  void main() {
    vec2 pane = vWorld.xy;
    vec3 P = vec3(pane, 0.0);
    vec3 dir = normalize(P - cameraPosition);

    mat2 jacobian = mat2(dFdx(pane), dFdy(pane)); // pane units per pixel
    vec2 pixelSize = fwidth(pane);
    vec2 slope = texture2D(tRelief, pane / uPaneSize + 0.5).rg;

    paneDepth = max(vViewDepth, 1e-3);
    float pxPerUnit = uFocalPx / paneDepth;
    // A slanted ray travels further behind the pane, so it smears more.
    spreadGain = uDiffusion * uFocalPx / max(-dir.z, 0.5);
    minSpread = max(uMinBlur * pxPerUnit, 1.0);

    // Rain: each drop is a small lens, and water filling a frosted relief
    // lets the view through more clearly.
    vec2 water = vec2(0.0);
    if (uRain > 0.001) {
      vec3 rain = rainOnPane(pane, uRain);
      water = rain.xy;
      float clear = mix(1.0, 0.3, rain.z);
      spreadGain *= clear;
      minSpread = max(minSpread * clear, 1.0);
    }
    vec3 n = normalize(vec3(-slope * uBump - water * 0.8, 1.0));

    // Each dimple bends the view; the deeper the subject, the larger the
    // shift. Slopes live on the pane, shifts on screen.
    float det = jacobian[0][0] * jacobian[1][1] - jacobian[0][1] * jacobian[1][0];
    mat2 toScreen = abs(det) > 1e-14 ? inverse(jacobian) * sqrt(abs(det)) : mat2(1.0);
    vec2 bend = -(toScreen * slope) * uTexel;
    float baseShift = uRefractBase * pxPerUnit;
    vec2 screenUv = gl_FragCoord.xy * uTexel - (toScreen * water) * uTexel * (0.005 * pxPerUnit);
    float d0 = textureLod(tScene, screenUv, 1.0).a;
    vec2 probe = screenUv + bend * (baseShift + uRefract * spread(d0));
    float d1 = textureLod(tScene, probe, 1.0).a;
    vec2 uv = screenUv + bend * (baseShift + uRefract * spread(min(d0, d1)));

    vec3 glass = frosted(uv, interleavedNoise(gl_FragCoord.xy) * 6.2831853);
    // Ambient light catches the dimples and the frost lifts the blacks.
    float relief = dot(slope, vec2(-0.5, 0.85));
    glass *= 1.0 + uEmboss * relief;
    glass += vec3(0.018, 0.021, 0.017) * uRoomLight * (0.5 + max(relief, 0.0));

    vec3 V = -dir;
    vec3 toLight = uLight - P;
    float lightDist2 = dot(toLight, toLight);
    vec3 L = toLight * inversesqrt(lightDist2);
    vec3 H = normalize(L + V);
    float falloff = uLamp * uLight.z * uLight.z / lightDist2;

    // Wire mesh cast inside the pane, seen through the front relief.
    vec2 cell = (pane + slope * uWirePitch * 0.07) / uWirePitch;
    vec2 toWire = abs(fract(cell) - 0.5) * uWirePitch;
    vec2 lines = 1.0 - smoothstep(vec2(uWireHalfWidth), uWireHalfWidth + 1.4 * pixelSize, toWire);
    lines *= min(vec2(1.0), (2.0 * uWireHalfWidth + 0.6 * pixelSize) / (1.4 * pixelSize));
    float wire = max(lines.x, lines.y);
    // Let the mesh dissolve before it turns into moire at grazing angles.
    wire *= 1.0 - smoothstep(0.25, 0.6, max(pixelSize.x, pixelSize.y) / uWirePitch);
    glass = mix(glass, uWireColor * (0.55 + 1.1 * sqrt(falloff)), wire * uWireOpacity);

    // A denser frost shows its own milky body instead of what lies behind.
    vec3 milk = vec3(0.3, 0.32, 0.3) * uRoomLight * (1.0 + uEmboss * relief);
    glass = mix(glass, milk, uOpacity);

    // Seen edge-on, the frost reflects the dim room more than it transmits.
    float grazing = pow(1.0 - max(-dir.z, 0.0), 3.0);
    glass = mix(glass, vec3(0.05, 0.056, 0.05) * uRoomLight, grazing * 0.8);

    // Lamp on the front face: tight glints on the dimples over a milky bloom.
    float glint = pow(max(dot(n, H), 0.0), uGlintPower) * mix(0.3, 1.0, sqrt(falloff));
    vec3 softN = normalize(vec3(-slope * uBump * 0.75, 1.0));
    float sheen = pow(max(dot(softN, H), 0.0), uSheenPower);
    float haze = max(dot(n, L), 0.0) * falloff;
    glass += uLightColor * uLamp * (glint * uGlint + sheen * uSheen + haze * uHaze);

    // The frame shades the rim of the glass.
    vec2 inset = 0.5 * uPaneSize - abs(pane);
    glass *= mix(0.45, 1.0, smoothstep(0.0, 0.03, min(inset.x, inset.y)));

    // Linear light; exposure and grading happen in the final pass.
    gl_FragColor = vec4(max(glass, 0.0), 1.0);
  }
`;

type Uniforms = ShaderMaterial["uniforms"];

/** Two looks for the pane: plain window glass, or hammered wired glass. */
const PRESETS = {
  clear: {
    uDiffusion: 0,
    uMinBlur: 0,
    uRefract: 0,
    uRefractBase: 0,
    uBump: 0,
    uEmboss: 0,
    uWireOpacity: 0,
    uGlint: 0,
    uGlintPower: 60,
    // A smooth pane mirrors the lamp as one small bright spot.
    uSheen: 0.45,
    uSheenPower: 420,
    uHaze: 0,
  },
  frosted: {
    uDiffusion: 0.02,
    uMinBlur: 0.0026,
    uRefract: 0.55,
    uRefractBase: 0.003,
    uBump: 0.5,
    uEmboss: 0.2,
    uWireOpacity: 0.42,
    uGlint: 2.4,
    uGlintPower: 60,
    uSheen: 0.75,
    uSheenPower: 18,
    uHaze: 0.18,
  },
} as const;

export type GlassPreset = keyof typeof PRESETS;

export interface Glass {
  /** Switches every frosting setting to one of the two looks. */
  applyPreset(preset: GlassPreset): void;
  /** The pane itself, to add to the scene it is looked at from. */
  readonly mesh: Mesh;
  /** Live settings of the pane: frosting, refraction, wire mesh, lamp. */
  readonly uniforms: Uniforms;
  /** Settings of the baked relief; call `rebakeRelief` after changing them. */
  readonly reliefUniforms: Uniforms;
  rebakeRelief(): void;
  /** Size of the drawing buffer, in pixels. */
  setSize(widthPx: number, heightPx: number): void;
  /** Call before rendering the pane: `behind` is what the camera sees past it. */
  update(renderer: WebGLRenderer, behind: Texture, camera: PerspectiveCamera, light: Vector3): void;
}

export function createGlass(width: number, height: number): Glass {
  const screenCamera = new Camera();
  const bakeQuad = new Mesh(new PlaneGeometry(2, 2));
  bakeQuad.frustumCulled = false;

  // Mip-mapped so the dimples average out instead of shimmering when the
  // pane is seen at a slant or from afar.
  const relief = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: true,
    depthBuffer: false,
  });
  let reliefDirty = true;

  const reliefMaterial = new ShaderMaterial({
    uniforms: {
      uSize: { value: new Vector2(width, height) },
      uFrequency: { value: 190 },
      uPxPerUnit: { value: 1 },
    },
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: RELIEF_FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
  bakeQuad.material = reliefMaterial;

  const glassMaterial = new ShaderMaterial({
    uniforms: {
      tScene: { value: null as Texture | null },
      tRelief: { value: relief.texture },
      uTexel: { value: new Vector2(1, 1) },
      uFocalPx: { value: 1 },
      uPaneSize: { value: new Vector2(width, height) },
      uLight: { value: new Vector3() },
      uLightColor: { value: new Color("#ffe2b8") },
      uLamp: { value: 1 },
      uRoomLight: { value: 1 },
      uRain: { value: 0 },
      uTime: { value: 0 },

      uDiffusion: { value: 0 },
      uMinBlur: { value: 0 },
      uMaxBlur: { value: 64 },
      uRefract: { value: 0 },
      uRefractBase: { value: 0 },
      uBump: { value: 0 },
      uEmboss: { value: 0 },
      uOpacity: { value: 0 },

      uWirePitch: { value: 1 / 42 },
      uWireHalfWidth: { value: 0.00042 },
      uWireOpacity: { value: 0 },
      uWireColor: { value: new Color("#868f7d") },

      uGlint: { value: 0 },
      uGlintPower: { value: 60 },
      uSheen: { value: 0 },
      uSheenPower: { value: 18 },
      uHaze: { value: 0 },
    },
    vertexShader: GLASS_VERTEX,
    fragmentShader: GLASS_FRAGMENT,
  });

  const glassUniforms = glassMaterial.uniforms;
  const mesh = new Mesh(new PlaneGeometry(width, height), glassMaterial);
  let bufferHeight = 1;
  const applyPreset = (preset: GlassPreset) => {
    for (const [name, value] of Object.entries(PRESETS[preset])) glassUniforms[name].value = value;
  };
  applyPreset("clear");

  return {
    mesh,
    uniforms: glassUniforms,
    reliefUniforms: reliefMaterial.uniforms,
    applyPreset,
    rebakeRelief() {
      reliefDirty = true;
    },

    setSize(widthPx, heightPx) {
      bufferHeight = heightPx;
      const pxPerUnit = Math.min(
        (heightPx * RELIEF_OVERSAMPLING) / height,
        MAX_RELIEF_SIZE / Math.max(width, height),
      );
      relief.setSize(Math.round(width * pxPerUnit), Math.round(height * pxPerUnit));
      reliefMaterial.uniforms.uPxPerUnit.value = pxPerUnit;
      reliefDirty = true;

      glassUniforms.uTexel.value.set(1 / widthPx, 1 / heightPx);
      glassUniforms.uMaxBlur.value = 0.09 * heightPx;
    },

    update(renderer, behind, camera, light) {
      if (reliefDirty) {
        relief.texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
        renderer.setRenderTarget(relief);
        renderer.render(bakeQuad, screenCamera);
        reliefDirty = false;
      }
      glassUniforms.uFocalPx.value = (bufferHeight * camera.projectionMatrix.elements[5]) / 2;
      glassUniforms.tScene.value = behind;
      glassUniforms.uLight.value.copy(light);
    },
  };
}
