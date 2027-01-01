---
id: check
title: Review every step
layout: proof
transcriptBody: true
transcriptVisual: false
---

## Did we give away the answer?

![Three snapshots show a flat sheet, a folded bridge, then the lemon.](./assets/steps.png)

`npm run snapshot -- --slides=fold --steps=all --sheet`

:::fragment{as="group" stagger="220ms"}
- **Agent** · Run `npm run check` and flag any overflow.
- **You** · Look at frame two. Is the lemon still out of sight?
:::

:::notes
The middle frame is where people can change their minds. You’d miss it in a PDF.

Ask your agent to open `snapshots/index.html` after running this command. The layout checker catches text running off the edge. It won’t catch a punchline arriving early.
:::
