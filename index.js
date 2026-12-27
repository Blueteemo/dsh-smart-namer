// dsh-smart-namer: HOST half.
//
// One job: given a session id or workspace id, read a small amount of the
// session's own material through the public session-query service, ask the
// profile's default model for three short Chinese names, parse those lines,
// and return them to the Client half over one same-origin HTTP route.
//
// The agent tool `rename_target` is intentionally independent of the model:
// it renames directly through the public host controllers.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const NAME = 'dsh-smart-namer'
const ROUTE = '/__dsh-smart-name/suggest'
const PROMPT_ROUTE = '/__dsh-smart-name/prompts'
const MODELS_ROUTE = '/__dsh-smart-name/models'
const MODELS_FILE = 'dsh-smart-namer.models.json'
const PROMPT_FILE = 'dsh-smart-namer.prompts.json'
const MAX_PROMPT_CHARS = 8000
// Reasoning models on third-party providers can take several seconds; a 4s
// budget made naming fail intermittently depending on which model the profile
// pointed at.
const TIMEOUT_MS = 20000
const MATERIAL_CHARS = 200
const MAX_NAMES = 3
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

const SESSION_PROMPT = `你是命名助手。为下面这次会话起 4 个中文名字（界面只显示其中 3 个），显示在侧栏供用户识别。

规则：
1. 每个名字 2-12 个汉字；不要引号、书名号、标点、表情、序号
2. 名字要说明"这次会话实际在做什么、做成了什么"；不要照抄整句
3. 有"可用代号"时，名字必须包含其中至少一个（通常是项目名或平台代号），原样照抄大小写；版本号、日期、架构名、机型后缀这类噪音可以省略；不要把代号翻译或抽象成"掌机""某项目"这类泛称
4. 会话名要和所属项目区分开：不要直接沿用项目名，也不要和项目名只差一两个字；要写出这次会话具体做了什么
5. 四个候选：三个各有侧重（一个像"任务"，一个像"对象/领域"，一个像"结果"），再补一个更宽泛的备选
6. 素材不足以判断时，宁可起得宽泛但准确，不要臆造项目名
7. 名字要概括整个会话的主要工作，不要只描述最近几轮；最近几轮只是收尾（确认、重启、验收）时，要概括前面做的事
8. 必须是名词短语：不要写句子、状态或评价，不要出现"已""通过""完成""进行中"这类词
9. 英文/数字与中文之间用一个空格分隔；整个名字不超过 20 个字符
10. 先在心里按时间顺序列出这条会话的几个主要主题，再起名：名字必须覆盖篇幅最大的主题，不能只描述最近几轮；如果会话从 A 转到 B，优先用能同时涵盖两者的说法
11. 不要包含用户名、账号名、邮箱地址或任何个人标识
12. 输出四行候选，每行一个名字，不要解释（可能有个别被过滤，多给一个更稳）

素材：
所属项目：{project}
可用代号：{codes}
现有标题：{title}
用户在不同阶段的发言：
{user_samples}`

const WORKSPACE_PROMPT = `你是命名助手。为下面这个工作区起 4 个中文名字（界面只显示其中 3 个），显示在侧栏供用户识别。

规则：
1. 每个名字 2-12 个汉字；不要引号、书名号、标点、表情、序号
2. 每个名字必须包含"可用代号"里的至少一个英文或数字片段（通常是项目名 + 型号/平台代号），并原样照抄大小写；不要把它们翻译或抽象成"掌机""移植项目"这类泛称
3. 版本号、架构名、机型后缀这类构建噪音（形如 v023、SOFTFP、MacBook）可以省略，只保留最有辨识度的代号
4. 不要逐字翻译或照抄整个文件夹名，要结合它和会话内容一起判断
5. 四个候选：三个各有侧重（一个像"项目"，一个像"任务"，一个像"技术领域"），再补一个更宽泛的备选
6. 素材不足以判断时，宁可起得宽泛但准确，不要臆造
7. 输出四行候选，每行一个名字，不要解释（可能有个别被过滤，多给一个更稳）

素材：
原文件夹名：{folder}
可用代号：{codes}
完整路径：{workspace_path}
最近会话标题：
{titles}
最近的会话开头：{first_user_message}`

const TOOL_OUTPUT = {
  schema: { type: 'string' },
  render: (_args, value) => [{ type: 'text', text: value }],
}

/** Join the text blocks of one message payload. */
function blockText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n')
}

/**
 * Text of one human turn. `user/message` carries its payload at
 * `data.content` (assistant messages use `data.message.content`), and the same
 * event type also carries tool, tmux and instruction sources that are not
 * something the person typed — only `source.kind === 'user'` counts.
 */
function userText(event) {
  if (event?.type !== 'user/message') return ''
  if (event?.data?.source?.kind !== 'user') return ''
  return cleanText(blockText(event.data.content))
}

/** Text of one assistant turn. */
function assistantText(event) {
  if (event?.type !== 'assistant/message') return ''
  return cleanText(blockText(event?.data?.message?.content))
}

/** Remove Markdown structure and code blocks, then collapse whitespace. */
function cleanText(input) {
  let text = String(input ?? '')
  text = text.replace(/```[\s\S]*?```/g, ' ')
  text = text.replace(/~~~[\s\S]*?~~~/g, ' ')
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  text = text.replace(/<[^>]+>/g, ' ')
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, '')
  text = text.replace(/^\s{0,3}>\s?/gm, '')
  text = text.replace(/^\s{0,3}(?:[-*+]|\d+[.)])\s+/gm, '')
  text = text.replace(/^\s{0,3}(?:[-*_]\s*){3,}$/gm, ' ')
  text = text.replace(/[`*_~]/g, '')
  text = text.replace(/\|/g, ' ')
  return text.replace(/\s+/g, ' ').trim()
}

/** One space between Latin and Han, and no runs of whitespace. */
function tidyName(text) {
  return String(text)
    .replace(/^\s*(?:[-*•]|\d+[.、)）])\s*/, '')
    .replace(/\s+/g, ' ')
    .replace(/([A-Za-z0-9])([\u3400-\u4DBF\u4E00-\u9FFF])/g, '$1 $2')
    .replace(/([\u3400-\u4DBF\u4E00-\u9FFF])([A-Za-z0-9])/g, '$1 $2')
    .trim()
}

/** Count Han characters, the unit the naming rules are written in. */
function hanCount(text) {
  return (String(text).match(/[\u3400-\u4DBF\u4E00-\u9FFF]/g) ?? []).length
}

/**
 * Read a title from either sessionQuery shape: older hosts wrap the snapshot
 * as `{ title: { title } }`, while DSH 0.4's readTitle returns the snapshot
 * directly as `{ title }`. readTitleSnapshots returns observations that still
 * nest the snapshot under `title`.
 */
function sessionTitleText(value) {
  if (typeof value === 'string') return value.trim()
  const inner = value?.title
  if (typeof inner === 'string') return inner.trim()
  return typeof inner?.title === 'string' ? inner.title.trim() : ''
}

/** Bound a string by code points so a 200-character cut never splits a surrogate pair. */
function clip(text, max = MATERIAL_CHARS) {
  const chars = Array.from(String(text ?? ''))
  return chars.length > max ? chars.slice(0, max).join('') : chars.join('')
}

/**
 * Fill `{name}` placeholders with literal values. A function replacer keeps
 * `$&`, `$1`, `$'` and their relatives in the material literal; a string
 * replacement would interpret them as replacement patterns.
 */
function fill(template, values) {
  return String(template).replace(/\{(\w+)\}/g, (_, key) => values[key] ?? '')
}

/**
 * Parse the model's answer with the small, fixed pipeline from the product
 * brief: lines, trim, drop blanks, drop the current title, drop names over
 * twelve Han characters, keep at most three.
 */
function parseNames(raw, currentTitle) {
  const names = []
  const title = String(currentTitle ?? '').trim()
  for (const line of String(raw ?? '').split(/\r?\n/)) {
    const candidate = tidyName(line)
    if (candidate === '') continue
    if (Array.from(candidate).length > 24) continue
    if (candidate === title) continue
    if (hanCount(candidate) > 12) continue
    // A name, not a status line: no sentence punctuation, no "done/passed" framing.
    if (/[，。！？；,.!?;]/.test(candidate)) continue
    if (/^(?:已|完成|正在|通过)/.test(candidate)) continue
    if (/(?:已通过|已完成|正在|进行中|通过校验)/.test(candidate)) continue
    if (names.includes(candidate)) continue
    names.push(candidate)
    if (names.length === MAX_NAMES) break
  }
  return names
}

/** Read the request body as JSON with a small bound. */
function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > 64 * 1024) {
        reject(new Error('request body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (error) {
        reject(error)
      }
    })
    req.on('error', reject)
    req.on('aborted', () => reject(new Error('aborted')))
  })
}

function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

/**
 * A Host header is a bare authority (`127.0.0.1:49406`). Missing Host is
 * allowed for non-browser clients; a present one must be loopback on the
 * exact listening port.
 */
function hostAllowed(value, expectedPort) {
  if (typeof value !== 'string' || value.trim() === '') return true
  let url
  try {
    url = new URL(`http://${value.trim()}`)
  } catch {
    return false
  }
  const port = url.port || '80'
  return LOCAL_HOSTNAMES.has(url.hostname.toLowerCase()) && port === expectedPort
}

/**
 * An Origin is an absolute URL. Missing Origin is allowed for curl and other
 * non-browser callers; a present http(s) Origin must be loopback on the same
 * port. A custom-scheme Origin (the desktop shell) is not an http authority
 * and is left to the Host check, matching dsh-email's posture.
 */
function originAllowed(value, expectedPort) {
  if (typeof value !== 'string' || value.trim() === '') return true
  let url
  try {
    url = new URL(value.trim())
  } catch {
    return false
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return true
  const port = url.port || (url.protocol === 'https:' ? '443' : '80')
  return LOCAL_HOSTNAMES.has(url.hostname.toLowerCase()) && port === expectedPort
}

function requestAllowed(req, expectedPort) {
  return hostAllowed(req.headers.host, expectedPort)
    && originAllowed(req.headers.origin, expectedPort)
}

/** URL-decode a path segment so a folder like `..._%E6%97%A0...` stays readable. */
function readablePath(text) {
  const value = String(text ?? '')
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/**
 * Directory a workspace starts in. DSH 0.4 moved it from `workspace.path`
 * into the workspace's default environment; older releases still expose the
 * property directly.
 */
function workspaceDirectory(ctx, workspace) {
  if (!workspace) return ''
  try {
    const id = workspace.defaultEnvironmentId
    if (typeof id === 'string' && id !== '') {
      const directory = ctx.get('workspaceRegistry')?.environments?.mainDirectory?.(id)
      if (typeof directory === 'string' && directory !== '') return directory
    }
  } catch {
    /* fall back to the pre-0.4 property */
  }
  return typeof workspace.path === 'string' ? workspace.path : ''
}

/** Last segment of a path, decoded. */
function folderName(path) {
  const parts = String(path ?? '').split('/').filter(Boolean)
  return readablePath(parts[parts.length - 1] ?? '')
}

/** Latin/digit fragments of a folder name: project names, platform and model codes. */
function codeTokens(folder) {
  return [...new Set(
    String(folder ?? '')
      .split(/[^A-Za-z0-9]+/)
      .filter((token) => token.length >= 3),
  )]
}

/** Evenly spaced user turns across the whole session, so the arc survives long chats. */
function sampleUserTurns(list, limit = 5) {
  const texts = []
  for (const event of list) {
    const text = userText(event)
    if (text !== '' && text !== (texts[texts.length - 1] ?? '')) texts.push(text)
  }
  if (texts.length <= limit) return texts
  const picked = []
  for (let index = 0; index < limit; index += 1) {
    picked.push(texts[Math.round((index * (texts.length - 1)) / (limit - 1))])
  }
  return [...new Set(picked)]
}

/** Resolve sampled user turns plus the last assistant text from one session surface. */
function pickSurfaceTexts(events) {
  const list = Array.isArray(events) ? events : []
  let first = ''
  for (const event of list) {
    const text = userText(event)
    if (text !== '') {
      first = text
      break
    }
  }
  let lastUser = ''
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const text = userText(list[index])
    if (text !== first && text !== '') {
      lastUser = text
      break
    }
  }
  let last = ''
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const text = assistantText(list[index])
    if (text !== '') {
      last = text
      break
    }
  }
  return {
    first: clip(first),
    lastUser: clip(lastUser),
    last: clip(last),
    samples: sampleUserTurns(list).map((text) => clip(text, 120)),
  }
}

/**
 * The model a session last ran with, as recorded in its own event stream.
 * `request/header` is written for every request and is the authoritative record;
 * `model/selection` only appears when someone switches the model by hand, so it
 * serves as a fallback for sessions that never made a request yet.
 */
function selectionFromEvents(events) {
  const list = Array.isArray(events) ? events : []
  const read = (types) => {
    for (let index = list.length - 1; index >= 0; index -= 1) {
      const event = list[index]
      if (!types.includes(event?.type)) continue
      const data = event.data ?? {}
      // `request/header` nests the selection under header.config; the simpler
      // `model/selection` event carries it at the top level.
      const config = data.header?.config ?? data
      if (typeof config.provider === 'string' && typeof config.model === 'string') {
        return {
          provider: config.provider,
          model: config.model,
          ...(typeof config.reasoningEffort === 'string' ? { reasoningEffort: config.reasoningEffort } : {}),
        }
      }
    }
    return null
  }
  const fromHeader = read(['request/header']) ?? read(['model/selection'])
  if (fromHeader) return fromHeader
  // Sessions that never logged a header still carry the model on every assistant
  // message, which is enough to name them with the same model.
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const event = list[index]
    if (event?.type !== 'assistant/message') continue
    const source = event.data?.message?.source ?? {}
    if (typeof source.provider === 'string' && typeof source.model === 'string') {
      return { provider: source.provider, model: source.model }
    }
  }
  return null
}

async function readSessionMaterial(ctx, sessionId, signal) {
  const query = ctx.get('sessionQuery')
  if (!query) throw new Error('session-query-unavailable')
  signal.throwIfAborted()
  const [titleObservation, surface] = await Promise.all([
    query.readTitle(sessionId, signal),
    query.readSurface(sessionId),
  ])
  signal.throwIfAborted()
  const title = sessionTitleText(titleObservation)
  const { first, lastUser, last, samples } = pickSurfaceTexts(surface?.events)
  // A fresh session usually carries a placeholder title but no messages at all.
  // A title alone is not material: naming from it would invent a topic.
  if (first === '' && last === '') throw new Error('no-material')
  let project = ''
  let codes = []
  try {
    const registry = ctx.get('workspaceRegistry')
    const owner = registry?.resolveBySession?.(sessionId)
      ?? registry?.list?.()?.find((workspace) => (workspace.sessionIds ?? []).some((id) => String(id) === sessionId))
    const folder = folderName(workspaceDirectory(ctx, owner))
    const label = String(owner?.title ?? '').trim()
    // `default-workspace` is DSH's catch-all bucket: its title and folder carry
    // no project information, so neither may leak into a session name.
    if (folder !== 'default-workspace') {
      project = label !== folder ? label : ''
      codes = codeTokens(folder)
    }
  } catch {
    project = ''
  }
  // `readSurface` only exposes the projected surface, which drops the
  // per-request header that records which model the session actually ran with.
  // The full log still has it, so consult that before falling back.
  let selection = selectionFromEvents(surface?.events)
  if (!selection) {
    try {
      const full = await query.readSession(sessionId)
      selection = selectionFromEvents(full?.events)
    } catch {
      /* keep the caller's fallback */
    }
  }
  return { title, first, lastUser, last, samples, project, codes, selection }
}

async function readWorkspaceMaterial(ctx, workspaceId, signal) {
  const registry = ctx.get('workspaceRegistry')
  const query = ctx.get('sessionQuery')
  if (!registry) throw new Error('workspace-registry-unavailable')
  if (!query) throw new Error('session-query-unavailable')
  const workspace = registry.get(workspaceId)
  if (!workspace) throw new Error('workspace-not-found')

  const records = await query.listSessions(signal)
  signal.throwIfAborted()
  const owned = new Set((workspace.sessionIds ?? []).map((id) => String(id)))
  // sessionQuery.listSessions() guarantees newest-first order by
  // header.createdAt (compareSessions in dsh-session-query), so filtering
  // preserves "recent"; no extra sort is needed.
  const recent = records
    .filter((record) => record?.header && owned.has(String(record.header.id)))
    .filter((record) => record.header.origin !== 'subagent')
    .slice(0, 5)

  let titles = []
  if (recent.length > 0) {
    const observations = await query.readTitleSnapshots(recent.map((record) => record.header.id), signal)
    signal.throwIfAborted()
    const byId = new Map()
    for (const observation of observations) {
      if (observation?.status === 'fulfilled') {
        byId.set(String(observation.sessionId), sessionTitleText(observation.value))
      }
    }
    titles = recent.map((record) => byId.get(String(record.header.id)) || '（未命名）')
  }

  let first = ''
  if (recent.length > 0) {
    const surface = await query.readSurface(recent[0].header.id)
    signal.throwIfAborted()
    first = pickSurfaceTexts(surface?.events).first
  }

  const directory = workspaceDirectory(ctx, workspace)
  const folder = folderName(directory)
  return {
    path: readablePath(directory),
    folder,
    codes: codeTokens(folder),
    title: String(workspace.title ?? '').trim(),
    titles,
    first,
  }
}

/** Profile directory the prompts file lives in. The host provides it; env is a fallback. */
function profileDir(ctx) {
  const dir = ctx.get('profileContext')?.dir
  if (typeof dir === 'string' && dir !== '') return dir
  return process.env.DSH_PROFILE_DIR || ''
}

/** Read the saved prompt overrides; an unreadable file means "use the defaults". */
/**
 * Per-entry-point model choice:
 *   session   'follow' (use the model the session last ran with) | 'default' | 'provider/model'
 *   workspace 'default' | 'provider/model'
 * Stored next to the prompt overrides so both live in the profile directory.
 */
function loadModelConfig(ctx) {
  const dir = profileDir(ctx)
  const empty = auxiliarySlots.size > 0
    ? { session: 'auxiliary', workspace: 'auxiliary' }
    : { session: 'follow', workspace: 'default' }
  if (dir === '') return empty
  try {
    const parsed = JSON.parse(readFileSync(join(dir, MODELS_FILE), 'utf8'))
    return {
      session: typeof parsed?.session === 'string' && parsed.session !== '' ? parsed.session : 'follow',
      workspace: typeof parsed?.workspace === 'string' && parsed.workspace !== '' ? parsed.workspace : 'default',
    }
  } catch {
    return empty
  }
}

function saveModelConfig(ctx, next) {
  const dir = profileDir(ctx)
  if (dir === '') throw new Error('profile-unavailable')
  writeFileSync(join(dir, MODELS_FILE), JSON.stringify(next, null, 2), 'utf8')
}

/** Split a stored 'provider/model' string; anything else means "no explicit pick". */
function parseModelValue(value) {
  if (typeof value !== 'string') return null
  const slash = value.indexOf('/')
  if (slash <= 0 || slash === value.length - 1) return null
  return { provider: value.slice(0, slash), model: value.slice(slash + 1) }
}

function loadPromptOverrides(ctx) {
  const dir = profileDir(ctx)
  if (dir === '') return { session: '', workspace: '' }
  try {
    const parsed = JSON.parse(readFileSync(join(dir, PROMPT_FILE), 'utf8'))
    return {
      session: typeof parsed?.session === 'string' ? parsed.session : '',
      workspace: typeof parsed?.workspace === 'string' ? parsed.workspace : '',
    }
  } catch {
    return { session: '', workspace: '' }
  }
}

/** Persist prompt overrides. An empty string restores the built-in template. */
function savePromptOverrides(ctx, next) {
  const dir = profileDir(ctx)
  if (dir === '') throw new Error('profile-unavailable')
  writeFileSync(join(dir, PROMPT_FILE), JSON.stringify(next, null, 2), 'utf8')
}

/** Consume one non-streaming-for-the-user model call and return its text. */
/**
 * Some providers reject `reasoningEffort: 'off'` outright. Remember the verdict
 * per model — a global flag would let one provider's limitation leak onto every
 * other model, which silently costs them the token-saving request.
 */
const effortRejects = new Set()
// DSH 0.4's auxiliary-model service owns one independently configurable task
// per entry point. Both keys stay empty on older DSH, which keeps the native
// model path below.
const auxiliarySlots = new Map()
const AUXILIARY_TASKS = {
  session: {
    id: 'smart-namer-session',
    label: { en: 'Smart rename · session', zh: '智能重命名 · 会话' },
  },
  workspace: {
    id: 'smart-namer-workspace',
    label: { en: 'Smart rename · workspace', zh: '智能重命名 · 工作区' },
  },
}

/**
 * Declare the naming tasks on DSH 0.4+. `AuxiliaryModel.bindSlot` is the
 * documented API; taking it from the live service avoids adding a runtime
 * dependency or a hard import that older host versions cannot resolve.
 */
function bindAuxiliaryTasks(ctx) {
  const service = ctx.get('auxiliaryModel')
  const AuxiliaryModel = service?.constructor
  if (!service || typeof AuxiliaryModel?.bindSlot !== 'function') return
  auxiliarySlots.clear()
  for (const [key, task] of Object.entries(AUXILIARY_TASKS)) {
    auxiliarySlots.set(key, AuxiliaryModel.bindSlot(ctx, {
      id: task.id,
      label: task.label,
      defaultModel: 'auxiliary',
      defaultEffort: 'lowest',
    }, 'builtin'))
    if (typeof service.registerPreference === 'function') {
      const register = () => service.registerPreference(task.id, () => auxiliaryPreferenceFor(ctx, key))
      if (typeof ctx.effect === 'function') ctx.effect(register)
      else register()
    }
  }
}

/**
 * Adapt the plugin's existing per-entry model picker to an auxiliary task
 * preference. `follow`/`default` become `primary`; the route passed to the
 * slot's resolve() already expresses what each of those means.
 */
function auxiliaryPreferenceFor(ctx, key) {
  const stored = loadModelConfig(ctx)[key]
  if (stored === 'auxiliary') return { model: 'auxiliary' }
  const explicit = parseModelValue(stored)
  if (explicit) return { model: explicit }
  return { model: 'primary' }
}

/**
 * Pick the model to name with. A session that is already running has its own
 * selection (the one its prompt assembly uses); naming should follow that
 * session, not the profile default, which may point at a different provider.
 */
/**
 * Decide the model for one naming call:
 *   explicit setting wins; for sessions the recorded model comes next (when the
 *   setting is 'follow'); the profile default is the last resort.
 */
function resolveConfiguredSelection(ctx, sessionId, recorded) {
  const config = loadModelConfig(ctx)
  const key = sessionId ? 'session' : 'workspace'
  const stored = config[key]
  if (stored === 'default') return ctx.get('agentDefaultModel')?.currentSelection?.()
  const explicit = parseModelValue(stored)
  if (explicit) return explicit
  if (key === 'session' && recorded?.provider && recorded?.model) return recorded
  if (recorded?.provider && recorded?.model) return recorded
  return resolveSelection(ctx, sessionId)
}

function resolveSelection(ctx, sessionId) {
  const fallback = ctx.get('agentDefaultModel')?.currentSelection?.()
  if (!sessionId) return fallback
  try {
    const live = ctx.get('sessions')?.get?.(sessionId)
    if (!live) return fallback
    const selection = ctx.get('sessionController')?.selectionFor?.(live.agent ?? live)?.current
    if (selection?.provider && selection?.model) return selection
  } catch {
    /* fall through to the profile default */
  }
  return fallback
}

async function completeOnce(ctx, prompt, signal, sessionId, preferred) {
  const llm = ctx.get('llm')
  if (!llm) throw new Error('llm-unavailable')
  const selection = resolveConfiguredSelection(ctx, sessionId, preferred)
  const auxiliary = auxiliarySlots.get(sessionId ? 'session' : 'workspace')
  if (!auxiliary && (!selection?.provider || !selection?.model)) throw new Error('model-unavailable')

  if (auxiliary) {
    const primary = selection?.provider && selection?.model
      ? { provider: selection.provider, model: selection.model }
      : undefined
    const chosen = await auxiliary.resolve(primary, signal)
    const call = await llm.prepareCall({
      ...chosen.route,
      temperature: 0.3,
      // Task-effort policy decides whether this model thinks. Leave room for
      // both reasoning and the four short lines without changing that policy.
      maxTokens: 2000,
    }, signal, chosen.configure)
    const chunks = new Map()
    let finish
    const stream = call.stream({
      ...call.config,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
      signal,
    })
    for await (const chunk of stream) {
      if (chunk.type === 'text-delta') {
        chunks.set(chunk.index, (chunks.get(chunk.index) ?? '') + chunk.text)
      } else if (chunk.type === 'block-end' && chunk.block?.type === 'text' && !chunks.has(chunk.index)) {
        chunks.set(chunk.index, chunk.block.text)
      } else if (chunk.type === 'finish') {
        finish = chunk.reason
      }
    }
    if (finish?.kind === 'error' || finish?.kind === 'aborted') {
      throw new Error(finish.failure?.message || 'model-error')
    }
    return [...chunks.entries()]
      .sort(([left], [right]) => left - right)
      .map(([, text]) => text)
      .join('')
  }

  const run = async ({ effort, maxTokens }) => {
    const chunks = new Map()
    let finish
    const request = {
      provider: selection.provider,
      model: selection.model,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
      temperature: 0.3,
      maxTokens,
      signal,
    }
    if (effort !== undefined) request.reasoningEffort = effort
    const stream = llm.stream(request)
    for await (const chunk of stream) {
      if (chunk.type === 'text-delta') {
        chunks.set(chunk.index, (chunks.get(chunk.index) ?? '') + chunk.text)
      } else if (chunk.type === 'block-end' && chunk.block?.type === 'text' && !chunks.has(chunk.index)) {
        chunks.set(chunk.index, chunk.block.text)
      } else if (chunk.type === 'finish') {
        finish = chunk.reason
      }
    }
    if (finish?.kind === 'error' || finish?.kind === 'aborted') {
      throw new Error(finish.failure?.message || 'model-error')
    }
    const text = [...chunks.entries()]
      .sort(([left], [right]) => left - right)
      .map(([, text]) => text)
      .join('')
    return text
  }

  // Naming is a short copywriting task: "off" keeps the whole 120-token budget
  // for the names themselves. Models that reject it fall back to their own
  // default effort with a larger budget, otherwise reasoning eats every token.
  const effortKey = `${selection.provider}/${selection.model}`
  if (!effortRejects.has(effortKey)) {
    try {
      return await run({ effort: 'off', maxTokens: 120 })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (!/reasoning effort/i.test(message)) throw error
      effortRejects.add(effortKey)
    }
  }
  // Without 'off' the model may reason first, so leave room for both the
  // reasoning and the four short lines.
  return await run({ effort: undefined, maxTokens: 2000 })
}

async function suggestNames(ctx, kind, id, signal, hint = '') {
  const extra = hint === '' ? '' : `\n\n用户补充要求：${hint}`
  const overrides = loadPromptOverrides(ctx)
  if (kind === 'session') {
    const material = await readSessionMaterial(ctx, id, signal)
    const prompt = fill(overrides.session.trim() || SESSION_PROMPT, {
      project: material.project || '（无）',
      codes: material.codes.length > 0 ? material.codes.join(' / ') : '（无）',
      title: material.title || '（未命名）',
      user_samples: material.samples.length > 0
        ? material.samples.map((text) => `- ${text}`).join('\n')
        : `- ${material.first || '（无）'}`,
      last_assistant_text: material.last || '（无）',
    })
    const raw = await completeOnce(ctx, prompt + extra, signal, kind === 'session' ? id : undefined, material.selection)
    const names = parseNames(raw, material.title)
    if (names.length === 0) throw new Error('no-candidates')
    return names
  }

  if (kind === 'workspace') {
    const material = await readWorkspaceMaterial(ctx, id, signal)
    const prompt = fill(overrides.workspace.trim() || WORKSPACE_PROMPT, {
      folder: material.folder || '（未知）',
      codes: material.codes.length > 0 ? material.codes.join(' / ') : '（无）',
      workspace_path: material.path || '（未知）',
      titles: material.titles.length > 0 ? material.titles.map((title) => `- ${title}`).join('\n') : '（无）',
      first_user_message: material.first || '（无）',
    })
    const raw = await completeOnce(ctx, prompt + extra, signal, kind === 'session' ? id : undefined, material.selection)
    const names = parseNames(raw, material.title)
    if (names.length === 0) throw new Error('no-candidates')
    return names
  }

  throw new Error('invalid-kind')
}

/** Rename exactly one target through the same public controller the UI uses. */
async function renameTarget(ctx, args) {
  const kind = args?.kind
  const id = String(args?.id ?? '').trim()
  const title = String(args?.title ?? '').trim()
  if (kind !== 'session' && kind !== 'workspace') throw new Error('kind must be "session" or "workspace"')
  if (id === '') throw new Error('id is required')
  if (title === '') throw new Error('title must not be blank')

  if (kind === 'session') {
    const controller = ctx.get('sessionController')
    if (controller?.rename) {
      const value = await controller.rename({ sessionId: id, title })
      return `renamed session ${id} to "${value.title}"`
    }
    const titles = ctx.get('sessionTitle')
    const live = ctx.get('sessions')?.get?.(id)
    if (!titles || !live) throw new Error('session rename is unavailable')
    const value = titles.rename(live, title)
    return `renamed session ${id} to "${value.title}"`
  }

  const controller = ctx.get('workspaceController')
  if (controller?.rename) {
    const value = await controller.rename({ workspaceId: id, title })
    return `renamed workspace ${id} to "${value.workspace.title}"`
  }
  const registry = ctx.get('workspaceRegistry')
  const workspace = registry?.get?.(id)
  if (!workspace) throw new Error(`workspace not found: ${id}`)
  await workspace.setTitle(title)
  return `renamed workspace ${id} to "${title}"`
}

/**
 * Identity constructor from @deepseek-ai/dsh-commands/brand. Kept local so the
 * linked package never has to resolve a host package at import time.
 */
function commandDefinitionId(id) {
  return id
}

/** One `/rename` invocation: always the model path; any argument is a hint. */
async function executeRenameCommand(ctx, invocation) {
  const sessionId = invocation.agent.session.id
  // The argument is a hint for the model, never a literal title: a plain
  // "set this exact title" command would add nothing over the rename menu.
  const hint = invocation.rawInput.trim()

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  const onAbort = () => controller.abort()
  invocation.signal.addEventListener('abort', onAbort, { once: true })
  try {
    let names
    try {
      names = await suggestNames(ctx, 'session', sessionId, controller.signal, hint)
    } catch (error) {
      if (invocation.signal.aborted) return { kind: 'error', text: '已取消，未改名' }
      // A brand-new session has nothing to read yet. That is not a failure of
      // the model, so it must not surface as a red error banner.
      if (error instanceof Error && error.message === 'no-material') {
        return { kind: 'success', text: '这个会话还没有内容，先聊几句再改名。' }
      }
      return { kind: 'error', text: '没想出更好的，未改名' }
    }
    if (controller.signal.aborted) return { kind: 'error', text: '没想出更好的，未改名' }
    if (names.length === 0) return { kind: 'error', text: '没想出更好的，未改名' }
    try {
      await renameTarget(ctx, { kind: 'session', id: sessionId, title: names[0] })
    } catch {
      return { kind: 'error', text: '改名失败，未改名' }
    }
    const alternatives = names.slice(1)
    return {
      kind: 'success',
      text: alternatives.length > 0
        ? `已改为「${names[0]}」。备选：${alternatives.join('、')}`
        : `已改为「${names[0]}」。`,
    }
  } finally {
    clearTimeout(timer)
    invocation.signal.removeEventListener('abort', onAbort)
  }
}

function registerRenameCommand(ctx, commands) {
  ctx.effect(() => commands.register({
    definitionId: commandDefinitionId('dsh-smart-namer/rename'),
    name: 'rename',
    description: '为当前会话生成更合适的标题；可在命令后附加偏好提示',
    input: { hint: '可选：偏好提示，例如「突出工具链」' },
    handler: (invocation) => executeRenameCommand(ctx, invocation),
  }))
}

function registerHttp(ctx, host) {
  const origin = new URL(host.getOrigin())
  const expectedPort = origin.port || (origin.protocol === 'https:' ? '443' : '80')
  ctx.effect(() => host.register({
    kind: 'exact',
    path: ROUTE,
    handler: async (req, res) => {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
        return
      }
      if (!requestAllowed(req, expectedPort)) {
        sendJson(res, 403, { ok: false, error: 'forbidden' })
        return
      }
      let body
      try {
        body = await readJson(req)
      } catch {
        sendJson(res, 400, { ok: false, error: 'bad-request' })
        return
      }
      const kind = body?.kind
      const id = String(body?.id ?? '').trim()
      if ((kind !== 'session' && kind !== 'workspace') || id === '') {
        sendJson(res, 400, { ok: false, error: 'bad-request' })
        return
      }

      const controller = new AbortController()
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        controller.abort()
      }, TIMEOUT_MS)
      const onAborted = () => controller.abort()
      req.on('aborted', onAborted)
      try {
        const names = await suggestNames(ctx, kind, id, controller.signal)
        sendJson(res, 200, { ok: true, names })
      } catch (error) {
        const code = timedOut ? 'timeout' : (error?.message || 'error')
        console.warn(`[${NAME}] suggestion failed for ${kind} ${id}:`, error)
        sendJson(res, 200, { ok: false, error: code })
      } finally {
        clearTimeout(timer)
        req.off('aborted', onAborted)
      }
    },
  }))
}

/** Collect every model the host knows about, for the config pickers. */
async function listModelOptions(ctx) {
  const llm = ctx.get('llm')
  if (!llm?.listProviders || !llm?.listModels) return []
  const providers = llm.listProviders() ?? []
  const options = []
  for (const provider of providers) {
    const id = provider?.id
    if (typeof id !== 'string' || id === '') continue
    let models = []
    try {
      // listModels takes the provider id string, not the provider record.
      models = (await llm.listModels(id)) ?? []
    } catch {
      models = []
    }
    for (const model of models) {
      const modelId = typeof model === 'string' ? model : model?.id
      if (typeof modelId !== 'string' || modelId === '') continue
      const name = typeof model === 'object' && typeof model?.name === 'string' ? model.name : modelId
      options.push({ value: `${id}/${modelId}`, provider: id, model: modelId, label: `${name} · ${id}` })
    }
  }
  return options
}

function registerModelsRoute(ctx, host) {
  const origin = new URL(host.getOrigin())
  const expectedPort = origin.port || (origin.protocol === 'https:' ? '443' : '80')
  ctx.effect(() => host.register({
    kind: 'exact',
    path: MODELS_ROUTE,
    handler: async (req, res) => {
      if (!requestAllowed(req, expectedPort)) {
        sendJson(res, 403, { ok: false, error: 'forbidden' })
        return
      }
      if (req.method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          config: loadModelConfig(ctx),
          options: await listModelOptions(ctx),
          // On DSH 0.4+ the plugin's Configure picker offers the shared model.
          auxiliary: auxiliarySlots.size > 0,
        })
        return
      }
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
        return
      }
      let body
      try {
        body = await readJson(req)
      } catch {
        sendJson(res, 400, { ok: false, error: 'bad-request' })
        return
      }
      const text = (value, fallback) => (typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, 200) : fallback)
      try {
        saveModelConfig(ctx, {
          session: text(body?.session, 'follow'),
          workspace: text(body?.workspace, 'default'),
        })
        sendJson(res, 200, { ok: true })
      } catch (error) {
        sendJson(res, 200, { ok: false, error: error?.message || 'save-failed' })
      }
    },
  }))
}

function registerPromptRoute(ctx, host) {
  const origin = new URL(host.getOrigin())
  const expectedPort = origin.port || (origin.protocol === 'https:' ? '443' : '80')
  ctx.effect(() => host.register({
    kind: 'exact',
    path: PROMPT_ROUTE,
    handler: async (req, res) => {
      if (!requestAllowed(req, expectedPort)) {
        sendJson(res, 403, { ok: false, error: 'forbidden' })
        return
      }
      if (req.method === 'GET') {
        const current = loadPromptOverrides(ctx)
        sendJson(res, 200, {
          ok: true,
          session: current.session,
          workspace: current.workspace,
          defaults: { session: SESSION_PROMPT, workspace: WORKSPACE_PROMPT },
        })
        return
      }
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
        return
      }
      let body
      try {
        body = await readJson(req)
      } catch {
        sendJson(res, 400, { ok: false, error: 'bad-request' })
        return
      }
      const bounded = (value) => (typeof value === 'string' ? value.slice(0, MAX_PROMPT_CHARS) : '')
      try {
        savePromptOverrides(ctx, { session: bounded(body?.session), workspace: bounded(body?.workspace) })
        sendJson(res, 200, { ok: true })
      } catch (error) {
        sendJson(res, 200, { ok: false, error: error?.message || 'save-failed' })
      }
    },
  }))
}

function registerTool(ctx, tools) {
  ctx.effect(() => tools.register({
    name: 'rename_target',
    description: 'Rename one existing session or workspace to an exact title. This only sets the title; it does not generate or suggest one.',
    parameters: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: ['session', 'workspace'],
          description: 'Which kind of target to rename.',
        },
        id: {
          type: 'string',
          description: 'Exact session id (for example "session-0123abcd-...") or workspace id.',
        },
        title: {
          type: 'string',
          description: 'New title to set.',
        },
      },
      required: ['kind', 'id', 'title'],
    },
    output: TOOL_OUTPUT,
    execute: (args) => renameTarget(ctx, args),
  }))
}

function apply(ctx) {
  // Present only on DSH >= 0.4. The binding's own injection follows service
  // replacement and is disposed with this plugin context.
  ctx.inject(['auxiliaryModel'], () => bindAuxiliaryTasks(ctx))
  ctx.inject(['webServer'], (child) => {
    registerHttp(child, child.webServer)
    registerPromptRoute(child, child.webServer)
    registerModelsRoute(child, child.webServer)
  })
  ctx.inject(['tools'], (child) => registerTool(child, child.tools))
  ctx.inject(['commands'], (child) => registerRenameCommand(child, child.commands))
}

export { apply, auxiliaryPreferenceFor, bindAuxiliaryTasks, completeOnce, fill, parseNames, sessionTitleText, tidyName, workspaceDirectory }
export const name = NAME
export const inject = []
