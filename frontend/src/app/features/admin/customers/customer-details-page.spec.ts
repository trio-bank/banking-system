import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of, throwError } from 'rxjs';
import {
  AdminCustomerDetailsDto,
  AdminUserDto,
  ProblemDetail,
  StatusChangeRequest,
} from '../../../core/api/models';
import { AdminApi } from '../../../core/api/services/admin-api';
import { backUrlFrom } from '../back-to-search';
import { RELOAD, StatusChangeData } from '../status-change-dialog';
import { accountAction, CustomerDetailsPage, userActions } from './customer-details-page';
import { CustomerSearchPage } from './customer-search-page';

const ID = '149ca121-0d61-4034-a855-6853ecd48a34';

const details = (
  extra: Partial<AdminCustomerDetailsDto['user']> = {},
): AdminCustomerDetailsDto => ({
  customer: {
    id: ID,
    customerNumber: '10000010',
    firstName: 'Anna',
    lastName: 'Nowak',
    pesel: '90051412343',
    peselMasked: '*******2343',
    dateOfBirth: '1990-05-14',
    email: 'anna.demo@example.com',
    phoneNumber: '+48501000001',
    address: {
      street: 'Krakowska',
      buildingNumber: '12A',
      apartmentNumber: '4',
      postalCode: '45-018',
      city: 'Opole',
      countryCode: 'PL',
    },
    createdAt: '2026-11-20T17:43:51.112Z',
  },
  user: {
    id: 'u-1',
    email: 'anna.demo@example.com',
    role: 'CUSTOMER',
    status: 'ACTIVE',
    statusReason: null,
    failedLoginAttempts: 0,
    lockedUntil: null,
    lastLoginAt: null,
    createdAt: '2026-11-20T17:43:51.112Z',
    ...extra,
  },
  accounts: [
    {
      id: 'a-1',
      iban: 'PL12999000121000000000000013',
      name: 'Trio Personal Account',
      type: 'PERSONAL',
      productCode: 'PERSONAL_STANDARD',
      productName: 'Trio Personal Account',
      currency: 'PLN',
      balance: '3020.00',
      status: 'ACTIVE',
      interestRate: '0.0000',
      accruedInterest: null,
      openedAt: '2026-11-20T17:43:51.112Z',
      customerId: ID,
      statusReason: null,
    },
    {
      id: 'a-2',
      iban: 'PL82999000121000000000000014',
      name: 'Holiday savings',
      type: 'SAVINGS',
      productCode: 'SAVINGS_STANDARD',
      productName: 'Trio Savings Account',
      currency: 'PLN',
      balance: '2000.00',
      status: 'BLOCKED',
      interestRate: '4.0000',
      accruedInterest: '0.000000',
      openedAt: '2026-11-20T17:43:51.112Z',
      customerId: ID,
      statusReason: 'Court order',
    },
  ],
});

const problem = (code: string) => ({ code, errors: [] }) as unknown as ProblemDetail;

describe('CustomerDetailsPage', () => {
  const getCustomer = vi.fn();
  const searchCustomers = vi.fn();
  const blockUser = vi.fn();
  const unblockUser = vi.fn();
  const unlockUser = vi.fn();
  const blockAccount = vi.fn();
  const unblockAccount = vi.fn();
  // The dialog is tested on its own; here it closes at once with `closeWith`.
  let closeWith: unknown;
  let dialogData: StatusChangeData<AdminUserDto> | undefined;
  const openDialog = vi.fn((_: unknown, config: { data: StatusChangeData<AdminUserDto> }) => {
    dialogData = config.data;
    return { afterClosed: () => of(closeWith) };
  });
  let harness: RouterTestingHarness;

  const open = async (url = `/admin/customers/${ID}`) => {
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    harness.detectChanges();
    return harness.routeNativeElement as HTMLElement;
  };

  // "dt: dd" pairs of one card
  const rows = (el: HTMLElement, heading: string) => {
    const section = [...el.querySelectorAll('section')].find(
      (s) => s.querySelector('h2')?.textContent?.trim() === heading,
    )!;
    return [...section.querySelectorAll('dl > div')].map(
      (div) =>
        `${div.querySelector('dt')?.textContent?.trim()}: ${div
          .querySelector('dd')
          ?.textContent?.replace(/\s+/g, ' ')
          .trim()}`,
    );
  };

  beforeEach(() => {
    getCustomer.mockReset().mockReturnValue(of(details()));
    [blockUser, unblockUser, unlockUser, blockAccount, unblockAccount, openDialog].forEach((fn) =>
      fn.mockClear(),
    );
    closeWith = undefined;
    dialogData = undefined;
    searchCustomers
      .mockReset()
      .mockReturnValue(of({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'admin/customers', component: CustomerSearchPage },
            { path: 'admin/customers/:customerId', component: CustomerDetailsPage },
          ],
          withComponentInputBinding(),
        ),
        {
          provide: AdminApi,
          useValue: {
            getCustomer,
            searchCustomers,
            blockUser,
            unblockUser,
            unlockUser,
            blockAccount,
            unblockAccount,
          },
        },
        { provide: MatDialog, useValue: { open: openDialog } },
      ],
    });
  });

  it('TC-61 shows the profile with the full PESEL', async () => {
    const el = await open();

    expect(getCustomer).toHaveBeenCalledWith(ID);
    expect(el.querySelector('h1')?.textContent?.trim()).toBe('Anna Nowak');
    expect(el.querySelector('.title')?.textContent).toContain('Customer no. 10000010');
    expect(rows(el, 'Profile')).toEqual([
      'PESEL: 90051412343',
      'Date of birth: 14.05.1990',
      'Email: anna.demo@example.com',
      'Phone: +48501000001',
      'Address: Krakowska 12A/4, 45-018 Opole',
      'Customer since: 20.11.2026',
    ]);
  });

  it('shows the login: status, failed logins, never logged in', async () => {
    const el = await open();

    expect(rows(el, 'Login')).toEqual([
      'Login email: anna.demo@example.com',
      'Status: Active',
      'Failed logins: 0',
      'Last login: Never',
    ]);
  });

  it('a locked user: reason, failed logins in red and the lock end', async () => {
    getCustomer.mockReturnValue(
      of(
        details({
          status: 'LOCKED',
          statusReason: 'Too many failed logins',
          failedLoginAttempts: 5,
          lockedUntil: '2026-12-12T10:15:00Z',
        }),
      ),
    );
    const el = await open();
    const login = rows(el, 'Login');

    expect(login[1]).toBe('Status: Locked · Too many failed logins');
    expect(login[2]).toBe('Failed logins: 5');
    expect(login[3]).toMatch(/^Locked until: 12\.12\.2026, \d\d:15$/);
    expect(el.querySelector('.warn')).not.toBeNull();
    expect(el.querySelector('.title .status-chip')?.textContent?.trim()).toBe('Locked');
  });

  it('lists all accounts, blocked ones too, with the reason', async () => {
    const el = await open();
    const cells = [...el.querySelectorAll('tr[mat-row]')].map((tr) =>
      [...tr.querySelectorAll('td')].map((td) => td.textContent?.replace(/\s+/g, ' ').trim()),
    );

    expect(cells).toEqual([
      [
        'Trio Personal Account',
        'PL12 9990 0012 1000 0000 0000 0013',
        'Personal',
        '3 020,00 zł',
        'Active',
        'Block',
      ],
      [
        'Holiday savings',
        'PL82 9990 0012 1000 0000 0000 0014',
        'Savings',
        '2 000,00 zł',
        'Blocked Court order',
        'Unblock',
      ],
    ]);
  });

  it('a wrong id says "not found" without Try again', async () => {
    getCustomer.mockReturnValue(throwError(() => problem('RESOURCE_NOT_FOUND')));
    const el = await open();

    expect(el.querySelector('h1')?.textContent?.trim()).toBe('Customer not found');
    expect(el.querySelector('[role=alert]')).toBeNull();
  });

  it('other errors: banner, Try again asks again', async () => {
    getCustomer.mockReturnValue(throwError(() => problem('INTERNAL_ERROR')));
    const el = await open();

    expect(el.querySelector('[role=alert]')?.textContent).toContain('Something went wrong');
    getCustomer.mockReturnValue(of(details()));
    el.querySelector<HTMLButtonElement>('[role=alert] button')!.click();
    harness.detectChanges();

    expect(el.querySelector('h1')?.textContent?.trim()).toBe('Anna Nowak');
  });

  it('"Customers" goes back to the search the admin came from', async () => {
    await open('/admin/customers?q=nowak&page=2');
    await TestBed.inject(Router).navigateByUrl(`/admin/customers/${ID}`, {
      state: { back: '/admin/customers?q=nowak&page=2' },
    });
    harness.detectChanges();
    const el = harness.routeNativeElement as HTMLElement;

    expect(el.querySelector('a.back')?.getAttribute('href')).toBe(
      '/admin/customers?q=nowak&page=2',
    );
  });

  it('"Customers" opens the plain list when the page was opened directly', async () => {
    const el = await open();

    expect(el.querySelector('a.back')?.getAttribute('href')).toBe('/admin/customers');
  });

  describe('US-18 block, unblock, unlock', () => {
    const buttons = (el: HTMLElement) =>
      [...el.querySelectorAll('.actions button')].map((b) => b.textContent?.trim());
    const press = (el: HTMLElement, label: string) => {
      [...el.querySelectorAll<HTMLButtonElement>('.actions button')]
        .find((b) => b.textContent?.trim() === label)!
        .click();
      harness.detectChanges();
    };
    const send = (request: StatusChangeRequest) => {
      let result: unknown;
      (dialogData!.run(request) as Observable<unknown>).subscribe((r) => (result = r));
      return result;
    };

    it.each([
      ['ACTIVE', ['Block']],
      ['LOCKED', ['Unlock', 'Block']],
      ['BLOCKED', ['Unblock']],
      ['PENDING_VERIFICATION', []],
    ] as const)('a %s user gets %j', async (status, expected) => {
      getCustomer.mockReturnValue(of(details({ status })));
      const el = await open();

      expect(buttons(el)).toEqual(expected);
    });

    it('Block asks for a reason, calls D3 and shows the new status', async () => {
      const el = await open();
      const blocked = {
        ...details().user,
        status: 'BLOCKED' as const,
        statusReason: 'Fraud check',
      };
      blockUser.mockReturnValue(of(blocked));
      closeWith = blocked;

      press(el, 'Block');

      expect(dialogData).toMatchObject({ title: 'Block Anna Nowak?', reasonRequired: true });
      expect(send({ reason: 'Fraud check' })).toEqual(blocked);
      expect(blockUser).toHaveBeenCalledWith('u-1', { reason: 'Fraud check' });
      expect(el.querySelector('.title .status-chip')?.textContent?.trim()).toBe('Blocked');
      expect(el.querySelector('.notice')?.textContent).toBe('Anna Nowak is blocked.');
      expect(buttons(el)).toEqual(['Unblock']);
    });

    it('Unlock calls D5, the reason is optional', async () => {
      getCustomer.mockReturnValue(of(details({ status: 'LOCKED' })));
      unlockUser.mockReturnValue(of({}));
      const el = await open();

      press(el, 'Unlock');
      expect(dialogData?.reasonRequired).toBe(false);
      send({});

      expect(unlockUser).toHaveBeenCalledWith('u-1', {});
    });

    it('Unblock calls D4 with the reason given', async () => {
      getCustomer.mockReturnValue(of(details({ status: 'BLOCKED' })));
      unblockUser.mockReturnValue(of({}));
      const el = await open();

      press(el, 'Unblock');
      send({ reason: 'Checked by phone' });

      expect(unblockUser).toHaveBeenCalledWith('u-1', { reason: 'Checked by phone' });
    });

    it('Cancel changes nothing', async () => {
      const el = await open();

      press(el, 'Block');

      expect(el.querySelector('.title .status-chip')?.textContent?.trim()).toBe('Active');
      expect(el.querySelector('.notice')?.textContent).toBe('');
    });

    it('loads the customer again when the dialog says the data is out of date', async () => {
      const el = await open();
      closeWith = RELOAD;
      getCustomer.mockReturnValue(of(details({ status: 'BLOCKED' })));

      press(el, 'Block');

      expect(getCustomer).toHaveBeenCalledTimes(2);
      expect(el.querySelector('.title .status-chip')?.textContent?.trim()).toBe('Blocked');
    });
  });

  describe('US-19 block and unblock accounts', () => {
    const accountButtons = (el: HTMLElement) =>
      [...el.querySelectorAll('tr[mat-row]')].map(
        (tr) => tr.querySelector('.mat-column-actions button')?.textContent?.trim() ?? null,
      );
    const pressInRow = (el: HTMLElement, row: number) => {
      el.querySelectorAll<HTMLButtonElement>('tr[mat-row] .mat-column-actions button')[row].click();
      harness.detectChanges();
    };
    const statuses = (el: HTMLElement) =>
      [...el.querySelectorAll('tr[mat-row] .mat-column-status .status-chip')].map((c) =>
        c.textContent?.trim(),
      );

    it('an active account gets Block, a blocked one Unblock, a closed one nothing', async () => {
      const d = details();
      d.accounts.push({ ...d.accounts[0], id: 'a-3', name: 'Old', status: 'CLOSED' });
      getCustomer.mockReturnValue(of(d));
      const el = await open();

      expect(accountButtons(el)).toEqual(['Block', 'Unblock', null]);
    });

    it('Block needs a reason, calls D6 and shows the account blocked', async () => {
      const el = await open();
      // Like the mock: only the changed fields come back.
      const answer = { id: 'a-1', status: 'BLOCKED', statusReason: 'Court order' };
      blockAccount.mockReturnValue(of(answer));
      closeWith = answer;

      pressInRow(el, 0);
      expect(dialogData).toMatchObject({
        title: 'Block "Trio Personal Account"?',
        reasonRequired: true,
      });
      (dialogData!.run({ reason: 'Court order' }) as Observable<unknown>).subscribe();

      expect(blockAccount).toHaveBeenCalledWith('a-1', { reason: 'Court order' });
      expect(statuses(el)).toEqual(['Blocked', 'Blocked']);
      expect(el.querySelector('tr[mat-row] .mat-column-status')?.textContent).toContain(
        'Court order',
      );
      expect(el.querySelector('tr[mat-row] .mat-column-balance')?.textContent).toMatch(/3\s020,00/);
      expect(el.querySelector('.notice')?.textContent).toBe('"Trio Personal Account" is blocked.');
    });

    it('Unblock calls D7, the reason is optional', async () => {
      const el = await open();
      unblockAccount.mockReturnValue(of({}));

      pressInRow(el, 1);
      expect(dialogData?.reasonRequired).toBe(false);
      (dialogData!.run({}) as Observable<unknown>).subscribe();

      expect(unblockAccount).toHaveBeenCalledWith('a-2', {});
    });
  });
});

describe('accountAction', () => {
  it('maps the account status to its button', () => {
    expect(accountAction('ACTIVE')).toBe('block');
    expect(accountAction('BLOCKED')).toBe('unblock');
    expect(accountAction('CLOSED')).toBeNull();
  });
});

describe('userActions', () => {
  it('unknown statuses get no buttons', () => {
    expect(userActions('CLOSED')).toEqual([]);
    expect(userActions('SOMETHING_NEW' as never)).toEqual([]);
  });
});

describe('backUrlFrom', () => {
  const URL = '/admin/customers';
  it('takes only a URL of the given search from the history state', () => {
    expect(backUrlFrom({ back: '/admin/customers?q=an' }, URL)).toBe('/admin/customers?q=an');
    expect(backUrlFrom({ back: '/admin/transactions?page=2' }, URL)).toBe(URL);
    expect(backUrlFrom({ back: 'https://evil.example' }, URL)).toBe(URL);
    expect(backUrlFrom({ back: 42 }, URL)).toBe(URL);
    expect(backUrlFrom(null, URL)).toBe(URL);
  });
});
