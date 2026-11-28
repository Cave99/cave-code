// readField: persisted state is what the user sees (checked, selected...), not
// the raw `.value` (a checkbox's value is "on" either way). Real Chromium.
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, type Browser, type Page } from 'playwright';
import { readField, readFields } from '../core/fields.ts';

let browser: Browser;
let page: Page;
before(async () => { browser = await chromium.launch(); page = await browser.newPage(); });
after(async () => { await browser.close(); });

const HTML = `
<label><input type="checkbox" name="alerts"> Email alerts</label>
<label><input type="radio" name="plan" value="free" checked> Free</label><label><input type="radio" name="plan" value="pro"> Pro</label>
<label>Region <select><option>Victoria</option><option selected>NSW</option></select></label>
<label>Tags <select multiple><option selected>a</option><option>b</option><option selected>c</option></select></label>
<label>Name <input value="Ada"></label>
<label>Notes <textarea>hi</textarea></label>
<div role="switch" aria-checked="true" aria-label="Dark mode" tabindex="0">on</div>
<button aria-pressed="false">Bold</button>
<h1>Title text</h1>`;

test('checkbox state, not value: a revert is visible even though value stays "on"', async () => {
  await page.setContent(HTML);
  assert.deepEqual(await readField(page, 'checkbox "Email alerts"'), { checked: false });
  await page.getByRole('checkbox', { name: 'Email alerts' }).check();
  assert.deepEqual(await readField(page, 'checkbox "Email alerts"'), { checked: true });
  assert.equal(await page.getByRole('checkbox', { name: 'Email alerts' }).inputValue(), 'on', 'the old reader saw only this');
  await page.evaluate(() => { const i = document.querySelector('input[type=checkbox]') as HTMLInputElement; i.indeterminate = true; });
  assert.deepEqual(await readField(page, 'checkbox "Email alerts"'), { checked: 'mixed' });
});

test('radios, selects (single and multiple), text inputs, ARIA widgets, plain elements', async () => {
  await page.setContent(HTML);
  assert.deepEqual(await readFields(page, ['radio "Free"', 'radio "Pro"', 'combobox "Region"', 'listbox "Tags"', 'textbox "Name"', 'textbox "Notes"', 'switch "Dark mode"', 'button "Bold"', 'heading "Title text"']), {
    'radio "Free"': { checked: true },
    'radio "Pro"': { checked: false },
    'combobox "Region"': { options: ['NSW'] },
    'listbox "Tags"': { options: ['a', 'c'] },
    'textbox "Name"': 'Ada',
    'textbox "Notes"': 'hi',
    'switch "Dark mode"': { checked: true, value: 'on' },
    'button "Bold"': { pressed: false, value: 'Bold' },
    'heading "Title text"': 'Title text',
  });
});

test('absent targets read as null; malformed targets throw', async () => {
  await page.setContent(HTML);
  assert.equal(await readField(page, 'checkbox "Nope"'), null);
  await assert.rejects(readField(page, 'div.cls'), /bad persist target/);
});
