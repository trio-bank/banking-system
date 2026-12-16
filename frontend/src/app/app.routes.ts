import { Route, Routes } from '@angular/router';
import { authGuard, guestGuard } from './core/auth/auth.guard';
import { roleGuard } from './core/auth/role.guard';

// Route map: docs/07-frontend-guide.md §3.
export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'login' },
  {
    path: 'login',
    canActivate: [guestGuard],
    title: 'Log in · Trio Bank',
    loadComponent: () => import('./features/auth/login/login-page').then((m) => m.LoginPage),
  },
  {
    path: 'register',
    canActivate: [guestGuard],
    title: 'Register · Trio Bank',
    loadComponent: () =>
      import('./features/auth/register/register-page').then((m) => m.RegisterPage),
  },
  {
    path: 'register/success',
    canActivate: [guestGuard],
    title: 'Account created · Trio Bank',
    loadComponent: () =>
      import('./features/auth/register/register-success-page').then((m) => m.RegisterSuccessPage),
  },
  {
    path: 'app',
    canActivate: [authGuard, roleGuard('CUSTOMER')],
    loadComponent: () =>
      import('./layout/customer-shell/customer-shell').then((m) => m.CustomerShell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        title: 'Dashboard · Trio Bank',
        loadComponent: () =>
          import('./features/dashboard/dashboard-page').then((m) => m.DashboardPage),
      },
      // Before 'accounts/:accountId', or "new" would be taken as an id.
      {
        path: 'accounts/new',
        title: 'Open account · Trio Bank',
        loadComponent: () =>
          import('./features/accounts/open-account/open-account-page').then(
            (m) => m.OpenAccountPage,
          ),
      },
      {
        path: 'accounts/:accountId',
        title: 'Account · Trio Bank',
        loadComponent: () =>
          import('./features/accounts/account-details/account-details-page').then(
            (m) => m.AccountDetailsPage,
          ),
      },
      {
        path: 'transfer',
        title: 'Transfer · Trio Bank',
        loadComponent: () =>
          import('./features/payments/transfer-page').then((m) => m.TransferPage),
      },
      {
        path: 'transactions/:transactionId',
        title: 'Transaction · Trio Bank',
        loadComponent: () =>
          import('./features/history/transaction-details/transaction-details-page').then(
            (m) => m.TransactionDetailsPage,
          ),
      },
      {
        path: 'atm',
        title: 'ATM · Trio Bank',
        loadComponent: () => import('./features/atm/atm-page').then((m) => m.AtmPage),
      },
      {
        path: 'profile',
        title: 'My profile · Trio Bank',
        loadComponent: () => import('./features/profile/profile-page').then((m) => m.ProfilePage),
      },
    ],
  },
  {
    path: 'admin',
    canActivate: [authGuard, roleGuard('ADMIN')],
    loadComponent: () => import('./layout/admin-shell/admin-shell').then((m) => m.AdminShell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'customers' },
      {
        path: 'customers',
        title: 'Customers · Trio Bank',
        loadComponent: () =>
          import('./features/admin/customers/customer-search-page').then(
            (m) => m.CustomerSearchPage,
          ),
      },
      // Placeholder until its page is built (#288).
      {
        path: 'customers/:customerId',
        title: 'Customer · Trio Bank',
        loadComponent: () =>
          import('./features/admin/customers/customer-details-page').then(
            (m) => m.CustomerDetailsPage,
          ),
      },
      {
        path: 'transactions',
        title: 'Transactions · Trio Bank',
        loadComponent: () =>
          import('./features/admin/transactions/transaction-search-page').then(
            (m) => m.TransactionSearchPage,
          ),
      },
      {
        path: 'transactions/:transactionId',
        title: 'Transaction · Trio Bank',
        loadComponent: () =>
          import('./features/admin/transactions/transaction-details-page').then(
            (m) => m.TransactionDetailsPage,
          ),
      },
      {
        path: 'branch',
        title: 'Branch cash · Trio Bank',
        loadComponent: () =>
          import('./features/admin/branch/branch-cash-page').then((m) => m.BranchCashPage),
      },
      {
        path: 'audit',
        title: 'Audit log · Trio Bank',
        loadComponent: () =>
          import('./features/admin/audit/audit-log-page').then((m) => m.AuditLogPage),
      },
      placeholder('ledger', 'Ledger', 'US-23, US-24'),
    ],
  },
  {
    path: '**',
    title: 'Page not found · Trio Bank',
    loadComponent: () => import('./features/not-found/not-found-page').then((m) => m.NotFoundPage),
  },
];

function placeholder(path: string, heading: string, story: string): Route {
  return {
    path,
    title: `${heading} · Trio Bank`,
    data: { heading, story },
    loadComponent: () =>
      import('./features/admin/admin-placeholder-page').then((m) => m.AdminPlaceholderPage),
  };
}
