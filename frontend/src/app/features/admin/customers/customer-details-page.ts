import { DatePipe, Location } from '@angular/common';
import { Component, effect, inject, input, OnDestroy, signal, untracked } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatTableModule } from '@angular/material/table';
import { Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import {
  AdminCustomerDetailsDto,
  AdminUserDto,
  ProblemDetail,
  StatusChangeRequest,
  UserStatus,
} from '../../../core/api/models';
import { AdminApi } from '../../../core/api/services/admin-api';
import { errorMessage } from '../../../core/errors/error-messages';
import { EnumLabelPipe, IbanPipe, MoneyPipe } from '../../../shared/pipes';
import { formatAddress } from '../../profile/profile-page';
import { RELOAD, StatusChangeData, StatusChangeDialog } from '../status-change-dialog';

export type UserAction = 'block' | 'unblock' | 'unlock';

/** What an admin can do with a user in this status (BR-23, BR-24; D3–D5). */
export function userActions(status: UserStatus): UserAction[] {
  switch (status) {
    case 'ACTIVE':
      return ['block'];
    case 'LOCKED':
      return ['unlock', 'block'];
    case 'BLOCKED':
      return ['unblock'];
    default:
      return []; // PENDING_VERIFICATION, CLOSED and unknown ones
  }
}

export const CUSTOMERS_URL = '/admin/customers';

/** Navigation state the search page sends along, so "Customers" goes back to the same search. */
export interface BackToSearch {
  back?: string;
}

/** Customer details for the admin (US-17, D2): profile with the full PESEL, login, accounts. */
@Component({
  selector: 'app-customer-details-page',
  imports: [
    DatePipe,
    EnumLabelPipe,
    IbanPipe,
    MatButtonModule,
    MatIcon,
    MatTableModule,
    MoneyPipe,
    RouterLink,
  ],
  templateUrl: './customer-details-page.html',
  styleUrls: ['../admin-page.scss', './customer-details-page.scss'],
})
export class CustomerDetailsPage implements OnDestroy {
  private readonly api = inject(AdminApi);
  private readonly dialog = inject(MatDialog);

  /** From the route, :customerId. */
  readonly customerId = input.required<string>();

  // A UrlTree, so the query of the search (?q=…&page=…) comes back too.
  protected readonly back = inject(Router).parseUrl(backUrlFrom(inject(Location).getState()));
  protected readonly accountColumns = ['name', 'iban', 'type', 'balance', 'status'];
  protected readonly address = formatAddress;

  protected readonly details = signal<AdminCustomerDetailsDto | null>(null);
  protected readonly loading = signal(true);
  protected readonly notFound = signal(false);
  protected readonly error = signal<string | null>(null);
  /** "Anna Nowak is blocked." after a change, read out by screen readers. */
  protected readonly notice = signal<string | null>(null);
  protected readonly userActions = userActions;
  private request?: Subscription;

  constructor() {
    effect(() => {
      const id = this.customerId();
      untracked(() => this.load(id));
    });
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
  }

  protected changeUser(action: UserAction): void {
    const d = this.details();
    if (!d) {
      return;
    }
    const name = `${d.customer.firstName} ${d.customer.lastName}`;
    const userId = d.user.id;
    const texts: Record<UserAction, Omit<StatusChangeData<AdminUserDto>, 'run'>> = {
      block: {
        title: `Block ${name}?`,
        text: "They can't log in, and a session they have open ends at once. Their accounts stay as they are.",
        action: 'Block',
        reasonRequired: true,
        danger: true,
      },
      unblock: {
        title: `Unblock ${name}?`,
        text: 'They can log in again. Failed logins start from zero.',
        action: 'Unblock',
        reasonRequired: false,
      },
      unlock: {
        title: `Unlock ${name}?`,
        text: 'Lifts the lock after failed logins now, without waiting. Failed logins start from zero.',
        action: 'Unlock',
        reasonRequired: false,
      },
    };
    const run = (request: StatusChangeRequest) => {
      switch (action) {
        case 'block':
          return this.api.blockUser(userId, { reason: request.reason ?? '' });
        case 'unblock':
          return this.api.unblockUser(userId, request);
        case 'unlock':
          return this.api.unlockUser(userId, request);
      }
    };
    const done: Record<UserAction, string> = {
      block: 'blocked',
      unblock: 'unblocked',
      unlock: 'unlocked',
    };

    this.notice.set(null);
    this.dialog
      .open<StatusChangeDialog<AdminUserDto>, StatusChangeData<AdminUserDto>>(StatusChangeDialog, {
        data: { ...texts[action], run },
        width: '480px',
        maxWidth: 'calc(100vw - 32px)',
      })
      .afterClosed()
      .subscribe((result) => {
        if (result === RELOAD) {
          this.load();
        } else if (result) {
          this.details.update((current) => current && { ...current, user: result });
          this.notice.set(`${name} is ${done[action]}.`);
        }
      });
  }

  protected load(id = this.customerId()): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.notFound.set(false);
    this.error.set(null);
    this.request = this.api.getCustomer(id).subscribe({
      next: (details) => {
        this.details.set(details);
        this.loading.set(false);
      },
      error: (problem: ProblemDetail) => {
        this.details.set(null);
        // A wrong id in the URL is "not found", not something to try again.
        if (problem.code === 'RESOURCE_NOT_FOUND') {
          this.notFound.set(true);
        } else {
          this.error.set(errorMessage(problem.code));
        }
        this.loading.set(false);
      },
    });
  }
}

/** Only our own customer-search URLs, never something else put into the history state. */
export function backUrlFrom(state: unknown): string {
  const back = (state as BackToSearch | null)?.back;
  return typeof back === 'string' && back.startsWith(CUSTOMERS_URL) ? back : CUSTOMERS_URL;
}
