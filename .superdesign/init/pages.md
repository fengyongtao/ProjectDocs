# Page dependency trees

## Main application

Entry: `src/renderer/index.html`

Dependencies:

- `src/renderer/src/main.tsx`
  - `src/renderer/src/projectDocsClient.ts`
  - `src/renderer/src/documentDisplay.ts`
  - `src/renderer/src/directoryTreePresentation.ts`
  - `src/renderer/src/directoryTreeSearch.ts`
  - `src/renderer/src/shortcutCapture.ts`
  - `src/renderer/src/styles.css`
  - `src/shared/types.ts`
  - `src/shared/stages.ts`
  - `src/shared/onlinePreview.ts`
  - `src/shared/layoutSettings.ts`

Actual design target: the normal desktop workbench render branch at `src/renderer/src/main.tsx:1697-2028`.

## Simple-mode dock

Entry: `src/renderer/dock.html`

Dependencies:

- `src/renderer/src/dock.tsx`
  - `src/renderer/src/dock.css`
  - `src/shared/types.ts`

