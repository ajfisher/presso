# Changelog

## [0.11.0](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.10.0...@ajfisher/presso-runtime-v0.11.0) (2026-11-30)


### Features

* **core:** inline SVG files in slides ([976057f](https://github.com/ajfisher/presso/commit/976057fcdec1c70dc8135d56f6e9913a6f0d68db))
* **core:** reuse SVG drawings with per-slide parts ([e7fd836](https://github.com/ajfisher/presso/commit/e7fd836f9334f116dc98dafc84db1aee8f83594c))
* **core:** reveal fragment groups with stagger and delay ([4c950de](https://github.com/ajfisher/presso/commit/4c950de85f06e1c1e99f3bf3a35b56b79b37b1b4))
* **export:** report slide layout findings ([182fcb2](https://github.com/ajfisher/presso/commit/182fcb2f574fac12fc02202fbe508ff3a2288f88))
* **runtime:** carry morph targets between slides ([00db507](https://github.com/ajfisher/presso/commit/00db507cc18bd5d17218475887a4df1d8cb9d77b))
* **runtime:** support build ranges and per-item states ([42a2893](https://github.com/ajfisher/presso/commit/42a28931a1156c9366f9dcd4feed6c69630073f9))


### Bug Fixes

* **core:** apply explicit build timing inside SVG definitions ([8d4f374](https://github.com/ajfisher/presso/commit/8d4f37451ecfa12c3f223d00b82d8942e709a309))
* **core:** isolate inlined SVG styles and preview references ([e749afb](https://github.com/ajfisher/presso/commit/e749afb27f0fc5c82527a520ed15a0359f66cf23))
* **core:** preserve portable SVG resources and animation scope ([594d4c0](https://github.com/ajfisher/presso/commit/594d4c06808dd0c05e53ddad6d53e0f690cac2ad))
* **core:** scope inline SVG IDs and rebase resources ([6c3531c](https://github.com/ajfisher/presso/commit/6c3531c1db12abcca274d9515c90578120bd1ef0))
* **export:** exclude positioned pseudo-elements from layout checks ([c8ea199](https://github.com/ajfisher/presso/commit/c8ea199b03616a633e89133d5a8f811259ce1b6c))
* **export:** isolate excluded overflow from retained flow space ([8b8311f](https://github.com/ajfisher/presso/commit/8b8311f232226b36d139809979aa733152432c7c))
* **export:** preserve generated layout findings with opt-outs ([be6bc13](https://github.com/ajfisher/presso/commit/be6bc13b8f53cf5fe2256dc9b20daad005533848))
* **export:** retain build placeholders in layout measurements ([55a113c](https://github.com/ajfisher/presso/commit/55a113cf2df42e365a0cedb7195875841787ec09))
* **runtime:** compose individual SVG morph transforms once ([21c9140](https://github.com/ajfisher/presso/commit/21c91408981cb49368a3551015d2ab995476dc82))
* **runtime:** exclude hidden SVG text from morph bounds ([a388d66](https://github.com/ajfisher/presso/commit/a388d66c7913485db25c368335e40ab8faf904e1))
* **runtime:** measure visible SVG morph geometry ([a7c85f5](https://github.com/ajfisher/presso/commit/a7c85f5d8a5f48a80f3206a013222be053edef72))
* **runtime:** preserve build delays under theme transitions ([0ba6db3](https://github.com/ajfisher/presso/commit/0ba6db35d9864fac3ca264dc3ecdaab13d81b86b))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.10.0 to ^0.11.0

## [0.10.0](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.9.0...@ajfisher/presso-runtime-v0.10.0) (2026-11-29)


### Features

* **core:** add slide variables in frontmatter ([b859b47](https://github.com/ajfisher/presso/commit/b859b47fd041e1489588a62e5badec5099952699))
* **core:** weight slide timing targets by speaker notes ([1501fa5](https://github.com/ajfisher/presso/commit/1501fa5547dab88f54767de24468049f86d6c360))
* **export:** capture slide and build snapshots ([c908bbd](https://github.com/ajfisher/presso/commit/c908bbdf8bfbfe81a4c3a950c108c2b06a851098))
* **runtime:** expose motion and navigation hooks for themes ([080c8c3](https://github.com/ajfisher/presso/commit/080c8c3bacc3faccf7a70126737400ab788b35bc))
* **runtime:** expose motion and navigation hooks for themes ([cfa654f](https://github.com/ajfisher/presso/commit/cfa654f151d521521c156f429357bc49f1017d4e))


### Bug Fixes

* **runtime:** ignore invalid authored build steps ([cad7e4d](https://github.com/ajfisher/presso/commit/cad7e4d6cf1287525981290931faba9ff6aa6dbe))
* **runtime:** resolve slide variable URLs from the deck root ([7ff8df4](https://github.com/ajfisher/presso/commit/7ff8df49c08e70d22d34f9c535b86ac14466d134))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.9.0 to ^0.10.0

## [0.9.0](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.8.1...@ajfisher/presso-runtime-v0.9.0) (2026-11-27)


### Miscellaneous Chores

* **@ajfisher/presso-runtime:** Synchronize Presso packages versions


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.8.1 to ^0.9.0

## [0.8.1](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.8.0...@ajfisher/presso-runtime-v0.8.1) (2026-11-15)


### Bug Fixes

* **editing:** prevent duplicate reload after slide creation ([daccdd3](https://github.com/ajfisher/presso/commit/daccdd3470c5ff8e50dfdde3226c0d629250bb02))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.8.0 to ^0.8.1

## [0.8.0](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.7.1...@ajfisher/presso-runtime-v0.8.0) (2026-06-05)


### Miscellaneous Chores

* **@ajfisher/presso-runtime:** Synchronize Presso packages versions


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.7.1 to ^0.8.0

## [0.7.1](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.7.0...@ajfisher/presso-runtime-v0.7.1) (2026-06-04)


### Bug Fixes

* **runtime:** support swipe navigation in static decks ([44083de](https://github.com/ajfisher/presso/commit/44083de4e0f7a0ce981c54f8b39398fc79094665))
* **runtime:** support swipe navigation in static decks ([8667a72](https://github.com/ajfisher/presso/commit/8667a7213c0edbaa9d1d1ea6ab80c000eda45444))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.7.0 to ^0.7.1

## [0.7.0](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.6.0...@ajfisher/presso-runtime-v0.7.0) (2026-06-01)


### Features

* **runtime:** expose render context on body ([7134781](https://github.com/ajfisher/presso/commit/71347818fcc38ed93e416f2b21ccf462c9da4740))
* **runtime:** expose render context on body ([803b330](https://github.com/ajfisher/presso/commit/803b330892bd8b6577ec9d5e5eb7ad53375aedf8)), closes [#120](https://github.com/ajfisher/presso/issues/120)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.6.0 to ^0.7.0

## [0.6.0](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.5.1...@ajfisher/presso-runtime-v0.6.0) (2026-05-31)


### Miscellaneous Chores

* **@ajfisher/presso-runtime:** Synchronize Presso packages versions


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.5.1 to ^0.6.0

## [0.5.1](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.5.0...@ajfisher/presso-runtime-v0.5.1) (2026-05-31)


### Miscellaneous Chores

* **@ajfisher/presso-runtime:** Synchronize Presso packages versions


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.5.0 to ^0.5.1

## [0.5.0](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.4.0...@ajfisher/presso-runtime-v0.5.0) (2026-05-31)


### ⚠ BREAKING CHANGES

* **runtime:** Deck and embed modes now render slides against the canonical slide canvas and uniformly transform-scale them, which can affect theme or runtime CSS assumptions that relied on viewport-sized slide boxes.

### Bug Fixes

* **runtime:** scale deck and embed slides from a fixed canvas ([6878f39](https://github.com/ajfisher/presso/commit/6878f398ace773fef676ef0b0c637f2d92d73a2d)), closes [#111](https://github.com/ajfisher/presso/issues/111)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.4.0 to ^0.5.0

## [0.4.0](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.3.3...@ajfisher/presso-runtime-v0.4.0) (2026-05-31)


### Features

* add slide builds ([3f7693f](https://github.com/ajfisher/presso/commit/3f7693fe7554cf0edfe4b1f48ac6ef705ab93248))
* **core:** support nested column builds ([096382e](https://github.com/ajfisher/presso/commit/096382eb9cd2f427c799a7f524006123245eaa28))
* **runtime:** add click-through slide builds ([bd84159](https://github.com/ajfisher/presso/commit/bd8415958463c8a91912169fa8f9cd8aac160a9c))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.3.3 to ^0.4.0

## [0.3.3](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.3.2...@ajfisher/presso-runtime-v0.3.3) (2026-05-30)


### Bug Fixes

* **runtime:** inherit presenter note bullet sizing ([a442180](https://github.com/ajfisher/presso/commit/a442180811b9555096f937d275d40a9496a44faf))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.3.2 to ^0.3.3

## [0.3.2](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.3.1...@ajfisher/presso-runtime-v0.3.2) (2026-05-30)


### Bug Fixes

* **core:** render speaker note soft wraps as paragraphs ([2d490d7](https://github.com/ajfisher/presso/commit/2d490d74e467a0c7925f014dd708e4c344ef3e3b)), closes [#100](https://github.com/ajfisher/presso/issues/100)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.3.1 to ^0.3.2

## [0.3.1](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.3.0...@ajfisher/presso-runtime-v0.3.1) (2026-05-30)


### Bug Fixes

* **runtime:** isolate presenter chrome from deck themes ([dab813e](https://github.com/ajfisher/presso/commit/dab813e648d6aae1f458087765fa163c9d59adc1)), closes [#95](https://github.com/ajfisher/presso/issues/95)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.3.0 to ^0.3.1

## [0.3.0](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.2.0...@ajfisher/presso-runtime-v0.3.0) (2026-05-23)


### Features

* render explicit `data-background` hooks and background CSS custom properties instead of relying on inline-style sniffing ([eb7b78e](https://github.com/ajfisher/presso/commit/eb7b78ed9fcef16e88f1a6097ef5116a3172d869))
* default image background overlays to `none`, with scrims available only when opted in through slide metadata ([eb7b78e](https://github.com/ajfisher/presso/commit/eb7b78ed9fcef16e88f1a6097ef5116a3172d869))
* add the `image-title` full-bleed image layout and starter CSS for semantic `.presso-column` output ([eb7b78e](https://github.com/ajfisher/presso/commit/eb7b78ed9fcef16e88f1a6097ef5116a3172d869))
* improve logo and column starter styling so migrated Markdown image groups render cleanly without deck-specific paragraph hacks ([eb7b78e](https://github.com/ajfisher/presso/commit/eb7b78ed9fcef16e88f1a6097ef5116a3172d869))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.2.0 to ^0.3.0

## [0.2.0](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.1.4...@ajfisher/presso-runtime-v0.2.0) (2026-05-22)


### Features

* **editing:** add tabbed local editor UI with layout picker and source writeback ([3e8ee69](https://github.com/ajfisher/presso/commit/3e8ee6999647c125bed9f2efa5247c78192f63d2))
* **editing:** create slides in single-file decks ([31f60c3](https://github.com/ajfisher/presso/commit/31f60c3254cb3860bf9aa7bcf8876d1062f8f635))
* **editing:** support single-file writeback ([c1ebc00](https://github.com/ajfisher/presso/commit/c1ebc001d54115834049035e049eda4401c627ca))


### Bug Fixes

* **editing:** keep created slide editor pending across reloads ([4696aa7](https://github.com/ajfisher/presso/commit/4696aa767cd7bac12ba64efe5f48d53b55695b94))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.1.4 to ^0.2.0

## [0.1.4](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.1.3...@ajfisher/presso-runtime-v0.1.4) (2026-05-21)


### Miscellaneous Chores

* **@ajfisher/presso-runtime:** Synchronize Presso packages versions


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.1.3 to ^0.1.4

## [0.1.3](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.1.2...@ajfisher/presso-runtime-v0.1.3) (2026-05-21)


### Bug Fixes

* **release:** use npm trusted publishing ([0ae4be8](https://github.com/ajfisher/presso/commit/0ae4be80dc2af07a8816a097fc96f0d91c043cf5))
* **release:** use npm trusted publishing ([6ca3b2c](https://github.com/ajfisher/presso/commit/6ca3b2c81ac97703db676865f5fd0ca9e05e6f11))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.1.2 to ^0.1.3

## [0.1.2](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.1.1...@ajfisher/presso-runtime-v0.1.2) (2026-05-21)


### Features

* add presentation shortcuts ([89cc3c9](https://github.com/ajfisher/presso/commit/89cc3c933e8f83c65b35948675ccd2cdcf8c89e9))
* add release readiness workflow ([34df543](https://github.com/ajfisher/presso/commit/34df5436c19047e28b1b68c676dacc1f5fe0480d))
* **controller:** add synced phone controller ([4012976](https://github.com/ajfisher/presso/commit/4012976f889afdf2b1d025ccc182c778da69b189)), closes [#19](https://github.com/ajfisher/presso/issues/19)
* **export:** add PDF layout exports ([f74121b](https://github.com/ajfisher/presso/commit/f74121bccf342bd010e18dea79d4d29b6b5273ce))
* **export:** add transcript profiles ([9db250d](https://github.com/ajfisher/presso/commit/9db250d6b6a2715001b636414db47ea001727f8e))
* **export:** add transcript profiles ([9e08276](https://github.com/ajfisher/presso/commit/9e082765c9af2cb6ce926d69ae48703464de3e93))
* **release:** add release readiness workflow ([1bf3077](https://github.com/ajfisher/presso/commit/1bf307794b1b65bf7ce063946b5101f07d146934))
* **runtime:** add first and last slide shortcuts ([16b9c6f](https://github.com/ajfisher/presso/commit/16b9c6f86ba5a95774df29c9f68fa3e82df986f3)), closes [#46](https://github.com/ajfisher/presso/issues/46)
* **runtime:** add presenter teleprompter ([4f353f9](https://github.com/ajfisher/presso/commit/4f353f9d8cb8c4cd7ccbe6f6cb365df4289d9312))
* **runtime:** add printable speaker layouts ([4f96e99](https://github.com/ajfisher/presso/commit/4f96e99c20a33fb8d88ff74a517ac07bf57d650c))
* **runtime:** add starter layout coverage ([adc0f15](https://github.com/ajfisher/presso/commit/adc0f15aac5eb4a706ffc0de6de2b2b771e14a05)), closes [#11](https://github.com/ajfisher/presso/issues/11)
* **runtime:** compact presenter control surface ([0be15a4](https://github.com/ajfisher/presso/commit/0be15a4f6d02b0c4142188246b961300622e6a73))
* **runtime:** group presenter controls ([9f320eb](https://github.com/ajfisher/presso/commit/9f320ebb6d5cebe86a4d32d99372efc9e21b36c1))
* **runtime:** improve presenter rehearsal view ([a6e5f81](https://github.com/ajfisher/presso/commit/a6e5f81dcbc23427729890086a3e7a382213ba12)), closes [#18](https://github.com/ajfisher/presso/issues/18)
* **runtime:** refine presenter utility controls ([d689627](https://github.com/ajfisher/presso/commit/d6896270174f71e4e18a8b9781845057976e33a9))
* **runtime:** refine teleprompter pace and progress ([4921faa](https://github.com/ajfisher/presso/commit/4921faadf39e63b139586d01c1d9ae0a3ac1bf71))
* scaffold presso workspace ([b62551f](https://github.com/ajfisher/presso/commit/b62551fe6dce9e66a7c059a2739692812f3766f2))


### Bug Fixes

* **runtime:** auto-hide presentation controls ([0a44df2](https://github.com/ajfisher/presso/commit/0a44df2f3a545efc8ab2147a959d7ab2514f9e40)), closes [#43](https://github.com/ajfisher/presso/issues/43)
* **runtime:** constrain deck viewport sizing ([42fb235](https://github.com/ajfisher/presso/commit/42fb23534620dc8040e965c815e356bf49bfb982)), closes [#37](https://github.com/ajfisher/presso/issues/37)
* **runtime:** correct presentation progress interpolation ([50d607c](https://github.com/ajfisher/presso/commit/50d607c8d9bf49cb68f729b9dafa56210577636d)), closes [#42](https://github.com/ajfisher/presso/issues/42)
* **runtime:** harden controller route scoping ([1af5e24](https://github.com/ajfisher/presso/commit/1af5e2430aa111a95171f3e1f61694276a3fade7))
* **runtime:** harden public notes and assets ([689281b](https://github.com/ajfisher/presso/commit/689281b56a4618b4834ae60d136b50dd3b28ef21))
* **runtime:** inherit presenter slide count sizing ([66e9ac3](https://github.com/ajfisher/presso/commit/66e9ac3b7a86c66ceeb04ee97e82f90f97e21d2a))
* **runtime:** keep presenter previews visible ([b9921fb](https://github.com/ajfisher/presso/commit/b9921fb297c7ec539507b052cf6949696648c86e))
* **runtime:** match presenter preview letterboxing ([bd437b3](https://github.com/ajfisher/presso/commit/bd437b335032235063db3c1c483106ba27e95010))
* **runtime:** report teleprompter progress precisely ([34430ac](https://github.com/ajfisher/presso/commit/34430acbedad321e97f68c9d0b8817f936f404e4))
* **runtime:** scale presenter slide previews ([fdf7671](https://github.com/ajfisher/presso/commit/fdf7671f660d03f131689f7aa4eed14e7bf75ebd))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.1.1 to ^0.1.2

## [0.1.1](https://github.com/ajfisher/presso/compare/@ajfisher/presso-runtime-v0.1.0...@ajfisher/presso-runtime-v0.1.1) (2026-05-21)


### Features

* add presentation shortcuts ([89cc3c9](https://github.com/ajfisher/presso/commit/89cc3c933e8f83c65b35948675ccd2cdcf8c89e9))
* add release readiness workflow ([34df543](https://github.com/ajfisher/presso/commit/34df5436c19047e28b1b68c676dacc1f5fe0480d))
* **controller:** add synced phone controller ([4012976](https://github.com/ajfisher/presso/commit/4012976f889afdf2b1d025ccc182c778da69b189)), closes [#19](https://github.com/ajfisher/presso/issues/19)
* **export:** add PDF layout exports ([f74121b](https://github.com/ajfisher/presso/commit/f74121bccf342bd010e18dea79d4d29b6b5273ce))
* **export:** add transcript profiles ([9db250d](https://github.com/ajfisher/presso/commit/9db250d6b6a2715001b636414db47ea001727f8e))
* **export:** add transcript profiles ([9e08276](https://github.com/ajfisher/presso/commit/9e082765c9af2cb6ce926d69ae48703464de3e93))
* **release:** add release readiness workflow ([1bf3077](https://github.com/ajfisher/presso/commit/1bf307794b1b65bf7ce063946b5101f07d146934))
* **runtime:** add first and last slide shortcuts ([16b9c6f](https://github.com/ajfisher/presso/commit/16b9c6f86ba5a95774df29c9f68fa3e82df986f3)), closes [#46](https://github.com/ajfisher/presso/issues/46)
* **runtime:** add presenter teleprompter ([4f353f9](https://github.com/ajfisher/presso/commit/4f353f9d8cb8c4cd7ccbe6f6cb365df4289d9312))
* **runtime:** add printable speaker layouts ([4f96e99](https://github.com/ajfisher/presso/commit/4f96e99c20a33fb8d88ff74a517ac07bf57d650c))
* **runtime:** add starter layout coverage ([adc0f15](https://github.com/ajfisher/presso/commit/adc0f15aac5eb4a706ffc0de6de2b2b771e14a05)), closes [#11](https://github.com/ajfisher/presso/issues/11)
* **runtime:** compact presenter control surface ([0be15a4](https://github.com/ajfisher/presso/commit/0be15a4f6d02b0c4142188246b961300622e6a73))
* **runtime:** group presenter controls ([9f320eb](https://github.com/ajfisher/presso/commit/9f320ebb6d5cebe86a4d32d99372efc9e21b36c1))
* **runtime:** improve presenter rehearsal view ([a6e5f81](https://github.com/ajfisher/presso/commit/a6e5f81dcbc23427729890086a3e7a382213ba12)), closes [#18](https://github.com/ajfisher/presso/issues/18)
* **runtime:** refine presenter utility controls ([d689627](https://github.com/ajfisher/presso/commit/d6896270174f71e4e18a8b9781845057976e33a9))
* **runtime:** refine teleprompter pace and progress ([4921faa](https://github.com/ajfisher/presso/commit/4921faadf39e63b139586d01c1d9ae0a3ac1bf71))
* scaffold presso workspace ([b62551f](https://github.com/ajfisher/presso/commit/b62551fe6dce9e66a7c059a2739692812f3766f2))


### Bug Fixes

* **runtime:** auto-hide presentation controls ([0a44df2](https://github.com/ajfisher/presso/commit/0a44df2f3a545efc8ab2147a959d7ab2514f9e40)), closes [#43](https://github.com/ajfisher/presso/issues/43)
* **runtime:** constrain deck viewport sizing ([42fb235](https://github.com/ajfisher/presso/commit/42fb23534620dc8040e965c815e356bf49bfb982)), closes [#37](https://github.com/ajfisher/presso/issues/37)
* **runtime:** correct presentation progress interpolation ([50d607c](https://github.com/ajfisher/presso/commit/50d607c8d9bf49cb68f729b9dafa56210577636d)), closes [#42](https://github.com/ajfisher/presso/issues/42)
* **runtime:** harden controller route scoping ([1af5e24](https://github.com/ajfisher/presso/commit/1af5e2430aa111a95171f3e1f61694276a3fade7))
* **runtime:** harden public notes and assets ([689281b](https://github.com/ajfisher/presso/commit/689281b56a4618b4834ae60d136b50dd3b28ef21))
* **runtime:** inherit presenter slide count sizing ([66e9ac3](https://github.com/ajfisher/presso/commit/66e9ac3b7a86c66ceeb04ee97e82f90f97e21d2a))
* **runtime:** keep presenter previews visible ([b9921fb](https://github.com/ajfisher/presso/commit/b9921fb297c7ec539507b052cf6949696648c86e))
* **runtime:** match presenter preview letterboxing ([bd437b3](https://github.com/ajfisher/presso/commit/bd437b335032235063db3c1c483106ba27e95010))
* **runtime:** report teleprompter progress precisely ([34430ac](https://github.com/ajfisher/presso/commit/34430acbedad321e97f68c9d0b8817f936f404e4))
* **runtime:** scale presenter slide previews ([fdf7671](https://github.com/ajfisher/presso/commit/fdf7671f660d03f131689f7aa4eed14e7bf75ebd))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @ajfisher/presso-core bumped from ^0.1.0 to ^0.1.1
