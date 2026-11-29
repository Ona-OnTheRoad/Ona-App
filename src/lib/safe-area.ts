/**
 * Top inset of the device's status area (notch / Dynamic Island) when the app
 * runs full-screen as an installed PWA (viewport-fit=cover). 0 in a normal
 * browser tab and on devices without a cut-out.
 *
 * `position: fixed` is measured from the top of the screen and ignores the
 * phone shell's padding-top, so a fixed element pinned to the top (the snackbar
 * host) must add this itself or it renders BEHIND the Dynamic Island.
 */
export const SAFE_AREA_TOP = "env(safe-area-inset-top, 0px)";

/** CSS length: the safe-area inset plus a gap, e.g. `calc(env(safe-area-inset-top, 0px) + 16px)`. */
export function belowSafeAreaTop(gap: string): string {
  return `calc(${SAFE_AREA_TOP} + ${gap})`;
}

/**
 * For things pinned to the top INSIDE the phone shell (position: absolute in
 * `main`). The shell already pads normal screens below the status area, so only
 * edge-to-edge screens (`#ona-phone[data-edge-top]`) need the inset added; the
 * `--ona-edge-inset` variable in globals.css is 0 on normal screens and the
 * device inset on edge-to-edge ones. Never double-pads.
 */
export function belowEdgeInset(gap: string): string {
  return `calc(var(--ona-edge-inset, 0px) + ${gap})`;
}
