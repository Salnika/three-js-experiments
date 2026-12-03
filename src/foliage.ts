import {
  BackSide,
  BoxGeometry,
  Color,
  DoubleSide,
  Euler,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NoBlending,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector2,
  Vector3,
} from "three";

/** Depth (world units) of the outdoor backdrop behind the glass. */
export const BACKDROP_DEPTH = 0.9;
/** How far the backdrop and the plants extend past the pane, to feed the parallax. */
const BACKDROP_MARGIN_X = 1.2;
const BACKDROP_MARGIN_Y = 1.0;
const FOLIAGE_MARGIN = 0.9;

/** Shared by the backdrop and by the leaves, which fade towards it with depth. */
const BACKDROP_GLSL = /* glsl */ `
  uniform vec2 uPaneSize;
  uniform vec3 uBgPale;
  uniform vec3 uBgDeep;
  uniform vec3 uBgShade;

  // Colour of the outdoors behind the point (x, y) of the pane's plane.
  vec3 backdrop(vec2 world) {
    vec2 s = world / uPaneSize + 0.5;
    float wobble = 0.05 * sin(s.y * 4.7 + 0.6) + 0.025 * sin(s.y * 11.0 + 2.0);
    float m = smoothstep(0.08, 0.5, s.x + wobble + (0.5 - s.y) * 0.14);
    vec3 dark = mix(uBgDeep, uBgShade, smoothstep(0.1, 0.95, s.y + (s.x - 0.5) * 0.5));
    vec3 pale = uBgPale * (0.84 + 0.16 * clamp(s.y, 0.0, 1.0));
    return mix(pale, dark, m);
  }
`;

const LEAF_VERTEX = /* glsl */ `
  attribute vec3 aOrigin;
  attribute vec4 aQuat;
  attribute vec4 aShape; // length, width ratio, curl, fold
  attribute vec4 aAnim; // vine phase, sway amplitude, leaf phase, press offset
  attribute vec2 aTint; // palette position, brightness

  uniform float uTime;
  uniform float uWind;

  varying vec2 vLeafUv;
  varying vec3 vWorld;
  varying vec2 vTint;

  vec3 rotate(vec4 q, vec3 v) {
    return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
  }

  void main() {
    float u = uv.x * 2.0 - 1.0;
    float v = uv.y;
    float len = aShape.x;
    float wid = aShape.x * aShape.y;

    float flutter = sin(uTime * 1.9 + aAnim.z) * 0.5 + sin(uTime * 3.1 + aAnim.z * 1.7) * 0.25;
    flutter *= min(uWind, 2.0);

    // Bend the blade along a circular arc, then cup it around the midrib.
    float curl = aShape.z + flutter * 0.12;
    curl = abs(curl) < 0.01 ? 0.01 : curl;
    float a = curl * v;
    vec3 p = vec3(u * 0.5 * wid, sin(a) / curl * len, -(1.0 - cos(a)) / curl * len);
    p += vec3(0.0, sin(a), cos(a)) * (aShape.w * abs(u) * wid * 0.5);

    float roll = flutter * 0.2;
    float cr = cos(roll);
    float sr = sin(roll);
    p.xz = vec2(cr * p.x - sr * p.z, sr * p.x + cr * p.z);

    float gust = 0.6 + 0.4 * sin(uTime * 0.23 + aOrigin.x * 1.7);
    vec3 sway = vec3(1.0, 0.2, 0.45) * sin(uTime * 0.8 + aAnim.x + aOrigin.y * 2.5)
      + vec3(0.25, 0.1, 0.9) * sin(uTime * 0.47 + aAnim.x * 1.9);

    vec3 world = aOrigin + sway * (aAnim.y * gust * uWind) + rotate(aQuat, p);
    // Leaves that reach the pane flatten against it.
    world.z = min(world.z, -aAnim.w);

    vLeafUv = vec2(u, v);
    vWorld = world;
    vTint = aTint;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const LEAF_FRAGMENT = /* glsl */ `
  uniform vec3 uLight;
  uniform float uLamp;
  uniform float uFog;
  uniform vec3 uLeafDeep;
  uniform vec3 uLeafMid;
  uniform vec3 uLeafBright;
  uniform vec3 uLeafPale;

  varying vec2 vLeafUv;
  varying vec3 vWorld;
  varying vec2 vTint;

  ${BACKDROP_GLSL}

  void main() {
    float u = vLeafUv.x;
    float v = vLeafUv.y;
    float outline = pow(sin(3.14159265 * pow(v, 0.62)), 0.72);
    if (abs(u) > outline) discard;

    float t = vTint.x;
    vec3 base = mix(uLeafDeep, uLeafMid, smoothstep(0.0, 0.45, t));
    base = mix(base, uLeafBright, smoothstep(0.4, 0.85, t));
    base = mix(base, uLeafPale, smoothstep(0.88, 1.0, t));

    float rib = 1.0 - smoothstep(0.0, 0.07, abs(u));
    float veins = sin((v - abs(u) * 0.45) * 46.0);
    base *= 1.0 + rib * 0.3 + veins * 0.04;
    base *= 0.8 + 0.25 * v;
    base *= 1.0 + 0.2 * smoothstep(0.6, 1.0, abs(u) / max(outline, 0.001));

    vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    if (n.z < 0.0) n = -n;
    float sky = 0.5 + 0.5 * dot(n, normalize(vec3(-0.35, 0.8, 0.5)));
    vec3 toLight = uLight - vWorld;
    float ld = dot(toLight, toLight);
    float lamp = max(dot(n, toLight * inversesqrt(ld)), 0.0) * (uLight.z * uLight.z) / ld;
    vec3 col = base * ((0.28 + 0.62 * sky) * vTint.y + lamp * 0.9 * uLamp);

    float d = max(-vWorld.z, 0.0);
    col = mix(col, backdrop(vWorld.xy), 1.0 - exp(-d * uFog));

    // Alpha carries the distance behind the glass for the frosting pass.
    gl_FragColor = vec4(col, d);
  }
`;

const BACKDROP_VERTEX = /* glsl */ `
  varying vec3 vWorld;

  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const BACKDROP_FRAGMENT = /* glsl */ `
  varying vec3 vWorld;
  ${BACKDROP_GLSL}

  void main() {
    gl_FragColor = vec4(backdrop(vWorld.xy), max(-vWorld.z, 0.0));
  }
`;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

interface LeafBuffers {
  origin: number[];
  quat: number[];
  shape: number[];
  anim: number[];
  tint: number[];
}

/** Lays vines of small leaves out behind a pane of the given size. */
function generateLeaves(width: number, height: number): LeafBuffers {
  const rand = mulberry32(20261111);
  const halfW = width / 2;
  const halfH = height / 2;
  const buffers: LeafBuffers = { origin: [], quat: [], shape: [], anim: [], tint: [] };
  const q = new Quaternion();
  const e = new Euler();

  const addLeaf = (
    x: number,
    y: number,
    z: number,
    angle: number,
    vinePhase: number,
    swayAmp: number,
    front: boolean,
  ) => {
    const nx = x / halfW;
    const pitch = (rand() - 0.4) * 1.3;
    const roll = (rand() - 0.5) * 1.2;
    e.set(pitch, roll, angle - Math.PI / 2, "ZXY");
    q.setFromEuler(e);

    const length = (0.042 + rand() * 0.034) * (front ? 1.08 : 1);
    const sun = 0.5 + 0.5 * Math.sin(x * 3.1 + 0.8) * Math.cos(y * 4.3 - 1.1);
    let tone = rand() ** 1.5 * 0.6 + sun * 0.34 + nx * 0.06;
    // Leaves against the pale side read as darker silhouettes.
    if (front && nx < 0.1) tone *= 0.45;

    buffers.origin.push(x, y, z);
    buffers.quat.push(q.x, q.y, q.z, q.w);
    buffers.shape.push(length, 0.72 + rand() * 0.2, -0.2 + rand(), -0.15 + rand() * 0.55);
    buffers.anim.push(vinePhase, swayAmp, rand() * Math.PI * 2, 0.003 + rand() * 0.006);
    buffers.tint.push(clamp01(tone), 0.8 + rand() * 0.4);
  };

  // Vines start out of sight, below and to the right of the pane, far enough
  // that a slanted view through the glass never finds where they begin.
  const vines = Math.round(60 * height + 30 * width);
  for (let i = 0; i < vines; i++) {
    const fromRight = rand() < 0.42;
    let x: number;
    let y: number;
    let heading: number;
    let hidden: number;
    if (fromRight) {
      hidden = rand() * FOLIAGE_MARGIN;
      x = halfW + 0.03 + hidden;
      y = halfH * (-2 + rand() * 2.7);
      heading = Math.PI * (0.8 + rand() * 0.45);
    } else {
      hidden = rand() * 0.6;
      x = -0.35 * halfW + rand() * (1.35 * halfW + FOLIAGE_MARGIN);
      y = -halfH - 0.12 - hidden;
      heading = Math.PI * (0.42 + rand() * 0.38);
    }

    const front = rand() < 0.18;
    let z = front ? -(0.012 + rand() * 0.07) : -(0.04 + 0.55 * rand() ** 1.5);
    const step = 0.028 + rand() * 0.012;
    const lead = Math.round(hidden / step);
    const steps = lead + Math.round((14 + rand() * 34) * height);
    const vinePhase = rand() * Math.PI * 2;
    let side = rand() < 0.5 ? 1 : -1;

    for (let s = 0; s < steps; s++) {
      const along = Math.max(0, s - lead) / (steps - lead);
      heading += (rand() - 0.5) * 0.55;
      heading += (Math.PI * 0.72 - heading) * 0.04;
      x += Math.cos(heading) * step;
      y += Math.sin(heading) * step;
      z = Math.min(-0.004, Math.max(-0.65, z + (rand() - 0.5) * 0.03));

      // Sparser towards the tips and towards the pale side of the pane.
      const leftness = clamp01((0.2 - x / halfW) / 1.1);
      const skip = 0.12 + 0.45 * along + 0.35 * leftness;
      const count = rand() < 0.35 ? 2 : 1;
      for (let k = 0; k < count; k++) {
        if (rand() < skip) continue;
        side = -side;
        const perp = heading + (side * Math.PI) / 2;
        const droop = -Math.PI / 2;
        const angle = perp + (droop - perp) * 0.25 + (rand() - 0.5) * 1.3;
        const swayAmp = (0.004 + 0.02 * along) * (0.6 + 0.8 * rand());
        addLeaf(
          x + Math.cos(perp) * 0.012,
          y + Math.sin(perp) * 0.012,
          z - rand() * 0.02,
          angle,
          vinePhase,
          swayAmp,
          front,
        );
      }
    }
  }

  // A deep, heavily diffused mass of foliage on the dark side.
  const filler = Math.round(1150 * width * height);
  for (let i = 0; i < filler; i++) {
    const x = -0.25 * halfW + rand() * (1.25 * halfW + FOLIAGE_MARGIN);
    const y = halfH * (-2.6 + rand() ** 1.3 * 3.7);
    const density = clamp01((x / halfW + 0.3) / 0.9) * clamp01(1.1 - (y / height + 0.6) * 0.75);
    if (rand() > density) continue;
    addLeaf(
      x,
      y,
      -(0.28 + rand() * 0.4),
      rand() * Math.PI * 2,
      rand() * Math.PI * 2,
      0.006 + rand() * 0.012,
      false,
    );
  }

  return buffers;
}

export interface Foliage {
  /** A box closing the outdoors off behind the pane, seen from inside. */
  readonly backdrop: Mesh;
  readonly leaves: Mesh;
  /** Live settings of the plants: wind, depth haze, palette. */
  readonly uniforms: ShaderMaterial["uniforms"];
  /** Position of the lamp in front of the pane, shared with the glass pass. */
  readonly light: Vector3;
  setTime(seconds: number): void;
  /** Fits the backdrop and the plants to a pane of the given size. */
  layout(width: number, height: number): void;
}

export function createFoliage(): Foliage {
  const shared = {
    uTime: { value: 0 },
    uWind: { value: 1 },
    uPaneSize: { value: new Vector2(1, 1) },
    uLight: { value: new Vector3(0, 0.2, 0.28) },
    uLamp: { value: 1 },
    uBgPale: { value: new Color("#cfcbbd") },
    uBgDeep: { value: new Color("#17401a") },
    uBgShade: { value: new Color("#020503") },
  };

  // A unit box hanging behind z = 0; only its inner faces are drawn.
  const backdropGeometry = new BoxGeometry(1, 1, 1);
  backdropGeometry.translate(0, 0, -0.5);
  const backdrop = new Mesh(
    backdropGeometry,
    new ShaderMaterial({
      uniforms: shared,
      vertexShader: BACKDROP_VERTEX,
      fragmentShader: BACKDROP_FRAGMENT,
      side: BackSide,
      blending: NoBlending,
    }),
  );
  backdrop.frustumCulled = false;

  const blade = new PlaneGeometry(1, 1, 4, 6);
  blade.translate(0, 0.5, 0);

  const leafMaterial = new ShaderMaterial({
    uniforms: {
      ...shared,
      uFog: { value: 1.7 },
      uLeafDeep: { value: new Color("#0f250f") },
      uLeafMid: { value: new Color("#2f7622") },
      uLeafBright: { value: new Color("#8ac23a") },
      uLeafPale: { value: new Color("#c5cf78") },
    },
    vertexShader: LEAF_VERTEX,
    fragmentShader: LEAF_FRAGMENT,
    side: DoubleSide,
    blending: NoBlending,
  });

  const leaves = new Mesh(new InstancedBufferGeometry(), leafMaterial);
  leaves.frustumCulled = false;

  const layout = (width: number, height: number) => {
    shared.uPaneSize.value.set(width, height);
    backdrop.scale.set(
      width + 2 * BACKDROP_MARGIN_X,
      height + 2 * BACKDROP_MARGIN_Y,
      BACKDROP_DEPTH,
    );

    const buffers = generateLeaves(width, height);
    const geometry = new InstancedBufferGeometry();
    geometry.index = blade.index;
    geometry.setAttribute("position", blade.getAttribute("position"));
    geometry.setAttribute("uv", blade.getAttribute("uv"));
    const instanced = (data: number[], size: number) =>
      new InstancedBufferAttribute(new Float32Array(data), size);
    geometry.setAttribute("aOrigin", instanced(buffers.origin, 3));
    geometry.setAttribute("aQuat", instanced(buffers.quat, 4));
    geometry.setAttribute("aShape", instanced(buffers.shape, 4));
    geometry.setAttribute("aAnim", instanced(buffers.anim, 4));
    geometry.setAttribute("aTint", instanced(buffers.tint, 2));
    geometry.instanceCount = buffers.origin.length / 3;

    leaves.geometry.dispose();
    leaves.geometry = geometry;
  };

  return {
    backdrop,
    leaves,
    uniforms: leafMaterial.uniforms,
    light: shared.uLight.value,
    setTime: (seconds) => {
      shared.uTime.value = seconds;
    },
    layout,
  };
}
