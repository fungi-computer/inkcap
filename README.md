# Inkcap

**A code editor in your browser that edits the files on your Computer.** Open a
project, edit in tabs, save, and your agents see the same files.

![Inkcap with a field-notes project open: the file explorer on the left and garden.ts in the editor, with syntax highlighting](docs/media/editor.png)

## Why you'd want it

- **Edit where the files live.** Inkcap reads and writes your Computer's
  `/workspace`, so there is nothing to sync and no local checkout.
- **A real editor.** File explorer, tabs, syntax highlighting, and save with
  **Ctrl+S** or **⌘S**.
- **Safe with agents.** If a file changed on the Computer after you opened it,
  you choose **Keep mine**, **Reload theirs** or **Compare** before anything is
  overwritten.
- **More than code.** Preview images and video, and turn on **Preview Markdown**
  for any `.md` file.
- **Yours to change.** Fork Inkcap, edit it and install your version beside the
  original.

## Quick start

Inkcap is one of the starter Apps of
[Oyster](https://github.com/fungi-computer/oyster), the open-source App host you
run yourself. To try it on your own machine you need Node 24.2 or newer and Git:

```sh
npx @fungi.computer/oyster try
```

Open the sign-in link it prints. The desktop opens first; Inkcap appears in the
launcher once it has built.

On an Oyster deployed to your Cloudflare account (see
[Deploy to Cloudflare](https://github.com/fungi-computer/oyster#deploy-to-cloudflare)):

```sh
export OYSTER_URL=https://oyster.<your-subdomain>.workers.dev
export OYSTER_OWNER_KEY=<your owner key>
npx @fungi.computer/oyster install-apps
```

It builds the starter Apps (Tourtois, Bonsai, Shed, Inkcap, Trellis, Prints,
Grove and Settings), shows the permissions they ask for and installs them when
you confirm. Sign in at `$OYSTER_URL/login` with the owner key and open Inkcap
from the launcher.

## Common tasks

- Browse the Computer's folders and open files in tabs.
- Edit text with syntax highlighting, and save with **Ctrl+S** / **⌘S**.
- Preview images (PNG, JPEG, GIF, WebP, SVG and AVIF) and video (MP4 and WebM).
- Turn on **Preview Markdown** for any `.md` file.
- Create files and folders, **Save As…** another path, or download a draft
  without writing it.
- Resolve conflicts: when a file changed on the Computer after you opened it,
  choose **Keep mine**, **Reload theirs** or **Compare** before anything is
  overwritten.

Closing a tab or the App with unsaved edits asks whether to save, discard or
cancel. Reloading the page asks first too, and Inkcap keeps a private copy of
unsaved text in your Team's App storage, then offers to restore it. That copy
holds up to 64 KB in all; Inkcap says when a file does not fit. On a phone,
**Open file explorer** brings the explorer over the editor.

<img alt="Inkcap on a phone in the light theme, with garden.ts open in the editor" src="docs/media/new-draft-phone.png" width="300">

## Where next

Open it from the Tourtois launcher next to your other Apps. The reference below
has the details.

## Reference

### Get it

Inkcap installs with the other starter Apps. On a deployed Oyster (see the
[Oyster quick start](https://github.com/fungi-computer/oyster#deploy-to-cloudflare)),
run:

```sh
export OYSTER_URL=https://oyster.<your-subdomain>.workers.dev
export OYSTER_OWNER_KEY=<your owner key>
npx @fungi.computer/oyster install-apps
```

The installer clones this repository and the six others, seeds each on your
Oyster with `git push`, builds them on your Computer and installs them. Sign in
at `$OYSTER_URL/login` with the owner key and open Inkcap from the Tourtois
desktop. Run `install-apps` again to update; each App keeps its data.

### Change it

Every installed App is also a template you can fork on your own Oyster. Fork
Inkcap into a Bonsai repository and clone it with ordinary `git`:

```sh
curl -X POST -H "Authorization: Bearer $OYSTER_OWNER_KEY" -H 'content-type: application/json' \
  -d '{"appId":"app_inkcap","name":"my-inkcap"}' \
  $OYSTER_URL/apps/bonsai/methods/apps.fork
git -c http.extraHeader="Authorization: Bearer $OYSTER_OWNER_KEY" \
  clone $OYSTER_URL/git/bonsai/my-inkcap.git
```

The reply names your fork's App id and repository. Push your edits, open the
repository in Bonsai and choose **Settings**, then **Build & install** with that
App id and your commit as `git:<sha>`. Install the Release at `inkcap` to
replace the running Inkcap, or at a new id to keep both.

To work from GitHub instead, fork this repository and point the installer at
your forks with `--repositories <base URL>` and `--ref <branch or tag>`. The
installer reads every starter App from that base, so fork them all under one
account. The Settings App's repository is called `terrarium`.

### Agent tools

Agents call Inkcap through Oyster's MCP endpoint, or at
`POST $OYSTER_URL/apps/inkcap/methods/<name>` with a key; see
[Git, keys and MCP](https://github.com/fungi-computer/oyster#connect-your-agents).

| Method                                         | What it does                                                                  |
| ---------------------------------------------- | ----------------------------------------------------------------------------- |
| `listFiles({path?, limit?, offset?})`          | Reads one page of a directory, up to 256 entries.                             |
| `readFile({path, byteOffset?, byteLength?})`   | Reads up to 128 KiB of a file as base64.                                      |
| `writeFile({path, content, expectedContent?})` | Writes UTF-8 text, optionally only if the file still holds `expectedContent`. |
| `documents.recent`                             | Lists the documents most recently opened and edited in Inkcap.                |

Paths are absolute and cannot contain `..`. A read-only attachment cannot write,
and the host picks the Computer: no argument selects one.

### Build and check

Inkcap is a React App built with Vite. The file tree and editor come from
`@pierre/trees` and `@pierre/diffs`, and the controls from
[Caps](https://github.com/fungi-computer/caps).

```sh
pnpm install
pnpm build
pnpm typecheck
pnpm test
```

[src/InkcapApp.tsx](src/InkcapApp.tsx) owns the tabs, the selected Computer and
the close checks. [src/useFileDocument.ts](src/useFileDocument.ts) owns each
draft, its saved baseline and conflict recovery. The agent tools are in
[backend/methods.ts](backend/methods.ts), and [package.json](package.json)
declares the permissions the App asks for.

### License

MIT. See [LICENSE](LICENSE).

## This repository

This repository is generated from the App's directory in the Fungi monorepo
for each release. Its `@fungi.computer` dependencies are pinned to their
published versions and `pnpm-lock.yaml` resolves them from npm, so
`pnpm install --frozen-lockfile` and `pnpm build` work here, and
`oyster install-apps` builds it. The App's tests share fixtures with the
rest of the monorepo, so they run there and are not part of this repository.
