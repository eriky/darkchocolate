import { Injectable, computed, signal } from '@angular/core';
import type { FeedbackApi, Part, Report } from 'optimus-ext-templates/feedback-button/widget/model';
import { type Hello, type Issue, type Person, STATES, wanted } from './model';

const ME = 'apploop-person';
const HERE = ['localhost', '127.0.0.1'];

/** Everything between the app and AppLoop. Without one that answers, the app shows nothing of it. */
@Injectable({ providedIn: 'root' })
export class Loop {
  readonly hello = signal<Hello | null>(null);
  readonly on = computed(() => !!this.hello());
  readonly issues = signal<readonly Issue[]>([]);
  readonly loaded = signal(false);
  /** Why the last thing you did was refused. */
  readonly problem = signal<string | null>(null);
  readonly me = signal<Person | null>(null);
  /** What this copy of the app is made for. */
  readonly trying = computed(() => this.one(this.hello()?.trying));
  private base = '';

  one(number: number | null | undefined): Issue | undefined {
    return this.issues().find((own) => own.number === number);
  }
  nameOf(id: string): string {
    return this.hello()?.people.find((own) => own.id === id)?.name ?? 'AppLoop';
  }
  /** Who asked for it and the developers can change it. */
  mayTry(issue: Issue): boolean {
    return !!this.me()?.dev || issue.by === this.me()?.id;
  }
  /** Who asked for it says that this is it. */
  mayAgree(issue: Issue): boolean {
    return issue.state === 'ready' && issue.by === this.me()?.id;
  }
  /** After that, a developer puts it live. */
  mayPublish(issue: Issue): boolean {
    return issue.state === 'agreed' && !!this.me()?.dev;
  }

  /** Asks whether there is an AppLoop. Only from this machine: a visitor's browser has no business there. */
  async start(base = document.querySelector<HTMLMetaElement>('meta[name=apploop]')?.content): Promise<void> {
    if (!base || !HERE.includes(location.hostname) || window.top !== window) return;
    this.base = base;
    const hello = await this.get<Hello>('/api/hello').catch(() => null);
    if (!hello) return;
    const asked = new URLSearchParams(location.search).get('as') ?? localStorage.getItem(ME);
    this.be(hello.people.find(({ id }) => id === asked) ?? hello.people.find(({ dev }) => !dev) ?? hello.people[0]);
    this.hello.set(hello);
    new EventSource(`${base}/api/events`).onmessage = () => void this.load();
  }
  be(person: Person): void {
    this.me.set(person);
    localStorage.setItem(ME, person.id);
  }
  private async load(): Promise<void> {
    const issues = await this.get<readonly Issue[]>('/api/issues').catch(() => null);
    if (issues) this.issues.set(issues);
    this.loaded.set(true);
  }
  private async get<T>(path: string): Promise<T> {
    const answer = await fetch(this.base + path);
    if (!answer.ok) throw new Error('AppLoop does not answer.');
    return (await answer.json()) as T;
  }
  private async post<T>(path: string, body: unknown = {}): Promise<T> {
    const answer = await fetch(this.base + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-person': this.me()?.id ?? '' }, body: JSON.stringify(body) }).catch(() => null);
    const own = (await answer?.json().catch(() => null)) as (T & { problem?: string }) | null;
    if (!answer?.ok || !own) throw new Error(own?.problem ?? 'AppLoop does not answer.');
    return own;
  }
  /** Whether it was done; if not, `problem` says why. */
  async act(number: number, what: 'vote' | 'seen' | 'comment' | 'go' | 'change' | 'agree' | 'publish' | 'stop' | 'undo', body: { readonly text?: string; readonly part?: (Part & { readonly page: string }) | null } = {}): Promise<boolean> {
    this.problem.set(null);
    try {
      await this.post(`/api/issues/${number}/${what}`, body);
      return true;
    } catch (error) {
      this.problem.set((error as Error).message);
      return false;
    }
  }
  lines(number: number, step: string): Promise<readonly string[]> {
    return this.get(`/api/issues/${number}/lines?step=${encodeURIComponent(step)}`);
  }
  file(number: number, name: string): string {
    return `${this.base}/api/issues/${number}/files/${name}`;
  }

  /** What the feedback button asks and sends. */
  readonly api: FeedbackApi = {
    send: async (report: Report) => {
      const { number } = await this.post<{ readonly number: number }>('/api/issues', report);
      return { id: `${number}`, number };
    },
    mine: computed(() => {
      const me = this.me()?.id ?? '';
      return this.issues().filter(({ by }) => by === me).sort((a, b) => b.at.localeCompare(a.at)).map((own) => {
        const { name, tone } = STATES[own.state];
        return { id: `${own.number}`, number: own.number, kind: own.kind, title: own.title, at: own.at, news: own.news.includes(me), state: { name, tone: tone === 'danger' ? ('warn' as const) : tone }, talk: own.talk.map(({ id, by, at, text }) => ({ id, by: this.nameOf(by), mine: by === me, at, text })) };
      });
    }),
    seen: (id) => void this.act(Number(id), 'seen'),
    answer: (id, text) => void this.act(Number(id), 'comment', { text }),
    vote: (id) => void this.act(Number(id), 'vote'),
    ideas: (words) => {
      const looked = words.toLowerCase().split(/\W+/).filter((word) => word.length > 3);
      const hits = (own: Issue) => looked.filter((word) => `${own.title} ${Object.values(own.answers).join(' ')}`.toLowerCase().includes(word)).length;
      return this.issues().filter((own) => own.kind === 'idea' && !['live', 'stopped'].includes(own.state) && own.by !== this.me()?.id && hits(own) > 0).sort((a, b) => hits(b) - hits(a)).slice(0, 3)
        .map((own) => ({ id: `${own.number}`, title: own.title, text: String(own.answers['why'] ?? ''), votes: wanted(own), voted: own.votes.includes(this.me()?.id ?? ''), state: STATES[own.state].name }));
    },
    help: () => [],
  };
}
