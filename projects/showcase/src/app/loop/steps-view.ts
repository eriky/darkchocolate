import { Component, computed, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { OxLogViewer } from 'optimus-ext/log-viewer';
import { OxStageProgress, type Stage } from 'optimus-ext/stage-progress';
import { Loop } from './loop';
import { type Issue, isBusy } from './model';

const STATUS = { running: 'running', done: 'succeeded', failed: 'failed' } as const;

/** The last round of making and checking, with what each step said. */
@Component({
  selector: 'sc-loop-steps',
  imports: [OxLogViewer, OxStageProgress],
  template: `
    <ox-stage-progress ariaLabel="Steps" selectable [stages]="stages()" [(selectedId)]="open" />
    @if (open()) { <ox-log-viewer height="14rem" ariaLabel="What this step said" emptyText="Nothing yet" [entries]="entries()" [showToolbar]="false" [showHeadings]="false" [wrap]="true" /> }
  `,
  styles: `:host { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.75rem; }`,
})
export class StepsView {
  readonly issue = input.required<Issue>();
  private readonly loop = inject(Loop);
  protected readonly stages = computed<readonly Stage[]>(() => this.issue().steps.filter(({ round }) => round === this.issue().round).map(({ id, name, state, ms }) => ({ id, label: name, status: STATUS[state], durationMs: ms || null })));
  private readonly round = computed(() => `${this.issue().number}/${this.issue().round}`);
  protected readonly open = linkedSignal<string, string | null>({ source: this.round, computation: () => null });
  private readonly lines = signal<readonly string[]>([]);
  protected readonly entries = computed(() => this.lines().map((message, at) => ({ id: `${at}`, message })));

  constructor() {
    effect((stop) => {
      const step = this.open();
      const { number } = this.issue();
      const busy = isBusy(this.issue());
      if (!step) return;
      let gone = false;
      const load = () => this.loop.lines(number, step).then((lines) => gone || this.lines.set(lines), () => undefined);
      void load();
      const timer = busy ? setInterval(load, 1500) : 0;
      stop(() => {
        gone = true;
        clearInterval(timer);
      });
    });
  }
}
