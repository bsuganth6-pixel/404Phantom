# The Last Transmission — Arrival Intro v4

A standalone custom 404 experience for the haX.baby project. Visitors first see a cinematic 404 arrival screen, then enter the existing interactive transmission receiver on the **same URL**.

## What's included

```text
package/
├── README.md
├── QA-REPORT.md
└── public/
    ├── 404.html
    ├── 404.css
    ├── 404.js
    └── 404-assets/
        ├── favicon.svg
        ├── noise.svg
        ├── planet.svg
        ├── portal.svg
        └── receiver.svg
```

## Integrate into the existing project

1. Extract this archive.
2. Copy the contents of its `public/` directory into the existing repository's `public/` directory.
3. Merge the files; do not delete unrelated assets already in `public/`.
4. Preserve your existing React/Vite homepage, `src/`, `package.json`, and valid routes.
5. Run the production build configured by your full project.

For a standard Vite project, the contents of `public/` are copied to the root of the build output. Confirm that your build includes:

```text
dist/
├── 404.html
├── 404.css
├── 404.js
└── 404-assets/
    ├── favicon.svg
    ├── noise.svg
    ├── planet.svg
    ├── portal.svg
    └── receiver.svg
```

## Arrival experience

- The requested missing path gets a path-derived station ID.
- The 404 arrival panel presents the signal and 404.4 MHz carrier.
- A portal expansion reveals the existing receiver experience without an external redirect.
- Typical handoff starts at about 1.9 seconds and finishes its fade shortly afterward.
- `Skip Intro` reveals the receiver immediately.
- The main content is inert and hidden from assistive technology while the intro is active.
- If the visitor has focused the Skip button and the intro finishes automatically, focus moves to the main experience.
- Reduced-motion preference bypasses the intro at load; enabling reduced motion during the intro completes it immediately.
- The Skip button and reduced-motion bypass still work if the main 404 JavaScript fails to load. A timed fail-open is also provided.
- Short screens and landscape layouts can scroll the intro panel vertically without introducing document-level horizontal scrolling.

## Existing receiver features retained

- Exact tuning at 404.4 MHz.
- Signal strength and frequency state remain consistent.
- Replay progress is separate from RF signal strength.
- Retuning away cancels replay.
- Reset clears the active replay schedule and restores the path-derived starting frequency.
- Progressive antenna hints and cooldown.
- Optional synthesized audio, off by default, with graceful unsupported-browser handling.
- Keyboard and touch tuning, accessible fragment announcements, and reduced-motion support.

## Deployment verification still required

This is a standalone `public/` bundle, **not** the complete React/Vite repository. It does not contain `package.json`, Vite configuration, `vercel.json`, or access to your deployed Vercel project. The local browser and source checks in `QA-REPORT.md` do not prove the production routing status.

After integrating and deploying, verify:

```bash
curl -I https://YOUR-DOMAIN/
curl -I https://YOUR-DOMAIN/a-path-that-does-not-exist
curl -I https://YOUR-DOMAIN/nested/a-path-that-does-not-exist
```

Expected results: the homepage returns HTTP `200`; the root-level and nested missing paths both return HTTP `404`. Inspect existing Vercel rewrites before changing them. A broad SPA rewrite can make a visually correct 404 page return HTTP `200`.
