import * as T from './three.js'
import { W, H } from './field.js'

// A render target holds the fading trail history. Only the current segments
// are uploaded each step, never a new full-resolution Canvas bitmap.
export function createTrails(renderer, palette, small) {
  const count = small ? 18000 : 29000
  const scale = small ? 1.5 : 2
  const target = new T.WebGLRenderTarget(W * scale, H * scale, {
    depthBuffer: false, stencilBuffer: false, wrapS: T.RepeatWrapping,
  })
  const camera = new T.Camera()
  const scene = new T.Scene()
  const fade = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    depthTest: false, depthWrite: false, transparent: true,
    blending: T.CustomBlending, blendSrc: T.ZeroFactor, blendDst: T.OneMinusSrcAlphaFactor,
    uniforms: { amount: { value: 0.105 } },
    vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: 'uniform float amount; void main(){gl_FragColor=vec4(0.,0.,0.,amount);}',
  }))
  fade.frustumCulled = false
  fade.renderOrder = -1
  scene.add(fade)

  // A short quad with round caps per particle. Allow a second segment at the date line.
  const geometry = new T.InstancedBufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute([0,-1,0, 1,-1,0, 0,1,0, 1,1,0], 3))
  geometry.setIndex([0, 2, 1, 1, 2, 3])
  const buffer = new T.InstancedInterleavedBuffer(new Float32Array(count * 2 * 5), 5)
  buffer.setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('segment', new T.InterleavedBufferAttribute(buffer, 4, 0))
  geometry.setAttribute('speed', new T.InterleavedBufferAttribute(buffer, 1, 4))
  const material = new T.ShaderMaterial({
    uniforms: { palette: { value: palette }, scale: { value: scale }, opacity: { value: 1 } },
    transparent: true, depthTest: false, depthWrite: false,
    vertexShader: `
      attribute vec4 segment;
      attribute float speed;
      uniform float scale;
      uniform vec3 palette[6];
      varying vec3 tint;
      varying vec4 line;
      void main() {
        vec2 d = (segment.zw - segment.xy) * scale;
        float len = length(d);
        vec2 axis = len > 0.00001 ? d / len : vec2(1., 0.);
        float radius = (.36 + .27 * speed) * scale;
        float cap = radius + .55;
        vec2 uv = vec2(mix(-cap, len + cap, position.x), position.y * cap);
        vec2 p = segment.xy * scale + axis * uv.x + vec2(-axis.y, axis.x) * uv.y;
        gl_Position = vec4((p / (scale * vec2(1440.,720.)) * 2. - 1.) * vec2(1.,-1.), 0., 1.);
        line = vec4(uv, len, radius);
        float t = min(speed * 5., 4.9999);
        tint = mix(mix(palette[int(t)], palette[int(t)+1], fract(t)), vec3(1.), .20);
      }`,
    fragmentShader: `
      uniform float opacity;
      varying vec3 tint;
      varying vec4 line;
      void main() {
        float dist = length(vec2(line.x - clamp(line.x, 0., line.z), line.y));
        gl_FragColor = vec4(tint, clamp(line.w + .5 - dist, 0., 1.) * opacity);
      }`,
  })
  const strokes = new T.Mesh(geometry, material)
  strokes.frustumCulled = false
  scene.add(strokes)

  const xs = new Float32Array(count)
  const ys = new Float32Array(count)
  const life = new Float32Array(count)
  const vertices = buffer.array
  let field
  let cursor = 0

  function append(x, y, nx, ny, speed) {
    vertices[cursor++] = x
    vertices[cursor++] = y
    vertices[cursor++] = nx
    vertices[cursor++] = ny
    vertices[cursor++] = speed
  }

  function step(dt = 1) {
    const { pixels, wet, stepX, stepY } = field
    cursor = 0
    for (let k = 0; k < count; k++) {
      let x = xs[k], y = ys[k]
      if (life[k] <= 0) {
        const seed = wet[Math.floor(Math.random() * wet.length)]
        x = seed % W + Math.random()
        y = Math.floor(seed / W) + Math.random()
        life[k] = 15 + Math.random() * 55
      }
      const index = Math.floor(y) * W + Math.floor(x)
      const channel = pixels[index * 4]
      if (!channel) {
        life[k] = 0
        continue
      }
      const speed = (channel - 1) / 254
      const nx = x + dt * stepX[index]
      const ny = y + dt * stepY[index]
      append(x, y, nx, ny, speed)
      if (nx < 0) append(x + W, y, nx + W, ny, speed)
      if (nx >= W) append(x - W, y, nx - W, ny, speed)
      xs[k] = nx < 0 ? nx + W : nx >= W ? nx - W : nx
      ys[k] = ny
      life[k] = ny < 0 || ny >= H ? 0 : life[k] - dt
    }
    geometry.instanceCount = cursor / 5
    buffer.clearUpdateRanges()
    buffer.addUpdateRange(0, cursor)
    buffer.needsUpdate = true
    fade.material.uniforms.amount.value = 1 - Math.pow(.895, dt)
    material.uniforms.opacity.value = Math.min(1, .55 + .45 * dt)
    renderer.setRenderTarget(target)
    renderer.autoClear = false
    renderer.render(scene, camera)
    renderer.autoClear = true
    renderer.setRenderTarget(null)
  }

  function reset(next = field) {
    field = next
    life.fill(0)
    renderer.setRenderTarget(target)
    renderer.clear()
    renderer.setRenderTarget(null)
    for (let i = 0; i < 7; i++) step()
  }

  return { texture: target.texture, reset, step }
}
