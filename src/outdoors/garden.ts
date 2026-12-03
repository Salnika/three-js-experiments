import { Scene } from "three";
import type { Foliage } from "../foliage.ts";
import { roomLight } from "./kit.ts";
import type { Outdoor } from "./kit.ts";

/** The original view: climbing plants pressed against the pane. */
export function createGarden(foliage: Foliage): Outdoor {
  const scene = new Scene();
  scene.add(foliage.backdrop, foliage.leaves);

  const light = roomLight();
  light.sun.set("#f1f4e2");
  light.sunStrength = 3.6;
  light.glow.set("#e6eddc");
  light.glowStrength = 0.3;
  light.sky.set("#cfd8c8");
  light.ambientStrength = 0.3;

  return {
    scene,
    climate: { hour: 14, weather: "clear" },
    roomLight: light,
    rain: 0,
    update(seconds) {
      foliage.setTime(seconds);
    },
  };
}
