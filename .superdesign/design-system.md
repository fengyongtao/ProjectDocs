# ProjectDocs Todo Prototype Design System

## Project content agent extension

The current design task adds an intelligent Q&A surface whose context is managed directly from the existing ProjectDocs directory tree. These rules extend the ProjectDocs visual system below and take precedence where the earlier todo-specific product context is unrelated.

- Add a `Bot` entry to the existing right rail. The intelligent Q&A panel reuses the same mutually exclusive right-side panel region as information; it never adds another parallel drawer.
- The panel is a practical engineering evidence surface, not a consumer chat application. Keep rows compact, source paths visible, and avoid oversized chat bubbles or decorative assistant avatars.
- Do not add a separate `项目 / 目录 / 文件` scope switch. Left-click keeps its existing preview/navigation meaning and never silently changes the Q&A context.
- With no explicit context entries, the whole current project is used. Right-clicking a directory or file in the left tree opens the existing-style context menu with `添加到上下文`; directories include all descendants.
- Multiple directories and files may be added. The Q&A panel shows compact removable context chips, deduplicates effective documents, and provides `恢复整个项目`. A blank tree-area context menu may also expose `使用整个项目作为上下文`.
- The context summary shows registered documents, readable local text, online documents, included sources, and omitted/degraded sources for the effective context.
- The agent surface is an editor-style conversation workspace. Its compact header contains history, the current conversation title, new conversation, and close actions. History uses a full-panel/slide-over mode rather than a second permanent column.
- Durable conversations are separate from context selections: the same context may have multiple named conversations. Switching document preview, information, project list, or normal/simple mode must never visually imply that the active conversation was cleared.
- Collapse context chips and metrics behind a compact disclosure row so the message stream remains the dominant scroll region at the normal 360-400px panel width.
- Show only observable agent activity (`search`, `read`, `answer`) in a compact collapsible timeline. Never show hidden reasoning or chain-of-thought.
- Running, failed, cancelled, and interrupted turns remain visible. Running turns expose a stop action; failed/interrupted turns preserve the question and expose retry.
- The message stream is the only vertical scrolling region. Header, compact context row, privacy/provider note, and composer remain reachable while long Markdown answers scroll.
- Source states are explicit text badges: `等待读取`, `正在加载`, `正文已提取`, `需要重新登录`, `网站不允许读取`, `仅使用元数据`.
- Before a question is sent, show a muted privacy line explaining that selected local and online content will be sent to the configured model provider.
- Online-domain authorization is a focused modal using the existing dialog language. It names the domain, explains persisted-login reuse, and offers `暂不读取` and `允许本次读取`; the prototype never reads real content.
- Provider settings support `OpenAI`, `DeepSeek`, `Kimi`, and `自定义`. Provider selection uses cards or compact tabs; endpoint and model remain editable. API keys are masked and never echoed.
- Assistant answers use a neutral white/soft-surface block with Markdown-like hierarchy. User questions use the accent-soft surface. Every answer has a collapsible `本次来源` section.
- Normal panel width is 360–400px. Simple mode replaces the tree area with the same Q&A flow instead of rendering a right panel.
- Prototype-only scenario controls may simulate public-page success, persisted-login success, login expiry, timeout/metadata fallback, five-online-source limit, truncation, authorization refusal, and model failure. Keep these controls visually separate from the product frame.

## Product context

ProjectDocs is a Windows desktop engineering-document workbench. The todo feature adds low-interruption capture and follow-up without turning the product into a consumer task-management application.

Approved experience:

- Alt + right-click opens a context-free quick-add window near the pointer.
- Every todo belongs to the current project and moves, shares, and archives with that project.
- Right-clicking a file or folder inside the ProjectDocs tree first opens the existing-style object context menu. Choosing `添加待办` then opens the shared quick-add window with a read-only project-entity attachment.
- The main workbench exposes todo through a bell on the right rail. Information and todo reuse one mutually exclusive right-side panel region.
- Simple mode keeps documents as the default view and uses a bell before Settings to enter todo; it does not show peer `文档 / 待办` tabs.
- Both modes share the same project-scoped todo and draft state.
- Reminder notifications navigate to the matching todo; notification action buttons are not part of v1.

## Visual character

- Calm, practical Windows engineering utility.
- Dense enough for daily work, never decorative or marketing-like.
- Flat white surfaces on a light blue-gray workspace.
- Restrained shadows and borders communicate hierarchy.
- No glassmorphism, neon colors, large display type, heavy gradients, illustrations, or playful consumer-task styling.

## Color tokens

Use only these product colors unless a state explicitly requires a semantic color.

- App background: `#eef3f8`
- Soft background: `#f7f9fc`
- Surface: `#ffffff`
- Muted surface: `#f8fafc`
- Strong surface: `#f3f6fa`
- Main text: `#17202a`
- Secondary text: `#34495e`
- Muted text: `#667789`
- Border: `#d8e1ec`
- Soft border: `#e8eef5`
- Accent: `#2457d6`
- Strong accent: `#173b8f`
- Accent surface: `#e9f0ff`
- Danger surface: `#fff1f1`
- Danger text: `#9f2d2d`
- Warning surface: `#fff5d9`
- Warning text: `#714b00`
- Success surface: `#e8f7ee`
- Success text: `#18794e`

## Typography

Font family:

`Inter, "Segoe UI", "Microsoft YaHei", system-ui, -apple-system, BlinkMacSystemFont, sans-serif`

- Application title: 18px, 650 weight.
- Panel title: 15–16px, 650 weight.
- Body: 13–14px, 400–500 weight.
- Compact metadata: 12px, 400–500 weight.
- Button text: 13px, 600 weight.
- Line height: 1.4–1.55.

## Shape, border, and elevation

- Panel and floating-window radius: 8px.
- Control radius: 6px.
- Pills and status badges: 999px.
- Standard border: 1px solid `#d8e1ec`.
- Panel shadow: `0 14px 34px rgb(31 48 74 / 8%)`.
- Floating shadow: `0 18px 44px rgb(31 48 74 / 16%)`.
- Avoid nested cards where simple dividers are sufficient.

## Spacing and sizing

Use a 4px base grid.

- Tight gap: 4px.
- Compact gap: 8px.
- Standard gap: 12px.
- Section gap: 16px.
- Large section gap: 24px.
- Controls: 34–36px high.
- Icon buttons: 34px square.
- Main rail: 48px wide.
- Quick-add window: 420–440px wide; approximately 260px collapsed and no more than 380px expanded.
- Shared normal-mode right panel: 360–400px allowed.
- Minimum click target: 32px; prefer 36px.

## Iconography

- Use Lucide line icons at 16–18px with 1.75–2px stroke.
- Todo entry: `Bell` in both normal and simple mode, with a compact open-count badge.
- Quick add: `Plus`.
- Reminder: `Bell` or `Clock3`.
- Project: `FolderKanban` or existing folder icon.
- Source file/folder: `FileText` / `Folder`.
- Never use the same generic plus icon for both opening the todo center and creating a new todo.

## Quick-add window

- Frameless floating white surface with standard border, 8px radius, and floating shadow.
- No full-screen backdrop.
- Header contains a compact title, entry-context label, and close control.
- Project-entity attachment card is read-only, removable, and uses a subtle surface with file/folder icon and truncated project-relative path.
- Main text input receives focus immediately and visually dominates the form.
- Reminder choices use compact segmented chips; default is `不提醒`.
- Current project is required, frozen when the draft opens, and shown as read-only context instead of a selector.
- Primary action is blue; cancel is ghost style.
- Explain Alt + right-click privacy in one muted line: it does not read the current application's content.

## Normal-mode todo panel

- Reuses the existing right-side information-panel region without changing the selected document.
- Information and todo are mutually exclusive; never render an information panel plus a second 400px drawer at the same time.
- White surface, left border, restrained panel shadow, approximately 320–400px wide.
- Header: title, open count, new button, close button.
- Segmented filter: `待办` and `已完成`.
- Open tasks group into `逾期`, `今天`, `稍后`, and `无提醒`.
- Use dividers and compact rows rather than card-per-task styling.
- Row: completion control, title, reminder metadata, optional attachment badge, overflow action.
- Overdue state uses both warning icon/text and color; color is never the sole signal.
- Clicking a row expands an in-panel detail area with complete, snooze, and edit actions.

## Simple mode todo surface

- Preserve the existing compact 420 × 720px window, 50px header, search/tree density, and ProjectDocs styling.
- Add a bell before Settings in the existing top-right action row, with an open-count badge and active state.
- Do not add a peer `文档 / 待办` tab row.
- The todo view replaces the file-tree content area; it does not open a right-side panel.
- Provide a visible `返回文档` action; pressing the active bell again or `Esc` also returns to documents.
- Show the same `待办 / 已完成` filters and task grouping in a single-column compact list.
- Put `新增` in the todo view header. It opens the same shared quick-add window used by default mode.
- Do not add an icon to the fixed 52 × 214px collapsed dock.

## States and feedback

- Empty title: primary action disabled.
- Past reminder: inline error below the time field; preserve all other input.
- Saving: disable repeated submission and show a compact spinner plus `保存中…`.
- Save success: small non-blocking confirmation, then close the quick-add window.
- Save failure: keep the window and all input; show inline error with `重试` and `复制内容`.
- Existing draft on repeated trigger: keep the draft and show `已有待办正在编辑`.
- Switching projects while a draft is open does not change the draft's frozen project or attachment.
- Lost attachment or project: preserve todo with an explicit unavailable badge and rebind/remove action.
- Multiple overdue reminders: one summary notification, not a burst.

## Keyboard and accessibility

- Initial focus: todo title input.
- `Tab` and `Shift+Tab`: visual order.
- `Enter`: submit only when no picker is open and the single-line title owns focus.
- `Ctrl+Enter`: submit from any field.
- `Esc`: close active popup first, then close/hide the quick-add window.
- All icon buttons require `aria-label` and tooltip text.
- Focus ring: 3px translucent accent halo plus accent border.
- Text contrast must satisfy WCAG AA for normal text.
- Avoid hover-only information.

## Motion

- Quick window: 120–160ms fade/scale from 0.98 to 1.
- Right panel view switch: 120–160ms opacity change; avoid a second sliding overlay.
- Chips and buttons: 100–120ms color/border transition.
- Respect reduced-motion; remove transforms and keep immediate opacity changes.
- Do not animate task reordering or use celebratory completion effects in v1.

## Prototype-only controls

A slim scenario switcher may appear above the product frame to simulate:

- Alt + right-click.
- File/folder context-menu invocation.
- Repeated trigger with an existing draft.
- Reminder notification.
- Save failure.
- Current-project switch to verify todo isolation.

This switcher must be visually separated and labeled `原型场景控制`, because it is not part of the production product.

## Responsive and viewport rules

- Prototype primary viewport: 1440 × 900 desktop.
- Validate at 1366 × 768 and 1920 × 1080.
- Simple-mode prototype viewport: 420 × 720; validate at 360 × 640.
- Shared right panel remains 320–400px; central document area may compress but essential actions stay visible.
- Quick-add window never exceeds available viewport height and moves inward when near screen edges.
- No mobile layout is required.
