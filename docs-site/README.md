# Sruja documentation site (`docs-site/`)

Builds the searchable documentation section served at `https://sruja.ai/docs/` inside `dist-home/docs/`.

## Why not Astro Starlight?

We evaluated Astro Starlight first and chose a zero-dependency Node generator instead because of two existing repository invariants:

1. **Strict `sruja-home` CSP (`firebase.json`).** The home site policy sets `script-src 'self' https://cloud.umami.is` with no `'unsafe-inline'`, no `'unsafe-eval'`, and no `'wasm-unsafe-eval'`.
   - Starlight's default Pagefind search executes WebAssembly, which requires `'wasm-unsafe-eval'`.
   - Starlight emits inline `<script>` blocks (theme and sidebar state restoration), which are blocked without `'unsafe-inline'` or per-page SHA-256 hashes.
2. **Offline / zero-npm publish job (`.github/workflows/ci.yml`).** The `publish-sites` job performs a sparse checkout and runs `node scripts/build-home.mjs` without installing dependencies (`"no npm package runs in the job that can sign in to Google"`).

This generator:

- Requires zero npm packages and zero network access.
- Emits zero inline executable `<script>` tags, zero `eval`, and zero WebAssembly.
- Reuses `site/home.css`, the local `Space Grotesk` font, header, footer, and brand logo.
- Reads one authored source per guide directly from `site/docs/index.html` and `docs/*.md` without copying or modifying source Markdown.
- Produces a curated `/docs/search-index.json` that excludes contributor guides, evaluations, specs, and deployment runbooks.
- Produces `/docs/document-index.json` from the same manifest, with each canonical URL and the raw GitHub Markdown source when one is available.

If we later move docs to a separate host with its own CSP and deploy pipeline (e.g. `docs.sruja.ai`), we can revisit Starlight while preserving `/docs/...` paths with redirects.

## Commands

```sh
# Standalone build (outputs docs-site/dist/docs/ plus local site CSS/fonts/images for preview)
bun run build:docs

# Integrated home + docs build (outputs dist-home/ including sitemap.xml)
bun run build:home

# Validate internal links, fragments, local images, canonical URLs, sitemap, CSP and search index
bun run check:docs
```

## Adding a page

1. Add an explicit entry to `DOCS_PAGES` in [`manifest.mjs`](manifest.mjs).
2. Add the same source path to the `publish-sites` `sparse-checkout` list in `.github/workflows/ci.yml`.
3. Run `bun run build:home && bun run check:docs` and `bun run test scripts/docs-site.test.mjs scripts/build-examples.test.mjs`.
