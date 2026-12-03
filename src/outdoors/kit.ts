import {
  BackSide,
  BoxGeometry,
  BufferAttribute,
  CanvasTexture,
  Color,
  CustomBlending,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  OneFactor,
  PlaneGeometry,
  RepeatWrapping,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  ZeroFactor,
} from "three";
import type { BufferGeometry, Material, Scene, Texture } from "three";

// Everything outdoors is drawn into a buffer whose alpha channel is not an
// opacity but the distance behind the window pane (the z = 0 plane, looking
// towards -z). The pane uses it to decide how much to smear each thing.

export type Weather = "clear" | "cloudy" | "rain" | "snow" | "fog";

export interface Climate {
  /** Time of day, 0 to 24. */
  hour: number;
  weather: Weather;
}

/** The light a view throws into the room through the window. */
export interface RoomLight {
  sun: Color;
  sunStrength: number;
  glow: Color;
  glowStrength: number;
  sky: Color;
  ambientStrength: number;
}

export interface Outdoor {
  readonly scene: Scene;
  /** The time and weather this view looks best in. */
  readonly climate: Climate;
  readonly roomLight: RoomLight;
  /** How hard it rains on the pane, 0 to 1. */
  readonly rain: number;
  update(seconds: number, dt: number, climate: Climate): void;
}

export function roomLight(): RoomLight {
  return {
    sun: new Color(),
    sunStrength: 0,
    glow: new Color(),
    glowStrength: 0,
    sky: new Color(),
    ambientStrength: 0,
  };
}

// ---------------------------------------------------------------------------
// Numbers

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Random = () => number;

export const pick = <T>(random: Random, list: readonly T[]): T =>
  list[Math.floor(random() * list.length)];
export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lattice(i: number, j: number): number {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Smooth noise in 0..1. */
export function noise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  return mix(
    mix(lattice(xi, yi), lattice(xi + 1, yi), u),
    mix(lattice(xi, yi + 1), lattice(xi + 1, yi + 1), u),
    v,
  );
}

/** Fractal noise in 0..1. */
export function fbm(x: number, y: number, octaves = 4): number {
  let value = 0;
  let amplitude = 0.5;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    value += amplitude * noise(x, y);
    total += amplitude;
    x = x * 2.03 + 17.3;
    y = y * 2.03 + 9.1;
    amplitude *= 0.5;
  }
  return value / total;
}

// ---------------------------------------------------------------------------
// Materials and meshes

interface ShaderSource {
  vertexShader: string;
  fragmentShader: string;
}

function writeDistance(shader: ShaderSource) {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying float vBehindPane;")
    .replace(
      "#include <project_vertex>",
      `#include <project_vertex>
      vBehindPane = -(transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz)).z;`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying float vBehindPane;")
    .replace(
      "#include <dithering_fragment>",
      "#include <dithering_fragment>\ngl_FragColor.a = max(vBehindPane, 0.0);",
    );
}

/** Makes a built-in material record how far behind the pane it is drawn. */
export function behindPane<T extends Material>(material: T): T {
  material.onBeforeCompile = writeDistance;
  return material;
}

const lambertCache = new Map<string, MeshLambertMaterial>();

/** A matte surface of the given colour; identical requests share a material. */
export function matte(color: string): MeshLambertMaterial {
  let material = lambertCache.get(color);
  if (!material) {
    material = behindPane(new MeshLambertMaterial({ color }));
    lambertCache.set(color, material);
  }
  return material;
}

/** A matte surface carrying a texture, optionally tinted. */
export function textured(map: Texture, color = "#ffffff"): MeshLambertMaterial {
  return behindPane(new MeshLambertMaterial({ map, color }));
}

/** A surface that shines on its own; `strength` above 1 blooms on the pane. */
export function luminous(color: string, strength = 1): MeshBasicMaterial {
  return behindPane(
    new MeshBasicMaterial({ color: new Color(color).multiplyScalar(strength), fog: false }),
  );
}

/** Adds light to what is already drawn, leaving the recorded distance alone. */
export const ADDITIVE = {
  blending: CustomBlending,
  blendSrc: OneFactor,
  blendDst: OneFactor,
  blendSrcAlpha: ZeroFactor,
  blendDstAlpha: OneFactor,
  depthWrite: false,
} as const;

/** A mesh that casts and receives the sun's shadows. */
export function mesh(geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0): Mesh {
  const object = new Mesh(geometry, material);
  object.position.set(x, y, z);
  object.castShadow = true;
  object.receiveShadow = true;
  return object;
}

export function box(
  width: number,
  height: number,
  depth: number,
  material: Material,
  x = 0,
  y = 0,
  z = 0,
): Mesh {
  return mesh(new BoxGeometry(width, height, depth), material, x, y, z);
}

/**
 * Many copies of one shape, collected as the scene is laid out and turned
 * into a single instanced mesh at the end.
 */
export class Batch {
  private readonly matrices: number[] = [];
  private readonly colors: number[] = [];
  private readonly dummy = new Object3D();
  private readonly geometry: BufferGeometry;
  private readonly material: Material;
  private readonly shadow?: Material;

  /** `shadow` is the material used to cast shadows, for shapes cut out of a texture. */
  constructor(geometry: BufferGeometry, material: Material, shadow?: Material) {
    this.geometry = geometry;
    this.material = material;
    this.shadow = shadow;
  }

  /** Rotations are applied as yaw (`ry`), then pitch (`rx`), then roll (`rz`). */
  add(
    x: number,
    y: number,
    z: number,
    sx = 1,
    sy = sx,
    sz = sx,
    ry = 0,
    rx = 0,
    rz = 0,
    tint?: Color,
    order: "YXZ" | "YZX" = "YXZ",
  ) {
    const dummy = this.dummy;
    dummy.position.set(x, y, z);
    dummy.rotation.set(rx, ry, rz, order);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    this.matrices.push(...dummy.matrix.elements);
    if (tint) this.colors.push(tint.r, tint.g, tint.b);
    else this.colors.push(1, 1, 1);
  }

  build(): InstancedMesh {
    const count = this.matrices.length / 16;
    const instances = new InstancedMesh(this.geometry, this.material, count);
    instances.instanceMatrix.array.set(this.matrices);
    instances.instanceColor = new InstancedBufferAttribute(new Float32Array(this.colors), 3);
    instances.castShadow = true;
    instances.receiveShadow = true;
    instances.frustumCulled = false;
    if (this.shadow) instances.customDepthMaterial = this.shadow;
    return instances;
  }
}

// ---------------------------------------------------------------------------
// Painted textures

export function canvas(width: number, height = width) {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  return { element, ctx: element.getContext("2d")! };
}

/** Wraps a painted canvas as a colour texture that tiles. */
export function texture(element: HTMLCanvasElement, repeat = true): CanvasTexture {
  const map = new CanvasTexture(element);
  map.colorSpace = SRGBColorSpace;
  if (repeat) {
    map.wrapS = RepeatWrapping;
    map.wrapT = RepeatWrapping;
  }
  map.anisotropy = 8;
  return map;
}

/** A tileable speckled surface: asphalt, gravel, snow, soil, rendering. */
export function grain(base: string, specks: string[], count = 5000, seed = 1): CanvasTexture {
  const size = 256;
  const { element, ctx } = canvas(size);
  const random = mulberry32(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = 0.08 + random() * 0.3;
    ctx.fillStyle = pick(random, specks);
    const s = 0.6 + random() * 2.2;
    ctx.fillRect(random() * size, random() * size, s, s);
  }
  return texture(element);
}

// ---------------------------------------------------------------------------
// Sky, time of day and weather

const DAY_ZENITH = new Color("#2f6cc4");
const DAY_HORIZON = new Color("#bcd8ee");
const DUSK_ZENITH = new Color("#2b3a6b");
const DUSK_HORIZON = new Color("#f0a070");
const NIGHT_ZENITH = new Color("#05070f");
const NIGHT_HORIZON = new Color("#121a2e");
const LOW_SUN = new Color("#ff8a4a");
const HIGH_SUN = new Color("#fff4e0");

const WEATHER = {
  clear: { cover: 0.3, grey: 0, dim: 1, sun: 1, haze: 0.0006, light: 1 },
  cloudy: { cover: 0.88, grey: 0.75, dim: 0.9, sun: 0.3, haze: 0.001, light: 0.62 },
  rain: { cover: 1, grey: 0.85, dim: 0.55, sun: 0.08, haze: 0.0035, light: 0.4 },
  snow: { cover: 0.95, grey: 0.85, dim: 0.95, sun: 0.18, haze: 0.006, light: 0.7 },
  fog: { cover: 0.7, grey: 0.92, dim: 0.85, sun: 0.12, haze: 0.03, light: 0.55 },
} satisfies Record<Weather, object>;

/**
 * What the sky is doing: where the sun is, the colours of the air, how much
 * it rains or snows. Follows the climate smoothly rather than jumping.
 */
export class Atmosphere {
  readonly sunDirection = new Vector3(0, 1, 0);
  readonly sunColor = new Color();
  sunStrength = 0;
  readonly zenith = new Color();
  readonly horizon = new Color();
  /** Density of the haze; a clear day lets you see for kilometres. */
  hazeDensity = 0.0006;
  /** 0 by day, 1 at night. */
  night = 0;
  /** Overall brightness of the daylight, 0 to 1. */
  daylight = 1;
  clouds = 0.2;
  rain = 0;
  snow = 0;
  /** Where the sun travels: negative ahead of the window, positive behind us. */
  sunSide = -0.6;

  private started = false;
  private readonly targetZenith = new Color();
  private readonly targetHorizon = new Color();
  private readonly targetSun = new Color();
  private readonly grey = new Color();

  update(climate: Climate, dt: number) {
    const weather = WEATHER[climate.weather];
    const angle = ((climate.hour - 6) / 12) * Math.PI;
    const elevation = Math.sin(angle);
    const day = smoothstep(-0.12, 0.2, elevation);
    const golden = (1 - smoothstep(0, 0.45, Math.abs(elevation))) * smoothstep(-0.25, 0, elevation);

    // The sun crosses the view from left to right.
    this.sunDirection.set(-Math.cos(angle) * 0.8, elevation * 0.75, this.sunSide).normalize();

    this.targetZenith
      .copy(NIGHT_ZENITH)
      .lerp(DAY_ZENITH, day)
      .lerp(DUSK_ZENITH, golden * 0.7);
    this.targetHorizon.copy(NIGHT_HORIZON).lerp(DAY_HORIZON, day).lerp(DUSK_HORIZON, golden);
    const luminance =
      0.2 * this.targetHorizon.r + 0.7 * this.targetHorizon.g + 0.1 * this.targetHorizon.b;
    this.grey.setScalar(luminance * 0.95);
    this.targetZenith.lerp(this.grey, weather.grey).multiplyScalar(weather.dim);
    this.targetHorizon.lerp(this.grey, weather.grey).multiplyScalar(weather.dim);
    this.targetSun.copy(LOW_SUN).lerp(HIGH_SUN, smoothstep(0, 0.5, elevation));

    const ease = this.started ? 1 - Math.exp(-dt * 2.5) : 1;
    this.started = true;
    const follow = (current: number, target: number) => current + (target - current) * ease;
    this.zenith.lerp(this.targetZenith, ease);
    this.horizon.lerp(this.targetHorizon, ease);
    this.sunColor.lerp(this.targetSun, ease);
    this.sunStrength = follow(this.sunStrength, smoothstep(-0.05, 0.25, elevation) * weather.sun);
    this.hazeDensity = follow(this.hazeDensity, weather.haze);
    this.night = follow(this.night, 1 - day);
    this.daylight = follow(this.daylight, day * weather.light);
    this.clouds = follow(this.clouds, weather.cover);
    this.rain = follow(this.rain, climate.weather === "rain" ? 1 : 0);
    this.snow = follow(this.snow, climate.weather === "snow" ? 1 : 0);
  }

  /** The light this sky sends into the room. */
  light(out: RoomLight) {
    out.sun.copy(this.sunColor);
    out.sunStrength = 3.6 * this.sunStrength;
    out.glow.copy(this.horizon).lerp(this.zenith, 0.35);
    out.glowStrength = 0.02 + 0.35 * this.daylight;
    out.sky.copy(this.horizon);
    out.ambientStrength = 0.03 + 0.3 * this.daylight;
  }
}

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDirection;

  void main() {
    vDirection = position;
    gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uSunDirection;
  uniform vec3 uSunColor;
  uniform float uSun;
  uniform float uNight;
  uniform float uClouds;
  uniform float uTime;
  uniform float uDistance;

  varying vec3 vDirection;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 6; i++) {
      value += amplitude * noise(p);
      p = p * 2.03 + 11.0;
      amplitude *= 0.5;
    }
    return value;
  }

  // How much cloud there is above a point of the ceiling.
  float cloudCover(vec2 p) {
    float body = fbm(p) * 1.5 + 0.12 * fbm(p * 5.0);
    return smoothstep(1.02 - uClouds * 0.9, 1.32 - uClouds * 0.72, body);
  }

  void main() {
    vec3 dir = normalize(vDirection);
    float up = max(dir.y, 0.0);
    vec3 col = mix(uHorizon, uZenith, pow(up, 0.42));
    // A band of haze sits on the horizon.
    col = mix(col, uHorizon * 1.06, exp(-up * 14.0) * 0.6);

    float towardsSun = max(dot(dir, uSunDirection), 0.0);
    col += uSunColor * uSun * (pow(towardsSun, 1200.0) * 14.0 + pow(towardsSun, 18.0) * 0.28);

    vec2 cell = floor(dir.xz / (dir.y + 0.35) * 260.0);
    float star = step(0.994, hash(cell)) * hash(cell + 3.7);
    col += vec3(0.9, 0.95, 1.0) * star * uNight * (1.0 - uClouds) * smoothstep(0.05, 0.3, dir.y);

    // Clouds drift on a flat ceiling. Sampling again a little towards the
    // sun tells which side of each cloud is lit and which is in its shade.
    vec2 ceiling = dir.xz / (dir.y + 0.1) * 1.1 + uTime * vec2(0.01, 0.0035);
    float cover = cloudCover(ceiling);
    float sunward = cloudCover(ceiling + normalize(uSunDirection.xz + 1e-4) * 0.09);
    float lit = clamp(0.62 + 1.6 * (cover - sunward), 0.25, 1.0);
    vec3 bright = mix(uHorizon, vec3(1.0), 0.72 * (1.0 - uNight)) + uSunColor * uSun * 0.25;
    vec3 shade = mix(uZenith, uHorizon, 0.55) * 0.8;
    vec3 cloud = mix(shade, bright, lit) + uSunColor * uSun * pow(towardsSun, 8.0) * 0.5;
    col = mix(col, cloud, cover * smoothstep(0.0, 0.1, dir.y));

    gl_FragColor = vec4(col, uDistance);
  }
`;

export interface Sky {
  readonly mesh: Mesh;
  update(seconds: number, atmosphere: Atmosphere): void;
}

/** A dome that stays centred on the camera and paints the sky of an atmosphere. */
export function createSky(distance = 3500): Sky {
  const material = new ShaderMaterial({
    uniforms: {
      uZenith: { value: new Color() },
      uHorizon: { value: new Color() },
      uSunDirection: { value: new Vector3(0, 1, 0) },
      uSunColor: { value: new Color() },
      uSun: { value: 0 },
      uNight: { value: 0 },
      uClouds: { value: 0 },
      uTime: { value: 0 },
      uDistance: { value: distance },
    },
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    side: BackSide,
    depthWrite: false,
  });
  const dome = new Mesh(new SphereGeometry(distance, 32, 16), material);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  const uniforms = material.uniforms;

  return {
    mesh: dome,
    update(seconds, atmosphere) {
      uniforms.uZenith.value.copy(atmosphere.zenith);
      uniforms.uHorizon.value.copy(atmosphere.horizon);
      uniforms.uSunDirection.value.copy(atmosphere.sunDirection);
      uniforms.uSunColor.value.copy(atmosphere.sunColor);
      uniforms.uSun.value = atmosphere.sunStrength;
      uniforms.uNight.value = atmosphere.night;
      uniforms.uClouds.value = atmosphere.clouds;
      uniforms.uTime.value = seconds;
    },
  };
}

export interface Daylight {
  readonly sun: DirectionalLight;
  readonly ambient: HemisphereLight;
  readonly fog: FogExp2;
  update(atmosphere: Atmosphere): void;
}

/**
 * Sun, sky light and haze for a scene, driven by an atmosphere. The sun casts
 * shadows over a square of side 2 x `reach` in front of the window.
 */
export function createDaylight(scene: Scene, reach = 60): Daylight {
  const sun = new DirectionalLight();
  const ambient = new HemisphereLight();
  const fog = new FogExp2(0xffffff, 0.001);
  const focus = new Vector3(0, 0, -reach * 0.75);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const frustum = sun.shadow.camera;
  frustum.left = -reach;
  frustum.right = reach;
  frustum.top = reach;
  frustum.bottom = -reach;
  frustum.near = 1;
  frustum.far = 4 * reach + 200;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.06;
  sun.target.position.copy(focus);
  scene.add(sun, sun.target, ambient);
  scene.fog = fog;

  return {
    sun,
    ambient,
    fog,
    update(atmosphere) {
      sun.position
        .copy(atmosphere.sunDirection)
        .multiplyScalar(2 * reach + 100)
        .add(focus);
      sun.color.copy(atmosphere.sunColor);
      sun.intensity = 3.2 * atmosphere.sunStrength;
      // No sun, no shadow pass.
      sun.visible = sun.intensity > 0.02;
      ambient.color.copy(atmosphere.zenith).lerp(atmosphere.horizon, 0.5);
      ambient.groundColor.copy(atmosphere.horizon).multiplyScalar(0.35);
      ambient.intensity = 0.25 + 2.2 * atmosphere.daylight;
      fog.color.copy(atmosphere.horizon);
      fog.density = atmosphere.hazeDensity;
    },
  };
}

// ---------------------------------------------------------------------------
// Rain and snow

const FALL_VERTEX = /* glsl */ `
  attribute vec4 aSeed;

  uniform float uTime;
  uniform float uAmount;
  uniform vec3 uVolume; // width, height, depth of the box the weather fills
  uniform vec2 uSize; // of one streak or flake
  uniform float uSpeed;
  uniform float uDrift;

  varying vec2 vUv;
  varying float vBehindPane;

  void main() {
    vUv = uv;
    float fall = fract(aSeed.y - uTime * uSpeed * (0.7 + 0.6 * aSeed.w) / uVolume.y);
    vec3 centre = vec3(
      (aSeed.x - 0.5) * uVolume.x + uDrift * sin(uTime * 0.7 + aSeed.w * 40.0),
      (fall - 0.4) * uVolume.y,
      -0.35 - aSeed.z * aSeed.z * uVolume.z
    );
    vec3 world = centre + vec3(position.xy * uSize * (0.6 + 0.8 * aSeed.w), 0.0);
    vBehindPane = -world.z;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
    // Only part of the particles fall when the weather is light.
    if (aSeed.w > uAmount) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

const FALL_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uRound;

  varying vec2 vUv;
  varying float vBehindPane;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    if (uRound > 0.5 && dot(p, p) > 1.0) discard;
    float soft = uRound > 0.5 ? 1.0 : (1.0 - abs(p.x)) * (1.0 - p.y * p.y);
    gl_FragColor = vec4(uColor * soft, vBehindPane);
  }
`;

export interface Precipitation {
  readonly group: Object3D;
  update(seconds: number, atmosphere: Atmosphere): void;
}

/** Rain streaks and snow flakes falling in front of the window. */
export function createPrecipitation(): Precipitation {
  const group = new Object3D();
  const random = mulberry32(77);

  const build = (count: number, uniforms: Record<string, { value: unknown }>, opaque: boolean) => {
    const geometry = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(1, 1);
    geometry.index = quad.index;
    geometry.setAttribute("position", quad.getAttribute("position"));
    geometry.setAttribute("uv", quad.getAttribute("uv"));
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = random();
    geometry.setAttribute("aSeed", new InstancedBufferAttribute(seeds, 4));
    geometry.instanceCount = count;

    const material = new ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uAmount: { value: 0 },
        uColor: { value: new Color() },
        ...uniforms,
      },
      vertexShader: FALL_VERTEX,
      fragmentShader: FALL_FRAGMENT,
      ...(opaque ? {} : ADDITIVE),
    });
    const particles = new Mesh(geometry, material);
    particles.frustumCulled = false;
    group.add(particles);
    return particles;
  };

  const rain = build(
    5000,
    {
      uVolume: { value: new Vector3(40, 14, 45) },
      uSize: { value: [0.008, 0.6] },
      uSpeed: { value: 9 },
      uDrift: { value: 0.02 },
      uRound: { value: 0 },
    },
    false,
  );
  // Flakes are opaque, so the near ones stay crisp through the pane.
  const snow = build(
    5000,
    {
      uVolume: { value: new Vector3(40, 14, 50) },
      uSize: { value: [0.024, 0.024] },
      uSpeed: { value: 0.9 },
      uDrift: { value: 0.28 },
      uRound: { value: 1 },
    },
    true,
  );
  const rainUniforms = (rain.material as ShaderMaterial).uniforms;
  const snowUniforms = (snow.material as ShaderMaterial).uniforms;

  return {
    group,
    update(seconds, atmosphere) {
      const light = 0.12 + 0.88 * atmosphere.daylight;
      rain.visible = atmosphere.rain > 0.01;
      rainUniforms.uTime.value = seconds;
      rainUniforms.uAmount.value = atmosphere.rain;
      rainUniforms.uColor.value.setRGB(0.5, 0.56, 0.62).multiplyScalar(0.3 * light);
      snow.visible = atmosphere.snow > 0.01;
      snowUniforms.uTime.value = seconds;
      snowUniforms.uAmount.value = atmosphere.snow;
      snowUniforms.uColor.value.setScalar(0.95 * light);
    },
  };
}

// ---------------------------------------------------------------------------
// Halos around lights

const HALO_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vColor;

  void main() {
    vUv = uv;
    vColor = instanceColor;
    // The disc always faces the eye, wherever the light is.
    vec4 centre = viewMatrix * modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float size = length(instanceMatrix[0].xyz);
    gl_Position = projectionMatrix * (centre + vec4(position.xy * size, 0.0, 0.0));
  }
`;

const HALO_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vColor;

  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float glow = pow(max(1.0 - d, 0.0), 2.6);
    gl_FragColor = vec4(vColor * glow, 1.0);
  }
`;

export interface Halos {
  readonly mesh: InstancedMesh;
  /** Places halo `index`; a black colour hides it. */
  set(index: number, x: number, y: number, z: number, size: number, color: Color): void;
  commit(): void;
}

/** Soft discs of light for lamps, headlights and signs. */
export function createHalos(count: number): Halos {
  const material = new ShaderMaterial({
    vertexShader: HALO_VERTEX,
    fragmentShader: HALO_FRAGMENT,
    ...ADDITIVE,
  });
  const halos = new InstancedMesh(new PlaneGeometry(1, 1), material, count);
  halos.frustumCulled = false;
  halos.renderOrder = 5;
  const dummy = new Object3D();
  const black = new Color(0, 0, 0);
  for (let i = 0; i < count; i++) {
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    halos.setMatrixAt(i, dummy.matrix);
    halos.setColorAt(i, black);
  }

  return {
    mesh: halos,
    set(index, x, y, z, size, color) {
      if (index >= count) return;
      dummy.position.set(x, y, z);
      dummy.scale.setScalar(size);
      dummy.updateMatrix();
      halos.setMatrixAt(index, dummy.matrix);
      halos.setColorAt(index, color);
    },
    commit() {
      halos.instanceMatrix.needsUpdate = true;
      if (halos.instanceColor) halos.instanceColor.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------------------
// Land

/** Paints a whole geometry one colour, so that parts can be merged into one. */
export function tinted(geometry: BufferGeometry, color: string): BufferGeometry {
  const tint = new Color(color);
  const count = geometry.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) tint.toArray(colors, i * 3);
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  return geometry.index ? geometry.toNonIndexed() : geometry;
}

interface TerrainOptions {
  width: number;
  depth: number;
  columns: number;
  rows: number;
  /** Centre of the sheet. */
  x: number;
  z: number;
  height: (x: number, z: number) => number;
  /** Tints a point of the ground; `level` is 1 on flat ground, 0 on a cliff. */
  colour: (out: Color, x: number, z: number, y: number, level: number) => void;
  /** Detail multiplied over the tint, repeating every `tile` metres. */
  map?: Texture;
  tile?: number;
}

/** A sheet of ground raised into relief and tinted point by point. */
export function createTerrain(options: TerrainOptions): Mesh {
  const { width, depth, columns, rows, height, colour, map, tile = 4 } = options;
  const geometry = new PlaneGeometry(width, depth, columns, rows);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(options.x, 0, options.z);
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    position.setY(i, height(x, z));
    uv.setXY(i, x / tile, z / tile);
  }
  geometry.computeVertexNormals();
  const normal = geometry.getAttribute("normal");
  const colors = new Float32Array(position.count * 3);
  const tint = new Color();
  for (let i = 0; i < position.count; i++) {
    colour(tint, position.getX(i), position.getZ(i), position.getY(i), normal.getY(i));
    tint.toArray(colors, i * 3);
  }
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  const ground = new Mesh(
    geometry,
    behindPane(new MeshLambertMaterial({ vertexColors: true, map: map ?? null })),
  );
  ground.receiveShadow = true;
  ground.frustumCulled = false;
  return ground;
}
