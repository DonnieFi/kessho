import { test } from 'node:test'
import assert from 'node:assert/strict'
import { trail, reveal, clock, throughLine } from '../ui/motion.js'

test('progress stays on an actual finite motion, independent of travel gaps', () => {
  const paths = [
    { a:[0,0,0], b:[3,4,0], m:{line:4} },
    { a:[300,0,0], b:[300,0,15], m:{line:70} }
  ]
  const segments = trail(paths)
  assert.equal(segments.length,20)
  assert.deepEqual(reveal(segments, .125), {line:4, t:.5})
  assert.deepEqual(reveal(segments, .25), {line:4, t:1})
  assert.deepEqual(reveal(segments, .625), {line:70, t:.5})
  assert.deepEqual(reveal(segments, 2), {line:70, t:1})
  assert.equal(reveal(trail([]),.9),null)
  for (const line of [0,4,5,69,70,89]) {
    assert.equal(throughLine(paths,line), paths.filter(p=>p.m.line<=line).length)
  }
})

test('motion clock uses real frame deltas, pauses without drift and caps long stalls', () => {
  const step=clock()
  assert.equal(step(100),0)
  assert.equal(step(116),16)
  assert.equal(step(140),24)
  assert.equal(step(4000),80)
  assert.equal(step(3999),0)
  assert.equal(clock()(4010),0)
})
