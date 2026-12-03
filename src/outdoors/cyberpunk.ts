import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector3,
} from "three";
import { createBlocks, createFacade } from "./buildings.ts";
import { createCar, createLamps } from "./figures.ts";
import type { Facade } from "./buildings.ts";
import {
  ADDITIVE,
  Atmosphere,
  Batch,
  behindPane,
  box,
  canvas,
  createDaylight,
  createHalos,
  createPrecipitation,
  createSky,
  luminous,
  matte,
  mesh,
  mulberry32,
  pick,
  roomLight,
  texture,
} from "./kit.ts";
import type { Climate, Outdoor, Weather } from "./kit.ts";

const MAGENTA = new Color("#ff3fb4");
const CYAN = new Color("#35e0ff");
const AMBER = new Color("#ffb03a");
const VIOLET = new Color("#7a5cff");
const HAZE: Record<Weather, number> = {
  clear: 0.0011,
  cloudy: 0.0015,
  rain: 0.0024,
  snow: 0.0035,
  fog: 0.012,
};
/** Height of the streets, far below the window. */
const STREET = -150;

const SCREEN_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying float vBehindPane;
  varying float vDistance;

  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vBehindPane = -world.z;
    vDistance = distance(world.xyz, cameraPosition);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/** A giant advertising screen: columns of made-up glyphs over moving colour. */
const SCREEN_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  uniform vec3 uFirst;
  uniform vec3 uSecond;
  uniform vec3 uHazeColor;
  uniform float uHaze;

  varying vec2 vUv;
  varying float vBehindPane;
  varying float vDistance;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  void main() {
    float t = uTime * 0.35 + uSeed * 10.0;
    vec2 grid = vec2(5.0, 8.0);
    vec2 cell = floor(vUv * grid);
    vec2 f = fract(vUv * grid);
    // Each column reshuffles its glyphs at its own pace.
    float tick = floor(t * (1.0 + 3.0 * hash(vec2(cell.x, uSeed))));
    float present = step(0.4, hash(cell + tick * 0.37 + uSeed));
    float stroke = step(0.5, hash(cell * 7.0 + floor(f * 5.0) + tick));
    float framed = step(0.12, f.x) * step(f.x, 0.88) * step(0.12, f.y) * step(f.y, 0.88);
    float glyphs = present * stroke * framed;

    float sweep = 0.5 + 0.5 * sin(vUv.y * 6.0 - t * 2.0);
    vec3 col = mix(uFirst, uSecond, sweep) * (0.12 + 1.5 * glyphs);
    float band = 1.0 - smoothstep(0.1, 0.16, abs(fract(vUv.y - t * 0.2) - 0.5));
    col += uSecond * band * 0.7;
    col *= 0.85 + 0.15 * sin(vUv.y * 400.0);
    col *= 0.88 + 0.12 * step(0.2, hash(vec2(floor(t * 12.0), uSeed)));

    float haze = uHaze * vDistance;
    col = mix(uHazeColor, col * 2.6, exp(-haze * haze));
    gl_FragColor = vec4(col, vBehindPane);
  }
`;

/** A searchlight: a cone of light that fades along its length and its edge. */
const BEAM_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    // Brightest at the lamp, where v is 1, and spent by the far end.
    gl_FragColor = vec4(uColor * vUv.y * vUv.y, 1.0);
  }
`;

const WORDS = [
  "ホテル",
  "バー",
  "薬局",
  "電脳",
  "カラオケ",
  "酒場",
  "寿司",
  "夜市",
  "NOODLES",
  "HOTEL",
  "24H",
  "SYNTH",
  "BAR",
  "ゲーム",
];

/** A neon sign, drawn as white strokes to be tinted by the material. */
function signTexture(word: string, upright: boolean) {
  const letters = Array.from(word);
  const cell = 128;
  const { element, ctx } = canvas(
    upright ? cell : cell * letters.length,
    upright ? cell * letters.length : cell,
  );
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, element.width, element.height);
  ctx.fillStyle = "#fff";
  ctx.font = "bold 96px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  letters.forEach((letter, i) => {
    ctx.fillText(
      letter,
      upright ? cell / 2 : cell * (i + 0.5),
      upright ? cell * (i + 0.5) : cell / 2 + 4,
    );
  });
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, element.width - 10, element.height - 10);
  return { map: texture(element, false), aspect: element.width / element.height };
}

interface Flyer {
  x: number;
  y: number;
  z: number;
  speed: number;
  range: number;
  /** Travels along x across the view, or along z down the avenue. */
  along: "x" | "z";
}

/** A night-time megacity seen from high up a tower. */
export function createCyberpunk(): Outdoor {
  const scene = new Scene();
  const random = mulberry32(2077);
  const atmosphere = new Atmosphere();
  const sky = createSky();
  const daylight = createDaylight(scene);
  const weather = createPrecipitation();
  const halos = createHalos(320);
  scene.add(sky.mesh, weather.group, halos.mesh);
  const unit = new BoxGeometry(1, 1, 1);
  const hues = [MAGENTA, CYAN, AMBER, VIOLET];

  // --- Towers, lit window by window, each in its own colour of light.
  const palettes = [
    ["#7fe9ff", "#3fb8ff", "#c8f4ff"],
    ["#ff6ad5", "#ff9ae8", "#ffd0f2"],
    ["#ffc46a", "#ffe0a8", "#ff9a4a"],
    ["#e8f0ff", "#b8ccff", "#ffffff"],
  ];
  const facades: Facade[] = palettes.map((lit, i) =>
    createFacade("neon", { seed: 31 + i * 7, lit, share: 0.5 }),
  );
  const blocks = createBlocks(77);
  const strips = new Batch(unit, behindPane(new MeshBasicMaterial({ fog: false })));
  const fronts: { x: number; z: number; width: number; top: number }[] = [];
  const beacons: Vector3[] = [];
  const hot = new Color();
  for (let i = 0; i < 230; i++) {
    const far = i > 150;
    const x = (random() - 0.5) * (far ? 2600 : 520);
    const z = far ? -420 - random() * 1500 : -22 - random() ** 1.5 * 380;
    // Leave an avenue running straight away from the window.
    if (Math.abs(x) < 13 - z * 0.035) continue;
    let width = (far ? 50 : 16) + random() * (far ? 70 : 26);
    let base = STREET;
    const tiers = 1 + Math.floor(random() * 3);
    const total = (far ? 320 : 120) + random() * (far ? 620 : 260);
    for (let tier = 0; tier < tiers; tier++) {
      const storeys = Math.round(total / tiers / 3.2);
      blocks.add({
        x,
        z,
        ground: base,
        width,
        depth: width * (0.75 + random() * 0.4),
        storeys,
        facade: facades[i % facades.length],
        trim: "#1b1d2a",
      });
      base += storeys * 3.2;
      if (tier === 0) fronts.push({ x, z: z + width * 0.45, width, top: base });
      width *= 0.7;
    }
    // Neon running up an edge, and a beacon for aircraft on the tall ones.
    if (random() < 0.4) {
      hot.copy(pick(random, hues)).multiplyScalar(3);
      strips.add(
        x + (random() < 0.5 ? -1 : 1) * width * 0.72,
        STREET + (base - STREET) / 2,
        z + width * 0.45,
        0.8,
        base - STREET,
        0.8,
        0,
        0,
        0,
        hot,
      );
    }
    if (base > 30 && beacons.length < 40) {
      scene.add(box(0.5, 14, 0.5, matte("#22232c"), x, base + 7, z));
      beacons.push(new Vector3(x, base + 14, z));
    }
  }
  scene.add(blocks.build());

  // Colossal structures on the horizon: an arcology and three spires.
  const mega = facades[3];
  scene.add(
    mesh(
      new ConeGeometry(520, 720, 4).rotateY(Math.PI / 4),
      mega.material,
      -900,
      STREET + 360,
      -2300,
    ),
  );
  for (const [x, z, h] of [
    [500, -2100, 1100],
    [1300, -2500, 900],
    [-1900, -2600, 1000],
  ]) {
    scene.add(mesh(new CylinderGeometry(40, 90, h, 8), facades[0].material, x, STREET + h / 2, z));
  }

  // --- Signs hung on the fronts along the avenue, and screens above them.
  const signs: MeshBasicMaterial[] = [];
  const signHues: Color[] = [];
  const near = fronts.filter((front) => Math.abs(front.x) < 150 && front.z > -260);
  near.forEach((front, i) => {
    for (let s = 0; s < 3; s++) {
      const upright = random() < 0.6;
      const { map, aspect } = signTexture(pick(random, WORDS), upright);
      const material = behindPane(new MeshBasicMaterial({ map, fog: false, side: DoubleSide }));
      const size = 2.5 + random() * 4.5;
      const sign = mesh(
        new PlaneGeometry(upright ? size : size * aspect, upright ? size / aspect : size),
        material,
      );
      const side = front.x > 0 ? -1 : 1;
      sign.position.set(
        front.x + side * front.width * (0.5 + random() * 0.1),
        -45 + random() * 110,
        front.z - random() * front.width * 0.8,
      );
      // Signs stick out over the avenue, facing down it.
      sign.rotation.y = (s % 2 === 0 ? 0 : side * Math.PI) / 2 + (random() - 0.5) * 0.3;
      sign.castShadow = false;
      signs.push(material);
      signHues.push(hues[(i + s) % hues.length]);
      scene.add(sign);
    }
  });
  const screens: ShaderMaterial[] = [];
  for (const front of fronts
    .filter((front) => front.z > -520)
    .filter((_, i) => i % 4 === 0)
    .slice(0, 22)) {
    const material = new ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSeed: { value: random() },
        uFirst: { value: hues[screens.length % hues.length] },
        uSecond: { value: hues[(screens.length + 1) % hues.length] },
        uHazeColor: { value: new Color() },
        uHaze: { value: 0 },
      },
      vertexShader: SCREEN_VERTEX,
      fragmentShader: SCREEN_FRAGMENT,
    });
    screens.push(material);
    const width = front.width * (0.55 + random() * 0.3);
    const height = 18 + random() * 34;
    const screen = new Mesh(new PlaneGeometry(width, height), material);
    screen.position.set(
      front.x,
      Math.min(front.top - height / 2 - 4, -30 + random() * 80),
      front.z + 0.4,
    );
    scene.add(screen);
  }

  // --- The streets far below, an elevated railway, and searchlights.
  for (let i = 0; i < 26; i++)
    strips.add(
      0,
      STREET + 0.5,
      -20 - i * 22,
      1200,
      0.5,
      2.4,
      0,
      0,
      0,
      hot.copy(hues[i % 3]).multiplyScalar(2),
    );
  for (let i = 0; i < 9; i++)
    strips.add(
      -320 + i * 80,
      STREET + 0.5,
      -330,
      2.4,
      0.5,
      700,
      0,
      0,
      0,
      hot.copy(hues[(i + 1) % 3]).multiplyScalar(2),
    );
  const ribbons = strips.build();
  ribbons.castShadow = false;
  scene.add(ribbons);
  const ground = box(6000, 1, 5000, matte("#06060b"), 0, STREET - 0.6, -2200);
  ground.castShadow = false;
  scene.add(ground);

  const RAIL = { y: -38, z: -95 };
  const viaduct = new Batch(unit, matte("#ffffff"));
  const concrete = new Color("#1d1f29");
  viaduct.add(0, RAIL.y - 1, RAIL.z, 1400, 1.6, 7, 0, 0, 0, concrete);
  for (let x = -680; x <= 680; x += 45)
    viaduct.add(x, (RAIL.y - 2 + STREET) / 2, RAIL.z, 4, RAIL.y - 2 - STREET, 4, 0, 0, 0, concrete);
  scene.add(viaduct.build());
  const train = new Group();
  const carriage = luminous("#cfeaff", 2.2);
  for (let i = 0; i < 7; i++) {
    train.add(
      box(22, 3.6, 3.4, matte("#14151c"), i * 23.5, 2, 0),
      box(20, 1.1, 3.5, carriage, i * 23.5, 2.5, 0),
    );
  }
  train.add(box(1.2, 1.2, 2.6, luminous("#ffffff", 5), -11.5, 1.6, 0));
  scene.add(train);

  const beams: { beam: Mesh; phase: number; material: ShaderMaterial }[] = [];
  for (const [x, z] of [
    [-240, -420],
    [180, -520],
    [520, -360],
    [-560, -640],
  ]) {
    const material = new ShaderMaterial({
      uniforms: { uColor: { value: new Color() } },
      vertexShader: SCREEN_VERTEX,
      fragmentShader: BEAM_FRAGMENT,
      side: DoubleSide,
      ...ADDITIVE,
    });
    // The cone stands on its tip, opening upwards.
    const beam = new Mesh(
      new ConeGeometry(70, 900, 16, 1, true).translate(0, -450, 0).rotateX(Math.PI),
      material,
    );
    beam.position.set(x, 80, z);
    beams.push({ beam, phase: random() * 10, material });
    scene.add(beam);
  }

  // --- Flying traffic: lanes across the view at every depth, two streams
  // down the avenue, and a few craft that pass right by the window.
  const flyers: Flyer[] = [];
  for (let i = 0; i < 110; i++) {
    const close = i < 4;
    const avenue = !close && i % 4 === 0;
    const range = close ? 90 : avenue ? 600 : 420;
    flyers.push({
      along: avenue ? "z" : "x",
      x: avenue ? (i % 8 === 0 ? -7 : 7) : (random() * 2 - 1) * range,
      y: close
        ? -0.8 + random() * 2.2
        : avenue
          ? -30 + (i % 3) * 16
          : -60 + Math.floor(random() * 9) * 13,
      z: avenue
        ? -random() * range
        : close
          ? -8 - random() * 9
          : -16 - Math.floor(random() * 9) * 22 - random() * 3,
      speed: (close ? 9 : 18 + random() * 22) * (i % 2 === 0 ? 1 : -1),
      range,
    });
  }
  const hull = new BoxGeometry(3.2, 0.7, 1.4);
  const hulls = new InstancedMesh(hull, matte("#181920"), flyers.length);
  hulls.frustumCulled = false;
  scene.add(hulls);
  const dummy = new Object3D();
  // The ones that pass close are proper cars, riding on a blue glow.
  const lamps = createLamps();
  lamps.head.color.setRGB(1, 0.97, 0.9).multiplyScalar(6);
  lamps.tail.color.setRGB(1, 0.12, 0.1).multiplyScalar(4);
  const craft = flyers.slice(0, 4).map(() => {
    const car = createCar(random, lamps).body;
    car.add(box(3.4, 0.05, 1.3, luminous("#35e0ff", 3), 0, 0.2, 0));
    scene.add(car);
    return car;
  });

  // --- Right outside: a ramen sign, sagging cables and a patrolling drone.
  const ramen = signTexture("ラーメン", true);
  const signLight = behindPane(new MeshBasicMaterial({ map: ramen.map, fog: false }));
  const signFrame = luminous("#35e0ff", 2.5);
  const signAt = new Vector3(0.86, 0.08, -0.9);
  scene.add(
    box(0.4, 1.5, 0.05, matte("#101116"), signAt.x, signAt.y, signAt.z - 0.03),
    mesh(new PlaneGeometry(0.34, 1.36), signLight, signAt.x, signAt.y, signAt.z),
    box(0.02, 1.52, 0.03, signFrame, signAt.x - 0.2, signAt.y, signAt.z),
    box(0.02, 1.52, 0.03, signFrame, signAt.x + 0.2, signAt.y, signAt.z),
    box(0.03, 0.03, 0.9, matte("#101116"), signAt.x, signAt.y + 0.6, signAt.z + 0.45),
    box(0.03, 0.03, 0.9, matte("#101116"), signAt.x, signAt.y - 0.6, signAt.z + 0.45),
  );
  const wire = matte("#0b0b0f");
  for (const [y, sag] of [
    [0.62, 0.1],
    [0.5, 0.16],
    [0.71, 0.05],
  ]) {
    for (let i = 0; i < 16; i++) {
      const t = i / 15;
      const next = (i + 1) / 15;
      const x0 = -3 + 6 * t;
      const x1 = -3 + 6 * next;
      const y0 = y - sag * 4 * t * (1 - t);
      const y1 = y - sag * 4 * next * (1 - next);
      const span = mesh(
        new CylinderGeometry(0.006, 0.006, Math.hypot(x1 - x0, y1 - y0), 4),
        wire,
        (x0 + x1) / 2,
        (y0 + y1) / 2,
        -1.4,
      );
      span.rotation.z = Math.atan2(y1 - y0, x1 - x0) - Math.PI / 2;
      scene.add(span);
    }
  }
  const drone = new Group();
  drone.add(
    box(0.5, 0.12, 0.5, matte("#1c1d24")),
    box(0.9, 0.03, 0.06, matte("#2a2c36")),
    box(0.06, 0.03, 0.9, matte("#2a2c36")),
  );
  drone.scale.setScalar(0.45);
  scene.add(drone);

  const light = roomLight();
  const halo = new Color();
  const climate: Climate = { hour: 23, weather: "rain" };
  const night: Climate = { hour: 23, weather: "rain" };
  let flash = 0;
  let nextFlash = 8;

  return {
    scene,
    climate,
    roomLight: light,
    get rain() {
      return atmosphere.rain;
    },
    update(seconds, dt, now) {
      // It is always night here; only the weather follows the controls.
      night.weather = now.weather;
      atmosphere.update(night, dt);
      // In the rain, lightning now and then whitens the whole sky.
      if (seconds > nextFlash) {
        if (atmosphere.rain > 0.5) flash = 1;
        nextFlash = seconds + 7 + random() * 20;
      }
      flash *= Math.exp(-dt * 6);
      const strike = flash * (0.6 + 0.4 * Math.sin(seconds * 70));
      atmosphere.zenith.set("#060514").addScalar(0.25 * strike);
      atmosphere.horizon.set("#3b1247").addScalar(0.35 * strike);
      atmosphere.clouds = 0.85;
      atmosphere.hazeDensity = HAZE[now.weather];
      sky.update(seconds, atmosphere);
      daylight.update(atmosphere);
      daylight.ambient.intensity = 0.6 + 3 * strike;
      weather.update(seconds, atmosphere);

      for (const facade of facades) facade.material.emissiveIntensity = 2.6;
      for (const screen of screens) {
        screen.uniforms.uTime.value = seconds;
        screen.uniforms.uHazeColor.value.copy(atmosphere.horizon);
        screen.uniforms.uHaze.value = atmosphere.hazeDensity;
      }
      signs.forEach((sign, i) => {
        // Now and then a tube gives out for a moment.
        const faulty = Math.sin(seconds * (20 + i) + i * 3.1) * Math.sin(seconds * 1.3 + i) > 0.9;
        sign.color.copy(signHues[i]).multiplyScalar(faulty ? 0.5 : 3.6);
      });

      let index = 0;
      flyers.forEach((flyer, i) => {
        const y = flyer.y + 0.3 * Math.sin(seconds * 0.8 + i);
        let lead = 0;
        if (flyer.along === "x") {
          flyer.x += flyer.speed * dt;
          if (flyer.x > flyer.range) flyer.x -= 2 * flyer.range;
          if (flyer.x < -flyer.range) flyer.x += 2 * flyer.range;
          dummy.rotation.set(0, 0, 0);
          lead = Math.sign(flyer.speed) * 1.7;
          halos.set(index++, flyer.x + lead, y, flyer.z, 3.4, halo.setRGB(2.2, 2.4, 2.6));
          halos.set(index++, flyer.x - lead, y, flyer.z, 2.6, halo.setRGB(2.4, 0.25, 0.5));
        } else {
          flyer.z += flyer.speed * dt;
          if (flyer.z > -4) flyer.z -= flyer.range;
          if (flyer.z < -flyer.range) flyer.z += flyer.range - 4;
          dummy.rotation.set(0, Math.PI / 2, 0);
          const coming = flyer.speed > 0;
          halos.set(
            index++,
            flyer.x,
            y,
            flyer.z,
            3,
            coming ? halo.setRGB(2.2, 2.4, 2.6) : halo.setRGB(2.4, 0.25, 0.5),
          );
        }
        dummy.position.set(flyer.x, y, flyer.z);
        dummy.scale.setScalar(i < craft.length ? 0 : 1);
        dummy.updateMatrix();
        hulls.setMatrixAt(i, dummy.matrix);
        if (i < craft.length) {
          craft[i].position.set(flyer.x, y - 0.8, flyer.z);
          craft[i].rotation.y = flyer.speed > 0 ? 0 : Math.PI;
        }
      });
      hulls.instanceMatrix.needsUpdate = true;
      beacons.forEach((beacon, i) => {
        const blink = Math.sin(seconds * 2 + i * 1.7) > 0.3 ? 3 : 0.2;
        halos.set(
          index++,
          beacon.x,
          beacon.y,
          beacon.z,
          14,
          halo.setRGB(blink, 0.1 * blink, 0.08 * blink),
        );
      });

      // The train comes through every half minute or so.
      const run = (seconds * 42) % 2400;
      train.position.set(run - 1200, RAIL.y, RAIL.z);
      halos.set(index++, run - 1212, RAIL.y + 1.6, RAIL.z, 16, halo.setRGB(3, 3.2, 3.6));
      for (const { beam, phase, material } of beams) {
        beam.rotation.set(
          0.5 * Math.sin(seconds * 0.21 + phase),
          0,
          0.6 * Math.sin(seconds * 0.17 + phase * 2),
        );
        material.uniforms.uColor.value
          .copy(CYAN)
          .lerp(MAGENTA, 0.5 + 0.5 * Math.sin(phase))
          .multiplyScalar(0.05);
      }

      // The drone patrols past the window, its lamp blinking.
      const lap = seconds * 0.35;
      drone.position.set(
        -0.6 + 2.6 * Math.sin(lap),
        0.25 + 0.25 * Math.sin(lap * 1.7),
        -3.4 + 1.2 * Math.cos(lap),
      );
      drone.rotation.y = lap;
      const blink = Math.sin(seconds * 6) > 0 ? 1.6 : 0.1;
      halos.set(
        index++,
        drone.position.x,
        drone.position.y - 0.08,
        drone.position.z,
        0.5,
        halo.setRGB(blink, 0.2 * blink, 0.1 * blink),
      );

      // The sign buzzes: mostly steady, with the odd stutter.
      const stutter = Math.sin(seconds * 31) * Math.sin(seconds * 7.3) > 0.82 ? 0.35 : 1;
      signLight.color.copy(MAGENTA).multiplyScalar(4.5 * stutter);
      halos.set(
        index++,
        signAt.x,
        signAt.y,
        signAt.z + 0.05,
        3.2,
        halo.copy(MAGENTA).multiplyScalar(0.9 * stutter),
      );
      halos.commit();

      // No daylight comes in, only the colours of the signs and the storm.
      const drift = 0.5 + 0.5 * Math.sin(seconds * 0.23);
      light.sun.set(0, 0, 0);
      light.sunStrength = 0;
      light.glow
        .copy(MAGENTA)
        .lerp(CYAN, 0.35 * drift)
        .addScalar(strike);
      light.glowStrength = 0.55 * stutter + 0.8 * strike;
      light.sky.copy(MAGENTA).lerp(CYAN, 0.6);
      light.ambientStrength = 0.07 + 0.2 * strike;
    },
  };
}
