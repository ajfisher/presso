import { randomUUID } from 'node:crypto';
import { Marked, marked } from 'marked';
import { defaultTreeAdapter, html, parseFragment, serialize, serializeOuter, type DefaultTreeAdapterTypes } from 'parse5';
import { configureInlineSvg, renderTranscriptSvgs, type LoadSvg } from './svg.js';

const NOTES_RE = /^:::notes\s*\n([\s\S]*?)\n:::\s*$/m;
const INLINE_DIRECTIVE_RE = /^::([a-zA-Z][\w-]*)(\{[^}]*\})?\s*$/gm;
const SVG_DIRECTIVE_RE = /^::svg(\{[^}\r\n]*\})?[ \t]*(?:\n|$)/;
const SVG_PLACEHOLDER_RE = /<!--(presso-svg-[0-9a-f-]{36})-->/g;
const CONTAINER_DIRECTIVES = new Set(['columns', 'column', 'logos', 'quote-image', 'fragment']);
const CONTAINER_DIRECTIVE_OPEN_RE = /^:::([a-zA-Z][\w-]*)(\{[^}]*\})?\s*$/;
const CONTAINER_DIRECTIVE_CLOSE_RE = /^:::\s*$/;
const TIMED_FRAGMENT_RE = /^:::fragment\{[^\n]*(?:as="group"|stagger=|delay=)/m;
const BUILD_ITEM_ATTRIBUTES = new Set(['data-build-item', 'data-build-step', 'data-build-until', 'data-build-delay', 'data-build-state', 'data-build-visible']);

marked.use({
  gfm: true
});

export interface RenderedMarkdown {
  bodyMarkdown: string;
  bodyHtml: string;
  inlineSvgTranscripts?: string[];
  buildSteps: number;
  notesMarkdown: string;
  notesHtml: string;
}

export interface RenderMarkdownOptions {
  breaks?: boolean;
}

export interface RenderSlideMarkdownOptions {
  slideId?: string;
  slideIndex?: number;
  loadSvg?: LoadSvg;
}

interface RenderContext {
  buildSteps: number;
  slideId?: string;
  parser?: Marked;
  svgMarkup?: Map<string, string>;
  svgBuildSteps?: number;
  insideBuildGroup?: boolean;
}

interface MarkdownToken {
  raw?: string;
  type?: string;
}

interface ContainerDirective {
  name: string;
  attrs: Record<string, string>;
}

export function renderSlideMarkdown(markdown: string, options: RenderSlideMarkdownOptions = {}): RenderedMarkdown {
  const { bodyMarkdown, notesMarkdown } = extractNotes(markdown);
  const context: RenderContext = { buildSteps: 0, slideId: options.slideId };
  if (bodyMarkdown.includes('::svg')) {
    context.svgMarkup = new Map();
    context.parser = createSlideParser(context, options.slideIndex ?? 0, options.loadSvg);
  }
  const preparedHtml = renderMarkdownInternal(bodyMarkdown, { breaks: true }, context, true);
  const bodyHtml = context.svgMarkup?.size
    ? preparedHtml.replace(SVG_PLACEHOLDER_RE, (placeholder, id) => context.svgMarkup?.get(id) ?? placeholder)
    : preparedHtml;
  const inlineSvgTranscripts = context.svgMarkup?.size ? renderTranscriptSvgs(parseSlideBody(bodyHtml)) : [];
  return {
    bodyMarkdown: bodyMarkdown.trim(),
    bodyHtml,
    ...(inlineSvgTranscripts.length ? { inlineSvgTranscripts } : {}),
    buildSteps: Math.max(context.buildSteps, context.svgBuildSteps ?? 0, highestBuildStep(bodyHtml, context)),
    notesMarkdown: notesMarkdown.trim(),
    notesHtml: renderMarkdown(notesMarkdown, { breaks: false })
  };
}

class SvgDirectiveError extends Error {
  constructor(error: Error) {
    super(error.message, { cause: error });
  }
}

function parseMarkdown(markdown: string, breaks: boolean, parser?: Marked): string {
  try {
    return (parser ?? marked).parse(markdown, { async: false, gfm: true, breaks }) as string;
  } catch (error) {
    // Marked adds a bug-report hint to errors thrown by an extension.
    if (error instanceof SvgDirectiveError) throw error.cause;
    throw error;
  }
}

function createSlideParser(context: RenderContext, slideIndex: number, loadSvg?: LoadSvg): Marked {
  return new Marked({ gfm: true, extensions: [{
    name: 'pressoSvg',
    level: 'block',
    start: (source) => source.search(/^::svg(?:\{|[ \t]*$)/m),
    tokenizer(source) {
      const match = SVG_DIRECTIVE_RE.exec(source);
      if (match) return { type: 'pressoSvg', raw: match[0], attrs: parseAttrs(match[1] ?? '') };
    },
    renderer(token) {
      const attrs = token.attrs as Record<string, string>;
      const source = attrs.src?.trim();
      if (!source) throw new SvgDirectiveError(new Error(`SVG directive${slideLabel(context)} needs a src path.`));
      try {
        if (!loadSvg) throw new Error('A deck root is required to read SVG files.');
        const svg = loadSvg(source);
        const instance = `presso-svg-${slideIndex}-${context.svgMarkup!.size}`;
        const svgBuildSteps = configureInlineSvg(svg, attrs, source, instance);
        if (context.insideBuildGroup) {
          if (svg.attrs.some(({ name }) => name === 'data-build-item')) clearBuildAttributes(svg, context);
          for (const item of collectBuildItems(svg)) clearBuildAttributes(item, context);
        } else {
          context.svgBuildSteps = Math.max(context.svgBuildSteps ?? 0, svgBuildSteps);
        }
        const id = `presso-svg-${randomUUID()}`;
        context.svgMarkup!.set(id, serialize(svg));
        // Hold the SVG children outside Markdown until the slide and any enclosing fragments are rendered.
        svg.childNodes = [];
        defaultTreeAdapter.appendChild(svg, defaultTreeAdapter.createCommentNode(id));
        return `${serializeOuter(svg)}\n`;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new SvgDirectiveError(new Error(`Cannot inline SVG "${source}"${slideLabel(context)}. ${message}`));
      }
    }
  }] });
}

function highestBuildStep(bodyHtml: string, context: RenderContext): number {
  if (!/data-build-item/i.test(bodyHtml)) return 0;
  const items = collectBuildItems(parseSlideBody(bodyHtml));
  for (const item of items) validateBuildDelay(item, context);
  return highestItemStep(items);
}

type BuildItem = DefaultTreeAdapterTypes.Element;

function parseSlideBody(bodyHtml: string) {
  const body = defaultTreeAdapter.createElement('div', html.NS.HTML, []);
  return parseFragment(body, bodyHtml, {});
}

function collectBuildItems(body: Pick<DefaultTreeAdapterTypes.DocumentFragment, 'childNodes'>): BuildItem[] {
  const pending = [...body.childNodes];
  const items: BuildItem[] = [];
  while (pending.length) {
    const node = pending.pop()!;
    if (!defaultTreeAdapter.isElementNode(node)) continue;
    for (const child of node.childNodes) pending.push(child);
    if (node.attrs.some(({ name }) => name === 'data-build-item')) items.push(node);
  }
  return items;
}

function highestItemStep(items: BuildItem[]): number {
  let highest = 0;
  for (const item of items) {
    highest = Math.max(highest, readBuildStep(item, 'data-build-step'), readBuildStep(item, 'data-build-until'));
  }
  return highest;
}

function readBuildStep(item: BuildItem, attribute: string): number {
  const step = Number(item.attrs.find(({ name }) => name === attribute)?.value);
  return Number.isSafeInteger(step) && step > 0 ? step : 0;
}

/** Resolves non-interactive slide content when an authored build range has an end. */
export function renderFinalBuild(bodyHtml: string, buildSteps: number): { bodyHtml: string; step: number } | undefined {
  if (!/data-build-until/i.test(bodyHtml)) return;
  const body = parseSlideBody(bodyHtml);
  const items = collectBuildItems(body);
  if (!items.some((item) => readBuildStep(item, 'data-build-until'))) return;
  const step = Math.max(buildSteps, highestItemStep(items));
  for (const item of items) {
    const gone = readBuildStep(item, 'data-build-until') > 0;
    const state = gone ? 'gone' : readBuildStep(item, 'data-build-step') === step ? 'current' : 'shown';
    setItemAttribute(item, 'data-build-state', state);
    setItemAttribute(item, 'data-build-visible', String(!gone));
    if (gone) setItemAttribute(item, 'aria-hidden', 'true');
  }
  return { bodyHtml: serialize(body), step };
}

function setItemAttribute(item: BuildItem, name: string, value: string): void {
  const existing = item.attrs.find((attr) => attr.name === name);
  if (existing) existing.value = value;
  else item.attrs.push({ name, value });
}

export function renderMarkdown(markdown: string, options: RenderMarkdownOptions = {}): string {
  return renderMarkdownInternal(markdown, options, undefined, false);
}

function renderMarkdownInternal(
  markdown: string,
  options: RenderMarkdownOptions = {},
  context?: RenderContext,
  collectBuilds = false
): string {
  if (!markdown.trim()) {
    return '';
  }
  const renderOptions = { breaks: options.breaks ?? true };
  const prepared = transformDirectives(markdown, renderOptions, context, collectBuilds);
  return parseMarkdown(prepared, renderOptions.breaks, context?.parser);
}

export function extractNotes(markdown: string): { bodyMarkdown: string; notesMarkdown: string } {
  const match = markdown.match(NOTES_RE);
  if (!match) {
    return { bodyMarkdown: markdown, notesMarkdown: '' };
  }
  const notesMarkdown = match[1] ?? '';
  const bodyMarkdown = markdown.replace(match[0], '');
  return { bodyMarkdown, notesMarkdown };
}

function transformDirectives(markdown: string, options: Required<RenderMarkdownOptions>, context?: RenderContext, collectBuilds = false): string {
  let output = transformContainerDirectives(markdown, options, context, collectBuilds);

  output = output.replace(INLINE_DIRECTIVE_RE, (_full, name: string, rawAttrs = '') => {
    if (name === 'svg' && context?.parser) return _full;
    const attrs = parseAttrs(rawAttrs);
    if (name === 'iframe') {
      const src = escapeHtml(attrs.src ?? '');
      const title = escapeHtml(attrs.title ?? 'Embedded content');
      return `<iframe${classAttr('presso-iframe', attrs)} data-directive="iframe" src="${src}" title="${title}" loading="lazy" allowfullscreen></iframe>`;
    }
    if (name === 'qr') {
      const value = escapeHtml(attrs.value ?? '');
      const label = escapeHtml(attrs.label ?? value);
      return `<div${classAttr('presso-qr', attrs)} data-directive="qr" data-value="${value}">${label}</div>`;
    }
    if (name === 'video') {
      const src = escapeHtml(attrs.src ?? '');
      return `<video${classAttr('presso-video', attrs)} data-directive="video" src="${src}" controls></video>`;
    }
    if (name === 'chart') {
      const type = escapeHtml(attrs.type ?? 'custom');
      const mount = escapeHtml(attrs.mount ?? 'chart');
      const data = escapeHtml(attrs.data ?? '');
      return `<div${classAttr('presso-chart', attrs)} data-directive="chart" data-chart-type="${type}" data-chart-mount="${mount}" data-chart-data="${data}"></div>`;
    }
    return `<div${classAttr(undefined, attrs)} data-directive="${escapeHtml(name)}"></div>`;
  });

  return output;
}

export function stripContainerDirectives(markdown: string): string {
  if (!markdown.trim()) return '';
  const lines = markdown.split(/\r?\n/);
  return stripDirectiveRange(lines, 0, lines.length, timedFragmentExampleLines(lines)).trim();
}

function transformContainerDirectives(markdown: string, options: Required<RenderMarkdownOptions>, context?: RenderContext, collectBuilds = false): string {
  const lines = markdown.split(/\r?\n/);
  return transformDirectiveRange(lines, 0, lines.length, timedFragmentExampleLines(lines), options, context, collectBuilds);
}

function timedFragmentExampleLines(lines: string[]): Set<number> {
  const protectedLines = new Set<number>();
  if (!lines.some((line) => TIMED_FRAGMENT_RE.test(line))) return protectedLines;
  let line = 0;
  for (const token of marked.lexer(lines.join('\n'), { gfm: true })) {
    const lineBreaks = token.raw.split('\n').length - 1;
    if (token.type === 'code' && TIMED_FRAGMENT_RE.test(token.raw)) {
      const end = line + lineBreaks + (token.raw.endsWith('\n') ? 0 : 1);
      for (let index = line; index < end; index++) protectedLines.add(index);
    }
    line += lineBreaks;
  }
  return protectedLines;
}

function transformDirectiveRange(
  lines: string[],
  start: number,
  end: number,
  protectedLines: ReadonlySet<number>,
  options: Required<RenderMarkdownOptions>,
  context?: RenderContext,
  collectBuilds = false
): string {
  const output: string[] = [];
  let index = start;
  while (index < end) {
    const directive = protectedLines.has(index) ? undefined : containerDirective(lines[index] ?? '');
    if (directive) {
      const block = readDirectiveBlock(lines, index + 1, end, protectedLines);
      if (block) {
        output.push(renderContainerDirective(directive.name, directive.attrs, block.content.join('\n'), options, context, collectBuilds));
        index = block.nextIndex;
        continue;
      }
    }
    output.push(lines[index] ?? '');
    index += 1;
  }
  return output.join('\n');
}

function stripDirectiveRange(lines: string[], start: number, end: number, protectedLines: ReadonlySet<number>): string {
  const output: string[] = [];
  let index = start;
  while (index < end) {
    const directive = protectedLines.has(index) ? undefined : containerDirective(lines[index] ?? '');
    if (directive) {
      const block = readDirectiveBlock(lines, index + 1, end, protectedLines);
      if (block) {
        const content = stripDirectiveRange(lines, index + 1, block.nextIndex - 1, protectedLines).trim();
        if (content) output.push(content);
        index = block.nextIndex;
        continue;
      }
    }
    output.push(lines[index] ?? '');
    index += 1;
  }
  return output.join('\n');
}

function readDirectiveBlock(lines: string[], start: number, end: number, protectedLines: ReadonlySet<number>): { content: string[]; nextIndex: number } | undefined {
  let depth = 0;
  for (let index = start; index < end; index += 1) {
    if (protectedLines.has(index)) continue;
    if (containerDirective(lines[index] ?? '')) {
      depth += 1;
      continue;
    }
    if (CONTAINER_DIRECTIVE_CLOSE_RE.test(lines[index] ?? '')) {
      if (depth === 0) {
        return {
          content: lines.slice(start, index),
          nextIndex: index + 1
        };
      }
      depth -= 1;
    }
  }
  return undefined;
}

function containerDirective(line: string): ContainerDirective | undefined {
  const match = line.match(CONTAINER_DIRECTIVE_OPEN_RE);
  const name = match?.[1];
  if (!name || !CONTAINER_DIRECTIVES.has(name)) {
    return undefined;
  }
  return {
    name,
    attrs: parseAttrs(match[2] ?? '')
  };
}

function renderContainerDirective(
  name: string,
  attrs: Record<string, string>,
  content: string,
  options: Required<RenderMarkdownOptions>,
  context?: RenderContext,
  collectBuilds = false
): string {
  if (name === 'fragment' && context) {
    if (attrs.stagger !== undefined && attrs.as !== 'group') {
      throw new Error(`Build stagger requires as="group"${slideLabel(context)}.`);
    }
    if (collectBuilds) return renderBuildFragment(content, attrs, options, context);
  }
  const html = renderMarkdownInternal(content.trim(), options, context, collectBuilds);
  if (name === 'column') {
    return `<section${classAttr('presso-column', attrs)} data-directive="column">${html}</section>`;
  }
  return `<div${classAttr(`presso-${name}`, attrs)} data-directive="${name}">${html}</div>`;
}

function renderBuildFragment(
  content: string,
  attrs: Record<string, string>,
  options: Required<RenderMarkdownOptions>,
  context: RenderContext
): string {
  if (attrs.delay !== undefined) readBuildTime(attrs.delay, 'delay', context);
  const until = attrs.until === undefined ? '' : ` data-build-until="${escapeHtml(attrs.until)}"`;
  const delay = attrs.delay === undefined ? '' : ` data-build-delay="${escapeHtml(attrs.delay.trim())}"`;
  const itemAttrs = until + delay;
  const wrapper = `<div${classAttr('presso-fragment', attrs)} data-directive="fragment"`;
  if (attrs.as === 'group') {
    const step = nextBuildStep(context);
    const stagger = attrs.stagger === undefined ? undefined : readBuildTime(attrs.stagger, 'stagger', context);
    let body;
    const wasInsideBuildGroup = context.insideBuildGroup;
    context.insideBuildGroup = true;
    try {
      body = parseSlideBody(renderMarkdownInternal(content.trim(), options, context));
    } finally {
      context.insideBuildGroup = wasInsideBuildGroup;
    }
    for (const item of collectBuildItems(body)) clearBuildAttributes(item, context);
    markGroupChildren(body, stagger);
    return `${wrapper}${buildItemAttrs(step, itemAttrs)} data-build-group>${serialize(body)}</div>`;
  }
  const prepared = transformDirectives(content.trim(), options, context, false);
  const tokens = buildTokens(prepared, context);
  const html = tokens.map((token) => renderBuildToken(token, options, context, itemAttrs)).join('\n');
  return `${wrapper}>${html}</div>`;
}

function markGroupChildren(body: DefaultTreeAdapterTypes.DocumentFragment, stagger?: { value: number; unit: string }): void {
  const elements = body.childNodes.filter(defaultTreeAdapter.isElementNode);
  const first = elements[0];
  const children = elements.length === 1 && first && (first.tagName === 'ol' || first.tagName === 'ul')
    ? first.childNodes.filter(defaultTreeAdapter.isElementNode).filter((element) => element.tagName === 'li')
    : elements;
  for (const [index, child] of children.entries()) {
    const declaration = stagger
      ? `--presso-build-delay: ${stagger.value * index}${stagger.unit}`
      : `--presso-build-order: ${index}`;
    const style = child.attrs.find(({ name }) => name === 'style')?.value.trim().replace(/;$/, '');
    setItemAttribute(child, 'style', style ? `${style}; ${declaration}` : declaration);
    setItemAttribute(child, 'data-build-group-child', '');
  }
}

function readBuildTime(value: string, label: string, context: RenderContext): { value: number; unit: string } {
  const match = /^(\d*\.?\d+)(ms|s)$/i.exec(value.trim());
  const amount = Number(match?.[1]);
  if (!match || !Number.isFinite(amount)) {
    throw new Error(`Invalid build ${label} "${value}"${slideLabel(context)}. Use a non-negative time such as 1.5s or 400ms.`);
  }
  return { value: amount, unit: match[2]!.toLowerCase() };
}

function validateBuildDelay(item: BuildItem, context: RenderContext): void {
  const delay = item.attrs.find(({ name }) => name === 'data-build-delay')?.value;
  if (delay !== undefined) readBuildTime(delay, 'data-build-delay', context);
}

function clearBuildAttributes(item: BuildItem, context: RenderContext): void {
  validateBuildDelay(item, context);
  item.attrs = item.attrs.filter(({ name }) => !BUILD_ITEM_ATTRIBUTES.has(name));
}

function slideLabel(context: RenderContext): string {
  return context.slideId === undefined ? '' : ` on slide "${context.slideId}"`;
}

function buildTokens(markdown: string, context: RenderContext): MarkdownToken[] {
  return ((context.parser ?? marked).lexer(markdown) as MarkdownToken[])
    .filter((token) => token.type !== 'space' && token.raw?.trim());
}

function renderBuildToken(token: MarkdownToken, options: Required<RenderMarkdownOptions>, context: RenderContext, itemAttrs: string): string {
  const html = parseMarkdown(token.raw ?? '', options.breaks, context.parser);
  if (token.type === 'list') {
    return markDirectListItems(html, context, itemAttrs);
  }
  const step = nextBuildStep(context);
  return addBuildAttrsToFirstTag(html, step, itemAttrs);
}

function markDirectListItems(html: string, context: RenderContext, itemAttrs: string): string {
  let listDepth = 0;
  return html.replace(/<\/?(?:ul|ol|li)\b[^>]*>/gi, (tag) => {
    const tagName = tag.match(/^<\/?([a-z]+)/i)?.[1]?.toLowerCase();
    const closing = /^<\//.test(tag);
    if ((tagName === 'ul' || tagName === 'ol') && !closing) {
      listDepth += 1;
      return tag;
    }
    if ((tagName === 'ul' || tagName === 'ol') && closing) {
      listDepth = Math.max(0, listDepth - 1);
      return tag;
    }
    if (tagName === 'li' && !closing && listDepth === 1) {
      return addBuildAttrsToTag(tag, nextBuildStep(context), itemAttrs);
    }
    return tag;
  });
}

function addBuildAttrsToFirstTag(html: string, step: number, itemAttrs: string): string {
  const markedHtml = html.replace(/<([a-z][\w:-]*)(\s[^>]*)?>/i, (tag) => addBuildAttrsToTag(tag, step, itemAttrs));
  return markedHtml === html ? `<span${buildItemAttrs(step, itemAttrs)}>${html}</span>` : markedHtml;
}

function addBuildAttrsToTag(tag: string, step: number, itemAttrs: string): string {
  return tag.replace(/^<([a-z][\w:-]*)/i, (_match, tagName: string) => `<${tagName}${buildItemAttrs(step, itemAttrs)}`);
}

function buildItemAttrs(step: number, itemAttrs: string): string {
  return ` data-build-item data-build-step="${step}"${itemAttrs}`;
}

function nextBuildStep(context: RenderContext): number {
  context.buildSteps += 1;
  return context.buildSteps;
}

function classAttr(baseClass: string | undefined, attrs: Record<string, string>): string {
  const customClass = attrs.class?.trim();
  const classes = [baseClass, customClass].filter(Boolean).join(' ');
  return classes ? ` class="${escapeHtml(classes)}"` : '';
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const inner = raw.replace(/^\{|\}$/g, '');
  const attrRe = /([\w-]+)="([^"]*)"/g;
  for (const match of inner.matchAll(attrRe)) {
    attrs[match[1] ?? ''] = match[2] ?? '';
  }
  return attrs;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
