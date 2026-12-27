import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { auxiliaryPreferenceFor, bindAuxiliaryTasks } from '../index.js'

test('plugin model choices map onto auxiliary task preferences', () => {
  class FakeAuxiliaryModel {
    static bindSlot() {
      return { resolve: async () => ({ route: { provider: 'shared', model: 'flash' } }) }
    }

    registerPreference() {
      return () => {}
    }
  }
  const dir = mkdtempSync(join(tmpdir(), 'smart-namer-preference-'))
  const service = new FakeAuxiliaryModel()
  const ctx = {
    effect(callback) {
      return callback()
    },
    get(name) {
      if (name === 'auxiliaryModel') return service
      if (name === 'profileContext') return { dir }
      return undefined
    },
  }
  try {
    bindAuxiliaryTasks(ctx)
    // No models.json yet: DSH 0.4 defaults to the shared auxiliary model.
    assert.deepEqual(auxiliaryPreferenceFor(ctx, 'session'), { model: 'auxiliary' })
    writeFileSync(join(dir, 'dsh-smart-namer.models.json'), JSON.stringify({
      session: 'follow',
      workspace: 'default',
    }))
    assert.deepEqual(auxiliaryPreferenceFor(ctx, 'session'), { model: 'primary' })
    assert.deepEqual(auxiliaryPreferenceFor(ctx, 'workspace'), { model: 'primary' })
    writeFileSync(join(dir, 'dsh-smart-namer.models.json'), JSON.stringify({
      session: 'openai/gpt-5',
      workspace: 'auxiliary',
    }))
    assert.deepEqual(auxiliaryPreferenceFor(ctx, 'session'), {
      model: { provider: 'openai', model: 'gpt-5' },
    })
    assert.deepEqual(auxiliaryPreferenceFor(ctx, 'workspace'), { model: 'auxiliary' })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
