import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Loop } from './loop/loop';
import { LoopButton } from './loop/loop-button';

@Component({
  selector: 'sc-root',
  imports: [LoopButton, RouterOutlet],
  template: `
    <router-outlet />
    @defer (when loop.on()) { <sc-loop-button /> }
  `,
})
export class App {
  protected readonly loop = inject(Loop);
  constructor() {
    void this.loop.start();
  }
}
