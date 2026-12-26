import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Button } from '@openng/optimus-ui/button';
import { Tag } from '@openng/optimus-ui/tag';
import { Textarea } from '@openng/optimus-ui/textarea';
import { Draft } from 'optimus-ext-templates/feedback-button/widget/draft';
import { ErrorLog } from 'optimus-ext-templates/feedback-button/widget/facts';
import { Pointer } from 'optimus-ext-templates/feedback-button/widget/pointer';
import { Loop } from './loop';
import { type Issue, STATES, isBusy, isTried } from './model';

/** Lies over a copy of the app that was made for one number: point at a thing, say what should be different, and see it change. */
@Component({
  selector: 'sc-loop-try',
  imports: [Button, FormsModule, Pointer, Tag, Textarea],
  providers: [Draft, ErrorLog],
  template: `
    @if (loop.trying(); as own) {
      @if (!draft.pointing()) {
        @if (small()) {
          <p-button class="small" icon="pi pi-sparkles" [label]="'Trying number ' + own.number" (onClick)="small.set(false)" />
        } @else {
          <section aria-label="Trying a change">
            <header>
              <a [href]="board()"><small>Number {{ own.number }}</small><b>{{ own.title }}</b></a>
              <p-tag [severity]="states[own.state].tone" [value]="states[own.state].name" />
              <p-button size="small" severity="secondary" [text]="true" [rounded]="true" icon="pi pi-minus" ariaLabel="Make this small" title="Make this small" (onClick)="small.set(true)" />
            </header>
            @if (busy()) { <p role="status"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i>{{ own.state === 'building' ? 'The page changes by itself.' : 'You see the new version. It is being checked: ' + step() }}</p> }
            @else if (own.state === 'question') { <p>{{ question() }}</p> }
            @else if (own.state === 'live') { <p>It is live. <a class="nx-link" [href]="loop.hello()?.live">Open the app</a></p> }
            @else if (own.state === 'agreed') { <p>{{ loop.nameOf(own.by) }} is happy with it. {{ loop.mayPublish(own) ? 'Have a last look, and put it live.' : 'A developer has a last look and puts it live.' }}</p> }
            @else if (own.summary) { <p>{{ own.summary }}</p> }
            @if (loop.mayTry(own) && (isTried(own) || own.state === 'question')) {
              <form (submit)="$event.preventDefault(); send(own)">
                @if (draft.part(); as part) { <span class="part"><i class="pi pi-map-marker" aria-hidden="true"></i><span>{{ part.name }}</span><p-button size="small" severity="secondary" [text]="true" [rounded]="true" icon="pi pi-times" ariaLabel="Not about this part" (onClick)="draft.part.set(null)" /></span> }
                <textarea pTextarea rows="2" [autoResize]="true" [attr.aria-label]="ask()" [placeholder]="ask()" [ngModelOptions]="{ standalone: true }" [ngModel]="text()" (ngModelChange)="text.set($event)" (keydown.enter)="$event.preventDefault(); send(own)"></textarea>
                <div>
                  @if (isTried(own)) { <p-button size="small" severity="secondary" icon="pi pi-bullseye" label="Point at it" (onClick)="draft.pointing.set(true)" /> }
                  <p-button size="small" type="submit" [label]="own.state === 'question' ? 'Answer' : 'Change it'" [disabled]="!text().trim()" />
                  @if (loop.mayAgree(own)) { <p-button class="live" size="small" severity="success" icon="pi pi-check" label="This is it" (onClick)="loop.act(own.number, 'agree')" /> }
                  @if (loop.mayPublish(own)) { <p-button class="live" size="small" severity="success" icon="pi pi-check" label="Put it live" (onClick)="loop.act(own.number, 'publish')" /> }
                </div>
              </form>
            }
            @if (loop.problem(); as problem) { <p class="bad" role="alert">{{ problem }}</p> }
          </section>
        }
      } @else { <ox-feedback-pointer /> }
    }
  `,
  styles: `
    :host { display: contents; }
    section, .small { position: fixed; right: 1.5rem; bottom: 1.5rem; z-index: 1000; }
    section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.75rem; box-sizing: border-box; width: min(25rem, 100vw - 2rem); max-height: calc(100dvh - 3rem); padding: 1rem; border: 1px solid var(--p-overlay-modal-border-color); border-radius: var(--p-overlay-modal-border-radius); background: var(--p-overlay-modal-background); color: var(--p-overlay-modal-color); box-shadow: var(--p-overlay-modal-shadow); overflow: auto; }
    header { display: flex; align-items: flex-start; gap: 0.5rem; }
    header a { flex: 1; min-width: 0; color: inherit; text-decoration: none; }
    header a:hover b { text-decoration: underline; }
    small { display: block; color: var(--p-text-muted-color); font-size: 0.8125rem; }
    b { font-weight: 600; overflow-wrap: anywhere; }
    p { margin: 0; }
    p i { margin-inline-end: 0.5rem; }
    .bad { color: var(--p-red-500); }
    form { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.5rem; }
    form div { display: flex; flex-wrap: wrap; gap: 0.5rem; }
    .live { margin-inline-start: auto; }
    .part { display: flex; align-items: center; gap: 0.375rem; min-width: 0; color: var(--p-primary-color); }
    .part span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    @media (max-width: 40rem) { section, .small { right: 1rem; bottom: 1rem; } }
  `,
  host: { 'data-feedback-out': '' },
})
export class TryBar {
  protected readonly loop = inject(Loop);
  protected readonly draft = inject(Draft);
  private readonly router = inject(Router);
  protected readonly small = signal(false);
  protected readonly text = signal('');
  protected readonly states = STATES;
  protected readonly isTried = isTried;
  protected readonly busy = computed(() => !!this.loop.trying() && isBusy(this.loop.trying()!));
  protected readonly step = computed(() => this.loop.trying()?.steps.filter(({ state }) => state === 'running').map(({ name }) => name).join(', ') || STATES[this.loop.trying()?.state ?? 'building'].name);
  protected readonly question = computed(() => this.loop.trying()?.talk.filter(({ question }) => question).at(-1)?.text ?? '');
  protected readonly ask = computed(() => (this.loop.trying()?.state === 'question' ? 'Your answer' : 'What should be different?'));
  protected readonly board = computed(() => `${this.loop.hello()?.live}loop/${this.loop.trying()?.number}`);

  protected async send(own: Issue): Promise<void> {
    const text = this.text().trim();
    if (!text) return;
    const part = this.draft.part();
    const done = await (own.state === 'question' ? this.loop.act(own.number, 'comment', { text }) : this.loop.act(own.number, 'change', { text, part: part && { ...part, page: this.router.url } }));
    if (!done) return;
    this.text.set('');
    this.draft.part.set(null);
  }
}
