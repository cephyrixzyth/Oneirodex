import * as THREE from 'three'
import type { Marquee, Picture } from '../api/arcade'

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`

const PICTURE_NUMBER: Record<Picture, number> = {
  clean: 0,
  tube: 1,
  mask: 2,
  lcd: 3,
  worn: 4,
  projector: 5,
}
const MARQUEE_NUMBER: Record<Marquee, number> = { tube: 0, bulbs: 1, neon: 2, tired: 3, off: 4 }

/**
 * A screen with its picture style. `fit` shrinks the picture inside the glass,
 * `lines` is how many lines the picture has. Lines and dots fade out with
 * distance, before they would shimmer.
 */
export function screenMaterial(map: THREE.Texture | null) {
  return new THREE.ShaderMaterial({
    toneMapped: false,
    uniforms: {
      map: { value: map },
      fit: { value: new THREE.Vector2(1, 1) },
      lines: { value: 240 },
      style: { value: 0 },
      time: { value: 0 },
    },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform vec2 fit;
      uniform float lines, style, time;
      varying vec2 vUv;
      float noise(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        vec2 p = (vUv - 0.5) / fit;
        bool tube = style > 0.5 && style < 2.5 || abs(style - 4.0) < 0.5;
        if (tube) p *= 1.0 + 0.05 * dot(p, p);
        vec2 uv = p + 0.5;
        vec2 away = abs(p);
        if (max(away.x, away.y) > 0.5) {
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          return;
        }
        vec3 color;
        if (abs(style - 4.0) < 0.5) {
          // Worn: the three colours no longer meet, and the picture is tired.
          color = vec3(texture2D(map, uv + vec2(0.0035, 0.0)).r, texture2D(map, uv).g,
                       texture2D(map, uv - vec2(0.0035, 0.001)).b);
          color = mix(vec3(dot(color, vec3(0.3, 0.6, 0.1))), color, 0.72) * vec3(1.0, 0.93, 0.8);
          color += (noise(uv * 400.0 + time) - 0.5) * 0.03;
        } else if (style > 4.5) {
          // A projector: soft, and black is only grey.
          color = vec3(0.0);
          for (int i = -1; i <= 1; i++)
            for (int j = -1; j <= 1; j++)
              color += texture2D(map, uv + vec2(float(i), float(j)) * 0.0028).rgb / 9.0;
          color = color * 0.9 + vec3(0.02, 0.021, 0.026);
          color *= 1.15 - 0.7 * dot(p, p);
        } else color = texture2D(map, uv).rgb;
        if (tube) {
          float row = uv.y * lines;
          float near = 1.0 - smoothstep(0.25, 0.6, fwidth(row));
          color *= 1.0 - 0.34 * near * (0.5 + 0.5 * cos(row * 6.28318));
          color *= 1.12 - 0.6 * dot(p, p);
        }
        if (abs(style - 2.0) < 0.5) {
          float column = uv.x * lines * 1.333;
          float near = 1.0 - smoothstep(0.2, 0.5, fwidth(column));
          float third = fract(column) * 3.0;
          vec3 mask = third < 1.0 ? vec3(1.3, 0.75, 0.75) : third < 2.0 ? vec3(0.75, 1.3, 0.75)
                                                                    : vec3(0.75, 0.75, 1.3);
          color *= mix(vec3(1.0), mask, near);
        }
        if (abs(style - 3.0) < 0.5) {
          vec2 cell = uv * vec2(lines * 1.1, lines);
          vec2 near = 1.0 - smoothstep(0.2, 0.5, fwidth(cell));
          vec2 edge = smoothstep(0.0, 0.16, fract(cell));
          color *= mix(1.0, 0.72 + 0.28 * edge.x * edge.y, min(near.x, near.y));
          color = mix(color, color * vec3(0.94, 1.0, 0.92) + 0.012, 0.8);
        }
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  })
}
export type ScreenMaterial = ReturnType<typeof screenMaterial>

export function setPicture(material: THREE.ShaderMaterial, picture: Picture) {
  material.uniforms.style.value = PICTURE_NUMBER[picture]
}

/** The lit sign on top: how its lamps burn is worked out from the time. */
export function marqueeMaterial(map: THREE.Texture, seed: number) {
  return new THREE.ShaderMaterial({
    toneMapped: false,
    uniforms: {
      map: { value: map },
      look: { value: 0 },
      time: { value: 0 },
      seed: { value: (seed % 1000) / 1000 },
    },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform float look, time, seed;
      varying vec2 vUv;
      float noise(float n) { return fract(sin(n * 91.345 + seed * 47.0) * 43758.5453); }
      void main() {
        vec3 color = texture2D(map, vUv).rgb;
        float light = 1.0;
        if (look < 0.5) {
          // One long tube behind the glass: brightest along the middle.
          light = 0.78 + 0.5 * exp(-pow((vUv.y - 0.5) * 3.2, 2.0));
        } else if (look < 1.5) {
          // Small bulbs along the edge that take turns.
          vec2 grid = vec2(22.0, 6.0);
          vec2 cell = floor(vUv * grid);
          vec2 inside = fract(vUv * grid) - 0.5;
          bool edge = cell.x < 0.5 || cell.x > grid.x - 1.5 || cell.y < 0.5 || cell.y > grid.y - 1.5;
          light = 0.85;
          if (edge) {
            float turn = step(0.5, fract((cell.x + cell.y) / 3.0 - floor(time * 3.0) / 3.0 + 0.01));
            float bulb = smoothstep(0.42, 0.2, length(inside * vec2(1.0, 0.8)));
            color = mix(color * 0.5, vec3(1.0, 0.86, 0.5) * mix(0.45, 1.7, turn), bulb);
          }
        } else if (look < 2.5) {
          // Neon: the bright parts burn, the rest is nearly dark.
          float strength = max(color.r, max(color.g, color.b));
          color = color * mix(0.25, 1.9, smoothstep(0.45, 0.95, strength));
          light = 0.94 + 0.06 * sin(time * 2.4 + seed * 6.28);
        } else if (look < 3.5) {
          // A tube that is about to give up.
          float beat = noise(floor(time * 2.5));
          light = beat < 0.22 ? 0.28 : 0.8;
          light *= 0.75 + 0.4 * smoothstep(0.0, 0.5, vUv.x);
        } else light = 0.05;
        gl_FragColor = vec4(color * light, 1.0);
        #include <colorspace_fragment>
      }`,
  })
}
export function setMarquee(material: THREE.ShaderMaterial, look: Marquee) {
  material.uniforms.look.value = MARQUEE_NUMBER[look]
}
