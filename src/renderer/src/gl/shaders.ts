// Every program draws one textured quad covering a media's on-screen rect (device pixels,
// origin top-left). Cells are isolated with the scissor test, so zoomed media that spills
// past its cell is clipped there.

export const VERT = /* glsl */ `#version 300 es
in vec2 a_pos;
uniform vec4 u_rect;   // x, y, w, h in device pixels, origin top-left
uniform vec2 u_canvas; // canvas size in device pixels
out vec2 v_img; // image coordinates of the reference frame, 0–1, origin top-left
void main() {
  vec2 p = u_rect.xy + a_pos * u_rect.zw;
  gl_Position = vec4(p.x / u_canvas.x * 2.0 - 1.0, 1.0 - p.y / u_canvas.y * 2.0, 0.0, 1.0);
  v_img = a_pos;
}
`


// Shared by every fragment shader: how a texel is presented (transparency background and
// channel isolation). Textures are uploaded with straight (non-premultiplied) alpha.
const PRESENT = /* glsl */ `
in vec2 v_img;
// Per texture: reference-frame image coords → this texture's image coords (identity unless aligned).
uniform mat3 u_uvm0;
uniform mat3 u_uvm1;
// Per texture: region with picture content (x0, y0, x1, y1); outside it there is no data.
uniform vec4 u_clip0;
uniform vec4 u_clip1;

vec2 mapUV(mat3 m) { return (m * vec3(v_img, 1.0)).xy; }
bool insideUV(vec2 t, vec4 c) { return all(greaterThanEqual(t, c.xy)) && all(lessThanEqual(t, c.zw)); }
// Textures are uploaded with UNPACK_FLIP_Y, so the image's top row lives at v = 1.
vec4 fetch(sampler2D s, vec2 t, vec4 c) { return insideUV(t, c) ? texture(s, vec2(t.x, 1.0 - t.y)) : vec4(0.0); }

uniform int u_channel;    // 0 RGB, 1 R, 2 G, 3 B, 4 alpha, 5 luma
uniform int u_bg;         // 0 checkerboard, 1 black, 2 white
uniform float u_checker;  // checker square size in device pixels

vec3 background() {
  if (u_bg == 1) return vec3(0.0);
  if (u_bg == 2) return vec3(1.0);
  vec2 c = floor(gl_FragCoord.xy / u_checker);
  return mix(vec3(0.20), vec3(0.30), mod(c.x + c.y, 2.0));
}

vec3 composite(vec4 c) { return mix(background(), c.rgb, c.a); }

float channelValue(vec4 c) {
  if (u_channel == 4) return c.a;
  vec3 rgb = composite(c);
  if (u_channel == 1) return rgb.r;
  if (u_channel == 2) return rgb.g;
  if (u_channel == 3) return rgb.b;
  return dot(rgb, vec3(0.2126, 0.7152, 0.0722));
}

vec3 present(vec4 c) {
  return u_channel == 0 ? composite(c) : vec3(channelValue(c));
}
`

export const FRAG_SINGLE = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D u_tex0;
out vec4 o;
${PRESENT}
void main() { o = vec4(present(fetch(u_tex0, mapUV(u_uvm0), u_clip0)), 1.0); }
`

export const FRAG_SLIDER = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D u_tex0; // left
uniform sampler2D u_tex1; // right
uniform float u_split;    // device-pixel x of the divider
out vec4 o;
${PRESENT}
void main() {
  vec4 c = gl_FragCoord.x < u_split ? fetch(u_tex0, mapUV(u_uvm0), u_clip0) : fetch(u_tex1, mapUV(u_uvm1), u_clip1);
  o = vec4(present(c), 1.0);
}
`

// Colour maths mirrors core/color.ts (unit-tested against CIEDE2000 reference data).
export const FRAG_DIFF = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D u_tex0; // reference
uniform sampler2D u_tex1; // target
uniform int u_metric;     // 0 = perceptual (CIEDE2000), 1 = absolute RGB
uniform float u_amp;
uniform float u_threshold;
uniform float u_opacity;
out vec4 o;
${PRESENT}

const float PI = 3.14159265358979;
const float TWO_PI = 6.28318530717959;
const float POW25_7 = 6103515625.0;

vec3 srgbToLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}

vec3 labF(vec3 t) {
  return mix(7.787 * t + 16.0 / 116.0, pow(max(t, vec3(0.0)), vec3(1.0 / 3.0)), step(vec3(0.008856), t));
}

vec3 srgbToLab(vec3 rgb) {
  vec3 l = srgbToLinear(rgb);
  // column-major: columns are the R, G, B contributions to X, Y, Z
  mat3 m = mat3(0.4124564, 0.2126729, 0.0193339,
                0.3575761, 0.7151522, 0.1191920,
                0.1804375, 0.0721750, 0.9503041);
  vec3 xyz = (m * l) / vec3(0.95047, 1.0, 1.08883);
  vec3 f = labF(xyz);
  return vec3(116.0 * f.y - 16.0, 500.0 * (f.x - f.y), 200.0 * (f.y - f.z));
}

float hueAngle(float b, float ap) {
  if (b == 0.0 && ap == 0.0) return 0.0;
  float h = atan(b, ap);
  return h < 0.0 ? h + TWO_PI : h;
}

float deltaE2000(vec3 lab1, vec3 lab2) {
  float C1 = length(lab1.yz);
  float C2 = length(lab2.yz);
  float Cb7 = pow((C1 + C2) * 0.5, 7.0);
  float G = 0.5 * (1.0 - sqrt(Cb7 / (Cb7 + POW25_7)));
  float a1p = (1.0 + G) * lab1.y;
  float a2p = (1.0 + G) * lab2.y;
  float C1p = length(vec2(a1p, lab1.z));
  float C2p = length(vec2(a2p, lab2.z));
  float h1p = hueAngle(lab1.z, a1p);
  float h2p = hueAngle(lab2.z, a2p);

  float dLp = lab2.x - lab1.x;
  float dCp = C2p - C1p;
  float dhp = 0.0;
  if (C1p * C2p != 0.0) {
    dhp = h2p - h1p;
    if (dhp > PI) dhp -= TWO_PI;
    else if (dhp < -PI) dhp += TWO_PI;
  }
  float dHp = 2.0 * sqrt(C1p * C2p) * sin(dhp * 0.5);

  float Lbp = (lab1.x + lab2.x) * 0.5;
  float Cbp = (C1p + C2p) * 0.5;
  float hbp;
  if (C1p * C2p == 0.0) hbp = h1p + h2p;
  else if (abs(h1p - h2p) <= PI) hbp = (h1p + h2p) * 0.5;
  else if (h1p + h2p < TWO_PI) hbp = (h1p + h2p + TWO_PI) * 0.5;
  else hbp = (h1p + h2p - TWO_PI) * 0.5;

  float T = 1.0 - 0.17 * cos(hbp - radians(30.0)) + 0.24 * cos(2.0 * hbp)
          + 0.32 * cos(3.0 * hbp + radians(6.0)) - 0.20 * cos(4.0 * hbp - radians(63.0));
  float dTheta = radians(30.0) * exp(-pow((degrees(hbp) - 275.0) / 25.0, 2.0));
  float Cbp7 = pow(Cbp, 7.0);
  float Rc = 2.0 * sqrt(Cbp7 / (Cbp7 + POW25_7));
  float Lb50 = (Lbp - 50.0) * (Lbp - 50.0);
  float Sl = 1.0 + 0.015 * Lb50 / sqrt(20.0 + Lb50);
  float Sc = 1.0 + 0.045 * Cbp;
  float Sh = 1.0 + 0.015 * Cbp * T;
  float Rt = -sin(2.0 * dTheta) * Rc;
  float l = dLp / Sl;
  float c = dCp / Sc;
  float h = dHp / Sh;
  return sqrt(max(0.0, l * l + c * c + h * h + Rt * c * h));
}

// Turbo colormap, polynomial approximation (Google, Apache-2.0).
vec3 turbo(float x) {
  const vec4 kR4 = vec4(0.13572138, 4.61539260, -42.66032258, 132.13108234);
  const vec4 kG4 = vec4(0.09140261, 2.19418839, 4.84296658, -14.18503333);
  const vec4 kB4 = vec4(0.10667330, 12.64194608, -60.58204836, 110.36276771);
  const vec2 kR2 = vec2(-152.94239396, 59.28637943);
  const vec2 kG2 = vec2(4.27729857, 2.82956604);
  const vec2 kB2 = vec2(-89.90310912, 27.34824973);
  x = clamp(x, 0.0, 1.0);
  vec4 v4 = vec4(1.0, x, x * x, x * x * x);
  vec2 v2 = v4.zw * v4.z;
  return clamp(vec3(dot(v4, kR4) + dot(v2, kR2), dot(v4, kG4) + dot(v2, kG2), dot(v4, kB4) + dot(v2, kB2)), 0.0, 1.0);
}

void main() {
  vec2 ua = mapUV(u_uvm0);
  vec2 ub = mapUV(u_uvm1);
  if (!insideUV(ua, u_clip0) || !insideUV(ub, u_clip1)) {
    // No data on one side (aligned crops don't cover the whole frame): hatch instead of a fake diff.
    float stripe = step(6.0, mod(gl_FragCoord.x + gl_FragCoord.y, 12.0));
    o = vec4(vec3(0.11 + 0.05 * stripe), 1.0);
    return;
  }
  vec4 ta = fetch(u_tex0, ua, u_clip0);
  vec4 tb = fetch(u_tex1, ub, u_clip1);
  vec3 a = composite(ta);
  vec3 b = composite(tb);
  float d;
  if (u_channel != 0) {
    // A single channel is selected: compare just that channel.
    d = abs(channelValue(ta) - channelValue(tb));
  } else if (u_metric == 0) {
    d = deltaE2000(srgbToLab(a), srgbToLab(b)) / 100.0;
  } else {
    vec3 diff = abs(a - b);
    d = max(diff.r, max(diff.g, diff.b));
  }
  float v = clamp(d * u_amp, 0.0, 1.0);
  float luma = dot(b, vec3(0.2126, 0.7152, 0.0722));
  vec3 base = vec3(luma * 0.35);
  float show = step(u_threshold, v) * u_opacity;
  o = vec4(mix(base, turbo(v), show), 1.0);
}
`
