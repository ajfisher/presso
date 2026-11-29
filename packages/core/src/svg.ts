import { readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { defaultTreeAdapter, html, parseFragment, serializeOuter, type DefaultTreeAdapterTypes } from 'parse5';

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

export function configureInlineSvg(svg: SvgElement, attrs: Record<string, string>, source: string): void {
  setSvgAttribute(svg, 'data-directive', 'svg');
  rebaseLinks(svg, path.posix.dirname(source.split(path.sep).join('/')));
  const className = attrs.class?.trim();
  if (className) setSvgAttribute(svg, 'class', [svgAttribute(svg, 'class'), className].filter(Boolean).join(' '));
  const title = attrs.title?.trim();
  if (!title) return;
  if (!svgAttribute(svg, 'role')) setSvgAttribute(svg, 'role', 'img');
  const svgTitle = svg.childNodes.some((child) => defaultTreeAdapter.isElementNode(child) && child.tagName === 'title' &&
    child.childNodes.some((node) => defaultTreeAdapter.isTextNode(node) && node.value.trim()));
  if (!svgTitle && !svgAttribute(svg, 'aria-label') && !svgAttribute(svg, 'aria-labelledby')) setSvgAttribute(svg, 'aria-label', title);
}

function rebaseLinks(element: SvgElement, directory: string): void {
  for (const attr of element.attrs) {
    if (attr.name !== 'href' && attr.name !== 'src') continue;
    const url = attr.value.trim();
    if (!url || /^(?:[a-z][a-z\d+.-]*:|[\/#?])/i.test(url)) continue;
    const file = url.split(/[?#]/, 1)[0]!;
    attr.value = path.posix.join(directory, file) + url.slice(file.length);
  }
  for (const child of element.childNodes) {
    if (defaultTreeAdapter.isElementNode(child)) rebaseLinks(child, directory);
  }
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
