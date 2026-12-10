// Text summary of the page: visible forms with their values, buttons and links with
// enabled/disabled, and error messages. Faster and more precise to read than a screenshot,
// so probes and failed checks print it.

async function describe(page) {
  const summary = await page.evaluate(() => {
    const isVisible = element => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    };
    const clean = value => (value || '').trim().replace(/\s+/g, ' ').slice(0, 70);

    const forms = [...document.querySelectorAll('form')].filter(isVisible).map(form => ({
      id: form.id,
      inputs: [...form.querySelectorAll('input, select, textarea')]
        .filter(input => input.type !== 'hidden' && isVisible(input))
        .map(input => ({
          id: input.id || input.name,
          value: ['checkbox', 'radio'].includes(input.type) ? input.checked : clean(input.value),
          disabled: input.disabled
        }))
    }));

    const seen = new Set();
    const buttons = [...document.querySelectorAll('button, a[href], [role=button]')]
      .filter(isVisible)
      .map(element => ({
        id: element.id,
        text: clean(element.innerText || element.value || element.getAttribute('aria-label') || element.title),
        disabled: element.disabled === true || element.getAttribute('aria-disabled') === 'true'
      }))
      .filter(button => {
        const key = `${button.id}|${button.text}`;
        if ((!button.text && !button.id) || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 120);

    const errors = [...document.querySelectorAll('[role=alert], [aria-invalid=true], .error, .invalid-feedback')]
      .filter(isVisible)
      .map(element => clean(element.innerText))
      .filter(Boolean);

    return { url: location.href, forms, buttons, errors: [...new Set(errors)] };
  });

  const lines = [`URL ${summary.url}`];
  if (summary.errors.length) lines.push(`ERRORS ${summary.errors.join(' | ')}`);
  for (const form of summary.forms) {
    const inputs = form.inputs.map(input => `${input.id}=${JSON.stringify(input.value)}${input.disabled ? ' (disabled)' : ''}`);
    lines.push(`FORM #${form.id || '?'}: ${inputs.join(', ')}`);
  }
  const buttons = summary.buttons.map(button => `[${button.text || '·'}]${button.id ? `#${button.id}` : ''}${button.disabled ? ' (disabled)' : ''}`);
  lines.push(`BUTTONS ${buttons.join('  ')}`);
  return lines.join('\n');
}

module.exports = { describe };
