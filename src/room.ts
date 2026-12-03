import {
  Box3,
  BoxGeometry,
  BufferAttribute,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  Path,
  PlaneGeometry,
  PointLight,
  RepeatWrapping,
  Shape,
  SpotLight,
  SRGBColorSpace,
  TextureLoader,
  TorusGeometry,
  Vector2,
  Vector3,
} from "three";
import type { BufferGeometry, Camera, Material } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createAshtray, createOscilloscope, createSmoke } from "./props.ts";

// One unit is one metre. The glass lies in the z = 0 plane, centred on the
// origin; the room extends towards +z and the outside towards -z.
export const PANE_WIDTH = 2.2;
export const PANE_HEIGHT = 1.35;
const WALL_THICKNESS = 0.1;
const FRAME = 0.035;
const HALF_WIDTH = 2.6;
const DEPTH = 3.4;
/** Height of the workbench top, a little below the window sill. */
export const BENCH_Y = -0.85;
const BENCH_HEIGHT = 0.82;
const BENCH_WIDTH = 2.1;
const BENCH_DEPTH = 0.8;
const BENCH_BACK = WALL_THICKNESS + 0.012;
const BENCH_FRONT = BENCH_BACK + BENCH_DEPTH;
const BENCH_TOP = 0.05;
const FLOOR_Y = BENCH_Y - BENCH_HEIGHT;
const CEILING_Y = 1.05;

/** Scanned textures and models from Poly Haven (CC0), served from public/. */
const ASSETS = `${import.meta.env.BASE_URL}assets/`;

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
type Axis = 0 | 1 | 2;

function canvasTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** A scanned wood: its material, and the real size one texture tile covers. */
interface Wood {
  material: MeshStandardMaterial;
  tile: number;
}

function scannedWood(loader: TextureLoader, name: string, size: string, tile: number): Wood {
  const load = (map: string) => {
    const texture = loader.load(`${ASSETS}textures/${name}_${map}_${size}.jpg`);
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    texture.anisotropy = 8;
    return texture;
  };
  const colour = load("diff");
  colour.colorSpace = SRGBColorSpace;
  // "arm" packs ambient occlusion, roughness and metalness in r, g and b.
  const arm = load("arm");
  const material = new MeshStandardMaterial({
    map: colour,
    normalMap: load("nor_gl"),
    roughnessMap: arm,
    aoMap: arm,
    vertexColors: true,
  });
  return { material, tile };
}

/**
 * A piece of timber with softened edges. The wood is mapped at its real
 * scale with the grain running along `grain`, starts at a random spot of the
 * scan and gets its own tint, so no two boards look alike; end grain is darker.
 */
function timber(
  wood: Wood,
  width: number,
  height: number,
  depth: number,
  grain: Axis,
  radius = 0.004,
): BufferGeometry {
  const fillet = Math.min(radius, Math.min(width, height, depth) * 0.45);
  const geometry = new RoundedBoxGeometry(width, height, depth, 3, fillet);
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const uv = geometry.getAttribute("uv");
  const colors = new Float32Array(position.count * 3);
  const offsetU = Math.random();
  const offsetV = Math.random();
  const tint = 0.78 + Math.random() * 0.22;

  for (let i = 0; i < position.count; i++) {
    let facing: Axis = 0;
    for (const axis of [1, 2] as const) {
      if (Math.abs(normal.getComponent(i, axis)) > Math.abs(normal.getComponent(i, facing))) {
        facing = axis;
      }
    }
    const along = facing === grain ? (((grain + 1) % 3) as Axis) : grain;
    const across = (3 - facing - along) as Axis;
    uv.setXY(
      i,
      position.getComponent(i, along) / wood.tile + offsetU,
      position.getComponent(i, across) / wood.tile + offsetV,
    );
    colors.fill(facing === grain ? tint * 0.68 : tint, i * 3, i * 3 + 3);
  }
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  return geometry;
}

function roundedRectangle(width: number, height: number, radius: number): Shape {
  const x = width / 2 - radius;
  const y = height / 2 - radius;
  const shape = new Shape();
  shape.absarc(x, y, radius, 0, Math.PI / 2);
  shape.absarc(-x, y, radius, Math.PI / 2, Math.PI);
  shape.absarc(-x, -y, radius, Math.PI, Math.PI * 1.5);
  shape.absarc(x, -y, radius, Math.PI * 1.5, Math.PI * 2);
  shape.closePath();
  return shape;
}

/** A green self-healing cutting mat, `width` by `depth` centimetres. */
function cuttingMatTexture(width: number, depth: number): CanvasTexture {
  const cm = 17;
  const margin = 2.5 * cm;
  const canvas = document.createElement("canvas");
  canvas.width = width * cm;
  canvas.height = depth * cm;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#1c6a4b";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const columns = width - 5;
  const rows = depth - 5;
  const right = margin + columns * cm;
  const bottom = margin + rows * cm;
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };

  ctx.strokeStyle = "#e3eed2";
  ctx.fillStyle = "#e3eed2";
  ctx.font = "bold 13px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i <= columns; i++) {
    const major = i % 5 === 0;
    const x = margin + i * cm;
    ctx.globalAlpha = major ? 0.75 : 0.28;
    ctx.lineWidth = major ? 1.6 : 1;
    line(x, margin, x, bottom);
    if (major) ctx.fillText(String(i), x, bottom + 0.9 * cm);
  }
  for (let j = 0; j <= rows; j++) {
    const major = j % 5 === 0;
    const y = bottom - j * cm;
    ctx.globalAlpha = major ? 0.75 : 0.28;
    ctx.lineWidth = major ? 1.6 : 1;
    line(margin, y, right, y);
    if (major) ctx.fillText(String(j), margin - 0.9 * cm, y);
  }

  // Angle guides fanning out of the lower left corner.
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 1.2;
  for (const degrees of [30, 45, 60]) {
    const slope = Math.tan((degrees * Math.PI) / 180);
    const reach = Math.min(columns, rows / slope) * cm;
    line(margin, bottom, margin + reach, bottom - reach * slope);
  }
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = 2;
  ctx.strokeRect(margin, margin, right - margin, bottom - margin);

  // Scars left by the knife.
  ctx.lineWidth = 0.8;
  for (let s = 0; s < 90; s++) {
    const x = margin + Math.random() * (right - margin);
    const y = margin + Math.random() * (bottom - margin);
    const angle = Math.random() * Math.PI;
    const length = 15 + Math.random() * 120;
    ctx.globalAlpha = 0.08 + Math.random() * 0.14;
    ctx.strokeStyle = Math.random() < 0.5 ? "#0c3a28" : "#bfe0c4";
    line(x, y, x + Math.cos(angle) * length, y + Math.sin(angle) * length);
  }
  return canvasTexture(canvas);
}

/** Brushed steel rule, graduated in millimetres along its far edge. */
function steelRuleTexture(lengthMm: number, widthMm: number): CanvasTexture {
  const mm = 2.5;
  const canvas = document.createElement("canvas");
  canvas.width = lengthMm * mm;
  canvas.height = widthMm * mm;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#c4c7ca";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < 260; i++) {
    ctx.globalAlpha = 0.03 + Math.random() * 0.06;
    ctx.fillStyle = Math.random() < 0.5 ? "#fff" : "#4a4d50";
    ctx.fillRect(0, Math.random() * canvas.height, canvas.width, 0.6 + Math.random());
  }

  ctx.globalAlpha = 0.9;
  ctx.fillStyle = "#1d2023";
  ctx.font = "bold 11px sans-serif";
  ctx.textAlign = "center";
  for (let tick = 0; tick <= lengthMm - 20; tick++) {
    const x = (10 + tick) * mm;
    const height = tick % 10 === 0 ? 8 : tick % 5 === 0 ? 5.5 : 3.5;
    ctx.fillRect(x - 0.45, 0, 0.9, height * mm);
    if (tick % 10 === 0 && tick > 0) ctx.fillText(String(tick / 10), x, 12.5 * mm);
  }
  return canvasTexture(canvas);
}

/** A soft dark blot, to ground whatever rests on the bench. */
function blotTexture(): CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const fade = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  fade.addColorStop(0, "rgba(0, 0, 0, 1)");
  fade.addColorStop(0.55, "rgba(0, 0, 0, 0.55)");
  fade.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, size, size);
  return canvasTexture(canvas);
}

/** A rod lying along +x, `tip` being its radius at the +x end. */
function rod(tail: number, tip: number, length: number, sides = 12) {
  const geometry = new CylinderGeometry(tip, tail, length, sides);
  geometry.rotateZ(-Math.PI / 2);
  return geometry;
}

/** A solid of revolution about y, from (radius, height) pairs. */
function turned(profile: [number, number][], sides = 36) {
  return new LatheGeometry(
    profile.map(([radius, height]) => new Vector2(radius, height)),
    sides,
  );
}

export interface Room {
  readonly group: Group;
  /** Daylight coming in through the window. */
  readonly sun: SpotLight;
  /** Soft glow of the frosted pane itself. */
  readonly glow: PointLight;
  readonly ambient: HemisphereLight;
  /** Where the bulb of the desk lamp is; it also draws the glint on the glass. */
  readonly lampPosition: Vector3;
  /** 0 switches the desk lamp off, 1 is its normal brightness. */
  setLampPower(power: number): void;
  /** Advances what moves in the room: the smoke and the oscilloscope trace. */
  update(seconds: number, camera: Camera): void;
}

/** A small workshop seen from its bench, under a wide window. */
export function createRoom(): Room {
  const group = new Group();

  const make = (geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0) => {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };
  const add = (geometry: BufferGeometry, material: Material, x: number, y: number, z: number) => {
    const mesh = make(geometry, material, x, y, z);
    group.add(mesh);
    return mesh;
  };
  /** Groups `parts` into one object standing at (x, y, z), turned about y. */
  const place = (x: number, y: number, z: number, turn: number, ...parts: Object3D[]) => {
    const object = new Group();
    if (parts.length > 0) object.add(...parts);
    object.position.set(x, y, z);
    object.rotation.y = turn;
    group.add(object);
    return object;
  };
  const matte = (color: string, roughness = 0.8, metalness = 0) =>
    new MeshStandardMaterial({ color, roughness, metalness });

  const plaster = matte("#cdc8bd", 0.95);
  const openingHalfW = PANE_WIDTH / 2 + FRAME;
  const openingHalfH = PANE_HEIGHT / 2 + FRAME;

  // Window wall, with its opening and the reveal the wall thickness leaves.
  const outline = new Shape();
  outline.moveTo(-HALF_WIDTH, FLOOR_Y);
  outline.lineTo(HALF_WIDTH, FLOOR_Y);
  outline.lineTo(HALF_WIDTH, CEILING_Y);
  outline.lineTo(-HALF_WIDTH, CEILING_Y);
  outline.closePath();
  const opening = new Path();
  opening.moveTo(-openingHalfW, -openingHalfH);
  opening.lineTo(-openingHalfW, openingHalfH);
  opening.lineTo(openingHalfW, openingHalfH);
  opening.lineTo(openingHalfW, -openingHalfH);
  opening.closePath();
  outline.holes.push(opening);
  add(
    new ExtrudeGeometry(outline, { depth: WALL_THICKNESS, bevelEnabled: false }),
    plaster,
    0,
    0,
    0,
  );

  // Steel frame holding the glass, the sill and the skirting board.
  const frameSteel = matte("#262a28", 0.45, 0.4);
  const frameDepth = 0.06;
  for (const side of [-1, 1]) {
    add(
      new BoxGeometry(2 * openingHalfW, FRAME, frameDepth),
      frameSteel,
      0,
      side * (PANE_HEIGHT / 2 + FRAME / 2),
      frameDepth / 2,
    );
    add(
      new BoxGeometry(FRAME, PANE_HEIGHT, frameDepth),
      frameSteel,
      side * (PANE_WIDTH / 2 + FRAME / 2),
      0,
      frameDepth / 2,
    );
  }
  add(
    new RoundedBoxGeometry(2 * openingHalfW + 0.16, 0.03, 0.13, 2, 0.004),
    matte("#d8d4ca", 0.6),
    0,
    -openingHalfH - 0.005,
    0.125,
  );
  add(
    new BoxGeometry(2 * HALF_WIDTH, 0.09, 0.015),
    matte("#bdb8ad", 0.7),
    0,
    FLOOR_Y + 0.045,
    WALL_THICKNESS + 0.0075,
  );

  // The rest of the shell: side walls, back wall, ceiling and floor.
  const roomHeight = CEILING_Y - FLOOR_Y;
  const midY = (CEILING_Y + FLOOR_Y) / 2;
  const shell = (geometry: BufferGeometry, material: Material, x: number, y: number, z: number) => {
    const mesh = add(geometry, material, x, y, z);
    mesh.castShadow = false;
    return mesh;
  };
  const sideWall = new PlaneGeometry(DEPTH, roomHeight);
  const span = new PlaneGeometry(2 * HALF_WIDTH, DEPTH);
  shell(sideWall, plaster, -HALF_WIDTH, midY, DEPTH / 2).rotation.y = Math.PI / 2;
  shell(sideWall, plaster, HALF_WIDTH, midY, DEPTH / 2).rotation.y = -Math.PI / 2;
  shell(new PlaneGeometry(2 * HALF_WIDTH, roomHeight), plaster, 0, midY, DEPTH).rotation.y =
    Math.PI;
  shell(span, plaster, 0, CEILING_Y, DEPTH / 2).rotation.x = Math.PI / 2;
  // Bare concrete, so the timber of the bench stands out against it.
  shell(span, matte("#77746d", 0.92), 0, FLOOR_Y, DEPTH / 2).rotation.x = -Math.PI / 2;

  const textures = new TextureLoader();
  const oldWood = scannedWood(textures, "wood_table_worn", "2k", 0.62);
  const plywood = scannedWood(textures, "plywood", "1k", 0.5);
  const steel = matte("#b9bcc0", 0.35, 0.85);
  const darkSteel = matte("#34373a", 0.5, 0.8);

  // Soft blots under whatever rests on the bench, standing in for the
  // ambient light the object blocks.
  const blot = new MeshBasicMaterial({
    map: blotTexture(),
    color: 0x000000,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const ground = (x: number, z: number, width: number, depth: number, turn = 0, y = BENCH_Y) => {
    const shadow = new Mesh(new PlaneGeometry(width, depth), blot);
    shadow.rotation.set(-Math.PI / 2, 0, turn);
    shadow.position.set(x, y + 0.0009, z);
    group.add(shadow);
  };

  // Workbench: a top of thick old planks on square timber legs.
  const gap = 0.004;
  const plankDepth = (BENCH_DEPTH - 3 * gap) / 4;
  for (let i = 0; i < 4; i++) {
    const plank = add(
      timber(oldWood, BENCH_WIDTH + (Math.random() - 0.5) * 0.03, BENCH_TOP, plankDepth, 0),
      oldWood.material,
      (Math.random() - 0.5) * 0.012,
      BENCH_Y - BENCH_TOP / 2 - Math.random() * 0.002,
      BENCH_BACK + plankDepth / 2 + i * (plankDepth + gap),
    );
    plank.rotation.set(0, (Math.random() - 0.5) * 0.004, (Math.random() - 0.5) * 0.002);
    // Two screws at each end hold the plank down.
    for (const end of [-1, 1]) {
      for (const offset of [-0.25, 0.25]) {
        add(
          new CylinderGeometry(0.0045, 0.0045, 0.0012, 12),
          darkSteel,
          end * (BENCH_WIDTH / 2 - 0.1),
          BENCH_Y,
          plank.position.z + offset * plankDepth,
        );
      }
    }
  }

  const underside = BENCH_Y - BENCH_TOP;
  const legX = BENCH_WIDTH / 2 - 0.1;
  const legBack = BENCH_BACK + 0.065;
  const legFront = BENCH_FRONT - 0.065;
  const legHeight = underside - FLOOR_Y;
  for (const sx of [-1, 1]) {
    for (const z of [legBack, legFront]) {
      add(
        timber(oldWood, 0.09, legHeight, 0.09, 1, 0.006),
        oldWood.material,
        sx * legX,
        FLOOR_Y + legHeight / 2,
        z,
      );
    }
  }
  // Rails under the top and near the floor, bolted through the legs; the
  // lower ones carry a shelf.
  const railLength = 2 * legX + 0.09;
  const railDepth = legFront - legBack + 0.09;
  const rails = [
    { y: underside - 0.06, height: 0.12 },
    { y: FLOOR_Y + 0.2, height: 0.075 },
  ];
  const boltHead = new CylinderGeometry(0.009, 0.009, 0.006, 6);
  boltHead.rotateX(Math.PI / 2);
  for (const { y, height } of rails) {
    for (const z of [legBack - 0.059, legFront + 0.059]) {
      add(timber(oldWood, railLength, height, 0.028, 0), oldWood.material, 0, y, z);
    }
    for (const sx of [-1, 1]) {
      add(
        timber(oldWood, 0.028, height, railDepth, 2),
        oldWood.material,
        sx * (legX + 0.059),
        y,
        (legBack + legFront) / 2,
      );
      for (const dy of [-0.25, 0.25]) {
        add(boltHead, darkSteel, sx * legX, y + dy * height, legFront + 0.059 + 0.016);
      }
    }
  }
  const shelfY = FLOOR_Y + 0.25;
  const shelfDepth = (railDepth - 0.09 - 2 * gap) / 3;
  for (let i = 0; i < 3; i++) {
    add(
      timber(oldWood, railLength, 0.022, shelfDepth, 0),
      oldWood.material,
      0,
      shelfY,
      legBack + shelfDepth / 2 + i * (shelfDepth + gap),
    );
  }
  add(
    timber(oldWood, 0.5, 0.22, 0.34, 0, 0.006),
    oldWood.material,
    0.45,
    shelfY + 0.121,
    0.52,
  ).rotation.y = 0.08;

  // Green cutting mat in the middle of the bench, with the job in progress.
  const matThickness = 0.003;
  const matTop = BENCH_Y + matThickness;
  const matTexture = cuttingMatTexture(60, 45);
  matTexture.repeat.set(1 / 0.6, 1 / 0.45);
  matTexture.offset.set(0.5, 0.5);
  const matGeometry = new ExtrudeGeometry(roundedRectangle(0.6, 0.45, 0.012), {
    depth: matThickness,
    bevelEnabled: false,
    curveSegments: 6,
  });
  matGeometry.rotateX(-Math.PI / 2);
  add(
    matGeometry,
    new MeshStandardMaterial({ map: matTexture, roughness: 0.9 }),
    0,
    BENCH_Y,
    0.46,
  ).rotation.y = 0.02;
  ground(0, 0.46, 0.68, 0.53, 0.02);

  add(
    timber(plywood, 0.28, 0.004, 0.17, 0, 0.0008),
    plywood.material,
    -0.07,
    matTop + 0.002,
    0.44,
  ).rotation.y = 0.1;
  add(
    new BoxGeometry(0.42, 0.0012, 0.032),
    new MeshStandardMaterial({ map: steelRuleTexture(420, 32), roughness: 0.38, metalness: 0.85 }),
    -0.03,
    matTop + 0.0046,
    0.405,
  ).rotation.y = -0.06;

  // A pencil and a craft knife left on the mat.
  place(
    0.06,
    matTop + 0.0036,
    0.62,
    -0.2,
    make(rod(0.0036, 0.0036, 0.15, 6), matte("#e0a526", 0.5)),
    make(rod(0.0036, 0.0008, 0.016, 6), matte("#d9b98a", 0.8), 0.083),
    make(rod(0.0008, 0.0002, 0.004, 6), matte("#2a2a2c", 0.5), 0.093),
    make(rod(0.0038, 0.0038, 0.012), steel, -0.081),
    make(rod(0.0036, 0.0036, 0.01), matte("#d98a8a", 0.9), -0.092),
  );
  place(
    0.17,
    matTop + 0.0052,
    0.52,
    0.9,
    make(rod(0.0045, 0.0045, 0.125), matte("#c5c8cb", 0.3, 0.8)),
    make(rod(0.0052, 0.0052, 0.03), matte("#2a2c2e", 0.6), 0.045),
    make(new BoxGeometry(0.028, 0.0008, 0.008), steel, 0.075),
  );

  // Sawdust around the cut.
  const dust = new InstancedMesh(new BoxGeometry(1, 1, 1), matte("#d9bd8c", 0.95), 260);
  const speck = new Object3D();
  for (let i = 0; i < dust.count; i++) {
    const spread = i < 170 ? 0.07 : 0.3;
    const x = 0.08 + (Math.random() + Math.random() - 1) * spread;
    const z = 0.43 + (Math.random() + Math.random() - 1) * spread;
    const onMat = Math.abs(x) < 0.3 && Math.abs(z - 0.46) < 0.225;
    speck.position.set(x, (onMat ? matTop : BENCH_Y) + 0.0003, z);
    speck.rotation.y = Math.random() * Math.PI;
    speck.scale.set(0.001 + Math.random() * 0.0022, 0.0005, 0.0007 + Math.random() * 0.0012);
    speck.updateMatrix();
    dust.setMatrixAt(i, speck.matrix);
  }
  dust.receiveShadow = true;
  group.add(dust);

  // Along the wall: wood glue, masking tape, a tin of brushes.
  place(
    -0.4,
    BENCH_Y,
    0.24,
    0.4,
    make(
      turned([
        [0, 0],
        [0.027, 0],
        [0.029, 0.004],
        [0.029, 0.085],
        [0.024, 0.1],
        [0.012, 0.108],
        [0.011, 0.118],
        [0, 0.118],
      ]),
      matte("#f1eee2", 0.4),
    ),
    make(new CylinderGeometry(0.0295, 0.0295, 0.05, 28, 1, true), matte("#c8452f", 0.55), 0, 0.045),
    make(new ConeGeometry(0.0115, 0.042, 18), matte("#d9772b", 0.4), 0, 0.139),
  );
  ground(-0.4, 0.24, 0.09, 0.09);

  place(
    0.2,
    BENCH_Y,
    0.18,
    0,
    make(
      turned([
        [0.03, 0],
        [0.046, 0],
        [0.046, 0.024],
        [0.03, 0.024],
        [0.03, 0],
      ]),
      matte("#d9cca3", 0.85),
    ),
  );
  ground(0.2, 0.18, 0.13, 0.13);

  const tin = place(
    0.43,
    BENCH_Y,
    0.26,
    0,
    make(
      turned([
        [0, 0],
        [0.039, 0],
        [0.04, 0.002],
        [0.04, 0.108],
        [0.0412, 0.11],
        [0.0385, 0.11],
        [0.0385, 0.004],
        [0, 0.004],
      ]),
      steel,
    ),
  );
  const brushes = [
    { x: -0.012, z: 0.008, tiltX: 0.12, tiltZ: 0.2, tip: "#2b2622" },
    { x: 0.014, z: -0.006, tiltX: -0.16, tiltZ: -0.18, tip: "#3a5f8a" },
    { x: 0.002, z: 0.016, tiltX: 0.2, tiltZ: -0.05, tip: "#8c2f2a" },
    { x: -0.006, z: -0.014, tiltX: -0.1, tiltZ: 0.1, tip: "#2b2622" },
  ];
  for (const { x, z, tiltX, tiltZ, tip } of brushes) {
    const brush = new Group();
    brush.add(
      make(new CylinderGeometry(0.004, 0.004, 0.19, 8), matte("#c79a5b", 0.6), 0, 0.095),
      make(new CylinderGeometry(0.005, 0.005, 0.02, 8), steel, 0, 0.2),
      make(new CylinderGeometry(0.003, 0.006, 0.03, 8), matte(tip, 0.9), 0, 0.225),
    );
    brush.position.set(x, 0.012, z);
    brush.rotation.set(tiltX, 0, tiltZ);
    tin.add(brush);
  }
  ground(0.43, 0.26, 0.12, 0.12);

  // An enamel mug within reach.
  const enamel = matte("#e8e4da", 0.3);
  const mugHandle = new TorusGeometry(0.024, 0.0055, 10, 24, Math.PI);
  mugHandle.rotateZ(-Math.PI / 2);
  const mugRim = new TorusGeometry(0.0395, 0.0016, 8, 36);
  mugRim.rotateX(Math.PI / 2);
  place(
    -0.42,
    BENCH_Y,
    0.36,
    0.7,
    make(
      turned([
        [0, 0],
        [0.035, 0],
        [0.038, 0.003],
        [0.041, 0.088],
        [0.0405, 0.091],
        [0.038, 0.091],
        [0.037, 0.088],
        [0.0345, 0.006],
        [0, 0.006],
      ]),
      enamel,
    ),
    make(mugHandle, enamel, 0.04, 0.047),
    make(mugRim, matte("#1f2f4f", 0.35), 0, 0.0905),
    make(new CylinderGeometry(0.0365, 0.0365, 0.001, 32), matte("#2a1b12", 0.15), 0, 0.068),
  );
  ground(-0.42, 0.36, 0.12, 0.12);

  // Offcuts of plywood stacked at the left end.
  const offcuts = [
    { size: [0.3, 0.045, 0.07], x: -0.9, y: 0.0225, z: 0.6, turn: 0.1 },
    { size: [0.22, 0.045, 0.07], x: -0.88, y: 0.0675, z: 0.61, turn: -0.28 },
    { size: [0.07, 0.045, 0.07], x: -0.97, y: 0.0225, z: 0.72, turn: 0.5 },
  ] as const;
  for (const { size, x, y, z, turn } of offcuts) {
    const [width, height, depth] = size;
    const block = timber(plywood, width, height, depth, 0, 0.0015);
    add(block, plywood.material, x, BENCH_Y + y, z).rotation.y = turn;
  }
  ground(-0.9, 0.6, 0.36, 0.13, 0.1);
  ground(-0.97, 0.72, 0.11, 0.11);

  // Curled shavings left by the plane.
  const shaving = new TorusGeometry(1, 0.06, 4, 28, 5);
  const shavingWood = matte("#e3c896", 0.7);
  for (let i = 0; i < 9; i++) {
    const radius = 0.007 + Math.random() * 0.007;
    const curl = add(
      shaving,
      shavingWood,
      -0.62 + (Math.random() - 0.5) * 0.3,
      BENCH_Y + radius,
      0.47 + (Math.random() - 0.5) * 0.16,
    );
    curl.scale.set(radius, radius, radius * (5 + Math.random() * 5));
    curl.rotation.set(0, Math.random() * Math.PI, Math.random() * Math.PI);
  }

  // A few loose screws.
  for (let i = 0; i < 7; i++) {
    place(
      0.5 + Math.random() * 0.1,
      BENCH_Y + 0.0035,
      0.3 + Math.random() * 0.12,
      Math.random() * Math.PI * 2,
      make(rod(0.0016, 0.0006, 0.022, 8), steel),
      make(rod(0.0035, 0.0035, 0.0018, 10), steel, -0.011),
    );
  }

  // Scanned tools. Each model is turned to lie the way it would have been
  // put down, then rested on the bench.
  const models = new GLTFLoader();
  const load = (slug: string, onLoad: (model: Group) => void) => {
    models.load(`${ASSETS}models/${slug}/${slug}_1k.gltf`, ({ scene }) => {
      scene.traverse((node) => {
        node.castShadow = true;
        node.receiveShadow = true;
      });
      onLoad(scene);
    });
  };
  /** Points the model's own axes along `x`, `y`, `z`, centred and resting on y = 0. */
  const settle = (model: Object3D, x = X, y = Y, z = Z) => {
    model.position.set(0, 0, 0);
    model.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
    model.updateMatrixWorld(true);
    const box = new Box3().setFromObject(model);
    const centre = box.getCenter(new Vector3());
    model.position.set(-centre.x, -box.min.y, -centre.z);
    return box;
  };
  const down = Y.clone().negate();
  const back = Z.clone().negate();
  const left = X.clone().negate();

  load("hand_plane_no4", (model) => {
    settle(model);
    place(-0.64, BENCH_Y, 0.33, 0.3, model);
  });
  ground(-0.64, 0.33, 0.4, 0.14, 0.3);

  load("cross_pein_hammer", (model) => {
    settle(model, Z, X, Y);
    place(-0.6, BENCH_Y, 0.66, 0.35, model);
  });
  ground(-0.6, 0.66, 0.34, 0.1, 0.35);

  load("flathead_screwdriver", (model) => {
    settle(model, Y, X, back);
    place(0.47, BENCH_Y, 0.37, 1.2, model);
    const second = model.clone();
    place(0.5, BENCH_Y, 0.78, -0.25, second);
  });
  ground(0.47, 0.37, 0.28, 0.06, 1.2);
  ground(0.5, 0.78, 0.28, 0.06, -0.25);

  load("measuring_tape_01", (model) => {
    settle(model);
    place(0.2, matTop, 0.3, 1.2, model);
  });
  ground(0.2, 0.3, 0.2, 0.09, 1.2, matTop);

  load("CheeseBox_01", (model) => {
    const lid = model.getObjectByName("CheeseBox_01_lid");
    if (lid) {
      lid.position.x += 0.07;
      lid.rotation.y = 0.22;
    }
    settle(model);
    place(-0.14, BENCH_Y, 0.176, -0.05, model);
  });
  ground(-0.14, 0.176, 0.3, 0.15);

  // The vice sits on the right-hand corner, its handle hanging past the edge.
  load("bench_vice_01", (model) => {
    place(0.86, BENCH_Y, BENCH_FRONT - 0.175, 0, model);
  });
  ground(0.86, BENCH_FRONT - 0.15, 0.3, 0.36);

  // A hand saw hangs from a nail beside the window.
  load("handsaw_wood", (model) => {
    model.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(Z, left, down));
    model.updateMatrixWorld(true);
    const box = new Box3().setFromObject(model);
    const centre = box.getCenter(new Vector3());
    model.position.set(1.33 - centre.x, 0.3 - box.max.y, WALL_THICKNESS + 0.006 - box.min.z);
    group.add(model);
  });
  const nail = new CylinderGeometry(0.0025, 0.0025, 0.04, 8);
  nail.rotateX(Math.PI / 2);
  add(nail, darkSteel, 1.33, 0.24, WALL_THICKNESS + 0.02);

  // The stool we are sitting on.
  load("folding_wooden_stool", (model) => {
    settle(model);
    place(0.08, FLOOR_Y, 1.5, 0.35, model);
  });

  // An architect lamp fixed to the left of the bench, reaching over the
  // plane. Its bulb is the room's warm light and the glint on the glass.
  const bulbInLamp = new Vector3(-0.005, 0.695, -0.177);
  const lampStand = place(-0.9, BENCH_Y, 0.34, -1.833);
  lampStand.updateMatrixWorld(true);
  const lampPosition = lampStand.localToWorld(bulbInLamp.clone());
  const lamp = new SpotLight("#ffd9a8", 0, 0, 1.05, 0.75, 2);
  lamp.position.copy(bulbInLamp);
  // The shade opens downwards and a little ahead of the arm.
  lamp.target.position.set(bulbInLamp.x, 0, bulbInLamp.z - 0.35);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(1024, 1024);
  lamp.shadow.camera.near = 0.04;
  lamp.shadow.camera.far = 4;
  lamp.shadow.bias = -0.002;
  const spill = new PointLight("#ffd9a8", 0, 0, 2);
  spill.position.copy(bulbInLamp);
  lampStand.add(lamp, lamp.target, spill);

  let filament: MeshStandardMaterial | undefined;
  let lampPower = 1;
  const setLampPower = (power: number) => {
    lampPower = power;
    lamp.intensity = 3.2 * power;
    spill.intensity = 0.08 * power;
    if (filament) filament.emissiveIntensity = 7 * power;
  };
  setLampPower(lampPower);
  load("desk_lamp_arm_01", (model) => {
    model.traverse((node) => {
      if (!(node instanceof Mesh) || !(node.material instanceof MeshStandardMaterial)) return;
      if (node.material.name.endsWith("_light")) {
        filament = node.material;
        // The bulb must not block its own light.
        node.castShadow = false;
      }
    });
    lampStand.add(model);
    setLampPower(lampPower);
  });
  ground(-0.9, 0.34, 0.1, 0.1);

  // An ashtray with a cigarette left burning, and the pack beside it.
  const ashtray = createAshtray();
  ashtray.group.position.set(0.4, BENCH_Y, 0.57);
  ashtray.group.rotation.y = -0.6;
  group.add(ashtray.group);
  ground(0.4, 0.57, 0.19, 0.19);
  const smoke = createSmoke();
  ashtray.group.updateMatrixWorld(true);
  smoke.object.position.copy(ashtray.group.localToWorld(ashtray.ember.clone()));
  group.add(smoke.object);

  load("cigarette_pack", (model) => {
    settle(model, X, back, Y);
    place(0.55, BENCH_Y, 0.64, -0.5, model);
  });
  ground(0.55, 0.64, 0.1, 0.14, -0.5);

  // An oscilloscope at the right, angled towards the seat.
  const oscilloscope = createOscilloscope();
  oscilloscope.group.position.set(0.82, BENCH_Y, 0.42);
  oscilloscope.group.rotation.y = -0.3;
  group.add(oscilloscope.group);
  ground(0.82, 0.42, 0.4, 0.4, -0.3);

  // Daylight falls steeply through the opening onto the bench and the floor;
  // the window wall itself stays in the shade.
  const sun = new SpotLight("#f1f4e2", 3.6, 0, 0.6, 0.5, 0);
  sun.position.set(0.4, 2.2, -1.5);
  sun.target.position.set(-0.05, BENCH_Y, 0.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 8;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.004;
  sun.shadow.radius = 4;

  const glow = new PointLight("#e6eddc", 0.3, 0, 2);
  glow.position.set(0, 0.05, 0.3);

  const ambient = new HemisphereLight("#cfd8c8", "#3a2e26", 0.3);

  group.add(sun, sun.target, glow, ambient);

  return {
    group,
    sun,
    glow,
    ambient,
    lampPosition,
    setLampPower,
    update(seconds, camera) {
      smoke.update(seconds, camera);
      oscilloscope.update(seconds);
    },
  };
}
