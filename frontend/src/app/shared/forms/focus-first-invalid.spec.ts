import { focusFirstInvalid } from './focus-first-invalid';

describe('focusFirstInvalid', () => {
  const root = document.createElement('div');

  beforeEach(() => {
    root.innerHTML = `
      <input id="ok" class="ng-valid" />
      <input id="hidden" class="ng-invalid" />
      <input id="name" class="ng-invalid" />
      <textarea id="note" class="ng-invalid"></textarea>`;
    document.body.append(root);
  });

  afterEach(() => root.remove());

  it('focuses the first field with an error', () => {
    focusFirstInvalid(root);
    expect(document.activeElement?.id).toBe('hidden');
  });

  it('skips fields the user cannot see', () => {
    const hidden = root.querySelector<HTMLElement>('#hidden')!;
    hidden.checkVisibility = () => false;
    focusFirstInvalid(root);
    expect(document.activeElement?.id).toBe('name');
  });

  it('does nothing when every field is fine', () => {
    root
      .querySelectorAll('.ng-invalid')
      .forEach((f) => f.classList.replace('ng-invalid', 'ng-valid'));
    focusFirstInvalid(root);
    expect(document.activeElement).toBe(document.body);
  });
});
