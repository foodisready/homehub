/**
 * How the tai chi figure is drawn (movement-figure-3d.ts, movement-body.ts): as a pencil sketch on paper. Soft graphite
 * shading lit from the front, above and to the left, hatched where it turns away (crossed where darker still), and an
 * ink outline drawn round each part. Shared by the simple figure and the full body.
 */

/** `sketch(n, tone)`: the colour of a surface facing `n` (view space); `tone` 1 is paper white in full light. */
export const SKETCH_GLSL = `
uniform float uPx;
float hatch(vec2 p, vec2 dir, float gap, float width) {
  float d = abs(fract(dot(p, dir) / gap) - 0.5) * gap;
  return 1.0 - smoothstep(width * 0.5, width * 0.5 + 0.7, d);
}
vec3 sketch(vec3 n, float tone) {
  float lit = clamp((dot(n, normalize(vec3(-0.5, 0.55, 0.65))) + 0.3) / 1.3, 0.0, 1.0);
  float shade = lit * tone;
  vec2 p = gl_FragCoord.xy / uPx;
  p += vec2(sin(p.y * 0.31), sin(p.x * 0.27)) * 0.7;
  float ink = 0.0;
  if (shade < 0.66) ink = max(ink, 0.5 * hatch(p, vec2(0.7071, 0.7071), 4.0, 0.8) * smoothstep(0.66, 0.5, shade));
  if (shade < 0.4) ink = max(ink, 0.6 * hatch(p, vec2(0.7071, -0.7071), 4.0, 0.8) * smoothstep(0.4, 0.28, shade));
  if (shade < 0.2) ink = max(ink, 0.7 * hatch(p, vec2(1.0, 0.0), 3.5, 0.9));
  vec3 paper = vec3(0.985, 0.98, 0.968) * mix(0.42, 1.0, smoothstep(0.05, 0.85, shade));
  vec3 col = mix(paper, vec3(0.16, 0.16, 0.19), ink);
  return col * (1.0 - 0.18 * smoothstep(0.65, 0.98, 1.0 - abs(n.z)));
}`;

/** The simple figure's parts: one tone each. */
export const SKETCH_VERT = `
varying vec3 vN;
void main() {
  vN = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
export const SKETCH_FRAG = `
uniform float uTone;
varying vec3 vN;
${SKETCH_GLSL}
void main() { gl_FragColor = vec4(sketch(normalize(vN), uTone), 1.0); }`;

/** The ink outline: the part drawn again a little bigger, its back faces only, a fixed width on screen. */
const OUTLINE_PUSH = `
  vec4 clip = projectionMatrix * mvPosition;
  vec2 dir = (projectionMatrix * vec4(normalize(transformedNormal), 0.0)).xy;
  if (length(dir) > 0.0) clip.xy += normalize(dir) * uWidth * 2.0 / uSize * clip.w;
  gl_Position = clip;`;
export const OUTLINE_VERT = `
uniform float uWidth;
uniform vec2 uSize;
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vec3 transformedNormal = normalMatrix * normal;
  ${OUTLINE_PUSH}
}`;
export const OUTLINE_FRAG = `uniform float uInk; void main() { gl_FragColor = vec4(vec3(uInk), 1.0); }`;

/** The same outline for a body that bends with its skeleton. */
export const SKINNED_OUTLINE_VERT = `
#include <common>
#include <skinning_pars_vertex>
uniform float uWidth;
uniform vec2 uSize;
void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  vec3 transformedNormal = normalMatrix * objectNormal;
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  ${OUTLINE_PUSH}
}`;

/**
 * The body: shaded with its muscles (a normal map, read without tangents from how the surface turns on screen), and
 * shorts where it would wear them, found from where each point is when the body stands at rest.
 */
export const BODY_VERT = `
#include <common>
#include <skinning_pars_vertex>
varying vec3 vN;
varying vec2 vUv;
varying vec3 vRest;
varying vec3 vView;
void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  vN = normalize(normalMatrix * objectNormal);
  vUv = uv;
  vRest = position;
  vView = mvPosition.xyz;
  gl_Position = projectionMatrix * mvPosition;
}`;
export const BODY_FRAG = `
uniform sampler2D uNormalMap;
uniform vec2 uShorts;
uniform float uShortsTone;
varying vec3 vN;
varying vec2 vUv;
varying vec3 vRest;
varying vec3 vView;
${SKETCH_GLSL}
vec3 bumped(vec3 n, vec3 mapN) {
  vec3 q0 = dFdx(vView), q1 = dFdy(vView);
  vec2 st0 = dFdx(vUv), st1 = dFdy(vUv);
  vec3 q1perp = cross(q1, n), q0perp = cross(n, q0);
  vec3 T = q1perp * st0.x + q0perp * st1.x;
  vec3 B = q1perp * st0.y + q0perp * st1.y;
  float det = max(dot(T, T), dot(B, B));
  float s = det == 0.0 ? 0.0 : inversesqrt(det);
  return normalize(T * (mapN.x * s) + B * (mapN.y * s) + n * mapN.z);
}
void main() {
  vec3 n = normalize(vN);
  bool shorts = vRest.y > uShorts.x && vRest.y < uShorts.y && abs(vRest.x) < 0.3;
  if (!shorts) n = bumped(n, texture2D(uNormalMap, vUv).xyz * 2.0 - 1.0);
  gl_FragColor = vec4(sketch(n, shorts ? uShortsTone : 1.0), 1.0);
}`;
