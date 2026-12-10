# screen-recordings

A Claude Code skill that records **Before/After videos of a web app change** (or a video of a
bug) for a pull request. It drives your local app with Playwright, captures annotated frames
(a spotlight on each clicked element plus a caption bar), checks every outcome caption
against the page before capturing it, and stitches the frames into an MP4 with ffmpeg.

It works with any web app that runs locally. It has no framework-specific code.

## What you get

- `before.mp4` / `after.mp4`: title cards, click-by-click steps, and outcome frames tagged
  BUG / FIXED (bug fix), TODAY / NEW (feature) or RESULT (explainer).
- `checks.png`: a contact sheet of the outcome frames, for reviewing the video at a glance.
- A dry run mode (`DRY=1`) that runs the whole flow with its checks and no capture, in
  seconds.

## Requirements

- Node 18+
- Playwright with Chromium, in the project or globally:
  `npm i -D playwright && npx playwright install chromium`
- ffmpeg: `brew install ffmpeg` (macOS) or `apt install ffmpeg`

## Install

Copy this folder into the project as a skill, or into your user skills to use it everywhere:

```bash
# one project (shared with the team through the repo)
cp -R screen-recordings-skill <project>/.claude/skills/screen-recordings

# every project on your machine
cp -R screen-recordings-skill ~/.claude/skills/screen-recordings
```

Then type `/screen-recordings <PR number or description>` in Claude Code.

## Configuration

Everything is set with environment variables:

| Variable | Default | Meaning |
|---|---|---|
| `APP_URL` | `http://localhost:3000` | Where the app runs. The browser opens it at start. |
| `WIDTH` / `HEIGHT` | `1600` / `1000` | Viewport in CSS px. Below 700 wide, the caption bar uses the mobile layout. |
| `CDP_PORT` | `9333` | Port of the long-lived browser session. |
| `PLAYWRIGHT_PATH` | (auto) | Path to Playwright, if it isn't found in the project's `node_modules`. |
| `HEADED` | unset | `1` shows the browser window. |
| `DRY` | unset | `1` runs a scenario with its checks and no capture. |

Use the same `WIDTH`/`HEIGHT` for the browser, the probes and the scenario.

## Using it by hand

```bash
SKILL=.claude/skills/screen-recordings
export APP_URL=http://localhost:3000

# 1. One browser session for the whole task (leave it running)
node $SKILL/lib/browser.js &

# 2. Explore from the current page state; prints forms, buttons and errors
node $SKILL/lib/probe.js --goto $APP_URL/login
node $SKILL/lib/probe.js -e "await page.getByLabel('Email').fill('a@b.c')"

# 3. Write a scenario from the template, dry-run it, then record it
cp $SKILL/examples/scenario.template.js /tmp/scenario.js
DRY=1 WORK_DIR=/tmp/video node /tmp/scenario.js
MODE=after WORK_DIR=/tmp/video node /tmp/scenario.js
```

If you copy the template out of the skill, change its `require` to the absolute path of
`lib/recorder.js`.

## Recorder API

```js
const rec = require('<skill>/lib/recorder.js');
const r = await rec.start({ outDir: '/tmp/video/frames' });
const page = r.page;                                   // a Playwright Page

await r.title('Before: the form fails silently', ['Sign in with an empty password']);
await r.step(page, locator, 'Click Sign in');          // marks, captures, then clicks
await r.check(locator, { text: 'is required' });       // also value, visible, enabled, disabled
await r.checkThat('two rows', async () => ({ ok: rows === 2, actual: rows }));
await r.frame(page, 'The error is shown', { mark: locator, kind: 'fixed', seconds: 5 });
await r.wait(1000);                                    // shortened in dry runs
const { videoPath, contactSheet } = await r.finish('/tmp/video/after.mp4');
```

`kind` is `step` (default), `bug`, `fixed`, `current`, `new` or `result`. `mark` takes a
locator or an array of locators. A failed check stops the run and prints the page summary and
the path of a screenshot.

## Files

```text
SKILL.md                        instructions Claude follows
lib/browser.js                  long-lived Chromium session (CDP)
lib/probe.js                    run actions from the current state, print a page summary
lib/recorder.js                 frames, checks, dry run, MP4 and contact sheet
lib/inspect.js                  the page summary (forms, buttons, errors)
lib/playwright.js               finds Playwright, reads the settings
examples/scenario.template.js   a Before/After scenario to start from
```

## Adapting it to a project

Add project helpers next to your scenarios (logging in, seeding data, reaching a screen),
and add the things you learn while recording to a "Gotchas" section in `SKILL.md`. Then the
next recording starts from them instead of exploring again.
