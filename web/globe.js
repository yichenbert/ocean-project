import * as T from './three.js'
import { W, H, layers } from './field.js'
import { RAD } from './geo.js'
import { paths } from './routes.js'
import { createTrails } from './trails.js'

const palettes = Object.fromEntries(Object.entries(layers).map(([id, layer]) =>
  [id, layer.colors.map(h => new T.Color().setHex(parseInt(h, 16), T.LinearSRGBColorSpace))]))

function highlightTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const brush = canvas.getContext('2d')
  const texture = new T.CanvasTexture(canvas)
  texture.wrapS = T.RepeatWrapping
  function draw(name) {
    brush.fillStyle = 'black'
    brush.fillRect(0, 0, W, H)
    brush.lineJoin = brush.lineCap = 'round'
    brush.beginPath()
    for (const offset of [-W, 0, W]) {
      paths[name].forEach(([lon, lat], i) => {
        const x = (lon + 180) * W / 360 + offset, y = (90 - lat) * H / 180
        if (i) brush.lineTo(x, y)
        else brush.moveTo(x, y)
      })
    }
    const width = ['黑潮', '墨西哥湾流', '厄加勒斯暖流', '东澳大利亚暖流'].includes(name) ? 22 : 34
    // Red channel sets brightness, green channel draws the boundary.
    for (const [size, color] of [[width + 10, '#440000'], [width + 2.5, '#aaff00'], [width, '#ff0000']]) {
      brush.lineWidth = size
      brush.strokeStyle = color
      brush.stroke()
    }
    texture.needsUpdate = true
  }
  return { texture, draw }
}

const vertexShader = `
  varying vec2 tex;
  varying vec3 n;
  void main() {
    tex = uv;
    n = normalMatrix * normal;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }`

const surfaceShader = `
  varying vec2 tex;
  varying vec3 n;
  uniform sampler2D land, field, ink, band;
  uniform bool focused, lines;
  uniform int layer;
  uniform vec3 palette[6];
  void main() {
    vec3 l = texture2D(land, tex).rgb;
    vec3 raw = texture2D(field, tex).rgb;
    float channel = raw[layer];
    float value = clamp((channel * 255. - 1.) / 254., 0., .99999);
    float t = value * 5.;
    vec3 c = mix(palette[int(t)], palette[int(t)+1], fract(t));
    bool flow = layer == 0;
    vec4 p = texture2D(ink, tex);
    // Render target stores alpha-weighted color. Suppress any 8-bit fade residue.
    vec3 trace = max(p.rgb - .016, 0.);
    vec3 ocean = flow ? vec3(.012,.059,.14) + c * (.29 + .45 * value) : c * .88;
    ocean += flow ? trace * 1.23 : vec3(max(p.a - .016, 0.) * .42);
    ocean = mix(vec3(.02,.075,.14), ocean, smoothstep(.0,.0039,channel));
    if (focused) {
      vec2 mark = texture2D(band, tex).rg;
      ocean *= mix(flow ? .47 : .61, flow ? 1.28 : 1., mark.r);
      ocean = mix(ocean, vec3(.6,1.,1.), mark.g * .92);
    }
    vec3 rock = vec3(.173,.247,.324) + (l.g - .81) * .74;
    vec3 col = mix(ocean, rock, l.r);
    float edge = abs(l.r - texture2D(land,tex+vec2(.00045,.0008)).r);
    col += edge * vec3(.18,.3,.33);
    if (lines) {
      vec2 coord = tex * vec2(24.,12.);
      vec2 g = abs(fract(coord-.5)-.5) / max(fwidth(coord),vec2(.0001));
      col += vec3(.07,.11,.14) * (1. - smoothstep(.0,.8,min(g.x,g.y)));
    }
    float rim = 1. - max(0.,normalize(n).z);
    col *= 1. - .34 * rim;
    col += vec3(.035,.335,.57) * pow(rim,4.) + vec3(.4,.76,.88) * pow(rim,25.);
    gl_FragColor = vec4(col,1.);
  }`

export function createGlobe(canvas, context, image, initial, small) {
  const renderer = new T.WebGLRenderer({ canvas, context, alpha: true, antialias: true })
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, .01, 20)
  camera.position.z = 5
  const band = highlightTexture()
  const trails = createTrails(renderer, palettes.flow, small)
  const land = new T.Texture(image)
  land.wrapS = T.RepeatWrapping
  land.needsUpdate = true
  const field = new T.DataTexture(initial.pixels, W, H)
  field.flipY = true
  field.magFilter = field.minFilter = T.LinearFilter
  field.wrapS = T.RepeatWrapping
  const uniforms = {
    land: { value: land }, field: { value: field }, band: { value: band.texture },
    ink: { value: trails.texture }, palette: { value: palettes.flow }, layer: { value: 0 },
    focused: { value: false }, lines: { value: true },
  }
  const globe = new T.Mesh(new T.SphereGeometry(1, 192, 128),
    new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader: surfaceShader }))
  scene.add(globe)
  const halo = new T.Mesh(new T.PlaneGeometry(2.6, 2.6), new T.ShaderMaterial({
    transparent: true, vertexShader, fragmentShader: `
      varying vec2 tex;
      void main() {
        float d = max(0.,length(tex-.5)*2.6-1.);
        gl_FragColor = vec4(.06,.52,1.,.4*exp(-d*52.)+.14*exp(-d*12.));
      }`,
  }))
  halo.position.z = -1.2
  scene.add(halo)

  function setField(next) {
    field.image.data = next.pixels
    field.needsUpdate = true
    trails.reset(next)
  }

  let width = 0, height = 0
  function render(view) {
    if (width !== view.width || height !== view.height) {
      width = view.width
      height = view.height
      renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1, Math.sqrt(4200000 / (width * height))))
      renderer.setSize(width, height, false)
    }
    const { cx, cy, radius } = view
    Object.assign(camera, { left: -cx/radius, right: (width-cx)/radius,
      top: cy/radius, bottom: (cy-height)/radius })
    camera.updateProjectionMatrix()
    globe.rotation.set(view.lat * RAD, -(90 + view.lon) * RAD, 0, 'XYZ')
    uniforms.layer.value = ['flow', 'heat', 'salt'].indexOf(view.layer)
    uniforms.palette.value = palettes[view.layer]
    uniforms.lines.value = view.lines
    renderer.render(scene, camera)
  }

  function focus(name) {
    uniforms.focused.value = !!name
    if (name) band.draw(name)
  }

  setField(initial)
  return { render, focus, setField, step: trails.step, restore: () => trails.reset() }
}
