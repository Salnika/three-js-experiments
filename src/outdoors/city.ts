import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  MeshLambertMaterial,
  Object3D,
  Scene,
  SphereGeometry,
} from "three";
import { createBlocks, createFacade, createShopfronts } from "./buildings.ts";
import type { Facade } from "./buildings.ts";
import {
  createBus,
  createCar,
  createCyclist,
  createLamps,
  createTram,
  createVan,
  createWalker,
} from "./figures.ts";
import type { Walker } from "./figures.ts";
import { createFlora } from "./flora.ts";
import {
  Atmosphere,
  Batch,
  behindPane,
  box,
  canvas,
  createDaylight,
  createHalos,
  createPrecipitation,
  createSky,
  createTerrain,
  fbm,
  grain,
  luminous,
  matte,
  mesh,
  mulberry32,
  pick,
  roomLight,
  texture,
  textured,
} from "./kit.ts";
import type { Climate, Outdoor } from "./kit.ts";

/** Height of the pavement outside; the window looks out from the ground floor. */
const GROUND = -1.75;
/** The street, from our pavement outwards (z, negative away from the window). */
const KERB = -3.4;
const CYCLE_LANE = -4.2;
const LANES = [-6.7, -10.1];
const TRACKS = [-12.7, -14.3];
const FAR_KERB = -15.2;
const PARK = -19;
const PARK_END = -150;
const PARK_HALF = 58;
/** The pedestrian crossing, and how far along the street traffic is simulated. */
const CROSSING = 6;
const STREET = 190;
/** One cycle of the lights: traffic runs, clears, then people cross. */
const CYCLE = 38;
const GREEN_UNTIL = 18;
const AMBER_UNTIL = 21;

interface Mover {
  object: Object3D;
  reach: number;
  lampHeight: number;
  cruise: number;
  speed: number;
  lamps: boolean;
}

interface Lane {
  z: number;
  direction: number;
  movers: Mover[];
}

function pavingTexture() {
  const { element, ctx } = canvas(256);
  ctx.fillStyle = "#a3a29b";
  ctx.fillRect(0, 0, 256, 256);
  const random = mulberry32(5);
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = `rgba(${random() < 0.5 ? "0,0,0" : "255,255,255"}, ${0.03 + random() * 0.05})`;
    ctx.fillRect((i % 4) * 64, Math.floor(i / 4) * 64, 64, 64);
  }
  ctx.fillStyle = "rgba(40, 40, 38, 0.55)";
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(i * 64, 0, 2, 256);
    ctx.fillRect(0, i * 64, 256, 2);
  }
  return texture(element);
}

/** A big town: our street, a park across it, and the skyline beyond. */
export function createCity(): Outdoor {
  const scene = new Scene();
  const random = mulberry32(4242);
  const atmosphere = new Atmosphere();
  // The sun is over our own roof, lighting the fronts across the street.
  atmosphere.sunSide = 0.5;
  const sky = createSky();
  const daylight = createDaylight(scene, 75);
  const weather = createPrecipitation();
  const halos = createHalos(220);
  scene.add(sky.mesh, weather.group, halos.mesh);
  const unit = new BoxGeometry(1, 1, 1);

  // --- Ground: pavements, cycle lane, carriageway, tram tracks, park.
  const asphalt = textured(grain("#2f3135", ["#3d4046", "#202226", "#4a4d52"], 7000, 2));
  const paving = textured(pavingTexture());
  const cycleway = textured(grain("#7a3f35", ["#8a4a3e", "#663028"], 5000, 3));
  const lawn = textured(grain("#4f8a36", ["#3f7a2c", "#63a043", "#58963a", "#3a6f28"], 9000, 4));
  const gravel = textured(grain("#c9bb98", ["#b8a984", "#d9cdb0", "#a89a78"], 8000, 6));
  const snowable = [asphalt, paving, cycleway, lawn, gravel].map((material) => ({
    material,
    base: material.color.clone(),
  }));
  const slab = (
    material: MeshLambertMaterial,
    width: number,
    depth: number,
    x: number,
    z: number,
    lift = 0,
  ) => {
    const ground = box(width, 0.3, depth, material, x, GROUND - 0.15 + lift, z);
    ground.castShadow = false;
    const uv = ground.geometry.getAttribute("uv");
    // Only the top face matters; it repeats every two metres.
    for (let i = 8; i < 12; i++) uv.setXY(i, (uv.getX(i) * width) / 2, (uv.getY(i) * depth) / 2);
    scene.add(ground);
  };
  slab(asphalt, 2600, 2400, 0, -1100, -0.14);
  slab(paving, 2 * STREET + 80, -KERB + 0.4, 0, KERB / 2 + 0.2);
  slab(cycleway, 2 * STREET + 80, 1.6, 0, CYCLE_LANE, -0.12);
  slab(paving, 2 * STREET + 80, PARK - FAR_KERB, 0, (FAR_KERB + PARK) / 2 + 0.01);
  slab(lawn, 2 * PARK_HALF, PARK - PARK_END, 0, (PARK + PARK_END) / 2);
  slab(gravel, 4.5, PARK - PARK_END, CROSSING, (PARK + PARK_END) / 2, 0.02);
  for (const z of [-42, -88, -128]) slab(gravel, 2 * PARK_HALF - 4, 3, 0, z, 0.02);

  // Road markings, rails, kerb stones and bollards.
  const marks = new Batch(unit, matte("#ffffff"));
  const white = new Color("#e2e2dc");
  const steelGrey = new Color("#4a4d52");
  const stone = new Color("#bdbab0");
  for (let x = -STREET; x < STREET; x += 7) {
    if (Math.abs(x - CROSSING) > 7)
      marks.add(x, GROUND - 0.28, -8.4, 2.6, 0.02, 0.14, 0, 0, 0, white);
  }
  for (let x = CROSSING - 2.25; x <= CROSSING + 2.3; x += 0.9) {
    marks.add(x, GROUND - 0.28, (KERB + FAR_KERB) / 2, 0.5, 0.02, KERB - FAR_KERB, 0, 0, 0, white);
  }
  for (const [x, z] of [
    [CROSSING - 4, -6.7],
    [CROSSING + 4, -10.1],
  ])
    marks.add(x, GROUND - 0.28, z, 0.4, 0.02, 3.2, 0, 0, 0, white);
  for (const track of TRACKS) {
    for (const side of [-0.72, 0.72])
      marks.add(0, GROUND - 0.27, track + side, 2 * STREET + 80, 0.04, 0.07, 0, 0, 0, steelGrey);
  }
  for (const z of [KERB, FAR_KERB])
    marks.add(0, GROUND - 0.06, z, 2 * STREET + 80, 0.16, 0.22, 0, 0, 0, stone);
  for (let x = -60; x <= 60; x += 2.5) {
    if (Math.abs(x - CROSSING) > 3.2)
      marks.add(x, GROUND + 0.42, KERB + 0.35, 0.14, 0.85, 0.14, 0, 0, 0, steelGrey);
  }

  // --- Buildings: our street either side of the park, the streets round
  // it, the boulevard at its far end, and the business district behind.
  const facades: Facade[] = [
    createFacade("stone", { seed: 3 }),
    createFacade("stone", { seed: 17 }),
    createFacade("stone", { seed: 29 }),
    createFacade("brick", { seed: 41, share: 0.3 }),
    createFacade("brick", { seed: 53, share: 0.35 }),
    createFacade("modern", { seed: 67, share: 0.5 }),
    createFacade("modern", { seed: 79, share: 0.45 }),
  ];
  const towersGlass = [91, 97, 113].map((seed) =>
    createFacade("glass", { seed, lit: ["#e8f0ff", "#ffe9c4", "#cfe3ff"], share: 0.55 }),
  );
  const shops = [7, 19, 31].map(createShopfronts);
  const blocks = createBlocks(8);
  const terrace = (
    from: number,
    to: number,
    front: number,
    depth: number,
    low: number,
    high: number,
    pool: Facade[],
  ) => {
    for (let x = from; x < to;) {
      const width = 12 + random() * 12;
      const facade = pick(random, pool);
      const classic = facades.indexOf(facade) < 3;
      blocks.add({
        x: x + width / 2,
        z: front - depth / 2,
        ground: GROUND,
        width,
        depth,
        storeys: low + Math.floor(random() * (high - low + 1)),
        facade,
        shops: pick(random, shops),
        roof: classic ? "mansard" : "flat",
        balconies: classic,
      });
      x += width + (random() < 0.12 ? 9 : 0.15);
    }
  };
  const old = facades.slice(0, 5);
  terrace(-STREET - 60, -PARK_HALF - 14, PARK, 15, 5, 7, old);
  terrace(PARK_HALF + 14, STREET + 60, PARK, 15, 5, 7, old);
  terrace(-330, 330, PARK_END - 18, 17, 6, 9, facades);
  terrace(-380, 380, PARK_END - 62, 22, 9, 15, facades.slice(3));
  // Blocks lining the two side streets, facing the park.
  for (const side of [-1, 1]) {
    for (let z = PARK - 16; z > PARK_END - 4;) {
      const depth = 16 + random() * 14;
      const facade = pick(random, old);
      blocks.add({
        x: side * (PARK_HALF + 21),
        z: z - depth / 2,
        ground: GROUND,
        width: 15,
        depth,
        storeys: 5 + Math.floor(random() * 3),
        facade,
        shops: pick(random, shops),
        roof: facades.indexOf(facade) < 3 ? "mansard" : "flat",
        balconies: facades.indexOf(facade) < 3,
      });
      z -= depth + 0.15;
    }
  }
  // Towers of the business district, stepped back as they rise.
  for (let i = 0; i < 54; i++) {
    const x = (random() - 0.5) * 2300;
    const z = -400 - random() ** 1.3 * 1300;
    const facade = pick(random, towersGlass);
    let width = 26 + random() * 30;
    let base = GROUND;
    for (let tier = 0; tier < 1 + Math.floor(random() * 3); tier++) {
      const storeys = 10 + Math.floor(random() * 26);
      blocks.add({
        x,
        z,
        ground: base,
        width,
        depth: width * (0.7 + random() * 0.5),
        storeys,
        facade,
        trim: "#3a4650",
      });
      base += storeys * 3.2;
      width *= 0.72;
    }
  }
  scene.add(blocks.build());

  // A broadcasting tower on the skyline, and hills closing the view.
  const concrete = matte("#b9bcc0");
  scene.add(
    mesh(new CylinderGeometry(3, 9, 210, 16), concrete, 330, GROUND + 105, -1150),
    mesh(new CylinderGeometry(14, 10, 14, 24), concrete, 330, GROUND + 190, -1150),
    mesh(new CylinderGeometry(0.6, 1.6, 90, 8), matte("#c23b2e"), 330, GROUND + 255, -1150),
  );
  const hill = new Color("#4f6a52");
  scene.add(
    createTerrain({
      width: 7000,
      depth: 1400,
      columns: 90,
      rows: 18,
      x: 0,
      z: -2600,
      height: (x, z) =>
        GROUND - 20 + 260 * fbm(x / 900 + 3, z / 900, 4) * Math.min(1, (-z - 1900) / 500),
      colour: (out, x, z) => out.copy(hill).multiplyScalar(0.7 + 0.5 * fbm(x / 130, z / 130)),
    }),
  );

  // --- The park: railings, trees, a fountain, a bandstand, benches, lamps.
  const iron = matte("#1b1d20");
  const railing = new Batch(unit, iron);
  for (let x = -PARK_HALF; x <= PARK_HALF; x += 0.16) {
    if (Math.abs(x - CROSSING) < 3) continue;
    railing.add(x, GROUND + 0.6, PARK, 0.025, 1.1, 0.025);
  }
  for (const [from, to] of [
    [-PARK_HALF, CROSSING - 3],
    [CROSSING + 3, PARK_HALF],
  ]) {
    for (const y of [0.15, 1.1])
      railing.add((from + to) / 2, GROUND + y, PARK, to - from, 0.05, 0.05);
  }
  scene.add(railing.build());

  const flora = createFlora({ seed: 12 });
  flora.broadleaf(2.3, GROUND, -2.6, 5.6);
  for (let x = -150; x <= 150; x += 12) {
    if (Math.abs(x - CROSSING) > 6) flora.broadleaf(x, GROUND, PARK + 1.6, 8 + random() * 2.5);
  }
  const clearings = [
    { x: CROSSING, z: -64, r: 13 },
    { x: -30, z: -64, r: 9 },
  ];
  for (let i = 0; i < 95; i++) {
    const x = (random() * 2 - 1) * (PARK_HALF - 3);
    const z = PARK - 4 - random() * (PARK - PARK_END - 8);
    const onPath =
      Math.abs(x - CROSSING) < 4.5 || [-42, -88, -128].some((path) => Math.abs(z - path) < 3.5);
    if (onPath || clearings.some((c) => Math.hypot(x - c.x, z - c.z) < c.r)) continue;
    flora.broadleaf(x, GROUND, z, 8 + random() * 7);
  }
  for (let x = -PARK_HALF + 1; x < PARK_HALF; x += 1.6) {
    if (Math.abs(x - CROSSING) > 3.5) flora.bush(x, GROUND, PARK - 1.1, 1.3 + random() * 0.5);
  }
  scene.add(...flora.build());

  const stoneWork = matte("#c9c4b6");
  const water = behindPane(
    new MeshLambertMaterial({ color: "#6f9fba", emissive: "#27495c", emissiveIntensity: 0.4 }),
  );
  const fountain = { x: CROSSING, z: -64 };
  scene.add(
    mesh(new CylinderGeometry(6.4, 6.7, 0.7, 40), stoneWork, fountain.x, GROUND + 0.35, fountain.z),
    mesh(new CylinderGeometry(6, 6, 0.1, 40), water, fountain.x, GROUND + 0.68, fountain.z),
    mesh(new CylinderGeometry(0.5, 0.9, 2.4, 16), stoneWork, fountain.x, GROUND + 1.2, fountain.z),
    mesh(
      new CylinderGeometry(2.1, 0.6, 0.35, 24),
      stoneWork,
      fountain.x,
      GROUND + 2.45,
      fountain.z,
    ),
  );
  const spray = new InstancedMesh(new SphereGeometry(0.07, 6, 4), matte("#e6f1f7"), 260);
  spray.frustumCulled = false;
  scene.add(spray);

  const bandstand = new Group();
  bandstand.add(
    mesh(new CylinderGeometry(4.6, 4.9, 0.9, 8), stoneWork, 0, 0.45, 0),
    mesh(new ConeGeometry(5.6, 2.4, 8), matte("#3f5a55"), 0, 5.4, 0),
  );
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + Math.PI / 8;
    bandstand.add(
      mesh(
        new CylinderGeometry(0.09, 0.09, 3.4, 8),
        iron,
        Math.cos(angle) * 4.2,
        2.6,
        Math.sin(angle) * 4.2,
      ),
    );
  }
  bandstand.position.set(-30, GROUND, -64);
  scene.add(bandstand);
  scene.add(
    box(2.2, 2.6, 2.2, stoneWork, CROSSING, GROUND + 1.3, -112),
    mesh(new CylinderGeometry(0.35, 0.55, 2.6, 10), matte("#4a5a4a"), CROSSING, GROUND + 3.9, -112),
    mesh(new SphereGeometry(0.42, 12, 8), matte("#4a5a4a"), CROSSING, GROUND + 5.5, -112),
  );

  const furniture = new Batch(unit, matte("#ffffff"));
  const wood = new Color("#6a4a30");
  const dark = new Color("#26292c");
  const bench = (x: number, z: number, turn: number) => {
    furniture.add(x, GROUND + 0.45, z, 1.8, 0.07, 0.5, turn, 0, 0, wood);
    furniture.add(
      x - Math.sin(turn) * 0.25,
      GROUND + 0.8,
      z - Math.cos(turn) * 0.25,
      1.8,
      0.5,
      0.06,
      turn,
      0,
      0,
      wood,
    );
    for (const side of [-0.8, 0.8]) {
      furniture.add(
        x + Math.cos(turn) * side,
        GROUND + 0.22,
        z - Math.sin(turn) * side,
        0.07,
        0.45,
        0.5,
        turn,
        0,
        0,
        dark,
      );
    }
  };
  bench(-6.5, -2.95, 0);
  for (const z of [-42, -88, -128]) {
    for (let x = -44; x <= 50; x += 19) bench(x, z - 2.1, 0);
  }
  for (const z of [-30, -52, -78, -100, -124]) bench(CROSSING + 3, z, -Math.PI / 2);

  // Lamp posts: tall ones along the street, shorter ones in the park.
  const lampGlass = luminous("#ffd9a0");
  const lampWarm = new Color("#ffc47a");
  const lamps: { x: number; y: number; z: number; size: number }[] = [];
  const post = (x: number, z: number, height: number) => {
    furniture.add(x, GROUND + height / 2, z, 0.12, height, 0.12, 0, 0, 0, dark);
    scene.add(box(0.42, 0.2, 0.42, lampGlass, x, GROUND + height + 0.1, z));
    lamps.push({ x, y: GROUND + height, z, size: 1.2 + height * 0.22 });
  };
  for (let x = -STREET + 12; x < STREET; x += 21) {
    if (Math.abs(x) > 4) post(x, KERB + 0.6, 6);
    post(x + 10, FAR_KERB - 0.6, 6);
  }
  for (const z of [-42, -88, -128]) {
    for (let x = -50; x <= 50; x += 20) post(x, z + 2.2, 3.8);
  }
  // Masts and wires for the trams.
  for (let x = -STREET; x <= STREET; x += 32) {
    furniture.add(x, GROUND + 3.4, FAR_KERB - 0.3, 0.16, 6.8, 0.16, 0, 0, 0, dark);
    furniture.add(x, GROUND + 6.4, -13.5, 0.07, 0.07, 3.8, 0, 0, 0, dark);
  }
  for (const track of TRACKS)
    furniture.add(0, GROUND + 5.9, track, 2 * STREET + 80, 0.025, 0.025, 0, 0, 0, dark);

  // Traffic lights at the crossing, one head for each direction.
  const signals = {
    red: luminous("#ff2a1a"),
    amber: luminous("#ffb01a"),
    green: luminous("#2aff7a"),
    stop: luminous("#ff2a1a"),
    walk: luminous("#2aff7a"),
  };
  const lens = new SphereGeometry(0.11, 10, 8);
  for (const [x, z, facing] of [
    [CROSSING - 3.4, KERB + 0.5, -1],
    [CROSSING + 3.4, FAR_KERB - 0.5, 1],
  ]) {
    furniture.add(x, GROUND + 1.9, z, 0.12, 3.8, 0.12, 0, 0, 0, dark);
    furniture.add(x, GROUND + 3.2, z, 0.34, 1.1, 0.3, 0, 0, 0, dark);
    furniture.add(x, GROUND + 2.1, z, 0.3, 0.6, 0.26, 0, 0, 0, dark);
    scene.add(
      mesh(lens, signals.red, x + facing * 0.17, GROUND + 3.55, z),
      mesh(lens, signals.amber, x + facing * 0.17, GROUND + 3.2, z),
      mesh(lens, signals.green, x + facing * 0.17, GROUND + 2.85, z),
      mesh(lens, signals.stop, x, GROUND + 2.25, z - facing * 0.14),
      mesh(lens, signals.walk, x, GROUND + 1.95, z - facing * 0.14),
    );
  }
  scene.add(furniture.build(), marks.build());

  // --- Traffic: two lanes of cars, a cycle lane and two tram tracks.
  const carLamps = createLamps();
  const lanes: Lane[] = [];
  const fill = (z: number, direction: number, count: number, make: (i: number) => Mover) => {
    const lane: Lane = { z, direction, movers: [] };
    for (let i = 0; i < count; i++) {
      const mover = make(i);
      mover.object.position.set(
        -STREET + ((i + random() * 0.6) / count) * 2 * STREET,
        GROUND - 0.3,
        z,
      );
      mover.object.rotation.y = direction > 0 ? 0 : Math.PI;
      lane.movers.push(mover);
      scene.add(mover.object);
    }
    lanes.push(lane);
  };
  const motor = (i: number): Mover => {
    const vehicle =
      i % 9 === 4
        ? createBus(carLamps)
        : i % 5 === 2
          ? createVan(random, carLamps)
          : createCar(random, carLamps);
    return {
      object: vehicle.body,
      reach: vehicle.reach,
      lampHeight: vehicle.lampHeight,
      cruise: 9.5 + random() * 2.5,
      speed: 8,
      lamps: true,
    };
  };
  fill(LANES[0], 1, 12, motor);
  fill(LANES[1], -1, 12, motor);
  fill(CYCLE_LANE, 1, 5, () => ({
    object: createCyclist(random),
    reach: 0.9,
    lampHeight: 0.9,
    cruise: 4.5 + random() * 2,
    speed: 4,
    lamps: false,
  }));
  for (const [track, direction] of [
    [TRACKS[0], -1],
    [TRACKS[1], 1],
  ]) {
    fill(track, direction, 1, () => {
      const tram = createTram(carLamps);
      return {
        object: tram.body,
        reach: tram.reach,
        lampHeight: tram.lampHeight,
        cruise: 11,
        speed: 10,
        lamps: true,
      };
    });
  }

  // --- People: along both pavements, round the park, and over the crossing.
  interface Stroller {
    walker: Walker;
    /** Walks along x between two ends, or along z over the crossing. */
    along: "x" | "z";
    direction: number;
    from: number;
    to: number;
    loop: boolean;
    walked: number;
  }
  const strollers: Stroller[] = [];
  const stroll = (
    along: "x" | "z",
    x: number,
    z: number,
    from: number,
    to: number,
    loop: boolean,
  ) => {
    const walker = createWalker(random);
    walker.figure.position.set(x, GROUND, z);
    strollers.push({
      walker,
      along,
      direction: random() < 0.5 ? 1 : -1,
      from,
      to,
      loop,
      walked: random() * 10,
    });
    scene.add(walker.figure);
  };
  for (let i = 0; i < 16; i++)
    stroll("x", (random() * 2 - 1) * 70, -1.2 - (i % 2) * 1.05 - random() * 0.2, -70, 70, true);
  for (let i = 0; i < 16; i++)
    stroll(
      "x",
      (random() * 2 - 1) * 90,
      FAR_KERB - 1 - (i % 2) * 1.2 - random() * 0.3,
      -90,
      90,
      true,
    );
  for (const z of [-42, -88, -128]) {
    for (let i = 0; i < 6; i++)
      stroll("x", (random() * 2 - 1) * 50, z + (random() - 0.5) * 1.6, -54, 54, false);
  }
  for (let i = 0; i < 10; i++) {
    stroll("z", CROSSING - 1.8 + random() * 3.6, -2.6 - random() * 140, -146, -1.6, false);
  }

  const light = roomLight();
  const halo = new Color();
  const snowWhite = new Color(1, 1, 1);
  const droplet = new Object3D();
  const climate: Climate = { hour: 15, weather: "clear" };
  let lit = 0;

  return {
    scene,
    climate,
    roomLight: light,
    get rain() {
      return atmosphere.rain;
    },
    update(seconds, dt, now) {
      atmosphere.update(now, dt);
      sky.update(seconds, atmosphere);
      daylight.update(atmosphere);
      weather.update(seconds, atmosphere);
      const dusk = Math.min(1, atmosphere.night * 1.6);
      // A town is never quite dark: its own lights wash back off the sky.
      daylight.ambient.intensity += 0.7 * dusk;
      daylight.ambient.color.lerp(lampWarm, 0.45 * dusk);
      const foul = Math.max(atmosphere.rain, atmosphere.snow);

      for (const { material, base } of snowable)
        material.color.copy(base).lerp(snowWhite, atmosphere.snow * 0.8);
      for (const facade of [...facades, ...towersGlass])
        facade.material.emissiveIntensity = 1.5 * dusk;
      for (const shop of shops) shop.material.emissiveIntensity = 0.1 + 1.7 * dusk;
      carLamps.saloon.emissiveIntensity = 1.5 * dusk;
      carLamps.head.color.setRGB(1, 0.95, 0.84).multiplyScalar(0.8 + 5 * dusk);
      lampGlass.color.copy(lampWarm).multiplyScalar(0.25 + 6 * dusk);

      // The lights: traffic runs, then stops to let people over.
      const phase = seconds % CYCLE;
      const go = phase < GREEN_UNTIL;
      const amber = !go && phase < AMBER_UNTIL;
      const walk = phase > AMBER_UNTIL + 1 && phase < CYCLE - 3;
      signals.green.color.setRGB(0.1, 1, 0.4).multiplyScalar(go ? 5 : 0.05);
      signals.amber.color.setRGB(1, 0.6, 0.05).multiplyScalar(amber ? 5 : 0.05);
      signals.red.color.setRGB(1, 0.1, 0.05).multiplyScalar(!go && !amber ? 5 : 0.05);
      signals.walk.color.setRGB(0.1, 1, 0.4).multiplyScalar(walk ? 4 : 0.05);
      signals.stop.color.setRGB(1, 0.1, 0.05).multiplyScalar(walk ? 0.05 : 4);

      let index = 0;
      for (const { z, direction, movers } of lanes) {
        const stopLine = CROSSING - direction * 4.4;
        movers.forEach((mover, i) => {
          const position = mover.object.position;
          // Room ahead: to the vehicle in front, or to the line if it is red.
          const leader = movers[(i + direction + movers.length) % movers.length];
          let ahead = (leader.object.position.x - position.x) * direction;
          if (ahead <= 0) ahead += 2 * STREET;
          let room = movers.length > 1 ? ahead - leader.reach - mover.reach : Infinity;
          const toLine = (stopLine - position.x) * direction - mover.reach;
          if (!go && toLine > -1) room = Math.min(room, toLine);
          const safe = Math.sqrt(Math.max(0, 5 * (room - 1.6)));
          const target = Math.min(mover.cruise * (1 - 0.25 * foul), safe);
          const change = Math.max(-7 * dt, Math.min(2.4 * dt, target - mover.speed));
          mover.speed = Math.max(0, mover.speed + change);
          position.x += direction * mover.speed * dt;
          if (position.x > STREET) position.x -= 2 * STREET;
          if (position.x < -STREET) position.x += 2 * STREET;

          if (!mover.lamps) return;
          const y = position.y + mover.lampHeight;
          const braking = change < -0.5 * dt || mover.speed < 0.3;
          halo.setRGB(1, 0.93, 0.8).multiplyScalar(0.12 + 2 * dusk);
          halos.set(index++, position.x + direction * mover.reach, y, z, 1.5, halo);
          halo.setRGB(1, 0.1, 0.06).multiplyScalar((braking ? 0.9 : 0.1) + 1.1 * dusk);
          halos.set(index++, position.x - direction * mover.reach, y, z, braking ? 2.4 : 1.6, halo);
        });
      }
      carLamps.tail.color.setRGB(1, 0.12, 0.08).multiplyScalar(0.6 + 3 * dusk);
      for (const lamp of lamps) {
        halos.set(
          index++,
          lamp.x,
          lamp.y + 0.1,
          lamp.z,
          lamp.size,
          halo.copy(lampWarm).multiplyScalar(1.5 * dusk),
        );
      }
      for (let i = index; i < lit; i++) halos.set(i, 0, 0, 0, 0, halo.setRGB(0, 0, 0));
      lit = index;
      halos.commit();

      const sheltering = atmosphere.rain > 0.3 || atmosphere.snow > 0.5;
      for (const stroller of strollers) {
        const { walker, along, from, to } = stroller;
        const position = walker.figure.position;
        let moving = 1;
        if (along === "z") {
          // Wait at the kerb unless the green man shows; never stop half way.
          const next = position.z + stroller.direction * 0.4;
          const entering =
            (position.z > KERB || position.z < FAR_KERB) && next <= KERB && next >= FAR_KERB;
          if (entering && !(walk && phase < CYCLE - 12)) moving = 0;
        }
        const step = walker.speed * moving * dt * (1 - 0.15 * foul);
        const value = (along === "x" ? position.x : position.z) + stroller.direction * step;
        stroller.walked += step;
        if (along === "x") position.x = value;
        else position.z = value;
        if (value > to || value < from) {
          if (stroller.loop) position.x = value > to ? from : to;
          else stroller.direction = value > to ? -1 : 1;
        }
        walker.figure.rotation.y =
          along === "x"
            ? stroller.direction > 0
              ? Math.PI / 2
              : -Math.PI / 2
            : stroller.direction > 0
              ? 0
              : Math.PI;
        walker.walk(stroller.walked, moving);
        walker.shelter(sheltering);
      }

      // The fountain throws a ring of jets and one plume from the bowl.
      for (let i = 0; i < spray.count; i++) {
        const plume = i % 5 === 0;
        const age = (seconds * (plume ? 0.7 : 0.9) + i * 0.137) % 1;
        const angle = i * 2.399;
        const out = plume ? 0.5 * age : 5.2 - 3.4 * age;
        const up = plume ? 2.6 + 5.5 * age * (1 - age) * 2 - 2.6 * age : 0.7 + 7 * age * (1 - age);
        droplet.position.set(
          fountain.x + Math.cos(angle) * out,
          GROUND + up,
          fountain.z + Math.sin(angle) * out,
        );
        droplet.updateMatrix();
        spray.setMatrixAt(i, droplet.matrix);
      }
      spray.instanceMatrix.needsUpdate = true;

      atmosphere.light(light);
      // After dark the street lamps are what comes through the window.
      light.glow.lerp(lampWarm, 0.7 * dusk);
      light.glowStrength += 0.06 * dusk;
    },
  };
}
