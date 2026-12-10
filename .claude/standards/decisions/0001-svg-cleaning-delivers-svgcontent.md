# SVG cleaning delivers the cleaned file as `svgContent`, not through `url`

- **Status:** proposed
- **Date:** 2026-12-09
- **Decided by:** Nathalie Rosenkvist, after a team discussion

An SVG from Mediaflow can contain scripts, and they run when someone opens the file at its own address. The File Selector only delivers URLs (a temporary download URL, a permalink or a CDN URL), and cleaning in the browser can't change what those URLs serve. So we read the delivered SVG back, clean it with DOMPurify, and add the result to the file object as a new field, `svgContent`, with `svgSanitized` saying whether anything was removed. `url` still serves the original, uncleaned file. An integration is protected only once it stores or shows `svgContent` instead of `url`, and Sitevision will be the first to switch.

## Alternatives considered
- **Replace `url` with a `data:image/svg+xml` URL.** Every integration would get the cleaned file without changing anything. We rejected it because it silently breaks integrations that expect an http(s) or CDN URL, or that use `cdn.resourceId`.
- **Clean only in the backend**, either on upload or on delivery. This would protect every link, but the ticket put the fix in the File Selector, and the File Selector would then have nothing to base its notice on. We kept it as future work rather than rejecting it.

## Also decided
- **External references are removed:** `href` on anything but `<a>` that isn't an internal `#reference` or, on `<image>`/`<feImage>`, an embedded raster `data:` image. An SVG opened directly would otherwise load them, which allows tracking.
- **CSS `url()` and `@import` are kept.** They can load outside files but can't run code, and removing them would mean parsing CSS. That is why `svgContent` must be shown as an image or in a sandboxed iframe, never inserted into the page as markup.
- **Cleaning fails closed.** If the SVG can't be read or cleaned, nothing is delivered.

## Consequences
- **Enables:** cleaned SVGs for any integration that switches, with no change for those that don't.
- **Forecloses:** quietly changing what `url` serves for SVGs without telling integrations, because some may already depend on `svgContent` and `url` meaning different things.
- **Costs:** reading the file back has a price.
  - Every SVG delivered through the CDN waits until its resource is completed, up to 15 seconds, whatever `cdnWaitForReady` says.
  - Without the CDN, the download URL is requested a second time, which may be logged as an extra download.
  - Delivery depends on CORS on the file and CDN hosts.
- **Revisit when** the backend cleans SVGs. Then `url` is safe, and the File Selector could use a backend flag for the notice instead of reading the file back.

## References
- README, "SVG cleaning" (the exact rules for what is removed and kept)
- PR mediaflowcom/fileselector-web#56
