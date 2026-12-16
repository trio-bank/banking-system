import { DatePipe, Location } from '@angular/common';
import { Component, effect, inject, input, OnDestroy, signal, untracked } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatTableModule } from '@angular/material/table';
import { Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { AdminCustomerDetailsDto, ProblemDetail } from '../../../core/api/models';
import { AdminApi } from '../../../core/api/services/admin-api';
import { errorMessage } from '../../../core/errors/error-messages';
import { EnumLabelPipe, IbanPipe, MoneyPipe } from '../../../shared/pipes';
import { formatAddress } from '../../profile/profile-page';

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
