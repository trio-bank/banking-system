import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

// Stands in for admin pages that aren't built yet; heading and story come from the route data.
@Component({
  selector: 'app-admin-placeholder-page',
  template: `
    <h1>{{ data['heading'] }}</h1>
    <p>Coming with {{ data['story'] }}.</p>
  `,
})
export class AdminPlaceholderPage {
  protected readonly data = inject(ActivatedRoute).snapshot.data;
}
