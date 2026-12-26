# User settings

Edit these variables near the top of `src/styling.css` (or directly in Anki's **Cards… → Styling** editor).
Quoted values are required because the template reads them through JavaScript.

## `theme`

Selects the color palette for card surfaces, text, links, and tone colors.

- `"default"` (default) — classic Lapis Chinese light/dark palette with Pleco tone colors
- `"catppuccin"` — adaptive Catppuccin (**Latte** in light mode, **Mocha** in night mode)
- `"catppuccin-latte"` — Catppuccin Latte (pastel light)
- `"catppuccin-frappe"` — Catppuccin Frappé (subdued medium-dark; `"catppuccin-frappé"` also accepted)
- `"catppuccin-macchiato"` — Catppuccin Macchiato (rich dark)
- `"catppuccin-mocha"` — Catppuccin Mocha (deep dark)
- `"catppuccin-frappe-auto"` — adaptive Catppuccin (**Latte** in light mode, **Frappé** in night mode)
- `"catppuccin-macchiato-auto"` — adaptive Catppuccin (**Latte** in light mode, **Macchiato** in night mode)

## `main-picture-position`

Controls the desktop position of `Picture` relative to the vocabulary header.

- `"right"` (default)
- `"left"`
- `"alt"` — moves it next to the sentence

Use `mobile-main-picture-position` for mobile.

## `sentence-position`

Controls whether the sentence appears above or below the definition box.

- `"above"` (desktop default)
- `"below"`

Use `mobile-sentence-position` for mobile.

## `audio-buttons`

Controls the placement of the replay buttons.

- `"header"` (desktop default)
- `"fixed"`
- `"alt"` — places them with the sentence

Use `mobile-audio-buttons` for mobile.

## `nsfw-blur-contained`

- `"off"` (default) — blur may extend outside the image box
- `"on"` — clips the blur to the image box

Images are blurred when the note has an `NSFW`, `nsfw`, or `Nsfw` tag.

## `open-misc-info`

- `"off"` (default)
- `"on"` — opens the `MiscInfo` details block automatically

## `glossary-separator`

- `"off"` (default)
- `"on"` — draws separators between dictionary entries

## `tone-coloring`

- `"on"` (default) — colors vocabulary, reading syllables, and matching bold sentence words by tone
- `"off"` — disables automatic tone coloring

## `script-variants`

- `"on"` (default) — displays the Simplified/Traditional counterpart row below the expression
- `"off"` — hides the counterpart row

## `default-script`

Controls the language/glyph variant used for Chinese text on the front and back of cards.

- `"auto"` (default) — detects Simplified (`zh-Hans`) or Traditional (`zh-Hant`) automatically
- `"zh-Hans"` — forces Simplified glyphs
- `"zh-Hant"` — forces Traditional glyphs

## `jitendex-format`

Retained from upstream Lapis for compatible structured glossary data. Use `"full"`
or `"minimal"`; the latter can be combined with space-separated flags:
`no-tags`, `no-sentence`, `no-forms`, `no-xref`, and `no-img`.

## Tone colors

The ten `--light-mode-tone-*` and `--dark-mode-tone-*` variables control the five
Mandarin tones. Changing them does not affect parsing or field data.

The same palette colors the vocabulary heading, Pinyin or Zhuyin pronunciation
syllables, and matching bold vocabulary in both sentence layouts. Pronunciation
tone marks and Pinyin tone numbers take the syllable's color; separators retain
their normal color. Character variant rows keep their existing subdued color.

Pinyin dot-below annotations (`U+0323`), as in `yị̄dìng` and `bụ̀dàn`, and
minus-sign-below annotations (`U+0320`), as in `yī̠qǐ`, are supported and
preserved in the displayed reading. Colors follow the written tone marks
(tone 1 for `yị̄` and `yī̠`, tone 4 for `bụ̀`); no tone sandhi is calculated.
Combining marks must stay attached to the preceding letter, not begin a syllable.

For erhua, a suffix `r`, `r5`, or `r0` aligned with 儿 or 兒 uses the neutral
color, including on cards teaching just the suffix 儿 or 兒. For example,
`yī huì r`, `yīhuìr`, and `yi1hui4r5` all color 一会儿
as 1, 4, 5. In `huar1` the final digit marks the entire written syllable,
so the reading takes tone 1 while 花儿 receives colors 1 and 5. Independent
`ér` retains its written tone, as in `nǚ ér` for 女兒.

Pinyin and Mandarin Zhuyin are detected automatically from `ExpressionReading`;
no setting or extra field is needed. Zhuyin accepts `ˉ ˊ ˇ ˋ ˙`, with an omitted
mark meaning first tone. Neutral `˙` can precede a syllable or follow it when
unambiguous. Separate syllables with spaces when necessary (for example,
`ㄇㄚ ˙ㄇㄚ`). Coloring requires an unambiguous mapping to the Han characters.
Numeric Zhuyin tones and non-Mandarin Bopomofo
extensions are unsupported.

## Character variants

`--pc-back-variant-font-size` and `--mobile-back-variant-font-size` control the
smaller Simplified/Traditional counterpart shown below the expression.

`--font-serif` is the Simplified Chinese serif stack and `--font-sans` is the
Simplified Chinese sans-serif stack used for definitions and UI.
`--font-serif-hant` and `--font-sans-hant` are the corresponding Traditional
Chinese stacks used when the primary expression or counterpart has
`lang="zh-Hant"`.
