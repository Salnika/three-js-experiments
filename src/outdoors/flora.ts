import {
  Color,
  CylinderGeometry,
  DoubleSide,
  MeshDepthMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  RGBADepthPacking,
} from "three";
import type { CanvasTexture, InstancedMesh } from "three";
import { Batch, behindPane, canvas, matte, mulberry32, pick, texture } from "./kit.ts";
import type { Random } from "./kit.ts";

// Plants are built from flat cards cut out of painted textures: a spray of
// leaves, a fir bough, a tuft of grass. Enough of them, turned every way,
// read as foliage, and their cut-outs cast dappled shadows.

type Painter = (ctx: CanvasRenderingContext2D, size: number, random: Random) => void;

function paint(seed: number, painter: Painter): CanvasTexture {
  const size = 256;
  const { element, ctx } = canvas(size);
  painter(ctx, size, mulberry32(seed));
  return texture(element, false);
}

/** A spray of broad leaves in the given greens. */
const leafSpray =
  (greens: string[]): Painter =>
  (ctx, size, random) => {
    for (let i = 0; i < 150; i++) {
      // Leaves crowd the middle and thin out raggedly towards the edge.
      const angle = random() * Math.PI * 2;
      const reach = Math.sqrt(random()) * size * 0.44 * (0.75 + 0.25 * random());
      ctx.save();
      ctx.translate(size / 2 + Math.cos(angle) * reach, size / 2 + Math.sin(angle) * reach);
      ctx.rotate(random() * Math.PI);
      const length = 9 + random() * 9;
      ctx.fillStyle = pick(random, greens);
      ctx.beginPath();
      ctx.ellipse(0, 0, length, length * (0.42 + random() * 0.2), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 220, 0.18)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-length, 0);
      ctx.lineTo(length, 0);
      ctx.stroke();
      ctx.restore();
    }
  };

/** A fir bough growing from the left edge, optionally loaded with snow. */
const bough =
  (snowy: boolean): Painter =>
  (ctx, size, random) => {
    const needle = (x: number, y: number, angle: number, length: number) => {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
      ctx.stroke();
    };
    const mid = size / 2;
    const twigs = 16;
    for (let t = 0; t <= twigs; t++) {
      // Side twigs fan out from the main stem, shorter towards the tip.
      const along = t / twigs;
      const x0 = along * size * 0.92;
      const span = size * 0.36 * (1 - along * 0.8) * (0.7 + random() * 0.4);
      for (const side of [-1, 1]) {
        const steps = 12;
        for (let s = 0; s <= steps; s++) {
          const k = s / steps;
          const x = x0 + k * span * 0.75;
          const y = mid + side * k * span;
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = pick(random, ["#16301f", "#1f4029", "#2a5234", "#1a3823"]);
          for (let n = 0; n < 5; n++) needle(x, y, random() * Math.PI * 2, 6 + random() * 7);
          if (snowy && side < 0 && random() < 0.75) {
            ctx.fillStyle = "rgba(244, 247, 252, 0.95)";
            ctx.beginPath();
            ctx.ellipse(x, y - 2, 6 + random() * 5, 3 + random() * 2.5, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
    ctx.strokeStyle = "#3a2a1c";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, mid);
    ctx.lineTo(size * 0.9, mid);
    ctx.stroke();
  };

/** A tuft of blades rising from the bottom edge, with a few flower heads. */
const tuft =
  (blades: string[], flowers: string[]): Painter =>
  (ctx, size, random) => {
    for (let i = 0; i < 80; i++) {
      const x0 = size * (0.25 + random() * 0.5);
      const lean = (random() - 0.5) * size * 0.7;
      const top = size * (0.05 + random() * 0.55);
      ctx.strokeStyle = pick(random, blades);
      ctx.lineWidth = 1.5 + random() * 2;
      ctx.beginPath();
      ctx.moveTo(x0, size);
      ctx.quadraticCurveTo(x0 + lean * 0.2, size * 0.5, x0 + lean, top);
      ctx.stroke();
      if (flowers.length > 0 && random() < 0.12) {
        ctx.fillStyle = pick(random, flowers);
        ctx.beginPath();
        ctx.arc(x0 + lean, top, 4 + random() * 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

function cardMaterial(map: CanvasTexture) {
  const material = behindPane(new MeshLambertMaterial({ map, alphaTest: 0.45, side: DoubleSide }));
  const shadow = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map, alphaTest: 0.45 });
  return { material, shadow };
}

const SUMMER = ["#2f5d24", "#3f7a2e", "#4f8f38", "#6aa646", "#27501f"];
const AUTUMN = ["#c9862a", "#b5532a", "#d9a53a", "#8a4a22", "#a36a2c"];
const MEADOW = ["#4f8a32", "#6fa43f", "#8fb84a", "#3f7a2c", "#b5b550"];
const DRY = ["#b9a85a", "#d2c06a", "#8f9a48", "#a39448"];

export interface Flora {
  /** A leafy tree `height` metres tall, with its foot at (x, y, z). */
  broadleaf(x: number, y: number, z: number, height: number, tint?: Color): void;
  /** A fir; `detail` below 1 thins out the boughs of far ones. */
  fir(x: number, y: number, z: number, height: number, detail?: number): void;
  /** A rounded shrub about `size` metres across. */
  bush(x: number, y: number, z: number, size: number, tint?: Color): void;
  /** A tuft of grass and wild flowers `size` metres tall. */
  grass(x: number, y: number, z: number, size: number): void;
  /** Everything planted so far, as meshes to add to a scene. */
  build(): InstancedMesh[];
}

interface FloraOptions {
  seed?: number;
  /** Firs and bare ground carry snow. */
  snowy?: boolean;
  autumn?: boolean;
  /** Parched grass, as on a mown field. */
  dry?: boolean;
}

export function createFlora({
  seed = 7,
  snowy = false,
  autumn = false,
  dry = false,
}: FloraOptions = {}): Flora {
  const random = mulberry32(seed);
  const card = new PlaneGeometry(1, 1);
  // A fir bough card starts at the trunk and lies flat.
  const flat = new PlaneGeometry(1, 1).translate(0.5, 0, 0).rotateX(-Math.PI / 2);
  const upright = new PlaneGeometry(1, 1).translate(0.5, 0, 0);
  const rooted = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const limb = new CylinderGeometry(0.55, 1, 1, 7).translate(0, 0.5, 0);

  const leaves = cardMaterial(paint(seed + 1, leafSpray(autumn ? AUTUMN : SUMMER)));
  const needles = cardMaterial(paint(seed + 2, bough(snowy)));
  const blades = cardMaterial(
    paint(
      seed + 3,
      tuft(dry ? DRY : MEADOW, snowy ? [] : ["#d9342b", "#f4f1e6", "#f2c935", "#8a5ad6"]),
    ),
  );
  const bark = matte("#4a3a2c");

  const wood = new Batch(limb, bark);
  const foliage = new Batch(card, leaves.material, leaves.shadow);
  const flatBoughs = new Batch(flat, needles.material, needles.shadow);
  const uprightBoughs = new Batch(upright, needles.material, needles.shadow);
  const tufts = new Batch(rooted, blades.material, blades.shadow);
  const shade = new Color();

  const cluster = (
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    cards: number,
    size: number,
    tint?: Color,
  ) => {
    for (let i = 0; i < cards; i++) {
      // Cards sit on shells of the crown and face outwards, tilted at random.
      const yaw = random() * Math.PI * 2;
      const lift = Math.asin(Math.min(1, Math.max(-1, random() * 1.8 - 0.8)));
      const shell = 0.55 + 0.45 * random();
      const dx = Math.cos(lift) * Math.sin(yaw);
      const dy = Math.sin(lift);
      const dz = Math.cos(lift) * Math.cos(yaw);
      const light = 0.72 + 0.4 * random() + 0.18 * dy;
      shade.setScalar(light);
      if (tint) shade.multiply(tint);
      foliage.add(
        x + dx * rx * shell,
        y + dy * ry * shell,
        z + dz * rz * shell,
        size * (0.8 + 0.5 * random()),
        undefined,
        undefined,
        yaw + (random() - 0.5) * 0.9,
        -lift + (random() - 0.5) * 0.9,
        random() * Math.PI * 2,
        shade,
      );
    }
  };

  return {
    broadleaf(x, y, z, height, tint) {
      const trunk = height * 0.42;
      const girth = height * 0.032;
      wood.add(x, y, z, girth, trunk, girth);
      const crown = y + height * 0.68;
      const radius = height * 0.34;
      // A few limbs reach from the top of the trunk into the crown.
      for (let i = 0; i < 5; i++) {
        const yaw = random() * Math.PI * 2;
        wood.add(
          x,
          y + trunk * 0.92,
          z,
          girth * 0.5,
          radius * 1.1,
          girth * 0.5,
          yaw,
          0.5 + random() * 0.5,
        );
      }
      cluster(x, crown, z, radius, radius * 0.82, radius, 46, height * 0.3, tint);
      cluster(x, crown, z, radius * 0.5, radius * 0.45, radius * 0.5, 10, height * 0.3, tint);
    },

    fir(x, y, z, height, detail = 1) {
      const girth = height * 0.022;
      wood.add(x, y, z, girth, height * 0.96, girth);
      const tiers = Math.max(4, Math.round(10 * detail));
      const around = detail > 0.6 ? 6 : 4;
      for (let t = 0; t < tiers; t++) {
        const up = 0.16 + (0.82 * t) / (tiers - 1);
        const length = height * 0.3 * (1.05 - up * 0.92);
        const droop = 0.25 + 0.3 * (1 - up) + random() * 0.15;
        for (let b = 0; b < around; b++) {
          const yaw = (b / around) * Math.PI * 2 + t * 0.7 + random() * 0.4;
          shade.setScalar(0.8 + 0.3 * random());
          const args = [x, y + height * up, z, length, length * 0.62, length * 0.62] as const;
          flatBoughs.add(...args, yaw, 0, -droop, shade, "YZX");
          uprightBoughs.add(...args, yaw, 0, -droop, shade, "YZX");
        }
      }
    },

    bush(x, y, z, size, tint) {
      cluster(x, y + size * 0.45, z, size * 0.5, size * 0.42, size * 0.5, 12, size * 0.75, tint);
    },

    grass(x, y, z, size) {
      const yaw = random() * Math.PI;
      shade.setScalar(0.8 + 0.35 * random());
      tufts.add(x, y, z, size * 1.2, size, 1, yaw, 0, 0, shade);
      tufts.add(x, y, z, size * 1.2, size, 1, yaw + Math.PI / 2, 0, 0, shade);
    },

    build() {
      return [wood, foliage, flatBoughs, uprightBoughs, tufts].map((batch) => batch.build());
    },
  };
}
