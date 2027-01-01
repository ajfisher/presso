# Will it hold?

A five-minute Presso workshop built around one question. Everything you see
is in this directory. Open a terminal here and run

```sh
npm install
npm run dev
```

Visit [the deck](http://localhost:3030/) and press Space to advance. Try Back
with the left arrow. Press **P** for [presenter view](http://localhost:3030/presenter)
and read the notes alongside the slides. Press **?** for the other shortcuts.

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

## Take the workshop apart

| Find this slide ID | Try this change |
| --- | --- |
| `question` | Replace the opening fragment line with just `:::fragment`. The question and caption now get separate clicks. |
| `brief` | Change the background colour in Metadata. Look for the matching quote layout in `theme.css`. |
| `span` and `fold` | Find the named parts in `assets/bridge.svg`. The first view selects the flat sheet. In the second, `until` removes it as the pleats appear. The two captions share the drawing's step numbers. Matching `data-morph` names move the blocks between slides. |
| `theme` | Change `focus` in `vars`. The slide sets a CSS custom property on the HTML Presso renders. |
| `check` | Change the group's `stagger` to `600ms`. One advance still reveals the whole list. Reduced motion shows it immediately. |

## Work with a coding agent

Open this folder in your editor. A coding agent with file access can work
alongside you. Presso itself needs no AI account. Start with your story and
give the agent a change you can inspect. For example,

> On the slide with id fold, show a dotted line where the flat sheet was.
> Keep it visible only during the middle step. Leave my script alone.
> Run the layout check and show me all three frames before I decide.

Try a second pass on your own draft.

> Read my notes. Flag any sentence you think I couldn't say in one breath.
> Quote the original next to a shorter option. Leave the files untouched.

Read the lines out loud. Check the facts and inspect the images yourself.
The lemon pictures here are generated illustrations. Use real evidence when
a photo needs to prove something.

## Rehearse and review

- `npm run stats` estimates speaking time and lists builds. Each `time` is
  a cumulative **finish** target. Presso uses note length to divide time
  between markers. Update the final marker and `timing.length` for your slot.
- `npm run check` checks layout at every step. `npm run snapshot -- --steps=all --sheet`
  produces a review sheet in `snapshots/index.html`. Add `--slides=fold` to
  isolate one example. Use `--motion` to capture after animations settle.
- Checks, snapshots and PDFs need Chrome or Chromium. If Presso can't find a
  browser, run `npx playwright install chromium`.
- On a trusted network, use the presenter phone icon and scan the QR code
  for `/control`. Put the audience window on the projector and press **F**
  there. Set the prompter speed in presenter view. Use the timer to practise
  pauses that a word count misses.

## Share deliberately

`npm run build` writes the site to `dist/` with interactive builds and an
`/embed/` route. Serve just that directory. Everything in `assets/` ships,
including unused files. Remove example images you no longer need.

**Notes start private.** With `notes.public: false`, the static site and
Markdown transcript omit the script. Both `'toggle'` and `'visible'`
publish it. The former hides it initially. Keep the dev server private.

`npm run pdf` writes final frames to `slides.pdf`. Local speaker, notes
and handout PDFs **include** the script even with private notes. For a
rehearsal copy run `npm run pdf -- --layout=speaker`.
`npm run transcript -- --profile=full` gives you editable Markdown with
slide bodies for a written version.

## Credits and reference

The three lemon illustrations were generated for this workshop. The editor,
presenter and step images are Presso screenshots with sample content.
Bricolage Grotesque and Instrument Sans are bundled via Fontsource under
the SIL Open Font License. Keep the licences in `assets/fonts/` with them.

[Authoring reference](https://github.com/ajfisher/presso/blob/main/docs/authoring-format.md)
and [theme guide](https://github.com/ajfisher/presso/blob/main/docs/theme-authoring.md).
