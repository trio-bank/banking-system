import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { MAT_ICON_DEFAULT_OPTIONS, MatIcon } from '@angular/material/icon';
import { MatToolbarModule } from '@angular/material/toolbar';
import { filter, map } from 'rxjs';
import { LogoutButton } from '../logout-button/logout-button';
import { ThemeToggle } from '../theme-toggle/theme-toggle';

interface NavItem {
  label: string;
  icon: string;
  link: string; // also active on its sub-pages: /admin/customers/42 → Customers
}

const NAV: NavItem[] = [
  { label: 'Customers', icon: 'group', link: '/admin/customers' },
  { label: 'Transactions', icon: 'receipt_long', link: '/admin/transactions' },
  { label: 'Branch', icon: 'storefront', link: '/admin/branch' },
  { label: 'Audit', icon: 'history', link: '/admin/audit' },
  { label: 'Ledger', icon: 'balance', link: '/admin/ledger' },
];

/** Layout for bank staff (/admin/**): black toolbar with the links, no page hero (docs/07 §13.1). */
@Component({
  selector: 'app-admin-shell',
  imports: [RouterOutlet, RouterLink, MatToolbarModule, MatIcon, LogoutButton, ThemeToggle],
  // Here and not in app.config: MatIcon in the root injector adds 13 kB to the first load.
  providers: [
    { provide: MAT_ICON_DEFAULT_OPTIONS, useValue: { fontSet: 'material-symbols-rounded' } },
  ],
  templateUrl: './admin-shell.html',
  styleUrl: './admin-shell.scss',
})
export class AdminShell {
  private readonly router = inject(Router);

  protected readonly nav = NAV;

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );

  protected isActive(item: NavItem): boolean {
    const path = this.url().split(/[?#]/)[0];
    return path === item.link || path.startsWith(`${item.link}/`);
  }
}
