import { TestBed } from '@angular/core/testing';
import { AppFooter } from './app-footer';

describe('AppFooter', () => {
  it('says it is a study project, with this year and no links', () => {
    const fixture = TestBed.createComponent(AppFooter);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.textContent).toContain(`© ${new Date().getFullYear()} Trio Bank`);
    expect(el.textContent).toContain('Educational project, not a real bank');
    expect(el.querySelector('a')).toBeNull();
  });
});
