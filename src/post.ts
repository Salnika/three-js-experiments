import { Camera, Mesh, PlaneGeometry, ShaderMaterial } from "three";
import type { Texture, WebGLRenderer } from "three";

const VERTEX = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D tFrame; // linear light
  uniform float uExposure;
  uniform float uVignette;

  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  }

  void main() {
    vec3 col = texture2D(tFrame, vUv).rgb;

    vec2 fromCentre = (vUv - 0.5) * vec2(1.1, 1.0);
    col *= 1.0 - uVignette * smoothstep(0.35, 0.95, length(fromCentre) * 1.35);

    // Soft shoulder so the lamp blooms to white instead of clipping.
    col = 1.0 - exp(-max(col, 0.0) * uExposure);
    col += (hash(gl_FragCoord.xy) - 0.5) * 0.012;

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

export interface Post {
  readonly uniforms: ShaderMaterial["uniforms"];
  /** Grades `frame` and draws it to the screen. */
  render(renderer: WebGLRenderer, frame: Texture): void;
}

/** Final pass: vignette, exposure curve, grain and display encoding. */
export function createPost(): Post {
  const camera = new Camera();
  const material = new ShaderMaterial({
    uniforms: {
      tFrame: { value: null as Texture | null },
      uExposure: { value: 1.35 },
      uVignette: { value: 0.45 },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;

  return {
    uniforms: material.uniforms,
    render(renderer, frame) {
      material.uniforms.tFrame.value = frame;
      renderer.setRenderTarget(null);
      renderer.render(quad, camera);
    },
  };
}
