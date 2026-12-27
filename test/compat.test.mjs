import assert from 'node:assert/strict'
import test from 'node:test'

import { sessionTitleText, workspaceDirectory } from '../index.js'

test('DSH 0.4 workspace directory comes from its default environment', () => {
  const workspace = {
    title: 'proj',
    defaultEnvironmentId: 'env-1',
  }
  const ctx = {
    get(name) {
      assert.equal(name, 'workspaceRegistry')
      return {
        environments: {
          mainDirectory(id) {
            return id === 'env-1' ? '/Users/me/work/My%20Project' : undefined
          },
        },
      }
    },
  }
  assert.equal(workspaceDirectory(ctx, workspace), '/Users/me/work/My%20Project')
})

test('pre-0.4 workspaces keep using workspace.path', () => {
  const workspace = { title: 'proj', path: '/Users/me/work/legacy-project' }
  const ctx = { get: () => undefined }
  assert.equal(workspaceDirectory(ctx, workspace), '/Users/me/work/legacy-project')
})

test('missing workspace or directory yields an empty string', () => {
  assert.equal(workspaceDirectory({ get: () => undefined }, undefined), '')
  assert.equal(workspaceDirectory({ get: () => undefined }, { title: 'empty' }), '')
})

test('session titles are read from both pre-0.4 and 0.4 sessionQuery shapes', () => {
  // DSH 0.4 readTitle(): SessionTitleSnapshot directly.
  assert.equal(sessionTitleText({ title: '新的标题', messageSeqs: [], source: { kind: 'user' } }), '新的标题')
  // Pre-0.4 shape: observation wrapping the snapshot.
  assert.equal(sessionTitleText({ title: { title: '旧的标题' } }), '旧的标题')
  // readTitleSnapshots(): fulfilled observation still wraps the snapshot.
  assert.equal(sessionTitleText({ session: { id: 'session-1' }, title: { title: '观察里的标题' } }), '观察里的标题')
  assert.equal(sessionTitleText({ title: '  ' }), '')
  assert.equal(sessionTitleText(undefined), '')
})
