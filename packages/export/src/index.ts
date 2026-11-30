import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { compileDeck, copyDir, pathExists, type Deck, type NotesPublicPolicy, type Slide, type SlideBackground } from '@ajfisher/presso-core';
import { readLayoutCheckScript, readRuntimeAsset, renderPage, renderSnapshotSheet, renderTranscriptMarkdown, runtimeAssetNames, type RenderMode, type TranscriptProfile } from '@ajfisher/presso-runtime';
import type { Browser, Page } from 'playwright';
import { forEachSlideStep, selectSnapshotSlides, type SlideStepOptions } from './slide-steps.js';

export { forEachSlideStep, selectSnapshotSlides, type SlideStepOptions } from './slide-steps.js';

export const PDF_LAYOUTS = ['slides', 'notes', 'speaker', 'handout'] as const;
export type PdfLayout = typeof PDF_LAYOUTS[number];

export interface SnapshotOptions {
  slides?: string;
  steps?: SlideStepOptions['steps'];
  outDir?: string;
  scale?: number;
  motion?: boolean;
  settleMs?: number;
  sheet?: boolean;
}

type LayoutFinding = { element: string; pixels: number } & (
  | { kind: 'outside'; edge: 'left' | 'right' | 'top' | 'bottom' }
  | { kind: 'body-overflow'; dimension: 'width' | 'height' }
  | { kind: 'heading-overlap'; heading: string }
);

export type DeckCheckFinding = LayoutFinding & { slideIndex: number; slideId: string; step: number };

interface LayoutCheckWindow extends Window {
  pressoCheckLayout(tolerance: number): Array<{ node: number; finding: LayoutFinding }>;
}

interface PdfJob {
  layout: PdfLayout;
  outFile?: string;
}

interface TranscriptExportOptions {
  fragment?: boolean;
  profile?: TranscriptProfile;
}

interface PublicDeckManifest {
  schemaVersion: 1;
  deck: DeckMetadata & {
    aspectRatio: string;
    size: {
      height: number;
      width: number;
    };
    theme: string;
  };
  notes: {
    public: NotesPublicPolicy;
  };
  slides: PublicSlideManifest[];
}

interface PublicSlideManifest {
  id: string;
  index: number;
  title: string;
  layout: string;
  class: string[];
  buildSteps: number;
  bodyHtml: string;
  background?: SlideBackground;
  notesHtml?: string;
  targetTimeSeconds?: number;
  time?: string;
}

interface StaticServer {
  close: () => Promise<void>;
  origin: string;
}

export interface DeckMetadata {
  title: string;
  author: string;
  tags: string[];
  event?: string;
  date?: string;
  excerpt?: string;
  featureImage?: string;
  baseUrl?: string;
  canonicalUrl?: string;
  embedUrl?: string;
  pdfUrl?: string;
  transcriptUrl?: string;
}

type OptionalMetadataKey = Exclude<keyof DeckMetadata, 'title' | 'author' | 'tags'>;

const ROUTES: Array<[string, RenderMode]> = [
  ['index.html', 'deck'],
  ['embed/index.html', 'embed'],
  ['notes/index.html', 'notes'],
  ['presenter/index.html', 'presenter'],
  ['control/index.html', 'control'],
  ['print/slides/index.html', 'print-slides'],
  ['print/notes/index.html', 'print-notes'],
  ['print/speaker/index.html', 'print-speaker'],
  ['print/handout/index.html', 'print-handout'],
  ['print/notes-side/index.html', 'print-handout'],
  ['print/notes-pages/index.html', 'print-speaker'],
  ['transcript/index.html', 'transcript']
];

const RUNTIME_ASSET_DIR = '_presso';
const PDF_LAYOUT_CONFIG: Record<PdfLayout, { fileName: string; route: string }> = {
  slides: { fileName: 'slides.pdf', route: '/print/slides/' },
  notes: { fileName: 'notes.pdf', route: '/print/notes/' },
  speaker: { fileName: 'speaker.pdf', route: '/print/speaker/' },
  handout: { fileName: 'handout.pdf', route: '/print/handout/' }
};
const PDF_LAYOUT_ALIASES = new Map<string, PdfLayout>([
  ['slides', 'slides'],
  ['print-slides', 'slides'],
  ['notes', 'notes'],
  ['print-notes', 'notes'],
  ['speaker', 'speaker'],
  ['print-speaker', 'speaker'],
  ['interleaved', 'speaker'],
  ['combined', 'speaker'],
  ['notes-pages', 'speaker'],
  ['print-notes-pages', 'speaker'],
  ['handout', 'handout'],
  ['print-handout', 'handout'],
  ['side', 'handout'],
  ['notes-side', 'handout'],
  ['print-notes-side', 'handout']
]);

export async function buildStatic(cwd = process.cwd(), outDir = 'dist'): Promise<string> {
  return writeStaticBuild(await compileDeck(cwd), outDir, true);
}

async function writeStaticBuild(deck: Deck, outDir: string, publicBuild: boolean): Promise<string> {
  const dest = path.resolve(deck.config.rootDir, outDir);
  await fs.rm(dest, { recursive: true, force: true });
  await fs.mkdir(dest, { recursive: true });

  await copyDir(path.join(deck.config.rootDir, 'public'), dest);
  await copyDir(path.join(deck.config.rootDir, 'assets'), path.join(dest, 'assets'));
  await copyTheme(deck, dest);

  for (const [file, mode] of ROUTES) {
    const output = path.join(dest, file);
    await fs.mkdir(path.dirname(output), { recursive: true });
    await fs.writeFile(output, renderPage(deck, mode, { public: publicBuild }), 'utf8');
  }

  await fs.writeFile(path.join(dest, 'deck.json'), JSON.stringify(publicBuild ? publicDeckManifest(deck) : deck, null, 2), 'utf8');
  await fs.writeFile(path.join(dest, 'transcript.md'), renderTranscriptMarkdown(deck, { includeNotes: !publicBuild || deck.config.notes.public !== false }), 'utf8');
  await fs.writeFile(path.join(dest, 'metadata.json'), JSON.stringify(buildMetadata(deck), null, 2), 'utf8');
  const runtimeDir = path.join(dest, RUNTIME_ASSET_DIR);
  await fs.mkdir(runtimeDir, { recursive: true });
  for (const assetName of runtimeAssetNames) {
    await fs.writeFile(path.join(runtimeDir, assetName), readRuntimeAsset(assetName).content, 'utf8');
  }

  return dest;
}

async function copyTheme(deck: Awaited<ReturnType<typeof compileDeck>>, dest: string): Promise<void> {
  if (!isLocalPath(deck.config.theme)) return;
  const themePath = path.resolve(deck.config.rootDir, deck.config.theme);
  if (await pathExists(themePath)) {
    const output = path.join(dest, deck.config.theme.replace(/^\.\//, ''));
    await fs.mkdir(path.dirname(output), { recursive: true });
    await fs.copyFile(themePath, output);
  }
}

function isLocalPath(value: string): boolean {
  return !/^(?:[a-z]+:|\/|#)/i.test(value);
}

export async function exportTranscript(cwd = process.cwd(), outFile = 'transcript.md', options: TranscriptExportOptions = {}): Promise<string> {
  const deck = await compileDeck(cwd);
  const dest = path.resolve(cwd, outFile);
  await fs.writeFile(dest, renderTranscriptMarkdown(deck, {
    fragment: options.fragment,
    includeNotes: deck.config.notes.public !== false,
    profile: options.profile
  }), 'utf8');
  return dest;
}

export async function exportPdf(cwd = process.cwd(), layoutInput: string = 'slides', outFile?: string): Promise<string> {
  const [output] = await exportPdfJobs(cwd, [{ layout: resolvePdfLayout(layoutInput), outFile }]);
  return output!;
}

export async function exportPdfs(cwd = process.cwd(), layoutInputs: string[] = [...PDF_LAYOUTS]): Promise<string[]> {
  return exportPdfJobs(cwd, layoutInputs.map((layout) => ({ layout: resolvePdfLayout(layout) })));
}

export function resolvePdfLayout(value = 'slides'): PdfLayout {
  const layout = PDF_LAYOUT_ALIASES.get(value.trim().toLowerCase());
  if (!layout) {
    throw new Error(`Unknown PDF layout "${value}". Expected one of: ${PDF_LAYOUTS.join(', ')}.`);
  }
  return layout;
}

export function pdfOutputFile(layout: PdfLayout): string {
  return PDF_LAYOUT_CONFIG[layout].fileName;
}

async function exportPdfJobs(cwd: string, jobs: PdfJob[]): Promise<string[]> {
  const deck = await compileDeck(cwd);
  return withStaticBrowser(deck, 'pdf', false, async (origin, browser) => {
    const outputs: string[] = [];
    for (const job of jobs) outputs.push(await renderPdfJob(cwd, deck, origin, browser, job));
    return outputs;
  });
}

export async function exportSnapshots(cwd = process.cwd(), options: SnapshotOptions = {}): Promise<string[]> {
  const { outDir = 'snapshots', steps = 'last', scale = 1, settleMs = 10_000, motion = false, sheet = false } = options;
  if (steps !== 'all' && steps !== 'last') throw new Error('--steps must be all or last.');
  if (!outDir.trim()) throw new Error('--out requires a directory.');
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('--scale must be a positive number.');
  if (!Number.isFinite(settleMs) || settleMs < 0) throw new Error('--settle must be a non-negative number of milliseconds.');

  const deck = await compileDeck(cwd);
  const selected = selectSnapshotSlides(deck.slides, options.slides);
  const staticDeck = { ...deck, config: { ...deck.config, notes: { ...deck.config.notes, public: false as const } } };
  const output = path.resolve(cwd, outDir);
  const indexWidth = Math.max(2, String(deck.slides.length - 1).length);

  return withStaticBrowser(staticDeck, 'snapshot', true, async (origin, browser) => {
    await fs.mkdir(output, { recursive: true });
    const page = await browser.newPage({
      viewport: deck.config.size,
      deviceScaleFactor: scale,
      reducedMotion: motion ? 'no-preference' : 'reduce'
    });
    try {
      await prepareSlidePage(page, origin, selected);
      const images: Array<{ fileName: string; index: number; slideId: string; step: number }> = [];
      await forEachSlideStep(page, deck, async (slide, step) => {
        const index = String(slide.index).padStart(indexWidth, '0');
        const id = encodeURIComponent(slide.id.toWellFormed());
        const fileName = `${index}-${id}${steps === 'all' ? `-${step}` : ''}.png`;
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        if (settleMs > 0) await waitForSnapshotAnimations(page, settleMs);
        await page.screenshot({ path: path.join(output, fileName) });
        images.push({ fileName, index: slide.index, slideId: slide.id, step });
      }, { slides: selected, steps });

      const paths = images.map(({ fileName }) => path.join(output, fileName));
      if (sheet) {
        const sheetPath = path.join(output, 'index.html');
        await fs.writeFile(sheetPath, renderSnapshotSheet(images, deck.config.size), 'utf8');
        paths.push(sheetPath);
      }
      return paths;
    } finally {
      await page.close();
    }
  });
}

export async function checkDeck(cwd = process.cwd(), tolerance = 2): Promise<DeckCheckFinding[]> {
  if (!Number.isFinite(tolerance) || tolerance < 0) throw new Error('--tolerance must be a non-negative number of pixels.');

  const deck = await compileDeck(cwd);
  const selected = deck.slides.filter((slide) => slide.metadata.check !== false);
  if (selected.length === 0) return [];
  const staticDeck = { ...deck, config: { ...deck.config, notes: { ...deck.config.notes, public: false as const } } };
  return withStaticBrowser(staticDeck, 'check', true, async (origin, browser) => {
    const page = await browser.newPage({ viewport: deck.config.size, reducedMotion: 'reduce' });
    try {
      await page.addInitScript({ content: readLayoutCheckScript() });
      await prepareSlidePage(page, origin, selected);
      const findings: DeckCheckFinding[] = [];
      const seenBySlide = new Map<number, Set<number>>();
      await forEachSlideStep(page, deck, async (slide, step) => {
        await page.waitForFunction(() => document.fonts.status === 'loaded', undefined, { timeout: 5000 });
        await waitForSnapshotAnimations(page, 10_000);
        const found = await page.evaluate((pixels) => (window as unknown as LayoutCheckWindow).pressoCheckLayout(pixels), tolerance);
        const seen = seenBySlide.get(slide.index) ?? new Set<number>();
        seenBySlide.set(slide.index, seen);
        for (const { node, finding } of found) {
          if (seen.has(node)) continue;
          seen.add(node);
          findings.push({ ...finding, slideIndex: slide.index, slideId: slide.id, step });
        }
      }, { slides: selected, steps: 'all' });
      return findings;
    } finally {
      await page.close();
    }
  });
}

async function prepareSlidePage(page: Page, origin: string, slides: readonly Slide[]): Promise<void> {
  await page.addInitScript((indexes) => {
    if (window !== window.top) return;
    document.addEventListener('DOMContentLoaded', () => {
      document.body.style.setProperty('--presso-stage-padding', '0px', 'important');
      window.dispatchEvent(new Event('resize'));
      for (const index of indexes) {
        const slide = `.presso-slide[data-slide-index="${index}"]`;
        for (const asset of document.querySelectorAll(`${slide} :is(img, iframe)[loading="lazy"]`)) {
          asset.setAttribute('loading', 'eager');
        }
      }
    }, { once: true });
  }, slides.map((slide) => slide.index));
  await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ content: 'body > [data-presso-chrome], body > .presso-progress { display: none !important; }' });
  try {
    await page.waitForLoadState('networkidle', { timeout: 5000 });
  } catch (error) {
    // An embedded demo can keep making requests after it has rendered.
    if (!(error instanceof Error) || error.name !== 'TimeoutError') throw error;
  }
}

async function waitForSnapshotAnimations(page: Page, ceiling: number): Promise<void> {
  await page.evaluate(async (ceilingMs) => {
    let timer: number | undefined;
    const limit = new Promise<void>((resolve) => { timer = window.setTimeout(resolve, ceilingMs); });
    try {
      // Let style changes start transitions before reading the animation list.
      const ready = new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      await Promise.race([limit, ready.then(async () => {
        const finite = document.getAnimations().filter(({ effect, playState, playbackRate }) =>
          playState === 'running' && playbackRate !== 0 && Number.isFinite(effect?.getComputedTiming().endTime)
        );
        await Promise.allSettled(finite.map((animation) => animation.finished));
      })]);
    } finally {
      window.clearTimeout(timer);
    }
  }, ceiling);
}

async function withStaticBrowser<T>(
  deck: Deck, prefix: string, publicBuild: boolean,
  job: (origin: string, browser: Browser) => Promise<T>
): Promise<T> {
  const staticRoot = await fs.mkdtemp(path.join(os.tmpdir(), `presso-${prefix}-`));
  try {
    const server = await serveStatic(await writeStaticBuild(deck, staticRoot, publicBuild));
    try {
      const browser = await launchBrowser();
      try {
        return await job(server.origin, browser);
      } finally {
        await browser.close();
      }
    } finally {
      await server.close();
    }
  } finally {
    await fs.rm(staticRoot, { recursive: true, force: true });
  }
}

async function renderPdfJob(
  cwd: string,
  deck: Deck,
  origin: string,
  browser: Browser,
  job: PdfJob
): Promise<string> {
  const config = PDF_LAYOUT_CONFIG[job.layout];
  const outputPath = path.resolve(cwd, job.outFile ?? config.fileName);
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  const page = await browser.newPage({ viewport: deck.config.size });
  try {
    await page.emulateMedia({ media: 'print' });
    await page.goto(`${origin}${config.route}`, { waitUntil: 'networkidle' });
    await page.pdf({
      height: `${deck.config.size.height}px`,
      path: outputPath,
      printBackground: true,
      width: `${deck.config.size.width}px`
    });
    return outputPath;
  } finally {
    await page.close();
  }
}

async function launchBrowser(): Promise<import('playwright').Browser> {
  const playwright = await import('playwright').catch(() => undefined);
  if (!playwright) {
    throw new Error('Playwright is not installed. Run npm install before exporting PDF.');
  }
  const executablePath = process.env.PRESSO_PLAYWRIGHT_EXECUTABLE ?? localChromePath();
  try {
    return executablePath
      ? await playwright.chromium.launch({ executablePath })
      : await playwright.chromium.launch();
  } catch (error) {
    const detail = error instanceof Error ? ` ${error.message}` : '';
    throw new Error(`Playwright Chromium is not available. Run "npm exec playwright install chromium" or set PRESSO_PLAYWRIGHT_EXECUTABLE.${detail}`);
  }
}

function localChromePath(): string | undefined {
  const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  return process.platform === 'darwin' ? chromePath : undefined;
}

async function serveStatic(root: string): Promise<StaticServer> {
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
  const address = server.address() as AddressInfo | null;
  if (!address) throw new Error('PDF export static server did not bind to a port.');
  return {
    close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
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
  if (file.endsWith('.png')) return 'image/png';
  if (file.endsWith('.jpg') || file.endsWith('.jpeg')) return 'image/jpeg';
  if (file.endsWith('.webp')) return 'image/webp';
  return 'text/html; charset=utf-8';
}

export function buildMetadata(deck: Awaited<ReturnType<typeof compileDeck>>): DeckMetadata {
  const baseUrl = normaliseBaseUrl(deck.config.baseUrl);
  const metadata: DeckMetadata = {
    title: deck.config.title,
    author: deck.config.author,
    tags: deck.config.tags.map((tag) => tag.trim()).filter(Boolean)
  };

  setOptionalMetadata(metadata, 'event', deck.config.event);
  setOptionalMetadata(metadata, 'date', deck.config.date);
  setOptionalMetadata(metadata, 'excerpt', deck.config.excerpt);
  setOptionalMetadata(metadata, 'featureImage', deck.config.featureImage);

  if (baseUrl) {
    metadata.baseUrl = baseUrl;
    metadata.canonicalUrl = baseUrl;
    metadata.embedUrl = `${baseUrl}/embed/`;
    metadata.pdfUrl = `${baseUrl}/slides.pdf`;
    metadata.transcriptUrl = `${baseUrl}/transcript/`;
  }

  return metadata;
}

function setOptionalMetadata(metadata: DeckMetadata, key: OptionalMetadataKey, value?: string): void {
  const clean = meaningfulString(value);
  if (clean) metadata[key] = clean;
}

function meaningfulString(value?: string): string | undefined {
  const clean = value?.trim();
  return clean || undefined;
}

function normaliseBaseUrl(value?: string): string | undefined {
  const clean = meaningfulString(value);
  return clean?.replace(/\/+$/, '') || undefined;
}

function publicDeckManifest(deck: Deck): PublicDeckManifest {
  const includeNotes = deck.config.notes.public !== false;
  return {
    schemaVersion: 1,
    deck: {
      ...buildMetadata(deck),
      aspectRatio: deck.config.aspectRatio,
      size: {
        height: deck.config.size.height,
        width: deck.config.size.width
      },
      theme: deck.config.theme
    },
    notes: {
      public: deck.config.notes.public
    },
    slides: deck.slides.map((slide) => publicSlideManifest(slide, includeNotes))
  };
}

function publicSlideManifest(slide: Slide, includeNotes: boolean): PublicSlideManifest {
  const manifest: PublicSlideManifest = {
    id: slide.id,
    index: slide.index,
    title: slide.title,
    layout: slide.layout,
    class: [...slide.class],
    buildSteps: slide.buildSteps,
    bodyHtml: slide.bodyHtml
  };

  if (slide.background) manifest.background = slide.background;
  setOptionalSlideField(manifest, 'time', slide.time);
  if (slide.targetTimeSeconds !== undefined) manifest.targetTimeSeconds = slide.targetTimeSeconds;
  if (includeNotes) manifest.notesHtml = slide.notesHtml;
  return manifest;
}

function setOptionalSlideField(manifest: PublicSlideManifest, key: 'time', value?: string): void {
  const clean = meaningfulString(value);
  if (clean) manifest[key] = clean;
}
