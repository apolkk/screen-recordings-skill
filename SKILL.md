---
name: screen-recordings
description: 'Record Before/After videos of a web app change, or a bug video, with Playwright and ffmpeg: annotated frames (spotlight on the clicked element, caption bar), every outcome caption checked against the page, a fast dry run, and a contact sheet of the outcome frames. Use when asked for "screen recordings", "before and after videos", "record the PR", or a video of a bug.'
---

# /screen-recordings

Invoking this skill is the user's request to drive a browser against their local app.

Files, relative to this skill's directory (`<skill>`):
- `lib/browser.js`: one long-lived Chromium session that everything connects to over CDP.
- `lib/probe.js`: runs a few actions from the page's current state and prints a text summary
  of the page (forms with values, buttons with enabled/disabled, errors).
- `lib/recorder.js`: `title`, `step`, `frame`, `check`, `checkThat`, `finish`.
- `examples/scenario.template.js`: the shape of a scenario.

Settings come from environment variables: `APP_URL` (default `http://localhost:3000`),
`WIDTH`/`HEIGHT` (viewport, default 1600x1000), `CDP_PORT` (9333) and `PLAYWRIGHT_PATH`.
Use the same `WIDTH`/`HEIGHT` for `browser.js`, the probes and the scenario.

## 1. Write the scenario

- Read the change: the PR description and diff (`gh pr view <n>`, `gh pr diff <n>`), and its
  ticket if there is one. Write a numbered scenario in the chat: setup, each click, and for each
  outcome what Before shows and what After shows.
- Frame it as a **bug fix** (`bug` → `fixed` frames) or a **feature** (`current` → `new`), or
  as an explainer (`result`). Caption only what the change touches.
- Without test steps in the PR, send the scenario (6 lines at most) and wait for a go-ahead.
- Reach every state the way a user would. Do not skip steps with shortcuts the user would not have.

## 2. Prepare

- The app must be running at `APP_URL`. If the user's own server holds the port, ask before
  stopping it. Do not change git state the user did not ask for. Ask once before switching
  branches, and put them back at the end.
- Start the browser in the background and wait for its `ready` line:
  `node <skill>/lib/browser.js`.

## 3. Explore with probes, not replays

- `node <skill>/lib/probe.js --goto <url>`, then `-e "<a few actions>"`. Each probe continues
  where the last one left off. Read the text summary. Ask for `--shot` only for layout questions.
- A full replay costs 30–60 s, so never replay a flow to answer something a probe can answer.

## 4. Script, dry run, record

1. Copy the template to a scratch directory and write the flow. Before every outcome frame,
   assert what its caption claims with `r.check(locator, { text | value | visible | enabled | disabled })`
   or `r.checkThat(label, async () => ({ ok, actual }))`.
2. `DRY=1 WORK_DIR=<dir> node scenario.js` until it prints `DRY RUN OK`.
3. `WORK_DIR=<dir> node scenario.js` records once.
4. Read the contact sheet (`checks.png`) and confirm that each caption says what its frame shows.

Frame durations: about 2.5 s for routine clicks, 3 s for setup, 4.5–6 s for outcomes and
6–8 s for titles. A caption that does not fit its frame stops the run, so shorten it.

## 5. Deliver

- Copy the videos to `~/Downloads/<topic>-before.mp4` and `-after.mp4`.
- Stop the browser session.
- Report:
  - where the videos are;
  - one line per outcome frame;
  - what the recording created in the app;
  - the server and branch you left running or checked out.
- Never upload or post the videos yourself. The user attaches them.
