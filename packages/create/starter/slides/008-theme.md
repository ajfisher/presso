---
id: theme
layout: two-column
class: crop
vars:
  focus: 90%
---

:::columns
:::column
CSS for a single slide

## Where’s the lemon?

This is the picture from slide four. The `crop` class sets how it fits in the right column.

```css
.crop img {
  object-fit: cover;
  object-position: var(--focus) center;
}
```

In **Metadata**, change `focus: 90%` to `focus: 0%` and save.
:::

:::column
![Detail of the lemon resting across the paper ridges.](./assets/folded.webp)
:::
:::

:::notes
The lemon’s gone, but slide four hasn’t changed.

Presso turns `vars` into CSS custom properties on this slide. Put the focus back to ninety per cent.
:::
