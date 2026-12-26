import { Component, computed, effect, inject, input, linkedSignal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Button } from '@openng/optimus-ui/button';
import { Message } from '@openng/optimus-ui/message';
import { Tag } from '@openng/optimus-ui/tag';
import { Textarea } from '@openng/optimus-ui/textarea';
import { OxPropertyList } from 'optimus-ext/property-list';
import { OxVote } from 'optimus-ext/vote';
import { PictureView } from 'optimus-ext-templates/feedback-button/widget/picture-view';
import { KINDS, inWords } from 'optimus-ext-templates/feedback-button/widget/questions';
import { fullDate, since } from 'optimus-ext-templates/feedback-button/widget/words';
import { Loop } from './loop';
import { type Issue, STATES, isBusy, isTried, wanted } from './model';
import { StepsView } from './steps-view';

/** One number: what was asked, where it is in the loop, the one thing you can do now, and what everybody says. */
@Component({
  selector: 'sc-loop-issue',
  imports: [Button, FormsModule, Message, OxPropertyList, OxVote, PictureView, StepsView, Tag, Textarea],
  template: `
    @let own = issue();
    <header>
      <ox-vote [score]="wanted()" [vote]="voted() ? 1 : 0" [disabled]="own.by === loop.me()?.id" (onVote)="loop.act(own.number, 'vote')" />
      <div>
        <p class="quiet"><i [class]="kind().icon" aria-hidden="true"></i> {{ kind().name }}, number {{ own.number }}. {{ loop.nameOf(own.by) }}, <time [attr.datetime]="own.at" [title]="fullDate(own.at)">{{ since(own.at) }}</time></p>
        <h2>{{ own.title }}</h2>
        <p-tag [severity]="state().tone" [value]="state().name" />
      </div>
    </header>

    <section class="now" aria-label="What happens now">
      <p>{{ next() }}</p>
      <div class="buttons">
        @if (dev() && canGo()) { <p-button icon="pi pi-play" [label]="own.state === 'new' ? 'Go, make it' : 'Try again'" (onClick)="loop.act(own.number, 'go')" /> }
        @if (own.preview; as preview) { <a class="p-button p-component" [class.off]="!preview.up" [attr.href]="preview.up ? address(preview.port) : null" target="_blank" rel="noopener"><i class="pi pi-external-link" aria-hidden="true"></i>{{ !preview.up ? 'Starts up…' : isTried(own) ? 'Try it' : 'Watch it change' }}</a> }
        @if (loop.mayAgree(own)) { <p-button severity="success" icon="pi pi-check" label="This is it" (onClick)="loop.act(own.number, 'agree')" /> }
        @if (loop.mayPublish(own)) { <p-button severity="success" icon="pi pi-check" label="Put it live" (onClick)="loop.act(own.number, 'publish')" /> }
        @if (dev() && canStop()) { <p-button severity="secondary" [text]="true" [label]="own.state === 'new' ? 'Not for now' : 'Stop'" (onClick)="loop.act(own.number, 'stop')" /> }
        @if (dev() && own.state === 'live') { <p-button severity="secondary" [text]="true" icon="pi pi-undo" label="Take it back" (onClick)="loop.act(own.number, 'undo')" /> }
      </div>
      @if (loop.problem(); as problem) { <p-message severity="error" [text]="problem" /> }
      @if (own.steps.length) { <sc-loop-steps [issue]="own" /> }
      @if (dev() && own.cost) { <p class="quiet">{{ own.round }} {{ own.round === 1 ? 'round' : 'rounds' }}, about \${{ own.cost.toFixed(2) }} for the builder</p> }
    </section>

    @if (answers().length) { <dl>@for (one of answers(); track one.id) { <div><dt>{{ one.label }}</dt><dd>{{ one.text }}</dd></div> }</dl> }
    @for (picture of pictures(); track picture.id) { <ox-feedback-picture class="picture" [picture]="picture" /> }

    <section>
      <h3>What people say</h3>
      <ol>
        @for (said of own.talk; track said.id) {
          <li [class.asks]="said.question">
            <p class="quiet"><b>{{ loop.nameOf(said.by) }}</b> {{ since(said.at) }}@if (said.part; as part) {, about {{ part.name }}}</p>
            <p>{{ said.text }}</p>
          </li>
        } @empty { <li class="quiet">Nobody said anything yet.</li> }
      </ol>
      <form (submit)="$event.preventDefault(); say()">
        <textarea pTextarea rows="2" [autoResize]="true" [attr.aria-label]="own.state === 'question' ? 'Your answer' : 'Your comment'" [placeholder]="own.state === 'question' ? 'Answer the question' : 'Say something about it'" [ngModelOptions]="{ standalone: true }" [ngModel]="text()" (ngModelChange)="text.set($event)" (keydown.control.enter)="say()" (keydown.meta.enter)="say()"></textarea>
        <p-button type="submit" severity="secondary" [label]="own.state === 'question' ? 'Answer' : 'Comment'" [disabled]="!text().trim()" />
      </form>
    </section>

    @if (facts()[0].items.length) { <details><summary>Sent along</summary><ox-property-list labelWidth="9rem" [sections]="facts()" />@if (errors(); as lines) { <pre>{{ lines.join('\\n') }}</pre> }</details> }
  `,
  styles: `
    :host { display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 1.5rem; max-width: 48rem; }
    h2, h3, p, dl, dd, ol { margin: 0; }
    h2 { margin-block: 0.125rem 0.5rem; font-size: 1.375rem; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
    h3 { margin-bottom: 0.75rem; font-size: 1rem; font-weight: 600; }
    header { display: flex; align-items: flex-start; gap: 1rem; }
    header > div { min-width: 0; }
    .quiet { color: var(--p-text-muted-color); font-size: 0.8125rem; }
    .quiet b { color: var(--p-text-color); font-weight: 600; }
    .now { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.875rem; padding: 1rem 1.25rem; border: 1px solid var(--p-content-border-color); border-radius: var(--p-content-border-radius); background: var(--p-content-background); }
    .buttons { display: flex; flex-wrap: wrap; gap: 0.5rem; }
    .buttons:empty { display: none; }
    a { text-decoration: none; }
    .off { opacity: 0.6; pointer-events: none; }
    dl { display: grid; gap: 0.75rem; }
    dt { color: var(--p-text-muted-color); font-size: 0.8125rem; }
    dd, li p:last-child { white-space: pre-line; overflow-wrap: anywhere; }
    .picture { width: min(34rem, 100%); border: 1px solid var(--p-content-border-color); border-radius: var(--p-content-border-radius); overflow: hidden; }
    ol { display: grid; gap: 1rem; padding: 0; list-style: none; }
    .asks { padding-inline-start: 0.75rem; border-inline-start: 3px solid var(--p-primary-color); }
    form { display: grid; justify-items: start; gap: 0.5rem; margin-top: 1rem; }
    textarea { width: 100%; }
    summary { cursor: pointer; font-weight: 600; }
    details ox-property-list { margin-top: 0.75rem; }
    pre { padding: 0.75rem; border-radius: var(--p-content-border-radius); background: var(--p-content-hover-background); font-size: 0.8125rem; white-space: pre-wrap; overflow-wrap: anywhere; }
  `,
})
export class IssueView {
  readonly issue = input.required<Issue>();
  protected readonly loop = inject(Loop);
  private readonly number = computed(() => this.issue().number);
  /** What you type stays while the issue changes under it, and goes with another number. */
  protected readonly text = linkedSignal<number, string>({ source: this.number, computation: () => '' });
  protected readonly dev = computed(() => !!this.loop.me()?.dev);
  protected readonly kind = computed(() => KINDS[this.issue().kind]);
  protected readonly state = computed(() => STATES[this.issue().state]);
  protected readonly wanted = computed(() => wanted(this.issue()));
  protected readonly voted = computed(() => this.issue().votes.includes(this.loop.me()?.id ?? ''));
  protected readonly canGo = computed(() => ['new', 'failed', 'stopped'].includes(this.issue().state));
  protected readonly canStop = computed(() => !['live', 'publishing', 'stopped'].includes(this.issue().state));
  /** Whose turn it is, in a sentence. */
  protected readonly next = computed(() => {
    const issue = this.issue();
    const may = this.loop.mayTry(issue);
    const asker = this.loop.nameOf(issue.by);
    switch (issue.state) {
      case 'new': return this.dev() ? 'With your go it is made, checked and put up to try. Nothing goes live yet.' : 'It waits for a developer. Votes and comments help to decide.';
      case 'waiting': return 'It begins as soon as there is room to try one more.';
      case 'building': return 'It is being made. You can watch it change.';
      case 'question': return may ? 'There is a question below. Answer it, and it goes on by itself.' : `It waits for an answer from ${asker}.`;
      case 'checking': return 'It is made. The tests and a second look come now.';
      case 'ready':
        if (this.loop.mayAgree(issue)) return 'Try it. Not quite it? Point at it there and say what should be different. Happy? Say that this is it, and a developer puts it live.';
        return may ? `Try it. Not quite it? Point at it there and say what should be different. When ${asker} is happy with it, you can put it live.` : `You can try it. ${asker} says whether this is it, and a developer puts it live.`;
      case 'agreed': return this.dev() ? `${asker} is happy with it. Try it, read the change on the branch apploop/${issue.number}, and put it live.` : `${asker} is happy with it. A developer has a last look and puts it live.`;
      case 'publishing': return 'It goes live, together with all that went live before it.';
      case 'live': return issue.summary || 'It is live.';
      case 'failed': return this.dev() ? 'It got stuck. Look at the steps below, say what helps, and try again.' : 'It got stuck. A developer looks at it.';
      case 'stopped': return 'It is not made for now. It stays on the list.';
    }
  });
  protected readonly answers = computed(() => {
    const { answers, part, title } = this.issue();
    return this.kind().questions.map((own) => ({ id: own.id, label: own.label, text: own.type === 'part' ? (part?.name ?? '') : inWords(own, answers) })).filter(({ id, text }) => text && !(id === this.kind().names && text.replace(/\.$/, '') === title));
  });
  protected readonly pictures = computed(() => this.issue().pictures.map(({ file, ...own }) => ({ ...own, src: this.loop.file(this.issue().number, file) })));
  protected readonly facts = computed(() => [{ items: this.issue().facts.filter(({ lines }) => !lines).map(({ name, value }) => ({ label: name, value })) }]);
  protected readonly errors = computed(() => this.issue().facts.find(({ lines }) => lines)?.lines);
  protected readonly isTried = isTried;
  protected readonly since = since;
  protected readonly fullDate = fullDate;

  constructor() {
    effect(() => {
      const { number, news } = this.issue();
      const me = this.loop.me();
      if (me && news.includes(me.id)) untracked(() => void this.loop.act(number, 'seen'));
    });
  }
  /** Another port is another place for the browser, so it has to be told who you are. */
  protected address(port: number): string {
    return `http://localhost:${port}/?as=${this.loop.me()?.id ?? ''}`;
  }
  protected async say(): Promise<void> {
    const text = this.text().trim();
    if (text && (await this.loop.act(this.issue().number, 'comment', { text }))) this.text.set('');
  }
}
