import {
  AnimationMixer,
  Box3,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshLambertMaterial,
  Vector3,
} from "three";
import type { AnimationClip, Material, MeshStandardMaterial, Object3D } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import type { Lamps, Vehicle, Walker } from "./figures.ts";
import { behindPane, matte, mesh, pick } from "./kit.ts";
import type { Random } from "./kit.ts";

// Downloaded people and vehicles (see CREDITS.md). They are loaded once, up
// front; until then, or if a file is missing, the hand-built figures of
// figures.ts stand in.

const MODELS = `${import.meta.env.BASE_URL}assets/models/`;

const PEOPLE = [
  "man_suit",
  "man_a",
  "man_b",
  "man_sleeves",
  "woman_casual",
  "woman_a",
  "woman_tank",
  "woman_dress",
  "business_man",
  "casual_man",
  "hoodie",
  "woman_green",
  "woman_tee",
];

export type Ride = "car" | "taxi" | "van" | "truck" | "bus" | "tram";

/** Each vehicle file, what it is, and the size to bring it to, in metres. */
const RIDES: { file: string; kind: Ride; length?: number; height?: number; reversed?: boolean }[] =
  [
    { file: "sedan", kind: "car" },
    { file: "sedan_b", kind: "car", length: 3.9 },
    { file: "suv", kind: "car", length: 4.5 },
    { file: "sports", kind: "car" },
    { file: "pickup", kind: "car" },
    { file: "hatchback", kind: "car", length: 4 },
    { file: "stationwagon", kind: "car", length: 4.6 },
    { file: "taxi", kind: "taxi" },
    { file: "truck", kind: "truck", length: 6.4 },
    { file: "van", kind: "van", length: 5.2 },
    { file: "bus", kind: "bus", length: 11.5 },
    { file: "tram", kind: "tram", height: 3.6 },
  ];

interface Actor {
  scene: Object3D;
  walk: AnimationClip;
  idle?: AnimationClip;
  height: number;
}

interface Garage {
  body: Group;
  length: number;
  height: number;
}

const actors: Actor[] = [];
const garage = new Map<Ride, Garage[]>();

/** Clothes that may be dyed, by the name their material was given. */
const CLOTHES = /^(shirt|shirt2|lightjacket|dress|suit|purple|red|red_dark|pants)$/i;
/** Body colours of the cars that may be resprayed. */
const PAINTWORK = /^(blue|lightblue|white|red|green|orange)$/i;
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
  "#e0b44a",
];
const TROUSERS = ["#23262d", "#3a4658", "#4a3c30", "#1c1d21", "#5a5f66", "#2b3a5a"];
const PAINTS = [
  "#b8bcc2",
  "#1f2227",
  "#8a1f24",
  "#274a7a",
  "#e8e6e0",
  "#4d5a4a",
  "#6a6f76",
  "#2f2a3a",
  "#a39a86",
  "#7a2a2a",
];
const BROLLIES = ["#1f2430", "#b23a3a", "#2f6f8a", "#d9b23a", "#3a7a52", "#e8e4da"];
const UMBRELLA = new ConeGeometry(0.6, 0.2, 12);
const HANDLE = new CylinderGeometry(0.012, 0.012, 0.8, 5);

/** The cheap, matte equivalent of a loaded material, fit for the outdoors. */
function simplified(source: Material): MeshLambertMaterial {
  const standard = source as MeshStandardMaterial;
  const material = behindPane(
    new MeshLambertMaterial({
      color: standard.color,
      map: standard.map,
      vertexColors: standard.vertexColors,
      side: standard.side,
    }),
  );
  material.name = source.name;
  return material;
}

/** Swaps every material of a model for its simplified version, once each. */
function simplify(scene: Object3D) {
  const done = new Map<Material, MeshLambertMaterial>();
  scene.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const source = node.material as Material;
    let material = done.get(source);
    if (!material) {
      material = simplified(source);
      done.set(source, material);
    }
    node.material = material;
    node.castShadow = true;
    node.receiveShadow = true;
  });
}

/**
 * Turns a vehicle to face +x whatever way it was modelled, scales it, and
 * stands it on its wheels, centred.
 */
function park(scene: Object3D, spec: (typeof RIDES)[number]): Garage {
  simplify(scene);
  scene.updateMatrixWorld(true);
  // The long axis of the body, from the spread of its vertices on the ground.
  const point = new Vector3();
  const points: [number, number][] = [];
  scene.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const position = node.geometry.getAttribute("position");
    for (let i = 0; i < position.count; i += Math.max(1, Math.floor(position.count / 300))) {
      point.fromBufferAttribute(position, i).applyMatrix4(node.matrixWorld);
      points.push([point.x, point.z]);
    }
    const name = (node.material as Material).name;
    if (/headlight/i.test(name)) node.userData.lamp = "head";
    else if (/taillight|brakelight/i.test(name)) node.userData.lamp = "tail";
    else if (PAINTWORK.test(name) && spec.kind === "car") node.userData.paint = true;
  });
  const meanX = points.reduce((sum, p) => sum + p[0], 0) / points.length;
  const meanZ = points.reduce((sum, p) => sum + p[1], 0) / points.length;
  let xx = 0;
  let zz = 0;
  let xz = 0;
  for (const [x, z] of points) {
    xx += (x - meanX) ** 2;
    zz += (z - meanZ) ** 2;
    xz += (x - meanX) * (z - meanZ);
  }
  const pivot = new Group();
  pivot.add(scene);
  pivot.rotation.y = 0.5 * Math.atan2(2 * xz, xx - zz);
  pivot.updateMatrixWorld(true);

  // Which end is the front: wherever the parts named "front" or the
  // headlamps are, failing which the file's own word for it.
  const whole = new Box3().setFromObject(pivot);
  const middle = whole.getCenter(new Vector3()).x;
  let lean = 0;
  scene.traverse((node) => {
    if (!/front|headlight/i.test(node.name) && node.userData.lamp !== "head") return;
    lean += new Box3().setFromObject(node).getCenter(point).x - middle;
  });
  if (lean < 0 || (lean === 0 && spec.reversed)) {
    pivot.rotation.y += Math.PI;
    pivot.updateMatrixWorld(true);
    whole.setFromObject(pivot);
  }

  const size = whole.getSize(new Vector3());
  const scale = spec.length ? spec.length / size.x : spec.height ? spec.height / size.y : 1;
  const centre = whole.getCenter(new Vector3());
  pivot.scale.setScalar(scale);
  pivot.position.set(-centre.x * scale, -whole.min.y * scale, -centre.z * scale);
  const body = new Group();
  body.add(pivot);
  return { body, length: size.x * scale, height: size.y * scale };
}

/** Loads every downloaded model. Missing files are skipped, never fatal. */
export async function loadCast(): Promise<void> {
  const loader = new GLTFLoader();
  const load = (path: string) => loader.loadAsync(MODELS + path).catch(() => null);

  const people = PEOPLE.map(async (name) => {
    const gltf = await load(`people/${name}.glb`);
    const walk = gltf?.animations.find((clip) => /walk$/i.test(clip.name));
    if (!gltf || !walk) return;
    simplify(gltf.scene);
    gltf.scene.updateMatrixWorld(true);
    const height = new Box3().setFromObject(gltf.scene).getSize(new Vector3()).y;
    const idle = gltf.animations.find((clip) => /idle$/i.test(clip.name));
    actors.push({ scene: gltf.scene, walk, idle, height });
  });
  const rides = RIDES.map(async (spec) => {
    const gltf = await load(`vehicles/${spec.file}.glb`);
    if (!gltf) return;
    const parked = park(gltf.scene, spec);
    garage.set(spec.kind, [...(garage.get(spec.kind) ?? []), parked]);
  });
  await Promise.all([...people, ...rides]);
}

/** One of the downloaded people, in clothes of their own, or nothing if none loaded. */
export function castWalker(random: Random): Walker | undefined {
  if (actors.length === 0) return undefined;
  const actor = pick(random, actors);
  const model = cloneSkinned(actor.scene);
  const dyed = new Map<Material, Material>();
  model.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    // Skinned bodies move away from the box they were measured in.
    node.frustumCulled = false;
    const cloth = node.material as MeshLambertMaterial;
    if (!CLOTHES.test(cloth.name)) return;
    let own = dyed.get(cloth);
    if (!own) {
      const dye = behindPane(cloth.clone());
      dye.color.set(pick(random, /pants/i.test(cloth.name) ? TROUSERS : COATS));
      dyed.set(cloth, dye);
      own = dye;
    }
    node.material = own;
  });

  const tall = 1.6 + random() * 0.26;
  model.scale.setScalar(tall / actor.height);
  const umbrella = new Group();
  umbrella.add(
    mesh(UMBRELLA, matte(pick(random, BROLLIES)), 0.14, 2.14, 0.08),
    mesh(HANDLE, matte("#1b1b1d"), 0.14, 1.74, 0.08),
  );
  umbrella.scale.setScalar(tall / 1.75);
  umbrella.visible = false;
  const figure = new Group();
  figure.add(model, umbrella);

  const mixer = new AnimationMixer(model);
  const walking = mixer.clipAction(actor.walk);
  const standing = actor.idle ? mixer.clipAction(actor.idle) : undefined;
  walking.play();
  standing?.play();
  // One cycle of the animation is two steps, about four fifths of a height.
  const stride = tall * 0.82;

  return {
    figure,
    speed: (stride / actor.walk.duration) * (0.9 + random() * 0.25),
    stride,
    walk(distance, moving = 1) {
      walking.time = ((distance / stride) % 1) * actor.walk.duration;
      walking.setEffectiveWeight(standing ? moving : 1);
      standing?.setEffectiveWeight(1 - moving);
      mixer.update(0);
    },
    shelter(open) {
      umbrella.visible = open;
    },
  };
}

/** One of the downloaded vehicles of that kind, or nothing if none loaded. */
export function castVehicle(kind: Ride, random: Random, lamps: Lamps): Vehicle | undefined {
  const choices = garage.get(kind);
  if (!choices) return undefined;
  const { body, length, height } = pick(random, choices);
  const copy = body.clone(true);
  let paint: MeshLambertMaterial | undefined;
  copy.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    if (node.userData.lamp === "head") node.material = lamps.head;
    else if (node.userData.lamp === "tail") node.material = lamps.tail;
    else if (node.userData.paint) {
      if (!paint) {
        paint = behindPane((node.material as MeshLambertMaterial).clone());
        paint.color.set(pick(random, PAINTS));
      }
      node.material = paint;
    }
  });
  return { body: copy, reach: length / 2, lampHeight: Math.min(0.75, height * 0.45) };
}
