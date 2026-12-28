# Opus Eyes starter kit

Point your phone at anything, Claude Opus 5.6 tells you what it is.

```
npm install
npm run setup
npm run demo        # works without a key
```
Open http://localhost:8787. Then put your key from https://platform.claude.com into `.env` and run `npm start`.

- `web/` phone web app
- `ios/OpusEyes.xcodeproj` iPhone app, needs a Mac with Xcode 16 or newer and iOS 17 or newer
- `server/` the small server that keeps your key
- `CLAUDE.md` tells Claude Code how to work on this project

Your scans send one still picture to your own server and from there to the Claude API. Nothing is saved.
Object detector: MediaPipe and EfficientDet-Lite0 by Google, Apache 2.0.
