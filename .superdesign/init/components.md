# Shared UI primitives

ProjectDocs does not have a separate shared component library. The current renderer keeps page-local reusable primitives in `src/renderer/src/main.tsx`; the relevant actual implementations are captured below.

## ModalDialogShell

- Source: `src/renderer/src/main.tsx:2232`
- Purpose: common accessible dialog shell with title, description, close control, focus trap, and body slot.

```tsx
function ModalDialogShell(props: {
  className: string;
  titleId: string;
  describedByIds?: string;
  isSubmitting: boolean;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => Promise<void>;
  onCancel: () => void;
  children: React.ReactNode;
}): JSX.Element {
  const dialogRef = useRef<HTMLFormElement | null>(null);
  const previouslyFocusedElementRef = useRef<HTMLElement | null>(null);

  function restorePreviouslyFocusedElement(): void {
    if (previouslyFocusedElementRef.current?.isConnected) {
      previouslyFocusedElementRef.current.focus();
    }
  }

  useEffect(() => {
    previouslyFocusedElementRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (!dialogRef.current || dialogRef.current.contains(document.activeElement)) {
      return () => {
        restorePreviouslyFocusedElement();
      };
    }

    const initialFocusElement = getModalFocusableElements(dialogRef.current)[0];
    if (initialFocusElement) {
      initialFocusElement.focus();
    } else {
      dialogRef.current.focus();
    }

    return () => {
      restorePreviouslyFocusedElement();
    };
  }, []);

  function handleBackdropMouseDown(): void {
    if (!props.isSubmitting) {
      props.onCancel();
    }
  }

  function handleKeyDownCapture(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Tab') {
      trapModalFocus(event, dialogRef.current);
      return;
    }

    if (event.key !== 'Escape' || props.isSubmitting) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    props.onCancel();
  }

  return (
    <div className="modal-backdrop" onMouseDown={handleBackdropMouseDown} onKeyDownCapture={handleKeyDownCapture}>
      <form
        ref={dialogRef}
        className={props.className}
        role="dialog"
        aria-modal="true"
        aria-labelledby={props.titleId}
        aria-describedby={props.describedByIds}
        tabIndex={-1}
        onSubmit={(event) => void props.onSubmit(event)}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {props.children}
      </form>
    </div>
  );
}
```

## SearchBox

- Source: `src/renderer/src/main.tsx:3087`
- Purpose: compact search input pattern used in the main workbench.

```tsx
function SearchBox(props: {
  inputRef: React.Ref<HTMLInputElement>;
  query: string;
  'aria-label': string;
  placeholder: string;
  onQueryChange: (query: string) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  onClear: () => void;
}): JSX.Element {
  return (
    <div className={props.query ? 'search-box searching' : 'search-box'}>
      <Search size={16} />
      <input
        ref={props.inputRef}
        value={props.query}
        aria-label={props['aria-label']}
        onChange={(event) => props.onQueryChange(event.target.value)}
        onKeyDown={props.onKeyDown}
        placeholder={props.placeholder}
      />
      {props.query && (
        <button className="search-clear-button" type="button" title="清空搜索" aria-label="清空搜索" onClick={props.onClear}>
          <X size={14} />
        </button>
      )}
    </div>
  );
}
```
