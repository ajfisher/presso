# CSS-First Theme Authoring

Presso themes are ordinary CSS files loaded into the `presso.theme` cascade
layer after the slide defaults and before presenter, controller, overlay, and
print chrome. Theme files do not need to declare their own layer; existing
themes that already use `@layer presso.theme` continue to work. A deck chooses
its theme in `presso.config.ts`:

```ts
export default {
  theme: './theme.css'
};
```

For deck-specific styling, edit that deck's `theme.css`. Do not edit Presso's
runtime CSS unless the framework is missing a reusable hook.

## Stable Hooks

Themes should prefer structured slide hooks and the cascade. Scope visual rules
to slide content unless the rule is intentionally a deck-wide token:

```css
:root {
  --presso-bg: #10131a;
  --presso-fg: #f8f3ea;
  --presso-accent: #e1b45c;
  --presso-column-gap: 2.4rem;
}

.presso-slide {
  color: var(--presso-fg);
  background-color: var(--presso-bg-color, var(--presso-bg));
}

.presso-slide[data-layout="image-title"] h1 {
  background: rgb(0 0 0 / 72%);
}

.presso-slide[data-background~="color"] {
  color: #141821;
}

.presso-slide.brands .presso-logos img {
  max-height: 4.5rem;
}
```

Useful hooks:

- `:root` for deck-wide tokens.
- `.presso-slide` and `.presso-slide-body` for common slide treatment.
- `[data-layout="..."]` for layout-specific rules.
- `[data-background~="image"]` and `[data-background~="color"]` for background-aware rules.
- `.presso-columns`, `.presso-column`, and `.presso-logos` for first-class directives.
- Frontmatter `class` values for deck-specific slide variants.
- Frontmatter `vars` applies CSS custom properties to one slide. For example,
  `vars: { stagger: 2s }` sets `--stagger` in the deck, presenter preview,
  embed, and printed slide.
- `body[data-motion="on"]` enables motion in deck and embed views when the
  reader allows it. Other views and reduced-motion sessions use `off`. The
  hook updates when the reader changes their reduced-motion preference.
- The active slide exposes `data-nav="start"` on load, `forward` and `back`
  for adjacent-slide advances, and `jump` for direct navigation such as hash
  changes. Build steps keep the slide's arrival direction. The hook also
  reflects navigation from the controller and presenter.
- The active slide sets `--presso-build-step` to the current step, starting at
  `0`. Its build items expose `data-build-state` as `pending` before arrival,
  `current` on their reveal step, `shown` after arrival or when present from
  the start, and `gone` from their `data-build-until` step. `data-build-visible`
  is `false` for `pending` and `gone`. Presso sets these hooks itself. The step
  number takes precedence over an authored `--presso-build-step` on the
  active slide and in final ranged output.

```css
body[data-motion="on"] .presso-slide.is-active .edge.draw path { animation: draw .6s ease both; }
body[data-motion="on"] .presso-slide.is-active[data-nav="back"] .edge.draw path { animation: none; }
.presso-slide [data-build-state="shown"].quiet { opacity: .3; }
.presso-slide .counter { opacity: calc(.2 * var(--presso-build-step, 0)); }
```

Avoid broad selectors for visual styling:

```css
/* Avoid: this also matches presenter notes and controller chrome. */
body,
main,
section,
article,
h1,
p {
  font-size: 2rem;
}

/* Prefer: this only styles rendered slide content. */
.presso-slide :where(h1, h2, p, ul, ol) {
  font-size: 2rem;
}
```

If a theme needs route-specific behavior, scope it to the route mode:

```css
body[data-mode="deck"] .presso-stage {
  --presso-stage-padding: 2rem;
}

body[data-mode="deck"] .presso-slide,
body[data-mode="embed"] .presso-slide {
  border: .25rem solid var(--presso-accent);
}
```

## Backgrounds

Background metadata is rendered as CSS custom properties on each slide:

- `--presso-bg-image`
- `--presso-bg-color`
- `--presso-bg-fit`
- `--presso-bg-position`
- `--presso-bg-repeat`
- `--presso-bg-overlay`

Themes should target `data-background` and these custom properties rather than
sniffing inline styles.

```css
.presso-slide[data-background~="image"] {
  background-size: var(--presso-bg-fit, cover);
}

.presso-slide[data-background~="image"]::before {
  background: var(--presso-bg-overlay, none);
}
```

Image overlays are opt-in through slide metadata. Themes should not add a
blanket dark overlay to every image slide.

## Columns

Use explicit column blocks when authoring new decks:

```markdown
:::columns
:::column
Left content
:::

:::column
Right content
:::
:::
```

Theme-level column controls:

```css
.presso-columns {
  --presso-column-tracks: minmax(0, .85fr) minmax(0, 1.15fr);
  --presso-column-gap: 2.4rem;
  --presso-column-align: center;
  --presso-column-content-align: center;
}
```

## Dogfood Notes

Migrated Reveal decks should be shaped with Presso-native CSS rather than
ported Reveal theme CSS. Start by styling the deck-local `theme.css`, then move
only genuinely reusable hooks or defaults back into the Presso runtime.
