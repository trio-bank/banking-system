import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AuthStore } from '../../core/auth/auth.store';
import { AdminShell } from './admin-shell';

@Component({ template: '' })
class EmptyPage {}

describe('AdminShell', () => {
  const render = async (url: string) => {
    const fixture = TestBed.createComponent(AdminShell);
    await TestBed.inject(Router).navigateByUrl(url);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  // [label, href, aria-current] of every toolbar link
  const links = (el: HTMLElement) =>
    [...el.querySelectorAll<HTMLAnchorElement>('.links a')].map((a) => [
      a.querySelector('.label')?.textContent?.trim(),
      a.getAttribute('href'),
      a.getAttribute('aria-current'),
    ]);

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: EmptyPage }]),
        { provide: AuthStore, useValue: { logout: vi.fn() } },
      ],
    });
  });

  it('shows the five admin links and marks the current one', async () => {
    const el = await render('/admin/customers');

    expect(links(el)).toEqual([
      ['Customers', '/admin/customers', 'page'],
      ['Transactions', '/admin/transactions', null],
      ['Branch', '/admin/branch', null],
      ['Audit', '/admin/audit', null],
      ['Ledger', '/admin/ledger', null],
    ]);
  });

  it('keeps the section active on its sub-pages and ignores the query', async () => {
    expect(links(await render('/admin/customers/42'))[0][2]).toBe('page');
    expect(links(await render('/admin/transactions?status=COMPLETED'))[1][2]).toBe('page');
  });

  it('does not take a longer path with the same start as its own', async () => {
    const el = await render('/admin/auditors');

    expect(links(el).every(([, , current]) => current === null)).toBe(true);
  });

  it('has the Log out button', async () => {
    const el = await render('/admin/ledger');

    expect(el.querySelector('app-logout-button')?.textContent).toContain('Log out');
  });
});
