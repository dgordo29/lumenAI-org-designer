# Motion (HIG)
Source: https://developer.apple.com/design/human-interface-guidelines/motion
Source: https://developer.apple.com/design/human-interface-guidelines/accessibility
Retrieved: 2026-12-11

HIG Motion change log: Liquid Glass guidance added September 9, 2025.

## Context
- System components already include motion and adapt it to accessibility settings and input method.
  Liquid Glass motion is more emphatic for direct touch and more subdued for a trackpad.

## Best practices
- **Add motion purposefully**; gratuitous animation distracts and can cause physical discomfort.
- **Make motion optional.** Never use motion as the only way to convey important information;
  supplement with haptics and audio (on the web: text and live-region announcements).

## Feedback motion
- **Realistic motion that follows gestures**: a view revealed by sliding down should not be dismissed
  by sliding sideways.
- **Brief and precise** feedback animations feel lightweight and communicate better.
- **Avoid motion on frequent interactions** in apps; the system already animates standard elements.
- **Let people cancel motion**; don't make people wait for an animation, especially a repeated one.
- Animated symbols are fine where they make sense.

## Games / performance (for reference)
- Steady 30–60 fps feels smooth; let people trade visual effects for performance or battery.

## visionOS notes that generalize
- Avoid motion in the periphery; avoid sustained oscillation (people are very sensitive to about 0.2 Hz).
- Use fades to relocate objects when the movement itself carries no meaning.

## Reduce Motion (from HIG Accessibility)
When Reduce Motion is on, reduce automatic and repetitive animations, including zooming, scaling and
peripheral motion. Apple's techniques:
- tighten springs to reduce bounce
- track animations directly with gestures
- don't animate depth changes on the z-axis
- replace x/y/z transitions with **fades**
- **avoid animating into and out of blurs**

## What this means for LumenAI
- Motion tokens (LumenAI values, not Apple's): `--motion-fast: 150ms`, `--motion-base: 240ms`,
  `--ease-standard: cubic-bezier(0.2, 0, 0, 1)`. Sheet open uses base; button press feedback uses fast.
- The five-step run progress must be readable with no animation at all: each step shows a text status
  (Waiting / Working / Done / Couldn't finish) and an icon; the moving indicator is decoration.
- Under `prefers-reduced-motion: reduce`: sheets fade instead of sliding; the tab bar does not shrink on
  scroll; no blur transitions (glass appears at full blur immediately, per "avoid animating into and out
  of blurs"); spinners become a static icon plus "Working…" text.
- No looping or pulsing glow on glass surfaces; a progress shimmer, if any, stops under reduced motion.
- Nothing blocks input while it animates; a tap during a sheet transition is honored.
