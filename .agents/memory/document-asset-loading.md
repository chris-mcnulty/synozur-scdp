---
name: Published document asset loading
description: Source-relative document assets behave differently in bundled production.
---
Document asset paths must work with both the source tree and the single-file production bundle.

**Why:** The production bundle changes `import.meta.url` to a file under `dist`, so source-relative path arithmetic can silently omit logos even when development PDFs look correct.

**How to apply:** Verify asset loading from an actual esbuild output, not just a source-module test. For PDF images, DOM readiness is not evidence that images loaded; confirm completion and nonzero dimensions before saving. Preserve organization branding and opt-out settings rather than substituting another organization's logo.
