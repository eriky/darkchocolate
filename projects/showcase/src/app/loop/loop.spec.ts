import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { appConfig } from '../app.config';
import { IssueView } from './issue-view';
import { Loop } from './loop';
import { LoopPage } from './loop-page';
import type { Hello, Issue } from './model';
import { TryBar } from './try-bar';

const HELLO: Hello = { name: 'Test', trying: null, live: 'http://localhost:4300/', people: [{ id: 'dev', name: 'Dana', dev: true }, { id: 'noor', name: 'Noor', dev: false }, { id: 'teun', name: 'Teun', dev: false }] };
const issue = (number: number, own: Partial<Issue> = {}): Issue => ({ number, kind: 'idea', title: `Idea ${number}`, answers: { want: `Idea ${number}`, why: 'It takes long' }, part: null, facts: [], pictures: [], by: 'noor', at: `2026-12-2${number}T10:00:00Z`, state: 'new', votes: [], talk: [], steps: [], news: [], round: 0, cost: 0, preview: null, summary: '', ...own });

function begin(issues: readonly Issue[], me = 'noor', trying: number | null = null) {
  TestBed.configureTestingModule({ providers: [...appConfig.providers, provideRouter([])] });
  const loop = TestBed.inject(Loop);
  loop.hello.set({ ...HELLO, trying });
  loop.me.set(HELLO.people.find(({ id }) => id === me)!);
  loop.issues.set(issues);
  loop.loaded.set(true);
  const act = vi.spyOn(loop, 'act').mockResolvedValue(true);
  return { loop, act };
}
const buttons = (host: HTMLElement) => [...host.querySelectorAll('button')].map((own) => own.textContent!.trim()).filter(Boolean);

describe('what people asked for', () => {
  it('has the most wanted first', async () => {
    begin([issue(1), issue(2, { votes: ['teun', 'dev'] }), issue(3)]);
    const page = TestBed.createComponent(LoopPage);
    await page.whenStable();
    expect([...page.nativeElement.querySelectorAll('li b')].map((own: Element) => own.textContent)).toEqual(['Idea 2', 'Idea 3', 'Idea 1']);
  });

  it('says so when AppLoop does not run', async () => {
    TestBed.configureTestingModule({ providers: [...appConfig.providers, provideRouter([])] });
    const page = TestBed.createComponent(LoopPage);
    await page.whenStable();
    expect(page.nativeElement.textContent).toContain('AppLoop is not running');
  });

  it.each([
    ['dev', 'new', ['Go, make it', 'Not for now']],
    ['noor', 'new', []],
    ['noor', 'ready', ['This is it']],
    ['teun', 'ready', []],
    ['dev', 'ready', ['Stop']],
    ['noor', 'agreed', []],
    ['dev', 'agreed', ['Put it live', 'Stop']],
    ['dev', 'live', ['Take it back']],
    ['dev', 'failed', ['Try again', 'Stop']],
  ] as const)('gives %s at “%s” what fits: %j', async (me, state, expected) => {
    begin([issue(1, { state })], me);
    const view = TestBed.createComponent(IssueView);
    view.componentRef.setInput('issue', issue(1, { state }));
    await view.whenStable();
    expect(buttons(view.nativeElement.querySelector('.buttons'))).toEqual(expected);
  });

  it('does not show what the person who asked wrote as HTML', async () => {
    const bad = issue(1, { title: '<img src=x onerror=alert(1)>', talk: [{ id: 's1', by: 'teun', at: '2026-12-21T10:00:00Z', text: '<b class="evil">hi</b>' }] });
    begin([bad]);
    const view = TestBed.createComponent(IssueView);
    view.componentRef.setInput('issue', bad);
    await view.whenStable();
    expect(view.nativeElement.querySelector('.evil, img[src=x]')).toBeNull();
  });

  it('keeps what you type when somebody else votes meanwhile', async () => {
    begin([issue(1)]);
    const view = TestBed.createComponent(IssueView);
    view.componentRef.setInput('issue', issue(1));
    await view.whenStable();
    const field = view.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
    field.value = 'Half a sen';
    field.dispatchEvent(new Event('input'));
    view.componentRef.setInput('issue', issue(1, { votes: ['teun'] }));
    await view.whenStable();
    expect(field.value).toBe('Half a sen');
    view.componentRef.setInput('issue', issue(2));
    await view.whenStable();
    expect(field.value).toBe('');
  });

  it('sends what should be different from the copy you try', async () => {
    const { act } = begin([issue(1, { state: 'ready', summary: 'There is a button.' })], 'noor', 1);
    const bar = TestBed.createComponent(TryBar);
    await bar.whenStable();
    const field = bar.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
    field.value = 'Make it blue';
    field.dispatchEvent(new Event('input'));
    await bar.whenStable();
    [...bar.nativeElement.querySelectorAll('button')].find((own: HTMLElement) => own.textContent!.includes('Change it')).click();
    expect(act).toHaveBeenCalledWith(1, 'change', { text: 'Make it blue', part: null });
  });

  it.each([
    ['noor', 'ready', 'This is it', 'agree'],
    ['dev', 'agreed', 'Put it live', 'publish'],
  ] as const)('lets %s at “%s” press “%s” in the copy', async (me, state, label, what) => {
    const { act } = begin([issue(1, { state })], me, 1);
    const bar = TestBed.createComponent(TryBar);
    await bar.whenStable();
    [...bar.nativeElement.querySelectorAll('button')].find((own: HTMLElement) => own.textContent!.trim() === label).click();
    expect(act).toHaveBeenCalledWith(1, what);
  });

  it('gives who asked no way in the copy to put it live', async () => {
    begin([issue(1, { state: 'agreed' })], 'noor', 1);
    const bar = TestBed.createComponent(TryBar);
    await bar.whenStable();
    expect(buttons(bar.nativeElement)).toEqual(['Point at it', 'Change it']);
    expect(bar.nativeElement.textContent).toContain('A developer has a last look');
  });

  it('leads from the copy to the app once it is live', async () => {
    begin([issue(1, { state: 'live' })], 'noor', 1);
    const bar = TestBed.createComponent(TryBar);
    await bar.whenStable();
    expect(bar.nativeElement.querySelector('p a').href).toBe(HELLO.live);
  });

  it('offers ideas of others while you type yours, and tells the button what is yours', () => {
    const { loop } = begin([issue(1, { by: 'teun', title: 'Export the bookings' }), issue(2, { news: ['noor'] })]);
    expect(loop.api.ideas('an export please').map(({ id }) => id)).toEqual(['1']);
    expect(loop.api.mine().map(({ id, news }) => [id, news])).toEqual([['2', true]]);
  });
});
