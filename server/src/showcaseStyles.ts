/*
 * Stylesheet for public showcase pages and error notices. Embedded inline with
 * `style-src 'unsafe-inline'` so public pages make zero external stylesheet
 * requests and load zero scripts. Contrast values meet WCAG AA (4.5:1+):
 *   - `#4f6bed` / `#3d5ad8` primary button with `#ffffff` text (4.51:1 / 5.71:1)
 *   - `#4f5869` metadata on `#fafbfd` / `#ffffff` (>6.8:1)
 *   - `#3b4250` body/link text on `#fafbfd` (>9.7:1)
 *   - `#15181e` headings and diagram ink (>17:1)
 */

export const SHOWCASE_PAGE_STYLES = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
  background: #fafbfd;
  color: #15181e;
  line-height: 1.5;
}
.shell {
  max-width: 1184px;
  margin: 0 auto;
  padding: 20px 16px 40px;
}
.top {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px 20px;
  margin-bottom: 14px;
}
.top-main { flex: 1 1 320px; min-width: 0; }
.top-side {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 14px;
}
.brand {
  font-weight: 600;
  font-size: 14px;
  color: #3b4250;
  text-decoration: none;
}
.brand:hover { text-decoration: underline; }
h1 {
  margin: 0;
  font-size: 24px;
  line-height: 1.25;
  overflow-wrap: anywhere;
}
.meta {
  margin: 4px 0 0;
  font-size: 14px;
  color: #4f5869;
  overflow-wrap: anywhere;
}
.meta a { color: #3b4250; }
.lead {
  margin: 6px 0 0;
  font-size: 14px;
  color: #3b4250;
  max-width: 68ch;
}
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 36px;
  padding: 6px 14px;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 500;
  text-decoration: none;
  border: 1px solid #c4cad4;
  background: #ffffff;
  color: #15181e;
}
.btn:hover { background: #f2f4f8; border-color: #98a2b3; }
.btn-primary {
  background: #4f6bed;
  border-color: #4f6bed;
  color: #ffffff;
}
.btn-primary:hover {
  background: #3d5ad8;
  border-color: #3d5ad8;
  color: #ffffff;
}
.btn:focus-visible, .page-url:focus-visible, a:focus-visible, summary:focus-visible, .diagram-stage:focus-visible {
  outline: 2px solid #4f6bed;
  outline-offset: 2px;
}
.diagram-viewer { position: relative; }
.view-radio {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
.viewer-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  margin-bottom: 8px;
}
.zoom-toggle {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
}
.zoom-option {
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  padding: 4px 12px;
  border: 1px solid #c4cad4;
  border-radius: 8px;
  background: #ffffff;
  color: #15181e;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  user-select: none;
}
.zoom-option:hover { background: #f2f4f8; border-color: #98a2b3; }
#zoom-fit:checked ~ .viewer-bar label[for="zoom-fit"],
#zoom-actual:checked ~ .viewer-bar label[for="zoom-actual"],
#zoom-large:checked ~ .viewer-bar label[for="zoom-large"] {
  background: #3d5ad8;
  border-color: #3d5ad8;
  color: #ffffff;
}
#zoom-fit:focus-visible ~ .viewer-bar label[for="zoom-fit"],
#zoom-actual:focus-visible ~ .viewer-bar label[for="zoom-actual"],
#zoom-large:focus-visible ~ .viewer-bar label[for="zoom-large"] {
  outline: 2px solid #4f6bed;
  outline-offset: 2px;
}
.viewer-hint {
  font-size: 13px;
  color: #4f5869;
}
.diagram-stage {
  width: 100%;
  max-width: 100%;
  overflow: hidden;
  background: #ffffff;
  border: 1px solid #e6e9ef;
  border-radius: 14px;
  padding: 16px;
}
.diagram svg {
  display: block;
  width: 100%;
  max-width: 100%;
  height: auto;
  max-height: 75vh;
}
#zoom-actual:checked ~ .diagram-stage,
#zoom-large:checked ~ .diagram-stage {
  overflow: auto;
  max-height: 78vh;
  overscroll-behavior: contain;
}
#zoom-actual:checked ~ .diagram-stage .diagram,
#zoom-large:checked ~ .diagram-stage .diagram {
  width: max-content;
  min-width: 100%;
}
#zoom-actual:checked ~ .diagram-stage svg {
  width: auto;
  max-width: none;
  height: auto;
  max-height: none;
}
#zoom-large:checked ~ .diagram-stage svg {
  width: calc(var(--svg-w, 100%) * 1.5);
  height: calc(var(--svg-h, auto) * 1.5);
  max-width: none;
  max-height: none;
}
.outline {
  margin-top: 16px;
  background: #ffffff;
  border: 1px solid #e6e9ef;
  border-radius: 12px;
}
.outline summary {
  padding: 12px 16px;
  font-size: 14px;
  font-weight: 600;
  color: #15181e;
  cursor: pointer;
}
.outline-body {
  padding: 0 16px 14px;
  border-top: 1px solid #e6e9ef;
  font-size: 14px;
}
.outline-body h3 {
  margin: 12px 0 6px;
  font-size: 13px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #4f5869;
}
.outline-list {
  margin: 0;
  padding-left: 20px;
}
.outline-list li {
  margin: 4px 0;
  overflow-wrap: anywhere;
}
.outline-meta, .outline-empty { color: #4f5869; }
.copy-unavailable {
  font-size: 13px;
  color: #4f5869;
}
.address-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 16px;
  font-size: 13px;
  color: #4f5869;
}
.page-url {
  flex: 1 1 260px;
  max-width: 420px;
  min-height: 34px;
  padding: 6px 10px;
  background: #f7f8fa;
  border: 1px solid #c4cad4;
  border-radius: 6px;
  color: #15181e;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 13px;
}
footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px 16px;
  margin-top: 24px;
  padding-top: 14px;
  border-top: 1px solid #e6e9ef;
  font-size: 13px;
  color: #4f5869;
}
footer a { color: #3b4250; }
.notice {
  max-width: 560px;
  margin: 64px auto;
  padding: 24px;
  background: #ffffff;
  border: 1px solid #e6e9ef;
  border-radius: 14px;
}
.notice-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 16px;
}
`.trim()
