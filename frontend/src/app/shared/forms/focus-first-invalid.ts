/** Fields that can carry an error: inputs, text areas and selects of a reactive form. */
const FIELDS = 'input.ng-invalid, textarea.ng-invalid, mat-select.ng-invalid';

/**
 * After Next or Submit with errors: focus the first field that has one. Keyboard and screen
 * reader users land on it, and a phone scrolls to it when it's above the screen (#291).
 * Skips hidden fields, e.g. the other steps of the registration stepper.
 */
export function focusFirstInvalid(root: HTMLElement): void {
  const fields = [...root.querySelectorAll<HTMLElement>(FIELDS)];
  const visible = (field: HTMLElement) =>
    // jsdom has no checkVisibility: count the field as visible there.
    field.checkVisibility?.({ visibilityProperty: true, checkVisibilityCSS: true }) ?? true;
  fields.find(visible)?.focus();
}
