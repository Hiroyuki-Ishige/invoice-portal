# Animation

**Applies to:** all UI components and transitions.

- Duration **0.3s**, easing **ease-in-out**: `transition-all duration-300 ease-in-out` (or `-colors`,
  `-opacity`, `-transform`).
- Appearing content uses a real keyframe from `globals.css` through an arbitrary value:
  `animate-[fadeIn_0.3s_ease-in-out]`, `popIn` (a dialog's card), `dropIn` (a dropdown), `fadeInUp`, `fadeOutUp`.
- **Do not use `animate-in fade-in slide-in-from-*` or `zoom-in-95`.** tailwindcss-animate is not a dependency,
  so they compile to nothing.
- Animate `transform` and `opacity`, not `width`, `height`, `top` or `left`.
- Things run once. An endless animation needs a reason (the loading diamonds, `BusyRing`), and must stop under
  `prefers-reduced-motion`.
