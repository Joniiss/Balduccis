# Balduccis website rules

## Purpose and scope

- This is a static bakery website. Its main purpose is to show the products currently offered and their prices.
- Preserve all existing product, pricing, description, seasonal notice, contact, and navigation information when changing the site.
- Do not add features, change the site's purpose, or introduce new content or services without the owner's approval.
- Keep the existing light, warm visual direction. Build mobile-first and retain a usable desktop layout.

## Repository layout

- Keep the web entry point at the repository root as `index.html`; place secondary HTML pages in `pages/`.
- Keep product catalogs in `data/`, public styles/scripts/images in `assets/`, and non-deployed design archives in `archive/`.
- Public links and resource paths start at the site root (for example, `/assets/images/...`). The cPanel document root is `public_html`.

## Product catalog

- Product data lives in the page-specific `data/catalogo-*.json` files. Do not duplicate catalog content in HTML or JavaScript.
- The local visual editor lives in `tools/catalog-editor/`. Keep it outside the deployment configuration and make it edit the existing page-specific JSON files rather than introducing another catalog source.
- The editor supports direct, user-authorized editing from disk and an optional, manually started LAN server. Keep the browser interface cross-platform and the editing server outside deployment.
- The LAN server must remain off by default, use a fresh random access code per run, reject non-private clients and cross-origin writes, and restrict writes to existing catalog JSON and files under `assets/images/`. It may serve only the public site's allowlisted routes, catalog JSON, and CSS/JS/image assets for a local read-only preview; never expose other repository files. Do not add CORS or expose it to the public internet.
- In LAN editor mode, show a preview control for the selected catalog's public route. Require saving before opening it; serve preview files from the same working tree with caching disabled and refresh open preview tabs in that browser when a catalog is saved. Keep preview-only scripts under `tools/catalog-editor/`, outside deployment.
- The direct-from-disk mode must not send catalog or image data over the network. The LAN mode may transfer them only while the owner has explicitly started the server and authenticated with its one-run code.
- After the owner selects the repository root, discover available `data/catalogo-*.json` files automatically and show them as accessible tabs; never ask the owner to locate catalog folders or files individually.
- Keep editor fields and validation aligned with `assets/js/catalog-renderer.js`; preserve existing optional and unknown catalog fields when editing.
- Every product must have a unique `id`, `title`, `image`, and boolean `available` and `visible` values.
- `visible` and `available` are independent:
  - `visible: false` keeps the product in its JSON file but omits it from the website.
  - `available: false` keeps the product visible and overlays its photo with the unavailable status.
- Optional product fields are `imageAlt`, `description` (text lines), `price`, `previousPrice`, `details` (list entries), `notes`, and `variants`.
- A variant can have a `label`, `details`, and `price`. Keep package sizes, quantities, flavor lists, conditions, and other notes with the relevant product or variant.
- Store plain text in JSON, not HTML. The renderer uses `textContent`; do not insert catalog values as markup.
- Store public images in `assets/images/` and match their spelling and capitalization exactly. The cPanel host may use a case-sensitive filesystem.
- Product images uploaded through the local editor must be copied into `assets/images/Fotos/`; notice images remain in `assets/images/`. Keep references rooted at `/assets/images/` and never place editor-only data or code in deployed paths.
- Deleting a product through the editor requires confirmation. Remove its catalog entry and delete its photo file only when no product, notice, or public page still references it; keep shared files.
- Product order is the order of entries in each section's `products` array. Keep the editor's touch-friendly drag handle in sync with that array when saved so the website displays the same order. Preserve keyboard access on the handle: Enter/Space starts or completes reordering, arrow keys move the product, and Escape cancels.
- Seasonal notices are also stored in their page's catalog JSON.
- To add a product, update only the appropriate JSON file and verify its image path, status, and rendered text.

## Design and implementation

- Reuse `assets/css/style.css` design tokens and existing responsive patterns for the public site; do not introduce a dark theme there without owner approval.
- The local catalog editor follows the operating system's light/dark preference through `prefers-color-scheme` and supports a manual, page-session override; keep both behaviors scoped to `tools/catalog-editor/`.
- Use semantic HTML, accessible labels, keyboard-operable controls, and sufficient touch targets.
- Keep product cards readable on small screens and preserve the full-photo unavailable overlay.
- When both `previousPrice` and `price` are present, display the previous price smaller, softly red, and struck through above the larger, emphasized current price.
- In the local editor, keep a product photo preview directly below its selector.
- `assets/js/catalog-renderer.js` is the shared JSON renderer. Keep catalog validation and visible error handling; do not silently fall back to stale product markup.
- Avoid runtime dependencies. A local editing server is allowed only under `tools/catalog-editor/`; the published site must remain static and must not include this server.

## URLs and publishing

- Use the extension-free routes configured in `.htaccess`: `/tortasDoces`, `/tortasSalgadas`, `/kitFesta`, `/panificacao`, `/boloDaSemana`, `/promocaoDaSemana`, and `/comoChegar`. `/home` preserves the alternate home page.
- Update internal links when adding or renaming pages. Keep redirects from existing `.html` addresses.
- The routes require Apache `mod_rewrite`. Publish `index.html`, `.htaccess`, `pages/`, `data/`, and `assets/` through `.cpanel.yml`. Keep `archive/` out of the deployment.
- Use `scripts/serve.ps1` to test the clean routes locally over HTTP; do not open HTML pages with `file://`.
- Test JSON loading over HTTP; opening a page directly with `file://` does not support the catalog fetch.

## Validation and preservation

- Before editing, inspect the affected pages and current JSON; do not overwrite unrelated work.
- Verify JSON syntax, required product fields, product and variant counts, image paths, visible/hidden behavior, and available/unavailable behavior.
- Test each catalog page over HTTP, including mobile layout, images, clean routes, and old `.html` redirects.
- Report validation failures explicitly. Do not claim deployment behavior has been verified without testing the hosted site.

## Approval and delivery

- Implement and validate requested changes locally, then summarize the result and wait for the owner's explicit approval before committing, pushing, creating a pull request, or updating an existing pull request.
- A request to implement or test a change is not approval to publish it. Do not treat an earlier approval as approval for unrelated or additional changes.
- After approval, use the existing branch and pull request when they apply. Do not merge a pull request unless the owner explicitly asks.
- If the owner requests changes to a commit that is already part of a branch or pull request, fold the changes into that commit with a fixup and autosquash instead of adding a separate commit. Update the same branch and pull request only after approval; use `--force-with-lease` when the rewritten history requires it.

## Commit messages

- Follow Conventional Commits, written entirely in English (for example, `feat(catalog): add seasonal products`).
- Never mention agents in a commit subject or body.
- Do not add co-author trailers or any other agent attribution.
