---
id: share
title: Exporting the talk
layout: list
transcriptBody: true
---

After the talk

## What should I send?

:::fragment{as="group" stagger="180ms"}
- **Static HTML** `npm run build` <span>Serve <code>dist/</code> to keep the build steps and interactions.</span>
- **Slide PDF** `npm run pdf` <span>Get the final frame of each slide in <code>slides.pdf</code>.</span>
- **Transcript** `npm run transcript` <span>Edit the reading copy in <code>transcript.md</code>.</span>
:::

`notes.public: false` keeps your script out of the site and transcript. Both `'toggle'` and `'visible'` publish it.

:::notes
In the PDF the lemon’s already on the bridge.

Check `presso.config.ts` before building. Toggle hides published notes until someone asks to see them. Local speaker, notes and handout PDFs include your script.
:::
