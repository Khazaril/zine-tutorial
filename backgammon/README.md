# Backgammon

A complete backgammon game for iPhone, iPad and desktop browsers. It is a Progressive Web App:
plain HTML, CSS and JavaScript with no build step and no dependencies.

## Features
- Play the computer (Easy / Normal / Hard) or a friend on the same device (pass and play).
- Full rules: entering from the bar, hitting, bearing off, doubles played four times,
  "use both dice if you can" and "play the larger die" rules, gammons and backgammons.
- Tap a checker, then tap a glowing point. Moves that use both dice are offered in one tap.
  Your turn passes by itself once your last die is played, after a short pause in which you can still tap Undo.
- The board turns vertical on portrait phones and moves the panels to the sides on landscape phones.
- The game and score are saved automatically. Close the app and pick up where you left off.
- Works offline once installed.

## Install on iPhone / iPad
Host the `backgammon/` folder on any HTTPS site (GitHub Pages works), open it in Safari, tap
**Share → Add to Home Screen**. It launches full-screen with its own icon.

## Files
- `engine.js`: rules, move generation and the computer player (no DOM; also runs in Node).
- `app.js`: board rendering (SVG), input, animation, game flow, save/restore.
- `index.html`, `style.css`: layout.
- `manifest.webmanifest`, `sw.js`, `icons/`: install and offline support.

## Tests
    node backgammon/tests/engine.test.js

To rebuild the single-file version (`backgammon-standalone.html`) after changes:

    python3 backgammon/build-standalone.py

The tests check the rules edge cases and runs self-play games that check checker counts and legal moves.
