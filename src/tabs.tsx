/**
 * A row of tabs over panes on one page: a segmented control rather than the underlined tabs `nav.css` draws across the
 * top of every page, since those are destinations and these are views within one of them. The caller draws each pane
 * as a `role="tabpanel"` with the id `panel-<id>`, labelled by `pane-<id>`, and hides the ones not open. `open` is null
 * when none of them is.
 *
 * `role="tablist"` is announced as a tablist — *Builder, tab, selected, 1 of 2* — and that announcement is a promise
 * about the arrow keys whatever the `tabindex` says. Selection follows focus, the panes being a show-and-hide rather
 * than anything to fetch.
 *
 * Every tab keeps its place in the tab order rather than taking a roving `tabindex`. With a handful of them it costs a
 * reader little to Tab past one, and it leaves the arrows as a second way across rather than the only one.
 */

export interface Tab<T extends string> {
  id: T;
  label: string;
  said?: string;
}

/**
 * The tab `key` steps to from `from`: left and right step between the tabs, wrapping. `Home` and `End` are left out —
 * with two or three tabs they are the arrows under other names.
 *
 * **The step counts from the tab the key was pressed on, not from the open one.** Keeping every tab in the tab order is
 * what lets focus sit on a tab that is not selected, and read off the selection the arrows did the wrong thing twice
 * over: with two panes, `at + 1` and `at - 1` are the same index, so both keys selected the focused tab and neither
 * moved focus.
 */
export function stepped<T extends string>(tabs: readonly Tab<T>[], from: T, key: string): T | undefined {
  const step = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;

  if (step === 0) {
    return undefined;
  }

  const at = tabs.findIndex((one) => one.id === from);

  return tabs[(at + step + tabs.length) % tabs.length]?.id;
}

export function Tabs<T extends string>({
  tabs,
  open,
  onOpen,
  label,
}: {
  tabs: readonly Tab<T>[];
  open: T | null;
  onOpen: (id: T) => void;
  label: string;
}) {
  /**
   * Focus is moved by hand, since pressing an arrow has to land on the next button for the next press to step on from
   * there.
   */
  function onKeyDown(event: KeyboardEvent, from: T) {
    const next = stepped(tabs, from, event.key);

    if (next !== undefined) {
      event.preventDefault();
      onOpen(next);
      document.getElementById(`pane-${next}`)?.focus();
    }
  }

  return (
    <div class="panes" role="tablist" aria-label={label}>
      {tabs.map(({ id, label: name, said }) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={`pane-${id}`}
          class="pane-tab"
          title={said}
          aria-selected={open === id}
          aria-controls={`panel-${id}`}
          onClick={() => onOpen(id)}
          onKeyDown={(event) => onKeyDown(event, id)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
