---
id: theme
title: The image is HTML and the crop is CSS
layout: two-column
class: crop
vars:
  focus: 90%
---

:::columns
:::column
HTML + CSS

## Get closer.

Markdown gives us an HTML `<img>`. In `theme.css`, we can pick the part of the picture that matters.

```css
.crop img {
  object-fit: cover;
  object-position: var(--focus) center;
}
```

Try `vars: { focus: 0% }` in Metadata.
:::

:::column
![Detail of the lemon resting across the paper ridges.](./assets/folded.webp)
:::
:::

:::notes
This time I want to see where the fruit touches the paper.

Pick a layout in the Layout tab. Under Metadata, change `focus` to zero percent and save. The fruit disappears. Put it back at ninety percent. Which detail would you want the back row to see?
:::
