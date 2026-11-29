import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  activeFilters,
  HistoryFilters,
  HistoryFilterValue,
  historyQuery,
  NO_FILTERS,
} from './history-filters';

describe('historyQuery', () => {
  it('no filters → only page and size', () => {
    expect(historyQuery(NO_FILTERS, 0, 20)).toEqual({ page: 0, size: 20 });
  });

  it('sends only the filters that are set', () => {
    expect(
      historyQuery(
        { from: '2026-11-01', to: '', direction: 'OUTGOING', types: ['CASH_WITHDRAWAL'] },
        2,
        20,
      ),
    ).toEqual({
      from: '2026-11-01',
      direction: 'OUTGOING',
      type: ['CASH_WITHDRAWAL'],
      page: 2,
      size: 20,
    });
  });

  it('counts dates as one filter, and types as one', () => {
    expect(activeFilters(NO_FILTERS)).toBe(0);
    expect(
      activeFilters({
        from: '2026-11-01',
        to: '2026-11-30',
        direction: 'INCOMING',
        types: ['INTEREST', 'TAX'],
      }),
    ).toBe(3);
  });
});

describe('HistoryFilters', () => {
  let fixture: ComponentFixture<HistoryFilters>;
  let el: HTMLElement;
  let emitted: HistoryFilterValue[];

  const render = async (accountType: 'PERSONAL' | 'SAVINGS' | null = 'PERSONAL') => {
    fixture = TestBed.createComponent(HistoryFilters);
    fixture.componentRef.setInput('accountId', 'acc-1');
    fixture.componentRef.setInput('accountType', accountType);
    emitted = [];
    fixture.componentInstance.changed.subscribe((v) => emitted.push(v));
    el = fixture.nativeElement;
    await settle();
  };
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const button = (label: string) =>
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes(label),
    )!;
  const press = async (label: string) => {
    button(label).click();
    await settle();
  };
  /** What the calendar does when two days are clicked, then it closes. */
  const pickPeriod = async (start: Date | null, end: Date | null) => {
    const page = fixture.componentInstance as unknown as {
      form: HistoryFilters['form'];
      periodPicked(): void;
    };
    page.form.controls.period.setValue({ start, end });
    page.periodPicked();
    await settle();
  };

  it('direction is always in sight and sends the choice at once', async () => {
    await render();
    await press('Outgoing');

    expect(emitted.at(-1)).toEqual({ ...NO_FILTERS, direction: 'OUTGOING' });
    expect(el.querySelector('input[type=date]')).toBeNull(); // dates are behind "Filters"
  });

  it('"Filters" opens the period and the types', async () => {
    await render();
    await press('Filters');

    expect(button('Filters').getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelector('mat-date-range-input')).not.toBeNull();
    expect(el.querySelector('mat-select')).not.toBeNull();
  });

  it('a period is sent as yyyy-MM-dd and shown as dd.MM.yyyy', async () => {
    await render();
    await press('Filters');
    await pickPeriod(new Date(2026, 10, 1), new Date(2026, 10, 15));

    expect(emitted.at(-1)).toEqual({ ...NO_FILTERS, from: '2026-11-01', to: '2026-11-15' });
    expect(el.querySelector<HTMLInputElement>('input[matStartDate]')?.value).toBe('01.11.2026');
    expect(button('Filters').textContent).toContain('1');
  });

  it('the fields are read-only: days are picked in the calendar only', async () => {
    await render();
    await press('Filters');
    expect(el.querySelector('input[matStartDate]')?.hasAttribute('readonly')).toBe(true);
    expect(el.querySelector('input[matEndDate]')?.hasAttribute('readonly')).toBe(true);
  });

  it('closing the calendar without a change sends nothing again', async () => {
    await render();
    await press('Filters');
    await pickPeriod(new Date(2026, 10, 1), null);
    const before = emitted.length;
    await pickPeriod(new Date(2026, 10, 1), null);

    expect(emitted.length).toBe(before);
  });

  it('the cross clears only the period', async () => {
    await render();
    await press('Incoming');
    await press('Filters');
    await pickPeriod(new Date(2026, 10, 1), new Date(2026, 10, 2));
    el.querySelector<HTMLButtonElement>('[aria-label="Clear the period"]')!.click();
    await settle();

    expect(emitted.at(-1)).toEqual({ ...NO_FILTERS, direction: 'INCOMING' });
  });

  it.each([
    ['PERSONAL', ['Transfer', 'Own transfer', 'Cash deposit', 'Cash withdrawal']],
    ['SAVINGS', ['Own transfer', 'Transfer', 'Interest', 'Tax']],
  ] as const)('%s account offers only its types', async (type, labels) => {
    await render(type);
    await press('Filters');
    el.querySelector<HTMLElement>('.mat-mdc-select-trigger')!.click();
    await settle();

    const options = [...document.querySelectorAll('mat-option')].map((o) => o.textContent?.trim());
    expect(options).toEqual([...labels]);
  });

  it('"Clear all" is in the open panel, only when something is on, and resets all', async () => {
    await render();
    await press('Filters');
    expect(button('Clear all')).toBeUndefined();

    await press('Incoming');
    await press('Clear all');

    expect(emitted.at(-1)).toEqual(NO_FILTERS);
    expect(button('Clear all')).toBeUndefined();
  });

  it('there is no Clear button outside the panel', async () => {
    await render();
    await press('Incoming');
    expect(button('Clear')).toBeUndefined();
  });

  it('on phones the Filters button has no visible label but keeps its name', async () => {
    await render();
    const more = el.querySelector('.more')!;
    expect(more.querySelector('.phone-name')?.textContent).toBe('Filters');
  });

  it('another account starts with empty filters, without sending them', async () => {
    await render();
    await press('Incoming');
    const before = emitted.length;

    fixture.componentRef.setInput('accountId', 'acc-2');
    await settle();

    expect(emitted.length).toBe(before);
    expect(el.querySelector('.mat-button-toggle-checked')?.textContent?.trim()).toBe('All');
  });
});
