import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  MeshLambertMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
} from "three";
import type { MeshBasicMaterial, Object3D } from "three";
import { castVehicle, castWalker } from "./cast.ts";
import { behindPane, luminous, matte, mesh, pick } from "./kit.ts";
import type { Random } from "./kit.ts";

// ---------------------------------------------------------------------------
// People

const TORSO = new CylinderGeometry(0.15, 0.19, 0.56, 10);
const PELVIS = new BoxGeometry(0.32, 0.2, 0.2);
const THIGH = new CylinderGeometry(0.075, 0.062, 0.44, 8).translate(0, -0.22, 0);
const SHIN = new CylinderGeometry(0.058, 0.045, 0.44, 8).translate(0, -0.22, 0);
const FOOT = new BoxGeometry(0.09, 0.07, 0.25);
const ARM = new CylinderGeometry(0.048, 0.04, 0.58, 8).translate(0, -0.29, 0);
const HAND = new SphereGeometry(0.045, 8, 6);
const HEAD = new SphereGeometry(0.105, 14, 10);
const HAIR = new SphereGeometry(0.113, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
const SKIRT = new CylinderGeometry(0.19, 0.27, 0.52, 10);
const PACK = new BoxGeometry(0.28, 0.36, 0.14);
const BAG = new BoxGeometry(0.08, 0.24, 0.3);
const UMBRELLA = new ConeGeometry(0.6, 0.2, 12);
const HANDLE = new CylinderGeometry(0.012, 0.012, 0.8, 5);

const COATS = [
  "#2f3b52",
  "#7a2e2e",
  "#3d5a44",
  "#c8b89a",
  "#22252b",
  "#8a6a3c",
  "#5a4a6e",
  "#d9d4c8",
  "#b5503a",
  "#2a5a6a",
];
const TROUSERS = ["#23262d", "#3a4658", "#4a3c30", "#1c1d21", "#5a5f66", "#2b3a5a"];
const SKIN = ["#e8c4a4", "#c99670", "#8f5f3f", "#f1d7bf", "#6f4a34"];
const HAIRS = ["#2a1f18", "#5a3a22", "#b98a4a", "#1a1a1c", "#8a8a8a", "#7a2f1c"];
const BROLLIES = ["#1f2430", "#b23a3a", "#2f6f8a", "#d9b23a", "#3a7a52", "#e8e4da"];

export interface Walker {
  /** Stands at its feet and faces +z; turn it to face where it walks. */
  readonly figure: Group;
  /** Metres per second, and the length of one full stride. */
  readonly speed: number;
  readonly stride: number;
  /** Poses the limbs for a given distance walked; 0 moving stands still. */
  walk(distance: number, moving?: number): void;
  shelter(open: boolean): void;
}

/** A passer-by, dressed and built at random. */
export function createWalker(random: Random): Walker {
  const hired = castWalker(random);
  if (hired) return hired;
  const coat = matte(pick(random, COATS));
  const legs = matte(pick(random, TROUSERS));
  const skin = matte(pick(random, SKIN));
  const shoes = matte("#1b1b1d");
  const figure = new Group();
  const body = new Group();
  figure.add(body);

  const limb = (side: number) => {
    const hip = new Group();
    hip.position.set(side * 0.09, 0.9, 0);
    const knee = new Group();
    knee.position.y = -0.44;
    knee.add(mesh(SHIN, legs), mesh(FOOT, shoes, 0, -0.46, 0.06));
    hip.add(mesh(THIGH, legs), knee);
    const shoulder = new Group();
    shoulder.position.set(side * 0.225, 1.44, 0);
    shoulder.add(mesh(ARM, coat), mesh(HAND, skin, 0, -0.6, 0));
    body.add(hip, shoulder);
    return { hip, knee, shoulder };
  };
  const left = limb(-1);
  const right = limb(1);

  body.add(
    mesh(PELVIS, legs, 0, 0.92, 0),
    mesh(TORSO, coat, 0, 1.24, 0),
    mesh(HEAD, skin, 0, 1.63, 0),
    mesh(HAIR, matte(pick(random, HAIRS)), 0, 1.645, -0.012),
  );
  const outfit = random();
  if (outfit < 0.3) body.add(mesh(SKIRT, coat, 0, 0.78, 0));
  else if (outfit < 0.5) body.add(mesh(PACK, matte(pick(random, COATS)), 0, 1.26, -0.2));
  else if (outfit < 0.65) left.shoulder.add(mesh(BAG, matte("#3a2a20"), -0.06, -0.62, 0));

  const umbrella = new Group();
  umbrella.add(
    mesh(UMBRELLA, matte(pick(random, BROLLIES)), 0.12, 2.12, 0.05),
    mesh(HANDLE, shoes, 0.12, 1.72, 0.05),
  );
  umbrella.visible = false;
  body.add(umbrella);
  figure.scale.setScalar(0.9 + random() * 0.18);
  const stride = 1.35 + random() * 0.3;

  return {
    figure,
    speed: 1.05 + random() * 0.6,
    stride,
    walk(distance, moving = 1) {
      const phase = (distance / stride) * Math.PI * 2;
      const swing = Math.sin(phase) * moving;
      // A leg swings forward straight and bends as it trails.
      left.hip.rotation.x = -0.5 * swing;
      right.hip.rotation.x = 0.5 * swing;
      left.knee.rotation.x = 0.9 * Math.max(0, Math.sin(phase - 1.2)) * moving;
      right.knee.rotation.x = 0.9 * Math.max(0, Math.sin(phase - 1.2 + Math.PI)) * moving;
      left.shoulder.rotation.x = 0.4 * swing;
      right.shoulder.rotation.x = umbrella.visible ? -1.2 : -0.4 * swing;
      body.position.y = 0.03 * Math.abs(Math.cos(phase)) * moving;
    },
    shelter(open) {
      umbrella.visible = open;
    },
  };
}

// ---------------------------------------------------------------------------
// Vehicles

type Outline = [number, number][];

/** A side view, swept across the width of the vehicle and gently rounded. */
function swept(outline: Outline, width: number) {
  const shape = new Shape();
  outline.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  const bevel = 0.07;
  return new ExtrudeGeometry(shape, {
    depth: width - 2 * bevel,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  }).translate(0, 0, -width / 2 + bevel);
}

interface Model {
  body: Outline;
  cabin: Outline;
  /** Roof panel: from, to, height. */
  roof: [number, number, number];
  width: number;
  axles: [number, number];
}

const MODELS: Record<string, Model> = {
  saloon: {
    body: [
      [-2.2, 0.32],
      [-2.25, 0.8],
      [-1.9, 0.94],
      [2.0, 0.9],
      [2.25, 0.74],
      [2.25, 0.32],
    ],
    cabin: [
      [-1.6, 0.9],
      [-1.05, 1.42],
      [0.5, 1.42],
      [1.15, 0.9],
    ],
    roof: [-1.05, 0.5, 1.43],
    width: 1.8,
    axles: [-1.35, 1.4],
  },
  hatch: {
    body: [
      [-1.95, 0.32],
      [-2.0, 0.85],
      [-1.8, 0.95],
      [1.75, 0.92],
      [2.0, 0.76],
      [2.0, 0.32],
    ],
    cabin: [
      [-1.85, 0.92],
      [-1.6, 1.46],
      [0.35, 1.46],
      [1.0, 0.92],
    ],
    roof: [-1.6, 0.35, 1.47],
    width: 1.76,
    axles: [-1.25, 1.25],
  },
  estate: {
    body: [
      [-2.35, 0.36],
      [-2.4, 0.95],
      [-2.2, 1.08],
      [2.05, 1.04],
      [2.35, 0.84],
      [2.35, 0.36],
    ],
    cabin: [
      [-2.25, 1.05],
      [-2.05, 1.72],
      [0.45, 1.72],
      [1.2, 1.05],
    ],
    roof: [-2.05, 0.45, 1.73],
    width: 1.9,
    axles: [-1.45, 1.45],
  },
};

const WHEEL = new CylinderGeometry(0.34, 0.34, 0.24, 18).rotateX(Math.PI / 2);
const HUB = new CylinderGeometry(0.2, 0.2, 0.25, 12).rotateX(Math.PI / 2);
const LAMP = new BoxGeometry(0.06, 0.14, 0.34);
const PLATE = new BoxGeometry(0.03, 0.11, 0.5);
const MIRROR = new BoxGeometry(0.12, 0.09, 0.16);
const PAINT = [
  "#b8bcc2",
  "#1f2227",
  "#8a1f24",
  "#274a7a",
  "#e8e6e0",
  "#4d5a4a",
  "#6a6f76",
  "#2f2a3a",
  "#a39a86",
];
const shapes = new Map<string, { body: ExtrudeGeometry; cabin: ExtrudeGeometry }>();

export interface Lamps {
  head: MeshBasicMaterial;
  tail: MeshBasicMaterial;
  /** Lit windows of buses and trams. */
  saloon: MeshLambertMaterial;
}

export function createLamps(): Lamps {
  return {
    head: luminous("#fff3d6"),
    tail: luminous("#ff2a1a"),
    saloon: behindPane(
      new MeshLambertMaterial({ color: "#1c2126", emissive: "#ffe6b8", emissiveIntensity: 0 }),
    ),
  };
}

export interface Vehicle {
  /** Stands on its wheels and faces +x. */
  readonly body: Group;
  /** Half its length, and the height of its lamps. */
  readonly reach: number;
  readonly lampHeight: number;
}

function wheels(body: Group, xs: number[], halfTrack: number) {
  const tyre = matte("#141518");
  const rim = matte("#9a9da2");
  for (const x of xs) {
    for (const side of [-1, 1]) {
      body.add(
        mesh(WHEEL, tyre, x, 0.34, side * halfTrack),
        mesh(HUB, rim, x, 0.34, side * halfTrack),
      );
    }
  }
}

function lights(body: Group, lamps: Lamps, reach: number, height: number, halfWidth: number) {
  const white = matte("#e8e6e0");
  for (const side of [-1, 1]) {
    body.add(
      mesh(LAMP, lamps.head, reach, height, side * halfWidth),
      mesh(LAMP, lamps.tail, -reach, height, side * halfWidth),
    );
  }
  body.add(
    mesh(PLATE, white, reach + 0.01, height - 0.22, 0),
    mesh(PLATE, white, -reach - 0.01, height - 0.22, 0),
  );
}

/** A car of a random make and colour; one in eight is a taxi. */
export function createCar(random: Random, lamps: Lamps): Vehicle {
  const loaded = castVehicle(random() < 0.12 ? "taxi" : "car", random, lamps);
  if (loaded) return loaded;
  const name = pick(random, Object.keys(MODELS));
  const model = MODELS[name];
  let geometry = shapes.get(name);
  if (!geometry) {
    geometry = {
      body: swept(model.body, model.width),
      cabin: swept(model.cabin, model.width - 0.14),
    };
    shapes.set(name, geometry);
  }
  const taxi = random() < 0.12;
  const paint = matte(taxi ? "#e0b21c" : pick(random, PAINT));
  const body = new Group();
  const [from, to, top] = model.roof;
  body.add(
    mesh(geometry.body, paint),
    mesh(geometry.cabin, matte("#161b20")),
    mesh(new BoxGeometry(to - from, 0.05, model.width - 0.2), paint, (from + to) / 2, top, 0),
    mesh(new BoxGeometry(4.2, 0.12, model.width - 0.1), matte("#1a1b1d"), 0, 0.28, 0),
  );
  for (const side of [-1, 1])
    body.add(mesh(MIRROR, paint, model.cabin[3][0] - 0.1, 1, side * (model.width / 2 + 0.06)));
  if (taxi)
    body.add(mesh(new BoxGeometry(0.34, 0.13, 0.2), luminous("#ffe27a", 1.5), -0.2, top + 0.1, 0));
  wheels(body, model.axles, model.width / 2 - 0.1);
  const reach = model.body[4][0];
  lights(body, lamps, reach, 0.68, model.width / 2 - 0.28);
  return { body, reach, lampHeight: 0.68 };
}

/** A box van, plain or sign-written. */
export function createVan(random: Random, lamps: Lamps): Vehicle {
  const loaded = castVehicle(random() < 0.5 ? "van" : "truck", random, lamps);
  if (loaded) return loaded;
  const body = new Group();
  const paint = matte(pick(random, ["#e8e6e0", "#d9d2c0", "#2f5a8a", "#8a2f2a", "#3f6a4a"]));
  const hold = swept(
    [
      [-2.7, 0.4],
      [-2.7, 2.25],
      [1.2, 2.25],
      [1.2, 0.4],
    ],
    2.05,
  );
  const cab = swept(
    [
      [1.2, 0.4],
      [1.2, 2.0],
      [1.75, 2.0],
      [2.55, 1.2],
      [2.7, 0.9],
      [2.7, 0.4],
    ],
    1.95,
  );
  body.add(
    mesh(hold, paint),
    mesh(cab, paint),
    mesh(new BoxGeometry(0.7, 0.62, 1.8), matte("#161b20"), 2.02, 1.55, 0).rotateZ(-0.78),
    mesh(new BoxGeometry(0.6, 0.55, 1.99), matte("#161b20"), 1.55, 1.6, 0),
  );
  wheels(body, [-1.7, 1.8], 0.92);
  lights(body, lamps, 2.7, 0.75, 0.75);
  return { body, reach: 2.7, lampHeight: 0.75 };
}

/** A city bus with a band of windows and a route sign. */
export function createBus(lamps: Lamps): Vehicle {
  const loaded = castVehicle("bus", Math.random, lamps);
  if (loaded) return loaded;
  const body = new Group();
  const livery = matte("#b5372e");
  body.add(
    mesh(
      swept(
        [
          [-5.9, 0.38],
          [-5.9, 3.0],
          [5.6, 3.0],
          [5.95, 2.4],
          [5.95, 0.38],
        ],
        2.5,
      ),
      livery,
    ),
    mesh(new BoxGeometry(11.2, 1.0, 2.53), lamps.saloon, -0.1, 2.05, 0),
    mesh(new BoxGeometry(0.1, 1.3, 2.2), lamps.saloon, 5.92, 1.9, 0),
    mesh(new BoxGeometry(11.6, 0.34, 2.52), matte("#e9e4d6"), 0, 1.25, 0),
    mesh(new BoxGeometry(0.08, 0.3, 1.5), luminous("#ffb03a", 1.2), 5.94, 2.75, 0),
  );
  wheels(body, [-3.6, 3.7], 1.12);
  lights(body, lamps, 5.95, 0.85, 0.95);
  return { body, reach: 5.95, lampHeight: 0.85 };
}

/** A three-car tram with its pantograph. */
export function createTram(lamps: Lamps): Vehicle {
  const loaded = castVehicle("tram", Math.random, lamps);
  if (loaded) return loaded;
  const body = new Group();
  const cream = matte("#e6dfcc");
  const green = matte("#2f6a52");
  for (const x of [-9.4, 0, 9.4]) {
    body.add(
      mesh(
        swept(
          [
            [-4.6, 0.35],
            [-4.6, 3.1],
            [4.6, 3.1],
            [4.6, 0.35],
          ],
          2.4,
        ),
        cream,
        x,
        0,
        0,
      ),
      mesh(new BoxGeometry(9.1, 1.05, 2.44), green, x, 0.95, 0),
      mesh(new BoxGeometry(8.6, 1.0, 2.43), lamps.saloon, x, 2.15, 0),
      mesh(new BoxGeometry(2, 0.35, 1.9), matte("#1d1f22"), x - 2.6, 0.3, 0),
      mesh(new BoxGeometry(2, 0.35, 1.9), matte("#1d1f22"), x + 2.6, 0.3, 0),
    );
  }
  body.add(
    mesh(new BoxGeometry(0.5, 2.6, 2.1), matte("#2a2c30"), -4.7, 1.7, 0),
    mesh(new BoxGeometry(0.5, 2.6, 2.1), matte("#2a2c30"), 4.7, 1.7, 0),
    mesh(new BoxGeometry(0.06, 1.5, 0.06), matte("#2a2c30"), 0.6, 3.85, 0).rotateZ(0.6),
    mesh(new BoxGeometry(0.06, 0.06, 1.6), matte("#2a2c30"), 1.0, 4.45, 0),
  );
  lights(body, lamps, 14.05, 0.9, 0.85);
  return { body, reach: 14.05, lampHeight: 0.9 };
}

/** Someone riding a bicycle. */
export function createCyclist(random: Random): Object3D {
  const rider = new Group();
  const steel = matte(pick(random, ["#b23a3a", "#2f5a8a", "#22252b", "#3f7a52"]));
  const tyre = new TorusGeometry(0.33, 0.022, 6, 22);
  const tube = (x: number, y: number, length: number, angle: number) =>
    mesh(new CylinderGeometry(0.018, 0.018, length, 6), steel, x, y, 0).rotateZ(angle);
  rider.add(
    mesh(tyre, matte("#151617"), -0.52, 0.35, 0),
    mesh(tyre, matte("#151617"), 0.52, 0.35, 0),
    tube(-0.14, 0.62, 0.68, -0.9),
    tube(0.2, 0.66, 0.74, 0.75),
    tube(0, 0.92, 0.62, Math.PI / 2),
    tube(0.5, 0.72, 0.76, -0.25),
    tube(-0.3, 0.72, 0.56, 0.35),
    mesh(new BoxGeometry(0.06, 0.04, 0.46), steel, 0.42, 1.08, 0),
    mesh(new BoxGeometry(0.24, 0.05, 0.12), matte("#1b1b1d"), -0.24, 0.99, 0),
  );
  const coat = matte(pick(random, COATS));
  const legs = matte(pick(random, TROUSERS));
  rider.add(
    mesh(TORSO, coat, -0.08, 1.3, 0).rotateZ(-0.45),
    mesh(HEAD, matte(pick(random, SKIN)), 0.1, 1.68, 0),
    mesh(
      new SphereGeometry(0.125, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5),
      matte("#d9d4c8"),
      0.1,
      1.7,
      0,
    ),
    mesh(ARM, coat, 0.08, 1.48, 0.16).rotateZ(1.0),
    mesh(ARM, coat, 0.08, 1.48, -0.16).rotateZ(1.0),
    mesh(THIGH, legs, -0.2, 1.0, 0.09).rotateZ(1.0),
    mesh(SHIN, legs, 0.17, 0.78, 0.09),
    mesh(THIGH, legs, -0.2, 1.0, -0.09).rotateZ(0.5),
    mesh(SHIN, legs, 0.02, 0.62, -0.09).rotateZ(-0.3),
  );
  return rider;
}
