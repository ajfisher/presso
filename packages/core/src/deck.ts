import fs from 'node:fs/promises';
import path from 'node:path';
import matter from 'gray-matter';
import { normalizeSlideBackground } from './background.js';
import { loadConfig } from './config.js';
import { listMarkdownFiles, pathExists, slugify, toPosixPath } from './fs.js';
import { renderSlideMarkdown } from './markdown.js';
import { createSvgLoader, type LoadSvg } from './svg.js';
import { applyTiming } from './timing.js';
import type { Deck, OrderCheckResult, ResolvedPressoConfig, Slide } from './types.js';

export interface SingleFileSlideSection {
  index: number;
  boundaryStart: number;
  contentStart: number;
  contentEnd: number;
  content: string;
}

export async function compileDeck(cwd = process.cwd()): Promise<Deck> {
  const config = await loadConfig(cwd);
  const rawSlides = config.source.type === 'folder'
    ? await loadFolderSlides(config)
    : await loadSingleFileSlides(config);
  const slides = applyTiming(rawSlides.map((slide, index) => ({ ...slide, index })));
  validateSlideIds(slides);
  return { config, slides };
}

export async function loadFolderSlides(config: ResolvedPressoConfig): Promise<Slide[]> {
  const slideDir = path.resolve(config.rootDir, config.source.path);
  if (!(await pathExists(slideDir))) {
    throw new Error(`Slide folder not found: ${slideDir}`);
  }
  const files = await orderedSlideFiles(config.rootDir, slideDir);
  const loadSvg = createSvgLoader(config.rootDir);
  return Promise.all(files.map((file, index) => readSlideFile(file, config.rootDir, index, loadSvg)));
}

export async function orderedSlideFiles(rootDir: string, slideDir = path.join(rootDir, 'slides')): Promise<string[]> {
  const allFiles = await listMarkdownFiles(slideDir);
  const orderPath = path.join(rootDir, 'slides.order');
  if (!(await pathExists(orderPath))) {
    return allFiles;
  }

  const order = parseOrderFile(await fs.readFile(orderPath, 'utf8'));
  const resolved = order.map((file) => path.resolve(rootDir, file));
  const check = checkOrder(allFiles, resolved);
  if (check.missing.length || check.duplicate.length) {
    throw new Error([
      'Invalid slides.order.',
      check.missing.length ? `Missing files: ${check.missing.join(', ')}` : '',
      check.duplicate.length ? `Duplicate entries: ${check.duplicate.join(', ')}` : ''
    ].filter(Boolean).join(' '));
  }
  return resolved;
}

export async function loadSingleFileSlides(config: ResolvedPressoConfig): Promise<Slide[]> {
  const filePath = path.resolve(config.rootDir, config.source.path);
  if (!(await pathExists(filePath))) {
    throw new Error(`Slide file not found: ${filePath}`);
  }
  const content = await fs.readFile(filePath, 'utf8');
  const sections = parseSingleFileSlideSections(content);
  const loadSvg = createSvgLoader(config.rootDir);
  return sections.map((section, index) => buildSlide(section.content.trim(), filePath, config.rootDir, index, loadSvg));
}

export function parseSingleFileSlideSections(content: string): SingleFileSlideSection[] {
  const boundaries = [...content.matchAll(/^::slide[^\S\r\n]*(?:\r?\n|$)/gm)];
  return boundaries.map((match, boundaryIndex) => {
    const boundaryStart = match.index ?? 0;
    const contentStart = boundaryStart + match[0].length;
    const next = boundaries[boundaryIndex + 1];
    const contentEnd = next?.index ?? content.length;
    return {
      index: boundaryIndex,
      boundaryStart,
      contentStart,
      contentEnd,
      content: content.slice(contentStart, contentEnd)
    };
  }).filter((section) => section.content.trim());
}

export function parseOrderFile(content: string): string[] {
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
}

export function checkOrder(allFiles: string[], orderedFiles: string[]): OrderCheckResult {
  const all = new Set(allFiles.map((file) => path.resolve(file)));
  const seen = new Set<string>();
  const duplicate: string[] = [];
  const missing: string[] = [];
  for (const file of orderedFiles.map((value) => path.resolve(value))) {
    if (seen.has(file)) {
      duplicate.push(file);
    }
    seen.add(file);
    if (!all.has(file)) {
      missing.push(file);
    }
  }
  const ordered = new Set(orderedFiles.map((file) => path.resolve(file)));
  const orphaned = allFiles.map((file) => path.resolve(file)).filter((file) => !ordered.has(file));
  return { missing, duplicate, orphaned };
}

async function readSlideFile(filePath: string, rootDir: string, index: number, loadSvg: LoadSvg): Promise<Slide> {
  const content = await fs.readFile(filePath, 'utf8');
  return buildSlide(content, filePath, rootDir, index, loadSvg);
}

function buildSlide(content: string, filePath: string, rootDir: string, index: number, loadSvg: LoadSvg): Slide {
  const parsed = matter(content);
  const metadata = parsed.data as Record<string, unknown>;
  const id = String(metadata.id ?? slugify(path.basename(filePath, path.extname(filePath)).replace(/^\d+-?/, '')));
  const rendered = renderSlideMarkdown(parsed.content, { slideId: id, slideIndex: index, loadSvg });
  const sourcePath = toPosixPath(path.relative(rootDir, filePath));
  const title = getTitle(metadata, rendered.bodyMarkdown, filePath);
  const classes = metadata.class === undefined
    ? []
    : Array.isArray(metadata.class)
      ? metadata.class.map(String)
      : String(metadata.class).split(/\s+/).filter(Boolean);

  return {
    id,
    index,
    sourcePath,
    title,
    layout: String(metadata.layout ?? 'statement'),
    class: classes,
    background: normalizeSlideBackground(metadata, sourcePath),
    vars: normalizeSlideVars(metadata.vars, id),
    buildSteps: rendered.buildSteps,
    time: metadata.time === undefined ? undefined : String(metadata.time),
    bodyMarkdown: rendered.bodyMarkdown,
    bodyHtml: rendered.bodyHtml,
    ...(rendered.inlineSvgTranscripts ? { inlineSvgTranscripts: rendered.inlineSvgTranscripts } : {}),
    notesMarkdown: rendered.notesMarkdown,
    notesHtml: rendered.notesHtml,
    metadata
  };
}

function normalizeSlideVars(value: unknown, slideId: string): Slide['vars'] {
  if (value === undefined) return;
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error(`Invalid vars on slide "${slideId}". Expected a map of custom properties.`);
  }
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => {
    if (!/^(?:--)?[a-zA-Z][\w-]*$/.test(key)) {
      throw new Error(`Invalid vars key "${key}" on slide "${slideId}". Use a letter followed by letters, digits, underscores or hyphens, with an optional -- prefix.`);
    }
    if ((typeof entry !== 'string' && typeof entry !== 'number') || /[;{}]|<\//.test(String(entry))) {
      throw new Error(`Invalid vars value for "${key}" on slide "${slideId}". Use a string or number without ;, {, } or </.`);
    }
    return [key.startsWith('--') ? key : `--${key}`, String(entry)];
  }));
}

function validateSlideIds(slides: Slide[]): void {
  const seen = new Map<string, Slide>();
  const duplicates: string[] = [];
  for (const slide of slides) {
    const first = seen.get(slide.id);
    if (first) {
      duplicates.push(`"${slide.id}" in ${slideIdentity(first)} and ${slideIdentity(slide)}`);
    } else {
      seen.set(slide.id, slide);
    }
  }
  if (duplicates.length > 0) {
    throw new Error(`Duplicate slide id${duplicates.length === 1 ? '' : 's'}: ${duplicates.join('; ')}`);
  }
}

function slideIdentity(slide: Slide): string {
  return `${slide.sourcePath}#${slide.index + 1}`;
}

function getTitle(metadata: Record<string, unknown>, markdown: string, filePath: string): string {
  if (metadata.title) {
    return String(metadata.title);
  }
  const heading = markdown.match(/^#{1,3}\s+(.+)$/m);
  if (heading) {
    return heading[1]!.trim();
  }
  return path.basename(filePath, path.extname(filePath)).replace(/^\d+-?/, '').replace(/-/g, ' ');
}
