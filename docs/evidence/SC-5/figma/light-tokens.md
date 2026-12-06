# Momentum colour tokens, Dark and Light (read-only extraction)

Source: Figma file wukPwvkAsdpqByti0HNdDs, `get_variable_defs` on the swatch frames "Colour · Dark (default)" (16:55) and "Colour · Light" (16:200) on page 01 System, read-only, 6 Dec 2026. The tool resolves a frame in the mode the frame is in, so the two columns come from two frames, not from one call. Tokens the swatch frames do not use may be missing. `card` is `surfaceContainer`, `text primary` is `onSurface`, `text secondary` is `onSurfaceVariant` (the collection has no tokens named card or text).

This table is a record of Light values only. It is not a Figma Light render of any A-xx screen: no such render exists (see ../README.md).

| token                             | Dark    | Light   |
| --------------------------------- | ------- | ------- |
| surface (background)              | #0e0f0a | #fefcf4 |
| surfaceLow                        | #13140f | #fbf9f1 |
| surfaceContainer (card)           | #191a15 | #f5f4ea |
| surfaceHigh                       | #1f201a | #efeee4 |
| surfaceHighest                    | #252620 | #e9e9de |
| surfaceBright                     | #2b2d26 | #fefcf4 |
| onSurface (text primary)          | #fbf9f1 | #383833 |
| onSurfaceVariant (text secondary) | #acaba4 | #65655e |
| outline                           | #76766f | #81817a |
| outlineVariant                    | #484843 | #bab9b2 |
| primary (accent)                  | #cafd00 | #556d00 |
| onPrimary                         | #516700 | #ffffff |
| primaryContainer                  | #cafd00 | #cafd00 |
| onPrimaryContainer                | #495e00 | #495e00 |
| secondaryContainer                | #414b24 | #dce8b4 |
| onSecondaryContainer              | #cad6a3 | #4c562e |
| tertiary                          | #cafd00 | #556d00 |
| tertiaryContainer                 | #414b24 | #dce8b4 |
| onTertiaryContainer               | #cad6a3 | #4c562e |
| error                             | #ff716c | #b31b25 |
| errorContainer                    | #9f0519 | #fb5151 |
| onErrorContainer                  | #ffa8a3 | #570008 |
| data/train, data/fuel, data/gold  | #cafd00 | #556d00 |
| data/streak                       | #acaba4 | #65655e |
| data/streakContainer              | #252620 | #e9e9de |
| data/goldContainer                | #414b24 | #dce8b4 |
| data/onGoldContainer              | #cad6a3 | #4c562e |
| coach/ink                         | #cdbdff | #6745c7 |
| coach/container                   | #1f201a | #efeee4 |
| coach/onContainer                 | #fbf9f1 | #383833 |
| coach/outline                     | #8f74f0 | #9b7bff |
| gym/brand                         | #c8262b | #c1121f |

What the build's Light captures show against this table: page background `#fefcf4`, headings `#383833`, accent button fill the lime `#cafd00` (primaryContainer, the same in both modes), tonal buttons `#dce8b4`. That matches the table by eye; I did not measure pixels.

The pixel measurement was done later by `tools/light-token-check.py` (output in `light-token-check.txt`, one level up from this folder): 0 token differences and 141 of 141 pixel rows within 2 of 255 per channel.
