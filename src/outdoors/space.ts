import {
  BackSide,
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  MeshLambertMaterial,
  Object3D,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from "three";
import {
  ADDITIVE,
  Batch,
  behindPane,
  box,
  canvas,
  createHalos,
  fbm,
  luminous,
  matte,
  mesh,
  mulberry32,
  roomLight,
  texture,
  textured,
} from "./kit.ts";
import type { Climate, Outdoor } from "./kit.ts";

/** The planet below: where its centre is, and how big it is. */
const PLANET = new Vector3(-600, -1500, -2650);
const RADIUS = 1700;
/** The station we share an orbit with. */
const STATION = new Vector3(190, 70, -520);

const NOISE_GLSL = /* glsl */ `
  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
      f.z
    );
  }

  float fbm(vec3 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 5; i++) {
      value += amplitude * noise(p);
      p = p * 2.02 + 7.3;
      amplitude *= 0.5;
    }
    return value;
  }
`;

const STARS_VERTEX = /* glsl */ `
  varying vec3 vDirection;

  void main() {
    vDirection = position;
    gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
  }
`;

/** Deep space: stars of every brightness, the band of the galaxy, faint nebulae. */
const STARS_FRAGMENT = /* glsl */ `
  varying vec3 vDirection;

  ${NOISE_GLSL}

  // One star, at most, in each cell of a grid laid over the sky.
  vec3 stars(vec3 dir, float scale, float share) {
    vec3 p = dir * scale;
    vec3 cell = floor(p);
    float seed = hash(cell);
    vec3 centre = cell + 0.2 + 0.6 * vec3(hash(cell + 1.3), hash(cell + 2.7), hash(cell + 4.1));
    float d = length(p - centre);
    float star = (1.0 - smoothstep(0.0, 0.1, d)) * step(1.0 - share, seed);
    // Most stars are white; a few are blue giants or red dwarfs.
    vec3 tint = mix(vec3(1.0, 0.82, 0.62), vec3(0.72, 0.84, 1.0), hash(cell + 9.1));
    return tint * star * (0.3 + 1.7 * pow(hash(cell + 5.5), 3.0));
  }

  void main() {
    vec3 dir = normalize(vDirection);
    vec3 col = stars(dir, 90.0, 0.12) * 1.6 + stars(dir, 190.0, 0.14) + stars(dir, 420.0, 0.18) * 0.5;

    // The galaxy: a bright band broken by lanes of dust.
    float band = exp(-pow(dot(dir, normalize(vec3(0.35, 0.9, -0.25))) * 4.5, 2.0));
    float dust = fbm(dir * 5.0 + 3.0);
    col += vec3(0.5, 0.56, 0.72) * band * (0.05 + 0.22 * dust * dust);
    col += stars(dir, 700.0, 0.5) * band * 0.35;

    // Two clouds of glowing gas.
    float gas = pow(fbm(dir * 2.3 + 11.0), 3.0);
    col += mix(vec3(0.55, 0.12, 0.42), vec3(0.1, 0.4, 0.5), fbm(dir * 1.7)) * gas * 0.45;

    gl_FragColor = vec4(col, 3600.0);
  }
`;

const PLANET_VERTEX = /* glsl */ `
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying vec3 vWorld;

  void main() {
    vLocal = normalize(position);
    vNormal = normalize(mat3(modelMatrix) * normal);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/** A living world: seas, continents, ice caps, weather, and cities at night. */
const PLANET_FRAGMENT = /* glsl */ `
  uniform vec3 uSun;
  uniform float uTime;

  varying vec3 vLocal;
  varying vec3 vNormal;
  varying vec3 vWorld;

  ${NOISE_GLSL}

  void main() {
    vec3 n = normalize(vNormal);
    vec3 p = normalize(vLocal);
    vec3 eye = normalize(cameraPosition - vWorld);

    float relief = fbm(p * 2.4 + 1.7) + 0.12 * fbm(p * 11.0);
    float land = smoothstep(0.55, 0.585, relief);
    vec3 sea = mix(vec3(0.004, 0.022, 0.075), vec3(0.012, 0.09, 0.16), smoothstep(0.44, 0.56, relief));
    float dry = fbm(p * 5.0 + 4.0);
    vec3 ground = mix(vec3(0.035, 0.11, 0.03), vec3(0.3, 0.22, 0.11), smoothstep(0.42, 0.62, dry));
    ground = mix(ground, vec3(0.22, 0.19, 0.17), smoothstep(0.68, 0.78, relief));
    float ice = smoothstep(0.78, 0.86, abs(p.y) + 0.12 * (fbm(p * 7.0) - 0.5));
    vec3 surface = mix(mix(sea, ground, land), vec3(0.8, 0.86, 0.92), ice);

    // Weather systems, turning slowly over the ground.
    float turn = uTime * 0.003;
    vec3 sky = vec3(p.x * cos(turn) - p.z * sin(turn), p.y, p.x * sin(turn) + p.z * cos(turn));
    float swirl = fbm(sky * 3.2 + 0.6 * fbm(sky * 6.0));
    float cloud = smoothstep(0.5, 0.74, swirl + 0.2 * fbm(sky * 14.0));

    float sun = dot(n, uSun);
    float day = smoothstep(-0.1, 0.22, sun);
    float direct = max(sun, 0.0);
    vec3 lit = surface * direct * 1.3;
    // The sea glints where it mirrors the sun.
    lit += vec3(1.0, 0.9, 0.75) * pow(max(dot(reflect(-uSun, n), eye), 0.0), 60.0) * (1.0 - land) * (1.0 - cloud) * 1.2;
    lit = mix(lit, vec3(0.95) * (direct * 1.2 + 0.01), cloud * 0.92);
    // Sunsets tint the edge of the night.
    lit *= mix(vec3(1.0, 0.55, 0.3), vec3(1.0), smoothstep(0.0, 0.3, sun));

    // Cities, strung along coasts and plains, light up after dark.
    float towns = step(0.72, noise(p * 260.0)) * smoothstep(0.5, 0.72, fbm(p * 16.0 + 9.0));
    lit += vec3(1.0, 0.72, 0.38) * towns * land * (1.0 - ice) * (1.0 - cloud) * (1.0 - day) * 0.9;

    // Air scatters blue towards the limb.
    float limb = pow(1.0 - max(dot(n, eye), 0.0), 2.6);
    lit += vec3(0.25, 0.5, 1.0) * limb * (0.04 + 1.1 * day);

    gl_FragColor = vec4(lit, max(-vWorld.z, 0.0));
  }
`;

/** The thin shell of air, seen as a glow just outside the limb. */
const AIR_FRAGMENT = /* glsl */ `
  uniform vec3 uSun;
  uniform vec3 uCentre;
  uniform float uRadius;

  varying vec3 vWorld;

  void main() {
    vec3 ray = normalize(vWorld - cameraPosition);
    vec3 toCentre = uCentre - cameraPosition;
    // How far above the ground this line of sight passes.
    vec3 nearest = cameraPosition + ray * dot(toCentre, ray);
    float height = (length(nearest - uCentre) - uRadius) / (uRadius * 0.035);
    float glow = exp(-max(height, 0.0) * 3.2) * step(0.0, height);
    float day = smoothstep(-0.25, 0.3, dot(normalize(nearest - uCentre), uSun));
    vec3 col = mix(vec3(1.0, 0.4, 0.15), vec3(0.3, 0.6, 1.0), smoothstep(0.0, 0.5, day));
    gl_FragColor = vec4(col * glow * (0.02 + 0.9 * day), 1.0);
  }
`;

/** Hull plating: panels, rivets and a stripe of hazard markings. */
function platingTexture() {
  const { element, ctx } = canvas(512);
  const random = mulberry32(64);
  ctx.fillStyle = "#b9bdc4";
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 40; i++) {
    const w = 60 + random() * 150;
    const h = 40 + random() * 110;
    const x = random() * 512;
    const y = random() * 512;
    const tone = 150 + random() * 70;
    ctx.fillStyle = `rgb(${tone}, ${tone + 3}, ${tone + 8})`;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "rgba(20, 22, 28, 0.6)";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = "rgba(30, 32, 38, 0.7)";
    for (let r = 6; r < w - 4; r += 14) {
      ctx.fillRect(x + r, y + 4, 2, 2);
      ctx.fillRect(x + r, y + h - 6, 2, 2);
    }
  }
  return texture(element);
}

/** Solar cells behind a grid of conductors. */
function solarTexture() {
  const { element, ctx } = canvas(256);
  ctx.fillStyle = "#12224a";
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      ctx.fillStyle = (i + j) % 2 === 0 ? "#16306a" : "#1b3a7c";
      ctx.fillRect(i * 32 + 2, j * 32 + 2, 28, 28);
    }
  }
  ctx.fillStyle = "#9aa3b5";
  for (let i = 0; i <= 8; i++) {
    ctx.fillRect(i * 32 - 1, 0, 2, 256);
    ctx.fillRect(0, i * 32 - 1, 256, 2);
  }
  return texture(element);
}

/** Aboard a ship in orbit: a planet below, a station alongside, and the stars. */
export function createSpace(): Outdoor {
  const scene = new Scene();
  const random = mulberry32(1969);
  const halos = createHalos(96);
  const sunDirection = new Vector3(0.7, 0.35, 0.62).normalize();

  const stars = new Mesh(
    new SphereGeometry(3600, 32, 16),
    new ShaderMaterial({
      vertexShader: STARS_VERTEX,
      fragmentShader: STARS_FRAGMENT,
      side: BackSide,
      depthWrite: false,
    }),
  );
  stars.frustumCulled = false;
  stars.renderOrder = -10;

  const world = new ShaderMaterial({
    uniforms: { uSun: { value: sunDirection }, uTime: { value: 0 } },
    vertexShader: PLANET_VERTEX,
    fragmentShader: PLANET_FRAGMENT,
  });
  const planet = new Mesh(new SphereGeometry(RADIUS, 128, 80), world);
  planet.position.copy(PLANET);
  planet.rotation.z = 0.4;
  const air = new Mesh(
    new SphereGeometry(RADIUS * 1.12, 64, 40),
    new ShaderMaterial({
      uniforms: {
        uSun: { value: sunDirection },
        uCentre: { value: PLANET },
        uRadius: { value: RADIUS },
      },
      vertexShader: PLANET_VERTEX,
      fragmentShader: AIR_FRAGMENT,
      side: BackSide,
      ...ADDITIVE,
    }),
  );
  air.position.copy(PLANET);

  // The sun itself, and the light it and the planet throw on everything.
  const sunDisc = mesh(new SphereGeometry(26, 20, 12), luminous("#fff6e0", 40));
  sunDisc.castShadow = false;
  const sunLight = new DirectionalLight("#fff4e4", 4);
  const planetShine = new HemisphereLight("#0b0d18", "#3f66b0", 0.5);
  scene.add(stars, planet, air, sunDisc, sunLight, sunLight.target, planetShine, halos.mesh);

  // A cratered moon, far out.
  const moonAt = new Vector3(1500, 900, -2700);
  const moonRock = behindPane(new MeshLambertMaterial({ color: "#8f8c88" }));
  const moonGeometry = new SphereGeometry(190, 48, 32);
  const moonPoint = moonGeometry.getAttribute("position");
  const point = new Vector3();
  for (let i = 0; i < moonPoint.count; i++) {
    point.fromBufferAttribute(moonPoint, i);
    const lump = fbm(point.x / 70 + 3, point.y / 70 + point.z / 55, 4);
    point.multiplyScalar(1 + 0.05 * (lump - 0.5));
    moonPoint.setXYZ(i, point.x, point.y, point.z);
  }
  moonGeometry.computeVertexNormals();
  scene.add(mesh(moonGeometry, moonRock, moonAt.x, moonAt.y, moonAt.z));

  // --- The station: a spinning habitat ring on a spine of modules.
  const plating = textured(platingTexture());
  const cells = textured(solarTexture());
  const gold = matte("#b8923a");
  const lit = luminous("#ffe6b0", 2.2);
  const station = new Group();
  const ring = new Group();
  ring.add(
    mesh(new TorusGeometry(62, 6.5, 14, 72), plating),
    mesh(new TorusGeometry(62, 6.8, 6, 72, Math.PI * 2).scale(1, 1, 0.25), lit),
  );
  for (let i = 0; i < 4; i++) {
    const spoke = mesh(new CylinderGeometry(2, 2, 116, 10), plating);
    spoke.rotation.z = (i * Math.PI) / 4;
    ring.add(spoke);
  }
  station.add(
    ring,
    mesh(new CylinderGeometry(11, 11, 46, 20).rotateX(Math.PI / 2), plating),
    mesh(new CylinderGeometry(5, 5, 150, 12).rotateX(Math.PI / 2), plating, 0, 0, -30),
    mesh(new SphereGeometry(16, 20, 14), plating, 0, 0, -105),
    mesh(new CylinderGeometry(7, 9, 20, 12).rotateX(Math.PI / 2), gold, 0, 0, 50),
  );
  for (const side of [-1, 1]) {
    for (const z of [-55, -78]) {
      station.add(box(86, 0.6, 20, cells, side * 52, 0, z), box(8, 1.2, 1.2, gold, side * 6, 0, z));
    }
  }
  station.position.copy(STATION);
  station.rotation.set(0.35, -0.75, 0.15);
  scene.add(station);

  // --- Our own ship, as much of it as shows from this window: a solar wing
  // reaching away on the right, a boom with a dish on the left.
  const frame = matte("#7d828a");
  const wing = new Group();
  for (let i = 0; i < 6; i++)
    wing.add(
      box(2.3, 0.04, 1.9, cells, 0, 0, -1.1 - i * 2),
      box(2.5, 0.05, 0.06, gold, 0, 0, -2.1 - i * 2),
    );
  wing.add(box(0.09, 0.09, 13, frame, 0, -0.05, -6.2));
  wing.position.set(2.9, -0.95, -0.5);
  wing.rotation.set(0.06, -0.12, -0.5);
  const boom = new Group();
  const dish = mesh(
    new SphereGeometry(0.7, 24, 12, 0, Math.PI * 2, 0, 1.0),
    matte("#d9dce2"),
    0,
    0.55,
    -6.2,
  );
  dish.rotation.x = 2.3;
  boom.add(
    box(0.12, 0.12, 6.4, frame, 0, 0, -3.2),
    mesh(new CylinderGeometry(0.03, 0.03, 0.9, 6), frame, 0, 0.25, -6.2),
    dish,
    box(0.5, 0.35, 0.8, plating, 0, 0.1, -2.2),
  );
  for (let z = -0.6; z > -6; z -= 0.8) {
    boom.add(
      box(0.03, 0.42, 0.03, frame, 0, -0.2, z),
      box(0.03, 0.03, 0.85, frame, 0, -0.42, z - 0.4),
    );
  }
  boom.position.set(-2.4, -1.05, -0.4);
  boom.rotation.set(0.1, 0.32, 0);
  const hull = mesh(
    new CylinderGeometry(9, 9, 60, 48, 1, true, 4.1, 1.2).rotateZ(Math.PI / 2),
    plating,
    0,
    -9.9,
    -0.3,
  );
  scene.add(wing, boom, hull);
  const beacon = new Vector3(-4.35, -0.35, -6.3);

  // --- Rocks drifting past, and other traffic on the way to the station.
  const rockGeometry = new IcosahedronGeometry(1, 2);
  const rockPoint = rockGeometry.getAttribute("position");
  for (let i = 0; i < rockPoint.count; i++) {
    point.fromBufferAttribute(rockPoint, i);
    point.multiplyScalar(0.72 + 0.6 * fbm(point.x * 1.7 + 5, point.y * 1.7 + point.z * 1.3, 3));
    rockPoint.setXYZ(i, point.x, point.y, point.z);
  }
  rockGeometry.computeVertexNormals();
  const rocks = new InstancedMesh(
    rockGeometry,
    behindPane(new MeshLambertMaterial({ color: "#6f6860" })),
    70,
  );
  rocks.frustumCulled = false;
  const drift = Array.from({ length: rocks.count }, () => ({
    x: (random() * 2 - 1) * 500,
    y: -40 + random() * 150,
    z: -30 - random() ** 1.4 * 620,
    size: 0.6 + random() ** 3 * 9,
    spin: new Vector3(random() - 0.5, random() - 0.5, random() - 0.5),
    speed: 1.5 + random() * 3,
  }));
  scene.add(rocks);

  const ships: { craft: Group; from: Vector3; to: Vector3; period: number; offset: number }[] = [];
  const engineGlow = luminous("#7fd4ff", 6);
  for (let i = 0; i < 4; i++) {
    const craft = new Group();
    const long = 14 + random() * 26;
    craft.add(
      mesh(new CylinderGeometry(2.2, 3.2, long, 12).rotateZ(-Math.PI / 2), plating),
      mesh(new ConeGeometry(2.2, 6, 12).rotateZ(-Math.PI / 2), plating, long / 2 + 3, 0, 0),
      box(long * 0.5, 0.4, 16, cells, -long * 0.1, 0, 0),
      mesh(
        new CylinderGeometry(2.4, 1.6, 2.4, 12).rotateZ(-Math.PI / 2),
        engineGlow,
        -long / 2 - 1.2,
        0,
        0,
      ),
    );
    scene.add(craft);
    ships.push({
      craft,
      from: new Vector3(-900 + random() * 300, -60 + random() * 200, -260 - random() * 500),
      to:
        i === 0
          ? STATION.clone().add(new Vector3(-90, -20, 60))
          : new Vector3(900, -40 + random() * 220, -200 - random() * 600),
      period: 70 + random() * 60,
      offset: random(),
    });
  }

  // Tiny lights along the hull and round the station.
  const lamps = new Batch(
    new BoxGeometry(1, 1, 1),
    behindPane(new MeshLambertMaterial({ color: "#20242c" })),
  );
  scene.add(lamps.build());

  const light = roomLight();
  const halo = new Color();
  const dummy = new Object3D();
  const toSun = new Vector3();
  const climate: Climate = { hour: 12, weather: "clear" };

  return {
    scene,
    climate,
    roomLight: light,
    rain: 0,
    update(seconds, dt, now) {
      // The hour is where we are on the orbit: noon has the sun behind us
      // and the planet in full day, midnight puts it ahead, beyond the limb.
      const angle = 0.84 + ((now.hour - 12) / 24) * Math.PI * 2;
      sunDirection.set(Math.sin(angle), 0.33, Math.cos(angle)).normalize();
      sunLight.position.copy(sunDirection).multiplyScalar(500);
      sunDisc.position.copy(sunDirection).multiplyScalar(3300);
      world.uniforms.uTime.value = seconds;
      planet.rotation.y = seconds * 0.004;

      ring.rotation.z = seconds * 0.12;
      let index = 0;
      // Is the sun in the sky, or hidden behind the planet?
      toSun.copy(PLANET).projectOnVector(sunDirection);
      const behindPlanet = PLANET.dot(sunDirection) > 0 && toSun.distanceTo(PLANET) < RADIUS;
      const sunlit = behindPlanet ? 0.04 : 1;
      sunLight.intensity = 4 * sunlit;
      halos.set(
        index++,
        sunDisc.position.x,
        sunDisc.position.y,
        sunDisc.position.z,
        900,
        halo.setRGB(1, 0.92, 0.78).multiplyScalar(2.2),
      );
      halos.set(
        index++,
        sunDisc.position.x,
        sunDisc.position.y,
        sunDisc.position.z,
        2600,
        halo.setRGB(1, 0.85, 0.7).multiplyScalar(0.12),
      );

      drift.forEach((rock, i) => {
        rock.x += rock.speed * dt;
        if (rock.x > 500) rock.x -= 1000;
        dummy.position.set(rock.x, rock.y, rock.z);
        dummy.rotation.set(
          rock.spin.x * seconds * 0.4,
          rock.spin.y * seconds * 0.4,
          rock.spin.z * seconds * 0.4,
        );
        dummy.scale.setScalar(rock.size);
        dummy.updateMatrix();
        rocks.setMatrixAt(i, dummy.matrix);
      });
      rocks.instanceMatrix.needsUpdate = true;

      for (const { craft, from, to, period, offset } of ships) {
        const along = (seconds / period + offset) % 1;
        craft.position.lerpVectors(from, to, along);
        craft.lookAt(to);
        craft.rotateY(-Math.PI / 2);
        halos.set(
          index++,
          craft.position.x,
          craft.position.y,
          craft.position.z,
          26,
          halo.setRGB(0.5, 0.85, 1).multiplyScalar(1.4),
        );
      }

      // Running lights: red on our boom, white and green on the station.
      const blink = Math.sin(seconds * 3) > 0.6 ? 2.5 : 0.05;
      halos.set(
        index++,
        beacon.x,
        beacon.y,
        beacon.z,
        0.7,
        halo.setRGB(blink, 0.1 * blink, 0.06 * blink),
      );
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + seconds * 0.12;
        dummy.position
          .set(Math.cos(a) * 69, Math.sin(a) * 69, 0)
          .applyEuler(station.rotation)
          .add(STATION);
        const on = i % 3 === 0 ? (Math.sin(seconds * 2 + i) > 0 ? 2 : 0.1) : 0.9;
        halos.set(
          index++,
          dummy.position.x,
          dummy.position.y,
          dummy.position.z,
          9,
          i % 2 === 0 ? halo.setRGB(on, on, on) : halo.setRGB(0.1 * on, on, 0.4 * on),
        );
      }
      halos.commit();

      // Sunlight comes in when the sun is on our side of the ship; the rest
      // of the time the room has only the blue of the planet.
      const facing = Math.max(0, -sunDirection.z);
      const dayside = 0.5 + 0.5 * sunDirection.dot(toSun.copy(PLANET).normalize().negate());
      light.sun.setRGB(1, 0.96, 0.9);
      light.sunStrength = 4.2 * facing * sunlit;
      light.glow.setRGB(0.4, 0.6, 1);
      light.glowStrength = 0.05 + 0.4 * dayside;
      light.sky.setRGB(0.35, 0.5, 0.9);
      light.ambientStrength = 0.03 + 0.12 * dayside;
    },
  };
}
