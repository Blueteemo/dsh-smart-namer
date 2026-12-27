<p align="center"><img src="./icon.svg" width="88" height="88" alt=""></p>

# Smart Namer (dsh-smart-namer)

Adds smart naming to the DSH sidebar: the model reads a session's or workspace's own content, offers a few short name candidates, and you rename by picking one. There is one entry point for sessions, one for workspaces, plus a `rename_target` tool for agents. Version 1.2.x supports DSH 0.4 (including the workspace environment model and the official auxiliary model) and keeps a fallback for DSH 0.2.1 / 0.3.

Only public DSH APIs are used; the host installation is never modified.

[![npm](https://img.shields.io/npm/v/dsh-smart-namer.svg)](https://www.npmjs.com/package/dsh-smart-namer) [![license](https://img.shields.io/npm/l/dsh-smart-namer.svg)](LICENSE)

[中文](README.md) · [English](README.en.md)

## Install

From npm (recommended — prebuilt, no build approval):

```bash
dsh plugin --profile desktop add dsh-smart-namer
```

From GitHub (latest source):

```bash
dsh plugin --profile desktop add github:Blueteemo/dsh-smart-namer
```

From a local checkout (development):

```bash
dsh plugin --profile desktop add file:/absolute/path/to/dsh-smart-namer
```

Or use the prebuilt tarball:

```bash
dsh plugin --profile desktop add https://github.com/Blueteemo/dsh-smart-namer/releases/latest/download/dsh-smart-namer.tgz
```

If the sidebar entry does not appear, **quit the app completely (Cmd+Q) and reopen it**. The client bundle is served with an immutable cache and memoized in the host, so refreshing the page does not reload client code.

## Usage

### Session

1. Hover a session row and click `...`
2. Click **Smart rename**
3. The dialog shows "Thinking…", then up to 3 candidates
4. Pick one: it renames immediately, closes the dialog, and shows "Renamed to X"
5. `Esc` or clicking the backdrop closes without changing anything

### Workspace

Sidebar **More** menu → **Smart rename workspace**. A picker lets you switch between workspaces; candidates refresh per workspace.

### `/rename`

Type `/rename` in the composer:

- `/rename` — asks the model, applies the first candidate, replies `Renamed to "X". Alternatives: A, B`
- `/rename emphasise the tooling` — the text becomes a **preference hint** for the model; the model still generates the names
- If a call fails it says why — too slow, model service error (with the upstream message), or no usable name came back — and leaves the title unchanged
- On a session with no messages yet: `This session has no content yet — say a few things first.`

## What it reads

| Target | Material |
|---|---|
| **Session** | Existing title, owning project, project codes, and 5 user messages sampled evenly across the conversation |
| **Workspace** | Decoded folder name, codes, the 5 most recent session titles, and the latest user message |

Tool output, file contents and full logs are never read — what goes to the model is exactly the text above.

Model choice:

- **DSH 0.4+**: naming uses the DSH auxiliary model by default (configure its shared default at **Settings → Models → Auxiliary models**; `automatic` tries the configured candidates and falls back to the primary model). The plugin registers session naming and workspace naming as two separate tasks with the official `auxiliaryModel` service, using the lowest reasoning effort the selected model supports. In the plugin's **Configure** page each entry can independently choose **Use the DSH auxiliary model (recommended)**, **Follow the session model** (sessions only), **Use the profile default**, or a specific model; saves apply immediately. The shared auxiliary default is read fresh on every call.
- **DSH 0.2.1 / 0.3**: there is no `auxiliaryModel` service, so the plugin falls back to its earlier behavior and picker: sessions follow their own last-used model and workspaces use the profile default.
- **One call, 20 second timeout**, never streamed to the user. Failures say whether the model was too slow, the model service errored (with the upstream message), or no usable name came back. An auxiliary-service error on 0.4 is reported as a model error; the plugin does not silently retry with another model.

## Custom prompts and models

The plugin page (Settings → Plugins → dsh-smart-namer → Configure) holds the model pickers and both prompt templates:

- Model choices are stored in `<profile>/dsh-smart-namer.models.json`; on 0.4 the default value is `auxiliary` (follow the DSH shared auxiliary model), while older hosts keep `follow` / `default`
- **Load default template** fills the box with the built-in text so you can edit it
- **Reset to default** clears the saved value, falling back to the built-in template
- **Save** applies immediately — no restart needed

## Agent tool

`rename_target` renames directly, without calling the model:

```json
{ "kind": "session", "id": "session-...", "title": "New title" }
```

`kind` is `session` or `workspace`. Session renames go through `sessionController.rename`; workspace renames through `workspaceController.rename` (non-empty validation; DSH 0.4 allows different workspaces to share a title).

## Screenshots

Session menu entry:

![session menu](docs/menu.png)

Dark theme:

![dark](docs/dark.png)

Light theme:

![light](docs/light.png)

Workspace dialog:

![workspace](docs/workspace.png)

Renamed toast:

![toast](docs/toast.png)

`/rename` command:

![rename command](docs/rename-command.png)

Contributor notes (tests, layout, release steps) live in [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT
