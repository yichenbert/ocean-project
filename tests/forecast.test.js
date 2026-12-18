import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { manifest, W, H, sample, hasData } from '../web/field.js'
import { lessons } from '../web/routes.js'
import { point, transect } from '../web/geo.js'

const bytes = name => readFileSync(new URL('../web/' + name, import.meta.url))
const meta = JSON.parse(bytes('meta.json'))
const { frames, initial } = manifest(meta)

test('默认时次、起报时间与各预报时效一致，旧版单帧仍可读', () => {
  assert.equal(frames[initial].time, meta.time)
  assert.equal(frames[initial].url, meta.url)
  assert.equal(frames[initial].hour, frames.some(f => f.hour === 12) ? 12 : frames[0].hour)
  const legacy = { file: meta.file, time: meta.time.replace(' ', '  '), url: meta.url }
  assert.equal(manifest(legacy).frames[0].time, meta.time)
})

test('拒绝重复时刻、错配起报日期、无效日期与丢失的默认时刻', () => {
  const frame = frames[0]
  const duplicate = { ...frame, file: 'copy.bin' }
  assert.throws(() => manifest({ ...meta, frames: [frame, duplicate] }), /先后/)
  assert.throws(() => manifest({ ...meta, frames: [{ ...frame, hour: frame.hour + 1 }] }), /起报/)
  assert.throws(() => manifest({ ...meta, cycle: '2026-02-30 00:00 UTC' }), /时间无效/)
  assert.throws(() => manifest({ ...meta, file: 'missing.bin' }), /默认/)
})

function verifyGrid(name, digest, channels) {
  const grid = bytes(name)
  assert.equal(grid.byteLength, W * H * channels * 2)
  assert.equal(createHash('sha256').update(grid).digest('hex'), digest)
  return new Int16Array(grid.buffer, grid.byteOffset, grid.length / 2)
}

for (const frame of frames) {
  test(frame.time + ' 数据校验及六组课堂案例取样', () => {
    const grid = { data: verifyGrid(frame.file, frame.sha256, 3),
      salt: frame.salt ? verifyGrid(frame.salt, frame.saltSha256, 1) : null }
    for (const lesson of lessons) {
      if (!grid.salt && lesson.layer === 'salt') continue
      const a = point(...lesson.a), b = point(...lesson.b)
      for (const position of [a, b]) {
        const reading = sample(grid, position, () => false)
        assert.ok(hasData(reading), lesson.id)
        assert.ok(Number.isFinite(reading[lesson.layer]), lesson.id)
      }
      const { samples } = transect(a, b)
      assert.equal(samples.at(-1).lon, b.lon)
      assert.equal(samples.at(-1).lat, b.lat)
    }
  })
}
