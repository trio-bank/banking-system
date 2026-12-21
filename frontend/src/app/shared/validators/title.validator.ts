import { AbstractControl, ValidationErrors } from '@angular/forms';

export const TITLE_MAX = 140; // BR-16

/** Up to `max` characters after trimming, like the backend counts (BR-16, BR-17). */
export function trimmedMax(max: number) {
  return (control: AbstractControl<string>): ValidationErrors | null => {
    const length = control.value.trim().length;
    return length > max ? { maxlength: { requiredLength: max, actualLength: length } } : null;
  };
}

/** BR-16: optional, but at most 140 characters after trimming. Transfers and branch cash. */
export const titleValidator = trimmedMax(TITLE_MAX);
