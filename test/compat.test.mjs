import assert from 'node:assert/strict'
import test from 'node:test'

import { workspaceDirectory } from '../index.js'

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
