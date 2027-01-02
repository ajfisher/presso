# create-presso

Create a Markdown-native Presso presentation with npm:

```bash
npm create presso@latest my-talk
cd my-talk
npm install
presso dev
```

If your shell can't find `presso` after installation, prefix the command
with `npx` to use the deck's local CLI, for example `npx presso dev`.

`create-presso` is the command-line entry point for `npm create presso`. It uses
`@ajfisher/presso-create` to generate numbered Markdown slides, a CSS theme,
local assets, and npm scripts for serving, building, PDF export, and transcripts.

The starter opens with a paper bridge experiment, then shows how to edit
the slides, animate the drawing, rehearse and export the talk.
Use `npm create presso@latest my-talk -- --single-file` to
keep the workshop in one `slides.md` file. New decks keep notes private by
default. See the generated README for your first edit and the sharing options.

The generated deck depends on `@ajfisher/presso-server`. Existing decks do not
need to install this scaffolder or change their dependencies.

The original `npx @ajfisher/presso-create@latest my-talk` command remains supported.

See the [Presso documentation](https://github.com/ajfisher/presso#readme) for
authoring, presenting, and publishing decks.
