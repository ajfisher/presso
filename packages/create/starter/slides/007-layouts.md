---
id: layouts
layout: gallery
transcriptBody: true
---

## Where do the styles live?

Presso comes with layouts for titles, images, code and more. Set your fonts and colours once in `theme.css` for the whole deck.

![The title, two-column and diagram slides share the same type and colours.](./assets/layouts.png)

- `title`
- `two-column`
- `diagram` (custom)

Try changing `--display` to `Georgia, serif`. Check the headings on all three slides.

:::notes
Choose a layout in the **Layout** tab. For two columns, put two `:::column` blocks inside `:::columns`.

For a custom layout, look for `[data-layout="diagram"]` in the theme.
:::
