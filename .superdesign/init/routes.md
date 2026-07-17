# Renderer routes and entries

ProjectDocs does not use a client-side router. Electron creates windows that load separate HTML entry points.

| Surface | HTML entry | React entry | Layout |
|---|---|---|---|
| Main application | `src/renderer/index.html` | `src/renderer/src/main.tsx` | Main workbench or simple-mode branch |
| Simple-mode dock | `src/renderer/dock.html` | `src/renderer/src/dock.tsx` | Standalone frameless dock |

## Build entry mapping

The renderer inputs are declared in `electron.vite.config.ts`. The main-process window loader selects `index.html` or `dock.html` for the corresponding BrowserWindow.

## Key surfaces

### Main application

The normal render branch contains a 48px left action rail, resizable project sidebar, central document content, optional inspector, and 48px right action rail. Other branches render project selection, loading/error states, or the compact simple-mode file tree.

### Simple-mode dock

The dock is a separate 52 x 214px frameless surface with PD branding, expand, project list, settings, and a shortened project label.

