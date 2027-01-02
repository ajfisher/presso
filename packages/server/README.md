# @ajfisher/presso-server

Presso CLI, dev server, controller sync, and authoring helpers.

![Presso presenter preview](https://raw.githubusercontent.com/ajfisher/presso/main/docs/media/presso-presenter.png)

Presso is a Markdown-native web presentation framework for talks, workshops, speaker notes, static publishing, and PDF export. `@ajfisher/presso-server` is the main package deck authors use: it exposes the `presso` command and wires together the core parser, browser runtime, static export, PDF export, transcript export, local editing, and controller routes.

## Install

Most users should start with the scaffolder:

```bash
npm create presso@latest my-talk
cd my-talk
npm install
presso dev
```

If your shell can't find `presso` after installation, prefix the command
with `npx` to use the deck's local CLI, for example `npx presso dev`.

Existing decks can install the CLI package directly:

```bash
npm install --save-dev @ajfisher/presso-server
```

## CLI

```bash
presso dev [deckDir] [--port=3030]
presso build [deckDir]
presso stats [deckDir] [--wpm=130] [--min-words=11] [--json]
presso check [deckDir] [--tolerance=2] [--json]
presso pdf [deckDir] [--layout=slides|notes|speaker|handout] [--all] [--out=file.pdf]
presso snapshot [deckDir] [--steps=all] [--slides=ids-or-ranges] [--scale=2] [--motion] [--settle=10000] [--sheet] [--out=dir]
presso transcript [deckDir] [--profile=full|notes|notes-visuals] [--fragment] [--out=file.md]
presso publish s3 <bucket-name> [directory] [--exclude-file=file]
presso deploy [deckDir] [--yes]
presso slide add [deckDir]
presso order init|check|append [deckDir]
presso create <directory> [--single-file]
presso migrate reveal <source> <target>
```

## Routes

The dev server and static build expose the same presentation surfaces:

- `/`: main deck
- `/presenter`: speaker notes, previews, timer, teleprompter, and controller QR
- `/control`: phone-friendly controls
- `/notes`: public notes companion view
- `/embed`: embeddable deck
- `/print/*`: print and PDF layouts
- `/transcript`: transcript companion view

## Related Docs

- [Presso README](https://github.com/ajfisher/presso#readme)
- [Authoring format](https://github.com/ajfisher/presso/blob/main/docs/authoring-format.md)
- [Release process](https://github.com/ajfisher/presso/blob/main/docs/release-process.md)
