---
id: motion
title: How the bridge moves
layout: proof
transcriptBody: true
transcriptVisual: false
---

## How the bridge moves

![Three frames of slide three. The paper starts flat, folds into ridges, then takes the weight of the lemon.](./assets/steps.png)

:::fragment{as="group" stagger="220ms"}
- **Between slides** Matching `data-morph` names move the blocks into place.
- **Build steps** `steps="pleats=1 lemon=2"` gives each change its own click.
- **CSS animation** Slow the landing. Change `lower .52s` to `lower 1.5s` in `theme.css`.
:::

:::notes
From slide two to three the drawing moves and resizes. The paper stays flat.

Step one hides it with `until="flat=1"`. Two paragraphs in a `:::fragment` reveal the captions in time with the drawing.

Reduced motion skips the animation but keeps both steps.
:::
