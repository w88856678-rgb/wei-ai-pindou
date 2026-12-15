const { chromium } = require('playwright');
const cp = require('node:child_process'),
  fs = require('node:fs/promises'),
  assert = require('node:assert/strict');
(async () => {
  const py = cp.spawn(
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
  const port = await new Promise((r) =>
      py.stdout.once('data', (d) => r(d.toString().match(/port (\d+)/)[1])),
    ),
    url = 'http://127.0.0.1:' + port + '/';
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.TEST_CHROMIUM || undefined,
  });
  const errors = [];
  const key = 'perler-beads-generator:draft',
    raw = '{"width":8,"cells": [',
    sample = { width: 8, height: 8, cells: ['mard-a1', ...Array(63).fill(null)] };
  try {
    for (const mode of ['corrupt', 'blocked', 'quota', 'stale']) {
      const c = await browser.newContext({ viewport: { width: 1344, height: 845 } });
      const p = await c.newPage();
      p.setDefaultTimeout(4000);
      p.on('pageerror', (e) => errors.push(e.message));
      p.on('dialog', (d) => d.accept());
      await p.addInitScript(
        ({ mode, key, raw }) => {
          if (mode === 'corrupt') localStorage.setItem(key, raw);
          if (mode === 'blocked')
            Object.defineProperty(window, 'localStorage', {
              get() {
                throw new DOMException('Blocked', 'SecurityError');
              },
            });
        },
        { mode, key, raw },
      );
      await p.goto(url);
      await p.locator('main.app-shell').waitFor();
      const warning = p.locator('.draft-warning');
      const read = () => p.evaluate((key) => localStorage.getItem(key), key);
      const load = async () =>
        p
          .locator('input[accept*="json"]')
          .setInputFiles({
            name: 'demo.json',
            mimeType: 'application/json',
            buffer: Buffer.from(JSON.stringify(sample)),
          });
      if (mode === 'corrupt') {
        await warning.waitFor();
        assert.equal(await read(), raw);
        assert.equal(await p.locator('.project-meta [role=status]').textContent(), '自动保存暂停');
        const [dl] = await Promise.all([p.waitForEvent('download'), p.getByText('下载草稿原文').click()]);
        assert.equal(await fs.readFile(await dl.path(), 'utf8'), raw);
        assert.equal(await read(), raw);
        await load();
        await warning.waitFor({ state: 'hidden' });
        assert.deepEqual(JSON.parse(await read()).cells, sample.cells);
      } else if (mode === 'blocked') {
        await warning.waitFor();
        const [dl] = await Promise.all([p.waitForEvent('download'), p.getByText('导出当前作品').click()]);
        assert.ok(JSON.parse(await fs.readFile(await dl.path(), 'utf8')).width > 0);
      } else {
        await p.waitForFunction((k) => !!localStorage.getItem(k), key);
        const other = await c.newPage();
        await other.goto(url);
        await other.locator('main.app-shell').waitFor();
        if (mode === 'stale')
          await other.evaluate(({ key, sample }) => localStorage.setItem(key, JSON.stringify(sample)), {
            key,
            sample,
          });
        else
          await p.evaluate(() => {
            window.write = Storage.prototype.setItem;
            Storage.prototype.setItem = () => {
              throw new DOMException('quota', 'QuotaExceededError');
            };
          });
        const old = await read();
        await load();
        await warning.waitFor();
        assert.equal(await read(), old);
        assert.match(await warning.innerText(), mode === 'stale' ? /另一页面/ : /未能自动保存/);
        assert.equal(await p.locator('.project-meta [role=status]').textContent(), '自动保存暂停');
        if (mode === 'quota') {
          await p.locator('select.canvas-preset-select').selectOption('78 * 78');
          assert.equal(await read(), old);
          await p.evaluate(() => (Storage.prototype.setItem = window.write));
          await p.getByText('重试保存', { exact: true }).click();
          await warning.waitFor({ state: 'hidden' });
          assert.equal(JSON.parse(await read()).width, 78);
          assert.equal(await p.locator('.project-meta [role=status]').textContent(), '已自动保存');
        }
      }
      console.log(mode + ': PASS');
      await c.close();
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    py.kill();
  }
})().catch((e) => {
  console.error(e.stack.slice(0, 650));
  process.exitCode = 1;
});
