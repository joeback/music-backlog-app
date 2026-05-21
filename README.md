# Music Inbox

Small local app for collecting incoming music links into one place.

## What it does

- Accepts pasted `http` or `https` music links.
- Fetches the page and tries to extract:
  - title
  - artist
  - label
  - release date
  - generalized genre tags
  - `DJable` when the detected genre looks electronic
- Keeps an `unheard` inbox and a `heard` list.
- Allows rescanning and manual edits when the source metadata is incomplete.

## Run it

```bash
npm start
```

Then open [http://localhost:3000](http://localhost:3000).

For quicker reopening on macOS, double-click [start-music-inbox.command](/Users/joeback/Documents/Codex/2026-05-21/i-want-to-build-a-small/start-music-inbox.command).

## Notes

- Your links are already persisted between sessions in [data/music-inbox.json](/Users/joeback/Documents/Codex/2026-05-21/i-want-to-build-a-small/data/music-inbox.json). Closing the browser does not clear them.
- Metadata quality depends on the source page. Bandcamp, SoundCloud, Spotify pages, and pages with JSON-LD or Open Graph metadata tend to work better.
- Genre detection is heuristic and intentionally broad rather than niche.
- Data is stored in [data/music-inbox.json](/Users/joeback/Documents/Codex/2026-05-21/i-want-to-build-a-small/data/music-inbox.json).
