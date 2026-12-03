import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  MeshLambertMaterial,
} from "three";
import type { BufferAttribute, CanvasTexture } from "three";
import { Batch, behindPane, canvas, matte, mesh, mulberry32, pick, texture } from "./kit.ts";
import type { Random } from "./kit.ts";

// Buildings are boxes dressed with painted facades: every window is drawn,
// with its frame, shutters, curtains and whoever left the light on. Ledges,
// balconies, roofs and chimneys are real geometry so the outline is right.

/** Metres per window bay and per storey, and how many a texture holds. */
const BAY = 3;
const STOREY = 3.2;
const CELLS = 8;
const CELL = 128;
export const SHOP_HEIGHT = 3.8;

export type Style = "stone" | "brick" | "modern" | "glass" | "neon";

type Cell = (ctx: CanvasRenderingContext2D, x: number, y: number, random: Random) => void;

function rect(
  ctx: CanvasRenderingContext2D,
  color: string,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

/** Where the window sits in its cell, per style, as fractions of the cell. */
const OPENING: Record<Style, [number, number, number, number]> = {
  stone: [0.31, 0.16, 0.38, 0.64],
  brick: [0.27, 0.2, 0.46, 0.56],
  modern: [0.06, 0.22, 0.88, 0.46],
  glass: [0.02, 0.04, 0.96, 0.8],
  neon: [0.22, 0.24, 0.56, 0.44],
};

function glazing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  top: string,
  bottom: string,
) {
  const shine = ctx.createLinearGradient(0, y, 0, y + h);
  shine.addColorStop(0, top);
  shine.addColorStop(1, bottom);
  ctx.fillStyle = shine;
  ctx.fillRect(x, y, w, h);
}

interface Look {
  walls: string[];
  trim: string;
  frame: string;
  accent: string[];
}

const LOOKS: Record<Style, Look> = {
  stone: {
    walls: ["#d8ccb2", "#cdbf9f", "#e0d6c0"],
    trim: "#ece4d0",
    frame: "#3a3d42",
    accent: ["#6f8296", "#5d7a62", "#e6e2d6", "#7a5a4a"],
  },
  brick: {
    walls: ["#8f4f3c", "#9c5a44", "#7d4636"],
    trim: "#e6dfd0",
    frame: "#f1ece0",
    accent: ["#3a3d42"],
  },
  modern: {
    walls: ["#b9bcc0", "#c9c6bd", "#a8adb3"],
    trim: "#8d9298",
    frame: "#2e3238",
    accent: ["#3f6f8f", "#8f5a3a", "#4f6a52", "#6a6f76"],
  },
  glass: { walls: ["#40607c"], trim: "#22303c", frame: "#1c2630", accent: ["#6fa0c4"] },
  neon: { walls: ["#0f1018", "#12131c"], trim: "#1b1d2a", frame: "#05060a", accent: ["#232536"] },
};

function paintCell(style: Style, look: Look, wall: string, accent: string): Cell {
  const [ox, oy, ow, oh] = OPENING[style];
  return (ctx, cx, cy, random) => {
    const x = cx + ox * CELL;
    const y = cy + oy * CELL;
    const w = ow * CELL;
    const h = oh * CELL;
    rect(ctx, wall, cx, cy, CELL, CELL);

    if (style === "stone") {
      ctx.fillStyle = "rgba(0, 0, 0, 0.07)";
      for (let j = 0; j < 6; j++) ctx.fillRect(cx, cy + (j * CELL) / 6, CELL, 1);
      rect(ctx, look.trim, x - 5, y - 7, w + 10, h + 12);
      rect(ctx, look.trim, cx, cy + CELL - 6, CELL, 6);
      glazing(ctx, x, y, w, h, "#7f95a8", "#232a33");
    } else if (style === "brick") {
      ctx.fillStyle = "rgba(255, 240, 220, 0.13)";
      for (let j = 0; j < CELL; j += 6) {
        ctx.fillRect(cx, cy + j, CELL, 1);
        for (let i = (j / 6) % 2 === 0 ? 0 : 8; i < CELL; i += 16)
          ctx.fillRect(cx + i, cy + j, 1, 6);
      }
      rect(ctx, "#5c3226", x - 3, y - 12, w + 6, 10);
      rect(ctx, look.frame, x - 3, y - 3, w + 6, h + 6);
      glazing(ctx, x, y, w, h, "#6f8494", "#1f262e");
      rect(ctx, look.trim, x - 6, y + h + 3, w + 12, 5);
      if (random() < 0.12) rect(ctx, "#b7b9b6", x + w * 0.25, y + h + 8, w * 0.5, 14);
    } else if (style === "modern") {
      rect(ctx, "rgba(0, 0, 0, 0.12)", cx, cy, 1, CELL);
      rect(ctx, accent, cx + 4, y + h + 6, CELL - 8, CELL * 0.2);
      glazing(ctx, x, y, w, h, "#86a2b8", "#27323c");
    } else if (style === "glass") {
      const tone = 0.75 + random() * 0.5;
      glazing(
        ctx,
        x,
        y,
        w,
        h,
        `rgba(${150 * tone}, ${195 * tone}, ${225 * tone}, 1)`,
        `rgba(${55 * tone}, ${95 * tone}, ${130 * tone}, 1)`,
      );
      rect(ctx, look.trim, cx, cy + CELL * 0.84, CELL, CELL * 0.16);
    } else {
      rect(ctx, look.trim, cx, cy + CELL - 10, CELL, 10);
      rect(ctx, accent, cx + 6, cy + 6, 3, CELL - 22);
      glazing(ctx, x, y, w, h, "#0c0f18", "#05060a");
    }

    // Frame and glazing bars.
    ctx.strokeStyle = look.frame;
    ctx.lineWidth = style === "glass" ? 2 : 3;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = look.frame;
    ctx.fillRect(x + w / 2 - 1, y, 2, h);
    if (style === "stone" || style === "brick") {
      ctx.fillRect(x, y + h * 0.33, w, 2);
      ctx.fillRect(x, y + h * 0.66, w, 2);
    }

    if (style === "stone" || style === "brick") {
      // What the people inside have done with their window.
      const mood = random();
      if (mood < 0.35) {
        ctx.fillStyle = "rgba(240, 236, 224, 0.55)";
        ctx.fillRect(x + 2, y + 2, w * 0.32, h - 4);
        ctx.fillRect(x + w * 0.68 - 2, y + 2, w * 0.32, h - 4);
      } else if (mood < 0.5) {
        rect(ctx, "rgba(228, 222, 206, 0.85)", x + 2, y + 2, w - 4, h * (0.3 + random() * 0.4));
      }
      if (style === "stone") {
        // Louvred shutters folded back against the wall.
        for (const sx of [x - w * 0.5 - 5, x + w + 5]) {
          rect(ctx, accent, sx, y, w * 0.5, h);
          ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
          for (let j = 4; j < h; j += 5) ctx.fillRect(sx + 2, y + j, w * 0.5 - 4, 1.5);
        }
        if (random() < 0.3) {
          ctx.strokeStyle = "#16181b";
          ctx.lineWidth = 2;
          ctx.strokeRect(x - 3, y + h * 0.66, w + 6, h * 0.34);
          for (let i = 0; i <= 8; i++)
            ctx.fillRect(x - 3 + (i * (w + 6)) / 8, y + h * 0.66, 1.5, h * 0.34);
        }
      }
    }
  };
}

function lightCell(style: Style, lit: string[], share: number): Cell {
  const [ox, oy, ow, oh] = OPENING[style];
  return (ctx, cx, cy, random) => {
    if (random() > share) return;
    const x = cx + ox * CELL;
    const y = cy + oy * CELL;
    const w = ow * CELL;
    const h = oh * CELL;
    ctx.globalAlpha = 0.4 + random() * 0.6;
    rect(ctx, pick(random, lit), x, y, w, h);
    ctx.globalAlpha = 1;
    // Curtains, blinds or a piece of furniture against the light.
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    if (random() < 0.4) ctx.fillRect(x, y, w * 0.28, h);
    if (random() < 0.4) ctx.fillRect(x + w * 0.72, y, w * 0.28, h);
    if (random() < 0.3) ctx.fillRect(x + w * random() * 0.6, y + h * 0.55, w * 0.3, h * 0.45);
    rect(ctx, "#000", x + w / 2 - 1.5, y, 3, h);
  };
}

function sheet(cell: Cell, seed: number): CanvasTexture {
  const { element, ctx } = canvas(CELLS * CELL);
  const random = mulberry32(seed);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, element.width, element.height);
  for (let row = 0; row < CELLS; row++) {
    for (let column = 0; column < CELLS; column++) cell(ctx, column * CELL, row * CELL, random);
  }
  return texture(element);
}

export interface Facade {
  /** The wall material; raise its `emissiveIntensity` to light the windows. */
  readonly material: MeshLambertMaterial;
  /** Metres covered by one repeat of the texture. */
  readonly width: number;
  readonly height: number;
}

interface FacadeOptions {
  seed: number;
  /** Colours of the lit windows and the share of windows that are lit. */
  lit?: string[];
  share?: number;
}

const WARM = ["#ffd9a0", "#ffe9c4", "#fff1d8", "#cfe3ff", "#ffcf8a"];

/** One sheet of facade in the given style, different for every seed. */
export function createFacade(
  style: Style,
  { seed, lit = WARM, share = 0.4 }: FacadeOptions,
): Facade {
  const random = mulberry32(seed);
  const look = LOOKS[style];
  const wall = pick(random, look.walls);
  const accent = pick(random, look.accent);
  const material = behindPane(
    new MeshLambertMaterial({
      map: sheet(paintCell(style, look, wall, accent), seed + 1),
      emissive: "#ffffff",
      emissiveMap: sheet(lightCell(style, lit, share), seed + 2),
      emissiveIntensity: 0,
    }),
  );
  return { material, width: CELLS * BAY, height: CELLS * STOREY };
}

const SHOPS = [
  ["BOULANGERIE", "#7a2e24"],
  ["CAFÉ", "#22443a"],
  ["LIBRAIRIE", "#1f3552"],
  ["FLEURS", "#3f6a3a"],
  ["PHARMACIE", "#1f6a4a"],
  ["BISTRO", "#5a2233"],
  ["ÉPICERIE", "#8a5a1c"],
  ["COIFFEUR", "#3a3a44"],
  ["PRESSING", "#2a5a7a"],
  ["TABAC", "#8a1f1f"],
  ["FROMAGERIE", "#9a7a2a"],
  ["CYCLES", "#24424a"],
] as const;

/** A run of four shop fronts, 24 metres of ground floor. */
export function createShopfronts(seed: number): Facade {
  const width = 1024;
  const height = 160;
  const draw = (lit: boolean) => {
    const { element, ctx } = canvas(width, height);
    const random = mulberry32(seed);
    rect(ctx, lit ? "#000" : "#3a3632", 0, 0, width, height);
    const bay = width / 4;
    for (let i = 0; i < 4; i++) {
      const [name, colour] = pick(random, SHOPS);
      const x = i * bay;
      const awning = random() < 0.45;
      // Fascia with the name of the shop.
      rect(ctx, lit ? "#000" : colour, x + 6, 6, bay - 12, 34);
      ctx.fillStyle = lit ? "#fff3d6" : "#f3ecdc";
      ctx.font = "bold 22px Georgia, serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(name, x + bay / 2, 24);
      if (!lit) rect(ctx, "#2a2724", x + 6, height - 16, bay - 12, 16);
      // Two display windows either side of the door.
      const panes = [
        [x + 12, bay * 0.36],
        [x + bay * 0.44, bay * 0.14],
        [x + bay * 0.62, bay * 0.36 - 12],
      ];
      panes.forEach(([px, pw], p) => {
        if (lit) {
          ctx.globalAlpha = p === 1 ? 0.5 : 0.75 + random() * 0.25;
          rect(ctx, "#ffd9a0", px, 46, pw, height - 64);
          ctx.globalAlpha = 1;
        } else {
          glazing(ctx, px, 46, pw, height - 64, "#56646e", "#1a1f25");
        }
        // Goods on show.
        for (let g = 0; g < 7 && p !== 1; g++) {
          ctx.fillStyle = lit
            ? "rgba(60, 30, 10, 0.6)"
            : pick(random, ["#b98a4a", "#8a3a3a", "#d9cfb8", "#4a6a8a", "#3f6a3a"]);
          const s = 7 + random() * 12;
          ctx.fillRect(px + 4 + random() * (pw - s - 8), height - 26 - s - random() * 34, s, s);
        }
        if (!lit) {
          ctx.strokeStyle = colour;
          ctx.lineWidth = 4;
          ctx.strokeRect(px, 46, pw, height - 64);
        }
      });
      if (awning && !lit) {
        for (let s = 0; s < 12; s++) {
          rect(
            ctx,
            s % 2 === 0 ? colour : "#efe6d2",
            x + 6 + (s * (bay - 12)) / 12,
            40,
            (bay - 12) / 12,
            16,
          );
        }
      }
    }
    return texture(element);
  };
  const material = behindPane(
    new MeshLambertMaterial({
      map: draw(false),
      emissive: "#ffffff",
      emissiveMap: draw(true),
      emissiveIntensity: 0,
    }),
  );
  return { material, width: 24, height: SHOP_HEIGHT };
}

/** A box whose four walls repeat a facade at its real scale. */
function wallGeometry(facade: Facade, width: number, height: number, depth: number): BoxGeometry {
  const geometry = new BoxGeometry(width, height, depth);
  const uv = geometry.getAttribute("uv") as BufferAttribute;
  const shiftU = Math.floor(Math.random() * CELLS) / CELLS;
  const shiftV = Math.floor(Math.random() * CELLS) / CELLS;
  const wholeStoreys = facade.height > SHOP_HEIGHT;
  // Faces come in the order +x, -x, +y, -y, +z, -z, four vertices each.
  for (let face = 0; face < 6; face++) {
    const across = (face < 2 ? depth : width) / facade.width;
    for (let corner = 0; corner < 4; corner++) {
      const i = face * 4 + corner;
      if (face === 2 || face === 3) uv.setXY(i, 0.003, 0.003);
      else if (wholeStoreys)
        uv.setXY(i, uv.getX(i) * across + shiftU, (uv.getY(i) * height) / facade.height + shiftV);
      else uv.setXY(i, uv.getX(i) * across + shiftU, uv.getY(i));
    }
  }
  return geometry;
}

/** Wrought-iron railing: uprights between two rails. */
function railingMaterial() {
  const { element, ctx } = canvas(64, 64);
  ctx.fillStyle = "#16181b";
  ctx.fillRect(0, 2, 64, 5);
  ctx.fillRect(0, 54, 64, 4);
  for (let i = 4; i < 64; i += 12) ctx.fillRect(i, 2, 3, 56);
  const map = texture(element);
  map.repeat.set(60, 1);
  return behindPane(new MeshLambertMaterial({ map, alphaTest: 0.5, side: DoubleSide }));
}

export interface BuildingSpec {
  /** Centre of the footprint and height of the pavement it stands on. */
  x: number;
  z: number;
  ground: number;
  width: number;
  depth: number;
  storeys: number;
  facade: Facade;
  shops?: Facade;
  roof?: "mansard" | "flat";
  balconies?: boolean;
  /** Colour of ledges and cornices. */
  trim?: string;
}

export interface Blocks {
  add(spec: BuildingSpec): void;
  /** Everything built so far. */
  build(): Group;
}

/** Collects buildings, sharing their trimmings between them. */
export function createBlocks(seed = 11): Blocks {
  const random = mulberry32(seed);
  const group = new Group();
  const unit = new BoxGeometry(1, 1, 1);
  const plain = matte("#ffffff");
  const ledges = new Batch(unit, plain);
  // A square hoop one unit across, for railings round a balcony.
  const hoop = new CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1, true).rotateY(Math.PI / 4);
  const railings = new Batch(hoop, railingMaterial());
  // A square stump narrowing upwards, for mansard roofs.
  const stump = new CylinderGeometry(Math.SQRT1_2 * 0.84, Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4);
  const roofs = new Batch(stump, plain);
  const tint = new Color();

  return {
    add({
      x,
      z,
      ground,
      width,
      depth,
      storeys,
      facade,
      shops,
      roof = "flat",
      balconies = false,
      trim = "#e6dfd0",
    }) {
      const base = ground + (shops ? SHOP_HEIGHT : 0);
      const height = storeys * STOREY;
      const top = base + height;
      group.add(
        mesh(wallGeometry(facade, width, height, depth), facade.material, x, base + height / 2, z),
      );
      if (shops) {
        group.add(
          mesh(
            wallGeometry(shops, width, SHOP_HEIGHT, depth + 0.04),
            shops.material,
            x,
            ground + SHOP_HEIGHT / 2,
            z,
          ),
        );
        ledges.add(x, base, z, width + 0.5, 0.28, depth + 0.5, 0, 0, 0, tint.set(trim));
      }
      ledges.add(x, top, z, width + 0.7, 0.42, depth + 0.7, 0, 0, 0, tint.set(trim));

      if (balconies) {
        for (const storey of [1, storeys - 2]) {
          if (storey < 1) continue;
          const y = base + storey * STOREY + 0.1;
          ledges.add(x, y, z, width + 1.1, 0.14, depth + 1.1, 0, 0, 0, tint.set(trim));
          railings.add(x, y + 0.55, z, width + 1.1, 1, depth + 1.1);
        }
      }

      if (roof === "mansard") {
        roofs.add(x, top + 1.5, z, width + 0.3, 2.9, depth + 0.3, 0, 0, 0, tint.set("#4d565f"));
        // Dormers along both long sides, chimney stacks on top.
        for (let dx = -width / 2 + 1.5; dx < width / 2 - 1; dx += BAY) {
          for (const side of [-1, 1]) {
            const dz = z + side * (depth / 2 - 0.2);
            ledges.add(x + dx, top + 1.35, dz, 1.1, 1.5, 0.9, 0, 0, 0, tint.set(trim));
            ledges.add(
              x + dx,
              top + 1.3,
              dz + side * 0.42,
              0.7,
              1,
              0.1,
              0,
              0,
              0,
              tint.set("#232a33"),
            );
          }
        }
        for (let i = 0; i < 2 + Math.floor(random() * 3); i++) {
          ledges.add(
            x + (random() - 0.5) * (width - 2),
            top + 3.5,
            z + (random() - 0.5) * (depth - 3),
            0.7,
            1.7,
            1.3,
            0,
            0,
            0,
            tint.set("#9a5a44"),
          );
        }
      } else {
        // Plant on a flat roof: air handlers, a lift housing, an aerial.
        for (let i = 0; i < 1 + Math.floor(random() * 4); i++) {
          const s = 1 + random() * 2;
          ledges.add(
            x + (random() - 0.5) * (width - 4),
            top + 0.2 + s * 0.35,
            z + (random() - 0.5) * (depth - 4),
            s * 1.4,
            s * 0.7,
            s,
            0,
            0,
            0,
            tint.set(pick(random, ["#8d9298", "#6f747a", "#a8adb3"])),
          );
        }
        if (random() < 0.5)
          ledges.add(
            x + (random() - 0.5) * (width - 3),
            top + 2.5,
            z,
            0.1,
            5,
            0.1,
            0,
            0,
            0,
            tint.set("#3a3d42"),
          );
      }
    },

    build() {
      group.add(ledges.build(), railings.build(), roofs.build());
      return group;
    },
  };
}
