import { GUI } from "three/addons/libs/lil-gui.module.min.js";
import Stats from "three/addons/libs/stats.module.js";
import type { Color } from "three";
import type { Foliage } from "./foliage.ts";
import type { Glass } from "./glass.ts";
import { VIEWS } from "./outdoors/index.ts";
import type { ViewName, Weather } from "./outdoors/index.ts";
import type { Post } from "./post.ts";

/** Settings that live outside the shaders. */
export interface ViewSettings {
  pixelRatio: number;
  lampOn: boolean;
  /** Brightness of the desk lamp, 1 being normal. */
  lampPower: number;
  /** What is outside the window. */
  scene: ViewName;
  /** Time of day outside, 0 to 24. */
  hour: number;
  weather: Weather;
  /** Hours of the day that pass per second; 0 stops the clock. */
  timeLapse: number;
  /** Multipliers on the light the view sends into the room. */
  daylight: number;
  windowGlow: number;
  ambience: number;
}

const WEATHERS: Record<string, Weather> = {
  Dégagé: "clear",
  Nuageux: "cloudy",
  Pluie: "rain",
  Neige: "snow",
  Brouillard: "fog",
};

export interface PanelOptions {
  glass: Glass;
  foliage: Foliage;
  post: Post;
  view: ViewSettings;
  onViewChange: () => void;
  onLampChange: () => void;
  onPixelRatioChange: () => void;
  onResetCamera: () => void;
}

export interface Panel {
  /** Call once per rendered frame to feed the FPS counter. */
  frame(): void;
  /** Shows the current values again after they were changed from outside. */
  refresh(): void;
}

/** FPS counter (top left) and tweak panel (top right). Press H to hide both. */
export function createPanel({
  glass,
  foliage,
  post,
  view,
  onViewChange,
  onLampChange,
  onPixelRatioChange,
  onResetCamera,
}: PanelOptions): Panel {
  const stats = new Stats();
  document.body.append(stats.dom);

  const gui = new GUI({ title: "Réglages" });
  const refresh = () => {
    for (const controller of gui.controllersRecursive()) controller.updateDisplay();
  };
  const pane = glass.uniforms;
  const plants = foliage.uniforms;

  // The pickers edit sRGB hex strings; the uniforms hold linear colours.
  const addColor = (folder: GUI, color: Color, name: string) => {
    const proxy = { value: `#${color.getHexString()}` };
    folder
      .addColor(proxy, "value")
      .name(name)
      .onChange((hex: string) => color.set(hex));
  };

  const outside = gui.addFolder("Vue");
  const scenes: Record<string, ViewName> = {};
  for (const name of Object.keys(VIEWS) as ViewName[]) scenes[VIEWS[name]] = name;
  outside.add(view, "scene", scenes).name("Scène").onChange(onViewChange);
  outside.add(view, "weather", WEATHERS).name("Météo");
  outside.add(view, "hour", 0, 24, 0.1).name("Heure").listen();
  outside.add(view, "timeLapse", 0, 2, 0.05).name("Défilement (h/s)");

  const frost = gui.addFolder("Verre");
  const preset = {
    clear: () => {
      glass.applyPreset("clear");
      refresh();
    },
    frosted: () => {
      glass.applyPreset("frosted");
      // The plants press against the pane, so they take a heavier frosting.
      if (view.scene === "garden") pane.uDiffusion.value = 0.15;
      refresh();
    },
  };
  frost.add(preset, "clear").name("Préréglage : vitre lisse");
  frost.add(preset, "frosted").name("Préréglage : dépoli armé");
  frost.add(pane.uOpacity, "value", 0, 1, 0.01).name("Opacité");
  frost.add(pane.uDiffusion, "value", 0, 0.4, 0.005).name("Diffusion (flou)");
  frost.add(pane.uMinBlur, "value", 0, 0.012, 0.0002).name("Flou au contact");
  frost.add(pane.uRefract, "value", 0, 2, 0.01).name("Réfraction");
  frost.add(pane.uRefractBase, "value", 0, 0.015, 0.0005).name("Réfraction au contact");
  frost.add(pane.uBump, "value", 0, 1.5, 0.01).name("Relief");
  frost.add(pane.uEmboss, "value", 0, 0.6, 0.01).name("Ombrage du relief");
  frost
    .add(glass.reliefUniforms.uFrequency, "value", 60, 400, 1)
    .name("Finesse du grain")
    .onChange(() => glass.rebakeRelief());

  const wire = gui.addFolder("Grille");
  const mesh = { cells: Math.round(1 / pane.uWirePitch.value) };
  wire.add(pane.uWireOpacity, "value", 0, 1, 0.01).name("Opacité");
  wire
    .add(mesh, "cells", 8, 90, 1)
    .name("Mailles")
    .onChange((cells: number) => {
      pane.uWirePitch.value = 1 / cells;
    });
  wire.add(pane.uWireHalfWidth, "value", 0.0001, 0.002, 0.00005).name("Épaisseur");
  addColor(wire, pane.uWireColor.value, "Couleur");

  const lamp = gui.addFolder("Lampe");
  lamp.add(view, "lampOn").name("Allumée").onChange(onLampChange);
  lamp.add(view, "lampPower", 0, 3, 0.05).name("Puissance").onChange(onLampChange);
  lamp.add(pane.uSheen, "value", 0, 2, 0.01).name("Reflet : halo");
  lamp.add(pane.uSheenPower, "value", 3, 600, 1).name("Reflet : halo resserré");
  lamp.add(pane.uGlint, "value", 0, 6, 0.05).name("Reflet : scintillement");
  lamp.add(pane.uGlintPower, "value", 10, 200, 1).name("Reflet : finesse des éclats");
  lamp.add(pane.uHaze, "value", 0, 1, 0.01).name("Reflet : voile diffus");
  addColor(lamp, pane.uLightColor.value, "Reflet : couleur");

  const garden = gui.addFolder("Plantes");
  garden.add(plants.uWind, "value", 0, 4, 0.05).name("Vent");
  garden.add(plants.uFog, "value", 0, 5, 0.05).name("Brume de profondeur");

  const interior = gui.addFolder("Pièce");
  interior.add(view, "daylight", 0, 3, 0.05).name("Lumière du jour ×");
  interior.add(view, "windowGlow", 0, 3, 0.05).name("Lueur de la fenêtre ×");
  interior.add(view, "ambience", 0, 3, 0.05).name("Ambiance ×");

  const render = gui.addFolder("Rendu");
  render.add(post.uniforms.uExposure, "value", 0.3, 3, 0.01).name("Exposition");
  render.add(post.uniforms.uVignette, "value", 0, 1, 0.01).name("Vignette");
  render
    .add(view, "pixelRatio", 0.5, Math.max(2, view.pixelRatio), 0.25)
    .name("Résolution")
    .onChange(onPixelRatioChange);
  render.add({ reset: onResetCamera }, "reset").name("Recentrer la caméra");
  render.add({ reset: () => gui.reset() }, "reset").name("Réinitialiser les réglages");

  for (const folder of [wire, lamp, garden, interior, render]) folder.close();

  window.addEventListener("keydown", (event) => {
    if (event.key.toLowerCase() !== "h" || event.target instanceof HTMLInputElement) return;
    const hidden = stats.dom.style.display === "none";
    stats.dom.style.display = hidden ? "" : "none";
    gui.show(hidden);
  });

  return { frame: () => stats.update(), refresh };
}
