/**
 * What to spread on a button that is greyed out and does nothing while `when` holds. Not `disabled`, which drops the
 * focus and does not give it back once the button can be pressed again.
 */
export const greyed = (when: boolean, onClick: () => unknown) => ({
  'aria-disabled': when,
  'onClick': when ? undefined : () => void onClick(),
});
