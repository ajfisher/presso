import { readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { defaultTreeAdapter, html, parseFragment, serialize, serializeOuter, type DefaultTreeAdapterTypes } from 'parse5';
import { cssKeyframeNames, cssUrlTokens, rewriteCssAnimations, rewriteCssSelectors, rewriteCssUrls } from './css-urls.js';

export type SvgElement = DefaultTreeAdapterTypes.Element;
export type LoadSvg = (source: string) => SvgElement;

export function createSvgLoader(rootDir: string): LoadSvg {
  let deckRoot: string | undefined;
  const parsedFiles = new Map<string, SvgElement>();
  return (source) => {
    deckRoot ??= realpathSync(rootDir);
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
    let svg = parsedFiles.get(file);
    if (!svg) {
      svg = readSvg(file);
      parsedFiles.set(file, svg);
    }
    return structuredClone(svg);
  };
}

function readSvg(file: string): SvgElement {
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

export function configureInlineSvg(svg: SvgElement, attrs: Record<string, string>, source: string, instance: string): number {
  setSvgAttribute(svg, 'data-directive', 'svg');
  scopeSvgInstance(svg, instance);
  const partSteps = attrs.show !== undefined || attrs.steps !== undefined || attrs.until !== undefined ? selectParts(svg, attrs) : 0;
  const directory = path.posix.dirname(source.split(path.sep).join('/'));
  rebaseLinks(svg, (href) => rebaseRelativeUrl(href, directory));
  const className = attrs.class?.trim();
  if (className) setSvgAttribute(svg, 'class', [svgAttribute(svg, 'class'), className].filter(Boolean).join(' '));
  const title = attrs.title?.trim();
  if (!title) return partSteps;
  if (!svgAttribute(svg, 'role')) setSvgAttribute(svg, 'role', 'img');
  const svgTitle = svg.childNodes.some((child) => defaultTreeAdapter.isElementNode(child) && child.tagName === 'title' &&
    child.childNodes.some((node) => defaultTreeAdapter.isTextNode(node) && node.value.trim()));
  if (!svgTitle && !svgAttribute(svg, 'aria-label') && !svgAttribute(svg, 'aria-labelledby')) setSvgAttribute(svg, 'aria-label', title);
  return partSteps;
}

interface PartTiming {
  step: number;
  until?: number;
}

interface PartScope {
  timing?: PartTiming;
  earliest: number;
  latest: number;
  referenceOnly?: boolean;
}

function selectParts(svg: SvgElement, attrs: Record<string, string>): number {
  const timings = new Map<string, PartTiming>();
  for (const name of partEntries(attrs.show)) timings.set(name, { step: 0 });
  for (const [name, step] of partSteps(attrs.steps, 'steps')) {
    if (timings.has(name)) throw new Error(`Part "${name}" appears in both show and steps.`);
    timings.set(name, { step });
  }
  for (const [name, until] of partSteps(attrs.until, 'until')) {
    timings.set(name, { step: timings.get(name)?.step ?? 0, until });
  }

  const available = new Set<string>();
  const scopes = new Map<SvgElement, PartScope>();
  const { required, hiddenTargets } = referencedResources(svg, (node, inherited, root) => {
    const name = root ? undefined : svgAttribute(node, 'data-part')?.trim();
    return name ? timings.has(name) : inherited;
  });
  projectParts(svg, true, timings, available, scopes, required, true);
  const unknown = [...timings.keys()].filter((name) => !available.has(name));
  if (unknown.length) {
    throw new Error(`Unknown SVG ${unknown.length === 1 ? 'part' : 'parts'} ${unknown.map((name) => JSON.stringify(name)).join(', ')}. Available parts: ${[...available].join(', ') || '(none)'}.`);
  }
  for (const [node, scope] of scopes) {
    if (scope.referenceOnly) hiddenTargets.add(node);
  }
  hideReferenceTargets(hiddenTargets, scopes);
  applyPartTiming(svg, scopes);
  let highestStep = 0;
  for (const { step, until } of timings.values()) highestStep = Math.max(highestStep, step, until ?? 0);
  return highestStep;
}

function partEntries(value?: string): string[] {
  return value?.trim().split(/\s+/).filter(Boolean) ?? [];
}

function partSteps(value: string | undefined, attribute: string): Map<string, number> {
  const result = new Map<string, number>();
  for (const entry of partEntries(value)) {
    const match = /^([^=]+)=(\d+)$/.exec(entry);
    const step = Number(match?.[2]);
    if (!match || !Number.isSafeInteger(step) || step < 1) {
      throw new Error(`Invalid ${attribute} entry "${entry}". Use a part name and a positive whole step, such as review=2.`);
    }
    const name = match[1]!;
    if (result.has(name) && result.get(name) !== step) throw new Error(`Conflicting ${attribute} entries for "${name}".`);
    result.set(name, step);
  }
  return result;
}

const SVG_PAINTED_LEAVES = new Set(['circle', 'ellipse', 'image', 'line', 'path', 'polygon', 'polyline', 'rect', 'use']);

function isPaintedLeaf(node: SvgElement): boolean {
  return node.namespaceURI === html.NS.SVG && SVG_PAINTED_LEAVES.has(node.tagName);
}

function projectParts(
  node: SvgElement, inherited: boolean, timings: Map<string, PartTiming>, available: Set<string>,
  scopes: Map<SvgElement, PartScope>, required: Set<SvgElement>, root = false
): PartScope | undefined {
  const name = root ? undefined : svgAttribute(node, 'data-part')?.trim();
  if (name) available.add(name);
  const timing = name ? timings.get(name) : undefined;
  const included = required.has(node) || (name ? timing !== undefined : inherited);
  // A retained definition must stay available while a containing part reveals or ends.
  const permanent = isSvgResource(node) || required.has(node);
  const scope: PartScope = {
    timing,
    earliest: permanent ? 0 : timing?.step ?? Infinity,
    latest: permanent ? Infinity : timing ? timing.until ?? Infinity : -Infinity
  };
  let hasChild = false;
  for (const child of [...node.childNodes]) {
    if (!defaultTreeAdapter.isElementNode(child)) {
      if (!included) defaultTreeAdapter.detachNode(child);
      continue;
    }
    const projected = projectParts(child, included, timings, available, scopes, required);
    if (!projected) {
      defaultTreeAdapter.detachNode(child);
      continue;
    }
    hasChild = true;
    scope.earliest = Math.min(scope.earliest, projected.earliest);
    scope.latest = Math.max(scope.latest, projected.latest);
  }
  if (!included && !hasChild) return;
  // Retaining a shape's label must not restore the unselected shape's own geometry.
  if (!included && isPaintedLeaf(node)) scope.referenceOnly = true;
  node.attrs = node.attrs.filter(({ name: attribute }) => (
    !/^data-build-(?:item|step|until|delay|state|visible)$/.test(attribute) && (!name || timing !== undefined || attribute !== 'data-part')
  ));
  scopes.set(node, scope);
  return scope;
}

const SVG_RESOURCE_TAGS = new Set(['defs', 'symbol', 'linearGradient', 'radialGradient', 'pattern', 'clipPath', 'mask', 'filter', 'marker', 'title', 'desc']);

function isSvgResource(node: SvgElement): boolean {
  return node.namespaceURI === html.NS.SVG && SVG_RESOURCE_TAGS.has(node.tagName);
}

function referencedResources(
  svg: SvgElement, isSelected: (node: SvgElement, inherited: boolean, root: boolean) => boolean
): {
  required: Set<SvgElement>; hiddenTargets: Set<SvgElement>;
} {
  const targets = new Map<string, { node: SvgElement; definition: boolean }>();
  const required = new Set<SvgElement>();
  const pending: SvgElement[] = [];
  function include(node: SvgElement): void {
    if (required.has(node)) return;
    required.add(node);
    pending.push(node);
  }
  function index(node: SvgElement, withinDefinition = false): void {
    const definition = withinDefinition || isSvgResource(node);
    const id = svgAttribute(node, 'id');
    if (id && node.namespaceURI === html.NS.SVG) targets.set(id, { node, definition });
    // An unlabelled stylesheet can apply to any retained artwork in the drawing.
    if (node.tagName === 'style' && !svgAttribute(node, 'data-part')?.trim()) include(node);
    for (const child of node.childNodes) {
      if (defaultTreeAdapter.isElementNode(child)) index(child, definition);
    }
  }
  index(svg);
  const hiddenTargets = new Set<SvgElement>();
  if (!targets.size) return { required, hiddenTargets };
  const projected = new Set<SvgElement>();

  function addReference(url: string): void {
    if (!url.startsWith('#')) return;
    const target = targets.get(url.slice(1));
    if (!target || (!target.definition && projected.has(target.node))) return;
    include(target.node);
    if (!target.definition) hiddenTargets.add(target.node);
  }

  const scanned = new Set<SvgElement>();
  function scanReferences(node: SvgElement): void {
    if (scanned.has(node)) return;
    scanned.add(node);
    for (const { name: attr, value } of node.attrs) {
      if (attr === 'href' || attr === 'src') addReference(value);
      if (ID_LIST_ATTRIBUTES.has(attr)) {
        for (const id of value.trim().split(/\s+/)) addReference('#' + id);
      }
      if (attr === 'begin' || attr === 'end') {
        for (const match of value.matchAll(TIMING_REFERENCE)) addReference('#' + match[2]);
      }
      if (!CSS_ATTRIBUTES.has(attr)) continue;
      for (const { href } of cssUrlTokens(value)) addReference(href);
    }
    if (node.tagName === 'style') {
      for (const child of node.childNodes) {
        if (!defaultTreeAdapter.isTextNode(child)) continue;
        for (const { href } of cssUrlTokens(child.value)) addReference(href);
      }
    }
  }

  function collect(node: SvgElement, inherited: boolean, root = false, baseline = false): boolean {
    const included = isSelected(node, inherited, root);
    let retained = included;
    for (const child of node.childNodes) {
      if (defaultTreeAdapter.isElementNode(child) && collect(child, included, false, baseline)) retained = true;
    }
    if (!retained) return false;
    if (baseline) projected.add(node);
    scanReferences(node);
    return true;
  }

  collect(svg, true, true, true);
  for (const node of projected) {
    if (hiddenTargets.delete(node)) required.delete(node);
  }
  for (const resource of pending) {
    if (!required.has(resource)) continue;
    collect(resource, true, true);
    // Retaining a resource also retains its structural ancestors and their inherited attributes.
    for (let ancestor = resource.parentNode; ancestor && defaultTreeAdapter.isElementNode(ancestor); ancestor = ancestor.parentNode) {
      scanReferences(ancestor);
    }
  }
  return { required, hiddenTargets };
}

function hideReferenceTargets(targets: Set<SvgElement>, scopes?: Map<SvgElement, PartScope>): void {
  for (const node of targets) {
    const parent = node.parentNode;
    if (!parent) continue;
    let ancestor: DefaultTreeAdapterTypes.ParentNode | null = parent;
    while (ancestor && defaultTreeAdapter.isElementNode(ancestor)) {
      if (targets.has(ancestor)) break;
      ancestor = ancestor.parentNode;
    }
    if (ancestor && defaultTreeAdapter.isElementNode(ancestor)) continue;

    const defs = defaultTreeAdapter.createElement('defs', html.NS.SVG, []);
    defaultTreeAdapter.insertBefore(parent, defs, node);
    defaultTreeAdapter.detachNode(node);
    defaultTreeAdapter.appendChild(defs, node);
    scopes?.set(defs, { earliest: Infinity, latest: -Infinity, referenceOnly: true });
  }
}

function applyPartTiming(
  node: SvgElement, scopes: Map<SvgElement, PartScope>, inherited?: PartTiming, withinDefinition = false
): void {
  const scope = scopes.get(node)!;
  const definition = scope.referenceOnly || isSvgResource(node);
  const timing = scope.timing ?? (definition ? undefined : inherited);
  const split = timing && (definition || (
    !isPaintedLeaf(node) && (scope.earliest < timing.step || scope.latest > (timing.until ?? Infinity))
  ));
  if (timing && !split) setPartBuild(node, timing, withinDefinition);
  for (const child of [...node.childNodes]) {
    if (defaultTreeAdapter.isElementNode(child)) {
      applyPartTiming(child, scopes, split ? timing : undefined, withinDefinition || definition);
    } else if (split && defaultTreeAdapter.isTextNode(child) && child.value.trim() &&
      node.namespaceURI === html.NS.SVG && ['text', 'tspan', 'textPath'].includes(node.tagName)) {
      // A nested part can keep its own timing while the text around it follows the enclosing part.
      const span = defaultTreeAdapter.createElement('tspan', html.NS.SVG, []);
      setPartBuild(span, timing, withinDefinition);
      defaultTreeAdapter.insertBefore(node, span, child);
      defaultTreeAdapter.detachNode(child);
      defaultTreeAdapter.appendChild(span, child);
    }
  }
}

function setPartBuild(node: SvgElement, timing: PartTiming, withinDefinition: boolean): void {
  if (timing.step === 0 && timing.until === undefined) return;
  setSvgAttribute(node, 'data-build-item', '');
  if (withinDefinition) setSvgAttribute(node, 'data-presso-svg-resource-build', '');
  if (timing.step) setSvgAttribute(node, 'data-build-step', String(timing.step));
  if (timing.until !== undefined) setSvgAttribute(node, 'data-build-until', String(timing.until));
}

const CSS_ATTRIBUTES = new Set([
  'style', 'fill', 'stroke', 'filter', 'marker', 'marker-start', 'marker-mid', 'marker-end',
  'cursor', 'clip-path', 'mask', 'mask-image', 'shape-inside', 'shape-outside', 'color-profile'
]);
const ID_LIST_ATTRIBUTES = new Set(['aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'aria-flowto', 'aria-details', 'aria-activedescendant']);
const TIMING_REFERENCE = /(^|;\s*)([^\s.;]+)\./g;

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
        attr.value = attr.value.replace(TIMING_REFERENCE, (_match, separator, id) => (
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

function removeEndedBuilds(svg: SvgElement): void {
  if (![...svgElements(svg)].some(hasBuildEnd)) return;
  const { required, hiddenTargets } = referencedResources(svg, (node, inherited, root) => (
    root || (inherited && !hasBuildEnd(node))
  ));

  function retain(node: SvgElement, inherited: boolean, withinDefinition = false): boolean {
    const ended = hasBuildEnd(node);
    const definition = withinDefinition || isSvgResource(node);
    const included = required.has(node) || (inherited && !ended);
    let retained = included;
    for (const child of [...node.childNodes]) {
      const keep = defaultTreeAdapter.isElementNode(child) ? retain(child, included, definition) : included;
      if (keep) retained = true;
      else defaultTreeAdapter.detachNode(child);
    }
    // A retained label can keep its expired ancestor structurally present, even when that ancestor paints.
    if (retained && inherited && ended && !definition) hiddenTargets.add(node);
    return retained;
  }

  retain(svg, true);
  hideReferenceTargets(hiddenTargets);
}
