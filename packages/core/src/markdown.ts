import { marked } from 'marked';
import { defaultTreeAdapter, html, parseFragment, serialize, type DefaultTreeAdapterTypes } from 'parse5';

const NOTES_RE = /^:::notes\s*\n([\s\S]*?)\n:::\s*$/m;
const INLINE_DIRECTIVE_RE = /^::([a-zA-Z][\w-]*)(\{[^}]*\})?\s*$/gm;
const CONTAINER_DIRECTIVES = new Set(['columns', 'column', 'logos', 'quote-image', 'fragment']);
const CONTAINER_DIRECTIVE_OPEN_RE = /^:::([a-zA-Z][\w-]*)(\{[^}]*\})?\s*$/;
const CONTAINER_DIRECTIVE_CLOSE_RE = /^:::\s*$/;

marked.use({
  gfm: true
});

export interface RenderedMarkdown {
  bodyMarkdown: string;
  bodyHtml: string;
  buildSteps: number;
  notesMarkdown: string;
  notesHtml: string;
}

export interface RenderMarkdownOptions {
  breaks?: boolean;
}

interface RenderContext {
  buildSteps: number;
}

interface MarkdownToken {
  raw?: string;
  type?: string;
}

interface ContainerDirective {
  name: string;
  attrs: Record<string, string>;
}

export function renderSlideMarkdown(markdown: string): RenderedMarkdown {
  const { bodyMarkdown, notesMarkdown } = extractNotes(markdown);
  const context: RenderContext = { buildSteps: 0 };
  const bodyHtml = renderMarkdownInternal(bodyMarkdown, { breaks: true }, context, true);
  return {
    bodyMarkdown: bodyMarkdown.trim(),
    bodyHtml,
    buildSteps: Math.max(context.buildSteps, highestBuildStep(bodyHtml)),
    notesMarkdown: notesMarkdown.trim(),
    notesHtml: renderMarkdown(notesMarkdown, { breaks: false })
  };
}

function highestBuildStep(bodyHtml: string): number {
  if (!/data-build-item/i.test(bodyHtml)) return 0;
  return highestItemStep(collectBuildItems(parseSlideBody(bodyHtml)));
}

type BuildItem = DefaultTreeAdapterTypes.Element;

function parseSlideBody(bodyHtml: string) {
  const body = defaultTreeAdapter.createElement('div', html.NS.HTML, []);
  return parseFragment(body, bodyHtml, {});
}

function collectBuildItems(body: DefaultTreeAdapterTypes.DocumentFragment): BuildItem[] {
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
  return marked.parse(prepared, { async: false, gfm: true, breaks: renderOptions.breaks }) as string;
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
  return stripDirectiveRange(lines, 0, lines.length).trim();
}

function transformContainerDirectives(markdown: string, options: Required<RenderMarkdownOptions>, context?: RenderContext, collectBuilds = false): string {
  const lines = markdown.split(/\r?\n/);
  return transformDirectiveRange(lines, 0, lines.length, options, context, collectBuilds);
}

function transformDirectiveRange(
  lines: string[],
  start: number,
  end: number,
  options: Required<RenderMarkdownOptions>,
  context?: RenderContext,
  collectBuilds = false
): string {
  const output: string[] = [];
  let index = start;
  while (index < end) {
    const directive = containerDirective(lines[index] ?? '');
    if (directive) {
      const block = readDirectiveBlock(lines, index + 1, end);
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

function stripDirectiveRange(lines: string[], start: number, end: number): string {
  const output: string[] = [];
  let index = start;
  while (index < end) {
    const directive = containerDirective(lines[index] ?? '');
    if (directive) {
      const block = readDirectiveBlock(lines, index + 1, end);
      if (block) {
        const content = stripDirectiveRange(block.content, 0, block.content.length).trim();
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

function readDirectiveBlock(lines: string[], start: number, end: number): { content: string[]; nextIndex: number } | undefined {
  let depth = 0;
  for (let index = start; index < end; index += 1) {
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
  if (name === 'fragment' && collectBuilds && context) {
    return renderBuildFragment(content, attrs, options, context);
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
  const prepared = transformDirectives(content.trim(), options, context, false);
  const tokens = buildTokens(prepared);
  const until = attrs.until === undefined ? '' : ` data-build-until="${escapeHtml(attrs.until)}"`;
  const html = tokens.map((token) => renderBuildToken(token, options, context, until)).join('\n');
  return `<div${classAttr('presso-fragment', attrs)} data-directive="fragment">${html}</div>`;
}

function buildTokens(markdown: string): MarkdownToken[] {
  return (marked.lexer(markdown, { gfm: true }) as MarkdownToken[])
    .filter((token) => token.type !== 'space' && token.raw?.trim());
}

function renderBuildToken(token: MarkdownToken, options: Required<RenderMarkdownOptions>, context: RenderContext, until: string): string {
  const html = marked.parse(token.raw ?? '', { async: false, gfm: true, breaks: options.breaks }) as string;
  if (token.type === 'list') {
    return markDirectListItems(html, context, until);
  }
  const step = nextBuildStep(context);
  return addBuildAttrsToFirstTag(html, step, until);
}

function markDirectListItems(html: string, context: RenderContext, until: string): string {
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
      return addBuildAttrsToTag(tag, nextBuildStep(context), until);
    }
    return tag;
  });
}

function addBuildAttrsToFirstTag(html: string, step: number, until: string): string {
  const markedHtml = html.replace(/<([a-z][\w:-]*)(\s[^>]*)?>/i, (tag) => addBuildAttrsToTag(tag, step, until));
  return markedHtml === html ? `<span data-build-item data-build-step="${step}"${until}>${html}</span>` : markedHtml;
}

function addBuildAttrsToTag(tag: string, step: number, until: string): string {
  return tag.replace(/^<([a-z][\w:-]*)/i, (_match, tagName: string) => `<${tagName} data-build-item data-build-step="${step}"${until}`);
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
