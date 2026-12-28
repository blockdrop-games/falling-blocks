# Falling Blocks

A falling-block puzzle game that runs in the browser. There is nothing to install or build.

**Play:** double-click `index.html`.

| Key | Action |
| --- | --- |
| ← → | Move |
| ↑ or X | Rotate right |
| Z | Rotate left |
| ↓ | Soft drop |
| Space | Hard drop |
| C or Shift | Hold |
| P or Esc | Pause |
| R | Restart |
| M | Sound on or off |

On a touch screen: swipe sideways to move, tap to rotate, drag down for a soft drop, flick down
for a hard drop, tap the Hold box to hold. Pause and Sound have buttons.

The level goes up every 10 lines and the pieces fall faster. The browser remembers the best score.

## Files

- `engine.js`: the rules (pieces, rotation, scoring, levels)
- `ui.js`: drawing, keyboard, touch and game loop
- `music.js`: the sound effects and the music, the folk song "Korobeiniki", synthesized in the browser (no audio files)
- `qr.svg`: QR code of the public address, shown on computers so a phone can open the game
- `engine.test.js`, `music.test.js`: tests, run with `node --test` (Node 18 or later)
