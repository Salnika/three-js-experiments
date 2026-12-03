import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from "three";
import type { BufferGeometry, Camera, Material } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const UV_VERTEX = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

function mesh(geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0): Mesh {
  const object = new Mesh(geometry, material);
  object.position.set(x, y, z);
  object.castShadow = true;
  object.receiveShadow = true;
  return object;
}

const matte = (color: string, roughness = 0.8, metalness = 0) =>
  new MeshStandardMaterial({ color, roughness, metalness });

/** A rod lying along +x. */
function rod(radius: number, length: number, sides = 12) {
  const geometry = new CylinderGeometry(radius, radius, length, sides);
  geometry.rotateZ(-Math.PI / 2);
  return geometry;
}

/** A disc-shaped part facing +z, such as a knob on a front panel. */
function dial(radius: number, depth: number, sides = 24) {
  const geometry = new CylinderGeometry(radius, radius, depth, sides);
  geometry.rotateX(Math.PI / 2);
  return geometry;
}

// ---------------------------------------------------------------------------
// Cigarette smoke

const SMOKE_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColor;

  varying vec2 vUv;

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
    for (int i = 0; i < 4; i++) {
      value += amplitude * noise(p);
      p = p * 2.03 + 17.0;
      amplitude *= 0.5;
    }
    return value;
  }

  void main() {
    float h = vUv.y;
    float x = vUv.x * 2.0 - 1.0;

    // A thin, steady thread above the ember that loosens, wanders and
    // spreads as it climbs.
    float loosen = smoothstep(0.06, 0.55, h);
    float sway = loosen * (
      0.2 * sin(h * 5.0 - uTime * 0.55)
      + 0.09 * sin(h * 11.0 - uTime * 1.3 + 1.7)
      + 0.3 * (fbm(vec2(h * 2.2 - uTime * 0.22, 3.0)) - 0.5)
    );
    float width = mix(0.014, 0.26, pow(h, 1.3));
    float d = (x - sway) / width;
    float core = exp(-d * d);

    float wisps = fbm(vec2(x * 2.5 - sway * 2.0, h * 6.0 - uTime * 0.45));
    float curls = fbm(vec2(x * 7.0 + wisps * 1.5, h * 14.0 - uTime * 0.9));
    float density = core * mix(1.0, wisps * 1.7 * (0.45 + curls), loosen);

    float fade = smoothstep(0.0, 0.02, h) * (1.0 - smoothstep(0.5, 1.0, h));
    float alpha = clamp(density * fade * uOpacity * mix(1.0, 0.4, h), 0.0, 1.0);
    gl_FragColor = vec4(uColor * (0.75 + 0.5 * wisps), alpha);
  }
`;

export interface Smoke {
  readonly object: Mesh;
  /** Turns the plume to face the camera and advances it. */
  update(seconds: number, camera: Camera): void;
}

/** A plume rising from its origin; add it to an unrotated parent. */
export function createSmoke(): Smoke {
  const height = 0.8;
  const geometry = new PlaneGeometry(0.28, height);
  geometry.translate(0, height / 2, 0);
  const material = new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.65 },
      uColor: { value: new Color(0.5, 0.56, 0.64) },
    },
    vertexShader: UV_VERTEX,
    fragmentShader: SMOKE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  const object = new Mesh(geometry, material);

  return {
    object,
    update(seconds, camera) {
      material.uniforms.uTime.value = seconds;
      object.rotation.y = Math.atan2(
        camera.position.x - object.position.x,
        camera.position.z - object.position.z,
      );
    },
  };
}

// ---------------------------------------------------------------------------
// Ashtray

export interface Ashtray {
  readonly group: Group;
  /** Where the lit cigarette burns, in the ashtray's own coordinates. */
  readonly ember: Vector3;
}

/** A heavy amber ashtray with ash, two stubs and a cigarette left burning. */
export function createAshtray(): Ashtray {
  const group = new Group();
  const profile: [number, number][] = [
    [0, 0],
    [0.058, 0],
    [0.066, 0.006],
    [0.068, 0.026],
    [0.064, 0.03],
    [0.054, 0.03],
    [0.05, 0.026],
    [0.046, 0.009],
    [0, 0.007],
  ];
  const amber = new MeshPhysicalMaterial({
    color: "#4a2408",
    roughness: 0.07,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
  });
  group.add(
    mesh(
      new LatheGeometry(
        profile.map(([radius, y]) => new Vector2(radius, y)),
        48,
      ),
      amber,
    ),
    mesh(new CylinderGeometry(0.045, 0.045, 0.003, 32), matte("#8b8883", 1), 0, 0.0095),
  );

  const paper = matte("#ebe8df", 0.85);
  const filter = matte("#c58a4a", 0.8);
  const ash = matte("#7d7b78", 1);

  // Stubbed-out ends lying in the ash.
  const stubs = [
    { x: -0.014, z: 0.016, turn: 0.7 },
    { x: 0.012, z: -0.02, turn: -1.9 },
  ];
  for (const { x, z, turn } of stubs) {
    const stub = new Group();
    stub.add(
      mesh(rod(0.004, 0.02), filter, 0.004),
      mesh(rod(0.0038, 0.007), paper, -0.0095),
      mesh(rod(0.0036, 0.003), matte("#2c2a28", 1), -0.0145),
    );
    stub.position.set(x, 0.015, z);
    stub.rotation.set(0, turn, 0.08);
    group.add(stub);
  }

  // The lit one rests on the rim, its tip hanging over the bowl.
  const cigarette = new Group();
  const emberGlow = new MeshBasicMaterial({ color: new Color(6, 1.6, 0.25) });
  cigarette.add(
    mesh(rod(0.004, 0.022), filter, 0.021),
    mesh(rod(0.004, 0.04), paper, -0.01),
    mesh(rod(0.0039, 0.002), emberGlow, -0.031),
    mesh(rod(0.0037, 0.007), ash, -0.0355),
  );
  cigarette.position.set(0.047, 0.036, 0);
  cigarette.rotation.z = 0.18;
  group.add(cigarette);

  const ember = new Vector3(-0.031, 0, 0).applyAxisAngle(new Vector3(0, 0, 1), 0.18);
  ember.add(cigarette.position);
  return { group, ember };
}

// ---------------------------------------------------------------------------
// Oscilloscope

const SCREEN_FRAGMENT = /* glsl */ `
  uniform float uTime;

  varying vec2 vUv;

  // Brightness of a beam of the given width drawn along a curve that is at
  // height y, with the given slope, straight above or below p.
  float beam(vec2 p, float y, float slope, float width) {
    float d = abs(p.y - y) / sqrt(1.0 + slope * slope);
    return exp(-d * d / (width * width));
  }

  void main() {
    // The graticule has 10 by 8 divisions.
    vec2 p = (vUv - 0.5) * vec2(10.0, 8.0);
    vec2 q = abs(vUv - 0.5) * 2.0;
    float inside = 1.0 - smoothstep(0.9, 1.0, pow(pow(q.x, 6.0) + pow(q.y, 6.0), 1.0 / 6.0));

    vec2 toLine = abs(fract(p + 0.5) - 0.5);
    float grid = 1.0 - smoothstep(0.0, 0.035, min(toLine.x, toLine.y));
    vec2 toTick = abs(fract(p * 5.0 + 0.5) - 0.5) / 5.0;
    float ticks = (1.0 - smoothstep(0.0, 0.02, toTick.x)) * step(abs(p.y), 0.13)
      + (1.0 - smoothstep(0.0, 0.02, toTick.y)) * step(abs(p.x), 0.13);

    // A triggered sine with a third harmonic riding on it; the amplitude
    // breathes and the trigger point wanders a little.
    float k = 1.35;
    float amplitude = 2.2 + 0.35 * sin(uTime * 0.5);
    float angle = p.x * k + 0.25 * sin(uTime * 0.7);
    float ripple = angle * 3.0 + uTime * 1.3;
    float y = amplitude * sin(angle) + 0.35 * sin(ripple);
    float slope = amplitude * k * cos(angle) + 1.05 * k * cos(ripple);
    float trace = beam(p, y, slope, 0.05) + 0.25 * beam(p, y, slope, 0.18);

    vec3 col = vec3(0.004, 0.012, 0.008);
    col += vec3(0.03, 0.075, 0.045) * (grid + 0.6 * ticks);
    col += vec3(0.25, 1.0, 0.45) * trace * 3.5;
    // The curved glass picks up a little of the window.
    col += vec3(0.02, 0.025, 0.022) * smoothstep(0.2, 0.95, vUv.y);
    gl_FragColor = vec4(col * inside, 1.0);
  }
`;

const SCOPE_WIDTH = 0.3;
const SCOPE_HEIGHT = 0.18;
const SCOPE_DEPTH = 0.3;
const PANEL_WIDTH = SCOPE_WIDTH - 0.016;
const PANEL_HEIGHT = SCOPE_HEIGHT - 0.016;
/** Centre and size of the screen on the front panel, as fractions of it. */
const SCREEN = { u: 0.25, v: 0.53, width: 0.41, height: 0.56 };

interface Control {
  u: number;
  v: number;
  label: string;
  kind: "large" | "small" | "socket" | "switch";
}

const CONTROLS: Control[] = [
  { u: 0.57, v: 0.84, label: "POSITION", kind: "small" },
  { u: 0.75, v: 0.84, label: "POSITION", kind: "small" },
  { u: 0.92, v: 0.84, label: "POSITION", kind: "small" },
  { u: 0.57, v: 0.56, label: "VOLTS/DIV", kind: "large" },
  { u: 0.75, v: 0.56, label: "VOLTS/DIV", kind: "large" },
  { u: 0.92, v: 0.56, label: "TIME/DIV", kind: "large" },
  { u: 0.57, v: 0.32, label: "AC GND DC", kind: "switch" },
  { u: 0.75, v: 0.32, label: "AC GND DC", kind: "switch" },
  { u: 0.92, v: 0.32, label: "LEVEL", kind: "small" },
  { u: 0.57, v: 0.12, label: "CH 1", kind: "socket" },
  { u: 0.75, v: 0.12, label: "CH 2", kind: "socket" },
  { u: 0.92, v: 0.12, label: "EXT TRIG", kind: "socket" },
  { u: 0.12, v: 0.12, label: "INTEN", kind: "small" },
  { u: 0.27, v: 0.12, label: "FOCUS", kind: "small" },
];

/** The printed face of the instrument: labels, scales and the screen bezel. */
function panelTexture(): CanvasTexture {
  const scale = 3600;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(PANEL_WIDTH * scale);
  canvas.height = Math.round(PANEL_HEIGHT * scale);
  const { width, height } = canvas;
  const ctx = canvas.getContext("2d")!;
  const ink = "#23272b";

  ctx.fillStyle = "#d3cfc3";
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 700; i++) {
    ctx.globalAlpha = 0.02 + Math.random() * 0.04;
    ctx.fillStyle = Math.random() < 0.5 ? "#fff" : "#6e6a5f";
    ctx.fillRect(Math.random() * width, Math.random() * height, 1 + Math.random() * 3, 1);
  }
  ctx.globalAlpha = 1;

  // Bezel around the screen.
  const bezel = 0.035 * width;
  const screenW = SCREEN.width * width;
  const screenH = SCREEN.height * height;
  ctx.fillStyle = "#1a1c1d";
  ctx.beginPath();
  ctx.roundRect(
    SCREEN.u * width - screenW / 2 - bezel,
    (1 - SCREEN.v) * height - screenH / 2 - bezel,
    screenW + 2 * bezel,
    screenH + 2 * bezel,
    bezel,
  );
  ctx.fill();

  // Frames grouping each channel and the time base.
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineWidth = 2;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const columns = [
    { u: 0.57, title: "CH 1" },
    { u: 0.75, title: "CH 2" },
    { u: 0.92, title: "TIME BASE" },
  ];
  for (const { u, title } of columns) {
    ctx.strokeRect((u - 0.075) * width, 0.035 * height, 0.15 * width, 0.9 * height);
    ctx.font = `bold ${Math.round(0.034 * height)}px sans-serif`;
    ctx.fillText(title, u * width, 0.075 * height);
  }

  for (const { u, v, label, kind } of CONTROLS) {
    const x = u * width;
    const y = (1 - v) * height;
    if (kind === "large" || kind === "small") {
      // Scale marks around the knob.
      const radius = (kind === "large" ? 0.021 : 0.0135) * scale;
      for (let mark = 0; mark <= 10; mark++) {
        const angle = Math.PI * (0.75 + (1.5 * mark) / 10);
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
        ctx.lineTo(x + Math.cos(angle) * radius * 1.22, y + Math.sin(angle) * radius * 1.22);
        ctx.stroke();
      }
    }
    const drop = kind === "large" ? 0.145 : kind === "small" ? 0.105 : 0.085;
    ctx.font = `${Math.round(0.03 * height)}px sans-serif`;
    ctx.fillText(label, x, y + drop * height);
  }

  ctx.textAlign = "left";
  ctx.font = `bold ${Math.round(0.042 * height)}px sans-serif`;
  ctx.fillText("OSCILLOSCOPE", 0.025 * width, 0.06 * height);
  ctx.font = `${Math.round(0.03 * height)}px sans-serif`;
  ctx.fillText("20 MHz", 0.31 * width, 0.062 * height);
  ctx.fillText("POWER", 0.385 * width, 0.88 * height);

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export interface Oscilloscope {
  /** Stands on y = 0, centred, its screen facing +z. */
  readonly group: Group;
  update(seconds: number): void;
}

/** An analogue bench oscilloscope with a live trace on its screen. */
export function createOscilloscope(): Oscilloscope {
  const group = new Group();
  const feet = 0.012;
  const centreY = feet + SCOPE_HEIGHT / 2;
  const front = SCOPE_DEPTH / 2;

  const casing = matte("#56636e", 0.55, 0.2);
  const dark = matte("#232527", 0.6);
  const knobPlastic = matte("#2c2e31", 0.45);
  const chrome = matte("#c2c5c8", 0.3, 0.9);

  group.add(
    mesh(
      new RoundedBoxGeometry(SCOPE_WIDTH, SCOPE_HEIGHT, SCOPE_DEPTH, 3, 0.008),
      casing,
      0,
      centreY,
      0,
    ),
    mesh(
      new PlaneGeometry(PANEL_WIDTH, PANEL_HEIGHT),
      new MeshStandardMaterial({ map: panelTexture(), roughness: 0.6, metalness: 0.1 }),
      0,
      centreY,
      front + 0.0004,
    ),
  );

  /** Position on the front panel of a point given as fractions of it. */
  const onPanel = (u: number, v: number, out = 0) =>
    [(u - 0.5) * PANEL_WIDTH, centreY + (v - 0.5) * PANEL_HEIGHT, front + out] as const;

  const screen = new ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: UV_VERTEX,
    fragmentShader: SCREEN_FRAGMENT,
  });
  const tube = new Mesh(
    new PlaneGeometry(SCREEN.width * PANEL_WIDTH, SCREEN.height * PANEL_HEIGHT),
    screen,
  );
  tube.position.set(...onPanel(SCREEN.u, SCREEN.v, 0.001));
  group.add(tube);

  for (const { u, v, kind } of CONTROLS) {
    if (kind === "large" || kind === "small") {
      const radius = kind === "large" ? 0.015 : 0.0095;
      const knob = new Group();
      knob.add(
        mesh(dial(radius, 0.015), knobPlastic, 0, 0, 0.0075),
        mesh(dial(radius * 0.72, 0.003), matte("#8f9499", 0.35, 0.7), 0, 0, 0.0165),
        mesh(
          new BoxGeometry(0.0012, radius * 0.9, 0.0012),
          matte("#f2f0e8", 0.5),
          0,
          radius * 0.5,
          0.0182,
        ),
      );
      knob.position.set(...onPanel(u, v));
      knob.rotation.z = (Math.random() - 0.5) * 4;
      group.add(knob);
    } else if (kind === "socket") {
      group.add(
        mesh(dial(0.0068, 0.014, 16), chrome, ...onPanel(u, v, 0.007)),
        mesh(dial(0.0035, 0.0145, 12), dark, ...onPanel(u, v, 0.0072)),
      );
    } else {
      const lever = mesh(
        new CylinderGeometry(0.0016, 0.0022, 0.014, 8),
        chrome,
        ...onPanel(u, v, 0.008),
      );
      lever.rotation.set(Math.PI / 2 - 0.5, 0, (Math.random() - 0.5) * 0.8);
      group.add(mesh(dial(0.0045, 0.004, 6), chrome, ...onPanel(u, v, 0.002)), lever);
    }
  }
  // Power lamp.
  const powerLamp = new Mesh(
    new SphereGeometry(0.0032, 12, 8),
    new MeshBasicMaterial({ color: new Color(5, 0.5, 0.2) }),
  );
  powerLamp.position.set(...onPanel(0.36, 0.12, 0.002));
  group.add(powerLamp);

  // Cooling slots on both sides, a carrying handle and rubber feet.
  for (const side of [-1, 1]) {
    for (let slot = 0; slot < 7; slot++) {
      group.add(
        mesh(
          new BoxGeometry(0.002, 0.006, SCOPE_DEPTH * 0.6),
          dark,
          side * (SCOPE_WIDTH / 2),
          centreY + 0.05 - slot * 0.014,
          -0.01,
        ),
      );
    }
    group.add(
      mesh(
        new BoxGeometry(0.012, 0.022, 0.014),
        dark,
        side * 0.085,
        feet + SCOPE_HEIGHT + 0.011,
        0,
      ),
    );
    for (const z of [-1, 1]) {
      group.add(
        mesh(
          new CylinderGeometry(0.011, 0.012, feet, 14),
          dark,
          side * (SCOPE_WIDTH / 2 - 0.035),
          feet / 2,
          z * (SCOPE_DEPTH / 2 - 0.04),
        ),
      );
    }
  }
  group.add(
    mesh(
      new RoundedBoxGeometry(0.19, 0.01, 0.022, 2, 0.004),
      dark,
      0,
      feet + SCOPE_HEIGHT + 0.026,
      0,
    ),
  );

  return {
    group,
    update(seconds) {
      screen.uniforms.uTime.value = seconds;
    },
  };
}
