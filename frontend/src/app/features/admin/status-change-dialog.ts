import { Component, inject, signal } from '@angular/core';
import {
  AbstractControl,
  FormControl,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Observable } from 'rxjs';
import { ProblemDetail, StatusChangeRequest } from '../../core/api/models';
import { errorMessage, fieldErrorMessage } from '../../core/errors/error-messages';

export const REASON_MIN = 5; // D3–D7
export const REASON_MAX = 255;
/** Closed with this when the data on the page is out of date and has to be loaded again. */
export const RELOAD = 'reload';

export interface StatusChangeData<T> {
  title: string; // "Block Anna Nowak?"
  text: string; // what happens after it
  action: string; // the button: "Block"
  reasonRequired: boolean;
  danger?: boolean; // red button
  run: (request: StatusChangeRequest) => Observable<T>;
}

/** Empty is fine when the reason is optional; anything given must be 5–255 characters. */
export function reasonValidator(required: boolean) {
  return (control: AbstractControl<string>): ValidationErrors | null => {
    const length = control.value.trim().length;
    if (length === 0) {
      return required ? { required: true } : null;
    }
    return length < REASON_MIN ? { tooShort: true } : null;
  };
}

/**
 * Asks for a reason and runs one status change (block, unblock, unlock of a user or an
 * account). Sends the request itself, so its errors are shown here; closes with the result.
 */
@Component({
  selector: 'app-status-change-dialog',
  imports: [
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    ReactiveFormsModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <mat-dialog-content>
      <p class="text">{{ data.text }}</p>
      <mat-form-field appearance="outline" class="reason" subscriptSizing="dynamic">
        <mat-label>{{ data.reasonRequired ? 'Reason' : 'Reason (optional)' }}</mat-label>
        <textarea
          matInput
          [formControl]="reason"
          [maxlength]="max"
          rows="3"
          cdkFocusInitial
        ></textarea>
        <mat-hint align="end">{{ reason.value.length }} / {{ max }}</mat-hint>
        <mat-error>{{ reasonError() }}</mat-error>
      </mat-form-field>
      @if (error(); as message) {
        <div class="banner" role="alert">{{ message }}</div>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      @if (stale()) {
        <button matButton="filled" type="button" (click)="close()">Close</button>
      } @else {
        <button matButton type="button" [disabled]="sending()" mat-dialog-close>Cancel</button>
        <button
          matButton="filled"
          type="button"
          [class.danger]="data.danger"
          [disabled]="sending()"
          (click)="submit()"
        >
          {{ sending() ? 'Saving…' : data.action }}
        </button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    .text {
      margin: 0 0 16px;
    }

    .reason {
      width: 100%;
    }

    .banner {
      margin-top: 12px;
      padding: 8px 12px;
      border-left: 4px solid var(--mat-sys-error);
      border-radius: 4px;
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }

    .danger {
      --mat-button-filled-container-color: var(--mat-sys-error);
      --mat-button-filled-label-text-color: var(--mat-sys-on-error);
    }
  `,
})
export class StatusChangeDialog<T> {
  protected readonly data = inject<StatusChangeData<T>>(MAT_DIALOG_DATA);
  private readonly ref =
    inject<MatDialogRef<StatusChangeDialog<T>, T | typeof RELOAD>>(MatDialogRef);

  protected readonly max = REASON_MAX;
  protected readonly reason = new FormControl('', {
    nonNullable: true,
    validators: [reasonValidator(this.data.reasonRequired), Validators.maxLength(REASON_MAX)],
  });
  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The status changed meanwhile (or the record is gone): only Close is left. */
  protected readonly stale = signal(false);

  protected reasonError(): string {
    const errors = this.reason.errors;
    if (errors?.['required']) return 'Enter a reason.';
    if (errors?.['tooShort']) return `At least ${REASON_MIN} characters.`;
    if (errors?.['server']) return errors['server'];
    return '';
  }

  protected submit(): void {
    this.reason.markAsTouched();
    if (this.reason.invalid) {
      return;
    }
    const text = this.reason.value.trim();
    this.sending.set(true);
    this.error.set(null);
    this.ref.disableClose = true; // no Esc while the request runs
    this.data.run(text ? { reason: text } : {}).subscribe({
      next: (result) => this.ref.close(result),
      error: (problem: ProblemDetail) => this.fail(problem),
    });
  }

  protected close(): void {
    this.ref.close(RELOAD);
  }

  private fail(problem: ProblemDetail): void {
    this.sending.set(false);
    this.ref.disableClose = false;
    const field = problem.errors?.find((e) => e.field === 'reason');
    if (field) {
      this.reason.setErrors({ server: fieldErrorMessage(field.code) });
      return;
    }
    if (problem.code === 'INVALID_STATE_TRANSITION' || problem.code === 'RESOURCE_NOT_FOUND') {
      // Someone else changed it meanwhile: the page loads the current state after Close.
      this.stale.set(true);
      this.error.set(`${errorMessage(problem.code)} The page will show the current status.`);
      return;
    }
    this.error.set(errorMessage(problem.code));
  }
}
