import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { compileDeck, previewTimingTargets, writeTimingTargets } from '@ajfisher/presso-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clampStateBuildStep, clampStateIndex, controlUrlsFromTailscaleServeStatus, startDevServer, type DevServer } from './server.js';

const tmpRoots: string[] = [];
const servers: DevServer[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await Promise.all(tmpRoots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe('dev server state', () => {
  it('clamps requested slide indexes to the deck bounds', () => {
    expect(clampStateIndex(2, 5)).toBe(2);
    expect(clampStateIndex(20, 5)).toBe(4);
    expect(clampStateIndex(-4, 5)).toBe(0);
    expect(clampStateIndex('3', 5)).toBe(3);
    expect(clampStateIndex('nope', 5, 2)).toBe(2);
  });

  it('clamps requested build steps to the slide bounds', () => {
    expect(clampStateBuildStep(2, 5)).toBe(2);
    expect(clampStateBuildStep(20, 5)).toBe(5);
    expect(clampStateBuildStep(-4, 5)).toBe(0);
    expect(clampStateBuildStep('3', 5)).toBe(3);
    expect(clampStateBuildStep('nope', 5)).toBe(0);
  });

  it('renders and broadcasts hand-written build steps in dev', async () => {
    const root = await createFolderDeck();
    await fs.appendFile(path.join(root, 'slides/001-intro.md'), `
<div data-build-item data-build-step="1">One</div>
<div data-build-item data-build-step="2">Two</div>
<div data-build-item data-build-step="3">Three</div>
`);
    const server = await startTestServer(root);
    const page = await fetch(server.origin);
    expect(await page.text()).toContain('data-build-steps="3"');

    const events = await fetch(`${server.origin}/events`, { signal: AbortSignal.timeout(3_000) });
    const reader = events.body!.pipeThrough(new TextDecoderStream()).getReader();
    try {
      expect(await postJson(server, '/state', { index: 0, buildStep: 2 })).toMatchObject({ index: 0, buildStep: 2 });
      let received = '';
      while (received.split('\n\n').length < 3) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value;
      }
      const update = received.split('\n\n')[1];
      expect(update).toContain('event: state');
      expect(JSON.parse(update.split('data: ')[1])).toMatchObject({ index: 0, buildStep: 2 });
    } finally {
      await reader.cancel();
    }
  });

  it('finds tailnet HTTPS controller URLs for the active dev server port', () => {
    const status = JSON.stringify({
      Foreground: {
        '233fb11d226b5e5c': {
          Web: {
            'minerva.taile5f2ff.ts.net:443': {
              Handlers: {
                '/': {
                  Proxy: 'http://127.0.0.1:3030'
                }
              }
            },
            'other.taile5f2ff.ts.net:443': {
              Handlers: {
                '/talk': {
                  Proxy: 'http://127.0.0.1:4040'
                }
              }
            }
          }
        }
      }
    });

    expect(controlUrlsFromTailscaleServeStatus(status, 3030)).toEqual([
      'https://minerva.taile5f2ff.ts.net/control'
    ]);
  });

  it('preserves a Tailscale Serve path prefix when building controller URLs', () => {
    const status = JSON.stringify({
      ServeConfig: {
        Web: {
          'minerva.taile5f2ff.ts.net:443': {
            Handlers: {
              '/presso': {
                Proxy: 'http://localhost:3030'
              }
            }
          }
        }
      }
    });

    expect(controlUrlsFromTailscaleServeStatus(status, 3030)).toEqual([
      'https://minerva.taile5f2ff.ts.net/presso/control'
    ]);
  });
});

describe('dev server static files', () => {
  it('serves public HTML demos as documents with directory index fallback', async () => {
    const root = await createFolderDeck();
    await fs.mkdir(path.join(root, 'public/demos/widget'), { recursive: true });
    await fs.writeFile(path.join(root, 'public/demos/widget/index.html'), '<!doctype html><h1>Widget demo</h1>\n');
    await fs.writeFile(path.join(root, 'public/demos/widget/frame.htm'), '<!doctype html><h1>Widget frame</h1>\n');
    const server = await startTestServer(root);

    const direct = await fetch(`${server.origin}/demos/widget/index.html`);
    expect(direct.status).toBe(200);
    expect(direct.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await direct.text()).toContain('Widget demo');

    const directory = await fetch(`${server.origin}/demos/widget/`);
    expect(directory.status).toBe(200);
    expect(directory.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await directory.text()).toContain('Widget demo');

    const extensionlessDirectory = await fetch(`${server.origin}/demos/widget`);
    expect(extensionlessDirectory.status).toBe(200);
    expect(extensionlessDirectory.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await extensionlessDirectory.text()).toContain('Widget demo');

    const htm = await fetch(`${server.origin}/demos/widget/frame.htm`);
    expect(htm.status).toBe(200);
    expect(htm.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await htm.text()).toContain('Widget frame');

    const traversal = await fetch(`${server.origin}/%2e%2e%2fpresso.config.mjs`);
    expect(traversal.status).toBe(404);
  });
});

describe('dev server slide editing', () => {
  it('reads and writes editable folder slide source', async () => {
    const root = await createFolderDeck();
    const server = await startTestServer(root);

    const source = await getJson(server, '/edit/slide?index=0');
    expect(source).toMatchObject({
      id: 'intro',
      sourcePath: 'slides/001-intro.md',
      bodyMarkdown: '# Intro',
      notesMarkdown: 'Opening notes.'
    });
    expect(source.metadataYaml).toContain('custom: keep-me');

    const saved = await putJson(server, '/edit/slide?index=0', {
      metadataYaml: `${source.metadataYaml}\nnewField: retained`,
      bodyMarkdown: '## Updated from server',
      notesMarkdown: 'Updated notes.'
    });
    expect(saved).toMatchObject({
      bodyMarkdown: '## Updated from server',
      notesMarkdown: 'Updated notes.'
    });

    const file = await fs.readFile(path.join(root, 'slides/001-intro.md'), 'utf8');
    expect(file).toContain('newField: retained');
    expect(file).toContain('## Updated from server');
    expect(file).toContain('Updated notes.');
  });

  it('returns actionable JSON errors for invalid edit requests', async () => {
    const root = await createFolderDeck();
    const server = await startTestServer(root);

    const invalidIndex = await fetch(`${server.origin}/edit/slide?index=nope`);
    expect(invalidIndex.status).toBe(400);
    expect(await invalidIndex.json()).toMatchObject({ error: expect.stringContaining('valid non-negative slide index') });

    const invalidPayload = await fetch(`${server.origin}/edit/slide?index=0`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ bodyMarkdown: '# Missing fields' })
    });
    expect(invalidPayload.status).toBe(400);
    expect(await invalidPayload.json()).toMatchObject({ error: expect.stringContaining('metadataYaml') });
  });

  it('reads and writes editable single-file slide source', async () => {
    const root = await createSingleFileDeck();
    const server = await startTestServer(root);

    const source = await getJson(server, '/edit/slide?index=1');
    expect(source).toMatchObject({
      id: 'two',
      sourcePath: 'slides.md',
      bodyMarkdown: '## Two',
      notesMarkdown: 'Two notes.'
    });

    const saved = await putJson(server, '/edit/slide?index=1', {
      metadataYaml: `${source.metadataYaml}\nnewField: retained`,
      bodyMarkdown: '## Updated two',
      notesMarkdown: 'Updated two notes.'
    });
    expect(saved).toMatchObject({
      bodyMarkdown: '## Updated two',
      notesMarkdown: 'Updated two notes.'
    });

    const file = await fs.readFile(path.join(root, 'slides.md'), 'utf8');
    expect(file).toContain('# One');
    expect(file).toContain('newField: retained');
    expect(file).toContain('## Updated two');
    expect(file).toContain('Updated two notes.');
  });

  it('creates folder slides through the dev edit endpoint', async () => {
    const root = await createFolderDeck();
    const server = await startTestServer(root);

    const created = await postJson(server, '/edit/slides', { afterIndex: 0 });

    expect(created).toMatchObject({
      index: 1,
      id: 'untitled-002',
      sourcePath: 'slides/002-untitled.md',
      bodyMarkdown: '## Untitled',
      notesMarkdown: 'Add speaker notes here.'
    });
    expect(created.metadataYaml).toContain('layout: statement');
    expect(await fs.readFile(path.join(root, 'slides/002-untitled.md'), 'utf8')).toContain('id: untitled-002');
    expect(await getJson(server, '/state')).toMatchObject({ index: 1 });
  });

  it('returns actionable JSON errors for invalid create requests', async () => {
    const root = await createFolderDeck();
    const server = await startTestServer(root);

    const invalidPayload = await fetch(`${server.origin}/edit/slides`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ afterIndex: 'nope' })
    });
    expect(invalidPayload.status).toBe(400);
    expect(await invalidPayload.json()).toMatchObject({ error: expect.stringContaining('afterIndex') });

    const invalidIndex = await fetch(`${server.origin}/edit/slides`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ afterIndex: 99 })
    });
    expect(invalidIndex.status).toBe(400);
    expect(await invalidIndex.json()).toMatchObject({ error: expect.stringContaining('Slide index 99 does not exist') });
  });

  it('creates single-file slides through the dev edit endpoint', async () => {
    const root = await createSingleFileDeck();
    const server = await startTestServer(root);

    const created = await postJson(server, '/edit/slides', { afterIndex: 0 });

    expect(created).toMatchObject({
      index: 1,
      id: 'untitled-003',
      sourcePath: 'slides.md',
      bodyMarkdown: '## Untitled',
      notesMarkdown: 'Add speaker notes here.'
    });
    expect(created.metadataYaml).toContain('layout: statement');
    const file = await fs.readFile(path.join(root, 'slides.md'), 'utf8');
    expect(file).toContain('id: untitled-003');
    expect(file.indexOf('id: one')).toBeLessThan(file.indexOf('id: untitled-003'));
    expect(file.indexOf('id: untitled-003')).toBeLessThan(file.indexOf('id: two'));
    expect(await getJson(server, '/state')).toMatchObject({ index: 1 });
  });
});

describe('rehearsal timing targets', () => {
  it('previews conflicts and weighted interpolation before changing folder source', async () => {
    const root = await createFolderDeck();
    const intro = path.join(root, 'slides/001-intro.md');
    const middle = path.join(root, 'slides/002-middle.md');
    const closing = path.join(root, 'slides/003-closing.md');
    const introSource = (await fs.readFile(intro, 'utf8')).replace('custom: keep-me', 'custom: keep-me\ntime: "0:30" # finish by here');
    const middleSource = '# Keep this interpolated\n';
    const closingSource = '---\ntime: "3:00"\n---\n# Closing\n';
    await Promise.all([
      fs.writeFile(intro, introSource),
      fs.writeFile(middle, middleSource),
      fs.writeFile(closing, closingSource)
    ]);

    const server = await startTestServer(root);
    const presenter = await (await fetch(server.origin + '/presenter')).text();
    const deckId = JSON.parse(/id="presso-runtime-config">([^<]*)<\/script>/.exec(presenter)![1]!).rehearsalDeckId;
    const payload = { deckId, slideIds: ['intro', 'middle', 'closing'], targets: [{ id: 'intro', seconds: 60 }] };
    const endpoint = server.origin + '/rehearsal/timing';
    const send = (method: string, body: object, origin = server.origin) => fetch(endpoint, {
      method,
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });

    expect((await send('POST', payload, 'http://other.local')).status).toBe(403);
    const preview = await (await send('POST', payload)).json();
    expect(preview.rows[1]).toMatchObject({ authored: null, current: 105, proposed: 120, change: null });

    const descending = { ...payload, targets: [{ id: 'intro', seconds: 240 }] };
    const conflictResponse = await send('POST', descending);
    expect(conflictResponse.status).toBe(200);
    const conflict = await conflictResponse.json();
    expect(conflict.conflict).toContain('earlier than');
    expect(conflict.rows[0]).toMatchObject({ proposed: 240, change: '4:00' });
    expect(conflict.rows[1]).toMatchObject({ proposed: null });
    expect((await send('PUT', { ...descending, revision: conflict.revision })).status).toBe(400);

    const notedMiddle = middleSource + `\n:::notes\n${Array(22).fill('word').join(' ')}\n:::\n`;
    await fs.writeFile(middle, notedMiddle);
    const weighted = await (await send('POST', payload)).json();
    expect(weighted.rows[1]).toMatchObject({ current: 143, proposed: 150 });
    expect((await send('PUT', { ...payload, revision: preview.revision })).status).toBe(409);
    expect(await fs.readFile(intro, 'utf8')).toBe(introSource);

    const changedClosing = closingSource.replace('3:00', '3:30');
    await fs.writeFile(closing, changedClosing);
    expect((await send('PUT', { ...payload, revision: weighted.revision })).status).toBe(409);
    expect(await fs.readFile(intro, 'utf8')).toBe(introSource);

    const refreshed = await (await send('POST', payload)).json();
    expect(await (await send('PUT', { ...payload, revision: refreshed.revision })).json()).toEqual({ applied: ['intro'] });
    expect(await fs.readFile(intro, 'utf8')).toBe(introSource.replace('0:30', '1:00'));
    expect(await fs.readFile(middle, 'utf8')).toBe(notedMiddle);
    expect(await fs.readFile(closing, 'utf8')).toBe(changedClosing);
  });

  it.each([
    { direction: 'later', original: ['1:00', '2:00'], proposed: [180, 240], saved: 'closing', pending: 'intro' },
    { direction: 'earlier', original: ['3:00', '4:00'], proposed: [60, 120], saved: 'intro', pending: 'closing' }
  ])('can retry a partial folder write when targets move $direction', async ({ original, proposed, saved, pending }) => {
    const root = await createFolderDeck();
    const slideIds = ['intro', 'closing'];
    await Promise.all([
      fs.writeFile(path.join(root, 'slides/001-intro.md'), `---\ntime: "${original[0]}"\n---\n# Intro\n`),
      fs.writeFile(path.join(root, 'slides/002-closing.md'), `---\ntime: "${original[1]}"\n---\n# Closing\n`)
    ]);
    const targets = new Map(slideIds.map((id, index) => [id, proposed[index]!]));
    const deck = await compileDeck(root);
    const plan = previewTimingTargets(deck, slideIds, targets);
    const rename = fs.rename.bind(fs);
    const save = vi.spyOn(fs, 'rename').mockImplementationOnce(rename).mockRejectedValueOnce(new Error('The second save failed.'));
    try {
      expect(await writeTimingTargets(deck, plan.changes)).toEqual({ applied: [saved], error: 'The second save failed.' });
    } finally {
      save.mockRestore();
    }
    const partial = await compileDeck(root);
    expect(partial.slides.map((slide) => slide.targetTimeSeconds)).toEqual([60, 240]);

    const refreshed = previewTimingTargets(partial, slideIds, targets);
    expect(await writeTimingTargets(partial, refreshed.changes)).toEqual({ applied: [pending] });
    expect((await compileDeck(root)).slides.map((slide) => slide.targetTimeSeconds)).toEqual(proposed);
  });
});

async function startTestServer(root: string): Promise<DevServer> {
  const server = await startDevServer(root, await getFreePort());
  servers.push(server);
  return server;
}

async function getJson(server: DevServer, route: string): Promise<Record<string, string>> {
  const response = await fetch(`${server.origin}${route}`);
  expect(response.ok).toBe(true);
  return await response.json() as Record<string, string>;
}

async function putJson(server: DevServer, route: string, body: unknown): Promise<Record<string, string>> {
  const response = await fetch(`${server.origin}${route}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  expect(response.ok).toBe(true);
  return await response.json() as Record<string, string>;
}

async function postJson(server: DevServer, route: string, body: unknown): Promise<Record<string, string>> {
  const response = await fetch(`${server.origin}${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  expect(response.ok).toBe(true);
  return await response.json() as Record<string, string>;
}

async function createFolderDeck(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-server-edit-'));
  tmpRoots.push(root);
  await fs.mkdir(path.join(root, 'slides'), { recursive: true });
  await fs.writeFile(path.join(root, 'presso.config.mjs'), 'export default { source: { type: "folder", path: "./slides" } };\n');
  await fs.writeFile(path.join(root, 'slides/001-intro.md'), `---
id: intro
layout: title
custom: keep-me
---

# Intro

:::notes
Opening notes.
:::
`);
  return root;
}

async function createSingleFileDeck(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'presso-server-edit-file-'));
  tmpRoots.push(root);
  await fs.writeFile(path.join(root, 'presso.config.mjs'), 'export default { source: { type: "file", path: "./slides.md" } };\n');
  await fs.writeFile(path.join(root, 'slides.md'), `::slide
---
id: one
layout: title
---
# One

::slide
---
id: two
layout: statement
---
## Two

:::notes
Two notes.
:::
`);
  return root;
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
  if (!address || typeof address === 'string') throw new Error('No free TCP port was assigned.');
  const port = address.port;
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}
