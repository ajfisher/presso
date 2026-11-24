import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildStatic, exportPdfs, exportSnapshots } from '@ajfisher/presso-export';
import type { Browser, Page } from 'playwright';

const runBrowserSmoke = process.env.PRESSO_BROWSER_SMOKE === '1';
const browserDescribe = runBrowserSmoke ? describe : describe.skip;
const tmpRoots: string[] = [];
const deckViewports = [
  { width: 1280, height: 760 },
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
  { width: 1948, height: 1298 }
];
const starterLayouts = [
  { id: 'title', index: 0, layout: 'title' },
  { id: 'content', index: 1, layout: 'bullets' },
  { id: 'notes', index: 2, layout: 'two-column' },
  { id: 'section', index: 3, layout: 'section' },
  { id: 'statement', index: 4, layout: 'statement' },
  { id: 'image', index: 5, layout: 'image' },
  { id: 'logos', index: 6, layout: 'logos' },
  { id: 'code', index: 7, layout: 'code' },
  { id: 'demo', index: 8, layout: 'demo' },
  { id: 'blank', index: 9, layout: 'blank' },
  { id: 'image-title', index: 10, layout: 'image-title' }
];

browserDescribe('browser smoke', () => {
  afterEach(async () => {
    await Promise.all(tmpRoots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
  });

  it('renders primary static routes with runtime CSS, JS, and nested deck assets', async () => {
    const dist = await buildExampleDeck();
    const staticServer = await serveStatic(dist);
    const playwright = await import('playwright');
    const browser = await launchBrowser(playwright.chromium);
    const brokenResponses: string[] = [];

    try {
      const page = await browser.newPage();
      page.on('response', (response) => {
        if (response.status() >= 400) {
          brokenResponses.push(`${response.status()} ${response.url()}`);
        }
      });

      for (const viewport of deckViewports) {
        await page.setViewportSize(viewport);
        for (const route of ['/', '/embed/']) {
          await page.goto(`${staticServer.origin}${route}`, { waitUntil: 'networkidle' });
          await expectActiveSlide(page);
          await expectSlideFitsViewport(page);
        }
      }

      await page.setViewportSize({ width: 1366, height: 768 });
      for (const route of ['/', '/embed/', '/presenter/']) {
        await page.goto(`${staticServer.origin}${route}`, { waitUntil: 'networkidle' });
        await expectRuntimeAssets(page);
        await expectActiveSlide(page);
      }

      await page.goto(`${staticServer.origin}/`, { waitUntil: 'networkidle' });
      expect(await page.locator('[data-edit-overlay]').count()).toBe(0);
      expect(await page.content()).not.toContain('/edit/slide');
      expect(await page.content()).not.toContain('/edit/slides');
      await page.mouse.move(24, 24);
      await expectPresentationControlsVisible(page);
      await page.waitForTimeout(2200);
      await expectPresentationControlsHidden(page);
      await page.keyboard.press('ArrowRight');
      await expectPresentationControlsHidden(page);
      await page.mouse.move(48, 48);
      await expectPresentationControlsHidden(page);
      await hoverPresentationControls(page);
      await expectPresentationControlsVisible(page);

      await page.goto(`${staticServer.origin}/`, { waitUntil: 'networkidle' });
      await expectProgress(page, 0);
      await page.goto(`${staticServer.origin}/#/5`, { waitUntil: 'networkidle' });
      await expectProgress(page, (5 / 11) * 100);
      await page.goto(`${staticServer.origin}/#/11`, { waitUntil: 'networkidle' });
      await expectProgress(page, 100);

      await page.goto(`${staticServer.origin}/`, { waitUntil: 'networkidle' });
      await page.keyboard.press('ArrowRight');
      await expectCurrentSlide(page, 1);
      await expectCurrentBuildStep(page, 0);
      await expectBuildItemVisible(page, 1, false);
      await expectBuildItemVisible(page, 2, false);
      await page.keyboard.press('ArrowRight');
      await expectCurrentSlide(page, 1);
      await expectCurrentBuildStep(page, 1);
      await expectBuildItemVisible(page, 1, true);
      await expectBuildItemVisible(page, 2, false);
      await page.keyboard.press('ArrowLeft');
      await expectCurrentSlide(page, 1);
      await expectCurrentBuildStep(page, 0);
      await expectBuildItemVisible(page, 1, false);
      for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
      await expectCurrentSlide(page, 2);
      await expectCurrentBuildStep(page, 0);
      await expectBuildItemVisible(page, 1, false);
      await expectBuildItemVisible(page, 5, false);
      await page.keyboard.press('ArrowRight');
      await expectCurrentSlide(page, 2);
      await expectCurrentBuildStep(page, 1);
      await expectBuildItemVisible(page, 1, true);
      await expectBuildItemVisible(page, 5, false);

      await page.goto(`${staticServer.origin}/presenter/`, { waitUntil: 'networkidle' });
      await expectActiveSlide(page);
      await expectBuildItemsVisible(page, '[data-next-preview]');

      await expectText(page, '[data-next-title]', 'A tiny vertical slice');
      await expectText(page, '[data-next-preview]', 'A tiny vertical slice');
      await expectText(page, '[data-current-notes]', 'Opening notes for the basic fixture.');
      await expectText(page, '[data-current-position]', '1');
      await expectText(page, '[data-slide-count]', '12');
      await expectPresenterLayout(page);
      await page.goto(`${staticServer.origin}/presenter/#/1`, { waitUntil: 'networkidle' });
      await expectCurrentSlide(page, 1);
      await expectCurrentBuildStep(page, 0);
      await expectBuildItemVisible(page, 1, false);
      await page.locator('button[data-action="next"]').click();
      await expectCurrentSlide(page, 1);
      await expectCurrentBuildStep(page, 1);
      await expectBuildItemVisible(page, 1, true);
      for (const index of [5, 7]) {
        await page.goto(`${staticServer.origin}/presenter/#/${index}`, { waitUntil: 'networkidle' });
        await expectActiveSlide(page, index);
        await expectPresenterPreviewsFit(page);
      }
      await page.goto(`${staticServer.origin}/presenter/`, { waitUntil: 'networkidle' });
      const initialNotesSize = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--presenter-notes-size').trim());
      for (let i = 0; i < 7; i++) await page.locator('[data-action="font-plus"]').click();
      const largerNotesSize = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--presenter-notes-size').trim());
      expect(largerNotesSize).not.toBe(initialNotesSize);
      await page.reload({ waitUntil: 'networkidle' });
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--presenter-notes-size').trim())).toBe(largerNotesSize);
      await expectTeleprompter(page);

      await page.goto(`${staticServer.origin}/notes/`, { waitUntil: 'networkidle' });
      await expectRuntimeAssets(page);
      await expectText(page, 'h1', 'Presso Basic Example Notes');

      await page.goto(`${staticServer.origin}/control/`, { waitUntil: 'networkidle' });
      await expectRuntimeAssets(page);
      await expectText(page, 'button[data-action="next"]', 'Next');

      await page.goto(`${staticServer.origin}/transcript/`, { waitUntil: 'networkidle' });
      await expectRuntimeAssets(page);
      await expectText(page, 'h1', 'Presso Basic Example');

      for (const route of ['/print/slides/', '/print/notes/', '/print/speaker/', '/print/handout/', '/print/notes-side/', '/print/notes-pages/']) {
        await page.goto(`${staticServer.origin}${route}`, { waitUntil: 'networkidle' });
        await expectRuntimeAssets(page);
        await expectPrintRoute(page, route);
      }

      await page.goto(`${staticServer.origin}/`, { waitUntil: 'networkidle' });
      for (const layout of starterLayouts) {
        await page.goto(`${staticServer.origin}/#/${layout.index}`, { waitUntil: 'networkidle' });
        await expectActiveSlide(page, layout.index);
        await expectActiveLayout(page, layout);
      }

      await page.goto(`${staticServer.origin}/embed/#/5`, { waitUntil: 'networkidle' });
      await page.waitForSelector('.presso-slide.is-active[data-slide-id="image"] img', { state: 'attached' });
      expect(await page.locator('.presso-slide.is-active[data-slide-id="image"]').evaluate((slide) => getComputedStyle(slide).display)).toBe('grid');
      expect(await page.locator('.presso-slide.is-active[data-slide-id="image"] img').evaluate((img) => img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0)).toBe(true);

      await page.goto(`${staticServer.origin}/?notes=1`, { waitUntil: 'networkidle' });
      expect(await page.locator('body').getAttribute('data-notes-visible')).toBe('true');

      expect(brokenResponses).toEqual([]);
    } finally {
      await browser.close();
      await staticServer.close();
    }
  }, 60000);

  it('exposes live theme motion and slide navigation hooks', async () => {
    const dist = await buildExampleDeck();
    const staticServer = await serveStatic(dist);
    let browser: Browser | undefined;

    try {
      const playwright = await import('playwright');
      browser = await launchBrowser(playwright.chromium);
      const page = await browser.newPage({ reducedMotion: 'no-preference' });
      await page.goto(`${staticServer.origin}/`, { waitUntil: 'domcontentloaded' });
      expect(await page.locator('body').getAttribute('data-motion')).toBe('on');
      await expectSlideNavigation(page, 0, 'start');

      await page.keyboard.press('ArrowRight');
      await expectSlideNavigation(page, 1, 'forward');
      const build = page.locator('.presso-slide.is-active [data-build-item]').first();
      expect(await build.evaluate((item) => getComputedStyle(item).transitionDuration)).toBe('0.18s');
      await page.keyboard.press('ArrowRight');
      await expectCurrentBuildStep(page, 1);
      await expectSlideNavigation(page, 1, 'forward');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft');
      await expectSlideNavigation(page, 0, 'back');

      await page.goto(`${staticServer.origin}/#/1`);
      await expectSlideNavigation(page, 1, 'jump');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.locator('body[data-motion="off"]').waitFor({ state: 'attached' });
      expect(await build.evaluate((item) => getComputedStyle(item).transitionDuration)).toBe('0s');
      await page.reload({ waitUntil: 'domcontentloaded' });
      expect(await page.locator('body').getAttribute('data-motion')).toBe('off');
      await expectSlideNavigation(page, 1, 'start');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.locator('body[data-motion="on"]').waitFor({ state: 'attached' });

      for (const [route, motion] of [['/embed/', 'on'], ['/presenter/', 'off'], ['/print/slides/', 'off']]) {
        await page.goto(`${staticServer.origin}${route}`, { waitUntil: 'domcontentloaded' });
        expect(await page.locator('body').getAttribute('data-motion')).toBe(motion);
      }
    } finally {
      try {
        await browser?.close();
      } finally {
        await staticServer.close();
      }
    }
  }, 30000);

  it('supports touch swipe navigation on static deck and embed routes', async () => {
    const dist = await buildExampleDeck();
    const staticServer = await serveStatic(dist);
    const playwright = await import('playwright');
    const browser = await launchBrowser(playwright.chromium);

    try {
      const page = await browser.newPage();
      await page.setViewportSize({ width: 390, height: 844 });
      for (const route of ['/', '/embed/']) {
        await page.goto(`${staticServer.origin}${route}`, { waitUntil: 'networkidle' });
        await expectCurrentSlide(page, 0);

        await dispatchTouchSwipe(page, 'left');
        await expectCurrentSlide(page, 1);
        await expectCurrentBuildStep(page, 0);
        await expectBuildItemVisible(page, 1, false);

        await dispatchTouchSwipe(page, 'left');
        await expectCurrentSlide(page, 1);
        await expectCurrentBuildStep(page, 1);
        await expectBuildItemVisible(page, 1, true);

        await dispatchTouchSwipe(page, 'right');
        await expectCurrentSlide(page, 1);
        await expectCurrentBuildStep(page, 0);
        await expectBuildItemVisible(page, 1, false);

        await dispatchTouchSwipe(page, 'right');
        await expectCurrentSlide(page, 0);
        await expectCurrentBuildStep(page, 0);
      }
    } finally {
      await browser.close();
      await staticServer.close();
    }
  }, 60000);

  it('resolves slide variable URLs for every CSS consumer on nested routes', async () => {
    const deck = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-slide-var-urls-'));
    tmpRoots.push(deck);
    await fs.mkdir(path.join(deck, 'slides'));
    await fs.mkdir(path.join(deck, 'assets'));
    await fs.writeFile(path.join(deck, 'theme.css'), '.theme-image { background-image: var(--theme-image); }');
    const image = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>';
    for (const asset of ['background.svg', 'theme.svg', 'inline image.svg']) {
      await fs.writeFile(path.join(deck, 'assets', asset), image);
    }
    await fs.writeFile(path.join(deck, 'slides/001-open.md'), '# Opening\n');
    await fs.writeFile(path.join(deck, 'slides/002-media.md'), `---
id: media
vars:
  presso-bg-image: url(./assets/background.svg)
  theme-image: url(./assets/theme.svg)
  inline-image: 'url("./assets/inline image.svg")'
---
<div class="theme-image">Theme</div>
<div class="inline-image" style="background-image:var(--inline-image)">Inline</div>
`);
    const site = path.join(deck, 'site');
    await buildStatic(deck, path.join(site, 'talk'));
    const server = await serveStatic(site);
    let browser: Browser | undefined;
    try {
      const playwright = await import('playwright');
      browser = await launchBrowser(playwright.chromium);
      const page = await browser.newPage();
      const expected = ['background.svg', 'theme.svg', 'inline%20image.svg'].map((file) => `url("${server.origin}/talk/assets/${file}")`);
      for (const route of ['/talk/#/1', '/talk/embed/#/1', '/talk/print/slides/', '/talk/presenter/']) {
        await page.goto(`${server.origin}${route}`, { waitUntil: 'domcontentloaded' });
        const selector = route.endsWith('/presenter/') ? '[data-next-preview] [data-slide-id="media"]' : '[data-slide-id="media"]';
        const slide = page.locator(selector);
        await slide.waitFor({ state: 'attached' });
        const images = await slide.evaluate((slide) => [
          slide, slide.querySelector('.theme-image')!, slide.querySelector('.inline-image')!
        ].map((element) => getComputedStyle(element).backgroundImage));
        expect(images, route).toEqual(expected);
      }
    } finally {
      try {
        await browser?.close();
      } finally {
        await server.close();
      }
    }
  });

  it('keeps presenter and control chrome stable under broad deck theme selectors', async () => {
    const dist = await buildHostileThemeDeck();
    const staticServer = await serveStatic(dist);
    const playwright = await import('playwright');
    const browser = await launchBrowser(playwright.chromium);

    try {
      const page = await browser.newPage();
      await page.setViewportSize({ width: 1366, height: 768 });
      await page.goto(`${staticServer.origin}/presenter/`, { waitUntil: 'networkidle' });
      await expectRuntimeAssets(page);
      await expectActiveSlide(page);
      await expectSoftWrappedNotes(page, '[data-current-notes]', 'Presenter note should stay readable as one paragraph.');
      await expectPresenterChromeIgnoresHostileTheme(page);
      await expectPresenterNotesListSizingTracksControls(page);
      await expectSlidePreviewKeepsTheme(page);

      await page.goto(`${staticServer.origin}/notes/`, { waitUntil: 'networkidle' });
      await expectRuntimeAssets(page);
      await expectSoftWrappedNotes(page, 'main section:first-of-type', 'Presenter note should stay readable as one paragraph.');

      await page.goto(`${staticServer.origin}/print/notes/`, { waitUntil: 'networkidle' });
      await expectRuntimeAssets(page);
      await expectSoftWrappedNotes(page, '.presso-print-notes-page:first-of-type .presso-print-notes', 'Presenter note should stay readable as one paragraph.');

      await page.goto(`${staticServer.origin}/transcript/`, { waitUntil: 'networkidle' });
      await expectRuntimeAssets(page);
      await expectSoftWrappedNotes(page, 'main section:first-of-type', 'Presenter note should stay readable as one paragraph.');

      await page.goto(`${staticServer.origin}/control/`, { waitUntil: 'networkidle' });
      await expectRuntimeAssets(page);
      await expectText(page, 'button[data-action="next"]', 'Next');
      await expectControlChromeIgnoresHostileTheme(page);
    } finally {
      await browser.close();
      await staticServer.close();
    }
  }, 60000);

  it('keeps deck and embed slide layout invariant across scaled 16:9 viewports', async () => {
    const dist = await buildScalingSmokeDeck();
    const staticServer = await serveStatic(dist);
    const playwright = await import('playwright');
    const browser = await launchBrowser(playwright.chromium);

    try {
      const page = await browser.newPage();
      for (const route of ['/', '/embed/']) {
        await expectScaledSlideLayoutInvariant(page, `${staticServer.origin}${route}`);
      }
    } finally {
      await browser.close();
      await staticServer.close();
    }
  }, 60000);

  it('renders public HTML iframe demos in static export and dev server routes', async () => {
    const deck = await createIframeDemoDeck();
    const dist = await buildStatic(deck, path.join(deck, 'dist'));
    const staticServer = await serveStatic(dist);
    const devServer = await startDevServer(deck);
    const playwright = await import('playwright');
    const browser = await launchBrowser(playwright.chromium);

    try {
      const page = await browser.newPage();
      for (const origin of [staticServer.origin, devServer.origin]) {
        await page.goto(`${origin}/embed/#/0`, { waitUntil: 'domcontentloaded' });
        await expectPublicDemoFrame(page);
      }
    } finally {
      await browser.close();
      await staticServer.close();
      await devServer.close();
    }
  }, 60000);

  it('advances past invalid hand-written build steps in dev', async () => {
    const deck = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-hand-written-builds-'));
    tmpRoots.push(deck);
    await fs.mkdir(path.join(deck, 'slides'));
    await fs.writeFile(path.join(deck, 'slides/001-first.md'), `<div data-build-item data-build-step="1">One</div>
<div data-build-item data-build-step="1.5">Fractional</div>
<div data-build-item data-build-step="9007199254740992">Unsafe integer</div>

:::notes
<div data-build-item data-build-step="8">Speaker notes</div>
:::
`);
    await fs.writeFile(path.join(deck, 'slides/002-next.md'), '# Next\n');
    const devServer = await startDevServer(deck);
    let browser: Browser | undefined;
    try {
      const playwright = await import('playwright');
      browser = await launchBrowser(playwright.chromium);
      const page = await browser.newPage();
      await page.goto(devServer.origin, { waitUntil: 'domcontentloaded' });
      await expectCurrentSlide(page, 0);
      await expectBuildItemVisible(page, 1, false);
      expect(await page.locator('[data-build-step="1.5"]').getAttribute('data-build-visible')).toBe('true');

      for (const [index, buildStep] of [[0, 1], [1, 0]] as const) {
        const [response] = await Promise.all([
          page.waitForResponse((response) => new URL(response.url()).pathname === '/state' && response.request().method() === 'POST', { timeout: 5000 }),
          page.keyboard.press('ArrowRight')
        ]);
        expect(await response.json()).toMatchObject({ index, buildStep });
        await expectCurrentSlide(page, index);
        await expectCurrentBuildStep(page, buildStep);
      }
    } finally {
      try {
        await browser?.close();
      } finally {
        await devServer.close();
      }
    }
  });

  it('restores ranged build items going backwards and renders the final range in print', async () => {
    const deck = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-build-ranges-'));
    tmpRoots.push(deck);
    await fs.mkdir(path.join(deck, 'slides'));
    await fs.writeFile(path.join(deck, 'slides/001-ranges.md'), `---
vars:
  presso-build-step: 9
---

# Build ranges

<svg viewBox="0 0 600 200">
<g id="draft" data-build-item data-build-until="2" data-build-state="authored"><text x="20" y="40">Draft</text></g>
<g id="marker" data-build-item data-build-step="1"><circle cx="300" cy="100" r="30"/></g>
<g id="reviewed" data-build-item data-build-step="2"><text x="20" y="40">Reviewed</text></g>
</svg>

<p id="window" data-build-item data-build-step="2" data-build-until="4">Review window</p>
`);
    await fs.writeFile(path.join(deck, 'slides/002-next.md'), '# Next\n');
    await fs.writeFile(path.join(deck, 'theme.css'), `
body:is([data-mode^="print-"], [data-mode="transcript"]) [data-build-until] { visibility: visible; opacity: 1; }
`);
    const staticServer = await serveStatic(await buildStatic(deck));
    let browser: Browser | undefined;
    try {
      const playwright = await import('playwright');
      browser = await launchBrowser(playwright.chromium);
      const page = await browser.newPage({ reducedMotion: 'reduce' });
      await page.goto(staticServer.origin, { waitUntil: 'domcontentloaded' });
      const states = [
        ['shown', 'pending', 'pending', 'pending'],
        ['shown', 'current', 'pending', 'pending'],
        ['gone', 'shown', 'current', 'current'],
        ['gone', 'shown', 'shown', 'shown'],
        ['gone', 'shown', 'shown', 'gone']
      ];
      const items = page.locator('.presso-slide.is-active [data-build-item]');
      const expectStep = async (step: number) => {
        await expectCurrentBuildStep(page, step);
        expect(await page.locator('.presso-slide.is-active').evaluate((slide) => (
          (slide as HTMLElement).style.getPropertyValue('--presso-build-step')
        ))).toBe(String(step));
        expect(await items.evaluateAll((nodes) => nodes.map((node) => [
          node.getAttribute('data-build-state'),
          node.getAttribute('data-build-visible'),
          node.getAttribute('aria-hidden'),
          getComputedStyle(node).visibility
        ]))).toEqual(states[step]!.map((state) => (
          state === 'shown' || state === 'current' ? [state, 'true', null, 'visible'] : [state, 'false', 'true', 'hidden']
        )));
      };

      await expectStep(0);
      for (const step of [1, 2, 3, 4]) {
        await page.keyboard.press('ArrowRight');
        await expectStep(step);
      }
      await page.keyboard.press('ArrowRight');
      await expectCurrentSlide(page, 1);
      const inactive = page.locator('.presso-slide[data-slide-index="0"]');
      expect(await inactive.locator('[data-build-state]').count()).toBe(1);
      expect(await inactive.locator('#draft').getAttribute('data-build-state')).toBe('authored');
      expect(await inactive.evaluate((slide) => (slide as HTMLElement).style.getPropertyValue('--presso-build-step').trim())).toBe('9');

      for (const step of [4, 3, 2, 1, 0]) {
        await page.keyboard.press('ArrowLeft');
        await expectStep(step);
      }
      expect(await page.locator('.presso-slide[data-slide-index="1"]').evaluate((slide) => (
        (slide as HTMLElement).style.getPropertyValue('--presso-build-step')
      ))).toBe('');

      const print = await browser.newPage({ javaScriptEnabled: false });
      for (const route of ['/print/slides/', '/print/speaker/', '/print/handout/', '/transcript/']) {
        await print.emulateMedia({ media: route.startsWith('/print/') ? 'print' : 'screen' });
        await print.goto(`${staticServer.origin}${route}`);
        expect(await print.locator('#draft').getAttribute('data-build-state')).toBe('gone');
        expect(await print.locator('#window').evaluate((item) => getComputedStyle(item).visibility)).toBe('hidden');
        expect(await print.locator('#draft').evaluate((item) => getComputedStyle(item).visibility)).toBe('hidden');
        expect(await print.locator('#reviewed').evaluate((item) => getComputedStyle(item).visibility)).toBe('visible');
        expect(await print.locator('#reviewed').evaluate((item) => getComputedStyle(item).getPropertyValue('--presso-build-step'))).toBe('4');
      }
    } finally {
      try {
        await browser?.close();
      } finally {
        await staticServer.close();
      }
    }
  }, 30000);

  it('staggers a group and a hand-written arrival on one click only when motion is on', async () => {
    const deck = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-group-reveals-'));
    tmpRoots.push(deck);
    await fs.mkdir(path.join(deck, 'slides'));
    await fs.writeFile(path.join(deck, 'theme.css'), `
:root { --presso-build-stagger: 600ms; }
[data-slide-id="overrides"] :is([data-build-item], [data-build-group-child]) {
  transition: opacity .3s ease, transform .3s ease;
}
`);
    await fs.writeFile(path.join(deck, 'slides/001-list.md'), `# Staggered list

<p id="on-arrival" data-build-item data-build-delay="450ms">Slide arrival</p>

:::fragment{as="group" stagger="450ms"}
- First
- Second
- Third
:::

<svg width="100" height="100" viewBox="0 0 100 100">
<circle id="delayed" data-build-item data-build-step="1" data-build-delay="700ms" cx="50" cy="50" r="30"/>
</svg>

<p data-build-item data-build-step="2">Follow-up</p>
`);
    await fs.writeFile(path.join(deck, 'slides/002-theme.md'), `# Themed stagger

:::fragment{as="group"}
First paragraph.

Second paragraph.
:::
`);
    await fs.writeFile(path.join(deck, 'slides/003-overrides.md'), `# Theme transitions

<svg viewBox="0 0 100 60">
<circle id="early" data-build-item data-build-step="1" data-build-delay="100ms" cx="20" cy="30" r="15"/>
<circle id="late" data-build-item data-build-step="1" data-build-delay="1.2s" cx="80" cy="30" r="15"/>
</svg>

:::fragment{as="group" stagger="1.2s"}
- First
- Second
:::
`);
    const staticServer = await serveStatic(await buildStatic(deck));
    let browser: Browser | undefined;
    try {
      const playwright = await import('playwright');
      browser = await launchBrowser(playwright.chromium);
      const page = await browser.newPage({ reducedMotion: 'no-preference' });
      const group = page.locator('.presso-slide.is-active [data-build-group] li');
      const delayed = page.locator('#delayed');
      const arrival = page.locator('#on-arrival');
      const itemVisibilities = () => group.evaluateAll((items) => items.map((item) => getComputedStyle(item).visibility));
      await page.goto(staticServer.origin, { waitUntil: 'domcontentloaded' });
      await expectCurrentBuildStep(page, 0);
      expect(await itemVisibilities()).toEqual(['hidden', 'hidden', 'hidden']);
      expect(await arrival.isVisible()).toBe(false);
      await arrival.waitFor({ state: 'visible', timeout: 3000 });

      await page.keyboard.press('ArrowRight');
      await expectCurrentBuildStep(page, 1);
      expect(await itemVisibilities()).toEqual(['visible', 'hidden', 'hidden']);
      expect(await delayed.evaluate((item) => getComputedStyle(item).visibility)).toBe('hidden');
      await group.nth(1).waitFor({ state: 'visible', timeout: 3000 });
      expect(await group.nth(2).isVisible()).toBe(false);
      await page.keyboard.press('ArrowRight');
      await expectCurrentBuildStep(page, 2);
      expect(await group.nth(2).isVisible()).toBe(false);
      await delayed.waitFor({ state: 'visible', timeout: 3000 });
      await group.nth(2).waitFor({ state: 'visible', timeout: 3000 });
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft');
      await expectCurrentBuildStep(page, 0);
      expect(await itemVisibilities()).toEqual(['hidden', 'hidden', 'hidden']);
      expect(await delayed.isVisible()).toBe(false);

      await page.keyboard.press('ArrowRight');
      await expectCurrentBuildStep(page, 1);
      expect(await group.nth(2).isVisible()).toBe(false);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.locator('body[data-motion="off"]').waitFor({ state: 'attached' });
      expect(await itemVisibilities()).toEqual(['visible', 'visible', 'visible']);
      expect(await delayed.isVisible()).toBe(true);
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await expectCurrentSlide(page, 1);

      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.locator('body[data-motion="on"]').waitFor({ state: 'attached' });
      await page.keyboard.press('ArrowRight');
      await expectCurrentBuildStep(page, 1);
      const themed = page.locator('.presso-slide.is-active [data-build-group-child]').nth(1);
      expect(await themed.evaluate((item) => getComputedStyle(item).transitionDelay)).toBe('0.6s');
      await page.locator('.presso-slide.is-active').evaluate((slide) => {
        (slide as HTMLElement).style.setProperty('--presso-build-stagger', '750ms');
      });
      expect(await themed.evaluate((item) => getComputedStyle(item).transitionDelay)).toBe('0.75s');

      await page.goto(`${staticServer.origin}/#/2`, { waitUntil: 'domcontentloaded' });
      await expectCurrentSlide(page, 2);
      await page.keyboard.press('ArrowRight');
      await expectCurrentBuildStep(page, 1);
      const late = page.locator('#late');
      expect(await late.evaluate((item) => {
        const style = getComputedStyle(item);
        return [style.transitionProperty, style.transitionDuration, style.transitionDelay];
      })).toEqual(['opacity, transform', '0.3s, 0.3s', '1.2s']);
      await page.waitForFunction(() => getComputedStyle(document.querySelector('#early')!).opacity === '1');
      expect(await late.evaluate((item) => getComputedStyle(item).opacity)).toBe('0');
      expect(await group.nth(1).evaluate((item) => getComputedStyle(item).opacity)).toBe('0');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.locator('body[data-motion="off"]').waitFor({ state: 'attached' });
      expect(await late.evaluate((item) => getComputedStyle(item).opacity)).toBe('1');
      expect(await group.nth(1).evaluate((item) => getComputedStyle(item).opacity)).toBe('1');

      await page.goto(`${staticServer.origin}/presenter/`, { waitUntil: 'domcontentloaded' });
      await expectCurrentSlide(page, 0);
      await page.locator('button[data-action="next"]').click();
      await expectCurrentBuildStep(page, 1);
      expect(await itemVisibilities()).toEqual(['visible', 'visible', 'visible']);
      expect(await delayed.isVisible()).toBe(true);

      await page.goto(`${staticServer.origin}/print/slides/`);
      expect(await page.locator('[data-slide-index="0"] [data-build-group] li').evaluateAll((items) => (
        items.map((item) => getComputedStyle(item).visibility)
      ))).toEqual(['visible', 'visible', 'visible']);
    } finally {
      try {
        await browser?.close();
      } finally {
        await staticServer.close();
      }
    }
  }, 30000);

  it('morphs HTML and transformed SVG between layouts from local and remote navigation', async () => {
    const deck = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-slide-morphs-'));
    tmpRoots.push(deck);
    await fs.mkdir(path.join(deck, 'slides'));
    await fs.writeFile(path.join(deck, 'theme.css'), `
:root { --presso-morph-duration: 1400ms; }
body[data-current-slide="1"] .presso-slide.is-active [data-morph="html"] { margin-left: 160px; }
`);
    await fs.writeFile(path.join(deck, 'slides/001-first.md'), `---
layout: statement
---
# First

<svg width="420" height="210" viewBox="-20 30 200 100" style="justify-self:start">
  <g data-morph="group" transform="translate(12 4)" style="translate:18px 0">
    <rect data-morph="shape" x="11" y="42" width="34" height="22" transform="rotate(12 28 53)"/>
    <line data-morph="rule" x1="14" y1="90" x2="68" y2="90" stroke="black"/>
  </g>
  <g data-morph="build-group">
    <rect class="morph-paint" x="20" y="106" width="40" height="14"/>
  </g>
  <g data-morph="build-text">
    <text x="95" y="116"><tspan class="morph-paint">Label</tspan></text>
  </g>
</svg>

<div data-morph="html" style="width:140px;height:50px;transform:rotate(10deg);transform-origin:75% 25%">First card</div>
<div data-morph="pending" style="width:100px;height:30px">Visible on first slide</div>
`);
    await fs.writeFile(path.join(deck, 'slides/002-second.md'), `---
layout: demo
vars:
  presso-morph-duration: 2s
  presso-morph-easing: linear
---
# Second

<svg width="340" height="240" viewBox="100 -20 160 120" style="justify-self:start;margin-left:540px">
  <g data-morph="group" transform="scale(1.1 .9)">
    <rect data-morph="shape" x="120" y="12" width="53" height="38" transform="translate(-5 3) rotate(17 146 31)" style="translate:12px 5px;rotate:6deg;scale:1.1"/>
    <line data-morph="rule" x1="104" y1="76" x2="212" y2="76" stroke="black"/>
  </g>
  <g data-morph="build-group">
    <g>
      <rect class="morph-paint" x="116" y="80" width="40" height="14"/>
      <rect data-build-item data-build-step="1" x="228" y="80" width="25" height="14"/>
    </g>
  </g>
  <g data-morph="build-text">
    <text x="144" y="63"><tspan class="morph-paint">Label</tspan><tspan data-build-item data-build-step="1" x="230">Pending</tspan></text>
  </g>
</svg>

<div data-morph="html" style="width:220px;height:65px;transform:rotate(-15deg)">Second card</div>
<div id="duplicate" data-morph="html" style="width:100px;height:30px">Duplicate</div>
<div id="pending" data-morph="pending" data-build-item data-build-step="1" style="width:100px;height:30px">Pending</div>
`);
    const devServer = await startDevServer(deck);
    let browser: Browser | undefined;
    try {
      const playwright = await import('playwright');
      browser = await launchBrowser(playwright.chromium);
      const page = await browser.newPage({ viewport: { width: 1000, height: 630 }, reducedMotion: 'no-preference' });
      await page.goto(devServer.origin, { waitUntil: 'domcontentloaded' });
      await expectSlideNavigation(page, 0, 'start');
      const active = page.locator('.presso-slide.is-active');
      const names = ['group', 'shape', 'rule', 'html', 'build-group', 'build-text'];
      const measure = () => active.evaluate((slide, names) => names.map((name) => {
        const element = slide.querySelector(`[data-morph="${name}"]`)!;
        return (element.querySelector('.morph-paint') ?? element).getBoundingClientRect().toJSON();
      }), names);
      const readMorph = () => active.evaluate((slide, names) => {
        const targets = names.map((name) => {
          const element = slide.querySelector(`[data-morph="${name}"]`)!;
          const animation = element.getAnimations().find(({ effect }) => (effect as KeyframeEffect | null)?.target === element);
          if (!animation) throw new Error(`Missing animation for ${name}`);
          animation.pause();
          animation.currentTime = 0;
          return { name, element, paint: element.querySelector('.morph-paint') ?? element, animation };
        });
        const starts = targets.map(({ name, element, paint, animation }) => {
          const start = paint.getBoundingClientRect().toJSON();
          const { duration, easing } = (animation.effect as KeyframeEffect).getTiming();
          const viewport = (element as SVGGraphicsElement).ownerSVGElement?.getBoundingClientRect();
          const outsideViewport = viewport !== undefined && (start.right < viewport.left || start.left > viewport.right);
          const hitTest = document.elementsFromPoint(start.left + start.width / 2, start.top + start.height / 2).includes(element);
          return { name, start, duration, easing, outsideViewport, hitTest };
        });
        for (const { animation } of targets) animation.currentTime = Number(animation.effect?.getTiming().duration) - 0.01;
        const nearEnds = targets.map(({ paint }) => paint.getBoundingClientRect().toJSON());
        for (const { animation } of targets) animation.finish();
        return starts.map((frame, index) => ({
          ...frame, nearEnd: nearEnds[index], end: targets[index]!.paint.getBoundingClientRect().toJSON()
        }));
      }, names);
      const expectSameFrame = (name: string, actual: DOMRect, expected: DOMRect) => {
        // The browser rounds glyph metrics separately at the two SVG viewport scales.
        const tolerance = name === 'build-text' ? 2 : 1;
        for (const edge of ['left', 'top', 'width', 'height'] as const) {
          expect(Math.abs(actual[edge] - expected[edge]), `${name} ${edge}`).toBeLessThan(tolerance);
        }
      };
      const first = await measure();
      expect(await active.evaluate((slide) => slide.getAnimations({ subtree: true }).length)).toBe(0);

      await page.keyboard.press('ArrowRight');
      await expectSlideNavigation(page, 1, 'forward');
      const forward = await readMorph();
      for (const [index, { name, start, nearEnd, end, duration, easing }] of forward.entries()) {
        expectSameFrame(name, start, first[index]);
        expectSameFrame(name, nearEnd, end);
        expect(Math.abs(start.left - end.left)).toBeGreaterThan(5);
        expect(duration).toBe(2000);
        expect(easing).toBe('linear');
      }
      expect(forward.find(({ name }) => name === 'shape')).toMatchObject({ outsideViewport: true, hitTest: true });
      expect(await active.locator('#duplicate').evaluate((item) => item.getAnimations().length)).toBe(0);
      expect(await active.locator('#pending').evaluate((item) => item.getAnimations().length)).toBe(0);
      await expectServerState(devServer.origin, 1);

      const embed = await browser.newPage({ reducedMotion: 'no-preference' });
      await embed.goto(`${devServer.origin}/embed`, { waitUntil: 'domcontentloaded' });
      await expectSlideNavigation(embed, 1, 'start');
      const embedded = embed.locator('.presso-slide.is-active');
      expect(await embedded.evaluate((slide) => slide.getAnimations({ subtree: true }).length)).toBe(0);

      const control = await browser.newPage();
      await control.goto(`${devServer.origin}/control`, { waitUntil: 'domcontentloaded' });
      await expectCurrentSlide(control, 1);
      await control.locator('button[data-action="prev"]').click();
      await expectSlideNavigation(page, 0, 'back');
      const back = await readMorph();
      for (const [index, { name, start, end, duration }] of back.entries()) {
        expectSameFrame(name, start, forward[index]!.end);
        expectSameFrame(name, end, first[index]);
        expect(duration).toBe(1400);
      }

      await expectSlideNavigation(embed, 0, 'back');
      await embed.emulateMedia({ reducedMotion: 'reduce' });
      await embed.locator('body[data-motion="off"]').waitFor({ state: 'attached' });
      await embed.keyboard.press('ArrowRight');
      await expectSlideNavigation(embed, 1, 'forward');
      expect(await embedded.evaluate((slide) => slide.getAnimations({ subtree: true }).length)).toBe(0);
      await embed.emulateMedia({ reducedMotion: 'no-preference' });
      await embed.locator('body[data-motion="on"]').waitFor({ state: 'attached' });
      await embed.keyboard.press('ArrowLeft');
      await expectSlideNavigation(embed, 0, 'back');
      expect(await embedded.locator('[data-morph="shape"]').evaluate((item) => item.getAnimations().length)).toBe(1);
      await embed.emulateMedia({ reducedMotion: 'reduce' });
      await embed.locator('body[data-motion="off"]').waitFor({ state: 'attached' });
      expect(await embedded.evaluate((slide) => slide.getAnimations({ subtree: true }).length)).toBe(0);

      const presenter = await browser.newPage();
      await presenter.goto(`${devServer.origin}/presenter`, { waitUntil: 'domcontentloaded' });
      await expectCurrentSlide(presenter, 0);
      await presenter.locator('button[data-action="next"]').click();
      await expectSlideNavigation(page, 1, 'forward');
      expect(await active.locator('[data-morph="shape"]').evaluate((item) => item.getAnimations().length)).toBe(1);
      await expectCurrentSlide(presenter, 1);
      expect(await presenter.locator('.presso-slide.is-active').evaluate((slide) => slide.getAnimations({ subtree: true }).length)).toBe(0);
    } finally {
      try {
        await browser?.close();
      } finally {
        await devServer.close();
      }
    }
  }, 30000);

  it('reports the first settled layout finding for each element and honors check opt-outs', async () => {
    const fixture = path.resolve('test/fixtures/layout-check');
    const cli = path.resolve('packages/server/dist/cli.js');
    const run = (...flags: string[]) => new Promise<{ code: number; stdout: string; stderr: string }>((resolve, reject) => {
      execFile(process.execPath, [cli, 'check', fixture, ...flags], { timeout: 20000 }, (error, stdout, stderr) => {
        if (error && typeof error.code !== 'number') {
          reject(error);
          return;
        }
        resolve({ code: error ? Number(error.code) : 0, stdout, stderr });
      });
    });

    const output = await run('--json');
    expect(output.stderr).toBe('');
    expect(output.code).toBe(1);
    expect(JSON.parse(output.stdout)).toMatchObject([
      { slideIndex: 1, slideId: 'edge', step: 1, kind: 'outside', element: 'svg g.markers', edge: 'left', pixels: 20 },
      { slideIndex: 2, slideId: 'body', step: 0, kind: 'body-overflow', element: 'slide body', dimension: 'height', pixels: 30 },
      { slideIndex: 3, slideId: 'heading', step: 0, kind: 'heading-overlap', element: 'div.details "Details"', heading: 'h2' },
      { slideIndex: 5, slideId: 'flow', step: 0, kind: 'body-overflow', element: 'slide body', dimension: 'height', pixels: 20 },
      { slideIndex: 6, slideId: 'oversized-flow', step: 0, kind: 'body-overflow', element: 'slide body', dimension: 'height', pixels: 60 }
    ]);

    const tolerant = await run('--json', '--tolerance=1000');
    expect(tolerant).toEqual({ code: 0, stdout: '[]\n', stderr: '' });
  }, 30000);

  it('renders themed inline SVG builds in dev, static, presenter and printed output', async () => {
    const deck = path.resolve('test/fixtures/inline-svg');
    const output = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-inline-svg-'));
    tmpRoots.push(output);
    const staticServer = await serveStatic(await buildStatic(deck, output));
    let devServer: Awaited<ReturnType<typeof startDevServer>> | undefined;
    let browser: Browser | undefined;
    try {
      devServer = await startDevServer(deck);
      const playwright = await import('playwright');
      browser = await launchBrowser(playwright.chromium);
      const page = await browser.newPage({ reducedMotion: 'reduce' });
      const drawing = page.locator('.presso-slide.is-active svg.diagram');
      for (const origin of [staticServer.origin, devServer.origin]) {
        await page.goto(origin, { waitUntil: 'domcontentloaded' });
        await expectCurrentSlide(page, 0);
        expect(await drawing.getAttribute('viewBox')).toBe('0 0 240 120');
        expect(await drawing.getAttribute('aria-label')).toBe('Build line');
        expect(await drawing.locator('image').getAttribute('href')).toBe(`${origin === devServer.origin ? '/' : ''}assets/tiny.svg?palette=base#mark`);
        expect(await drawing.locator('.dot').evaluate((item) => getComputedStyle(item).fill)).toBe('rgb(21, 123, 97)');
        expect(await page.evaluate(() => Reflect.has(window, 'svgScriptRan'))).toBe(false);
        expect(await drawing.locator('.end').evaluate((item) => getComputedStyle(item).stroke)).toBe('rgb(33, 44, 55)');
        expect(await page.locator('svg .embedded-ink').evaluateAll((shapes) => shapes.map((shape) => getComputedStyle(shape).fill)))
          .toEqual(['rgb(255, 0, 0)', 'rgb(0, 0, 255)']);
        expect(await drawing.evaluate((svg) => getComputedStyle(svg).getPropertyValue('--svg-root-selector').trim())).toBe('red');
        expect(await drawing.locator('.embedded-ink').evaluate((shape) => {
          const style = getComputedStyle(shape);
          return [style.opacity, style.animationTimingFunction];
        })).toEqual(['0.25', 'linear']);
        const animationNames = await page.locator('svg .embedded-ink').evaluateAll((shapes) => shapes.map((shape) => getComputedStyle(shape).animationName));
        expect(new Set(animationNames).size).toBe(2);
        expect(animationNames.every((name) => name.startsWith('presso-svg-'))).toBe(true);
        const paints = await page.locator('svg [data-svg-id="paint0"]').evaluateAll((gradients) => gradients.map((gradient) => ({
          id: gradient.id,
          color: gradient.querySelector('stop')?.getAttribute('stop-color'),
          fill: gradient.closest('svg')?.querySelector('circle[fill*="url"]')?.getAttribute('fill')
        })));
        expect(paints.map(({ color }) => color)).toEqual(['#157b61', '#b91716']);
        expect(new Set(paints.map(({ id }) => id)).size).toBe(2);
        for (const { id, fill } of paints) expect(fill).toContain('#' + id);
        const visibility = () => drawing.locator('[data-build-item]').evaluateAll((items) => (
          items.map((item) => getComputedStyle(item).visibility)
        ));
        expect(await visibility()).toEqual(['hidden', 'hidden']);
        for (const [index, buildStep] of [[0, 1], [0, 2], [1, 0]]) {
          const update = origin === devServer.origin ? page.waitForResponse((response) => (
            new URL(response.url()).pathname === '/state' && response.request().method() === 'POST'
          ), { timeout: 5000 }) : undefined;
          await page.keyboard.press('ArrowRight');
          if (update) expect(await (await update).json()).toMatchObject({ index, buildStep });
          await expectCurrentSlide(page, index!);
          await expectCurrentBuildStep(page, buildStep!);
          if (index === 0) expect(await visibility()).toEqual(buildStep === 1 ? ['visible', 'hidden'] : ['visible', 'visible']);
          else {
            expect(await page.locator('.second-diagram .embedded-ink').evaluate((item) => getComputedStyle(item).opacity)).toBe('0.8');
            const href = await page.locator('.published-diagram image').getAttribute('href');
            expect(href).toBe(`${origin === devServer.origin ? '/' : ''}diagrams/swatch.svg?variant=red#ink`);
            expect((await page.request.get(new URL(href!, page.url()).href)).ok()).toBe(true);
          }
        }
      }

      for (const route of ['/embed/', '/presenter/']) {
        await page.goto(`${staticServer.origin}${route}`, { waitUntil: 'domcontentloaded' });
        await expectCurrentSlide(page, 0);
        expect(await drawing.count()).toBe(1);
      }
      const preview = page.locator('[data-next-preview] svg.second-diagram');
      expect(await preview.evaluate((svg) => {
        const gradient = svg.querySelector('linearGradient')!;
        return {
          definitions: document.querySelectorAll('#' + CSS.escape(gradient.id)).length,
          referencesGradient: svg.querySelector('circle')!.getAttribute('fill')!.includes('#' + gradient.id),
          embedded: getComputedStyle(svg.querySelector('.embedded-ink')!).fill,
          animation: getComputedStyle(svg.querySelector('.embedded-ink')!).animationName
        };
      })).toEqual({
        definitions: 1, referencesGradient: true, embedded: 'rgb(0, 0, 255)', animation: 'presso-svg-1-0-preview-animation-1'
      });

      for (const route of ['/print/slides/', '/print/handout/', '/transcript/']) {
        await page.goto(`${staticServer.origin}${route}`);
        const printed = page.locator('svg.diagram');
        expect(await printed.locator('.end').evaluate((item) => getComputedStyle(item).visibility)).toBe('visible');
        const prefix = route.startsWith('/print/') ? '../../' : '../';
        expect(await printed.locator('.external').getAttribute('fill')).toContain(prefix + 'assets/palette.svg#shade');
        const stylesheet = await printed.locator('style').textContent();
        expect(stylesheet).toContain(prefix + 'assets/palette.svg#fx');
        expect(stylesheet).toContain(prefix + 'assets/extra.css');
        const href = await page.locator('.published-diagram image').getAttribute('href');
        expect(href).toBe(prefix + 'diagrams/swatch.svg?variant=red#ink');
        expect((await page.request.get(new URL(href!, page.url()).href)).ok()).toBe(true);
      }
      const transcript = await fs.readFile(path.join(output, 'transcript.md'), 'utf8');
      expect(transcript).toContain('class="authored-diagram diagram"');
      expect(transcript).toContain('class="end"');
      expect(transcript).not.toContain('::svg{');
    } finally {
      try {
        await browser?.close();
      } finally {
        await Promise.all([staticServer.close(), devServer?.close()]);
      }
    }
  }, 30000);

  it('syncs controller state with the deck and presenter over the dev server', async () => {
    const devServer = await startDevServer();
    const playwright = await import('playwright');
    let browser: Browser | undefined;

    try {
      browser = await launchBrowser(playwright.chromium);
      const deckPage = await browser.newPage();
      const presenterPage = await browser.newPage();
      const controlPage = await browser.newPage();
      const notesPage = await browser.newPage();
      const transcriptPage = await browser.newPage();

      await Promise.all([
        deckPage.goto(`${devServer.origin}/`, { waitUntil: 'domcontentloaded' }),
        presenterPage.goto(`${devServer.origin}/presenter`, { waitUntil: 'domcontentloaded' }),
        controlPage.goto(`${devServer.origin}/control`, { waitUntil: 'domcontentloaded' }),
        notesPage.goto(`${devServer.origin}/notes`, { waitUntil: 'domcontentloaded' }),
        transcriptPage.goto(`${devServer.origin}/transcript`, { waitUntil: 'domcontentloaded' })
      ]);
      await expectActiveSlide(deckPage, 0);
      await expectActiveSlide(presenterPage, 0);
      await expectCurrentSlide(controlPage, 0);
      await expectText(controlPage, '[data-sync-status]', 'Synced');

      await notesPage.keyboard.press('ArrowRight');
      await transcriptPage.keyboard.press('PageDown');
      await notesPage.waitForTimeout(150);
      await expectServerState(devServer.origin, 0);
      await expectCurrentSlide(deckPage, 0);
      await expectCurrentSlide(presenterPage, 0);
      await expectCurrentSlide(controlPage, 0);

      await presenterPage.locator('button[data-action="controller-open"]').click();
      await presenterPage.waitForSelector('[data-controller-popover]:not([hidden]) svg');
      expect(await presenterPage.locator('[data-controller-url]').textContent()).toContain('/control');
      await presenterPage.locator('button[data-action="controller-close"]').click();

      await controlPage.locator('button[data-action="next"]').click();
      await expectSlideNavigation(deckPage, 1, 'forward');
      await expectSlideNavigation(presenterPage, 1, 'forward');
      await expectCurrentSlide(deckPage, 1);
      await expectCurrentSlide(presenterPage, 1);
      await expectCurrentSlide(controlPage, 1);
      await expectCurrentBuildStep(deckPage, 0);
      await expectCurrentBuildStep(presenterPage, 0);
      await expectCurrentBuildStep(controlPage, 0);
      await expectText(controlPage, '[data-current-title]', 'A tiny vertical slice');
      await expectText(controlPage, '[data-current-position]', '2');

      await presenterPage.reload({ waitUntil: 'domcontentloaded' });
      await expectSlideNavigation(presenterPage, 1, 'start');

      await deckPage.keyboard.press('ArrowRight');
      await expectCurrentSlide(deckPage, 1);
      await expectCurrentSlide(presenterPage, 1);
      await expectCurrentSlide(controlPage, 1);
      await expectCurrentBuildStep(deckPage, 1);
      await expectCurrentBuildStep(presenterPage, 1);
      await expectCurrentBuildStep(controlPage, 1);
      await expectServerState(devServer.origin, 1, 1);
      await expectBuildItemVisible(deckPage, 1, true);
      await expectBuildItemVisible(deckPage, 2, false);

      await controlPage.locator('button[data-action="next"]').click();
      await expectCurrentBuildStep(deckPage, 2);
      await expectCurrentBuildStep(presenterPage, 2);
      await expectCurrentBuildStep(controlPage, 2);
      await expectBuildItemVisible(deckPage, 2, true);

      await deckPage.keyboard.press('ArrowRight');
      await expectCurrentBuildStep(deckPage, 3);
      await expectCurrentBuildStep(presenterPage, 3);
      await expectCurrentBuildStep(controlPage, 3);

      await deckPage.keyboard.press('ArrowRight');
      await expectCurrentSlide(deckPage, 2);
      await expectCurrentSlide(presenterPage, 2);
      await expectCurrentSlide(controlPage, 2);
      await expectCurrentBuildStep(deckPage, 0);
      await expectCurrentBuildStep(presenterPage, 0);
      await expectCurrentBuildStep(controlPage, 0);
      await expectText(controlPage, '[data-current-position]', '3');

      await presenterPage.keyboard.press('ArrowLeft');
      await expectSlideNavigation(deckPage, 1, 'back');
      await expectSlideNavigation(presenterPage, 1, 'back');
      await expectServerState(devServer.origin, 1, 3);
      await expectCurrentSlide(controlPage, 1);

      await controlPage.keyboard.press('Home');
      await expectSlideNavigation(deckPage, 0, 'jump');
      await expectSlideNavigation(presenterPage, 0, 'jump');

      await deckPage.goto(`${devServer.origin}/#/1`, { waitUntil: 'domcontentloaded' });
      await expectSlideNavigation(deckPage, 1, 'jump');
      await expectSlideNavigation(presenterPage, 1, 'jump');

      await deckPage.goto(`${devServer.origin}/#/5`, { waitUntil: 'domcontentloaded' });
      await expectCurrentSlide(deckPage, 5);
      await expectCurrentSlide(presenterPage, 5);
      await expectCurrentSlide(controlPage, 5);
      await expectText(controlPage, '[data-current-title]', 'image');
      await expectText(controlPage, '[data-current-position]', '6');

      await deckPage.keyboard.press('End');
      await expectCurrentSlide(deckPage, 11);
      await expectCurrentSlide(presenterPage, 11);
      await expectCurrentSlide(controlPage, 11);
      await expectText(controlPage, '[data-current-position]', '12');

      await deckPage.keyboard.press('Home');
      await expectCurrentSlide(deckPage, 0);
      await expectCurrentSlide(presenterPage, 0);
      await expectCurrentSlide(controlPage, 0);
      await expectText(controlPage, '[data-current-position]', '1');

      await deckPage.context().setOffline(true);
      const failedAdvance = deckPage.waitForEvent('requestfailed', { predicate: (request) => request.url().endsWith('/state') });
      await deckPage.keyboard.press('End');
      await failedAdvance;
      await expectCurrentSlide(deckPage, 11);
      await deckPage.context().setOffline(false);
      await deckPage.evaluate(() => window.dispatchEvent(new Event('online')));
      await expectCurrentSlide(deckPage, 0);

      await controlPage.locator('button[data-action="fullscreen"]').click();
      await deckPage.waitForFunction(() => Boolean(document.fullscreenElement) || !document.querySelector('[data-fullscreen-prompt]')?.hasAttribute('hidden'));
    } finally {
      await browser?.close();
      await devServer.close();
    }
  }, 60000);

  it('keeps one timed visit per slide change across delayed sync and controller navigation', async () => {
    const devServer = await startDevServer();
    const { chromium } = await import('playwright');
    let browser: Browser | undefined;
    const releaseUpdate = Promise.withResolvers<void>();

    try {
      browser = await launchBrowser(chromium);
      const presenter = await browser.newPage({ viewport: { width: 800, height: 650 } });
      const controller = await browser.newPage();
      presenter.setDefaultTimeout(7000);
      controller.setDefaultTimeout(7000);
      await controller.goto(`${devServer.origin}/control`);
      await expectCurrentSlide(controller, 0);
      await expectText(controller, '[data-sync-status]', 'Synced');
      const initialAdvance = controller.waitForResponse(
        (response) => response.url().endsWith('/state') && response.request().method() === 'POST'
      );
      await controller.keyboard.press('ArrowRight');
      await initialAdvance;
      await expectServerState(devServer.origin, 1);

      await presenter.clock.install({ time: 0 });
      await presenter.clock.pauseAt(1000);
      await presenter.goto(`${devServer.origin}/presenter`);
      await expectSlideNavigation(presenter, 1, 'start');
      await controller.keyboard.press('Home');
      await expectSlideNavigation(presenter, 0, 'jump');

      const start = presenter.getByRole('button', { name: 'Start timing' });
      expect(await start.evaluate((button) => button.getBoundingClientRect().bottom <= window.innerHeight)).toBe(true);
      await start.click();
      await presenter.getByRole('button', { name: 'Stop timing' }).waitFor();

      await presenter.route('**/state', async (route) => {
        const response = await route.fetch();
        const { index, buildStep } = route.request().postDataJSON();
        if (index === 1 && buildStep === 0) await releaseUpdate.promise;
        await route.fulfill({ response });
      });
      await presenter.clock.fastForward(5000);
      await presenter.keyboard.press('Space');
      await expectCurrentSlide(controller, 1);
      await presenter.keyboard.press('ArrowRight');
      await expectCurrentBuildStep(presenter, 1);
      await presenter.clock.fastForward(10000);
      await presenter.keyboard.press('End');
      await expectCurrentSlide(controller, 11);
      releaseUpdate.resolve();
      await presenter.clock.fastForward(5000);
      await controller.keyboard.press('Home');
      await expectCurrentSlide(presenter, 0);
      await presenter.clock.fastForward(5000);
      await presenter.locator('[data-action="timer-reset"]').click();
      await presenter.getByRole('button', { name: 'Stop timing' }).click();
      await expectText(presenter, '[data-rehearsal-status]', 'Rehearsal saved.');

      await presenter.reload();
      await presenter.getByRole('button', { name: 'Rehearsals', exact: true }).click();
      const dialog = presenter.getByRole('dialog', { name: 'Rehearsals' });
      await dialog.waitFor();
      const visits = await dialog.locator('[data-rehearsal-visits] tr').evaluateAll((rows) => rows.map((row) => Array.from(row.children, (cell) => cell.textContent)));
      expect(visits).toEqual([
        ['Presso', '0:00', '0:05', '0:05'],
        ['A tiny vertical slice', '0:05', '0:15', '0:10'],
        ['Mobile swipe demo', '0:15', '0:20', '0:05'],
        ['Presso', '0:20', '0:25', '0:05']
      ]);
      const plan = dialog.getByRole('region', { name: 'Set finish targets' });
      const first = plan.getByRole('combobox', { name: 'Choose finish for Presso', exact: true });
      const second = plan.getByRole('combobox', { name: 'Choose finish for A tiny vertical slice' });
      expect(await first.inputValue()).toBe('');
      await first.selectOption({ label: 'Visit 2 ended at 0:25' });
      await second.selectOption({ label: '0:15' });
      await expectText(presenter, '[data-timing-review] [role="status"]', 'The finish target for “A tiny vertical slice” is earlier than the target for “Presso”. Check the selected and existing targets.');
      expect(await plan.getByRole('button', { name: 'Apply timing targets' }).isDisabled()).toBe(true);
      await presenter.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await presenter.locator('[data-rehearsal-open]:focus').waitFor();
    } finally {
      releaseUpdate.resolve();
      await browser?.close();
      await devServer.close();
    }
  }, 60000);

  it('fits a recorded rehearsal to a talk slot and updates both slides in one Markdown file', async () => {
    const root = await createSingleFileSmokeDeck();
    const sourcePath = path.join(root, 'slides.md');
    const source = (await fs.readFile(sourcePath, 'utf8'))
      .replace('layout: title', 'layout: title\ntime: "3:00" # keep this comment')
      .replaceAll('\n', '\r\n');
    await fs.writeFile(sourcePath, source);
    const devServer = await startDevServer(root);
    const { chromium } = await import('playwright');
    let browser: Browser | undefined;

    try {
      browser = await launchBrowser(chromium);
      const page = await browser.newPage();
      page.setDefaultTimeout(7000);
      await page.clock.install({ time: 0 });
      await page.clock.pauseAt(1000);
      await page.goto(devServer.origin + '/presenter');
      await page.getByRole('button', { name: 'Start timing' }).click();
      await page.getByRole('button', { name: 'Stop timing' }).waitFor();
      await page.clock.fastForward(300000);
      const advanced = page.waitForResponse((response) => response.url().endsWith('/state') && response.request().method() === 'POST');
      await page.keyboard.press('ArrowRight');
      await advanced;
      await expectServerState(devServer.origin, 1);
      await page.clock.fastForward(1200000);
      await page.getByRole('button', { name: 'Stop timing' }).click();
      await page.getByRole('button', { name: 'Rehearsals', exact: true }).click();

      const review = page.getByRole('region', { name: 'Set finish targets' });
      const proposed = review.locator('tbody tr td:last-child');
      await review.getByRole('button', { name: 'Apply timing targets' }).waitFor();
      await expectText(page, '[data-timing-review] tbody tr:first-child td:last-child', '5:00');
      expect(await proposed.allTextContents()).toEqual(['5:00', '25:00']);
      await review.getByRole('radio', { name: 'Fit to a talk length' }).check();
      const input = review.getByRole('textbox', { name: 'Talk length (m:ss)' });
      await input.fill('20:00');
      await input.press('Enter');
      expect(await fs.readFile(sourcePath, 'utf8')).toBe(source);
      await expectText(page, '[data-timing-review] tbody tr:first-child td:last-child', '4:00');
      expect(await proposed.allTextContents()).toEqual(['4:00', '20:00']);

      await review.getByRole('button', { name: 'Apply timing targets' }).click();
      await expectText(page, '[data-timing-review] [role="status"]', 'Saved 2 slide targets.');
      expect(await fs.readFile(sourcePath, 'utf8')).toBe(source.replace('3:00', '4:00')
        .replace('id: single-two', 'time: "20:00"\r\nid: single-two'));
      await page.getByRole('button', { name: 'Close', exact: true }).click();
      await page.getByRole('button', { name: 'Reload deck' }).click();
      await expectText(page, '[data-current-target-time]', '20:00');
    } finally {
      await browser?.close();
      await devServer.close();
    }
  }, 60000);

  it('saves the final microphone samples and defers deck reloads during recording', async () => {
    const root = await createEditableSmokeDeck();
    const server = await startDevServer(root);
    const { chromium } = await import('playwright');
    let browser: Browser | undefined;

    try {
      browser = await launchBrowser(chromium, ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']);
      const page = await browser.newPage();
      page.setDefaultTimeout(7000);
      await page.goto(server.origin + '/presenter');
      await page.getByRole('button', { name: 'Record talk', exact: true }).click();
      await page.getByRole('button', { name: 'Check microphone' }).click();
      await page.getByRole('button', { name: 'Start recording' }).click();
      await page.getByRole('button', { name: 'Stop recording' }).waitFor();
      await fs.appendFile(path.join(root, 'slides/002-untouched.md'), '\nA change during recording.\n');
      await expectText(page, '[data-rehearsal-status]', 'Deck changes are ready to reload.');
      await page.waitForFunction(() => Number(document.querySelector('[data-rehearsal-elapsed]')?.textContent?.split(':').at(-1)) >= 3);
      await page.getByRole('button', { name: 'Stop recording' }).click();
      await expectText(page, '[data-rehearsal-status]', 'Recording saved.');
      await page.reload();

      await page.getByRole('button', { name: 'Rehearsals', exact: true }).click();
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download audio' }).click();
      const file = await (await download).path();
      if (!file) throw new Error('The WAV download was not saved.');
      const wave = await fs.readFile(file);
      expect(wave.subarray(0, 4).toString()).toBe('RIFF');
      expect(wave.readUInt32LE(24)).toBe(16000);
      expect(wave.readUInt32LE(40)).toBe(wave.length - 44);
      expect(wave.readUInt32LE(40)).toBeGreaterThan(16000 * 2 * 2);
      expect(wave.subarray(44).some((value) => value > 0)).toBe(true);

      page.once('dialog', (confirmation) => void confirmation.accept());
      await page.getByRole('button', { name: 'Delete recording' }).click();
      await page.getByRole('button', { name: 'Download audio' }).waitFor({ state: 'hidden' });
      await page.reload();
      await page.getByRole('button', { name: 'Rehearsals', exact: true }).click();
      await page.getByRole('dialog', { name: 'Rehearsals' }).waitFor();
      expect(await page.getByRole('button', { name: 'Download audio' }).isVisible()).toBe(false);
      expect(await page.locator('[data-rehearsal-visits] tr').count()).toBe(1);
    } finally {
      await browser?.close();
      await server.close();
    }
  }, 60000);

  it('resumes saved speech after the tab closes and downloads only the actual slide visits', async () => {
    const root = await createEditableSmokeDeck();
    const server = await startDevServer(root);
    const { chromium } = await import('playwright');
    let browser: Browser | undefined;
    let reopening = false;

    try {
      browser = await launchBrowser(chromium);
      const context = await browser.newContext();
      context.setDefaultTimeout(7000);
      await context.route('**/presso-transcription-worker.js', async (route) => {
        await route.fulfill({
          contentType: 'text/javascript',
          body: `self.onmessage = ({ data }) => {
            if (data.type === 'prepare') self.postMessage({ type: 'ready', device: data.device });
            if (data.type !== 'decode') return;
            const first = data.audio[0] === 0;
            if (!first && !${reopening}) return;
            if (first && ${reopening}) {
              self.postMessage({ type: 'error', text: 'Reprocessed a completed segment' });
              return;
            }
            self.postMessage({ type: 'words', words: first
              ? [{ text: 'Opening', timestamp: [1, 2] }, { text: 'Middle', timestamp: [20, 21] }, { text: 'Seam', timestamp: [23.6, 24.1] }, { text: 'Recovered', timestamp: [23.9, 24.3] }]
              : [{ text: 'Recovered', timestamp: [1.7, 2.1] }, { text: 'Seam', timestamp: [1.9, 2.3] }, { text: 'Later', timestamp: [3, 4] }, { text: 'Return', timestamp: [14, 15] }]
            });
          }
`
        });
      });

      let page = await context.newPage();
      await page.goto(server.origin + '/presenter');
      await page.evaluate(async () => {
        // Import in the browser so the test runner does not rewrite the module path.
        const loadBrowserModule = new Function('url', 'return import(url)');
        const { openRehearsalStore } = await loadBrowserModule('/_presso/presso-rehearsal-store.js');
        const store = await openRehearsalStore();
        const config = JSON.parse(document.getElementById('presso-runtime-config')!.textContent!);
        const id = 'speech-resume-fixture';
        await store.save({
          id, deckId: config.rehearsalDeckId, title: 'Recorded title', startedAt: Date.now(),
          slideIds: ['original', 'untouched'], finishedMs: 48000,
          visits: [
            { slideId: 'original', title: 'Original title during the talk', startMs: 0 },
            { slideId: 'untouched', title: 'Untouched slide', startMs: 15000 },
            { slideId: 'original', title: 'Original title during the talk', startMs: 35000 }
          ],
          audio: { finished: true, samples: 48000 * 16 }
        });
        for (let index = 0; index < 24; index += 1) {
          await store.saveAudio(id, index, new Int16Array(32000).fill(index));
        }
      });
      await page.getByRole('button', { name: 'Rehearsals', exact: true }).click();
      await page.getByRole('button', { name: 'Transcribe in English' }).click();
      await expectText(page, '[data-transcript-commands] [role="status"]', 'Transcribing 50%');
      await page.close();

      reopening = true;
      page = await context.newPage();
      await page.goto(server.origin + '/presenter');
      await expectText(page, '[data-transcription-progress]', 'Transcript ready in Rehearsals.');
      await page.getByRole('button', { name: 'Rehearsals', exact: true }).click();
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download transcript' }).click();
      const file = await (await download).path();
      if (!file) throw new Error('The transcript download was not saved.');
      expect(await fs.readFile(file, 'utf8')).toBe([
        '# Recorded title — spoken transcript', '',
        '## 0:00 · Original title during the talk', '', 'Opening', '',
        '## 0:15 · Untouched slide', '', 'Middle Seam Recovered Later', '',
        '## 0:35 · Original title during the talk', '', 'Return', ''
      ].join('\n'));

      const output = await buildStatic(root);
      expect(await fs.readFile(path.join(output, 'transcript.md'), 'utf8')).not.toContain('Recorded title');
      expect((await fs.readdir(path.join(output, '_presso'))).sort()).toEqual(['presso-runtime.js', 'presso.css']);
    } finally {
      await browser?.close();
      await server.close();
    }
  }, 60000);

  it('edits active folder slide source over the dev server', async () => {
    const deck = await createEditableSmokeDeck();
    const devServer = await startDevServer(deck);
    const playwright = await import('playwright');
    let browser: Browser | undefined;

    try {
      browser = await launchBrowser(playwright.chromium);
      const page = await browser.newPage();
      await page.goto(`${devServer.origin}/`, { waitUntil: 'domcontentloaded' });
      await expectText(page, '.presso-slide.is-active', 'Original slide');

      await page.locator('.presso-slide.is-active').dblclick();
      await page.waitForSelector('[data-edit-overlay]:not([hidden])');
      await expectText(page, '[data-edit-source]', 'slides/001-original.md');
      expect(await page.locator('[data-edit-tab="body"]').getAttribute('aria-selected')).toBe('true');
      await expectFieldValue(page, '[data-edit-body]', '# Original slide');
      await page.locator('[data-edit-tab="notes"]').click();
      await expectFieldValue(page, '[data-edit-notes]', 'Original notes.');
      await page.locator('[data-edit-tab="metadata"]').click();
      await page.locator('[data-action="edit-help"]').click();
      await expectText(page, '[data-edit-help]', 'backgroundFit');
      await page.locator('[data-action="edit-help-close"]').click();

      const originalFile = await fs.readFile(path.join(deck, 'slides/001-original.md'), 'utf8');
      await page.locator('[data-edit-metadata]').fill('id: [');
      await page.locator('[data-edit-save]').click();
      await expectText(page, '[data-edit-error]', 'Invalid slide metadata');
      expect(await fs.readFile(path.join(deck, 'slides/001-original.md'), 'utf8')).toBe(originalFile);
      let dismissedCreate = false;
      page.once('dialog', async (dialog) => {
        expect(dialog.message()).toContain('discard unsaved edits');
        dismissedCreate = true;
        await dialog.dismiss();
      });
      await page.locator('[data-action="edit-new-slide"]').click();
      expect(dismissedCreate).toBe(true);
      expect(existsSync(path.join(deck, 'slides/003-untitled.md'))).toBe(false);

      await page.locator('[data-edit-metadata]').fill('id: original\nlayout: statement\ncustom: retained');
      await page.locator('[data-edit-tab="layout"]').click();
      await expectText(page, '[data-edit-layout-current]', 'Current: statement');
      await page.locator('[data-edit-layout-custom-input]').fill('feature-split');
      await page.locator('[data-action="edit-layout-custom"]').click();
      await expectText(page, '[data-edit-layout-current]', 'Current custom layout: feature-split');
      await page.locator('[data-edit-layout-option="bullets"]').click();
      await page.locator('[data-edit-tab="metadata"]').click();
      await expectFieldValue(page, '[data-edit-metadata]', 'id: original\nlayout: bullets\ncustom: retained');
      await page.locator('[data-edit-tab="body"]').click();
      await page.locator('[data-edit-body]').fill('## Edited heading\n\nUpdated line one\nUpdated line two.');
      await page.locator('[data-edit-tab="notes"]').click();
      await page.locator('[data-edit-notes]').fill('Edited note one\nEdited **note two**.');
      await page.locator('[data-edit-save]').click();
      await expectText(page, '.presso-slide.is-active', 'Edited heading');
      await expectText(page, '.presso-slide.is-active', 'Updated line one');
      expect(await page.locator('.presso-slide.is-active p').first().innerHTML()).toContain('<br>');

      const updatedFile = await fs.readFile(path.join(deck, 'slides/001-original.md'), 'utf8');
      expect(updatedFile).toContain('custom: retained');
      expect(updatedFile).toContain('layout: bullets');
      expect(updatedFile).toContain('## Edited heading');
      expect(updatedFile).toContain('Updated line one\nUpdated line two.');
      expect(updatedFile).toContain('Edited note one\nEdited **note two**.');
      expect(await fs.readFile(path.join(deck, 'slides/002-untouched.md'), 'utf8')).toContain('Untouched slide');

      await page.locator('.presso-slide.is-active').dblclick();
      await page.waitForSelector('[data-edit-overlay]:not([hidden])');
      await page.locator('[data-action="edit-new-slide"]').click();
      await page.waitForFunction(() => document.querySelector('[data-edit-source]')?.textContent?.includes('slides/003-untitled.md'));
      await expectActiveSlide(page, 2);
      await expectFieldValue(page, '[data-edit-body]', '## Untitled');
      await page.locator('[data-edit-body]').fill('## Created slide\n\nCreated body line.');
      await page.locator('[data-edit-tab="notes"]').click();
      await expectFieldValue(page, '[data-edit-notes]', 'Add speaker notes here.');
      await page.locator('[data-edit-notes]').fill('Created notes.');
      await page.locator('[data-edit-save]').click();
      await expectText(page, '.presso-slide.is-active', 'Created slide');
      await expectText(page, '.presso-slide.is-active', 'Created body line');

      const createdFile = await fs.readFile(path.join(deck, 'slides/003-untitled.md'), 'utf8');
      expect(createdFile).toContain('id: untitled-003');
      expect(createdFile).toContain('layout: statement');
      expect(createdFile).toContain('## Created slide');
      expect(createdFile).toContain('Created notes.');

      await page.goto(`${devServer.origin}/presenter`, { waitUntil: 'domcontentloaded' });
      await expectText(page, '[data-current-notes]', 'Created notes.');
    } finally {
      await browser?.close();
      await devServer.close();
    }
  }, 60000);

  it('edits active single-file slide source over the dev server', async () => {
    const deck = await createSingleFileSmokeDeck();
    const devServer = await startDevServer(deck);
    const playwright = await import('playwright');
    let browser: Browser | undefined;

    try {
      browser = await launchBrowser(playwright.chromium);
      const page = await browser.newPage();
      await page.goto(`${devServer.origin}/#/1`, { waitUntil: 'domcontentloaded' });
      await expectText(page, '.presso-slide.is-active', 'Original single-file slide');

      await page.locator('.presso-slide.is-active').dblclick();
      await page.waitForSelector('[data-edit-overlay]:not([hidden])');
      await expectText(page, '[data-edit-source]', 'slides.md');
      expect(await page.locator('[data-action="edit-new-slide"]').isVisible()).toBe(true);
      await expectFieldValue(page, '[data-edit-body]', '## Original single-file slide');
      await page.locator('[data-edit-tab="notes"]').click();
      await expectFieldValue(page, '[data-edit-notes]', 'Original single-file notes.');

      await page.locator('[data-edit-tab="metadata"]').click();
      await page.locator('[data-edit-metadata]').fill('id: single-two\nlayout: bullets\ncustom: retained');
      await page.locator('[data-edit-tab="body"]').click();
      await page.locator('[data-edit-body]').fill('## Edited single-file slide\n\nEdited body line.');
      await page.locator('[data-edit-tab="notes"]').click();
      await page.locator('[data-edit-notes]').fill('Edited single-file notes.');
      await page.locator('[data-edit-save]').click();
      await expectText(page, '.presso-slide.is-active', 'Edited single-file slide');
      await expectText(page, '.presso-slide.is-active', 'Edited body line');

      const source = await fs.readFile(path.join(deck, 'slides.md'), 'utf8');
      expect(source).toContain('# Untouched first slide');
      expect(source).toContain('custom: retained');
      expect(source).toContain('layout: bullets');
      expect(source).toContain('## Edited single-file slide');
      expect(source).toContain('Edited single-file notes.');

      await page.locator('.presso-slide.is-active').dblclick();
      await page.waitForSelector('[data-edit-overlay]:not([hidden])');
      await page.locator('[data-action="edit-new-slide"]').click();
      await expectActiveSlide(page, 2);
      await page.waitForSelector('[data-edit-overlay]:not([hidden])');
      await expectFieldValue(page, '[data-edit-body]', '## Untitled');
      await page.locator('[data-edit-body]').fill('## Created single-file slide\n\nCreated in slides.md.');
      await page.locator('[data-edit-tab="notes"]').click();
      await expectFieldValue(page, '[data-edit-notes]', 'Add speaker notes here.');
      await page.locator('[data-edit-notes]').fill('Created single-file notes.');
      const [saveResponse] = await Promise.all([
        page.waitForResponse((response) => response.request().method() === 'PUT' &&
          new URL(response.url()).pathname === '/edit/slide', { timeout: 5000 }),
        page.locator('[data-edit-save]').click()
      ]);
      expect(saveResponse.ok()).toBe(true);
      await expectText(page, '.presso-slide.is-active', 'Created single-file slide');

      const createdSource = await fs.readFile(path.join(deck, 'slides.md'), 'utf8');
      expect(createdSource).toContain('id: untitled-003');
      expect(createdSource).toContain('## Created single-file slide');
      expect(createdSource).toContain('Created single-file notes.');
    } finally {
      await browser?.close();
      await devServer.close();
    }
  }, 60000);

  it('exports all PDF layouts from real print routes', async () => {
    const deck = await createPdfSmokeDeck();
    const outputs = await exportPdfs(deck);

    expect(outputs.map((file) => path.basename(file))).toEqual([
      'slides.pdf',
      'notes.pdf',
      'speaker.pdf',
      'handout.pdf'
    ]);
    for (const file of outputs) {
      const header = await fs.readFile(file, 'utf8');
      expect(header.startsWith('%PDF')).toBe(true);
    }
  }, 60000);

  it('exports snapshots at the final step or at every step including zero', async () => {
    const deck = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-snapshot-smoke-'));
    tmpRoots.push(deck);
    await fs.mkdir(path.join(deck, 'slides'));
    await fs.writeFile(path.join(deck, 'presso.config.mjs'), `export default {
  size: { width: 320, height: 180 }, notes: { public: 'visible' }
};`);
    await fs.writeFile(path.join(deck, 'slides/001-title.md'), '# Same slide\n\n:::notes\nNOTES_MUST_STAY_OUT\n:::\n');
    await fs.writeFile(path.join(deck, 'slides/002-builds.md'), `# Builds

:::fragment
- First
- Second
:::

<p data-build-item data-build-step="2.5">Ordinary content</p>
`);
    await fs.writeFile(path.join(deck, 'slides/003-end.md'), '# Same slide\n');
    await fs.mkdir(path.join(deck, 'snapshots'));
    await fs.writeFile(path.join(deck, 'snapshots/01-builds.png'), 'previous output');

    const final = await exportSnapshots(deck);
    expect(final.map((file) => path.relative(deck, file))).toEqual([
      'snapshots/00-title.png', 'snapshots/01-builds.png', 'snapshots/02-end.png'
    ]);
    const all = await exportSnapshots(deck, { steps: 'all', outDir: 'all', sheet: true });
    expect(all.map((file) => path.basename(file))).toEqual([
      '00-title-0.png', '01-builds-0.png', '01-builds-1.png', '01-builds-2.png', '02-end-0.png', 'index.html'
    ]);
    const finalBuild = await fs.readFile(final[1]!);
    expect((await fs.readFile(final[0]!)).equals(await fs.readFile(final[2]!))).toBe(true);
    expect(finalBuild.equals(await fs.readFile(all[3]!))).toBe(true);
    expect(finalBuild.equals(await fs.readFile(all[1]!))).toBe(false);
    const sheet = await fs.readFile(all[5]!, 'utf8');
    expect(sheet).toContain('src="01-builds-2.png"');
    expect(sheet).toContain('1 · builds · Step 2');
    expect(sheet).not.toContain('NOTES_MUST_STAY_OUT');

    const scaled = await exportSnapshots(deck, { slides: 'end', scale: 2, motion: true, settleMs: 0, outDir: 'scaled' });
    expect(scaled.map((file) => path.basename(file))).toEqual(['02-end.png']);
    const png = await fs.readFile(scaled[0]!);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([640, 360]);
  }, 60000);

  it('settles delayed snapshot transitions in both motion modes and skips infinite animations', async () => {
    const deck = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-snapshot-settling-'));
    tmpRoots.push(deck);
    await fs.mkdir(path.join(deck, 'slides'));
    await fs.writeFile(path.join(deck, 'presso.config.mjs'), 'export default { size: { width: 320, height: 180 } };');
    await fs.writeFile(path.join(deck, 'theme.css'), `
[data-slide-id="animated"] [data-build-item] { transition: opacity .4s; }
[data-slide-id="animated"] .delayed { opacity: 1; transition: opacity .4s 1s; }
[data-slide-id="animated"] [data-build-visible="false"] .delayed { opacity: 0; }
.loop { position: absolute; width: 0; height: 0; }
[data-slide-id="animated"] .loop { animation: move .1s infinite; }
@keyframes move { to { transform: translateX(1px); } }
`);
    const content = `# Same slide

:::fragment
- First item <span class="delayed">and delayed text</span>
:::

<span class="loop" aria-hidden="true"></span>
`;
    await fs.writeFile(path.join(deck, 'slides/001-plain.md'), content);
    await fs.writeFile(path.join(deck, 'slides/002-animated.md'), content);

    for (const motion of [false, true]) {
      const start = performance.now();
      const outputs = await exportSnapshots(deck, { steps: 'all', motion, outDir: motion ? 'normal' : 'reduced' });
      expect(performance.now() - start).toBeLessThan(10_000);
      const [plain, animated] = await Promise.all([fs.readFile(outputs[1]!), fs.readFile(outputs[3]!)]);
      expect(animated.equals(plain)).toBe(true);
    }
  }, 30000);
});

async function buildExampleDeck(): Promise<string> {
  const dist = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-browser-'));
  tmpRoots.push(dist);
  return buildStatic(path.resolve('examples/basic'), dist);
}

async function buildHostileThemeDeck(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-hostile-theme-'));
  const dist = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-hostile-theme-dist-'));
  tmpRoots.push(root, dist);
  await fs.mkdir(path.join(root, 'slides'), { recursive: true });
  await fs.writeFile(path.join(root, 'theme.css'), `html {
  font-size: 44px;
}

body,
main,
section,
aside,
article,
nav,
header,
footer,
div,
p,
h1,
h2,
h3,
button,
span,
strong {
  margin: 40px;
  padding: 40px;
  color: rgb(255 0 128);
  font-family: Georgia, serif;
  font-size: 72px;
  line-height: 3;
  letter-spacing: .2em;
  text-transform: uppercase;
}

.presso-stage {
  padding: 10rem;
  background: rgb(255 0 0);
}

.presso-slide {
  background: rgb(1 2 3);
  color: rgb(245 245 245);
}

.presso-slide h1 {
  color: rgb(12 34 56);
  font-size: 5rem;
}
`);
  await fs.writeFile(path.join(root, 'presso.config.mjs'), `export default {
  title: 'Hostile Theme Smoke',
  source: { type: 'folder', path: './slides' },
  theme: './theme.css',
  notes: { public: 'toggle' }
};
`);
  await fs.writeFile(path.join(root, 'slides/001-title.md'), `---
id: hostile
layout: title
---

# Hostile Theme

:::notes
Presenter note should stay readable
as one paragraph.

- Bullet notes should inherit presenter sizing.
- Font controls should resize bullet items.
:::
`);
  await fs.writeFile(path.join(root, 'slides/002-next.md'), `---
id: next
layout: statement
---

## Next slide
`);
  return buildStatic(root, dist);
}

async function buildScalingSmokeDeck(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-scaling-smoke-'));
  const dist = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-scaling-smoke-dist-'));
  tmpRoots.push(root, dist);
  await fs.mkdir(path.join(root, 'slides'), { recursive: true });
  await fs.writeFile(path.join(root, 'theme.css'), `.presso-slide {
  padding: 72px;
  font-family: Arial, sans-serif;
}

.presso-slide > .presso-slide-body {
  align-content: start;
  gap: 28px;
}

.presso-slide h1 {
  max-width: none;
  margin: 0;
  font-size: 52px;
  line-height: 1.04;
}

.presso-slide h2 {
  max-width: none;
  margin: 0;
  font-size: 34px;
  line-height: 1.08;
}

.presso-slide p {
  max-width: none;
  margin: 0;
  font-size: 26px;
  line-height: 1.16;
}

.presso-columns {
  --presso-column-gap: 64px;
  --presso-column-align: start;
  --presso-column-content-align: start;
}

.presso-column {
  gap: 20px;
}
`);
  await fs.writeFile(path.join(root, 'presso.config.mjs'), `export default {
  title: 'Scaling Smoke',
  source: { type: 'folder', path: './slides' },
  theme: './theme.css'
};
`);
  await fs.writeFile(path.join(root, 'slides/001-scaling.md'), `---
id: scaling
layout: two-column
---

# Dense operations brief

:::columns
:::column
## Projector view

The launch plan compresses onboarding, instrumentation, partner training, and field enablement into a single rehearsal window with no spare line height for accidental viewport reflow.

Each section should preserve the same visual rhythm when the slide moves from a monitor to a projector because the authored canvas is the contract.
:::

:::column
## Monitor view

The delivery team reviews dependencies, escalation notes, staffing assumptions, and rollout risks side by side so the column balance remains predictable.

Fixed theme sizes are intentionally used here to expose any mismatch between a shrinking slide box and unscaled slide typography.
:::
:::
`);
  return buildStatic(root, dist);
}

async function createIframeDemoDeck(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-iframe-demo-'));
  tmpRoots.push(root);
  await fs.mkdir(path.join(root, 'slides'), { recursive: true });
  await fs.mkdir(path.join(root, 'public/demos/widget'), { recursive: true });
  await fs.writeFile(path.join(root, 'theme.css'), ':root { --presso-accent: #2fc7ff; }\n');
  await fs.writeFile(path.join(root, 'presso.config.mjs'), `export default {
  title: 'Iframe Demo Smoke',
  source: { type: 'folder', path: './slides' },
  theme: './theme.css'
};
`);
  await fs.writeFile(path.join(root, 'slides/001-demo.md'), `---
id: iframe-demo
layout: demo
---

::iframe{src="./demos/widget/" title="Widget demo"}
`);
  await fs.writeFile(path.join(root, 'public/demos/widget/index.html'), `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Widget demo</title>
  <link rel="stylesheet" href="./widget.css">
</head>
<body>
  <h1>Widget demo loaded</h1>
  <p id="state">pending</p>
  <script src="./widget.js"></script>
</body>
</html>
`);
  await fs.writeFile(path.join(root, 'public/demos/widget/widget.css'), 'body { font-family: sans-serif; }\n');
  await fs.writeFile(path.join(root, 'public/demos/widget/widget.js'), 'document.getElementById("state").textContent = "script loaded";\n');
  return root;
}

async function createPdfSmokeDeck(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-pdf-smoke-'));
  tmpRoots.push(root);
  await fs.mkdir(path.join(root, 'slides'), { recursive: true });
  await fs.mkdir(path.join(root, 'assets'), { recursive: true });
  await fs.writeFile(path.join(root, 'theme.css'), ':root { --presso-accent: #007d8f; }\n');
  await fs.writeFile(path.join(root, 'assets/example.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/></svg>\n');
  await fs.writeFile(path.join(root, 'presso.config.mjs'), `export default {
  title: 'PDF Smoke',
  source: { type: 'folder', path: './slides' },
  theme: './theme.css',
  notes: { public: false }
};
`);
  await fs.writeFile(path.join(root, 'slides/001-title.md'), `---
id: title
layout: image
---

![Example](./assets/example.svg)

:::notes
Private speaker notes should be available to local PDF exports.
:::
`);
  await fs.writeFile(path.join(root, 'slides/002-empty.md'), `---
id: empty
layout: statement
---

## Empty notes slide
`);
  return root;
}

async function createEditableSmokeDeck(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-edit-smoke-'));
  tmpRoots.push(root);
  await fs.mkdir(path.join(root, 'slides'), { recursive: true });
  await fs.writeFile(path.join(root, 'theme.css'), ':root { --presso-accent: #d15bff; }\n');
  await fs.writeFile(path.join(root, 'presso.config.mjs'), `export default {
  title: 'Edit Smoke',
  source: { type: 'folder', path: './slides' },
  theme: './theme.css'
};
`);
  await fs.writeFile(path.join(root, 'slides/001-original.md'), `---
id: original
layout: statement
custom: keep-me
---

# Original slide

:::notes
Original notes.
:::
`);
  await fs.writeFile(path.join(root, 'slides/002-untouched.md'), `---
id: untouched
layout: bullets
---

## Untouched slide

- Do not edit
`);
  return root;
}

async function createSingleFileSmokeDeck(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-edit-single-smoke-'));
  tmpRoots.push(root);
  await fs.writeFile(path.join(root, 'theme.css'), ':root { --presso-accent: #d15bff; }\n');
  await fs.writeFile(path.join(root, 'presso.config.mjs'), `export default {
  title: 'Single File Edit Smoke',
  source: { type: 'file', path: './slides.md' },
  theme: './theme.css'
};
`);
  await fs.writeFile(path.join(root, 'slides.md'), `::slide
---
id: single-one
layout: title
---

# Untouched first slide

::slide
---
id: single-two
layout: statement
custom: keep-me
---

## Original single-file slide

:::notes
Original single-file notes.
:::
`);
  return root;
}

async function launchBrowser(chromium: typeof import('playwright').chromium, args?: string[]): Promise<Browser> {
  const executablePath = process.env.PRESSO_PLAYWRIGHT_EXECUTABLE ?? localChromePath();
  return chromium.launch({ executablePath, args });
}

function localChromePath(): string | undefined {
  const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  return existsSync(chromePath) ? chromePath : undefined;
}

async function expectActiveSlide(page: Page, index = 0): Promise<void> {
  await page.waitForSelector(`.presso-slide.is-active[data-slide-index="${index}"]`);
  await expectCurrentSlide(page, index);
  expect(await page.locator('.presso-slide.is-active').evaluate((slide) => getComputedStyle(slide).display)).toBe('grid');
}

async function expectSlideNavigation(page: Page, index: number, nav: 'start' | 'forward' | 'back' | 'jump'): Promise<void> {
  await page.locator(`.presso-slide.is-active[data-slide-index="${index}"][data-nav="${nav}"]`).waitFor({ state: 'attached', timeout: 5000 });
  expect(await page.locator('.presso-slide:not(.is-active)[data-nav]').count()).toBe(0);
}

async function expectActiveLayout(page: Page, layout: { id: string; layout: string }): Promise<void> {
  const slide = page.locator(`.presso-slide.is-active[data-slide-id="${layout.id}"]`);
  await slide.waitFor();
  expect(await slide.getAttribute('data-layout')).toBe(layout.layout);
  const bodyBox = await slide.locator(':scope > .presso-slide-body').boundingBox();
  expect(bodyBox?.width ?? 0).toBeGreaterThan(20);
  expect(bodyBox?.height ?? 0).toBeGreaterThan(20);
  if (layout.layout === 'two-column') {
    await slide.locator('.presso-columns').waitFor();
    await expectColumnGrid(page);
  }
}

async function expectColumnGrid(page: Page): Promise<void> {
  const layout = await page.evaluate(() => {
    const columns = document.querySelector('.presso-slide.is-active .presso-columns');
    if (!(columns instanceof HTMLElement)) throw new Error('Missing active columns');
    const columnCount = columns.querySelectorAll(':scope > .presso-column').length;
    const style = getComputedStyle(columns);
    const rect = columns.getBoundingClientRect();
    return {
      columnCount,
      display: style.display,
      template: style.gridTemplateColumns,
      width: rect.width
    };
  });

  expect(layout.columnCount).toBe(2);
  expect(layout.display).toBe('grid');
  expect(layout.template).toContain('px');
  expect(layout.width).toBeGreaterThan(100);
}

async function expectPresenterLayout(page: Page): Promise<void> {
  const layout = await page.evaluate(() => {
    const box = (selector: string) => {
      const el = document.querySelector(selector);
      if (!(el instanceof HTMLElement)) throw new Error(`Missing ${selector}`);
      const rect = el.getBoundingClientRect();
      return { height: rect.height, width: rect.width };
    };
    return {
      current: box('aside > section[aria-label="Current slide"]'),
      next: box('aside > section[aria-label="Next slide"]'),
      notes: box('main > section[aria-label="Speaker notes"]')
    };
  });
  const notesArea = layout.notes.width * layout.notes.height;
  const currentArea = layout.current.width * layout.current.height;
  const nextArea = layout.next.width * layout.next.height;
  expect(notesArea).toBeGreaterThan(currentArea * 2);
  expect(Math.abs(currentArea - nextArea) / Math.max(currentArea, nextArea)).toBeLessThan(0.25);
}

async function expectPresenterPreviewsFit(page: Page): Promise<void> {
  const previews = await page.evaluate(() => {
    const preview = (name: string, frameSelector: string, slideSelector: string) => {
      const frame = document.querySelector(frameSelector);
      if (!(frame instanceof HTMLElement)) throw new Error(`Missing ${name} preview frame`);
      const section = frame.closest('section');
      if (!(section instanceof HTMLElement)) throw new Error(`Missing ${name} preview section`);
      const slide = frame.querySelector(slideSelector);
      if (!(slide instanceof HTMLElement)) throw new Error(`Missing ${name} preview slide`);
      const heading = section.querySelector('h3');
      if (!(heading instanceof HTMLElement)) throw new Error(`Missing ${name} preview heading`);
      const frameRect = frame.getBoundingClientRect();
      const headingRect = heading.getBoundingClientRect();
      const sectionRect = section.getBoundingClientRect();
      const slideRect = slide.getBoundingClientRect();
      return {
        name,
        frameBackground: getComputedStyle(frame).backgroundColor,
        frameTop: frameRect.top,
        headingBottom: headingRect.bottom,
        sectionBottom: sectionRect.bottom,
        frameHeight: frameRect.height,
        frameWidth: frameRect.width,
        slideBottom: slideRect.bottom - frameRect.bottom,
        slideHeight: slideRect.height,
        slideLeft: slideRect.left - frameRect.left,
        slideRight: slideRect.right - frameRect.right,
        slideTop: slideRect.top - frameRect.top,
        slideWidth: slideRect.width,
        viewportHeight: window.innerHeight
      };
    };
    return [
      preview('current', 'aside > section[aria-label="Current slide"] .presso-stage', '.presso-slide.is-active'),
      preview('next', 'aside > section[aria-label="Next slide"] [data-next-preview]', '.presso-slide')
    ];
  });

  for (const preview of previews) {
    expect(preview.slideWidth / preview.slideHeight, `${preview.name} preview slide ratio`).toBeCloseTo(16 / 9, 1);
    expect(preview.frameTop, `${preview.name} preview frame below heading`).toBeGreaterThanOrEqual(preview.headingBottom);
    expect(preview.sectionBottom, `${preview.name} preview section visible`).toBeLessThanOrEqual(preview.viewportHeight + 1);
    expect(preview.slideWidth, `${preview.name} preview width`).toBeLessThanOrEqual(preview.frameWidth + 1);
    expect(preview.slideHeight, `${preview.name} preview height`).toBeLessThanOrEqual(preview.frameHeight + 1);
    expect(preview.slideLeft, `${preview.name} preview left`).toBeGreaterThanOrEqual(-1);
    expect(preview.slideTop, `${preview.name} preview top`).toBeGreaterThanOrEqual(-1);
    expect(preview.slideRight, `${preview.name} preview right`).toBeLessThanOrEqual(1);
    expect(preview.slideBottom, `${preview.name} preview bottom`).toBeLessThanOrEqual(1);
  }
  expect(previews[0]?.frameBackground, 'preview frame backgrounds').toBe(previews[1]?.frameBackground);
}

async function dispatchTouchSwipe(page: Page, direction: 'left' | 'right'): Promise<void> {
  await page.evaluate((direction) => {
    const target = document.querySelector('.presso-slide.is-active') || document.body;
    if (!(target instanceof Element)) throw new Error('Missing swipe target');
    const rect = target.getBoundingClientRect();
    const startX = rect.left + rect.width * (direction === 'left' ? 0.8 : 0.2);
    const endX = rect.left + rect.width * (direction === 'left' ? 0.2 : 0.8);
    const y = rect.top + rect.height * 0.5;
    const init = {
      bubbles: true,
      cancelable: true,
      clientY: y,
      isPrimary: true,
      pointerId: 17,
      pointerType: 'touch'
    };
    target.dispatchEvent(new PointerEvent('pointerdown', { ...init, clientX: startX }));
    target.dispatchEvent(new PointerEvent('pointermove', { ...init, clientX: endX }));
    target.dispatchEvent(new PointerEvent('pointerup', { ...init, clientX: endX }));
  }, direction);
}

async function expectScaledSlideLayoutInvariant(page: Page, url: string): Promise<void> {
  const samples = [];
  const viewports = [
    { width: 1024, height: 576 },
    { width: 1920, height: 1080 },
    { width: 2048, height: 1152 }
  ];
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto(url, { waitUntil: 'networkidle' });
    await expectActiveSlide(page);
    await expectSlideFitsViewport(page);
    samples.push(await collectScaledSlideLayout(page));
  }

  const base = samples[0]!;
  for (const sample of samples) {
    expect(sample.slide.width / sample.slide.height, `${sample.viewport.width} slide ratio`).toBeCloseTo(16 / 9, 2);
    expect(sample.stage.width, `${sample.viewport.width} stage width`).toBeCloseTo(sample.slide.width, 0);
    expect(sample.stage.height, `${sample.viewport.width} stage height`).toBeCloseTo(sample.slide.height, 0);
    expect(sample.controlHeight, `${sample.viewport.width} chrome control height`).toBeCloseTo(base.controlHeight, 0);
    expect(sample.lines.length, `${sample.viewport.width} measured text elements`).toBe(base.lines.length);
    for (const [index, line] of sample.lines.entries()) {
      const expected = base.lines[index]!;
      expect(line.text, `${sample.viewport.width} text ${index}`).toBe(expected.text);
      expect(line.rects.length, `${sample.viewport.width} line count for ${line.text}`).toBe(expected.rects.length);
      for (const [rectIndex, rect] of line.rects.entries()) {
        const expectedRect = expected.rects[rectIndex]!;
        expect(rect.left, `${sample.viewport.width} line ${index}.${rectIndex} left`).toBeCloseTo(expectedRect.left, 2);
        expect(rect.top, `${sample.viewport.width} line ${index}.${rectIndex} top`).toBeCloseTo(expectedRect.top, 2);
        expect(rect.width, `${sample.viewport.width} line ${index}.${rectIndex} width`).toBeCloseTo(expectedRect.width, 2);
        expect(rect.height, `${sample.viewport.width} line ${index}.${rectIndex} height`).toBeCloseTo(expectedRect.height, 2);
      }
    }
  }
}

async function collectScaledSlideLayout(page: Page): Promise<{
  controlHeight: number;
  lines: { rects: { height: number; left: number; top: number; width: number }[]; text: string }[];
  slide: { height: number; width: number };
  stage: { height: number; width: number };
  viewport: { height: number; width: number };
}> {
  return page.evaluate(() => {
    const slide = document.querySelector('.presso-slide.is-active');
    if (!(slide instanceof HTMLElement)) throw new Error('Missing active slide');
    const stage = slide.closest('.presso-stage');
    if (!(stage instanceof HTMLElement)) throw new Error('Missing slide stage');
    const control = document.querySelector('[data-presentation-controls] button');
    if (!(control instanceof HTMLElement)) throw new Error('Missing presentation control');
    const slideRect = slide.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    const controlRect = control.getBoundingClientRect();
    const normalizedLineRects = (element: HTMLElement) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const rects = Array.from(range.getClientRects())
        .filter((rect) => rect.width > 0 && rect.height > 0)
        .map((rect) => ({
          height: (rect.height / slideRect.height),
          left: ((rect.left - slideRect.left) / slideRect.width),
          top: ((rect.top - slideRect.top) / slideRect.height),
          width: (rect.width / slideRect.width)
        }));
      range.detach();
      return rects;
    };

    return {
      controlHeight: controlRect.height,
      lines: Array.from(slide.querySelectorAll('.presso-slide-body h1, .presso-slide-body h2, .presso-slide-body p'))
        .map((element) => {
          if (!(element instanceof HTMLElement)) throw new Error('Unexpected measured element');
          return {
            rects: normalizedLineRects(element),
            text: element.textContent?.replace(/\s+/g, ' ').trim() ?? ''
          };
        }),
      slide: { height: slideRect.height, width: slideRect.width },
      stage: { height: stageRect.height, width: stageRect.width },
      viewport: { height: window.innerHeight, width: window.innerWidth }
    };
  });
}

async function expectPublicDemoFrame(page: Page): Promise<void> {
  await page.waitForSelector('iframe[title="Widget demo"]');
  await page.waitForFunction(() => {
    const iframe = document.querySelector('iframe[title="Widget demo"]') as HTMLIFrameElement | null;
    const doc = iframe?.contentDocument;
    const text = doc?.body?.textContent ?? '';
    return doc?.contentType === 'text/html'
      && text.includes('Widget demo loaded')
      && text.includes('script loaded');
  });

  const demo = await page.evaluate(() => {
    const iframe = document.querySelector('iframe[title="Widget demo"]') as HTMLIFrameElement | null;
    const doc = iframe?.contentDocument;
    return {
      contentType: doc?.contentType,
      location: iframe?.contentWindow?.location.href,
      text: doc?.body?.textContent
    };
  });
  expect(demo.contentType).toBe('text/html');
  expect(demo.location).toContain('/demos/widget/');
  expect(demo.text).toContain('Widget demo loaded');
  expect(demo.text).toContain('script loaded');
}

async function expectTeleprompter(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const notes = document.querySelector('[data-current-notes]');
    return notes instanceof HTMLElement && notes.scrollHeight > notes.clientHeight;
  }, undefined, { timeout: 5000 });

  await expectText(page, '[data-teleprompter-wpm]', '160 wpm');
  await page.locator('[data-action="teleprompter-faster"]').click();
  await expectText(page, '[data-teleprompter-wpm]', '170 wpm');
  await page.locator('[data-action="teleprompter-slower"]').click();
  await expectText(page, '[data-teleprompter-wpm]', '160 wpm');
  for (let i = 0; i < 6; i++) await page.locator('[data-action="teleprompter-faster"]').click();
  await expectText(page, '[data-teleprompter-wpm]', '220 wpm');
  expect(await page.evaluate(() => sessionStorage.getItem('presso:teleprompter-wpm'))).toBe('220');

  await page.locator('[data-action="teleprompter-toggle"]').click();
  expect(await page.locator('body').getAttribute('data-teleprompter')).toBe('running');
  await page.waitForTimeout(250);
  expect(await notesScrollTop(page)).toBe(0);
  await page.waitForFunction(() => {
    const notes = document.querySelector('[data-current-notes]');
    return notes instanceof HTMLElement && notes.scrollTop > 0;
  }, undefined, { timeout: 6000 });
  const runningScroll = await notesScrollTop(page);
  expect(runningScroll).toBeGreaterThan(0);
  await page.waitForFunction(() => Number(document.querySelector('[data-notes-progress]')?.getAttribute('aria-valuenow')) > 0);
  expect(await notesProgress(page)).toBeGreaterThan(0);

  await page.locator('[data-action="teleprompter-pause"]').click();
  await page.waitForTimeout(100);
  const pausedScroll = await notesScrollTop(page);
  await page.waitForTimeout(900);
  expect(await notesScrollTop(page)).toBe(pausedScroll);

  await page.locator('[data-action="teleprompter-pause"]').click();
  await page.waitForFunction((previous) => {
    const notes = document.querySelector('[data-current-notes]');
    return notes instanceof HTMLElement && notes.scrollTop > Number(previous);
  }, pausedScroll, { timeout: 4000 });

  await page.locator('[data-action="teleprompter-reset"]').click();
  expect(await notesScrollTop(page)).toBe(0);
  expect(await notesProgress(page)).toBe(0);

  await page.locator('[data-action="next"]').click();
  await expectCurrentSlide(page, 1);
  expect(await page.locator('body').getAttribute('data-teleprompter')).toBe('running');
  expect(await notesScrollTop(page)).toBe(0);
  await page.waitForTimeout(250);
  expect(await notesScrollTop(page)).toBe(0);
  await page.waitForFunction(() => {
    const notes = document.querySelector('[data-current-notes]');
    return notes instanceof HTMLElement && notes.scrollTop > 0;
  }, undefined, { timeout: 6000 });
}

async function notesScrollTop(page: Page): Promise<number> {
  return page.locator('[data-current-notes]').evaluate((notes) => Math.round(notes.scrollTop));
}

async function notesProgress(page: Page): Promise<number> {
  return page.locator('[data-notes-progress]').evaluate((progress) => Number(progress.getAttribute('aria-valuenow')));
}

async function expectRenderedSlides(page: Page): Promise<void> {
  await page.waitForSelector('.presso-slide');
  expect(await page.locator('.presso-slide').count()).toBeGreaterThan(0);
  expect(await page.locator('.presso-slide').first().evaluate((slide) => getComputedStyle(slide).display)).toBe('grid');
}

async function expectPrintRoute(page: Page, route: string): Promise<void> {
  if (route === '/print/notes/') {
    await page.waitForSelector('.presso-print-notes-page');
    await expectText(page, '.presso-print-notes-page header p', 'Speaker notes');
    await expectNotesOverflowPages(page);
    return;
  }
  if (route === '/print/handout/' || route === '/print/notes-side/') {
    await page.waitForSelector('.presso-print-handout-page .presso-slide');
    await expectPrintedSlideKeepsTheme(page, '.presso-print-handout-page .presso-slide');
    await expectHandoutSlidePreview(page);
    await expectHandoutOverflowKeepsSlideContext(page);
    await expectHandoutNotesPanel(page);
    return;
  }
  if (route === '/print/speaker/' || route === '/print/notes-pages/') {
    await page.waitForSelector('.presso-print-slide-page .presso-slide');
    await page.waitForSelector('.presso-print-notes-page');
    await expectPrintedSlideKeepsTheme(page, '.presso-print-slide-page .presso-slide');
    await expectText(page, '.presso-print-notes-page header p', 'Speaker notes');
    await expectNotesOverflowPages(page);
    return;
  }
  await expectRenderedSlides(page);
  await expectPrintedSlideKeepsTheme(page, '.presso-slide');
}

async function expectPrintedSlideKeepsTheme(page: Page, selector: string): Promise<void> {
  const style = await page.locator(selector).first().evaluate((slide) => {
    const computed = getComputedStyle(slide);
    return {
      backgroundColor: computed.backgroundColor,
      color: computed.color
    };
  });
  expect(style.backgroundColor).not.toBe('rgb(255, 255, 255)');
  expect(style.color).not.toBe('rgb(17, 17, 17)');
}

async function expectHandoutNotesPanel(page: Page): Promise<void> {
  const style = await page.locator('.presso-print-handout-page .presso-print-notes-page').first().evaluate((panel) => {
    const computed = getComputedStyle(panel);
    const notes = panel.querySelector('.presso-print-notes');
    if (!(notes instanceof HTMLElement)) throw new Error('Handout notes body was not rendered.');
    return {
      borderLeftWidth: parseFloat(computed.borderLeftWidth),
      notesFontSize: parseFloat(getComputedStyle(notes).fontSize)
    };
  });
  expect(style.borderLeftWidth).toBeGreaterThan(4);
  expect(style.notesFontSize).toBeLessThan(15);
}

async function expectHandoutSlidePreview(page: Page): Promise<void> {
  const metrics = await page.locator('.presso-print-handout-page').first().evaluate((pageEl) => {
    const well = pageEl.querySelector('.presso-print-handout-slide');
    const preview = pageEl.querySelector('.presso-print-handout-slide-scale');
    if (!(well instanceof HTMLElement) || !(preview instanceof HTMLElement)) {
      throw new Error('Handout slide preview was not rendered.');
    }
    const wellRect = well.getBoundingClientRect();
    const previewRect = preview.getBoundingClientRect();
    return {
      centerDelta: Math.abs((wellRect.top + wellRect.height / 2) - (previewRect.top + previewRect.height / 2)),
      previewHeight: previewRect.height,
      previewWidth: previewRect.width,
      wellHeight: wellRect.height,
      wellWidth: wellRect.width
    };
  });
  expect(metrics.previewWidth).toBeLessThan(metrics.wellWidth);
  expect(metrics.previewHeight).toBeLessThan(metrics.wellHeight);
  expect(metrics.centerDelta).toBeLessThan(2);
}

async function expectHandoutOverflowKeepsSlideContext(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => {
    const pages = Array.from(document.querySelectorAll('.presso-print-handout-page'));
    return {
      continuationPages: pages.filter((pageEl) => Number((pageEl as HTMLElement).dataset.handoutParts ?? '1') > 1).length,
      missingPreviewCount: pages.filter((pageEl) => !pageEl.querySelector('.presso-print-handout-slide-scale .presso-slide')).length,
      pageCount: pages.length
    };
  });
  expect(metrics.pageCount).toBeGreaterThan(starterLayouts.length);
  expect(metrics.continuationPages).toBeGreaterThan(1);
  expect(metrics.missingPreviewCount).toBe(0);
}

async function expectNotesOverflowPages(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => {
    const notesPages = Array.from(document.querySelectorAll('.presso-print-notes-page'));
    return {
      continuationLabels: notesPages.filter((pageEl) => pageEl.querySelector('header p')?.textContent?.includes('notes 2/')).length,
      notesPageCount: notesPages.length
    };
  });
  expect(metrics.notesPageCount).toBeGreaterThan(starterLayouts.length);
  expect(metrics.continuationLabels).toBeGreaterThan(0);
}

async function expectProgress(page: Page, expectedPercent: number): Promise<void> {
  const value = await page.locator('.presso-progress > span').evaluate((progress) => Number.parseFloat((progress as HTMLElement).style.width));
  expect(value).toBeCloseTo(expectedPercent, 2);
}

async function expectPresentationControlsHidden(page: Page): Promise<void> {
  await expectPresentationControlsOpacity(page, 0);
}

async function expectPresentationControlsVisible(page: Page): Promise<void> {
  await expectPresentationControlsOpacity(page, 1);
}

async function expectPresentationControlsOpacity(page: Page, expected: number): Promise<void> {
  await page.waitForFunction((expected) => {
    const controls = document.querySelector('[data-presentation-controls]');
    return controls && Math.abs(Number(getComputedStyle(controls).opacity) - expected) < 0.05;
  }, expected);
}

async function expectRuntimeAssets(page: Page): Promise<void> {
  const { assetHrefs, themeStyles } = await page.evaluate(() => ({
    assetHrefs: [
      ...Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')).map((link) => link.href),
      ...Array.from(document.querySelectorAll<HTMLScriptElement>('script[src]')).map((script) => script.src)
    ],
    themeStyles: Array.from(document.querySelectorAll<HTMLStyleElement>('style[data-presso-theme]')).map((style) => style.textContent || '')
  }));
  expect(assetHrefs.some((href) => href.includes('/_presso/presso.css'))).toBe(true);
  expect(assetHrefs.some((href) => href.includes('/_presso/presso-runtime.js'))).toBe(true);
  expect(themeStyles.some((style) => style.includes('theme.css') && style.includes('layer(presso.theme)'))).toBe(true);
}

async function expectSoftWrappedNotes(page: Page, selector: string, text: string): Promise<void> {
  await page.waitForSelector(selector);
  const metrics = await page.locator(selector).first().evaluate((element) => ({
    html: element.innerHTML,
    text: (element.textContent ?? '').replace(/\s+/g, ' ').trim()
  }));

  expect(metrics.text).toContain(text);
  expect(metrics.html).not.toContain('<br');
}

async function expectPresenterChromeIgnoresHostileTheme(page: Page): Promise<void> {
  const metrics = await presenterNotesTypography(page);
  expect(metrics.notesFontFamily).not.toContain('Georgia');
  expect(metrics.notesFontSize).toBeCloseTo(20, 0);
  expect(metrics.notesLineHeight).toBeCloseTo(29, 0);
  expect(metrics.notesColor).toBe('rgb(255, 255, 255)');
  expect(metrics.paragraphFontSize).toBeCloseTo(20, 0);
  expect(metrics.paragraphColor).toBe('rgb(255, 255, 255)');
  expect(metrics.paragraphTextTransform).toBe('none');
  expect(metrics.listFontSize).toBeCloseTo(20, 0);
  expect(metrics.listItemFontSize).toBeCloseTo(20, 0);
  expect(metrics.buttonFontFamily).not.toContain('Georgia');
  expect(metrics.buttonFontSize).toBeLessThan(24);
  expect(metrics.buttonHeight).toBeLessThan(80);
}

async function expectPresenterNotesListSizingTracksControls(page: Page): Promise<void> {
  const initial = await presenterNotesTypography(page);
  await page.locator('[data-action="font-plus"]').click();
  const larger = await presenterNotesTypography(page);
  expect(larger.notesFontSize).toBeGreaterThan(initial.notesFontSize);
  expect(larger.listFontSize).toBeCloseTo(larger.notesFontSize, 0);
  expect(larger.listItemFontSize).toBeCloseTo(larger.notesFontSize, 0);
}

async function presenterNotesTypography(page: Page) {
  return page.locator('article[data-current-notes]').evaluate((notes) => {
    const paragraph = notes.querySelector('p');
    if (!(paragraph instanceof HTMLElement)) throw new Error('Presenter notes paragraph was not rendered.');
    const list = notes.querySelector('ul');
    if (!(list instanceof HTMLElement)) throw new Error('Presenter notes list was not rendered.');
    const listItem = notes.querySelector('li');
    if (!(listItem instanceof HTMLElement)) throw new Error('Presenter notes list item was not rendered.');
    const notesStyle = getComputedStyle(notes);
    const paragraphStyle = getComputedStyle(paragraph);
    const listStyle = getComputedStyle(list);
    const listItemStyle = getComputedStyle(listItem);
    const nextButton = document.querySelector('button[data-action="next"]');
    if (!(nextButton instanceof HTMLElement)) throw new Error('Presenter next button was not rendered.');
    const buttonStyle = getComputedStyle(nextButton);
    const buttonRect = nextButton.getBoundingClientRect();
    return {
      buttonFontFamily: buttonStyle.fontFamily,
      buttonFontSize: parseFloat(buttonStyle.fontSize),
      buttonHeight: buttonRect.height,
      notesColor: notesStyle.color,
      notesFontFamily: notesStyle.fontFamily,
      notesFontSize: parseFloat(notesStyle.fontSize),
      notesLineHeight: parseFloat(notesStyle.lineHeight),
      paragraphColor: paragraphStyle.color,
      paragraphFontSize: parseFloat(paragraphStyle.fontSize),
      paragraphTextTransform: paragraphStyle.textTransform,
      listFontSize: parseFloat(listStyle.fontSize),
      listItemFontSize: parseFloat(listItemStyle.fontSize)
    };
  });
}

async function expectControlChromeIgnoresHostileTheme(page: Page): Promise<void> {
  const metrics = await page.locator('button[data-action="next"]').evaluate((button) => {
    const style = getComputedStyle(button);
    const rect = button.getBoundingClientRect();
    return {
      fontFamily: style.fontFamily,
      fontSize: parseFloat(style.fontSize),
      height: rect.height
    };
  });
  expect(metrics.fontFamily).not.toContain('Georgia');
  expect(metrics.fontSize).toBeLessThan(60);
  expect(metrics.height).toBeLessThan(180);
}

async function expectSlidePreviewKeepsTheme(page: Page): Promise<void> {
  const metrics = await page.locator('.presso-slide.is-active').evaluate((slide) => {
    const heading = slide.querySelector('h1');
    if (!(heading instanceof HTMLElement)) throw new Error('Active slide heading was not rendered.');
    return {
      background: getComputedStyle(slide).backgroundColor,
      headingColor: getComputedStyle(heading).color
    };
  });
  expect(metrics.background).toBe('rgb(1, 2, 3)');
  expect(metrics.headingColor).toBe('rgb(12, 34, 56)');
}

async function hoverPresentationControls(page: Page): Promise<void> {
  const box = await page.locator('[data-presentation-controls]').boundingBox();
  if (!box) throw new Error('Presentation controls were not visible in layout.');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}

async function expectSlideFitsViewport(page: Page): Promise<void> {
  const bounds = await page.locator('.presso-slide.is-active').evaluate((slide) => {
    const rect = slide.getBoundingClientRect();
    const stage = slide.closest('.presso-stage');
    if (!(stage instanceof HTMLElement)) throw new Error('Active slide is not inside a stage.');
    const stageStyle = getComputedStyle(stage);
    const ratio = Number(getComputedStyle(document.documentElement).getPropertyValue('--presso-slide-ratio').split('/')[0])
      / Number(getComputedStyle(document.documentElement).getPropertyValue('--presso-slide-ratio').split('/')[1]);
    const availableWidth = window.innerWidth - parseFloat(stageStyle.paddingLeft) - parseFloat(stageStyle.paddingRight);
    const availableHeight = window.innerHeight - parseFloat(stageStyle.paddingTop) - parseFloat(stageStyle.paddingBottom);
    return {
      documentWidth: document.documentElement.scrollWidth,
      expectedWidth: Math.min(availableWidth, availableHeight * ratio),
      height: rect.height,
      left: rect.left,
      right: rect.right,
      viewportWidth: window.innerWidth,
      width: rect.width
    };
  });
  expect(bounds.left).toBeGreaterThanOrEqual(-1);
  expect(bounds.right).toBeLessThanOrEqual(bounds.viewportWidth + 1);
  expect(bounds.documentWidth).toBeLessThanOrEqual(bounds.viewportWidth + 1);
  expect(bounds.width / bounds.height).toBeCloseTo(16 / 9, 2);
  expect(bounds.width).toBeCloseTo(bounds.expectedWidth, 1);
}

async function expectCurrentSlide(page: Page, index: number): Promise<void> {
  await page.waitForFunction((expected) => document.body.dataset.currentSlide === String(expected), index, { polling: 50 });
  expect(await page.locator('body').getAttribute('data-current-slide')).toBe(String(index));
}

async function expectCurrentBuildStep(page: Page, buildStep: number): Promise<void> {
  await page.waitForFunction((expected) => document.body.dataset.currentBuildStep === String(expected), buildStep, { polling: 50 });
  expect(await page.locator('body').getAttribute('data-current-build-step')).toBe(String(buildStep));
}

async function expectBuildItemVisible(page: Page, step: number, visible: boolean): Promise<void> {
  await page.waitForFunction(({ step, visible }) => {
    const item = document.querySelector(`.presso-slide.is-active [data-build-step="${step}"]`);
    if (!(item instanceof HTMLElement)) return false;
    const style = getComputedStyle(item);
    return visible
      ? item.dataset.buildVisible === 'true' && style.visibility !== 'hidden'
      : item.dataset.buildVisible === 'false' && style.visibility === 'hidden';
  }, { step, visible });
}

async function expectBuildItemsVisible(page: Page, selector: string): Promise<void> {
  await page.waitForFunction((selector) => {
    const items = Array.from(document.querySelectorAll(`${selector} [data-build-item]`));
    return items.length > 0 && items.every((item) => {
      if (!(item instanceof HTMLElement)) return false;
      return item.dataset.buildVisible !== 'false' && getComputedStyle(item).visibility !== 'hidden';
    });
  }, selector);
}

async function expectServerState(origin: string, index: number, buildStep = 0): Promise<void> {
  const response = await fetch(`${origin}/state`);
  expect(response.ok).toBe(true);
  expect(await response.json()).toMatchObject({ buildStep, index });
}

async function expectText(page: Page, selector: string, text: string): Promise<void> {
  await page.waitForSelector(selector);
  await page.waitForFunction(
    ({ selector, text }) => document.querySelector(selector)?.textContent?.includes(text),
    { selector, text },
    { polling: 50 }
  );
  expect(await page.locator(selector).first().textContent()).toContain(text);
}

async function expectFieldValue(page: Page, selector: string, text: string): Promise<void> {
  await page.waitForSelector(selector);
  expect(await page.locator(selector).inputValue()).toBe(text);
}

async function startDevServer(deckDir = 'examples/basic'): Promise<{ close: () => Promise<void>; origin: string }> {
  const port = await getFreePort();
  const child = spawn(process.execPath, [
    'packages/server/dist/cli.js',
    'dev',
    deckDir,
    `--port=${port}`
  ], { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] });

  try {
    await waitForDevServer(child, port);
  } catch (error) {
    await closeChild(child);
    throw error;
  }
  return {
    close: () => closeChild(child),
    origin: `http://127.0.0.1:${port}`
  };
}

async function waitForDevServer(child: ChildProcessWithoutNullStreams, port: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Presso dev server did not start on port ${port}.\n${output}`));
    }, 10000);
    const onData = (chunk: Buffer) => {
      output += chunk.toString('utf8');
      if (output.includes(`http://localhost:${port}`)) {
        cleanup();
        resolve();
      }
    };
    const onExit = () => {
      cleanup();
      reject(new Error(`Presso dev server exited before listening.\n${output}`));
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.stdout.off('data', onData);
      child.stderr.off('data', onData);
      child.off('exit', onExit);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.once('exit', onExit);
  });
}

async function closeChild(child: ChildProcessWithoutNullStreams): Promise<void> {
  if (child.exitCode !== null) return;
  child.kill();
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 2000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function getFreePort(): Promise<number> {
  const server = http.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not allocate a local port.');
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return address.port;
}

async function serveStatic(root: string): Promise<{ close: () => Promise<void>; origin: string }> {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const filePath = await resolveStaticFile(root, url.pathname);
      if (!filePath) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'content-type': contentType(filePath) });
      res.end(await fs.readFile(filePath));
    } catch (error) {
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(error instanceof Error ? error.stack : String(error));
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Static smoke server did not bind to a TCP port.');
  return {
    close: () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
    origin: `http://127.0.0.1:${address.port}`
  };
}

async function resolveStaticFile(root: string, pathname: string): Promise<string | undefined> {
  const clean = decodeURIComponent(pathname).replace(/^\/+/, '');
  const candidate = path.resolve(root, clean);
  if (!isInside(root, candidate)) return undefined;

  const stat = await fs.stat(candidate).catch(() => undefined);
  if (stat?.isDirectory()) {
    return resolveStaticFile(root, path.join(pathname, 'index.html'));
  }
  if (stat?.isFile()) return candidate;
  if (!path.extname(candidate)) {
    const indexPath = path.join(candidate, 'index.html');
    const indexStat = await fs.stat(indexPath).catch(() => undefined);
    if (indexStat?.isFile() && isInside(root, indexPath)) return indexPath;
  }
  return undefined;
}

function isInside(root: string, file: string): boolean {
  const relative = path.relative(path.resolve(root), file);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function contentType(file: string): string {
  if (file.endsWith('.css')) return 'text/css; charset=utf-8';
  if (file.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (file.endsWith('.json')) return 'application/json; charset=utf-8';
  if (file.endsWith('.svg')) return 'image/svg+xml';
  return 'text/html; charset=utf-8';
}
