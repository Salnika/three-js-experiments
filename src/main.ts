import "./style.css";
import {
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createFoliage } from "./foliage.ts";
import { createGlass } from "./glass.ts";
import { loadCast } from "./outdoors/cast.ts";
import { createOutdoors, VIEWS } from "./outdoors/index.ts";
import type { Climate, Outdoor, ViewName } from "./outdoors/index.ts";
import { createPanel } from "./panel.ts";
import type { ViewSettings } from "./panel.ts";
import { createPost } from "./post.ts";
import { BENCH_Y, createRoom, PANE_HEIGHT, PANE_WIDTH } from "./room.ts";

// One unit is one metre; the window pane is centred on the origin, in z = 0.
const FOV = 62;
// Eyes of someone sitting at the workbench, and the point they look at.
const SEAT = new Vector3(0, BENCH_Y + 0.55, 1.7);
const GAZE = new Vector3(0, -0.22, 0);
/** Ambient light the room gets from the window on a clear day. */
const DAY_AMBIENT = 0.3;

const view: ViewSettings = {
  pixelRatio: Math.min(window.devicePixelRatio, 2),
  lampOn: true,
  lampPower: 1,
  scene: "garden",
  hour: 14,
  weather: "clear",
  timeLapse: 0,
  daylight: 1,
  windowGlow: 1,
  ambience: 1,
};

const renderer = new WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
// Outdoors, alpha is a distance: what no view covers reads as far away.
renderer.setClearColor(0x000000, 900);
renderer.shadowMap.enabled = true;
document.querySelector<HTMLDivElement>("#app")!.append(renderer.domElement);

const camera = new PerspectiveCamera(FOV, 1, 0.05, 20);
camera.position.copy(SEAT);
// The same eye, but able to see as far as the mountains.
const farCamera = new PerspectiveCamera(FOV, 1, 0.3, 4000);

// Drag to look around from the seat: the camera orbits the window while
// staying inside the room and above the desk.
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(GAZE);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.enablePan = false;
controls.rotateSpeed = 0.6;
controls.minDistance = 0.6;
controls.maxDistance = 2.6;
controls.minAzimuthAngle = -1.1;
controls.maxAzimuthAngle = 1.1;
controls.minPolarAngle = Math.PI / 2 - 0.45;
controls.maxPolarAngle = Math.PI / 2 + 0.3;
controls.update();
controls.saveState();

// Outdoors: whichever view is selected, rendered on its own so the glass can
// smear it. Alpha holds the distance behind the pane and the mip chain feeds
// the wide end of the frosting blur.
const foliage = createFoliage();
foliage.layout(PANE_WIDTH, PANE_HEIGHT);
// The downloaded people and vehicles must be in before a view is built.
await loadCast();
const outdoors = createOutdoors(foliage);
const outdoorsTarget = new WebGLRenderTarget(1, 1, {
  type: HalfFloatType,
  minFilter: LinearMipmapLinearFilter,
  magFilter: LinearFilter,
  generateMipmaps: true,
  // The pane is clear by default, so the view needs clean edges.
  samples: 4,
});

// Indoors: the room, the desk and the pane, in linear light.
const glass = createGlass(PANE_WIDTH, PANE_HEIGHT);
const room = createRoom();
const indoors = new Scene();
indoors.add(room.group, glass.mesh);
// Faint reflections, so the steel of the tools reads as metal.
const pmrem = new PMREMGenerator(renderer);
indoors.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
pmrem.dispose();
const frameTarget = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 });

const post = createPost();

const bufferSize = new Vector2();

function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  renderer.setPixelRatio(view.pixelRatio);
  renderer.setSize(width, height);
  renderer.getDrawingBufferSize(bufferSize);

  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  farCamera.aspect = camera.aspect;
  farCamera.updateProjectionMatrix();

  outdoorsTarget.setSize(bufferSize.x, bufferSize.y);
  frameTarget.setSize(bufferSize.x, bufferSize.y);
  glass.setSize(bufferSize.x, bufferSize.y);
}

window.addEventListener("resize", resize);
resize();

// The desk lamp lights the room, glints on the glass and reaches the
// nearest leaves outside; all three follow its switch.
foliage.light.copy(room.lampPosition);
function applyLamp() {
  const power = view.lampOn ? view.lampPower : 0;
  room.setLampPower(power);
  glass.uniforms.uLamp.value = power;
  foliage.uniforms.uLamp.value = power;
}
applyLamp();

// Changing view also brings the hour and the weather that suit it; both
// stay adjustable afterwards.
let outdoor: Outdoor = outdoors.get(view.scene);
function selectView() {
  outdoor = outdoors.get(view.scene);
  view.hour = outdoor.climate.hour;
  view.weather = outdoor.climate.weather;
  panel.refresh();
}

const panel = createPanel({
  glass,
  foliage,
  post,
  view,
  onViewChange: selectView,
  onLampChange: applyLamp,
  onPixelRatioChange: resize,
  onResetCamera: () => controls.reset(),
});
selectView();

// Number keys jump straight to a view.
const viewNames = Object.keys(VIEWS) as ViewName[];
window.addEventListener("keydown", (event) => {
  const name = viewNames[Number(event.key) - 1];
  if (!name || event.target instanceof HTMLInputElement) return;
  view.scene = name;
  selectView();
});

const climate: Climate = { hour: view.hour, weather: view.weather };
let previous = performance.now();

function frame(now: number) {
  const seconds = now / 1000;
  const dt = Math.min((now - previous) / 1000, 0.1);
  previous = now;

  controls.update();
  room.update(seconds, camera);

  if (view.timeLapse > 0) view.hour = (view.hour + view.timeLapse * dt) % 24;
  climate.hour = view.hour;
  climate.weather = view.weather;
  outdoor.update(seconds, dt, climate);

  // What is outside decides the light that comes in through the window.
  const light = outdoor.roomLight;
  room.sun.color.copy(light.sun);
  room.sun.intensity = light.sunStrength * view.daylight;
  room.glow.color.copy(light.glow);
  room.glow.intensity = light.glowStrength * view.windowGlow;
  room.ambient.color.copy(light.sky);
  room.ambient.intensity = light.ambientStrength * view.ambience;
  const brightness = Math.min(1.2, (light.ambientStrength * view.ambience) / DAY_AMBIENT);
  indoors.environmentIntensity = 0.2 * brightness;
  glass.uniforms.uRoomLight.value = brightness;
  glass.uniforms.uRain.value = outdoor.rain;
  glass.uniforms.uTime.value = seconds;

  farCamera.position.copy(camera.position);
  farCamera.quaternion.copy(camera.quaternion);
  farCamera.updateMatrixWorld();
  renderer.setRenderTarget(outdoorsTarget);
  renderer.render(outdoor.scene, farCamera);

  glass.update(renderer, outdoorsTarget.texture, camera, room.lampPosition);
  renderer.setRenderTarget(frameTarget);
  renderer.render(indoors, camera);

  post.render(renderer, frameTarget.texture);
  panel.frame();

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
