# Falling Blocks

A falling-block puzzle game that runs in the browser. There is nothing to install or build.

**Play:** double-click `index.html`, then choose one of the six games:
one player, two players on one board, two players on two boards, two players on two devices,
against the computer, or one player with tips.

## One player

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

## Two players

**One board:** two blocks fall at the same time on one wider field. The players are a team: they clear lines
together and share the score. Falling blocks cannot pass through each other, and the numbers on
them show whose they are.

**Two boards:** each player has a board and a score, side by side in the same window. Both get the
same blocks in the same order. The last one still playing wins.

Clearing 2, 3 or 4 lines at once sends 1, 2 or 4 grey rows to the other board. A red bar at the
side of a board and a warning sound tell of rows on their way. Clearing 2 or more lines cancels them; otherwise they push
the stack up when a block lands without clearing a line.

The keys are the same in both games:

| Action | Player 1 | Player 2 |
| --- | --- | --- |
| Move | A D | ← → |
| Rotate | W | ↑ |
| Soft drop | S | ↓ |
| Hard drop | Space | / |
| Hold | Q | . |

P or Esc pauses and M turns the sound on or off. R restarts, but only while paused or after the game.

## Against the computer

Your board is the large one; the computer's is in the small frame. The rules are those of the game
with two boards, with the one-player keys. There are four levels:

| Level | How it plays |
| --- | --- |
| Easy | slow, and often picks a poor place |
| Medium | faster, with a few mistakes |
| Hard | about two blocks a second, always its best move |
| Expert | a little faster, also plans with the next blocks and uses Hold |

The computer uses the same moves as a person and gets the same blocks. Below Expert it does not look
at the next block and never uses Hold. Speed and mistakes are set in `LEVELS` in `bot.js`.

"Watch the computer play" on the start screen opens `watch.html`: all levels play at the same time, with the same blocks, and
their results are shown below the boards.

## One player with tips

The one-player game with help: white dashed cells show where the computer's Expert level would put the
block. If Hold would be better still, the board says so and the Hold box gets a white dashed frame.
The tips only show places with a clear way down, not those under an overhang.
T or the Tips button switches the tips off and on. At the end you see how many you followed. Scores
made with help do not count as the best score.

## Two devices

Each player uses their own phone, tablet or computer and sees the other board in a small frame.
Choose "2 players, two devices", then scan the QR code with the other device, share the link or type
the code there. The rules are those of the game with two boards, and each player has the
one-player keys. Pausing stops both players.

This needs the internet. The public [PeerJS](https://peerjs.com) service introduces the devices to
each other. After that they talk directly, or through its relay if they cannot reach each other, so
each device can learn the other one's IP address. No account is needed, and the game stores nothing
about the other player.

## Top 10

The ten best scores of the one-player game, from everyone, with a nickname. They are kept in a
Firestore database of the Firebase project named in `CONFIG` in `scores.js`; without one the
feature is hidden. `firestore.rules` holds the rules of the database. The game itself reports the
score, so somebody with the skills can send a false one; the owner can delete entries in the
Firebase console.

## Touch screens

With two players, player 1 uses the left half of the screen and player 2 the right half.
On a touch screen: swipe sideways to move, tap to rotate, drag down for a soft drop, flick down
for a hard drop, tap the Hold box to hold. Pause and Sound have buttons.

Clearing two or more lines at once sets off fireworks, unless the device is set to reduce motion.

The level goes up every 10 lines and the pieces fall faster. The last button on the start screen, or
L, changes that to "Level: stays at 1": then every game stays at level 1, for the computer too.
With two devices, the one that opens the game decides. The browser remembers the choice and the best
score, which is a separate one for each of the two.

## Files

- `engine.js`: the rules (pieces, rotation, scoring, levels)
- `bot.js`: the computer opponent and the tips
- `watch.html`, `watch.js`: the page to watch the computer and compare its levels
- `net.js`: the connection between two devices and the messages they send
- `scores.js`, `firestore.rules`: the worldwide top 10 and its database rules
- `lib/`: PeerJS 1.5.5 and qrcode-generator 2.0.4, both under the MIT license, loaded only for two devices
- `ui.js`: drawing, keyboard, touch and game loop
- `fireworks.js`: the fireworks for two or more lines at once
- `music.js`: the sound effects and the music, the folk song "Korobeiniki", synthesized in the browser (no audio files)
- `qr.svg`: QR code of the public address, shown on computers so a phone can open the game
- `engine.test.js`, `bot.test.js`, `fireworks.test.js`, `watch.test.js`, `music.test.js`, `net.test.js`, `scores.test.js`: tests, run with `node --test` (Node 18 or later)
