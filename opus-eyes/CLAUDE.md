# Opus Eyes

A live camera app. You point the phone at something and Claude Opus 5.6 names it, adds facts and draws over the picture.
Two apps, one server: `web/` runs in any phone browser, `ios/` is a native iPhone app, `server/` keeps the API key and talks to Claude.

## How it works
1. The phone follows objects itself, 12 times a second, free of charge: `web/eyes.js`, the same logic in Swift in `ios/OpusEyes/Eyes.swift`.
2. A gate waits for a sharp, still view of a NEW thing, then sends ONE small JPEG to `POST /api/scan?mode=...`.
3. `server/claude.mjs` streams the answer. `partial.mjs` reads unfinished JSON, so the name appears before the facts.
4. Modes with an `engine` get their numbers from code in `server/engines`, never from the model.
5. The answer sticks to the tracked object, or to the view through `Glue`.

## Commands
- `npm install && npm run setup` once
- `npm run demo` runs everything without a key, `npm start` uses the key from `.env`
- `npm test` must pass before you say a task is done. It needs no key.
- `npm run eval` checks the prompts on real photos in `eval/`. It costs money: ask first.

## Rules
- The API key lives only in `.env` on the server. Never put it into `web/`, `ios/`, a commit or a log.
- Use the official `@anthropic-ai/sdk`. Model `claude-opus-5-6`. It always thinks: do not send `thinking`, `temperature`, `top_p`, `top_k` or an assistant prefill. Depth is set with `output_config.effort`.
- All modes share ONE schema, `server/schema.mjs`. Changing it means a slower first scan for everybody, so add a mode, not a field.
- Schema limits of the API: every object needs `additionalProperties: false` and `required`. No `minimum`, `maximum`, `maxItems`. Sizes are fixed in `clean()`.
- Boxes are pixels of the picture that was sent, top left is 0,0.
- What must be exact is computed in code: odds, geometry, totals.
- The mushroom mode never says that something is safe to eat. Private people are never named.
- If you change `web/eyes.js`, make the same change in `Eyes.swift`, and the other way round.
- A new Swift file must also be added to the Xcode project.

## Add a mode
Add one `m(...)` line to `server/modes.mjs`: id, group, name, about, shot (`object`, `center`, `full`) and a prompt that says what title, line, facts, items and next mean in this mode. Both apps load the list from the server, so no app update is needed. Then run `npm test` and try it on three photos.

## Work with the person
They may not be a programmer. Do the work yourself, one step at a time, say what they should see on the screen, and wait until they saw it. Ask before anything that costs money or publishes something.
