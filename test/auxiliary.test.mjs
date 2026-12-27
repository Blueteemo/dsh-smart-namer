import assert from 'node:assert/strict'
import test from 'node:test'

import { bindAuxiliaryTasks, completeOnce } from '../index.js'

function fakeCtx(service) {
  return {
    effect(callback) {
      const dispose = callback()
      return typeof dispose === 'function' ? dispose : () => {}
    },
    get(name) {
      return name === 'auxiliaryModel' ? service : undefined
    },
  }
}

test('DSH 0.4 registers both independent auxiliary tasks and their live preferences', () => {
  const registered = []
  const preferences = new Map()
  class FakeAuxiliaryModel {
    static bindSlot(ctx, task, page = 'bundle') {
      registered.push({ ctx, task, page })
      return { resolve: async () => ({ route: { provider: 'shared', model: 'flash' } }) }
    }

    registerPreference(task, read) {
      preferences.set(task, read)
      return () => preferences.delete(task)
    }
  }
  const service = new FakeAuxiliaryModel()
  const ctx = fakeCtx(service)

  bindAuxiliaryTasks(ctx)

  assert.deepEqual(registered.map(({ task }) => task.id), [
    'smart-namer-session',
    'smart-namer-workspace',
  ])
  for (const { ctx: owner, task, page } of registered) {
    assert.equal(owner, ctx)
    assert.equal(page, 'builtin')
    assert.equal(task.defaultModel, 'auxiliary')
    assert.equal(task.defaultEffort, 'lowest')
    assert.ok(task.label.zh && task.label.en)
  }
  assert.deepEqual([...preferences.keys()].sort(), ['smart-namer-session', 'smart-namer-workspace'])
  assert.deepEqual(preferences.get('smart-namer-session')(), { model: 'auxiliary' })
  assert.deepEqual(preferences.get('smart-namer-workspace')(), { model: 'auxiliary' })
})

test('older DSH without auxiliaryModel is left alone', () => {
  const ctx = { get: () => undefined }
  assert.doesNotThrow(() => bindAuxiliaryTasks(ctx))
})

test('a bound task resolves the route and passes its configure callback to prepareCall', async () => {
  const resolved = []
  const configured = []
  class FakeAuxiliaryModel {
    static bindSlot() {
      return {
        async resolve(primary) {
          resolved.push(primary)
          return {
            route: { provider: 'aux-provider', model: 'aux-flash' },
            configure(controls) {
              configured.push(controls)
              return { ...controls, reasoningEffort: 'off' }
            },
          }
        },
      }
    }
  }
  const streamed = []
  const fallback = { provider: 'session-provider', model: 'session-model' }
  const ctx = {
    get(name) {
      if (name === 'auxiliaryModel') return new FakeAuxiliaryModel()
      if (name === 'agentDefaultModel') return { currentSelection: () => fallback }
      if (name === 'profileContext') return { dir: '/__smart_namer_no_profile__' }
      if (name === 'llm') {
        return {
          async prepareCall(config, _signal, configure) {
            const finalConfig = configure({ ...config }, { reasoning: { efforts: [{ id: 'off' }] } })
            return {
              config: finalConfig,
              stream(options) {
                streamed.push(options)
                return (async function* () {
                  yield { type: 'text-delta', index: 0, text: '项目命名方案' }
                  yield { type: 'finish', reason: { kind: 'stop' } }
                })()
              },
            }
          },
        }
      }
      return undefined
    },
  }

  bindAuxiliaryTasks(ctx)
  const text = await completeOnce(
    ctx,
    '测试提示词',
    new AbortController().signal,
    'session-1',
    { provider: 'recorded-provider', model: 'recorded-model' },
  )

  assert.equal(text, '项目命名方案')
  assert.deepEqual(resolved, [{ provider: 'recorded-provider', model: 'recorded-model' }])
  assert.equal(configured.length, 1)
  assert.equal(streamed[0].provider, 'aux-provider')
  assert.equal(streamed[0].model, 'aux-flash')
  assert.equal(streamed[0].reasoningEffort, 'off')
  assert.equal(streamed[0].temperature, 0.3)
  assert.equal(streamed[0].maxTokens, 2000)
  assert.equal(streamed[0].messages[0].content[0].text, '测试提示词')
})
