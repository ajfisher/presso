# Will it hold?

Can a sheet of paper hold a lemon? The first four slides are a short talk.
The rest show how to make it, rehearse it and send someone a copy.

Open a terminal in this directory and run

```sh
npm install
presso dev
```

If your shell can't find `presso` after installation, prefix the command
with `npx` to use the deck's local CLI, for example `npx presso dev`.

Open [the deck](http://localhost:3030/). Press Space to advance and the left
arrow to go back. On slide three, stop after the first fold and take a vote.
Press **P** for [presenter view](http://localhost:3030/presenter) and **?**
for shortcuts.

## Make the first edit

1. Double-click the title in dev mode. In **Body**, try `# Any bets?` and save.
   Open the underlying Markdown and look for the change. **Notes** edits the
   speaker script. **Layout** and **Metadata** change the YAML above the body.
2. In a folder deck, open `slides/001-title.md`. Presso reads the numbered
   files in filename order. In a single-file deck, open `slides.md`. Each
   section starts with `::slide`. The editor's **New slide** works in both.
3. Set your title and author in `presso.config.ts`. Swap the image in the
   opening Markdown for a file in `assets/`. Write the alt text in the square
   brackets. Paths start at the deck root, even inside `slides/`.
4. For a fresh talk, keep the theme and replace the examples with your own
   slides. Give each a unique ID. This is a complete folder slide. In a
   single file, put `::slide` on its own line immediately before it.

```markdown
---
id: vote
layout: statement
---

## Who thinks it will hold?

:::notes
Take a vote. Wait for the last hand to go up.
:::
```

## Try the examples

| Find this slide ID | Try this change |
| --- | --- |
| `html` | Click the question, then find `<details open>` in the Markdown. Remove `open` to start with the answer hidden. |
| `layouts` | Pick a built-in layout in the **Layout** tab. For your own layout, give it a name and style it in `theme.css` like `[data-layout="diagram"]`. |
| `theme` | Change `focus` under `vars` in **Metadata**. This sets `--focus` on one slide. Compare that with changing `--display` in the theme, which changes headings throughout the deck. |
| `span` and `fold` | Find `data-morph="left"` in `assets/bridge.svg`. The same name in both slides lets Presso move the left block between them. Try changing `presso-morph-duration` on `fold` to `2s`. |
| `svg` | Change the stroke colour in the `.replay` rule. Advance twice. The selector matches only while the pleats are the current step. |
| `motion` | Change the group's `stagger` to `600ms`. One advance still reveals the whole list. Reduced motion shows it immediately. |

Here is the drawing from slide three. Presso reads the SVG file and puts
the shapes in the HTML, where the theme can style and animate them.

```markdown
::svg{src="./assets/bridge.svg" show="flat" until="flat=1" steps="pleats=1 lemon=2" title="A paper bridge between two blocks."}

:::fragment
Run the folds from block to block.

Rest the lemon across the ridges.
:::
```

The names come from `data-part` in the drawing. Step one hides the flat
sheet and shows the folds. Step two adds the lemon. The two paragraphs
share those steps. To slow the landing without adding another click,
change the duration of the `lower` animation in `theme.css`.

## Work with a coding agent

Presso works without an AI account. A coding agent with access to this
folder can edit the same files you do. Try the example from the talk.

> On the slide with id fold, show a dotted line where the flat sheet was.
> Keep it visible only during the middle step. Leave my script alone.
> Run the layout check and show me all three frames before I decide.

For a second opinion on your script, try this.

> Read my notes. Flag any sentence you think I couldn't say in one breath.
> Quote the original next to a shorter option. Leave the files untouched.

Read the lines out loud. Check the facts and inspect the images yourself.
The lemon pictures here are generated illustrations. Use real evidence when
a photo needs to prove something.

## Rehearse and review

- `presso stats` estimates speaking time and lists builds. Each `time` is
  a cumulative **finish** target. Presso uses note length to divide time
  between markers. Update the final marker and `timing.length` for your slot.
- `presso check` checks layout at every step. `presso snapshot --steps=all --sheet`
  produces a review sheet in `snapshots/index.html`. Add `--slides=fold` to
  isolate one example. Use `--motion` to capture after animations settle.
- Checks, snapshots and PDFs need Chrome or Chromium. If Presso can't find a
  browser, run `npx playwright install chromium`.
- Press **P** in dev mode. On the `present` slide, enlarge the notes with
  **A+** until the last line sits below the pane. Start the **Teleprompter**
  and read the first paragraph. It scrolls the remaining text at the words
  per minute you set. Pause it while the audience votes.
- Click **Elapsed** at the start of the talk to reset the clock. Compare
  **Elapsed** with **Target**. A **Delta** of `-0:07` means seven seconds
  left on this slide. `+0:07` means seven seconds over.
- On a trusted network, use the presenter phone icon and scan the QR code
  for `/control`. Put the audience window on the projector and press **F** there.

## Share the talk

`presso build` writes the site to `dist/` with interactive builds and an
`/embed/` route. Serve just that directory. Everything in `assets/` ships,
including unused files. Remove example images you no longer need.

**Notes start private.** With `notes.public: false`, the static site and
Markdown transcript omit the script. Both `'toggle'` and `'visible'`
publish it. The former hides it initially. Keep the dev server private.

`presso pdf` writes final frames to `slides.pdf`. Local speaker, notes
and handout PDFs **include** the script even with private notes. For a
rehearsal copy run `presso pdf --layout=speaker`.
`presso transcript --profile=full` gives you editable Markdown with
slide bodies for a written version.

## Credits and reference

The three lemon illustrations were generated for this workshop. The editor,
presenter, layout and step images are screenshots of the starter. They
don't update when you edit the talk.
Bricolage Grotesque and Instrument Sans are bundled via Fontsource under
the SIL Open Font License. Keep the licences in `assets/fonts/` with them.

[Authoring reference](https://github.com/ajfisher/presso/blob/main/docs/authoring-format.md)
and [theme guide](https://github.com/ajfisher/presso/blob/main/docs/theme-authoring.md).
