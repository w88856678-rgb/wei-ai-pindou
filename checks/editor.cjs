const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  cp = require('node:child_process');
(async () => {
  const server = cp.spawn(
    'python3',
    [
      '-u',
      '-m',
      'http.server',
      '0',
      '--bind',
      '127.0.0.1',
      '--directory',
      require('node:path').resolve(__dirname, '..'),
    ],
    { stdio: ['ignore', 'pipe', 'ignore'] },
  );
  const port = await new Promise((resolve) =>
    server.stdout.once('data', (d) => resolve(d.toString().match(/port (\d+)/)[1])),
  );
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.TEST_CHROMIUM || undefined,
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1640, height: 960 }, locale: 'zh-CN' });
    page.setDefaultTimeout(4200);
    const errors = [],
      dialogs = [];
    page.on('pageerror', (e) => errors.push(e.message));
    let yes = true;
    page.on('dialog', async (d) => {
      dialogs.push(d.message());
      await (yes ? d.accept() : d.dismiss());
    });
    await page.goto('http://127.0.0.1:' + port);
    const input = page.locator('input[accept*="json"]');
    await input.waitFor({ state: 'attached' });
    const key = 'perler-beads-generator:draft';
    await page.waitForFunction((k) => !!localStorage.getItem(k), key);
    const read = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
    const fixture = { width: 78, height: 78, cells: Array(78 * 78).fill(null), name: 'sample' };
    fixture.cells[0] = 'A1';
    const hidden = Array(78 * 78).fill(null);
    hidden[78 * 78 - 1] = 'B1';
    fixture.layers = [
      { id: 'base', name: 'base', cells: fixture.cells },
      { id: 'hidden', name: 'second', visible: false, locked: true, cells: hidden },
    ];
    const load = async (data) => {
      await input.setInputFiles({
        name: 'sample.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(data)),
      });
      await page.waitForTimeout(140);
    };
    await load(fixture);
    const imported = await read();
    assert.equal(imported.cells[0], 'mard-a1');
    assert.equal(imported.layers[1].cells[78 * 78 - 1], 'mard-b1');
    await page.getByRole('tab', { name: /图层/ }).first().click();
    assert.equal(await page.locator('.mini-icon-toggle.danger:disabled').count(), 1);
    const solo = page.locator('.layer-solo-toggle');
    const layerButtons = page.locator('.layer-main-static .layer-title-row span');
    await solo.click();
    await layerButtons.first().click();
    await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).activeLayerId === 'hidden', key);
    assert.deepEqual((await read()).cells, imported.cells);
    await page.reload();
    await page.getByRole('tab', { name: /图层/ }).first().click();
    assert.equal(await solo.getAttribute('aria-pressed'), 'true');
    await solo.click();
    assert.deepEqual((await read()).layers, imported.layers);
    assert.deepEqual((await read()).cells, imported.cells);
    await layerButtons.last().click();
    // Explicit visibility edits made in solo mode must survive leaving it.
    await solo.click();
    await page.locator('.visibility-toggle').first().click();
    await solo.click();
    assert.equal((await read()).layers[1].visible, true);
    await load(fixture);
    console.log('solo preview keeps saved visibility, manual changes and composite across reload: OK');
    await page.getByRole('tab', { name: '调整', exact: true }).click();
    const brightness = page.locator('.adjustment-range input').first();
    const reset = page.locator('.adjustment-actions button');
    const undo = page.locator('.history-action').first();
    await brightness.press('Home');
    await brightness.press('ArrowRight');
    await reset.click();
    assert.deepEqual((await read()).layers, imported.layers);
    await brightness.press('Home');
    const adjusted = (await read()).layers;
    assert.notDeepEqual(adjusted, imported.layers);
    await page.locator('.clear-action').click();
    assert.equal(await reset.isDisabled(), true);
    assert.equal(await brightness.inputValue(), '0');
    await brightness.press('End');
    assert.equal((await read()).layers[0].cells.some(Boolean), false);
    await undo.click();
    assert.equal(await reset.isDisabled(), true);
    await undo.click();
    assert.deepEqual((await read()).layers, adjusted);
    await page.locator('.history-action').last().click();
    assert.equal((await read()).layers[0].cells.some(Boolean), false);
    await load(fixture);
    console.log('slider reset, clear, fresh adjustment, undo and redo keep the right cells: OK');
    const size = page.locator('select.canvas-preset-select');
    const crop = async () => {
      await size.selectOption('52 * 52');
      await page.waitForTimeout(130);
    };
    await crop();
    assert.equal((await read()).width, 78);
    yes = false;
    await page.locator('button.primary-action.project-action-button').first().click();
    assert.equal((await read()).width, 78);
    assert.match(dialogs.at(-1), /新建/);
    yes = true;
    fixture.layers[1].locked = false;
    await load(fixture);
    yes = false;
    await crop();
    assert.match(dialogs.at(-1), /1 颗/);
    assert.equal((await read()).width, 78);
    yes = true;
    await crop();
    assert.equal((await read()).width, 52);
    await page.locator('button.primary-action.project-action-button').first().click();
    await page.waitForTimeout(150);
    assert.equal((await read()).width, 52);
    console.log('legacy colors, locked delete, locked crop, crop cancel/apply, reset cancel/apply OK');
    const img = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 16;
      canvas.height = 16;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'blue';
      ctx.fillRect(2, 2, 12, 12);
      return canvas.toDataURL();
    });
    const upload = () => page
      .locator('input[accept*="image/png"]')
      .first()
      .setInputFiles({
        name: 'fixture.png',
        mimeType: 'image/png',
        buffer: Buffer.from(img.split(',')[1], 'base64'),
      });
    await load(fixture);
    await page.getByRole('tab', { name: '生成', exact: true }).click();
    const width = page.locator('.generator-section [aria-label="Output width"]');
    const run = page.locator('.regenerate-button');
    const notice = (part) => page.waitForFunction(
      (text) => document.querySelector('.status-section strong')?.textContent.includes(text), part,
    );
    const beforeImage = await read();
    await width.fill('181');
    await upload();
    await notice('8 到 180');
    await width.fill('7.5');
    await run.click();
    assert.deepEqual(await read(), beforeImage);
    await width.fill('78');
    await notice('可编辑图案已生成');
    assert.ok((await read()).layers[0].cells.filter(Boolean).length > 1);
    await width.fill('79');
    await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).width === 79, key);
    await page.getByRole('tab', { name: /图层/ }).first().click();
    await layerButtons.first().click();
    await page.getByRole('tab', { name: '生成', exact: true }).click();
    const selected = await read();
    assert.equal(selected.activeLayerId, 'hidden');
    await width.fill('80');
    await notice('若要替换当前层');
    assert.deepEqual(await read(), selected);
    await run.click();
    await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).width === 80, key);
    assert.ok((await read()).layers[1].cells.filter(Boolean).length > 1);
    await undo.click();
    assert.deepEqual((await read()).layers, selected.layers);
    await undo.click();
    assert.deepEqual((await read()).layers, beforeImage.layers);
    await page.reload();
    await input.waitFor({ state: 'attached' });
    assert.deepEqual((await read()).layers, beforeImage.layers);
    console.log('valid size edits, invalid size, layer switch, manual regenerate and undo: OK');
    // Simulate an image decoding after the user has changed projects. The pixels are generated in this fixture.
    await page.evaluate(() => {
      const Native = window.Image;
      window.Image = class extends Native {
        set src(value) {
          const finish = this.onload;
          this.onload = () => {
            window.finishTestImage = () => finish.call(this);
          };
          super.src = value;
        }
        get src() {
          return super.src;
        }
      };
    });
    await upload();
    await page.waitForFunction(() => typeof window.finishTestImage === 'function');
    await load(fixture);
    const snap = await read();
    await page.evaluate(() => window.finishTestImage());
    await page.waitForTimeout(800);
    assert.deepEqual(await read(), snap);
    assert.deepEqual(errors, []);
    console.log('delayed image after later JSON restore ignored: OK');
  } finally {
    await browser.close();
    server.kill();
  }
})().catch((e) => {
  console.error(e.stack.slice(0, 600));
  process.exitCode = 1;
});
