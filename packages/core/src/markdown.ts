import { marked } from 'marked';
import { defaultTreeAdapter, html, parseFragment } from 'parse5';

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
  const body = defaultTreeAdapter.createElement('div', html.NS.HTML, []);
  const pending = [...parseFragment(body, bodyHtml, {}).childNodes];
  let highest = 0;
  while (pending.length) {
    const node = pending.pop()!;
    if (!defaultTreeAdapter.isElementNode(node)) continue;
    for (const child of node.childNodes) pending.push(child);
    if (!node.attrs.some(({ name }) => name === 'data-build-item')) continue;
    const step = Number(node.attrs.find(({ name }) => name === 'data-build-step')?.value);
    if (Number.isSafeInteger(step) && step > highest) highest = step;
  }
  return highest;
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
  const html = tokens.map((token) => renderBuildToken(token, options, context)).join('\n');
  return `<div${classAttr('presso-fragment', attrs)} data-directive="fragment">${html}</div>`;
}

function buildTokens(markdown: string): MarkdownToken[] {
  return (marked.lexer(markdown, { gfm: true }) as MarkdownToken[])
    .filter((token) => token.type !== 'space' && token.raw?.trim());
}

function renderBuildToken(token: MarkdownToken, options: Required<RenderMarkdownOptions>, context: RenderContext): string {
  const html = marked.parse(token.raw ?? '', { async: false, gfm: true, breaks: options.breaks }) as string;
  if (token.type === 'list') {
    return markDirectListItems(html, context);
  }
  const step = nextBuildStep(context);
  return addBuildAttrsToFirstTag(html, step);
}

function markDirectListItems(html: string, context: RenderContext): string {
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
      return addBuildAttrsToTag(tag, nextBuildStep(context));
    }
    return tag;
  });
}

function addBuildAttrsToFirstTag(html: string, step: number): string {
  const markedHtml = html.replace(/<([a-z][\w:-]*)(\s[^>]*)?>/i, (tag) => addBuildAttrsToTag(tag, step));
  return markedHtml === html ? `<span data-build-item data-build-step="${step}">${html}</span>` : markedHtml;
}

function addBuildAttrsToTag(tag: string, step: number): string {
  return tag.replace(/^<([a-z][\w:-]*)/i, `<$1 data-build-item data-build-step="${step}"`);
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
