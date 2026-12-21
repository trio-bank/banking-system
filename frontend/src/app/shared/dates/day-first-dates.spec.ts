import { dayFromIso, isoDay } from './day-first-dates';

describe('day-first dates', () => {
  it('turns a day into yyyy-MM-dd and back', () => {
    const day = dayFromIso('2026-12-01')!;
    expect([day.getFullYear(), day.getMonth(), day.getDate()]).toEqual([2026, 11, 1]);
    expect(isoDay(day)).toBe('2026-12-01');
    expect(isoDay(null)).toBe('');
  });

  it.each(['2026-02-31', '2026-13-01', '01.12.2026', '', null])('%s is not a day', (value) => {
    expect(dayFromIso(value)).toBeNull();
  });
});
