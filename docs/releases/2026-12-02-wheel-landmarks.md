# Two-driver landmark review

The comparison entry has three paths. The Wuhan sample needs no files. For
personal onboards, select two local videos from the same circuit and direction;
the footage and the gate notebook stay in the browser. A pair of XRK sessions
unlocks the existing six-step telemetry workflow but is not required to compare
visible crossings. Camera GPS, when usable, is not a substitute for a wheel mark.

## Reading a gate

Use a fixed ground feature and the same visible wheel on both passes. A distant
sightline can identify the bend, but is not the same ground crossing for two
camera mounts. Elapsed time is the difference between each driver's own end and
start marks; compare cumulative advantage from a common start rather than adding
split uncertainty. A dark or hidden tyre can make line choice unknowable even
when two later gates can still be timed.

The published cuts contain anonymous silent picture only. Marked tyre and paint
segments are image observations on particular frames, not calibrated steering,
body yaw or distances to the track limit. Do not use a split or one observed
pass as a causal setup or coaching recommendation. Manually selected starts and
their half-second uncertainty are independent of this notebook.

## Verification

Run `pnpm run test:video-comparison` for model, rendering and media checks.
With the site running, set `QA_ORIGIN` to the loopback preview or the fixed
public origin and run `node --test tests/published-wheel.browser.mjs` for decoded
video, driver switching, dark-footage abstention and gate playback at two widths.
Neither check requires a private source recording.
