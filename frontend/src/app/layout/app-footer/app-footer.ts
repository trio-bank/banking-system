import { Component } from '@angular/core';

/**
 * One quiet line at the bottom of desktop pages, like real web banking has. No links: there
 * are no such pages. Says plainly it's a study project, so the demo never passes for a real
 * bank. Phones have none: the bottom tabs are there (docs/07 §13.2).
 */
@Component({
  selector: 'app-footer',
  template: `
    <footer>
      <span>© {{ year }} Trio Bank</span>
      <span>Educational project, not a real bank</span>
      <span>Never share your password</span>
    </footer>
  `,
  styles: `
    :host {
      display: none;
    }

    @media (min-width: 768px) {
      :host {
        display: block;
      }
    }

    footer {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 4px 0;
      padding: 20px 16px 24px;
      color: var(--tb-muted);
      font: var(--mat-sys-body-small);
      text-align: center;
    }

    // A dot between the parts; '' after the slash = nothing for screen readers.
    span {
      white-space: nowrap; // a part never breaks inside; the line breaks between parts
    }

    span + span::before {
      content: '·' / '';
      margin: 0 8px;
    }
  `,
})
export class AppFooter {
  protected readonly year = new Date().getFullYear();
}
