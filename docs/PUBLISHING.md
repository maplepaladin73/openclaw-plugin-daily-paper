# Publishing checklist (needs Rob's go)

Nothing here has been run yet. Each external action (creating a public repo, pushing, publishing a package, posting to DEV) needs Rob's explicit approval.

## 1. Pre-flight (safe, local)

- [x] `npm run build`
- [x] `npm test` (47 tests)
- [x] `npm run plugin:validate` → "Plugin daily-paper is valid."
- [x] `openclaw plugins lint --root .` → complete (only a typebox codegen warning)
- [x] `node dist/cli-standalone.js demo --dir /tmp/dp-demo` → PNG renders
- [x] Grep for real family data → none (only the author name/copyright, the fictional Maplewood demo, and `Ottawa` removed from docs examples)
- [x] `npm pack --dry-run` → 117 files, ~25.5 MB packed incl. 50-image stock library
- [x] `node dist/cli-standalone.js stock --list` → 50 images (10 hero, 13 story, 11 outing, 16 doodle)

## 2. GitHub

Repo is a local git repo at `projects/daily-paper`, commit `3a30b63` (plus later doc commits), branch `main`. `dist/` is gitignored.

```bash
# after Rob approves public visibility
gh repo create maplepaladin73/openclaw-plugin-daily-paper --public \
  --description "Daily Paper — a family newspaper press for OpenClaw" \
  --source . --remote origin --push
```

- Confirm the account/org name first (`gh auth status`).
- Add topics: `openclaw`, `openclaw-plugin`, `newspaper`, `family`, `ai-agent`.
- Put the sample image at the top of the README? It is already linked as `docs/sample-edition.png`; add an inline `<img>` line if desired.
- Tag `v0.1.8` once published. Release history: 0.1.0 the initial package; 0.1.1 verify + containment; 0.1.2 dropped generic tools from the editorial wave; 0.1.4 removed the host art agent and capped ComfyUI downloads; 0.1.5 bound tools to the configured paper dir and made session scanning opt-in; 0.1.6 fixed the install command, stock-art holiday matching, `defaultDir` wiring, calendar discovery honesty, and the least-privilege press wave; 0.1.7 added PDF delivery, two-page layout, Together This Week / Before You Go / Mindful sections, and enforced run-sheet rules; 0.1.8 credits Christopher Owen's spark-ds41f engine.

## 3. ClawHub

From the OpenClaw docs (`plugins/manage-plugins.md`):

```bash
npm i -g clawhub
clawhub login
clawhub package publish ./ --dry-run
clawhub package publish ./
```

Check first whether `plugin:build` metadata is required by ClawHub validation for a full plugin (the SDK `plugins build` step reports "plugin entry does not expose tool or feature authoring metadata" for `definePluginEntry`; `plugins validate` passes). If ClawHub requires build metadata, read `docs/plugins/building-plugins.md` and `docs/clawhub/publishing.md` before publishing.

## 4. DEV submission

- Create the post from `docs/SUBMISSION.md`, replacing `[REPO_URL]`, `[VIDEO_URL]`, `[CLAWHUB_URL]`.
- Title suggestion: "Daily Paper: a family newspaper press for OpenClaw".
- Tags: follow the challenge's required tags (`openclawchallenge`, `workshopwonders` / check the challenge page for the exact list).
- Fill the challenge submission form (link the DEV post and repo). Deadline: **December 23, 2026, 11:59 PM PST**.
- The optional Agent Session upload: not needed unless we want the build transcript included; if used, redact personal paths/messages.

## 5. Live install on the home OpenClaw (optional, separate approval)

```bash
openclaw plugins install path:<path-to-daily-paper>   # e.g. the repo checkout
openclaw daily-paper discover
openclaw daily-paper demo
```

Then, only on Rob's go, wire the real inputs (calendar command or `calendar.json`, todos, shopping, holiday planner, delivery channel/target) into a new paper directory such as `~/.openclaw/daily-paper`, dry-run one edition, and only then:

```bash
openclaw daily-paper install --register
```

Do not register cron jobs before a real-data dry-run looks right. Do not enable delivery to a group chat without Rob's approval of the target.
