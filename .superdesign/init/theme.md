# Theme and visual tokens

## Framework and styling

- Electron renderer with React 18 and TypeScript.
- Vanilla global CSS; no Tailwind or third-party component library.
- Lucide React icons.
- Desktop-first Windows application.

## Visual summary

- App background: `#eef3f8`.
- Primary surface: white.
- Accent: `#2457d6`; strong accent: `#173b8f`.
- Main text: `#17202a`; muted text: `#667789`.
- Border: `#d8e1ec`.
- Panels use 8px radius; controls commonly use 6px radius.
- Shadows are restrained and cool-toned.
- Font stack starts with Inter, Segoe UI, Microsoft YaHei, and system sans-serif.

The main stylesheet is over 1000 lines. Following the large-file rule, the actual token, shell, rail, content, button, dialog, form, and empty-state sections relevant to this design are included below.

## Relevant source from `src/renderer/src/styles.css`

```css
/* SOURCE LINES 1-120 */
:root {
  --color-bg-app: #eef3f8;
  --color-bg-soft: #f7f9fc;
  --color-surface: #ffffff;
  --color-surface-muted: #f8fafc;
  --color-surface-strong: #f3f6fa;
  --color-text: #17202a;
  --color-text-soft: #34495e;
  --color-muted: #667789;
  --color-border: #d8e1ec;
  --color-border-soft: #e8eef5;
  --color-accent: #2457d6;
  --color-accent-strong: #173b8f;
  --color-accent-soft: #e9f0ff;
  --shadow-panel: 0 14px 34px rgb(31 48 74 / 8%);
  --shadow-floating: 0 18px 44px rgb(31 48 74 / 16%);
  --radius-panel: 8px;
  color: var(--color-text);
  background: var(--color-bg-app);
  font-family:
    Inter, "Segoe UI", "Microsoft YaHei", system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
  font-synthesis: none;
  text-rendering: optimizeLegibility;
}

* {
  box-sizing: border-box;
}

html,
body,
#root {
  width: 100%;
  height: 100%;
  overflow: hidden;
}

body {
  margin: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--color-bg-app);
}

button,
input,
textarea {
  font: inherit;
}

button {
  cursor: pointer;
}

button:disabled,
input:disabled,
textarea:disabled {
  cursor: not-allowed;
  opacity: 0.62;
}

button:focus-visible,
input:focus-visible,
textarea:focus-visible,
[role="button"]:focus-visible {
  outline: 3px solid rgb(36 87 214 / 22%);
  outline-offset: 2px;
}

.app-loading {
  display: grid;
  height: 100%;
  place-items: center;
  color: var(--color-muted);
}

.app-shell,
.project-page {
  position: relative;
  isolation: isolate;
  height: 100%;
  min-width: 1040px;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--color-bg-app);
  background-image:
    radial-gradient(circle at top left, rgb(36 87 214 / 6%), transparent 28%),
    radial-gradient(circle at top right, rgb(36 87 214 / 4%), transparent 22%);
}

.app-shell::before {
  content: "";
  position: absolute;
  inset: 0 0 auto;
  z-index: -1;
  height: 176px;
  background: linear-gradient(180deg, #f8fbff 0%, rgb(248 251 255 / 0%) 100%);
  pointer-events: none;
}

.project-list-panel {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--color-surface);
  background-image: linear-gradient(180deg, #ffffff 0%, #fbfdff 100%);
}

.project-list-panel .error-banner,
.project-list-panel .info-banner {
  margin: 0 0 14px;
}

.project-page.compact-project-page {
  min-width: 0;
  width: 100%;
  background-image: linear-gradient(180deg, #f8fbff 0%, #eef3f8 100%);
/* SOURCE LINES 303-521 */
.header-actions,
.project-toolbar {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.primary-button,
.icon-text-button,
.ghost-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 36px;
  border-radius: 6px;
  padding: 0 14px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text);
  white-space: nowrap;
  transition:
    background 120ms ease,
    border-color 120ms ease,
    box-shadow 120ms ease,
    transform 120ms ease;
}

.primary-button {
  border-color: var(--color-accent);
  background: var(--color-accent);
  color: #ffffff;
  box-shadow: 0 8px 18px rgb(36 87 214 / 18%);
}

.ghost-button {
  background: transparent;
}

.primary-button:hover,
.icon-text-button:hover,
.ghost-button:hover {
  border-color: #8ba6e8;
  background: #f7faff;
}

.primary-button:hover {
  background: #1d4dc0;
}

.primary-button:active,
.icon-text-button:active,
.ghost-button:active,
.icon-button:active {
  transform: translateY(1px);
}

.error-banner {
  margin: 12px 24px 0;
  padding: 10px 12px;
  border: 1px solid #f0b7b7;
  border-radius: 6px;
  background: #fff1f1;
  color: #9f2d2d;
  font-size: 13px;
}

.info-banner {
  margin: 12px 24px 0;
  padding: 10px 12px;
  border: 1px solid #a9c7f5;
  border-radius: 6px;
  background: #eef6ff;
  color: #24527a;
  font-size: 13px;
}

.workbench {
  display: grid;
  grid-template-columns: 48px var(--sidebar-width, 286px) 6px minmax(520px, 1fr) 286px 48px;
  gap: 0;
  flex: 1 1 auto;
  min-height: 0;
  padding: 12px 12px 12px 0;
  background: var(--color-bg-app);
}

.workbench.inspector-collapsed {
  grid-template-columns: 48px var(--sidebar-width, 286px) 6px minmax(520px, 1fr) 48px;
}

.workbench.sidebar-collapsed {
  grid-template-columns: 48px minmax(520px, 1fr) 286px 48px;
}

.workbench.sidebar-collapsed.inspector-collapsed {
  grid-template-columns: 48px minmax(520px, 1fr) 48px;
}

.sidebar,
.inspector {
  background: var(--color-surface);
  border-right: 1px solid var(--color-border);
}

.sidebar {
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-radius: 0 var(--radius-panel) var(--radius-panel) 0;
  box-shadow: var(--shadow-panel);
  overflow: hidden;
}

.sidebar-resizer {
  position: relative;
  z-index: 2;
  min-height: 0;
  border-right: 1px solid var(--color-border);
  background: var(--color-bg-app);
  cursor: col-resize;
  outline: 0;
}

.sidebar-resizer::before {
  content: "";
  position: absolute;
  inset: 0 2px;
  border-radius: 999px;
}

.sidebar-resizer:hover::before,
.sidebar-resizer:focus-visible::before,
.sidebar-resizer.active::before {
  background: #8ba6e8;
}

body.sidebar-resizing {
  cursor: col-resize;
  user-select: none;
}

.inspector {
  min-height: 0;
  border-right: none;
  border-left: 1px solid var(--color-border);
  border-radius: var(--radius-panel);
  padding: 18px;
  box-shadow: var(--shadow-panel);
  overflow: auto;
}

.left-rail,
.right-rail {
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 14px 6px;
  background: var(--color-bg-app);
}

.left-rail {
  border-right: 1px solid var(--color-border);
  gap: 0;
}

.left-rail-top,
.left-rail-bottom {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.left-rail-bottom {
  margin-top: auto;
}

.right-rail {
  border-left: 1px solid var(--color-border);
}

.rail-button {
  width: 36px;
  height: 36px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--color-muted);
}

.rail-button:hover {
  border-color: var(--color-border);
  background: var(--color-surface);
}

.rail-button.active {
  border-color: var(--color-accent);
  background: var(--color-accent);
  color: #ffffff;
}

.sidebar-header {
  flex: 0 0 auto;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 18px 10px 12px 18px;
  border-bottom: 1px solid var(--color-border-soft);
}

/* SOURCE LINES 756-851 */
.content-panel {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 20px 26px;
  background: var(--color-bg-app);
  overflow: hidden;
}

.content-header {
  flex: 0 0 auto;
  display: flex;
  gap: 20px;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
}

.section-title {
  font-size: 20px;
  font-weight: 700;
  color: var(--color-text);
}

.section-subtitle {
  margin-top: 5px;
  color: var(--color-muted);
  font-size: 12px;
}

.search-box {
  width: 340px;
  height: 38px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
  box-shadow: 0 8px 20px rgb(31 48 74 / 5%);
}

.search-box.searching {
  border-color: #b8c7f1;
  box-shadow:
    0 0 0 3px rgb(36 87 214 / 8%),
    0 8px 20px rgb(31 48 74 / 5%);
}

.search-box input {
  min-width: 0;
  width: 100%;
  border: 0;
  outline: 0;
  background: transparent;
}

.search-clear-button {
  flex: 0 0 26px;
  width: 26px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--color-muted);
}

.search-clear-button:hover,
.search-clear-button:focus-visible {
  background: var(--color-bg-soft);
  color: var(--color-text);
}

.document-tabs {
  flex: 0 0 auto;
  min-width: 0;
  display: flex;
  align-items: stretch;
  gap: 8px;
  margin: -6px 0 12px;
  border-bottom: 1px solid var(--color-border);
}

.document-tabs-strip {
  min-width: 0;
  display: flex;
  flex: 1 1 auto;
  gap: 4px;
  overflow-x: auto;
}

/* SOURCE LINES 1600-1666 */

.icon-button {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--color-text-soft);
}

.icon-button:hover {
  border-color: var(--color-border);
  background: var(--color-surface);
}

.muted-icon {
  color: #8a96a3;
}

.inspector-block {
  margin-bottom: 22px;
}

.inspector-title {
  margin-bottom: 10px;
  font-size: 13px;
  font-weight: 700;
  color: var(--color-muted);
}

.recent-item {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  margin-bottom: 8px;
  padding: 9px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
  text-align: left;
  transition:
    background 120ms ease,
    border-color 120ms ease,
    box-shadow 120ms ease,
    transform 120ms ease;
}

.recent-item:hover,
.recent-item:focus-visible {
  border-color: #98aee9;
  background: #fbfdff;
  box-shadow: 0 8px 18px rgb(31 48 74 / 7%);
  transform: translateY(-1px);
}

.recent-item span {
  max-width: 100%;
  color: var(--color-text-soft);
  font-size: 13px;
  font-weight: 650;
  overflow: hidden;
  text-overflow: ellipsis;
/* SOURCE LINES 1792-1966 */
.modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 30;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgb(23 32 42 / 24%);
}

.action-dialog,
.settings-dialog {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
  box-shadow: var(--shadow-floating);
}

.action-dialog {
  width: min(440px, 100%);
}

.settings-dialog {
  width: min(560px, 100%);
}

.action-dialog:focus,
.settings-dialog:focus {
  outline: 0;
}

.dialog-title {
  font-size: 17px;
  font-weight: 700;
  color: var(--color-text);
}

.dialog-description {
  color: var(--color-muted);
  font-size: 13px;
  line-height: 1.55;
}

.settings-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--color-border-soft);
  border-radius: 8px;
  background: var(--color-surface-muted);
}

.settings-section-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.settings-section-title {
  color: var(--color-text);
  font-weight: 700;
}

.settings-section-description {
  margin-top: 3px;
  color: var(--color-muted);
  font-size: 12px;
  line-height: 1.45;
}

.settings-readonly-value {
  min-height: 36px;
  display: flex;
  align-items: center;
  padding: 8px 11px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
  color: var(--color-text-soft);
  font-size: 13px;
  overflow-wrap: anywhere;
}

.dialog-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: var(--color-text-soft);
  font-size: 13px;
  font-weight: 600;
}

.dialog-field input,
.dialog-field textarea {
  width: 100%;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
  color: var(--color-text);
  outline: 0;
  font-weight: 400;
}

.dialog-field input {
  height: 36px;
  padding: 0 11px;
}

.dialog-field textarea {
  min-height: 76px;
  resize: vertical;
  padding: 9px 11px;
}

.dialog-field input:focus,
.dialog-field textarea:focus {
  border-color: #2457d6;
  box-shadow: 0 0 0 3px rgb(36 87 214 / 12%);
}

.settings-segmented {
  display: flex;
  gap: 6px;
  padding: 4px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface-strong);
}

.settings-segment {
  flex: 1 1 0;
  height: 32px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--color-muted);
}

.settings-segment.active {
  border-color: var(--color-accent);
  background: var(--color-surface);
  color: var(--color-accent-strong);
  font-weight: 650;
  box-shadow: 0 4px 12px rgb(23 32 42 / 8%);
}

.settings-segment:focus-visible {
  outline: 2px solid rgb(36 87 214 / 55%);
  outline-offset: 2px;
}

.dialog-error {
  padding: 9px 10px;
  border: 1px solid #f0b7b7;
  border-radius: 6px;
  background: #fff1f1;
  color: #9f2d2d;
  font-size: 13px;
}

.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.danger-button {
  display: inline-flex;
  align-items: center;
/* SOURCE LINES 2026-2056 */
.form-status {
  flex: 1 1 100%;
  color: var(--color-muted);
  font-size: 12px;
  line-height: 1.4;
}

.project-list {
  width: min(1180px, calc(100% - 48px));
  margin: 0 auto;
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  align-content: start;
  gap: 14px;
  padding: 20px 0 32px;
  background: transparent;
}

.project-list-panel .project-list {
  flex: 1 1 auto;
  min-height: 0;
  width: auto;
  margin: 0;
  overflow: auto;
  padding: 0 20px 20px;
  background: var(--color-surface);
}

/* SOURCE LINES 2140-2176 */
.empty-state {
  grid-column: 1 / -1;
  min-height: 240px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 9px;
  padding: 32px;
  border: 1px dashed #b8c4d2;
  border-radius: 8px;
  background: var(--color-surface);
  color: var(--color-muted);
  text-align: center;
}

.project-list > .empty-state {
  background:
    linear-gradient(180deg, #ffffff 0%, #f8fbff 100%);
  box-shadow: 0 12px 30px rgb(31 48 74 / 5%);
}

.project-empty-state {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr);
  gap: 14px 16px;
  align-items: start;
  padding: 20px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
  box-shadow: 0 12px 30px rgb(31 48 74 / 5%);
  color: var(--color-text);
}

.project-empty-icon {
/* SOURCE LINES 2298-2326 */
.empty-state.inline {
  min-height: 320px;
}

.empty-state small {
  color: #7b8794;
}

@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    transition-duration: 0.01ms !important;
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    scroll-behavior: auto !important;
  }

  .primary-button:active,
  .icon-text-button:active,
  .ghost-button:active,
  .icon-button:active,
  .project-card:hover,
  .project-card:focus-visible,
  .recent-item:hover,
  .recent-item:focus-visible {
    transform: none;
  }
}
```

## Full `src/renderer/src/dock.css`

```css
:root {
  --color-surface: #ffffff;
  --color-surface-muted: #f5f8ff;
  --color-text: #17202a;
  --color-muted: #667789;
  --color-border: #b9c8f5;
  --color-accent: #2457d6;
  --color-accent-soft: #e9f0ff;
  font-family:
    Inter, "Segoe UI", "Microsoft YaHei", system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
  color: var(--color-text);
  background: transparent;
}

* {
  box-sizing: border-box;
}

html,
body,
#root {
  width: 100%;
  height: 100%;
  margin: 0;
  overflow: hidden;
  background: transparent;
}

button {
  font: inherit;
  cursor: pointer;
}

button:focus-visible {
  outline: 2px solid rgb(36 87 214 / 45%);
  outline-offset: 2px;
}

.dock-shell {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 8px 7px 9px 6px;
  border: 1px solid var(--color-border);
  border-left: 0;
  border-radius: 0 8px 8px 0;
  background: linear-gradient(180deg, #ffffff 0%, #f7faff 100%);
  box-shadow: 0 12px 28px rgb(31 48 74 / 18%);
  cursor: ns-resize;
  user-select: none;
}

.dock-brand {
  width: 34px;
  height: 24px;
  display: grid;
  place-items: center;
  border: 1px solid #c8d5f7;
  border-radius: 6px;
  background: var(--color-accent-soft);
  color: #173b8f;
  font-size: 11px;
  font-weight: 800;
  line-height: 1;
}

.dock-action {
  width: 34px;
  height: 34px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--color-muted);
  cursor: pointer;
}

.dock-action:hover,
.dock-action:focus-visible {
  border-color: var(--color-border);
  background: var(--color-surface);
  color: var(--color-accent);
}

.dock-project-label {
  width: 38px;
  max-height: 34px;
  margin-top: auto;
  color: var(--color-text);
  font-size: 11px;
  font-weight: 700;
  line-height: 1.2;
  text-align: center;
  overflow: hidden;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.dock-error {
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  border: 1px solid #f0b7b7;
  border-radius: 999px;
  background: #fff1f1;
  color: #9f2d2d;
  font-size: 12px;
  font-weight: 800;
  line-height: 1;
}
```

