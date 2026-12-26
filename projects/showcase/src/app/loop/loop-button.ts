import { Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { FeedbackWidget } from 'optimus-ext-templates/feedback-button/widget/feedback-widget';
import { type FeedbackSetup, SETUP } from 'optimus-ext-templates/feedback-button/widget/model';
import { Loop } from './loop';
import { TryBar } from './try-bar';

/** What AppLoop adds to the app: the feedback button, or in a copy to try, the bar to change it with. */
@Component({
  selector: 'sc-loop-button',
  imports: [FeedbackWidget, TryBar],
  template: `
    @if (loop.hello()?.trying) { <sc-loop-try /> }
    @else { <ox-feedback-widget [api]="loop.api" [setup]="setup" [page]="page()" [more]="more()" /> }
  `,
})
export class LoopButton {
  protected readonly loop = inject(Loop);
  private readonly router = inject(Router);
  protected readonly page = toSignal(this.router.events.pipe(map(() => this.router.url)), { initialValue: this.router.url });
  protected readonly more = computed(() => ({ 'Signed in': this.loop.me()?.name ?? '' }));
  /** Nobody answers questions here yet, and a compliment is nothing to build. */
  protected readonly setup: FeedbackSetup = { ...SETUP, kinds: ['idea', 'problem'], text: 'Everybody can see it and vote for it. You hear when it is made.' };
}
