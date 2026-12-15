# Presso

Markdown-native web presentation framework for talks, workshops, speaker notes, static publishing, and PDF export.

## Quick Start

Create a new deck with npm:

```bash
npm create presso@latest my-talk
cd my-talk
npm install
npm run dev
```

Presso creates a normal folder of Markdown slides, CSS theme files, and deck-local assets. The same source can be presented in the browser, opened in speaker view, exported as a static site, turned into PDFs, and converted into transcript Markdown.

| Deck | Presenter |
| --- | --- |
| ![Presso deck screenshot](docs/media/presso-deck.png) | ![Presso presenter screenshot](docs/media/presso-presenter.png) |

## Feature Tour

- Markdown-first authoring with folder decks or single-file decks.
- Speaker view with notes, current and next slide previews, timer, pacing, and teleprompter controls.
- Slide builds with `:::fragment` blocks for click-through bullet or block reveals.
- Phone-friendly `/control` route with optional keep-awake support.
- Public notes and transcript routes for companion publishing.
- Static builds with isolated runtime assets under `_presso/`.
- PDF export for slides, notes, speaker pages, and handouts.
- Local edit/writeback for folder-deck slides and single-file deck sections.
- Reveal.js migration helper for bootstrapping older talks.

## Packages

| Package | Purpose |
| --- | --- |
| [`create-presso`](packages/create-presso/README.md) | `npm create presso` entry point. |
| [`@ajfisher/presso-create`](packages/create/README.md) | Shared starter deck scaffolder. |
| [`@ajfisher/presso-server`](packages/server/README.md) | Main `presso` CLI, dev server, controller sync, editing, and command orchestration. |
| [`@ajfisher/presso-core`](packages/core/README.md) | Config loading, Markdown parsing, deck model, timing, and edit/writeback primitives. |
| [`@ajfisher/presso-runtime`](packages/runtime/README.md) | Browser rendering, route templates, runtime assets, and transcript rendering helpers. |
| [`@ajfisher/presso-export`](packages/export/README.md) | Static HTML, metadata, transcript, and Playwright-backed PDF export helpers. |

## Docs

- [Authoring format](docs/authoring-format.md)
- [CSS-first theme authoring](docs/theme-authoring.md)
- [Backgrounds and Reveal migration](docs/backgrounds-and-reveal-migration.md)
- [Product shape](docs/product-shape.md)
- [Release process](docs/release-process.md)

## Repository Development

```bash
make install
make check
make dev
```

The example deck lives in `examples/basic`.

Use `make dev DECK=path/to/deck PORT=3031` to run a different local deck. Raw CLI access is available with `make presso ARGS="build examples/basic"` until the package is installed globally or from a generated deck.

Inside this repo, `make create NAME=my-talk` creates the same numbered starter deck with local package links.

## Runtime Shortcuts

- `Space`, `ArrowRight`, `PageDown`: next slide
- `ArrowLeft`, `PageUp`: previous slide
- `Home`: first slide
- `End`: last slide
- `f`: toggle fullscreen
- `p`: open speaker view
- `n`: toggle notes when public notes are enabled
- `?`: show or hide shortcuts

`Next` and `Back` also step through slide builds before changing slides. Use a
`:::fragment` block around content that should reveal during presentation:

```markdown
## Heading stays visible

:::fragment
- First point
- Second point
- Third point
:::
```

Lists reveal one direct item at a time. Other fragment content reveals one
top-level block at a time. Print, PDF, notes, and transcript outputs render the
fully built slide.

The speaker view at `/presenter` makes speaker notes the main surface, with compact current and next slide previews, elapsed time, target timing, session-persistent notes font controls, teleprompter controls, and a phone-controller QR code for opening `/control` from another device on the same network.

Open `/presenter` on localhost in desktop Chrome and select **Start timing** to measure a rehearsal. Advance from the presenter, projected deck, or phone controller, then select **Stop timing** to record when you finished the final slide. **Rehearsals** shows when you started and finished each visit, including slides you returned to. The history is saved in your browser profile. Reopen the same localhost address and port to find it later.

In a saved rehearsal, **Use rehearsal timings** proposes the measured finish times. **Fit to a talk length** scales the same run to your slot. Review the current and proposed targets, choose which slides to update, then select **Apply timing targets**. Each selected slide gets its own elapsed finish target in the source Markdown.

Select **Record talk** to capture one microphone along with the slide changes. Check the input level before selecting **Start recording**. After **Stop recording**, open **Rehearsals** to play or download the WAV. Audio is saved in your browser as you talk. An interrupted recording can still contain the audio saved up to that point. **Delete recording** clears the audio and its spoken transcript and keeps the slide visits.

In a recording, choose **Transcribe in English** to process it locally. **Prepare transcription** in the microphone dialog downloads the model in advance so you can work offline. Closing Chrome preserves completed sections. Reopen Presso at the same address to resume processing. **Download transcript** saves Markdown in delivery order. When speech spans a slide change, each word goes with the slide that was on screen at its midpoint.

## Local Editing

In `presso dev`, double-click the active slide in `/` or `/presenter` to edit a folder-deck slide or single-file deck section. The editor exposes metadata YAML, body Markdown, and speaker notes as separate tabs, then saves back to only that active slide source. Static builds do not include the editor or slide source.

Single newlines in slide body Markdown render as line breaks, which keeps edited slide text close to what appears on screen. Speaker notes treat single newlines inside a paragraph as soft wraps, so notes source can be hard-wrapped for terminal editing without adding visible breaks. The metadata editor includes a compact frontmatter cheat sheet; the fuller authoring reference is in [docs/authoring-format.md](docs/authoring-format.md).

## Reveal Migration

Use the minimal Reveal migrator to bootstrap an existing talk into native Presso files:

```bash
presso migrate reveal ~/dev/presentations/missions ~/dev/presentations/missions-presso
```

The migrator discovers `src/slides.md`, copies `src/images` and `src/static`, converts `Notes:` blocks to `:::notes`, maps common slide-level `class`, `data-background`, and `data-timing` values to frontmatter, and writes `MIGRATION.md` for manual follow-up. It does not attempt Reveal CSS or plugin compatibility.

## Presenter Teleprompter

Open `/presenter` and use the controls row:

- `Prompter`: turn notes auto-scroll on or off.
- `Pause` / `Resume`: stop or continue the current scroll position.
- `Slower` / `Faster`: adjust the global speaking pace in 10 wpm steps.
- `Reset scroll`: return the current slide notes to the top.
- `A-` / `A+`: adjust presenter notes text size.

The teleprompter defaults to `160 wpm`, clamps between `80 wpm` and `220 wpm`, and stores the current pace for the browser session. When you move to a new slide, the notes reset to the top and keep running if the prompter is enabled. Scrolling starts after a short paced delay based on the first notes paragraph, capped at 8 seconds, so the text does not move before you have started speaking. A subtle progress bar above the notes shows how far through the current slide notes you are.

## Phone Controller And Keep Awake

The controller's Keep awake toggle uses the browser Screen Wake Lock API. Mobile browsers require a secure context for this, so `http://localhost` can work during local desktop testing, but `http://<lan-ip>:3030/control` usually cannot. Use an HTTPS controller URL when testing from a phone.

For a tailnet HTTPS controller, run these in separate terminals:

```bash
make dev
make tailnet-serve
```

Tailscale Serve exposes the local Presso dev server at an HTTPS `https://*.ts.net/` URL and proxies it back to `http://127.0.0.1:3030`. Keep the phone signed into the same tailnet, open `/presenter`, click `Phone controller`, and choose the `https://*.ts.net/control` option in the URL list. The selected radio option drives the QR code, and the open icon opens that same URL directly.

When Tailscale Serve is active, the dev server detects `tailscale serve status --json` and adds the matching `https://*.ts.net/control` URL to the speaker view. The popover refreshes this list each time it opens, so you can start Tailscale Serve after the presenter is already open and then reopen the popover.

On the phone, scan the HTTPS QR code and turn on Keep awake from `/control`. If the toggle says `Unavailable`, check that the selected controller URL starts with `https://`, the phone is connected to the tailnet, and the browser is not blocking Screen Wake Lock due to low-power or visibility rules.

If automatic detection is not available, set `PRESSO_CONTROL_URLS` to a comma-separated list before starting `make dev`.

Use `make tailnet-reset` to clear the temporary Tailscale Serve mapping.

## Deck Statistics

```bash
presso stats [deckDir] [--wpm=130] [--min-words=11] [--json]
```

`presso stats` lists the build steps, speaker notes words, words per advance,
and finish target for each slide. The totals include estimated speaking time
at `--wpm`. The average seconds per advance uses `timing.length` from
`presso.config.ts` when set, or the last slide's finish target. Set the length
as a clock value such as `"16:00"` or a number of seconds.

Slides with at least two build steps are flagged when their words per advance
fall below `--min-words`. Use `--json` for the same metrics in scripts.

## Layout Checks

```bash
presso check [deckDir] [--tolerance=2] [--json]
```

`presso check` opens the deck headlessly with reduced motion and checks the
settled layout at step zero and every build step. Each finding includes the
zero-based slide index, slide ID, first failing step and distance in pixels.
The command exits with `1` when it finds a problem and `0` for a clean deck.
Use `--json` to get the findings as an array.

```text
1 edge          step 1  svg g.markers extends 20px past the left edge
2 body          step 0  slide body is 38px taller than its visible area
3 heading       step 0  div.details "Details" overlaps h2 by 18px

3 findings in 3 slides
```

The checks cover boxes crossing the slide edge, scroll overflow in the slide
body, and a heading overlapping a sibling block. SVG shapes and text are
included. Hidden builds, `aria-hidden` content and slide backgrounds are
skipped. The default tolerance is two pixels.

For intentional bleed, put `data-check="off"` on the element and its subtree.
For a whole slide that manages its own canvas, set `check: false` in its
frontmatter.

## PDF, Snapshot, And Transcript Export

`presso pdf` exports slide-sized PDFs from the same print routes used in browser previews.

```bash
make pdf
make pdf PDF_ARGS="--layout=notes"
make pdf PDF_ARGS="--layout=speaker"
make pdf PDF_ARGS="--layout=handout"
make pdf PDF_ARGS="--all"
```

PDF layouts are:

- `slides`: full slides only, written to `slides.pdf`.
- `notes`: speaker notes only, written to `notes.pdf`.
- `speaker`: interleaved full slide then notes page, written to `speaker.pdf`.
- `handout`: shrunken slide and notes on the same page, written to `handout.pdf`.

Compatibility flags `--notes-pages` and `--notes-side` map to `speaker` and `handout`. Use `--out=custom.pdf` with a single layout. Local PDF exports include speaker notes even when `notes.public` is `false`; public static builds still omit private notes.

`presso snapshot` writes one slide-only PNG per slide at its final build step.
It uses the same browser as PDF export and writes to `snapshots/` in the deck
directory. `--steps=all` includes step 0 and every build step. Use `--slides`
with comma-separated ids and zero-based indices or ranges.

```bash
presso snapshot --steps=all --slides=opening,12-15 --sheet --scale=2
```

`--sheet` adds an offline `index.html` linking the images. `--scale=2` doubles
the pixel density at the configured deck size. Set `--out` to choose a different
folder. A rerun replaces files with matching names.

Snapshots emulate reduced motion by default. Use `--motion` to enable normal
motion preferences. Both modes wait for finite animations and transitions,
including delayed reveals, up to `--settle` milliseconds per capture. The
default ceiling is 10000 ms. Use `--settle=0` for immediate capture. Infinite
animations can continue during capture.

`presso transcript` writes paste-ready Markdown fragments for publishing talk notes. Profiles are:

- `notes-visuals`: slide titles, notes, and useful visuals or short statement slides.
- `notes`: slide titles and speaker notes only.
- `full`: slide titles, normalized slide body Markdown, and speaker notes.

```bash
make transcript
make transcript TRANSCRIPT_ARGS="--profile=notes"
make transcript TRANSCRIPT_ARGS="--profile=full --fragment --out=talk-notes.md"
```

Use slide frontmatter for exceptions: `transcript: false` omits a slide, `transcriptVisual` forces or suppresses a visual, and `transcriptBody: statement` includes a short statement in `notes-visuals`.

## Publish

`presso publish s3` syncs an existing static build directory to S3. It defaults
to `dist/`, runs a live sync with `--delete`, and inherits AWS environment from
the shell:

```bash
presso build
AWS_PROFILE=prod presso publish s3 talk.example.test
presso publish s3 talk.example.test custom-dist --exclude-file=.presso-publishignore
```

Exclude files use one S3 exclude pattern per line. Blank lines and `#` comments
are ignored. The older `presso deploy [deckDir] [--yes]` command remains
available for config-driven S3 deploys and still dry-runs unless `--yes` is
passed.

## Static Metadata

`presso build` writes `dist/metadata.json` for site integration. Required fields are always present:

- `title`
- `author`
- `tags`

Optional fields are omitted when unset rather than emitted as empty strings. Supported optional fields are:

- `event`
- `date`
- `excerpt`
- `featureImage`
- `baseUrl`
- `canonicalUrl`
- `embedUrl`
- `pdfUrl`
- `transcriptUrl`

`featureImage` is emitted exactly as configured so the consuming site can choose how to resolve or transform it. When `baseUrl` is configured, Presso normalises the trailing slash and derives `canonicalUrl`, `embedUrl`, `pdfUrl`, and `transcriptUrl`.

## Public Deck Manifest

`presso build` also writes `dist/deck.json` as a public manifest for static consumers. It is not the internal compiled deck model. The manifest includes deck metadata, note-publication policy, slide identity, layout, timing, background fields, and rendered `bodyHtml`.

Source-oriented and local-only fields are intentionally omitted from `deck.json`, including `rootDir`, `sourcePath`, arbitrary slide frontmatter, Markdown source, and deployment config. `notesHtml` is included only when `notes.public` is `"toggle"` or `"visible"`.

## Public Notes

`notes.public` controls whether speaker notes are emitted into public/static output:

- `false`: notes stay local and are omitted from static HTML, `deck.json`, and transcript output.
- `"toggle"`: notes are published, hidden by default, and can be shown with the Notes button, `/notes`, or `?notes=1`.
- `"visible"`: notes are published and visible by default in public companion views.

## Static Assets

Runtime files are generated under `_presso/` in static builds. Deck assets should live in `assets/`, public files can live in `public/`, and Markdown references should be deck-root relative, such as `./assets/diagram.svg`.

## Design Notes

- [Product shape](docs/product-shape.md)
- [Authoring format](docs/authoring-format.md)
- [CSS-first theme authoring](docs/theme-authoring.md)
- [Backgrounds and Reveal migration](docs/backgrounds-and-reveal-migration.md)
- [Release process](docs/release-process.md)

## Contribution Guidelines

Presso is aiming for a small, maintainable core. The current direction is:

- Use TypeScript for framework contracts and internals where typed boundaries help: config, parsing, deck models, export, server, and package APIs.
- Keep browser-facing runtime code as real web files. CSS lives in `.css`, browser JavaScript lives in `.js`, and renderable HTML lives in `.html` templates.
- Avoid long inline CSS, JavaScript, or HTML template literals in TypeScript. Small single-line DOM/config injections are fine when they are the narrowest way to bind runtime data.
- Prefer plain modern platform features before adding dependencies.
- Use the Makefile targets for local workflows: `make check`, `make dev`, `make deck-build`, `make transcript`, `make pdf`, and `make browser-smoke`.
- Use `make release-check` before release PRs or npm publishing; it verifies package metadata, dry-runs package contents, and smokes a generated deck.

### CSS And DOM

Slides and runtime modes have a strong, predictable DOM structure. Use that structure.

- Prefer `body[data-mode]`, semantic elements, direct-child selectors, and the cascade before introducing new classes.
- Keep classes for stable runtime hooks, generated Markdown/directive output, and reusable slide primitives such as `.presso-slide`, `.presso-stage`, `.presso-columns`, and `.presso-iframe`.
- Use CSS layers and native nesting where they make the hierarchy clearer.
- Theme authors should be able to override Presso without fighting overly-specific selectors.

### Commits

Use conventional commits consistently:

- `feat:` for user-visible capability
- `fix:` for bug fixes
- `docs:` for documentation-only changes
- `refactor:` for structure changes without intended behaviour changes
- `test:` for test-only changes
- `chore:` for tooling or maintenance

### Versioning And Releases

Presso should use semantic versioning once package publishing begins.

- Patch releases: compatible fixes and documentation/tooling corrections.
- Minor releases: new commands, authoring features, layouts, modes, and export capabilities.
- Major releases: breaking authoring format, config, CLI, package API, or runtime route changes.

The intended release flow is automated through Release Please:

1. Keep PR commits conventional.
2. Let the `Release` workflow open a release PR with changelogs and version bumps.
3. Run `make release-check` on the release PR.
4. Preserve the generated Release Please PR body; update changelogs rather than replacing the body.
5. Merge the release PR to create Git tags and GitHub Releases.
6. Publish the scoped packages through the manual `Publish npm Packages` workflow when ready.

See [Release process](docs/release-process.md) for details.
