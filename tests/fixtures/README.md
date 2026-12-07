# Screenshot regression fixtures

Original RuneScape screenshots supplied for icon extraction regression tests. These are unannotated source captures, not the app's detection overlays.

| Fixture | Purpose |
| --- | --- |
| toolbelt.png | 10 frames, 40×40, 45-pixel horizontal pitch |
| bank.png | 7 unframed items with quantity labels |
| preset.png | Preserve existing inventory-template output |
| inventory.png | 6 native Grand Exchange (GE) slots, 38×34 |
| ge.png | Compact GE result screenshot with textured panel, drop shadow, and left UI rail |
| skill-guide.png | 8 frames, 33×32, 41-pixel vertical pitch; layered background |
| prayer-book.png | Preserve existing book output and circular artwork |
| spell-book.png | 9 independent 32×32 frames, 43px columns and 34px rows |
| ability-book.png | 10 independent 32×32 frames, including a new row after the section heading |

Run `npm test` from the repository root. Pixel baselines exclude PNG encoding, and geometry tests include source images translated within larger canvases.
