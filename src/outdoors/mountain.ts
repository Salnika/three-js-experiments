import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  MeshLambertMaterial,
  Object3D,
  PlaneGeometry,
  Scene,
  SphereGeometry,
  Vector3,
} from "three";
import type { Material } from "three";
import { createFlora } from "./flora.ts";
import {
  Atmosphere,
  Batch,
  behindPane,
  box,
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
  roomLight,
  smoothstep,
} from "./kit.ts";
import type { Climate, Outdoor } from "./kit.ts";

/** Height of the snow under the balcony, and of the frozen lake. */
const BASE = -1.9;
const LAKE = -63;
/** The range across the valley, and the higher one behind it. */
const PEAKS = [
  { x: -340, z: -900, height: 250, radius: 260 },
  { x: 70, z: -1080, height: 340, radius: 300 },
  { x: 440, z: -880, height: 220, radius: 240 },
  { x: -760, z: -820, height: 190, radius: 280 },
  { x: 820, z: -1000, height: 210, radius: 290 },
  { x: -1500, z: -2500, height: 470, radius: 560 },
  { x: -300, z: -2900, height: 620, radius: 620 },
  { x: 900, z: -2650, height: 520, radius: 560 },
  { x: 2100, z: -2400, height: 430, radius: 540 },
  { x: -2600, z: -2300, height: 400, radius: 520 },
];
/** A ski run down the facing slope, from its top to the valley. */
const RUN = { top: new Vector3(330, 0, -890), foot: new Vector3(150, 0, -430) };

/** Where a skier is on the run, t going from 1 at the top to 0 at the foot. */
function onRun(t: number, out: Vector3): Vector3 {
  out.lerpVectors(RUN.foot, RUN.top, t);
  out.x += 16 * Math.sin(t * 22);
  out.y = height(out.x, out.z);
  return out;
}

/** The slope falling away from the chalet, the valley, then the ranges. */
function height(x: number, z: number): number {
  const away = -z;
  const slope = -62 * smoothstep(8, 190, away);
  let range = 80 * smoothstep(330, 820, away) * (0.55 + 0.9 * fbm(x / 260, z / 260, 3));
  range += 150 * smoothstep(1500, 2500, away) * (0.4 + fbm(x / 620 + 2, z / 620, 4));
  for (const peak of PEAKS) {
    const d = Math.hypot(x - peak.x, z - peak.z) / peak.radius;
    range += peak.height * Math.exp(-d * d);
  }
  // Crags, growing with altitude so the valley floor stays smooth.
  range *= 0.8 + 0.45 * fbm(x / 75, z / 75);
  range += 18 * (fbm(x / 26, z / 26) - 0.5) * smoothstep(15, 160, range);
  const flanks = 0.09 * Math.max(Math.abs(x) - 70, 0) * smoothstep(15, 200, away);
  const drifts = 0.7 * (fbm(x / 9, z / 9) - 0.5) * smoothstep(3, 30, away);
  return BASE + slope + range + flanks + drifts;
}

/** A timber chalet on a stone footing, its roof under a slab of snow. */
function createChalet(windows: Material): Group {
  const chalet = new Group();
  const timber = matte("#5a3f2a");
  const fresh = matte("#f4f6fb");
  chalet.add(
    box(7, 2.6, 6, matte("#b8b2a6"), 0, 1.3, 0),
    box(7.4, 2.6, 6.4, timber, 0, 3.9, 0),
    box(5.2, 5.2, 6.3, timber, 0, 5.2, 0).rotateZ(Math.PI / 4),
    box(7.8, 0.12, 1.1, timber, 0, 2.7, 3.6),
    box(7.8, 0.6, 0.08, timber, 0, 3.1, 4.1),
    box(0.8, 1.6, 0.8, matte("#8f8a80"), 1.8, 8, -1),
  );
  for (const side of [-1, 1]) {
    chalet.add(
      box(5.9, 0.25, 7.6, timber, side * 1.9, 7.15, 0).rotateZ(-side * (Math.PI / 4)),
      box(5.9, 0.3, 7.8, fresh, side * 1.78, 7.4, 0).rotateZ(-side * (Math.PI / 4)),
    );
    for (const z of [-3.22, 3.22]) {
      chalet.add(mesh(new BoxGeometry(1, 1, 0.08), windows, side * 1.9, 4, z));
    }
    chalet.add(mesh(new BoxGeometry(1, 1.1, 0.08), windows, side * 1.9, 1.4, 3.02));
  }
  return chalet;
}

/** View from a chalet balcony: a snowy slope, a valley, two walls of peaks. */
export function createMountain(): Outdoor {
  const scene = new Scene();
  const random = mulberry32(4810);
  const atmosphere = new Atmosphere();
  // The sun is behind the chalet, so it lights the faces we look at.
  atmosphere.sunSide = 0.45;
  const sky = createSky();
  const daylight = createDaylight(scene, 70);
  const weather = createPrecipitation();
  const halos = createHalos(64);
  scene.add(sky.mesh, weather.group, halos.mesh);
  const scratch = new Vector3();

  // --- Snow wherever it can hold, banded rock where it is too steep, dark
  // forest on the lower flanks, and blue distance on the far range.
  const snow = new Color("#f3f6fb");
  const blueSnow = new Color("#cbd9ef");
  const rock = new Color("#6a6c75");
  const darkRock = new Color("#45464d");
  const forest = new Color("#1d3528");
  const distance = new Color("#8fa5c4");
  const colour = (out: Color, x: number, z: number, y: number, level: number) => {
    out.copy(snow).lerp(blueSnow, fbm(x / 40, z / 40) * 0.6);
    const steep = 1 - smoothstep(0.42, 0.66, level + 0.14 * (fbm(x / 18, z / 18) - 0.5));
    const strata = 0.5 + 0.5 * Math.sin(y * 0.22 + 6 * fbm(x / 120, z / 120));
    out.lerp(rock, steep * smoothstep(-40, 40, y)).lerp(darkRock, steep * strata * 0.55);
    const toRun = Math.abs(
      x - (RUN.foot.x + ((RUN.top.x - RUN.foot.x) * (-z + RUN.foot.z)) / (RUN.foot.z - RUN.top.z)),
    );
    const piste = z < RUN.foot.z + 20 && z > RUN.top.z - 20 ? 1 - smoothstep(18, 30, toRun) : 0;
    const wooded =
      smoothstep(0.5, 0.62, fbm(x / 55 + 2, z / 55)) * smoothstep(260, 380, -z) * (1 - piste);
    out.lerp(forest, wooded * (1 - smoothstep(60, 200, y)) * (1 - steep));
    out.lerp(distance, smoothstep(1500, 2900, -z) * 0.6);
  };
  const crust = grain("#eeeeee", ["#ffffff", "#d6dbe4", "#c4cad6"], 7000, 33);
  const tucked = (x: number, z: number) => {
    const inside = (1 - smoothstep(230, 300, Math.abs(x))) * (1 - smoothstep(380, 460, -z));
    return height(x, z) - 0.3 - 3 * inside;
  };
  const ice = behindPane(
    new MeshLambertMaterial({ color: "#a9cbdd", emissive: "#3f6a82", emissiveIntensity: 0.25 }),
  );
  scene.add(
    createTerrain({
      width: 600,
      depth: 470,
      columns: 210,
      rows: 165,
      x: 0,
      z: -225,
      height,
      colour,
      map: crust,
      tile: 2.5,
    }),
    createTerrain({
      width: 8000,
      depth: 3500,
      columns: 270,
      rows: 130,
      x: 0,
      z: -1740,
      height: tucked,
      colour,
      map: crust,
      tile: 60,
    }),
    box(1700, 0.6, 180, ice, 0, LAKE, -262),
  );

  // --- Firs loaded with snow: full ones nearby, sparser ones down the slopes.
  const flora = createFlora({ seed: 23, snowy: true });
  flora.fir(-5.8, height(-5.8, -7.5), -7.5, 9);
  flora.fir(8.5, height(8.5, -16), -16, 12);
  flora.fir(-13, height(-13, -22), -22, 13);
  flora.fir(15, height(15, -9), -9, 8);
  for (let i = 0; i < 2600; i++) {
    const z = -12 - random() ** 1.25 * 1050;
    const x = (random() - 0.5) * (80 + -z * 2.6);
    const y = height(x, z);
    // Stands of trees with clearings between, off the lake, the run and the heights.
    const lake = y < LAKE + 2.5;
    const clear = fbm(x / 45 + 3, z / 45 + 8) < 0.5 || Math.abs(x) < 7 + -z * 0.05;
    if (lake || clear || y > 150) continue;
    onRun((RUN.foot.z - z) / (RUN.foot.z - RUN.top.z), scratch);
    if (z < RUN.foot.z && z > RUN.top.z && Math.abs(x - scratch.x) < 34) continue;
    flora.fir(x, y - 0.3, z, 8 + random() * 9, -z < 90 ? 1 : -z < 300 ? 0.55 : 0.4);
  }
  scene.add(...flora.build());

  // --- The balcony: a boarded rail capped with snow, right outside the pane.
  const unit = new BoxGeometry(1, 1, 1);
  const joinery = new Batch(unit, matte("#ffffff"));
  const timber = new Color("#4d3524");
  const fresh = new Color("#f4f6fb");
  const rail = BASE + 1.42;
  joinery.add(0, BASE + 0.1, -0.95, 11, 0.14, 1.8, 0, 0, 0, timber);
  joinery.add(0, BASE + 0.19, -0.95, 11, 0.05, 1.7, 0, 0, 0, fresh);
  joinery.add(0, rail, -1.7, 11, 0.09, 0.13, 0, 0, 0, timber);
  joinery.add(0, rail + 0.09, -1.7, 11, 0.09, 0.19, 0, 0, 0, fresh);
  joinery.add(0, BASE + 0.4, -1.7, 11, 0.07, 0.08, 0, 0, 0, timber);
  for (let x = -5.4; x <= 5.4; x += 0.225) {
    // Boards with a waist cut into them, in the alpine fashion.
    joinery.add(x, BASE + 0.62, -1.7, 0.16, 0.38, 0.03, 0, 0, 0, timber);
    joinery.add(x, BASE + 0.9, -1.7, 0.09, 0.2, 0.03, 0, 0, 0, timber);
    joinery.add(x, BASE + 1.17, -1.7, 0.16, 0.38, 0.03, 0, 0, 0, timber);
  }
  for (const x of [-5.5, -2.75, 0, 2.75, 5.5])
    joinery.add(x, BASE + 0.8, -1.7, 0.14, 1.4, 0.14, 0, 0, 0, timber);
  // The eave above the window, a pair of skis propped against the rail.
  joinery.add(0, 1.02, -0.4, 9, 0.22, 0.7, 0, 0, 0, timber);
  joinery.add(0, 1.2, -0.42, 9, 0.16, 0.82, 0, 0, 0, fresh);
  for (const x of [-3.6, -1.2, 1.2, 3.6])
    joinery.add(x, 0.98, -0.5, 0.16, 0.2, 1.1, 0, 0, 0, timber);
  joinery.add(1.86, BASE + 1.0, -1.58, 0.09, 1.9, 0.02, 0, 0.12, 0.05, new Color("#c2332b"));
  joinery.add(1.98, BASE + 1.0, -1.58, 0.09, 1.9, 0.02, 0, 0.12, -0.03, new Color("#c2332b"));
  scene.add(joinery.build());

  const frozen = matte("#e6f2f9");
  for (let i = 0; i < 70; i++) {
    const length = 0.05 + random() ** 2 * 0.24;
    const icicle = mesh(
      new ConeGeometry(0.006 + length * 0.04, length, 6),
      frozen,
      -3.4 + random() * 6.8,
      0.9 - length / 2,
      -0.55 - random() * 0.22,
    );
    icicle.rotation.x = Math.PI;
    scene.add(icicle);
  }
  // A lantern hangs from the eave.
  const lanternGlass = luminous("#ffc27a");
  const lanternAt = new Vector3(-1.55, 0.52, -1.1);
  scene.add(
    box(0.012, 0.36, 0.012, matte("#1c1c1e"), lanternAt.x, lanternAt.y + 0.27, lanternAt.z),
    box(0.11, 0.16, 0.11, lanternGlass, lanternAt.x, lanternAt.y, lanternAt.z),
    mesh(
      new ConeGeometry(0.11, 0.07, 4).rotateY(Math.PI / 4),
      matte("#1c1c1e"),
      lanternAt.x,
      lanternAt.y + 0.115,
      lanternAt.z,
    ),
  );

  // --- A village by the lake; its windows glow once the light goes.
  const warm = luminous("#ffc27a");
  const warmth = new Color("#ffb060");
  const homes: Vector3[] = [];
  for (let i = 0; i < 26; i++) {
    const x = -150 + random() * 330;
    const z = -128 - random() * 62;
    const y = height(x, z);
    if (y < LAKE + 1.5) continue;
    const chalet = createChalet(warm);
    chalet.position.set(x, y - 0.4, z);
    chalet.rotation.y = (random() - 0.5) * 1.2;
    chalet.scale.setScalar(0.9 + random() * 0.5);
    homes.push(new Vector3(x, y + 3.5, z));
    scene.add(chalet);
  }
  const church = new Group();
  church.add(
    box(8, 8, 18, matte("#e9e4da"), 0, 4, 0),
    box(8.6, 0.4, 18.6, matte("#f4f6fb"), 0, 8.2, 0),
    box(5, 20, 5, matte("#e9e4da"), 0, 10, 11),
    mesh(new ConeGeometry(3.9, 13, 4).rotateY(Math.PI / 4), matte("#3a281c"), 0, 26.5, 11),
  );
  church.position.set(24, height(24, -176) - 0.4, -176);
  scene.add(church);

  // --- A ski run with its chairlift, and skiers coming down it.
  const lift = new Batch(unit, matte("#ffffff"));
  const steel = new Color("#3a3d42");
  const liftFoot = new Vector3(
    RUN.foot.x + 42,
    height(RUN.foot.x + 42, RUN.foot.z) + 9,
    RUN.foot.z,
  );
  const liftTop = new Vector3(RUN.top.x + 42, height(RUN.top.x + 42, RUN.top.z) + 9, RUN.top.z);
  const span = liftTop.clone().sub(liftFoot);
  for (let i = 0; i <= 6; i++) {
    scratch.copy(liftFoot).addScaledVector(span, i / 6);
    const ground = height(scratch.x, scratch.z);
    lift.add(
      scratch.x,
      (ground + scratch.y) / 2,
      scratch.z,
      0.8,
      scratch.y - ground,
      0.8,
      0,
      0,
      0,
      steel,
    );
    lift.add(scratch.x, scratch.y, scratch.z, 5, 0.4, 0.5, 0.4, 0, 0, steel);
  }
  scene.add(lift.build());
  const cable = mesh(new CylinderGeometry(0.1, 0.1, span.length(), 5), matte("#2c2e33"));
  cable.position.copy(liftFoot).addScaledVector(span, 0.5);
  cable.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), span.clone().normalize());
  scene.add(cable);
  const chairs = new InstancedMesh(new BoxGeometry(2.2, 1.6, 0.9), matte("#30343a"), 22);
  const skiers = new InstancedMesh(new CylinderGeometry(0.35, 0.3, 1.8, 6), matte("#ffffff"), 26);
  const jackets = ["#d9342b", "#2f6fd9", "#f2c935", "#3fa35a", "#d95fb0", "#f08a2a"].map(
    (c) => new Color(c),
  );
  for (let i = 0; i < skiers.count; i++) skiers.setColorAt(i, jackets[i % jackets.length]);
  chairs.frustumCulled = false;
  skiers.frustumCulled = false;
  scene.add(chairs, skiers);
  const dummy = new Object3D();

  // --- A cable car crossing the valley, and an eagle on the wind.
  const lower = new Vector3(-230, height(-230, -150) + 26, -150);
  const upper = new Vector3(-420, height(-420, -760) + 30, -760);
  const way = upper.clone().sub(lower);
  const rope = mesh(new CylinderGeometry(0.12, 0.12, way.length(), 5), matte("#2c2e33"));
  rope.position.copy(lower).addScaledVector(way, 0.5);
  rope.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), way.clone().normalize());
  scene.add(rope);
  const cabins = [0, 1].map(() => {
    const cabin = new Group();
    cabin.add(
      box(3.4, 2.7, 2.5, matte("#b3261e"), 0, -2.7, 0),
      box(3.5, 1, 2.6, matte("#1d2228"), 0, -2.2, 0),
      box(0.15, 1.5, 0.15, matte("#2c2e33"), 0, -0.7, 0),
    );
    scene.add(cabin);
    return cabin;
  });
  for (const station of [lower, upper]) {
    const ground = height(station.x, station.z);
    scene.add(
      box(
        1.4,
        station.y - ground,
        1.4,
        matte("#5a5d63"),
        station.x,
        (station.y + ground) / 2,
        station.z,
      ),
    );
  }
  const eagle = new Group();
  const feathers = behindPane(new MeshLambertMaterial({ color: "#2a2018", side: DoubleSide }));
  const span2 = new PlaneGeometry(1.1, 0.34).translate(0.55, 0, 0).rotateX(-Math.PI / 2);
  const wings = [mesh(span2, feathers), mesh(span2, feathers)];
  wings[1].rotation.y = Math.PI;
  eagle.add(...wings, mesh(new SphereGeometry(0.14, 8, 6).scale(1, 1, 2.2), feathers));
  scene.add(eagle);

  const light = roomLight();
  const halo = new Color();
  const climate: Climate = { hour: 9.5, weather: "clear" };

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
      // Thin, dry air: the far range stays sharp three kilometres off.
      daylight.fog.density = atmosphere.hazeDensity * 0.4;
      weather.update(seconds, atmosphere);

      const dusk = Math.min(1, atmosphere.night * 1.6);
      warm.color.copy(warmth).multiplyScalar(0.3 + 5 * dusk);
      lanternGlass.color.copy(warmth).multiplyScalar(0.4 + 5 * dusk);
      let index = 0;
      for (const home of homes) {
        halos.set(
          index++,
          home.x,
          home.y,
          home.z,
          12,
          halo.copy(warmth).multiplyScalar(1.3 * dusk),
        );
      }
      halos.set(
        index++,
        lanternAt.x,
        lanternAt.y,
        lanternAt.z,
        1.1,
        halo.copy(warmth).multiplyScalar(0.3 + 1.2 * dusk),
      );
      halos.commit();

      cabins.forEach((cabin, i) => {
        const along = 0.5 + 0.5 * Math.sin(seconds * 0.035 + i * Math.PI);
        cabin.position.copy(lower).addScaledVector(way, along);
      });
      for (let i = 0; i < chairs.count; i++) {
        // Chairs go up one side of the cable and come down the other.
        const along = (seconds * 0.012 + i / chairs.count) % 1;
        const up = along < 0.5;
        dummy.position.copy(liftFoot).addScaledVector(span, up ? along * 2 : 2 - along * 2);
        dummy.position.x += up ? -2 : 2;
        dummy.position.y -= 2.4;
        dummy.rotation.set(0, 0.4, 0);
        dummy.updateMatrix();
        chairs.setMatrixAt(i, dummy.matrix);
      }
      for (let i = 0; i < skiers.count; i++) {
        const t = 1 - ((seconds * (0.011 + (i % 5) * 0.0013) + i * 0.137) % 1);
        onRun(t, dummy.position);
        dummy.position.x += ((i * 7) % 11) - 5;
        dummy.position.y = height(dummy.position.x, dummy.position.z) + 0.9;
        dummy.rotation.set(0, 0, 0.25 * Math.cos(t * 22));
        dummy.updateMatrix();
        skiers.setMatrixAt(i, dummy.matrix);
      }
      chairs.instanceMatrix.needsUpdate = true;
      skiers.instanceMatrix.needsUpdate = true;

      const turn = seconds * 0.16;
      eagle.position.set(
        -30 + 45 * Math.cos(turn),
        22 + 5 * Math.sin(turn * 0.7),
        -90 + 35 * Math.sin(turn),
      );
      eagle.rotation.set(0, -turn, 0.3);
      eagle.scale.setScalar(2.2);

      atmosphere.light(light);
      light.glow.lerp(warmth, 0.5 * dusk);
      light.glowStrength += 0.05 * dusk;
    },
  };
}
