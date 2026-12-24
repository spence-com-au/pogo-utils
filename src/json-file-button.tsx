/**
 * A button that opens the browser's file picker for one file, JSON unless `accept` says otherwise, and hands over what
 * was picked. The input itself is hidden and clicked by the button, a file input being unstyleable, so the button can
 * match the controls beside it.
 */

import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';

import { greyed } from './focus.js';

export function JsonFileButton({
  accept = 'application/json,.json',
  children,
  class: className,
  disabled = false,
  title,
  onFile,
}: {
  accept?: string;
  children: ComponentChildren;
  class?: string;
  disabled?: boolean;
  title?: string;
  onFile: (file: File) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);

  return (
    <>
      <button type="button" class={className} title={title} {...greyed(disabled, () => picker.current?.click())}>
        {children}
      </button>

      {/* `value` is cleared as the change is read so that picking the same file twice in a row fires a second time. */}
      <input
        ref={picker}
        type="file"
        accept={accept}
        hidden
        onChange={(event) => {
          const [file] = event.currentTarget.files ?? [];

          event.currentTarget.value = '';

          if (file !== undefined) {
            onFile(file);
          }
        }}
      />
    </>
  );
}
