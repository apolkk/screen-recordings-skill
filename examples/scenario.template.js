// Template for a scenario: copy it to a scratch directory, edit the flow, then
//
//   DRY=1 WORK_DIR=/tmp/video APP_URL=http://localhost:3000 node scenario.js   checks only, fast
//   WORK_DIR=/tmp/video APP_URL=http://localhost:3000 node scenario.js         records the MP4
//
// MODE=before|after records the same flow twice: on the main branch (Before) and on the
// change's branch (After). Each outcome frame is preceded by a check of what its caption says.

const path = require('path');
const rec = require(path.join(__dirname, '..', 'lib', 'recorder.js'));

const mode = process.env.MODE || 'after';
const after = mode === 'after';
const appUrl = process.env.APP_URL || 'http://localhost:3000';

(async () => {
  const r = await rec.start({ outDir: path.join(process.env.WORK_DIR, `frames_${mode}`) });
  const page = r.page;

  await r.title(after ? 'After: the form explains the error' : 'Before: the form fails silently', [
    'Sign in with an empty password',
    'Expected: an error under the field'
  ]);

  await page.goto(`${appUrl}/login`);
  await page.getByLabel('Email').fill('someone@example.com');
  await r.step(page, page.getByRole('button', { name: 'Sign in' }), 'Submit with an empty password');

  const error = page.locator('#password-error');
  if (after) {
    await r.check(error, { text: 'Password is required' }, { label: 'error shown' });
    await r.frame(page, 'The form says the password is required', { mark: error, kind: 'fixed', seconds: 5 });
  } else {
    await r.check(error, { visible: false }, { label: 'no error' });
    await r.frame(page, 'Nothing happens: no message, the button looks dead', { kind: 'bug', seconds: 5 });
  }

  await r.title(after ? 'After: summary' : 'Before: summary', [after ? 'The error is shown under the field' : 'No feedback on a missing password'], 5);

  const result = await r.finish(path.join(process.env.WORK_DIR, `${mode}.mp4`));
  console.log(JSON.stringify(result));
})().catch(error => {
  console.error(error.message);
  process.exit(1);
});
