import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of, Subject, throwError } from 'rxjs';
import { ProblemDetail } from '../../core/api/models';
import {
  reasonValidator,
  RELOAD,
  StatusChangeData,
  StatusChangeDialog,
} from './status-change-dialog';

const problem = (code: string, errors: ProblemDetail['errors'] = []) =>
  ({ code, errors }) as unknown as ProblemDetail;

describe('StatusChangeDialog', () => {
  const close = vi.fn();
  const run = vi.fn();
  const ref = { close, disableClose: false };

  const render = (data: Partial<StatusChangeData<unknown>> = {}) => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            title: 'Block Anna Nowak?',
            text: 'They can not log in.',
            action: 'Block',
            reasonRequired: true,
            danger: true,
            run,
            ...data,
          },
        },
        { provide: MatDialogRef, useValue: ref },
      ],
    });
    const fixture = TestBed.createComponent(StatusChangeDialog);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const type = (text: string) => {
      const area = el.querySelector('textarea')!;
      area.value = text;
      area.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const button = (label: string) =>
      [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
    const press = (label: string) => {
      button(label).click();
      fixture.detectChanges();
    };
    return { el, type, button, press };
  };

  beforeEach(() => {
    close.mockReset();
    run.mockReset().mockReturnValue(of({ status: 'BLOCKED' }));
    ref.disableClose = false;
  });

  it('US-18 block needs a reason: nothing is sent without one', () => {
    const { el, press } = render();

    press('Block');

    expect(run).not.toHaveBeenCalled();
    expect(el.querySelector('mat-error')?.textContent).toContain('Enter a reason.');
  });

  it('a reason shorter than 5 characters is not sent', () => {
    const { el, type, press } = render();

    type('  bad ');
    press('Block');

    expect(run).not.toHaveBeenCalled();
    expect(el.querySelector('mat-error')?.textContent).toContain('At least 5 characters.');
  });

  it('sends the trimmed reason and closes with the result', () => {
    const { type, press } = render();

    type('  Suspicious activity  ');
    press('Block');

    expect(run).toHaveBeenCalledWith({ reason: 'Suspicious activity' });
    expect(close).toHaveBeenCalledWith({ status: 'BLOCKED' });
  });

  it('unblock without a reason sends an empty request', () => {
    const { el, press } = render({ action: 'Unblock', reasonRequired: false, danger: false });

    expect(el.querySelector('mat-label')?.textContent).toContain('Reason (optional)');
    press('Unblock');

    expect(run).toHaveBeenCalledWith({});
  });

  it('locks the buttons and Esc while saving', () => {
    const pending = new Subject<unknown>();
    run.mockReturnValue(pending);
    const { type, press, button } = render();

    type('Suspicious activity');
    press('Block');

    expect(button('Saving…').disabled).toBe(true);
    expect(button('Cancel').disabled).toBe(true);
    expect(ref.disableClose).toBe(true);
  });

  it('a reason error from the server goes under the field', () => {
    run.mockReturnValue(
      throwError(() =>
        problem('VALIDATION_ERROR', [{ field: 'reason', code: 'TOO_LONG', message: '' }]),
      ),
    );
    const { el, type, press } = render();

    type('Suspicious activity');
    press('Block');

    expect(el.querySelector('mat-error')?.textContent).toContain('Too long.');
    expect(close).not.toHaveBeenCalled();
    expect(ref.disableClose).toBe(false);
  });

  it.each(['INVALID_STATE_TRANSITION', 'RESOURCE_NOT_FOUND'])(
    '%s: says so, only Close is left and it asks the page to reload',
    (code) => {
      run.mockReturnValue(throwError(() => problem(code)));
      const { el, type, press, button } = render();

      type('Suspicious activity');
      press('Block');

      expect(el.querySelector('[role=alert]')?.textContent).toContain(
        'The page will show the current status.',
      );
      expect(button('Block')).toBeUndefined();
      press('Close');
      expect(close).toHaveBeenCalledWith(RELOAD);
    },
  );

  it('other errors: message, and the admin can try again', () => {
    run.mockReturnValue(throwError(() => problem('SELF_ACTION_FORBIDDEN')));
    const { el, type, press, button } = render();

    type('Suspicious activity');
    press('Block');

    expect(el.querySelector('[role=alert]')?.textContent).toContain(
      'You cannot do this to your own account.',
    );
    expect(button('Block').disabled).toBe(false);
  });
});

describe('reasonValidator', () => {
  const check = (required: boolean, value: string) =>
    reasonValidator(required)(new FormControl(value, { nonNullable: true }));

  it('required: empty and blank fail, 5 characters pass', () => {
    expect(check(true, '')).toEqual({ required: true });
    expect(check(true, '    ')).toEqual({ required: true });
    expect(check(true, 'abcd')).toEqual({ tooShort: true });
    expect(check(true, 'abcde')).toBeNull();
  });

  it('optional: empty passes, but a given reason still needs 5 characters', () => {
    expect(check(false, '')).toBeNull();
    expect(check(false, 'ok')).toEqual({ tooShort: true });
  });
});
