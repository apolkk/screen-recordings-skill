// Runs a few actions against the browser.js page from whatever state it is in, then prints a
// text summary of the page (forms, buttons, errors). Use it to explore a flow step by step
// without replaying it.
//
//   node probe.js --goto http://localhost:3000/login
//   node probe.js -e "await page.getByRole('button', { name: 'Next' }).click()"
//   node probe.js --shot /tmp/shot.png -e "..."      also save a screenshot (layout questions)
//
// `r` is a dry recorder (r.step clicks, r.frame logs, r.check asserts), so lines from a
// scenario can be pasted into a probe unchanged.

const path = require('path');
const rec = require('./recorder.js');
const { describe } = require('./inspect.js');

const args = process.argv.slice(2);
const option = name => {
  const index = args.indexOf(name);
  return index === -1 ? null : args[index + 1];
};

(async () => {
  const session = await rec.connect();
  const page = session.page;
  const r = rec.dryRecorder(page);

  try {
    if (option('--goto')) await page.goto(option('--goto'), { waitUntil: 'networkidle' });
    if (option('-e')) {
      const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
      await new AsyncFunction('page', 'context', 'r', option('-e'))(page, session.context, r);
    }
    await page.waitForTimeout(400);
  } catch (error) {
    console.log(`PROBE ERROR ${error.message.split('\n')[0]}`);
    process.exitCode = 1;
  }

  console.log(await describe(page));
  if (option('--shot')) {
    await page.screenshot({ path: path.resolve(option('--shot')) });
    console.log(`SHOT ${path.resolve(option('--shot'))}`);
  }
  process.exit();
})().catch(error => {
  console.error(error);
  process.exit(1);
});
