// Frame-by-frame recorder. Connects to the browser.js session, drives the app with
// Playwright, captures annotated frames (a spotlight on the marked element and a caption bar),
// checks what each outcome caption claims, and builds an MP4 with ffmpeg plus checks.png, a
// contact sheet of the outcome frames.
//
//   const rec = require('<skill>/lib/recorder.js');
//   const r = await rec.start({ outDir: '/tmp/video/frames' });   DRY=1: checks only, no capture
//   const page = r.page;
//   await r.title('Before: <what is broken>', ['line', 'line']);
//   await r.step(page, page.getByRole('button', { name: 'Save' }), 'Save the form');
//   await r.check(page.locator('#error'), { text: 'is required' }, { label: 'error shown' });
//   await r.frame(page, 'The error explains what is missing', { mark: page.locator('#error'), kind: 'fixed' });
//   await r.finish('/tmp/video/after.mp4');
//
// Kinds of frame: step (dark), bug/fixed (BUG, FIXED) for a bug fix, current/new (TODAY, NEW)
// for a feature, result (RESULT) for an explainer. Only outcome kinds go to the contact sheet.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadPlaywright, config } = require('./playwright.js');
const { describe } = require('./inspect.js');

const { chromium } = loadPlaywright();
const { width: WIDTH, height: HEIGHT } = config;
const MOBILE = WIDTH < 700;
const BAR = MOBILE ? 170 : 140;
const COLORS = { step: '#1f2937', bug: '#ff2d55', fixed: '#16a34a', current: '#475569', new: '#16a34a', result: '#2563eb' };
const TAGS = { bug: 'BUG', fixed: 'FIXED', current: 'TODAY', new: 'NEW', result: 'RESULT' };

async function connect() {
  const url = `http://127.0.0.1:${config.cdpPort}`;
  const browser = await chromium.connectOverCDP(url).catch(() => {
    throw new Error(`No browser session at ${url}. Start it first: node lib/browser.js (in the background).`);
  });
  const context = browser.contexts()[0];
  const page = context.pages()[0] || await context.newPage();
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  return { browser, context, page };
}

function checks(outDir) {
  async function fail(page, label, detail) {
    const shot = path.join(outDir || os.tmpdir(), 'check-failed.png');
    await page.screenshot({ path: shot }).catch(() => {});
    const summary = await describe(page).catch(() => '(page summary unavailable)');
    throw new Error(`CHECK FAILED: ${label}\n${detail}\nscreenshot ${shot}\n${summary}`);
  }

  async function assess(locator, expected) {
    const target = locator.first();
    const visible = await target.isVisible().catch(() => false);
    if (expected.visible === false) return visible ? ['is visible'] : [];
    if (!visible) return ['is not visible'];
    const failures = [];
    if (expected.text !== undefined) {
      const text = await target.innerText();
      const matches = expected.text instanceof RegExp ? expected.text.test(text) : text.includes(expected.text);
      if (!matches) failures.push(`text is ${JSON.stringify(text.replace(/\s+/g, ' ').slice(0, 200))}`);
    }
    if (expected.value !== undefined && await target.inputValue() !== expected.value) failures.push(`value is ${JSON.stringify(await target.inputValue())}`);
    if (expected.disabled === true && !(await target.isDisabled())) failures.push('is enabled');
    if (expected.enabled === true && await target.isDisabled()) failures.push('is disabled');
    return failures;
  }

  async function check(locator, expected = {}, { label = JSON.stringify(expected), timeout = 5000 } = {}) {
    const deadline = Date.now() + timeout;
    let failures = await assess(locator, expected);
    while (failures.length && Date.now() < deadline) {
      await locator.page().waitForTimeout(200);
      failures = await assess(locator, expected);
    }
    if (failures.length) await fail(locator.page(), label, `expected ${JSON.stringify(expected, (key, value) => value instanceof RegExp ? String(value) : value)}, but it ${failures.join(', ')}`);
    console.log(`✓ ${label}`);
  }

  async function checkThat(page, label, probe, { timeout = 5000 } = {}) {
    const deadline = Date.now() + timeout;
    let result = await probe();
    while (!result.ok && Date.now() < deadline) {
      await page.waitForTimeout(250);
      result = await probe();
    }
    if (!result.ok) await fail(page, label, `actual: ${JSON.stringify(result.actual)}`);
    console.log(`✓ ${label}`);
  }

  return { check, checkThat };
}

function dryRecorder(page, outDir) {
  const { check, checkThat } = checks(outDir);
  const wait = ms => page.waitForTimeout(Math.max(300, Math.round(ms * 0.4)));
  let stepNumber = 0;
  const log = (kind, caption) => {
    stepNumber += 1;
    console.log(`· ${TAGS[kind] || `STEP ${stepNumber}`} ${caption}`);
  };
  return {
    page,
    dry: true,
    wait,
    check,
    checkThat: (label, probe, options) => checkThat(page, label, probe, options),
    async frame(target, caption, { kind = 'step' } = {}) {
      log(kind, caption);
    },
    async step(target, locator, caption, { wait: ms = 1200, button } = {}) {
      log('step', caption);
      await locator.click(button ? { button } : {});
      await wait(ms);
    },
    async title(heading) {
      console.log(`# ${heading}`);
    }
  };
}

async function start({ outDir, dry = process.env.DRY === '1' }) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const session = await connect();
  const page = await session.context.newPage();
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  page.on('dialog', dialog => dialog.accept());
  await page.goto(config.appUrl, { waitUntil: 'networkidle' });

  if (dry) {
    return {
      ...dryRecorder(page, outDir),
      context: session.context,
      async finish() {
        await page.close();
        await session.browser.close();
        console.log('DRY RUN OK');
        return { dry: true };
      }
    };
  }

  const { check, checkThat } = checks(outDir);
  const compositor = await session.context.newPage();
  await compositor.setViewportSize({ width: WIDTH, height: HEIGHT + BAR });
  const frames = [];
  let stepNumber = 0;

  async function save(html, seconds, kind, caption) {
    await compositor.setContent(html);
    const size = await compositor.evaluate(() => ({ width: document.body.scrollWidth, height: document.body.scrollHeight }));
    if (size.width > WIDTH || size.height > HEIGHT + BAR) {
      throw new Error(`"${caption}" does not fit the ${WIDTH}x${HEIGHT + BAR}px frame: shorten it.`);
    }
    const file = path.join(outDir, `${String(frames.length + 1).padStart(3, '0')}.png`);
    await compositor.screenshot({ path: file, clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT + BAR } });
    frames.push({ file, seconds, kind, caption });
  }

  async function drawMarks(target, marks) {
    const boxes = [];
    for (const mark of marks) {
      const box = await mark.boundingBox();
      if (box) boxes.push(box);
    }
    if (!boxes.length) return;
    await target.evaluate(boxes => {
      const ns = 'http://www.w3.org/2000/svg';
      const node = (name, attrs) => {
        const element = document.createElementNS(ns, name);
        Object.entries(attrs).forEach(([key, value]) => element.setAttribute(key, value));
        return element;
      };
      const hole = (box, attrs) => node('rect', { x: box.x - 3, y: box.y - 3, width: box.width + 6, height: box.height + 6, rx: 8, ...attrs });
      const { innerWidth: width, innerHeight: height } = window;
      const svg = node('svg', { class: '__rec_mark', width, height });
      Object.assign(svg.style, { position: 'fixed', left: '0', top: '0', zIndex: 2147483647, pointerEvents: 'none' });
      const mask = node('mask', { id: '__rec_spotlight' });
      mask.appendChild(node('rect', { width, height, fill: 'white' }));
      boxes.forEach(box => mask.appendChild(hole(box, { fill: 'black' })));
      const defs = node('defs', {});
      defs.appendChild(mask);
      svg.appendChild(defs);
      svg.appendChild(node('rect', { width, height, fill: 'rgba(0,0,0,0.45)', mask: 'url(#__rec_spotlight)' }));
      boxes.forEach(box => svg.appendChild(hole(box, { fill: 'none', stroke: 'rgba(255,45,85,0.6)', 'stroke-width': 2 })));
      document.body.appendChild(svg);
    }, boxes);
  }

  const clearMarks = target => target.evaluate(() => document.querySelectorAll('.__rec_mark').forEach(element => element.remove()));

  async function frame(target, caption, { mark, seconds = 3, kind = 'step' } = {}) {
    const marks = mark ? [].concat(mark) : [];
    await clearMarks(target);
    if (marks.length === 1) await marks[0].scrollIntoViewIfNeeded().catch(() => {});
    await drawMarks(target, marks);
    await target.waitForTimeout(250);
    const shot = await target.screenshot();
    await clearMarks(target);

    stepNumber += 1;
    const tag = TAGS[kind] || `STEP ${stepNumber}`;
    const bar = MOBILE
      ? 'flex-direction:column;justify-content:center;gap:6px;padding:14px 20px'
      : 'align-items:center;gap:28px;padding:0 40px';
    await save(`
      <html><body style="margin:0;font-family:-apple-system,Helvetica,Arial,sans-serif">
        <img src="data:image/png;base64,${shot.toString('base64')}" style="display:block;width:${WIDTH}px;height:${HEIGHT}px">
        <div style="background:${COLORS[kind]};color:white;height:${BAR}px;box-sizing:border-box;display:flex;${bar}">
          <div style="font-weight:800;font-size:${MOBILE ? 16 : 26}px;letter-spacing:1px;background:rgba(255,255,255,.18);padding:${MOBILE ? '4px 10px' : '10px 16px'};border-radius:8px;white-space:nowrap;align-self:${MOBILE ? 'flex-start' : 'auto'}">${tag}</div>
          <div style="font-size:${MOBILE ? 17 : 31}px;line-height:1.3;min-width:0;overflow-wrap:anywhere;flex:1">${caption}</div>
        </div>
      </body></html>`, seconds, kind, caption);
  }

  async function step(target, locator, caption, { seconds = 2.5, wait = 1200, button } = {}) {
    await frame(target, caption, { mark: locator, seconds });
    await locator.click(button ? { button } : {});
    await target.waitForTimeout(wait);
  }

  async function title(heading, lines = [], seconds = 6) {
    await save(`
      <html><body style="margin:0;width:${WIDTH}px;height:${HEIGHT + BAR}px;background:#111827;color:white;font-family:-apple-system,Helvetica,Arial,sans-serif;display:flex;flex-direction:column;justify-content:center;padding:0 ${MOBILE ? 28 : 120}px;box-sizing:border-box">
        <div style="font-size:${MOBILE ? 30 : 64}px;font-weight:800;margin-bottom:${MOBILE ? 20 : 40}px;line-height:1.25;overflow-wrap:anywhere">${heading}</div>
        ${lines.map(line => `<div style="font-size:${MOBILE ? 17 : 34}px;line-height:1.5;color:#d1d5db;overflow-wrap:anywhere">${line}</div>`).join('')}
      </body></html>`, seconds, 'title', heading);
  }

  async function contactSheet() {
    const outcomes = frames.filter(f => f.kind in TAGS);
    if (!outcomes.length) return null;
    const columns = MOBILE ? 4 : 2;
    const cell = MOBILE ? WIDTH : WIDTH / 2;
    const cellHeight = Math.round((cell * (HEIGHT + BAR)) / WIDTH);
    const images = outcomes.map(f => `<img src="data:image/png;base64,${fs.readFileSync(f.file).toString('base64')}" style="width:${cell}px;height:${cellHeight}px;display:block">`).join('');
    await compositor.setViewportSize({ width: cell * columns, height: Math.ceil(outcomes.length / columns) * cellHeight });
    await compositor.setContent(`<html><body style="margin:0;display:grid;grid-template-columns:repeat(${columns},${cell}px)">${images}</body></html>`);
    const file = path.join(outDir, 'checks.png');
    await compositor.screenshot({ path: file, fullPage: true });
    return file;
  }

  async function finish(videoPath) {
    const sheet = await contactSheet();
    await compositor.close();
    await page.close();
    await session.browser.close();
    const list = path.join(outDir, 'list.txt');
    fs.writeFileSync(list, frames.map(f => `file '${f.file}'\nduration ${f.seconds}\n`).join('') + `file '${frames[frames.length - 1].file}'\n`);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list,
      '-vf', 'fps=30,pad=ceil(iw/2)*2:ceil(ih/2)*2,format=yuv420p', '-c:v', 'libx264', '-crf', '20', '-movflags', '+faststart', videoPath]);
    return { videoPath, contactSheet: sheet, frames: frames.length, seconds: frames.reduce((sum, f) => sum + f.seconds, 0) };
  }

  return {
    context: session.context,
    page,
    dry: false,
    wait: ms => page.waitForTimeout(ms),
    frame,
    step,
    title,
    check,
    checkThat: (label, probe, options) => checkThat(page, label, probe, options),
    finish
  };
}

module.exports = { connect, start, dryRecorder };
