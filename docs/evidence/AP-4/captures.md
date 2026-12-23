# AP-4 captures

Method: a temporary Jest test (`capture.test.tsx.txt`, run from `src/features/training/body-map/__tests__/`) rendered the
real `BodyMap` component and wrote the `d`, fill, fill opacity and stroke it passes to each `Path` into SVG files, with
the Momentum palette; `qlmanage -t -s 1800` rasterised them on macOS. No device or release build was used, so these show
geometry, region mapping and colours, not on-device layout.

| File | Shows |
|---|---|
| `muscles-dark.png`, `muscles-light.png` | Each of the 21 catalogue muscles lit alone, front and back |
| `examples-dark.png`, `examples-light.png` | Main and secondary (D-02, E-08), three strengths for a period (G-05), Full body |
