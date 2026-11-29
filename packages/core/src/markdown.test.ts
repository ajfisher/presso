import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultTreeAdapter, parseFragment, serializeOuter } from 'parse5';
import { describe, expect, it } from 'vitest';
import { compileDeck, renderMarkdown, renderSlideMarkdown, stripContainerDirectives } from './index.js';
import { createSvgLoader } from './svg.js';

const svgFixture = new URL('../../../test/fixtures/inline-svg/', import.meta.url);
const sharedSvgFixture = new URL('../../../test/fixtures/shared-svg/', import.meta.url);

describe('markdown rendering', () => {
  it('round-trips an inline SVG fixture through parse5 with SVG names and element order', () => {
    const source = readFileSync(new URL('assets/reveal.svg', svgFixture), 'utf8');
    const root = parseFragment(source).childNodes.find(defaultTreeAdapter.isElementNode)!;
    const output = serializeOuter(root);
    expect(output).toContain('viewBox="0 0 240 120"');
    expect(output).toContain('pathLength="100"');
    expect(output).toContain('xlink:href="#svg-test-line"');
    const roundTrip = parseFragment(output).childNodes.find(defaultTreeAdapter.isElementNode)!;
    expect(roundTrip.childNodes.filter(defaultTreeAdapter.isElementNode).map(({ tagName }) => tagName)).toEqual([
      'defs', 'style', 'title', 'rect', 'circle', 'image', 'use', 'rect', 'circle', 'script'
    ]);
    const shape = roundTrip.childNodes.filter(defaultTreeAdapter.isElementNode)[3];
    expect(shape?.childNodes).toEqual([]);
  });

  it('inlines a local diagram with a responsive root, safe markup and a build count', () => {
    const loadSvg = createSvgLoader(fileURLToPath(svgFixture));
    const slide = renderSlideMarkdown(`Before.
::svg{src="./assets/reveal.svg" class="diagram" title="Proof diagram"}
After **the diagram**.`, { slideId: 'diagram', loadSvg });
    const svg = parseFragment(slide.bodyHtml).childNodes.filter(defaultTreeAdapter.isElementNode).find(({ tagName }) => tagName === 'svg');
    expect(svg).toBeDefined();
    expect(Object.fromEntries(svg!.attrs.map(({ name, value }) => [name, value]))).toMatchObject({
      class: 'authored-diagram diagram', viewBox: '0 0 240 120', role: 'img', 'aria-label': 'Proof diagram'
    });
    expect(svg!.attrs.some(({ name }) => name === 'width' || name === 'height')).toBe(false);
    expect(slide.bodyHtml).not.toMatch(/<\?xml|<!DOCTYPE|<script|onload=|<!--presso-svg-/i);
    expect(slide.bodyHtml).toContain('pathLength="100"');
    const lineId = slide.bodyHtml.match(/id="([^"]+)"[^>]* data-svg-id="svg-test-line"/)?.[1];
    expect(lineId).toBeTruthy();
    expect(slide.bodyHtml).toContain('xlink:href="#' + lineId + '"');
    expect(slide.bodyHtml).toContain('assets/palette.svg#shade');
    expect(slide.bodyHtml).toContain('assets/palette.svg#fx');
    expect(slide.bodyHtml).toContain('assets/extra.css');
    expect(slide.bodyHtml).toContain('href="assets/tiny.svg?palette=base#mark"');
    expect(slide.bodyHtml).toContain('<p>After <strong>the diagram</strong>.</p>');
    expect(slide.buildSteps).toBe(2);
    expect(slide.inlineSvgTranscripts?.[0]).toContain('class="end"');
    const transcript = parseFragment(renderMarkdown(slide.inlineSvgTranscripts![0]!));
    const transcriptSvg = transcript.childNodes.filter(defaultTreeAdapter.isElementNode).find(({ tagName }) => tagName === 'svg');
    expect(transcriptSvg?.childNodes.filter(defaultTreeAdapter.isElementNode).some(({ attrs }) => (
      attrs.some(({ name, value }) => name === 'class' && value === 'end')
    ))).toBe(true);
  });

  it('keeps SVG directives on their own fragment steps and suppresses an expired diagram in Markdown output', () => {
    const loadSvg = createSvgLoader(fileURLToPath(svgFixture));
    const slide = renderSlideMarkdown(`:::fragment{until="3"}
Explanation.
::svg{src="./assets/reveal.svg"}
:::`, { slideId: 'ranged', loadSvg });
    expect(slide.buildSteps).toBe(3);
    expect(slide.bodyHtml).toContain('<p data-build-item data-build-step="1" data-build-until="3">Explanation.</p>');
    expect(slide.bodyHtml).toContain('<svg data-build-item data-build-step="2" data-build-until="3"');
    expect(slide.inlineSvgTranscripts).toBeUndefined();
  });

  it('keeps inlined diagrams inside grouped fragments as a single step', () => {
    const loadSvg = createSvgLoader(fileURLToPath(svgFixture));
    const slide = renderSlideMarkdown(`:::fragment{as="group"}
::svg{src="./assets/reveal.svg"}
:::`, { slideId: 'group', loadSvg });
    expect(slide.buildSteps).toBe(1);
    expect(slide.bodyHtml).toContain('data-build-step="1" data-build-group');
    expect(slide.bodyHtml).toContain('class="end"');
    expect(slide.bodyHtml.match(/data-build-step/g)).toHaveLength(1);
  });

  it('reports SVG paths and slide IDs and leaves fenced SVG examples literal', () => {
    const loadSvg = createSvgLoader(fileURLToPath(svgFixture));
    const directive = '::svg{src="./assets/missing.svg"}';
    expect(() => renderSlideMarkdown(directive, { slideId: 'missing', loadSvg }))
      .toThrow(/^Cannot inline SVG "\.\/assets\/missing\.svg" on slide "missing"\. SVG file not found\.$/);
    expect(() => renderSlideMarkdown(`:::fragment\n${directive}\n:::`, { slideId: 'missing', loadSvg }))
      .toThrow(/^Cannot inline SVG "\.\/assets\/missing\.svg" on slide "missing"\. SVG file not found\.$/);
    expect(() => renderSlideMarkdown('::svg', { slideId: 'missing', loadSvg }))
      .toThrow(/^SVG directive on slide "missing" needs a src path\.$/);
    expect(() => renderSlideMarkdown('::svg{src="../layout-check/theme.css"}', { slideId: 'outside', loadSvg }))
      .toThrow(/on slide "outside"\. Use a file path relative to the deck root/);
    expect(renderSlideMarkdown(`\`\`\`markdown\n${directive}\n\`\`\``, { slideId: 'example', loadSvg }).bodyHtml)
      .toContain('::svg{src=&quot;./assets/missing.svg&quot;}');
  });

  it('projects the three shared-drawing states from one SVG in document order', async () => {
    const deck = await compileDeck(fileURLToPath(sharedSvgFixture));
    const [base, review, gate] = deck.slides;
    expect(deck.slides.map(({ buildSteps }) => buildSteps)).toEqual([0, 1, 1]);
    expect(base!.bodyHtml).toContain('>Build</text>');
    expect(base!.bodyHtml).toContain('>Tests</text>');
    expect(base!.bodyHtml).not.toContain('data-part=');
    expect(base!.bodyHtml).not.toContain('data-build-step=');
    expect(review!.bodyHtml).toContain('class="cluster" transform="translate(12 6)"');
    expect(review!.bodyHtml).not.toContain('data-part="cluster"');
    expect(review!.bodyHtml).not.toContain('class="cluster-border"');
    expect(review!.bodyHtml.match(/data-part="review"/g)).toHaveLength(2);
    expect(review!.bodyHtml.match(/data-build-step="1"/g)).toHaveLength(2);
    expect(review!.bodyHtml).not.toContain('data-part="gate"');
    expect(gate!.bodyHtml).toContain('data-part="gate" class="gate-node" data-build-item="" data-build-step="1"');
    expect(gate!.bodyHtml.match(/data-build-step=/g)).toHaveLength(1);
    expect(gate!.bodyHtml.indexOf('class="review-node"')).toBeLessThan(gate!.bodyHtml.indexOf('class="gate-node"'));
    expect(gate!.bodyHtml.indexOf('class="gate-node"')).toBeLessThan(gate!.bodyHtml.indexOf('class="review-label"'));
  });

  it('applies ranges and independent timing to nested SVG parts', () => {
    const loadSvg = createSvgLoader(fileURLToPath(sharedSvgFixture));
    const slide = renderSlideMarkdown('::svg{src="./assets/loop.svg" show="review" steps="cluster=2" until="gate=3"}', { loadSvg });
    expect(slide.buildSteps).toBe(3);
    expect(slide.bodyHtml).toContain('data-part="cluster" class="cluster" transform="translate(12 6)">');
    expect(slide.bodyHtml).toMatch(/<rect class="cluster-border"[^>]* data-build-step="2">/);
    expect(slide.bodyHtml).toContain('data-part="review" class="review-node">');
    expect(slide.bodyHtml).toContain('data-part="gate" class="gate-node" data-build-item="" data-build-until="3">');
    expect(slide.inlineSvgTranscripts?.[0]).not.toContain('class="gate-node"');
  });

  it('counts the timing of a selected structural part with no independently painted content', () => {
    const loadSvg = createSvgLoader(fileURLToPath(sharedSvgFixture));
    const slide = renderSlideMarkdown('::svg{src="./assets/loop.svg" show="child" steps="wrapper=5"}', { loadSvg });
    expect(slide.buildSteps).toBe(5);
    expect(slide.bodyHtml).toContain('<g data-part="wrapper"><rect data-part="child"');
    expect(slide.bodyHtml).not.toContain('data-build-item');
  });

  it('keeps internal references local to each selected copy of a shared drawing', () => {
    const loadSvg = createSvgLoader(fileURLToPath(sharedSvgFixture));
    const render = (part: string, slideIndex: number) => renderSlideMarkdown(
      `::svg{src="./assets/palette.svg" show="${part}"}`, { slideIndex, loadSvg }
    ).bodyHtml;
    const warm = render('warm', 0);
    const cool = render('cool', 1);
    expect(warm).toContain('stop-color="#bb2110"');
    expect(warm).not.toContain('stop-color="#125bab"');
    expect(cool).toContain('stop-color="#125bab"');
    expect(cool).not.toContain('stop-color="#bb2110"');
    const ids = [warm, cool].map((markup) => markup.match(/id="([^\"]+)" data-svg-id="shade"/)?.[1]);
    expect(ids.every(Boolean)).toBe(true);
    expect(ids[0]).not.toBe(ids[1]);
    expect(warm).toContain('#' + ids[0]);
    expect(cool).toContain('#' + ids[1]);
  });

  it('retains referenced SVG definitions without retaining unselected nested artwork', () => {
    const loadSvg = createSvgLoader(fileURLToPath(sharedSvgFixture));
    const { bodyHtml } = renderSlideMarkdown('::svg{src="./assets/nested-resources.svg" show="inner"}', { loadSvg });
    const id = (name: string) => bodyHtml.match(new RegExp(`id="([^"]+)"[^>]* data-svg-id="${name}"`))?.[1];
    expect(id('base')).toBeTruthy();
    expect(id('shade')).toBeTruthy();
    expect(id('crop')).toBeTruthy();
    expect(id('unused')).toBeUndefined();
    expect(bodyHtml).toContain(`href="#${id('base')}"`);
    expect(bodyHtml).toContain(`#${id('shade')}`);
    expect(bodyHtml).toContain(`#${id('crop')}`);
    expect(bodyHtml).toContain('transform="translate(10 0)"');
    expect(bodyHtml).toContain('data-part="inner"');
    expect(bodyHtml).toContain('<style>.ink:where([data-svg-instance=');
    expect(bodyHtml).toContain('stroke: rgb(213 56 25);');
    expect(bodyHtml).not.toContain('data-part="outer"');
    expect(bodyHtml).not.toContain('unselected-artwork');
    expect(bodyHtml).not.toContain('data-svg-id="source"');
  });

  it('traces inherited paint references on retained SVG resource ancestors', () => {
    const loadSvg = createSvgLoader(fileURLToPath(sharedSvgFixture));
    const { bodyHtml } = renderSlideMarkdown('::svg{src="./assets/inherited-resources.svg" show="panel"}', { loadSvg });
    const id = (name: string) => bodyHtml.match(new RegExp(`id="([^"]+)"[^>]* data-svg-id="${name}"`))?.[1];
    expect(id('tile')).toBeTruthy();
    expect(id('shade')).toBeTruthy();
    expect(bodyHtml).toContain('#' + id('tile'));
    expect(bodyHtml).toContain('#' + id('shade'));
    expect(bodyHtml).not.toContain('data-svg-id="unselected-tile-art"');
  });

  it('keeps referenced patterns outside a timed SVG part’s visibility gate', () => {
    const loadSvg = createSvgLoader(fileURLToPath(sharedSvgFixture));
    const slide = renderSlideMarkdown('::svg{src="./assets/inherited-resources.svg" show="panel" until="tiles=1"}', { loadSvg });
    expect(slide.buildSteps).toBe(1);
    const group = slide.bodyHtml.match(/<g [^>]*data-part="tiles"[^>]*>/)?.[0];
    expect(group).toBeTruthy();
    expect(group).not.toContain('data-build-');
    expect(slide.bodyHtml).toMatch(/<rect [^>]*data-svg-id="unselected-tile-art"[^>]*data-build-until="1"/);
    const pattern = slide.bodyHtml.match(/<pattern [^>]*data-svg-id="tile"[^>]*>/)?.[0];
    expect(pattern).toBeTruthy();
    expect(pattern).not.toContain('data-build-');
  });

  it('applies explicit build ranges to SVG parts inside shared definitions', () => {
    const loadSvg = createSvgLoader(fileURLToPath(sharedSvgFixture));
    const slide = renderSlideMarkdown(
      '::svg{src="./assets/timed-definitions.svg" steps="detail=1" until="detail=2"}', { loadSvg }
    );
    expect(slide.buildSteps).toBe(2);
    expect(slide.bodyHtml.match(/data-presso-svg-resource-build="" data-build-step="1" data-build-until="2"/g)).toHaveLength(2);
    expect(slide.bodyHtml).toContain('<defs>');
    expect(slide.bodyHtml).not.toMatch(/<pattern [^>]*data-build-/);
  });

  it('keeps an omitted local use target as nonpainting artwork', () => {
    const loadSvg = createSvgLoader(fileURLToPath(sharedSvgFixture));
    const { bodyHtml } = renderSlideMarkdown('::svg{src="./assets/nested-resources.svg" show="copy"}', { loadSvg });
    const svg = parseFragment(bodyHtml).childNodes.find(defaultTreeAdapter.isElementNode)!;
    const wrapper = svg.childNodes.filter(defaultTreeAdapter.isElementNode).find(({ tagName }) => tagName === 'g')!;
    const children = wrapper.childNodes.filter(defaultTreeAdapter.isElementNode);
    const source = children.filter(({ tagName }) => tagName === 'defs')
      .flatMap((defs) => defs.childNodes.filter(defaultTreeAdapter.isElementNode))
      .find(({ attrs }) => attrs.some(({ name, value }) => name === 'data-svg-id' && value === 'source'));
    const use = children.find(({ tagName }) => tagName === 'use');
    expect(source).toBeDefined();
    expect(children.some(({ tagName }) => tagName === 'rect')).toBe(false);
    expect(use?.attrs.find(({ name }) => name === 'href')?.value).toBe('#' + source?.attrs.find(({ name }) => name === 'id')?.value);
    expect(bodyHtml).toContain('data-svg-id="shade"');
    expect(bodyHtml).not.toContain('unselected-artwork');
  });

  it('keeps a referenced structural group projected to its selected children', () => {
    const loadSvg = createSvgLoader(fileURLToPath(sharedSvgFixture));
    const { bodyHtml } = renderSlideMarkdown('::svg{src="./assets/nested-resources.svg" show="inner frame-copy"}', { loadSvg });
    expect(bodyHtml).toContain('data-svg-id="frame"');
    expect(bodyHtml).toContain('data-part="frame-copy"');
    expect(bodyHtml).not.toContain('unselected-artwork');
    expect(bodyHtml).not.toContain('data-svg-id="source"');
  });

  it('retains accessible names and descriptions referenced by selected SVG parts', () => {
    const loadSvg = createSvgLoader(fileURLToPath(sharedSvgFixture));
    const { bodyHtml } = renderSlideMarkdown('::svg{src="./assets/nested-resources.svg" show="inner"}', { loadSvg });
    const name = bodyHtml.match(/<title id="([^"]+)" data-svg-id="revenue-title">Revenue<\/title>/)?.[1];
    const description = bodyHtml.match(/<desc id="([^"]+)" data-svg-id="revenue-desc">Revenue for the current year\.<\/desc>/)?.[1];
    expect(name).toBeTruthy();
    expect(description).toBeTruthy();
    expect(bodyHtml).toContain(`aria-labelledby="${name}"`);
    expect(bodyHtml).toContain(`aria-describedby="${description}"`);
    expect(bodyHtml).not.toContain('unselected-artwork');
  });

  it('keeps referenced labels on unselected SVG shapes without painting those shapes', () => {
    const loadSvg = createSvgLoader(fileURLToPath(sharedSvgFixture));
    const { bodyHtml } = renderSlideMarkdown('::svg{src="./assets/transcript-resources.svg" show="stable"}', { loadSvg });
    const title = bodyHtml.match(/<title id="([^"]+)" data-svg-id="standalone-title">Queued build<\/title>/)?.[1];
    expect(title).toBeTruthy();
    expect(bodyHtml).toContain(`aria-labelledby="${title}"`);
    expect(bodyHtml).toMatch(/<defs><rect [^>]*data-svg-id="old-shape"/);
    expect(bodyHtml).not.toContain('data-svg-id="intro-art"');
  });

  it('keeps SVG references from ended parts in the Markdown transcript', () => {
    const loadSvg = createSvgLoader(fileURLToPath(sharedSvgFixture));
    const { bodyHtml, inlineSvgTranscripts } = renderSlideMarkdown(
      '::svg{src="./assets/transcript-resources.svg" show="stable" until="intro=1 standalone=1"}', { loadSvg }
    );
    expect(bodyHtml).toContain('data-svg-id="intro-art"');
    const transcript = inlineSvgTranscripts?.[0] ?? '';
    const id = (name: string) => transcript.match(new RegExp(`id="([^"]+)"[^>]* data-svg-id="${name}"`))?.[1];
    expect(id('label')).toBeTruthy();
    expect(id('detail')).toBeTruthy();
    expect(id('shade')).toBeTruthy();
    expect(id('source')).toBeTruthy();
    expect(transcript).toContain(`aria-labelledby="${id('label')}"`);
    expect(transcript).toContain(`aria-describedby="${id('detail')}"`);
    expect(transcript).toContain(`href="#${id('source')}"`);
    expect(transcript).toContain('#' + id('shade'));
    expect(transcript).toMatch(/<defs><rect [^>]*data-svg-id="source"/);
    expect(id('standalone-title')).toBeTruthy();
    expect(transcript).toContain(`aria-labelledby="${id('standalone-title')}"`);
    expect(transcript).toMatch(/<defs><rect [^>]*data-svg-id="old-shape"/);
    expect(transcript).not.toContain('data-svg-id="intro-art"');
  });

  it('reports unknown parts, known names and conflicting declarations with the slide and path', () => {
    const loadSvg = createSvgLoader(fileURLToPath(sharedSvgFixture));
    const options = { slideId: 'shared-drawing', loadSvg };
    expect(() => renderSlideMarkdown('::svg{src="./assets/loop.svg" steps="missing=1"}', options)).toThrow(
      /^Cannot inline SVG "\.\/assets\/loop\.svg" on slide "shared-drawing"\. Unknown SVG part "missing"\. Available parts: cluster, review, gate, wrapper, child\.$/
    );
    expect(() => renderSlideMarkdown('::svg{src="./assets/loop.svg" show="gate" steps="gate=2"}', options))
      .toThrow(/Part "gate" appears in both show and steps/);
    expect(() => renderSlideMarkdown('::svg{src="./assets/loop.svg" until="gate=1.5"}', options))
      .toThrow(/Invalid until entry "gate=1.5"/);
    const whole = renderSlideMarkdown('::svg{src="./assets/loop.svg"}', options);
    expect(whole.buildSteps).toBe(4);
    expect(whole.bodyHtml).toContain('class="cluster-border"');
  });

  it('reads the canonical SVG only once per loader and gives each use an independent tree', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'presso-shared-svg-'));
    const source = path.join(root, 'loop.svg');
    try {
      writeFileSync(source, '<svg viewBox="0 0 90 40"><rect data-part="draft" width="30" height="20"/><text data-part="review">Original</text></svg>');
      const loadSvg = createSvgLoader(root);
      const draft = renderSlideMarkdown('::svg{src="./loop.svg" show="draft"}', { loadSvg });
      expect(draft.bodyHtml).not.toContain('data-part="review"');
      writeFileSync(source, '<svg viewBox="0 0 90 40"><text data-part="review">Updated</text></svg>');
      const review = renderSlideMarkdown('::svg{src="loop.svg" steps="review=1"}', { loadSvg });
      expect(review.bodyHtml).toContain('>Original</text>');
      expect(review.buildSteps).toBe(1);
      const fresh = renderSlideMarkdown('::svg{src="loop.svg" show="review"}', { loadSvg: createSvgLoader(root) });
      expect(fresh.bodyHtml).toContain('>Updated</text>');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('extracts notes from slide body', () => {
    const rendered = renderSlideMarkdown('# Slide\n\n:::notes\n**Private** notes\n:::');
    expect(rendered.bodyHtml).toContain('<h1>Slide</h1>');
    expect(rendered.bodyHtml).not.toContain('Private');
    expect(rendered.notesHtml).toContain('<strong>Private</strong>');
  });

  it('renders iframe directives and preserves raw html', () => {
    const rendered = renderSlideMarkdown('::iframe{src="https://example.com" title="Demo"}\n\n<div class="raw">ok</div>');
    expect(rendered.bodyHtml).toContain('class=\"presso-iframe\"');
    expect(rendered.bodyHtml).toContain('<div class=\"raw\">ok</div>');
  });

  it('appends custom classes to inline directive roots', () => {
    const rendered = renderSlideMarkdown(`::iframe{src="https://example.com" title="Demo" class="live-demo wide"}
::qr{value="https://example.com" label="Example" class="qr-hook compact"}
::video{src="./assets/demo.mp4" class="video-hook"}
::chart{type="bar" mount="sales" data="[]" class="chart-hook"}
::unknown{class="unknown-hook"}`);

    expect(rendered.bodyHtml).toContain('<iframe class="presso-iframe live-demo wide"');
    expect(rendered.bodyHtml).toContain('<div class="presso-qr qr-hook compact"');
    expect(rendered.bodyHtml).toContain('<video class="presso-video video-hook"');
    expect(rendered.bodyHtml).toContain('<div class="presso-chart chart-hook"');
    expect(rendered.bodyHtml).toContain('<div class="unknown-hook" data-directive="unknown"></div>');
  });

  it('escapes custom directive classes before rendering html', () => {
    const rendered = renderSlideMarkdown('::iframe{src="https://example.com" class="safe<tag>"}');

    expect(rendered.bodyHtml).toContain('class="presso-iframe safe&lt;tag&gt;"');
  });

  it('renders soft line breaks as slide line breaks', () => {
    const rendered = renderSlideMarkdown('First line\nSecond line');
    expect(rendered.bodyHtml).toContain('First line<br>Second line');
  });

  it('renders soft line breaks in notes as paragraph whitespace', () => {
    const rendered = renderSlideMarkdown(`# Slide

:::notes
First note line
continues as one paragraph.

Second paragraph
also continues.
:::`);

    expect(rendered.notesHtml).toContain('<p>First note line\ncontinues as one paragraph.</p>');
    expect(rendered.notesHtml).toContain('<p>Second paragraph\nalso continues.</p>');
    expect(rendered.notesHtml).not.toContain('<br>');
  });

  it('allows render callers to opt out of soft line break tags', () => {
    const html = renderMarkdown('First line\nSecond line', { breaks: false });

    expect(html).toContain('<p>First line\nSecond line</p>');
    expect(html).not.toContain('<br>');
  });

  it('renders nested column directives as semantic column sections', () => {
    const rendered = renderSlideMarkdown(`:::columns
:::column
![Diagram](./assets/diagram.svg)

Left **body**
:::

:::column
- One
- Two
:::
:::`);

    expect(rendered.bodyHtml).toContain('<div class="presso-columns" data-directive="columns">');
    expect(rendered.bodyHtml).toContain('<section class="presso-column" data-directive="column">');
    expect(rendered.bodyHtml).toContain('<strong>body</strong>');
    expect(rendered.bodyHtml).toContain('<li>Two</li>');
  });

  it('appends custom classes to container directive roots', () => {
    const rendered = renderSlideMarkdown(`:::columns{class="dense-grid"}
:::column{class="primary"}
Left
:::

:::column{class="secondary"}
Right
:::
:::

:::logos{class="partner-strip"}
![Logo](./assets/logo.svg)
:::

:::quote-image{class="pull-quote"}
> Quote
:::
`);

    expect(rendered.bodyHtml).toContain('<div class="presso-columns dense-grid" data-directive="columns">');
    expect(rendered.bodyHtml).toContain('<section class="presso-column primary" data-directive="column">');
    expect(rendered.bodyHtml).toContain('<section class="presso-column secondary" data-directive="column">');
    expect(rendered.bodyHtml).toContain('<div class="presso-logos partner-strip" data-directive="logos">');
    expect(rendered.bodyHtml).toContain('<div class="presso-quote-image pull-quote" data-directive="quote-image">');
  });

  it('keeps legacy simple column wrappers working', () => {
    const rendered = renderSlideMarkdown(`:::columns
![Diagram](./assets/diagram.svg)

> Quote
:::`);

    expect(rendered.bodyHtml).toContain('<div class="presso-columns" data-directive="columns">');
    expect(rendered.bodyHtml).toContain('<blockquote>');
    expect(rendered.bodyHtml).not.toContain('class="presso-column"');
  });

  it('counts fragment list items as build steps', () => {
    const rendered = renderSlideMarkdown(`## Build

:::fragment
- First
- Second
- Third
:::
`);

    expect(rendered.buildSteps).toBe(3);
    expect(rendered.bodyHtml).toContain('<h2>Build</h2>');
    expect(rendered.bodyHtml).toContain('<li data-build-item data-build-step="1">First</li>');
    expect(rendered.bodyHtml).toContain('<li data-build-item data-build-step="2">Second</li>');
    expect(rendered.bodyHtml).toContain('<li data-build-item data-build-step="3">Third</li>');
  });

  it('uses the larger count from fragments and hand-written steps', () => {
    const authored = `<div data-build-item data-build-step="1">One</div>
<div data-build-step='2' data-build-item>Two</div>
<div DATA-BUILD-ITEM data-build-step=3 title="A > B">Three</div>`;
    expect(renderSlideMarkdown(authored).buildSteps).toBe(3);
    expect(renderSlideMarkdown(`${authored}

:::fragment
- First
- Second
- Third
:::

<div data-build-item data-build-step="4">Four</div>`).buildSteps).toBe(4);
  });

  it('counts valid range ends in the slide body', () => {
    const rendered = renderSlideMarkdown(`<svg viewBox="0 0 20 20">
<rect data-build-item data-build-step="2" data-build-until="3" width="20" height="20"/>
</svg>

<p data-build-until="4">Unmarked</p>
<p data-build-item data-build-until="5.5">Fractional</p>

:::notes
<p data-build-item data-build-until="6">Notes</p>
:::`);

    expect(rendered.buildSteps).toBe(3);
  });

  it('applies a fragment range end to every item it creates', () => {
    const rendered = renderSlideMarkdown(`:::fragment{until="4"}
- First
- Second

Third paragraph
:::`);

    expect(rendered.buildSteps).toBe(4);
    expect(rendered.bodyHtml).toContain('<li data-build-item data-build-step="1" data-build-until="4">First</li>');
    expect(rendered.bodyHtml).toContain('<li data-build-item data-build-step="2" data-build-until="4">Second</li>');
    expect(rendered.bodyHtml).toContain('<p data-build-item data-build-step="3" data-build-until="4">Third paragraph</p>');
  });

  it('uses one build step for a staggered list and spreads it across top-level items', () => {
    const rendered = renderSlideMarkdown(`:::fragment{as="group" stagger="1.5s"}
- Why the system exists
  - A nested point
- What is already decided
- What must stay consistent
:::

:::fragment
Next step.
:::`);

    expect(rendered.buildSteps).toBe(2);
    expect(rendered.bodyHtml).toContain('data-build-item data-build-step="1" data-build-group');
    expect(rendered.bodyHtml).toContain('<li style="--presso-build-delay: 0s" data-build-group-child="">Why the system exists');
    expect(rendered.bodyHtml).toContain('<li>A nested point</li>');
    expect(rendered.bodyHtml).toContain('<li style="--presso-build-delay: 1.5s" data-build-group-child="">What is already decided</li>');
    expect(rendered.bodyHtml).toContain('<li style="--presso-build-delay: 3s" data-build-group-child="">What must stay consistent</li>');
    expect(rendered.bodyHtml).toContain('<p data-build-item data-build-step="2">Next step.</p>');
  });

  it('keeps fragment delays separate from step counting and range ends', () => {
    const rendered = renderSlideMarkdown(`:::fragment{delay="1.3s" until="3"}
First.

- Second.
:::

:::fragment{as="group" delay="400ms"}
Last.
:::`);

    expect(rendered.buildSteps).toBe(3);
    expect(rendered.bodyHtml).toContain('<p data-build-item data-build-step="1" data-build-until="3" data-build-delay="1.3s">First.</p>');
    expect(rendered.bodyHtml).toContain('<li data-build-item data-build-step="2" data-build-until="3" data-build-delay="1.3s">Second.</li>');
    expect(rendered.bodyHtml).toContain('data-build-step="3" data-build-delay="400ms" data-build-group');
    expect(rendered.bodyHtml).toContain('<p style="--presso-build-order: 0" data-build-group-child="">Last.</p>');
  });

  it('uses the group boundary for hand-written build items inside it', () => {
    const rendered = renderSlideMarkdown(`:::fragment{as="group"}
<div class="diagram"><p data-build-item data-build-step="3" data-build-until="5">Included</p></div>
:::`);

    expect(rendered.buildSteps).toBe(1);
    expect(rendered.bodyHtml).toContain('<p>Included</p>');
    expect(rendered.bodyHtml.match(/data-build-item/g)).toHaveLength(1);
  });

  it('preserves a fenced example of invalid fragment syntax', () => {
    const rendered = renderSlideMarkdown(`# Example

:::columns
:::column
\`\`\`markdown
:::fragment{stagger="1s"}
This example is invalid.
:::
\`\`\`
:::
:::

:::fragment{as="group"}
Actual step.
:::`);

    expect(rendered.buildSteps).toBe(1);
    expect(rendered.bodyHtml).toContain(':::fragment{stagger=&quot;1s&quot;}');
    expect(rendered.bodyHtml).toContain('<div class="presso-columns"');
  });

  it.each([
    [':::fragment{stagger="1s"}\nInvalid\n:::', /stagger requires as="group" on slide "agenda"/],
    [':::fragment{as="group" stagger="2"}\nInvalid\n:::', /stagger "2" on slide "agenda"/],
    [':::fragment{delay="-2s"}\nInvalid\n:::', /delay "-2s" on slide "agenda"/],
    ['<p data-build-item data-build-step="1" data-build-delay="4px">Invalid</p>', /data-build-delay "4px" on slide "agenda"/]
  ])('names the slide when a build time is invalid (%#)', (markdown, message) => {
    expect(() => renderSlideMarkdown(markdown, { slideId: 'agenda' })).toThrow(message);
  });

  it.each([
    ['columns', '<p data-build-item data-build-step="3">Column group</p>'],
    ['column', '<p data-build-item data-build-step="3">First column</p>'],
    ['column', '<svg viewBox="0 0 1 1"><rect data-build-item data-build-step="3" width="1" height="1"/></svg>']
  ])('counts the hand-written step inside %s (%#)', (container, markup) => {
    expect(renderSlideMarkdown(`:::columns
${container === 'columns' ? markup : ''}

:::column
${container === 'column' ? markup : 'Text'}
:::
:::`).buildSteps).toBe(3);
  });

  it('ignores invalid steps and attribute text outside elements', () => {
    expect(renderSlideMarkdown(`<div data-build-item>Missing</div>
<div data-build-item data-build-step="-2">Negative</div>
<div data-build-item data-build-step="3.5">Fractional</div>
<div data-build-item data-build-step="9007199254740992">Unsafe integer</div>
<div data-build-item data-build-step="four">Text</div>
<div data-build-item-class data-build-step="14">Unmarked</div>
<div title='data-build-item data-build-step="15"'>Attribute</div>
<!-- <div data-build-item data-build-step="16"></div> -->

\`\`\`html
<div data-build-item data-build-step="17">Example</div>
\`\`\`
`).buildSteps).toBe(0);
  });

  it('appends custom classes to fragment directive roots', () => {
    const rendered = renderSlideMarkdown(`:::fragment{class="staged-list"}
- First
- Second
:::
`);

    expect(rendered.buildSteps).toBe(2);
    expect(rendered.bodyHtml).toContain('<div class="presso-fragment staged-list" data-directive="fragment">');
    expect(rendered.bodyHtml).toContain('<li data-build-item data-build-step="1">First</li>');
  });

  it('counts non-list fragment blocks as build steps', () => {
    const rendered = renderSlideMarkdown(`## Build

:::fragment
First paragraph.

> Second block.
:::
`);

    expect(rendered.buildSteps).toBe(2);
    expect(rendered.bodyHtml).toContain('<p data-build-item data-build-step="1">First paragraph.</p>');
    expect(rendered.bodyHtml).toContain('<blockquote data-build-item data-build-step="2">');
  });

  it('counts headings and list items inside one fragment in order', () => {
    const rendered = renderSlideMarkdown(`:::fragment
### Column one

- First
- Second
:::
`);

    expect(rendered.buildSteps).toBe(3);
    expect(rendered.bodyHtml).toContain('<h3 data-build-item data-build-step="1">Column one</h3>');
    expect(rendered.bodyHtml).toContain('<li data-build-item data-build-step="2">First</li>');
    expect(rendered.bodyHtml).toContain('<li data-build-item data-build-step="3">Second</li>');
  });

  it('supports nested fragments inside columns', () => {
    const rendered = renderSlideMarkdown(`:::columns
:::column
:::fragment
### First column

- One
- Two
:::
:::

:::column
:::fragment
### Second column

- Three
- Four
:::
:::
:::
`);

    expect(rendered.buildSteps).toBe(6);
    expect(rendered.bodyHtml).toContain('<div class="presso-columns" data-directive="columns">');
    expect(rendered.bodyHtml).toContain('<section class="presso-column" data-directive="column">');
    expect(rendered.bodyHtml).toContain('<h3 data-build-item data-build-step="1">First column</h3>');
    expect(rendered.bodyHtml).toContain('<li data-build-item data-build-step="3">Two</li>');
    expect(rendered.bodyHtml).toContain('<h3 data-build-item data-build-step="4">Second column</h3>');
    expect(rendered.bodyHtml).toContain('<li data-build-item data-build-step="6">Four</li>');
  });

  it('can build whole column blocks one column at a time', () => {
    const rendered = renderSlideMarkdown(`:::columns
:::fragment
:::column
### First column

- One
- Two
:::
:::

:::fragment
:::column
### Second column

- Three
- Four
:::
:::
:::
`);

    expect(rendered.buildSteps).toBe(2);
    expect(rendered.bodyHtml).toContain('<section data-build-item data-build-step="1" class="presso-column" data-directive="column">');
    expect(rendered.bodyHtml).toContain('<section data-build-item data-build-step="2" class="presso-column" data-directive="column">');
  });

  it('leaves malformed container directives as authored markdown', () => {
    const rendered = renderSlideMarkdown(`:::columns
:::column
Unclosed column`);

    expect(rendered.bodyMarkdown).toContain(':::columns');
    expect(rendered.bodyHtml).toContain(':::columns');
    expect(rendered.buildSteps).toBe(0);
  });

  it('strips nested container directive wrappers for transcript output', () => {
    expect(stripContainerDirectives(`:::columns{class="dense-grid"}
:::column{class="primary"}
Left
:::

:::column{class="secondary"}
Right
:::
:::`)).toBe('Left\n\nRight');
  });
});
