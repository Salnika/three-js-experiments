import type { Foliage } from "../foliage.ts";
import { createCity } from "./city.ts";
import { createCountryside } from "./countryside.ts";
import { createCyberpunk } from "./cyberpunk.ts";
import { createGarden } from "./garden.ts";
import type { Outdoor } from "./kit.ts";
import { createMountain } from "./mountain.ts";
import { createSpace } from "./space.ts";

export type { Climate, Outdoor, Weather } from "./kit.ts";

export const VIEWS = {
  garden: "Jardin",
  city: "Ville",
  cyberpunk: "Cyberpunk",
  countryside: "Campagne",
  mountain: "Chalet en montagne",
  space: "Vaisseau spatial",
} as const;

export type ViewName = keyof typeof VIEWS;

export interface Outdoors {
  /** Returns the view of that name, building it the first time it is asked for. */
  get(name: ViewName): Outdoor;
}

/** What can be seen through the window. */
export function createOutdoors(foliage: Foliage): Outdoors {
  const builders: Record<ViewName, () => Outdoor> = {
    garden: () => createGarden(foliage),
    city: createCity,
    cyberpunk: createCyberpunk,
    countryside: createCountryside,
    mountain: createMountain,
    space: createSpace,
  };
  const built = new Map<ViewName, Outdoor>();

  return {
    get(name) {
      let view = built.get(name);
      if (!view) {
        view = builders[name]();
        built.set(name, view);
      }
      return view;
    },
  };
}
