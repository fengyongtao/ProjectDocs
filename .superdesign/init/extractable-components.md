# Extractable components

The current renderer is largely monolithic. Components below are candidates for visual reuse, but only layout-level components needed by the target design should be extracted.

## DockApp

- Source: `src/renderer/src/dock.tsx`
- Category: layout
- Description: compact frameless left-edge dock with brand, actions, and current project label.
- Extractable props: `projectLabel`, `errorMessage`.
- Hardcoded: PD mark, action labels, Lucide icon identities, dimensions, and CSS classes.

## ModalDialogShell

- Source: `src/renderer/src/main.tsx:2232-2311`
- Category: basic
- Description: accessible modal wrapper with title, description, close button, focus handling, and body content.
- Extractable props: `title`, `description`.
- Hardcoded: close icon identity and dialog structure.

## SearchBox

- Source: `src/renderer/src/main.tsx:3087-3116`
- Category: basic
- Description: compact search input with Lucide icon and keyboard shortcut hint.
- Extractable props: `value`, `placeholder`.
- Hardcoded: search icon and visual classes.

## WorkbenchRail

- Source: `src/renderer/src/main.tsx:1697-2028`
- Category: layout
- Description: 48px navigation rail pattern with icon buttons and active state.
- Extractable props: `activeItem`, visibility flags for optional actions.
- Hardcoded: icon sizes, accessible-label pattern, rail width, and button styling.

## Extraction decision for the todo prototype

Do not extract simple buttons, cards, inputs, or badges. The todo draft should reproduce them inline from the existing CSS. The dock is not used in the approved main flow, so component extraction may be skipped for the first todo draft.

