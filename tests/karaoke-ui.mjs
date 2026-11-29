import assert from 'node:assert/strict';

// Start npm start before running this browser regression.
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox'],
});

const rate = 8000;
const duration = 12;
const audio = Buffer.alloc(44 + rate * 2 * duration);
audio.write('RIFF');
audio.writeUInt32LE(audio.length - 8, 4);
audio.write('WAVEfmt ', 8);
audio.writeUInt32LE(16, 16);
audio.writeUInt16LE(1, 20);
audio.writeUInt16LE(1, 22);
audio.writeUInt32LE(rate, 24);
audio.writeUInt32LE(rate * 2, 28);
audio.writeUInt16LE(2, 32);
audio.writeUInt16LE(16, 34);
audio.write('data', 36);
audio.writeUInt32LE(audio.length - 44, 40);

try {
  const page = await browser.newPage({viewport: {width: 1440, height: 1000}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const first = {video_id: 'Abcdefghijk', title: 'First song', artist: 'First Artist',
    duration_seconds: duration, cover_link: '/assets/hero.png'};
  const second = {...first, video_id: 'Lmnopqrstuv', title: 'Second song'};
  const initialRecommendation = {...first, video_id: 'WxYz0123456', title: 'Initial recommendation'};
  const lines = [
    {start: 0, end: 1450, text: 'First line'},
    {start: 1450, end: 2950, text: 'Second line'},
    {start: 3600, end: 5700, text: 'A third line that can wrap on a small screen'},
    {start: 5700, end: 7000, text: 'Fourth line'},
  ];
  const requests = [];

  await page.route('**/karaoke-test.wav', route => {
    const range = /^bytes=(\d+)-/.exec(route.request().headers().range || '');
    if (!range) return route.fulfill({contentType: 'audio/wav', body: audio});
    const start = Number(range[1]);
    return route.fulfill({status: 206, contentType: 'audio/wav', body: audio.subarray(start),
      headers: {'Content-Range': `bytes ${start}-${audio.length - 1}/${audio.length}`}});
  });
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/search')) return route.fulfill({json: {items: [first], page: 1, has_more: false}});
    if (path.endsWith('/recommendations')) {
      const {expanded} = route.request().postDataJSON();
      return route.fulfill({json: {items: [expanded ? second : initialRecommendation]}});
    }
    if (path.endsWith('/resolve')) return route.fulfill({json: {stream_url: '/karaoke-test.wav', duration_seconds: duration}});
    if (path.endsWith('/lyrics')) {
      const {video_id} = route.request().postDataJSON();
      requests.push(video_id);
      if (video_id === first.video_id) return route.fulfill({json: {lines, source: 'Test source'}});
      if (requests.filter(id => id === second.video_id).length === 1) return route.fulfill({status: 502, json: {}});
      return route.fulfill({json: {lines: [], source: null}});
    }
    return route.fulfill({status: 401, json: {}});
  });

  const active = page.locator('.karaoke-line.is-active');
  const expectLine = text => page.waitForFunction(expected =>
    document.querySelector('.karaoke-line.is-active')?.textContent === expected, text);
  const art = page.locator('.listening-art');
  const panel = page.locator('.karaoke-panel');
  const toggle = page.getByRole('switch', {name: 'Karaoke'});
  const expectMode = async enabled => {
    assert.equal(await toggle.getAttribute('aria-checked'), String(enabled));
    assert.equal(await toggle.locator('.karaoke-cover-label').isVisible(), !enabled);
    assert.equal(await toggle.locator('.karaoke-text-label').isVisible(), enabled);
    const centered = await toggle.locator('.karaoke-switch-track').evaluate(track => {
      const control = track.getBoundingClientRect();
      const header = track.closest('.fullscreen-header').getBoundingClientRect();
      return Math.abs(control.x + control.width / 2 - header.x - header.width / 2) < 1;
    });
    assert(centered, 'The switch track should stay centered in the header');
  };
  const offset = () => page.locator('.karaoke-reel').evaluate(reel => parseFloat(reel.style.getPropertyValue('--lyric-offset')));
  const coverCenter = async () => {
    const {x, width} = await art.boundingBox();
    return x + width / 2;
  };

  await page.goto(process.env.UI_TEST_ORIGIN || 'http://127.0.0.1:4173');
  await page.locator('#quick-search-input').fill(first.title);
  await page.locator('#quick-search-input').press('Enter');
  const recommendations = page.waitForResponse('**/api/v1/recommendations');
  await page.locator('#quick-search-results .quick-search-play').click();
  await recommendations;
  await page.getByRole('button', {name: 'Pause', exact: true}).click();
  await page.locator('#progress').fill('0.1');
  await page.locator('.mini-art-button').click();
  await expectMode(false);
  assert.deepEqual(requests, []);
  const center = await coverCenter();

  await toggle.press('Space');
  await expectLine('First line');
  await expectMode(true);
  assert.equal(await page.locator('.karaoke-source').textContent(), 'Test source');
  assert.notEqual(await page.locator('.karaoke-viewport').evaluate(viewport => getComputedStyle(viewport).maskImage), 'none');
  const firstOffset = await offset();
  await page.waitForFunction(original => document.querySelector('.listening-art').getBoundingClientRect().right < original, center);
  await page.getByRole('button', {name: 'Play', exact: true}).click();
  await expectLine('Second line');
  assert(await offset() > firstOffset);
  assert.equal(await page.locator('.karaoke-reel.is-rolling').count(), 1);
  await page.getByRole('button', {name: 'Pause', exact: true}).click();
  await page.locator('#progress').fill('3.2');
  assert.equal(await active.count(), 0);
  await page.locator('#progress').fill('4.2');
  await expectLine(lines[2].text);
  await page.locator('#progress').fill('0.5');
  await expectLine('First line');
  assert.equal(await page.locator('.karaoke-reel.is-rolling').count(), 0);

  const desktopCover = await art.boundingBox();
  const desktopPanel = await panel.boundingBox();
  assert(desktopPanel.x - desktopCover.x - desktopCover.width >= 32);

  for (const [width, height] of [[390, 844], [320, 568], [720, 540]]) {
    await page.setViewportSize({width, height});
    await art.waitFor({state: 'hidden'});
    await expectMode(true);
    const previousFrame = await page.locator('.fullscreen-particles').evaluate(canvas => canvas.toDataURL());
    await page.waitForFunction(previous => document.querySelector('.fullscreen-particles').toDataURL() !== previous, previousFrame);
    await page.locator('#progress').fill('4.2');
    await expectLine(lines[2].text);
    const {region, stage, title, fontSize} = await panel.evaluate(element => ({
      region: element.getBoundingClientRect().toJSON(),
      stage: element.closest('.listening-stage').getBoundingClientRect().toJSON(),
      title: document.querySelector('.listening-details').getBoundingClientRect().toJSON(),
      fontSize: parseFloat(getComputedStyle(element.querySelector('.is-active')).fontSize),
    }));
    assert(Math.abs(region.width - stage.width) < 1 && region.width >= width - 56);
    assert(Math.abs(region.height - stage.height) < 1 && region.bottom <= title.top);
    assert(fontSize >= 26);
    assert(await page.getByRole('button', {name: 'Play', exact: true}).isVisible());
    if (process.env.UI_SCREENSHOT_DIR) {
      await page.waitForFunction(() => {
        const panel = document.querySelector('.karaoke-panel');
        const line = panel.querySelector('.is-active');
        return getComputedStyle(panel).opacity === '1' && getComputedStyle(line).opacity === '1'
          && getComputedStyle(line).filter === 'blur(0px)';
      });
      await page.screenshot({path: `${process.env.UI_SCREENSHOT_DIR}/karaoke-${width}.png`});
    }

    await toggle.click();
    await expectMode(false);
    assert(await art.isVisible());
    assert(!await panel.isVisible());
    assert(Math.abs(await coverCenter() - width / 2) < 1);
    await toggle.click();
    await expectLine(lines[2].text);
    assert(!await art.isVisible());
  }
  await page.locator('#progress').fill('0.5');
  await expectLine('First line');
  await page.setViewportSize({width: 1440, height: 1000});
  await art.waitFor();
  const restoredDesktopCover = await art.boundingBox();
  assert(restoredDesktopCover.x + restoredDesktopCover.width < (await panel.boundingBox()).x);
  await toggle.click();
  await panel.waitFor({state: 'hidden'});
  await expectMode(false);
  await page.waitForFunction(original => {
    const {x, width} = document.querySelector('.listening-art').getBoundingClientRect();
    return Math.abs(x + width / 2 - original) < 1;
  }, center);
  assert(Math.abs(await coverCenter() - center) < 1);
  await toggle.click();
  await expectLine('First line');
  assert.deepEqual(requests, [first.video_id]);

  await page.locator('.transport [data-action=next]').click();
  const retry = page.getByRole('button', {name: 'Try again'});
  await retry.waitFor();
  assert.equal(await active.count(), 0);
  await retry.click();
  await page.getByText('No synced lyrics for this track.').waitFor();
  assert.deepEqual(requests, [first.video_id, second.video_id, second.video_id]);
  assert.deepEqual(errors, []);
  console.log('Karaoke switch, downward motion, playback, seek, responsive layout, track changes and retry passed');
} finally {
  await browser.close();
}
