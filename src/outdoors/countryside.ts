import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  MeshLambertMaterial,
  PlaneGeometry,
  Scene,
  SphereGeometry,
} from "three";
import type { Mesh } from "three";
import { createCar, createLamps } from "./figures.ts";
import { createFlora } from "./flora.ts";
import {
  Atmosphere,
  Batch,
  behindPane,
  box,
  createDaylight,
  createPrecipitation,
  createSky,
  createTerrain,
  fbm,
  grain,
  matte,
  mesh,
  mulberry32,
  noise,
  roomLight,
  smoothstep,
} from "./kit.ts";
import type { Climate, Outdoor } from "./kit.ts";

/** Height of the meadow right outside the window. */
const GROUND = -1.45;
/** The pond in the dip, and the lane that crosses the view. */
const POND = { x: -34, z: -62, radius: 17 };
const LANE = -128;

/** How far the lane wanders from its line, for a given x. */
const laneZ = (x: number) => LANE + 14 * Math.sin(x / 90) + 6 * Math.sin(x / 37);

/** The lie of the land: level by the house, a dip, then hills on the horizon. */
function height(x: number, z: number): number {
  const away = Math.hypot(x * 0.6, z);
  const rolling = (fbm(x / 110 + 4, z / 110 + 9) - 0.5) * 18 * smoothstep(14, 130, away);
  const dip = -8 * smoothstep(20, 150, away) * (1 - smoothstep(300, 600, away));
  const hills = 95 * smoothstep(320, 1100, away) * fbm(x / 330, z / 330, 4);
  const ranges = 360 * smoothstep(1300, 2700, away) * (0.35 + fbm(x / 700 + 5, z / 700, 4));
  // The pond sits in a hollow of its own.
  const hollow =
    -1.6 * (1 - smoothstep(0.6, 1.5, Math.hypot(x - POND.x, z - POND.z) / POND.radius));
  return GROUND + rolling + dip + hills + ranges + hollow;
}

/** Open country: a meadow, a pond, fields and hedgerows rolling to far hills. */
export function createCountryside(): Outdoor {
  const scene = new Scene();
  const random = mulberry32(1871);
  const atmosphere = new Atmosphere();
  const sky = createSky();
  const daylight = createDaylight(scene, 70);
  const weather = createPrecipitation();
  scene.add(sky.mesh, weather.group);

  // --- The land, in a patchwork of pasture, crops and ploughed earth.
  const pasture = new Color("#6aa644");
  const lush = new Color("#3f7d2f");
  const crops = [
    new Color("#dcc64a"),
    new Color("#8fb04a"),
    new Color("#a07a4c"),
    new Color("#c9d27a"),
    new Color("#6f9a3a"),
  ];
  const road = new Color("#8f8a80");
  const bank = new Color("#6a5a3c");
  const heath = new Color("#5a6f4a");
  const blueHills = new Color("#5f7896");
  const colour = (out: Color, x: number, z: number, _y: number, level: number) => {
    const away = Math.hypot(x * 0.6, z);
    out.copy(pasture).lerp(lush, fbm(x / 9, z / 9));
    if (away > 60) {
      // Fields are told apart by a coarse, stepped noise; rows run across them.
      const field = Math.floor(noise(x / 85 + 3, z / 110 + 1) * 10);
      const rows = 0.9 + 0.1 * Math.sin((field % 2 === 0 ? x : z) * 1.6);
      out.lerp(crops[field % crops.length], smoothstep(60, 95, away) * 0.9).multiplyScalar(rows);
    }
    out.lerp(heath, smoothstep(500, 1100, away) * 0.8);
    out.lerp(blueHills, smoothstep(1400, 2600, away) * 0.85);
    out.lerp(road, 1 - smoothstep(2.2, 3.4, Math.abs(z - laneZ(x))));
    out.lerp(bank, 1 - smoothstep(0.95, 1.2, Math.hypot(x - POND.x, z - POND.z) / POND.radius));
    out.multiplyScalar(0.75 + 0.25 * level);
  };
  const detail = grain("#e2e2e2", ["#ffffff", "#bdbdbd", "#f4f4f4", "#a8a8a8"], 9000, 21);
  // A fine sheet near the house; a coarse one, tucked under it, to the horizon.
  const tucked = (x: number, z: number) => {
    const inside = (1 - smoothstep(250, 320, Math.abs(x))) * (1 - smoothstep(340, 410, -z));
    return height(x, z) - 0.3 - 3 * inside;
  };
  scene.add(
    createTerrain({
      width: 640,
      depth: 420,
      columns: 220,
      rows: 150,
      x: 0,
      z: -200,
      height,
      colour,
      map: detail,
      tile: 3,
    }),
    createTerrain({
      width: 7000,
      depth: 3200,
      columns: 200,
      rows: 110,
      x: 0,
      z: -1590,
      height: tucked,
      colour,
      map: detail,
      tile: 40,
    }),
  );
  const water = behindPane(
    new MeshLambertMaterial({ color: "#7fa9c4", emissive: "#3a5f7a", emissiveIntensity: 0.5 }),
  );
  const pond = mesh(
    new CylinderGeometry(POND.radius * 1.3, POND.radius * 1.3, 0.2, 48),
    water,
    POND.x,
    height(POND.x, POND.z) + 0.9,
    POND.z,
  );
  pond.castShadow = false;
  scene.add(pond);

  // --- Trees, hedges and grass.
  const flora = createFlora({ seed: 5 });
  const orchard = createFlora({ seed: 9, autumn: true });
  flora.broadleaf(7, height(7, -12), -12, 13);
  flora.broadleaf(-11, height(-11, -19), -19, 10);
  flora.broadleaf(-4.5, GROUND, -7.6, 5.5);
  for (let i = 0; i < 620; i++) {
    const z = -30 - random() ** 1.5 * 1500;
    const x = (random() - 0.5) * (160 + -z * 2.2);
    // Trees gather along hedgerow lines and in copses, off the lane and pond.
    const hedge = noise(x / 28 + 7, z / 70) > 0.6 || noise(x / 140, z / 140 + 4) > 0.68;
    if (
      !hedge ||
      Math.abs(z - laneZ(x)) < 7 ||
      Math.hypot(x - POND.x, z - POND.z) < POND.radius * 1.5
    )
      continue;
    const far = -z > 420;
    (i % 9 === 0 ? orchard : flora).broadleaf(
      x,
      height(x, z) - 0.2,
      z,
      (far ? 14 : 8) + random() * 9,
    );
  }
  // A hedge along the lane, and reeds and willows round the pond.
  for (let x = -260; x < 260; x += 2.4) {
    const z = laneZ(x) + 4.6;
    flora.bush(x, height(x, z), z, 2 + random() * 0.9);
  }
  for (let i = 0; i < 26; i++) {
    const angle = random() * Math.PI * 2;
    const x = POND.x + Math.cos(angle) * POND.radius * 1.35;
    const z = POND.z + Math.sin(angle) * POND.radius * 1.35;
    if (i % 5 === 0) flora.broadleaf(x, height(x, z), z, 6 + random() * 3);
    else flora.grass(x, height(x, z), z, 1.5 + random() * 0.8);
  }
  // Tall grass and wild flowers: thick under the window, thinning with distance.
  for (let i = 0; i < 5200; i++) {
    const z = -0.35 - random() ** 1.9 * 42;
    const x = (random() - 0.5) * (16 + -z * 1.5);
    const near = -z < 6;
    flora.grass(x, height(x, z), z, (near ? 0.7 : 0.45) + random() * 0.45);
  }
  scene.add(...flora.build(), ...orchard.build());

  // --- A post-and-rail fence at the end of the garden, with a gate.
  const unit = new BoxGeometry(1, 1, 1);
  const timber = new Batch(unit, matte("#6b5a47"));
  for (let x = -60; x <= 60; x += 2.2) {
    const y = height(x, -6.2);
    timber.add(x, y + 0.6, -6.2, 0.13, 1.3, 0.13, 0, 0, (random() - 0.5) * 0.06);
    if (Math.abs(x - 3) < 1.6) continue;
    for (const rail of [0.45, 0.8, 1.12])
      timber.add(x + 1.1, y + rail, -6.14, 2.2, 0.09, 0.04, 0, 0, (random() - 0.5) * 0.03);
  }
  scene.add(timber.build());

  // --- A farm across the fields: house, barn, silo and a tractor at work.
  const farmAt = { x: 52, z: -150 };
  const farm = new Group();
  const tiles = matte("#a3472f");
  farm.add(
    box(11, 5, 7.5, matte("#ece4d2"), 0, 2.5, 0),
    mesh(new ConeGeometry(8.4, 3.6, 4).rotateY(Math.PI / 4).scale(1, 1, 0.72), tiles, 0, 6.8, 0),
    box(0.9, 2.2, 0.9, matte("#8f8a80"), 3, 7.4, 0.5),
    box(16, 6, 9, matte("#7a2f26"), -19, 3, -5),
    mesh(
      new ConeGeometry(11.2, 4, 4).rotateY(Math.PI / 4).scale(1, 1, 0.62),
      matte("#4a4540"),
      -19,
      8,
      -5,
    ),
    box(3.2, 4.2, 0.2, matte("#3a2a20"), -19, 2.1, -0.45),
    mesh(new CylinderGeometry(2.4, 2.4, 11, 18), matte("#c9ccd0"), -32, 5.5, -2),
    mesh(
      new SphereGeometry(2.4, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      matte("#b0b4b8"),
      -32,
      11,
      -2,
    ),
  );
  for (const [wx, wy] of [
    [-3.2, 3.4],
    [0, 3.4],
    [3.2, 3.4],
    [-3.2, 1.4],
    [3.2, 1.4],
  ]) {
    farm.add(box(1.1, 1.2, 0.1, matte("#2a3038"), wx, wy, 3.78));
  }
  farm.position.set(farmAt.x, height(farmAt.x, farmAt.z), farmAt.z);
  farm.rotation.y = -0.3;
  scene.add(farm);

  const tractor = new Group();
  const green = matte("#2f7a3a");
  const tyre = matte("#1a1b1d");
  tractor.add(
    box(2.6, 0.9, 1.3, green, 0.3, 1.5, 0),
    box(1.5, 1.5, 1.4, matte("#232830"), -0.9, 2.5, 0),
    box(1.6, 0.1, 1.5, green, -0.9, 3.3, 0),
    mesh(new CylinderGeometry(0.06, 0.06, 1.2, 6), tyre, 1.2, 2.5, 0.4),
  );
  for (const side of [-0.8, 0.8]) {
    tractor.add(
      mesh(new CylinderGeometry(0.95, 0.95, 0.45, 16).rotateX(Math.PI / 2), tyre, -0.9, 0.95, side),
      mesh(new CylinderGeometry(0.55, 0.55, 0.3, 14).rotateX(Math.PI / 2), tyre, 1.3, 0.55, side),
    );
  }
  scene.add(tractor);

  // Round bales left in a mown field.
  const bale = new CylinderGeometry(0.75, 0.75, 1.3, 16).rotateZ(Math.PI / 2);
  const straw = matte("#d6bf6a");
  for (let i = 0; i < 22; i++) {
    const x = -95 + random() * 90;
    const z = -150 - random() * 90;
    const roll = mesh(bale, straw, x, height(x, z) + 0.7, z);
    roll.rotation.y = random() * Math.PI;
    scene.add(roll);
  }

  // --- A village with its church, further off, and windmills on the ridge.
  const roofs = ["#a3472f", "#8a3a2a", "#6f5a50", "#b5553a"].map(matte);
  const walls = ["#ece4d2", "#d9cfb8", "#f1ead8", "#c9bfa8"].map(matte);
  const villageAt = { x: -230, z: -520 };
  for (let i = 0; i < 38; i++) {
    const x = villageAt.x + (random() - 0.5) * 190;
    const z = villageAt.z + (random() - 0.5) * 120;
    const w = 7 + random() * 5;
    const h = 4 + random() * 3;
    const y = height(x, z);
    const house = new Group();
    house.add(
      box(w, h, 6, walls[i % walls.length], 0, h / 2, 0),
      mesh(
        new ConeGeometry(w * 0.74, 3, 4).rotateY(Math.PI / 4).scale(1, 1, 0.7),
        roofs[i % roofs.length],
        0,
        h + 1.5,
        0,
      ),
    );
    house.position.set(x, y, z);
    house.rotation.y = random() * Math.PI;
    scene.add(house);
  }
  const churchY = height(villageAt.x, villageAt.z);
  scene.add(
    box(9, 9, 22, matte("#e4dccb"), villageAt.x, churchY + 4.5, villageAt.z),
    box(6, 22, 6, matte("#e4dccb"), villageAt.x, churchY + 11, villageAt.z + 13),
    mesh(
      new ConeGeometry(4.6, 16, 4).rotateY(Math.PI / 4),
      matte("#4a4f58"),
      villageAt.x,
      churchY + 30,
      villageAt.z + 13,
    ),
  );

  const rotors: Group[] = [];
  const blade = new BoxGeometry(1.8, 34, 0.5).translate(0, 17, 0);
  const whitewash = matte("#eeeeea");
  for (const x of [-520, -330, 120, 300, 520]) {
    const z = -1150 - random() * 250;
    const base = height(x, z);
    const rotor = new Group();
    for (let b = 0; b < 3; b++) rotor.add(mesh(blade, whitewash).rotateZ((b * Math.PI * 2) / 3));
    rotor.position.set(x, base + 70, z + 3);
    rotors.push(rotor);
    scene.add(mesh(new CylinderGeometry(1.2, 2, 70, 12), whitewash, x, base + 35, z), rotor);
  }

  // --- Animals: cattle in the near pasture, sheep further up.
  const hides = ["#f0ece2", "#2a2420", "#7a4a2c", "#d9c9a8"].map(matte);
  const cattle: { head: Mesh; phase: number }[] = [];
  const beast = (x: number, z: number, size: number, hide: MeshLambertMaterial) => {
    const animal = new Group();
    const head = box(0.5, 0.45, 0.4, hide, 1.25, 0.9, 0);
    animal.add(
      mesh(new CylinderGeometry(0.48, 0.52, 1.9, 10).rotateZ(Math.PI / 2), hide, 0, 1.15, 0),
      box(0.3, 0.5, 0.3, hide, 0.95, 1.2, 0).rotateZ(-0.6),
      head,
      mesh(new CylinderGeometry(0.03, 0.03, 0.7, 5), hide, -1.0, 0.95, 0).rotateZ(0.25),
    );
    for (const lx of [-0.7, 0.7]) {
      for (const lz of [-0.24, 0.24])
        animal.add(mesh(new CylinderGeometry(0.09, 0.07, 0.75, 6), hide, lx, 0.37, lz));
    }
    animal.position.set(x, height(x, z), z);
    animal.rotation.y = random() * Math.PI * 2;
    animal.scale.setScalar(size);
    cattle.push({ head, phase: random() * 10 });
    scene.add(animal);
  };
  for (let i = 0; i < 12; i++)
    beast(-46 + random() * 60, -22 - random() * 30, 1, hides[i % hides.length]);
  for (let i = 0; i < 26; i++) beast(40 + random() * 70, -40 - random() * 60, 0.5, hides[0]);

  // --- A car on the lane now and then, and birds overhead.
  const visitor = createCar(random, createLamps());
  scene.add(visitor.body);
  const wing = new PlaneGeometry(0.55, 0.2).translate(0.275, 0, 0);
  const feathers = behindPane(new MeshLambertMaterial({ color: "#23211f", side: DoubleSide }));
  const flock: { bird: Group; wings: Mesh[]; offset: number; lift: number }[] = [];
  for (let i = 0; i < 11; i++) {
    const bird = new Group();
    const wings = [mesh(wing, feathers), mesh(wing, feathers)];
    wings[1].rotation.y = Math.PI;
    bird.add(...wings);
    bird.scale.setScalar(1.5);
    flock.push({ bird, wings, offset: i * 0.2 + random() * 0.1, lift: random() * 4 });
    scene.add(bird);
  }

  const light = roomLight();
  const climate: Climate = { hour: 11, weather: "clear" };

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

      for (const rotor of rotors) rotor.rotation.z = seconds * 0.6;
      for (const { head, phase } of cattle)
        head.position.y = 0.55 + 0.4 * Math.sin(seconds * 0.4 + phase) ** 2;
      for (const { bird, wings, offset, lift } of flock) {
        const turn = seconds * 0.12 - offset;
        bird.position.set(
          70 * Math.cos(turn) - 10,
          16 + lift + 3 * Math.sin(turn * 2),
          -70 + 30 * Math.sin(turn),
        );
        bird.rotation.y = -turn - Math.PI / 2;
        const flap = 0.65 * Math.sin(seconds * 7 + offset * 9);
        wings[0].rotation.z = flap;
        wings[1].rotation.z = -flap;
      }

      // The tractor ploughs up and down a field; the car follows the lane.
      const pass = (seconds * 0.02) % 2;
      const tx = -70 + 60 * (pass < 1 ? pass : 2 - pass);
      const tz = -200 - 3 * (Math.floor(seconds * 0.02) % 12);
      tractor.position.set(tx, height(tx, tz), tz);
      tractor.rotation.y = pass < 1 ? 0 : Math.PI;
      const cx = ((seconds * 13) % 900) - 450;
      const cz = laneZ(cx);
      visitor.body.position.set(cx, height(cx, cz) + 0.1, cz);
      visitor.body.rotation.y = -Math.atan2(laneZ(cx + 2) - cz, 2);

      atmosphere.light(light);
    },
  };
}
