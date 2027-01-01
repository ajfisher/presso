---
id: span
title: One drawing, two views
layout: two-column
class: sketch
---

:::columns
:::column
One SVG

## Start with the gap.

One drawing does two jobs. Here we ask for the flat sheet.

`bridge.svg` · `show="flat"`
:::

:::column
::svg{src="./assets/bridge.svg" show="flat" title="A flat sheet of paper spans the two supports."}
:::
:::

:::notes
Point to the long edge. What could you change without adding any paper?

Open `assets/bridge.svg` and look for `data-part`. The supports are always there. The `::svg` directive on this slide asks for just the flat sheet. The next slide uses the same drawing at a different size.
:::
