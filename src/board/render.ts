/** Takes one still picture of a small model with WebGL. */
import { dice, type Model } from './boards'
import { STRIDE } from './shapes'

const VERTEX = `#version 300 es
layout(location=0) in vec3 place; layout(location=1) in vec3 facing; layout(location=2) in vec3 tint; layout(location=3) in float gloss;
uniform mat4 view; uniform mat3 turn; uniform vec3 middle; uniform int job; uniform vec3 sun; uniform float top; uniform vec4 ground;
out vec3 at; out vec3 dir; out vec3 color; out float shine; out vec3 seen;
void main() {
  vec3 p = place;
  if (job == 1) { p.xy -= sun.xy / max(sun.z, .25) * max(p.z - top, 0.); p.z = top + .03; }
  if (job == 2) p = vec3(ground.xy + place.xy * ground.zw, middle.z);
  at = p; dir = turn * facing; color = tint; shine = gloss; seen = turn * (p - middle);
  gl_Position = view * vec4(p, 1.);
}`
const FRAGMENT = `#version 300 es
precision highp float; precision highp int;
in vec3 at; in vec3 dir; in vec3 color; in float shine; in vec3 seen;
uniform int job; uniform vec3 eye; uniform vec2 size; uniform float radius; uniform sampler2D ink; uniform float blur;
out vec4 paint;
float beyond(vec2 p, vec2 half_, float r) { vec2 q = abs(p) - half_ + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
void main() {
  if (job == 1) { if (beyond(at.xy - size * .5, size * .5, radius) > 0.) discard; paint = vec4(0., 0., 0., .34); return; }
  if (job == 2) { float d = beyond(at.xy - size * .5, size * .5, radius); paint = vec4(0., 0., 0., .3 * (1. - smoothstep(-blur * .6, blur, d))); return; }
  if (job == 3) { vec4 t = texture(ink, at.xy / size); paint = t; return; }
  // Faded, like painted steel: a little of the real colour, the rest a cool grey, and little gloss.
  float grey = dot(color, vec3(.3, .59, .11));
  vec3 paintwork = mix(vec3(.96, 1., 1.03) * (.13 + grey * .62), color, .16);
  float gloss = shine * .5;
  vec3 n = normalize(dir), v = normalize(eye - seen), key = normalize(vec3(-.42, .8, .5)), fill = normalize(vec3(.8, .25, .45));
  float sky = n.y * .5 + .5;
  vec3 light = mix(vec3(.33, .34, .38), vec3(.66, .68, .72), sky) + vec3(1., .97, .92) * max(dot(n, key), 0.) * .62 + vec3(.6, .75, 1.) * max(dot(n, fill), 0.) * .16;
  vec3 c = paintwork * light;
  vec3 r = reflect(-v, n);
  float room = mix(.42, 1.2, smoothstep(-.35, .85, r.y)) + .22 * smoothstep(.55, .75, r.y) * smoothstep(1., .85, r.y);
  c = mix(c, paintwork * room, gloss * gloss * .75);
  c += pow(max(dot(n, normalize(key + v)), 0.), mix(10., 70., gloss)) * gloss * .5;
  c += pow(1. - max(dot(n, v), 0.), 4.) * .1;
  paint = vec4(c, 1.);
}`

type Matrix = number[] // by columns
function times(a: Matrix, b: Matrix): Matrix {
  const out = Array<number>(16).fill(0)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!
  return out
}

/** Names, lines and rings printed on the board. */
function drawInk({ board, width, depth }: Model): HTMLCanvasElement | null {
  if (!board) return null
  const scale = 14
  const canvas = document.createElement('canvas')
  ;[canvas.width, canvas.height] = [Math.round(width * scale), Math.round(depth * scale)]
  const g = canvas.getContext('2d')!
  g.scale(scale, -scale)
  g.translate(0, -depth)
  const next = dice(width * 31 + board.prints.length)
  // Copper lines under the paint, in runs that turn by 45 degrees.
  g.lineCap = g.lineJoin = 'round'
  g.strokeStyle = 'rgba(225,235,240,.12)'
  g.lineWidth = 0.22
  for (let run = 0; run < 26; run++) {
    let [x, y] = [3 + next() * (width - 6), 3 + next() * (depth - 6)]
    const wires = 1 + Math.floor(next() * 4), turns = Array.from({ length: 4 }, () => [Math.floor(next() * 8) * 45, 2 + next() * 9] as const)
    for (let w = 0; w < wires; w++) {
      g.beginPath()
      let [px, py] = [x + w * 0.55, y + w * 0.55]
      g.moveTo(px, py)
      for (const [angle, far] of turns) {
        px += Math.cos((angle * Math.PI) / 180) * far
        py += Math.sin((angle * Math.PI) / 180) * far
        g.lineTo(px, py)
      }
      g.stroke()
    }
  }
  g.fillStyle = 'rgba(200,205,205,.3)'
  for (let i = 0; i < width * 1.6; i++) {
    g.beginPath()
    g.arc(2 + next() * (width - 4), 2 + next() * (depth - 4), 0.2, 0, 7)
    g.fill()
  }
  g.fillStyle = 'rgba(235,240,243,.75)'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  for (const { text, x, y, size, up } of board.prints) {
    g.save()
    g.translate(x, y)
    if (up) g.rotate(Math.PI / 2)
    g.scale(1, -1)
    g.font = `600 ${size}px -apple-system, "Segoe UI", "Helvetica Neue", Arial, sans-serif`
    g.fillText(text, 0, 0)
    g.restore()
  }
  return canvas
}

/** How far away to stand, and how much to look up or down, so that the whole model shows. */
export function fit({ width: w, depth: d, height: h }: Pick<Model, 'width' | 'depth' | 'height'>, turn: number[], middle: number[], tan: number, shape: number) {
  const seen = (x: number, y: number, z: number) => [0, 1, 2].map((r) => turn[r]! * (x - middle[0]!) + turn[3 + r]! * (y - middle[1]!) + turn[6 + r]! * (z - middle[2]!)) as [number, number, number]
  const reach = Math.hypot(w, d) / 2
  const corners = [-1, h].flatMap((z) => [seen(0, 0, z), seen(w, 0, z), seen(w, d, z), seen(0, d, z)])
  const span = (away: number) => {
    const high = corners.map(([, y, z]) => y / (away - z))
    return { low: Math.min(...high), top: Math.max(...high), side: Math.max(...corners.map(([x, , z]) => Math.abs(x) / (away - z))) }
  }
  let [close, away] = [Math.max(...corners.map((p) => p[2])) + reach * 0.05, reach * 60]
  for (let i = 0; i < 26; i++) {
    const half = (close + away) / 2
    const s = span(half)
    if (s.side <= tan * shape && (s.top - s.low) / 2 <= tan) away = half
    else close = half
  }
  const { low, top } = span(away)
  return { away, lift: (low + top) / 2 }
}

/** Model to room, by columns: z goes up and y to the back. Then turned around the upright line, then tipped to the viewer. */
export function turned(yaw = 0.52, pitch = 0.7) {
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)]
  return [cy, -sy * sp, sy * cp, sy, cy * sp, -cy * cp, 0, cp, sp]
}
/** Gives the address of the picture, or null when this Mac cannot draw it. Sizes are in dots. */
export function takePicture(model: Model, wide: number, high: number): string | null {
  const canvas = document.createElement('canvas')
  ;[canvas.width, canvas.height] = [wide, high]
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, stencil: true, premultipliedAlpha: true })
  if (!gl) return null
  const program = gl.createProgram()
  for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, text)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error(gl.getShaderInfoLog(shader))
      return null
    }
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error(gl.getProgramInfoLog(program))
    return null
  }
  gl.useProgram(program)
  const spot = (name: string) => gl.getUniformLocation(program, name)

  /** Puts corners on the graphics chip, laid out as in Shapes. */
  const load = (data: number[]) => {
    const list = gl.createVertexArray()
    gl.bindVertexArray(list)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW)
    ;[3, 3, 3, 1].reduce((from, n, i) => {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE * 4, from * 4)
      return from + n
    }, 0)
    return list
  }
  const { width: w, depth: d, height: h, shapes, board, boardEnd } = model
  const top = board?.top ?? 0
  const corner = (x: number, y: number, z: number) => [x, y, z, 0, 0, 1, 0, 0, 0, 0]
  const flat = (x0: number, y0: number, x1: number, y1: number, z: number) => [[x0, y0], [x1, y0], [x1, y1], [x0, y0], [x1, y1], [x0, y1]].flatMap(([x, y]) => corner(x!, y!, z))
  const body = load(shapes.data)
  const paper = load(flat(0, 0, w, d, top + 0.015))
  const ground = load(flat(-0.5, -0.5, 0.5, 0.5, 0))
  const big = Math.max(w, d)

  const ink = drawInk(model)
  if (ink) {
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ink)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE)
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic')
    if (sharp) gl.texParameteri(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8)
  }
  gl.uniform2f(spot('size'), w, d)
  gl.uniform1f(spot('radius'), board?.radius ?? big * 0.02)
  gl.uniform1f(spot('top'), top)
  gl.uniform1f(spot('blur'), big * 0.08)
  gl.uniform4f(spot('ground'), w / 2, d / 2 - d * 0.02, w * 1.7, d * 1.9)
  gl.enable(gl.DEPTH_TEST)
  const VIEW = (24 * Math.PI) / 180

  const reach = Math.hypot(w, d) / 2
  const tan = Math.tan(VIEW / 2), shape = wide / high
  const turn = turned()
  const middle = [w / 2, d / 2, board ? 1 : h / 2]
  const { away, lift } = fit(model, turn, middle, tan * 0.84, shape)
  const moved = [0, 1, 2].map((r) => -(turn[r]! * middle[0]! + turn[3 + r]! * middle[1]! + turn[6 + r]! * middle[2]!))
  const place = [turn[0]!, turn[1]!, turn[2]!, 0, turn[3]!, turn[4]!, turn[5]!, 0, turn[6]!, turn[7]!, turn[8]!, 0, moved[0]!, moved[1]!, moved[2]! - away, 1]
  const [near, far] = [Math.max(away - reach * 2, away * 0.05), away + reach * 2.5]
  const lens = [1 / (tan * shape), 0, 0, 0, 0, 1 / tan, 0, 0, 0, lift / tan, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]
  const job = spot('job')
  gl.uniformMatrix4fv(spot('view'), false, times(lens, place))
  gl.uniformMatrix3fv(spot('turn'), false, turn)
  gl.uniform3f(spot('eye'), 0, 0, away)
  // The sun as the board sees it.
  const key = [-0.42, 0.8, 0.5]
  gl.uniform3f(spot('sun'), ...([0, 1, 2].map((c) => key[0]! * turn[c * 3]! + key[1]! * turn[c * 3 + 1]! + key[2]! * turn[c * 3 + 2]!) as [number, number, number]))

  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  gl.depthMask(false)
  gl.uniform1i(job, 2)
  gl.uniform3f(spot('middle'), middle[0]!, middle[1]!, board ? -4 : -0.5)
  gl.bindVertexArray(ground)
  gl.drawArrays(gl.TRIANGLES, 0, 6)
  gl.uniform3f(spot('middle'), middle[0]!, middle[1]!, middle[2]!)

  gl.depthMask(true)
  gl.disable(gl.BLEND)
  gl.uniform1i(job, 0)
  gl.bindVertexArray(body)
  gl.drawArrays(gl.TRIANGLES, 0, shapes.count)

  gl.enable(gl.BLEND)
  gl.depthMask(false)
  if (board) {
    gl.uniform1i(job, 3)
    gl.bindVertexArray(paper)
    gl.drawArrays(gl.TRIANGLES, 0, 6)
    // Each spot gets shade once, however many parts throw it.
    gl.enable(gl.STENCIL_TEST)
    gl.stencilFunc(gl.EQUAL, 0, 1)
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR)
    gl.uniform1i(job, 1)
    gl.bindVertexArray(body)
    gl.drawArrays(gl.TRIANGLES, boardEnd, shapes.count - boardEnd)
    gl.disable(gl.STENCIL_TEST)
  }

  const picture = canvas.toDataURL()
  gl.getExtension('WEBGL_lose_context')?.loseContext() // so it holds nothing on the graphics chip
  // WebKit keeps the memory of a canvas until it cleans up, which may take long. One without dots needs none.
  for (const done of [canvas, ink]) if (done) done.width = done.height = 0
  return picture
}
