# QA Report — The Last Transmission Arrival Intro v4

## Summary

- **17/17 intro and fallback browser checks passed.**
- **34/34 existing receiver/puzzle browser checks passed.**
- **51/51 browser checks passed in total.**
- JavaScript syntax, HTML structure/semantics, CSS parsing, SVG XML, asset references, and ZIP integrity passed.

The browser tests were run in headless Chromium. Some interaction tests inline the page and use data-image placeholders for decorative SVGs to make the test deterministic and independent of network access. A separate rendered screenshot was reviewed with the actual local SVG assets.

## v4 changes

1. **Keyboard focus after automatic transition:** If focus is on a control inside the intro when it becomes hidden, focus moves to the revealed main experience. Skip Intro continues to move focus immediately.
2. **Short-screen and landscape support:** The intro can scroll vertically when necessary, uses safe-area padding, and switches to a compact layout on short viewports.
3. **Live reduced-motion changes:** Enabling reduced motion while the intro is active completes the transition. A short-lived preference watcher supplements the `MediaQueryList` event for embedded browsers with inconsistent event dispatch.
4. **Document semantics:** The arrival screen is a named section/region. The page has one primary H1; the existing main content remains inert and hidden from assistive technology during the intro.
5. **No-main-JavaScript fallback:** The Skip Intro action works from the independent inline fallback even if `404.js` fails. The emergency reveal restores the main region's accessibility state and focus. Late JavaScript does not restart or re-hide the experience.

## Browser checks — intro and fallback (17/17)

- Intro is a named region; one primary H1 exists.
- Main content is inert and `aria-hidden` while the intro is active.
- Automatic transition reveals the main content and restores its accessible state.
- Automatic completion transfers focus if focus was inside the intro.
- Skip Intro reveals the page and moves focus.
- Reduced-motion preference at initial load bypasses the intro.
- Enabling reduced motion during the intro completes it and restores focus.
- Intro fits or scrolls to the Skip control at 844×390, 915×412, 667×320, 320×568, 360×640, 390×844, and 1440×900 CSS pixels.
- No document-level horizontal overflow at those tested viewports.
- The independent Skip fallback works when the main 404 script is unavailable.
- Reduced motion is respected when the main 404 script is unavailable.
- The timed fail-open restores the main region's accessible state and focus.
- A late-loading main script does not restart the intro or re-hide the page.

## Browser checks — receiver and puzzle (34/34)

- Initial page loads.
- 404.4 MHz locks exactly and reports 100% signal.
- Replay begins without changing the RF meter.
- Tuning away cancels replay and hides replay/station-log controls.
- Cancelled replay does not finish the remaining transmission or announce every fragment.
- Signal returns to the no-carrier state.
- Reset replaces the old replay schedule, hides recovered UI, restores the path-derived start frequency, and clears tracked timers.
- Reduced-motion completes a replay truthfully and reveals all four fragments.
- Reset turns optional audio off.
- Ping cooldown activates, clears, and removes completed timer IDs.
- Keyboard tuning works.
- No document-level horizontal overflow at 360, 390, 430, 768, 1024, and 1440 CSS pixels.
- No JavaScript errors or console errors in the tested main flow.
- Canvas-disabled fallback remains interactive.
- Unsupported Web Audio is communicated accessibly.
- Receiver tuning still works without Canvas or Web Audio.
- Fallback flows produce no JavaScript errors.

## Source and asset checks

- `node --check public/404.js`: passed.
- HTML parser/DOM structure: passed.
- Duplicate IDs: none.
- Exactly one primary H1: passed.
- Intro section has an accessible name; landmark/label references resolve.
- Buttons have accessible names.
- Range control has an associated label.
- Images include `alt` attributes.
- CSS parser errors: 0.
- SVG XML validation: 5/5 passed.
- All referenced local HTML/CSS assets exist.
- ZIP integrity: passed.

## Visual inspection

The arrival screen was rendered and reviewed at portrait 390×844, landscape 844×390, and compact landscape 667×320 CSS pixels. The main receiver experience was rendered and reviewed at 390×844 using the actual local SVG assets.

## Not verified

- Full React/Vite production build: the supplied archive does not contain the full repository or `package.json`.
- Live Vercel response codes: homepage HTTP `200` and unknown root/nested paths HTTP `404` must be verified after integration and deployment.
- Physical-device testing and testing with actual screen-reader software were not performed.

This report deliberately distinguishes local source/browser checks from the production deployment checks that remain outstanding.
