import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generatePackingList, scaleQuantity } from '../lib/packing.ts'

test('scaled suggestions retain the template base for each multiplier', () => {
  const generated = generatePackingList({}, 4, 3)
  const factors = { per_person: 4, per_night: 3, per_person_per_night: 12 }
  const scaled = generated.filter(item => item.item_type === 'scaled')
  assert.deepEqual(new Set(scaled.map(item => item.scaled_multiplier)), new Set(Object.keys(factors)))
  assert.equal(scaled.find(item => item.name === 'Fuel canisters').quantity, 6)
  assert.equal(scaled.find(item => item.name === 'Toilet paper').quantity, 8)
  for (const item of scaled) {
    assert.equal(item.quantity, item.base_quantity * factors[item.scaled_multiplier])
    assert.equal(scaleQuantity(item.base_quantity, item.scaled_multiplier, 4, 3), item.quantity)
  }
})
