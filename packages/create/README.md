# @ajfisher/presso-create

Starter deck scaffolder for Presso.

![Presso deck preview](https://raw.githubusercontent.com/ajfisher/presso/main/docs/media/presso-deck.png)

Presso is a Markdown-native web presentation framework for talks, workshops, speaker notes, static publishing, and PDF export. `@ajfisher/presso-create` creates a new deck folder with numbered slide files, a local theme, npm scripts, and a dependency on the Presso CLI package.

## Quick Start

```bash
npm create presso@latest my-talk
cd my-talk
npm install
presso dev
```

If your shell can't find `presso` after installation, prefix the command
with `npx` to use the deck's local CLI, for example `npx presso dev`.

`create-presso` wraps this package for npm’s standard create command. The original
`npx @ajfisher/presso-create@latest my-talk` command and the `createDeck()` API remain supported.

Open [the workshop](http://localhost:3030/) and press **P** for the speaker
script. The deck includes local fonts, original illustrations, Presso
screenshots and an SVG you can take apart. Speaker notes start private.

Use `npm create presso@latest my-talk -- --single-file` or
`createDeck('my-talk', { singleFile: true })` for one `slides.md` file.
The default folder deck has this structure

```text
my-talk/
  presso.config.ts
  theme.css
  slides/
  assets/
```

## Presso Commands

- `presso dev` serves the deck locally with live browser routes.
- `presso stats` estimates pacing from notes and builds.
- `presso check` checks each step for layout issues.
- `presso snapshot --steps=all --sheet` makes a review sheet.
- `presso build` writes a static deck to `dist/`.
- `presso pdf` exports slide PDFs.
- `presso transcript` exports a Markdown transcript.
- `presso deploy` runs the configured deploy command.

## Related Docs

- [Presso README](https://github.com/ajfisher/presso#readme)
- [Authoring format](https://github.com/ajfisher/presso/blob/main/docs/authoring-format.md)
- [Theme authoring](https://github.com/ajfisher/presso/blob/main/docs/theme-authoring.md)

