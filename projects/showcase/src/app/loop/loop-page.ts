import { Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Select } from '@openng/optimus-ui/select';
import { SelectButton } from '@openng/optimus-ui/selectbutton';
import { Tag } from '@openng/optimus-ui/tag';
import { OxEmptyState } from 'optimus-ext/empty-state';
import { KINDS } from 'optimus-ext-templates/feedback-button/widget/questions';
import { since } from 'optimus-ext-templates/feedback-button/widget/words';
import { IssueView } from './issue-view';
import { Loop } from './loop';
import { type Person, STATES, type State, wanted } from './model';

/** Everything people asked for, for everybody: what is wanted most, what is being made, and what came of it. */
@Component({
  selector: 'sc-loop',
  imports: [FormsModule, IssueView, OxEmptyState, RouterLink, Select, SelectButton, Tag],
  template: `
    @if (!loop.on()) {
      <ox-empty-state kind="offline" title="AppLoop is not running" text="Start it with “npm run apploop”, and reload this page." [showActionButton]="false" />
    } @else {
      <div class="bar" [class.away]="one()">
        <p-selectbutton size="small" ariaLabel="Which" [allowEmpty]="false" [options]="groups" optionLabel="name" optionValue="id" [ngModel]="group()" (ngModelChange)="group.set($event)" />
        <p-selectbutton size="small" ariaLabel="Order" [allowEmpty]="false" [options]="orders" optionLabel="name" optionValue="id" [ngModel]="order()" (ngModelChange)="order.set($event)" />
        <label>You are <p-select size="small" appendTo="body" ariaLabel="You are" [options]="people()" optionLabel="name" [ngModel]="loop.me()" (ngModelChange)="be($event)" /></label>
      </div>
      <div class="split" [class.open]="one()">
        <ul>
          @for (own of shown(); track own.number) {
            <li><a [routerLink]="['/loop', own.number]" [class.now]="own.number === one()?.number" [attr.aria-current]="own.number === one()?.number ? 'true' : null">
              <span class="votes" [attr.aria-label]="wanted(own) + ' want it'"><i class="pi pi-chevron-up" aria-hidden="true"></i>{{ wanted(own) }}</span>
              <span class="what"><b>{{ own.title }}</b><small><i [class]="kinds[own.kind].icon" aria-hidden="true"></i> {{ loop.nameOf(own.by) }}, {{ since(own.at) }}@if (own.talk.length) {, {{ own.talk.length }} <i class="pi pi-comment" role="img" aria-label="comments"></i>}</small><p-tag [severity]="states[own.state].tone" [value]="states[own.state].name" /></span>
              @if (own.news.includes(loop.me()?.id ?? '')) { <span class="dot" role="img" aria-label="News"></span> }
            </a></li>
          } @empty { @if (loop.loaded()) { <li><ox-empty-state compact [showActionButton]="false" title="Nothing here" text="Tell what you would like with the button Feedback." /></li> } }
        </ul>
        @if (one(); as own) {
          <div><a class="nx-link back" routerLink="/loop">All of them</a><sc-loop-issue [issue]="own" /></div>
        } @else if (number() && loop.loaded()) { <ox-empty-state title="There is no such number" [showActionButton]="false" /> }
      </div>
    }
  `,
  styles: `
    .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 0.75rem 1rem; margin-bottom: 1.25rem; }
    label { display: flex; align-items: center; gap: 0.5rem; margin-inline-start: auto; color: var(--p-text-muted-color); }
    .split { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.5rem 2rem; align-items: start; }
    .split.open { grid-template-columns: minmax(16rem, 22rem) minmax(0, 1fr); }
    ul { display: grid; gap: 0.5rem; margin: 0; padding: 0; list-style: none; }
    li > a { display: flex; align-items: flex-start; gap: 0.875rem; padding: 0.875rem 1rem; border: 1px solid var(--p-content-border-color); border-radius: var(--p-content-border-radius); background: var(--p-content-background); color: inherit; text-decoration: none; }
    li > a:hover { border-color: var(--p-primary-color); }
    li > a:focus-visible { outline: 2px solid var(--p-primary-color); outline-offset: 2px; }
    li > a.now { border-color: var(--p-primary-color); }
    .votes { display: grid; justify-items: center; min-width: 1.5rem; font-weight: 600; font-variant-numeric: tabular-nums; }
    .votes i { color: var(--p-text-muted-color); font-size: 0.75rem; }
    .what { display: grid; flex: 1; justify-items: start; gap: 0.25rem; min-width: 0; }
    b { font-weight: 600; overflow-wrap: anywhere; }
    small { color: var(--p-text-muted-color); font-size: 0.8125rem; }
    small i { font-size: 0.75rem; }
    .dot { flex: none; width: 0.5rem; height: 0.5rem; margin-top: 0.375rem; border-radius: 50%; background: var(--p-primary-color); }
    .back { display: none; margin-bottom: 1rem; }
    @media (max-width: 60rem) {
      .split.open { grid-template-columns: minmax(0, 1fr); }
      .split.open > ul, .bar.away > p-selectbutton { display: none; }
      .back { display: inline-block; }
    }
  `,
})
export class LoopPage {
  /** From the address. */
  readonly number = input<string>();
  protected readonly loop = inject(Loop);
  protected readonly groups: { readonly id: State['group'] | 'all'; readonly name: string }[] = [{ id: 'all', name: 'All' }, { id: 'open', name: 'Wanted' }, { id: 'busy', name: 'Being made' }, { id: 'live', name: 'Live' }];
  protected readonly orders = [{ id: 'votes', name: 'Most wanted' }, { id: 'new', name: 'Newest' }];
  protected readonly group = signal<State['group'] | 'all'>('all');
  protected readonly order = signal<'votes' | 'new'>('votes');
  protected readonly people = computed(() => [...(this.loop.hello()?.people ?? [])]);
  protected readonly one = computed(() => this.loop.one(Number(this.number())));
  protected readonly shown = computed(() => this.loop.issues().filter(({ state }) => this.group() === 'all' || STATES[state].group === this.group())
    .sort((a, b) => (this.order() === 'votes' ? wanted(b) - wanted(a) : 0) || b.at.localeCompare(a.at)));
  protected readonly kinds = KINDS;
  protected readonly states = STATES;
  protected readonly wanted = wanted;
  protected readonly since = since;
  protected be(person: Person): void {
    this.loop.be(person);
  }
}
