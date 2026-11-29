import { readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { defaultTreeAdapter, html, parseFragment, serialize, serializeOuter, type DefaultTreeAdapterTypes } from 'parse5';
import { cssKeyframeNames, rewriteCssAnimations, rewriteCssSelectors, rewriteCssUrls } from './css-urls.js';

export type SvgElement = DefaultTreeAdapterTypes.Element;
export type LoadSvg = (source: string) => SvgElement;

export function createSvgLoader(rootDir: string): LoadSvg {
  return (source) => {
    const deckRoot = realpathSync(rootDir);
    const requested = path.resolve(deckRoot, source);
    if (path.isAbsolute(source) || outsideDeck(deckRoot, requested)) {
      throw new Error('Use a file path relative to the deck root.');
    }

    let file: string;
    try {
      file = realpathSync(requested);
    } catch (error) {
      throw new Error((error as NodeJS.ErrnoException).code === 'ENOENT' ? 'SVG file not found.' : 'Cannot open SVG file.');
    }
    if (outsideDeck(deckRoot, file)) throw new Error('The SVG file resolves outside the deck root.');

    let sourceMarkup: string;
    try {
      if (!statSync(file).isFile()) throw new Error('Expected a regular file.');
      sourceMarkup = readFileSync(file, 'utf8');
    } catch {
      throw new Error('Cannot read SVG file.');
    }
    const fragment = parseFragment(sourceMarkup);
    const svg = fragment.childNodes.find((node): node is SvgElement => (
      defaultTreeAdapter.isElementNode(node) && node.namespaceURI === html.NS.SVG && node.tagName === 'svg'
    ));
    if (!svg) throw new Error('The file has no SVG root element.');
    defaultTreeAdapter.detachNode(svg);
    svg.attrs = svg.attrs.filter(({ name }) => name !== 'width' && name !== 'height');
    cleanScripts(svg);
    return svg;
  };
}

function outsideDeck(root: string, file: string): boolean {
  const relative = path.relative(root, file);
  return relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
}

function cleanScripts(element: SvgElement): void {
  element.attrs = element.attrs.filter(({ name, value }) => !/^on/i.test(name) && !(name === 'href' && /^\s*javascript:/i.test(value)));
  const parent = 'content' in element ? (element as DefaultTreeAdapterTypes.Template).content : element;
  for (const child of [...parent.childNodes]) {
    if (!defaultTreeAdapter.isElementNode(child)) continue;
    if (child.tagName.toLowerCase() === 'script') defaultTreeAdapter.detachNode(child);
    else cleanScripts(child);
  }
}

export function configureInlineSvg(svg: SvgElement, attrs: Record<string, string>, source: string, instance: string): void {
  setSvgAttribute(svg, 'data-directive', 'svg');
  scopeSvgInstance(svg, instance);
  const directory = path.posix.dirname(source.split(path.sep).join('/'));
  rebaseLinks(svg, (href) => rebaseRelativeUrl(href, directory));
  const className = attrs.class?.trim();
  if (className) setSvgAttribute(svg, 'class', [svgAttribute(svg, 'class'), className].filter(Boolean).join(' '));
  const title = attrs.title?.trim();
  if (!title) return;
  if (!svgAttribute(svg, 'role')) setSvgAttribute(svg, 'role', 'img');
  const svgTitle = svg.childNodes.some((child) => defaultTreeAdapter.isElementNode(child) && child.tagName === 'title' &&
    child.childNodes.some((node) => defaultTreeAdapter.isTextNode(node) && node.value.trim()));
  if (!svgTitle && !svgAttribute(svg, 'aria-label') && !svgAttribute(svg, 'aria-labelledby')) setSvgAttribute(svg, 'aria-label', title);
}

const CSS_ATTRIBUTES = new Set([
  'style', 'fill', 'stroke', 'filter', 'marker', 'marker-start', 'marker-mid', 'marker-end',
  'cursor', 'clip-path', 'mask', 'mask-image', 'shape-inside', 'shape-outside', 'color-profile'
]);
const ID_LIST_ATTRIBUTES = new Set(['aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'aria-flowto', 'aria-details', 'aria-activedescendant']);

function* svgElements(root: SvgElement): Generator<SvgElement> {
  yield root;
  for (const child of root.childNodes) {
    if (defaultTreeAdapter.isElementNode(child)) yield* svgElements(child);
  }
}

const SVG_INSTANCE = 'data-svg-instance';

function scopeSvgInstance(svg: SvgElement, instance: string, previous?: string): void {
  setSvgAttribute(svg, SVG_INSTANCE, instance);
  const selector = `[${SVG_INSTANCE}="${instance}"]`;
  const ids = new Map<string, string>();
  const animations = new Map<string, string>();
  let sequence = 0;
  for (const node of svgElements(svg)) {
    if (node.tagName === 'style') {
      for (const child of node.childNodes) {
        if (!defaultTreeAdapter.isTextNode(child)) continue;
        for (const name of cssKeyframeNames(child.value)) {
          if (!animations.has(name)) animations.set(name, instance + '-animation-' + (animations.size + 1));
        }
      }
    }
    const authored = svgAttribute(node, 'id');
    if (!authored) continue;
    const generated = instance + '-' + (++sequence);
    if (!ids.has(authored)) ids.set(authored, generated);
    setSvgAttribute(node, 'id', generated);
    if (!previous) setSvgAttribute(node, 'data-svg-id', authored);
  }

  const localHref = (url: string) => {
    if (!url.startsWith('#')) return url;
    let original = url.slice(1);
    try { original = decodeURIComponent(original); } catch { /* Keep a literal percent in an ID. */ }
    const match = ids.get(original);
    return match ? '#' + match : url;
  };
  for (const node of svgElements(svg)) {
    for (const attr of node.attrs) {
      if (attr.name === 'href' || attr.name === 'src') {
        attr.value = localHref(attr.value.trim());
      } else if (ID_LIST_ATTRIBUTES.has(attr.name)) {
        attr.value = attr.value.replace(/\S+/g, (id) => ids.get(id) ?? id);
      } else if (attr.name === 'begin' || attr.name === 'end') {
        attr.value = attr.value.replace(/(^|;\s*)([^\s.;]+)\./g, (_match, separator, id) => (
          separator + (ids.get(id) ?? id) + '.'
        ));
      }
    }
  }
  visitCss(svg, localHref, (css) => {
    const renamed = rewriteCssAnimations(css, animations);
    return previous
      ? rewriteCssSelectors(renamed.replaceAll(`[${SVG_INSTANCE}="${previous}"]`, selector), ids)
      : rewriteCssSelectors(renamed, ids, selector);
  }, (css) => rewriteCssAnimations(css, animations));
}

function visitCss(
  svg: SvgElement, rewrite: (url: string) => string, rewriteStylesheet?: (css: string) => string,
  rewriteDeclarations?: (css: string) => string
): void {
  for (const element of svgElements(svg)) {
    for (const attr of element.attrs) {
      if (!CSS_ATTRIBUTES.has(attr.name)) continue;
      const value = rewriteCssUrls(attr.value, rewrite);
      attr.value = attr.name === 'style' && rewriteDeclarations ? rewriteDeclarations(value) : value;
    }
    if (element.tagName !== 'style') continue;
    for (const text of element.childNodes) {
      if (!defaultTreeAdapter.isTextNode(text)) continue;
      const css = rewriteCssUrls(text.value, rewrite, true);
      text.value = rewriteStylesheet ? rewriteStylesheet(css) : css;
    }
  }
}

function rebaseLinks(svg: SvgElement, rewrite: (url: string) => string): void {
  for (const element of svgElements(svg)) {
    for (const attr of element.attrs) {
      if (attr.name === 'href' || attr.name === 'src') attr.value = rewrite(attr.value.trim());
    }
  }
  visitCss(svg, rewrite);
}

function isRelativeResource(url: string): boolean {
  return url.length > 0 && !/^(?:[a-z][a-z\d+.-]*:|[\/#?])/i.test(url);
}

function rebaseRelativeUrl(url: string, directory: string): string {
  if (!isRelativeResource(url)) return url;
  const file = url.split(/[?#]/, 1)[0]!;
  const deckPath = path.posix.join(directory, file);
  const publishedPath = deckPath.startsWith('public/') ? deckPath.slice('public/'.length) : deckPath;
  return publishedPath + url.slice(file.length);
}

export function rewriteInlineSvgMarkup(
  markup: string, resolve: (url: string) => string, { preview = false, resourceLinks = false } = {}
): string {
  if (!markup.includes('data-directive="svg"')) return markup;
  const body = parseFragment(markup);
  const rewrite = (url: string) => isRelativeResource(url) ? resolve(url) : url;
  function visit(parent: DefaultTreeAdapterTypes.ParentNode): void {
    for (const child of parent.childNodes) {
      if (!defaultTreeAdapter.isElementNode(child)) continue;
      if (child.namespaceURI === html.NS.SVG && child.tagName === 'svg' && svgAttribute(child, 'data-directive') === 'svg') {
        const instance = preview ? svgAttribute(child, SVG_INSTANCE) : undefined;
        if (instance) scopeSvgInstance(child, instance + '-preview', instance);
        if (resourceLinks) rebaseLinks(child, rewrite);
        else visitCss(child, rewrite);
      } else {
        visit(child);
      }
    }
  }
  visit(body);
  return serialize(body);
}

export function svgAttribute(svg: SvgElement, attribute: string): string | undefined {
  return svg.attrs.find(({ name }) => name === attribute)?.value;
}

export function setSvgAttribute(svg: SvgElement, name: string, value: string): void {
  const existing = svg.attrs.find((attr) => attr.name === name);
  if (existing) existing.value = value;
  else svg.attrs.push({ name, value });
}

export function renderTranscriptSvgs(body: DefaultTreeAdapterTypes.DocumentFragment): string[] {
  const svgs: string[] = [];
  function visit(parent: DefaultTreeAdapterTypes.ParentNode): void {
    for (const node of parent.childNodes) {
      if (!defaultTreeAdapter.isElementNode(node) || hasBuildEnd(node)) continue;
      if (node.namespaceURI === html.NS.SVG && node.tagName === 'svg' && svgAttribute(node, 'data-directive') === 'svg') {
        removeEndedBuilds(node);
        // Markdown ends a raw SVG block at an empty line.
        svgs.push(serializeOuter(node).replace(/\n(?:[ \t]*\n)+/g, '\n'));
      } else {
        visit(node);
      }
    }
  }
  visit(body);
  return svgs;
}

function hasBuildEnd(element: SvgElement): boolean {
  const end = Number(svgAttribute(element, 'data-build-until'));
  return svgAttribute(element, 'data-build-item') !== undefined && Number.isSafeInteger(end) && end > 0;
}

function removeEndedBuilds(element: SvgElement): void {
  for (const child of [...element.childNodes]) {
    if (!defaultTreeAdapter.isElementNode(child)) continue;
    if (hasBuildEnd(child)) defaultTreeAdapter.detachNode(child);
    else removeEndedBuilds(child);
  }
}
