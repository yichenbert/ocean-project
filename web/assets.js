// The portable HTML contains one inert base64 block per local asset.
// The development server continues to use static files and ordinary HTTP.
export function assetURL(name) {
  const node = document.getElementById('asset:' + name)
  if (!node) return name
  const type = name.endsWith('.png') ? 'image/png' : 'image/svg+xml'
  return 'data:' + type + ';base64,' + node.textContent
}

export async function assetResponse(name, options = {}) {
  const node = document.getElementById('asset:' + name)
  if (!node) return fetch(name, options)
  const encoded = node.textContent
  const bytes = Uint8Array.fromBase64
    ? Uint8Array.fromBase64(encoded)
    : Uint8Array.from(atob(encoded), c => c.charCodeAt(0))
  if (!node.dataset.stride) return new Response(bytes)
  if (!globalThis.DecompressionStream) throw new Error('当前浏览器不支持解压内嵌数据，请使用新版浏览器或本地服务')
  const planes = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  const data = new Uint8Array(await new Response(planes).arrayBuffer())
  // Reverse the byte shuffle from package_atlas.py before checking SHA-256.
  const stride = +node.dataset.stride
  const buffer = new Uint8Array(data.length)
  for (let i = 0, j = 0; i < stride; i++) {
    for (let k = i; k < buffer.length; k += stride) buffer[k] = data[j++]
  }
  return new Response(buffer)
}
