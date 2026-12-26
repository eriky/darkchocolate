import type { Answers, Fact, KindId, Mark, Part } from 'optimus-ext-templates/feedback-button/widget/model';

/** What AppLoop (`apploop/`) sends. */
export type StateId = 'new' | 'waiting' | 'building' | 'question' | 'checking' | 'ready' | 'agreed' | 'publishing' | 'live' | 'failed' | 'stopped';
export interface Person {
  readonly id: string;
  readonly name: string;
  readonly dev: boolean;
}
export interface Hello {
  readonly name: string;
  readonly people: readonly Person[];
  /** The number this copy of the app is made for; the live app has none. */
  readonly trying: number | null;
  readonly live: string;
}
export interface Said {
  readonly id: string;
  readonly by: string;
  readonly at: string;
  readonly text: string;
  readonly question?: boolean;
  readonly part?: Part;
}
export interface Step {
  readonly id: string;
  readonly name: string;
  readonly round: number;
  readonly state: 'running' | 'done' | 'failed';
  readonly at: string;
  readonly ms: number;
}
export interface Issue {
  readonly number: number;
  readonly kind: KindId;
  readonly title: string;
  readonly answers: Answers;
  readonly part: Part | null;
  readonly facts: readonly Fact[];
  readonly pictures: readonly { readonly id: string; readonly name: string; readonly file: string; readonly width: number; readonly height: number; readonly marks: readonly Mark[] }[];
  readonly by: string;
  readonly at: string;
  readonly state: StateId;
  readonly votes: readonly string[];
  readonly talk: readonly Said[];
  readonly steps: readonly Step[];
  readonly news: readonly string[];
  readonly round: number;
  readonly cost: number;
  readonly preview: { readonly port: number; readonly up: boolean } | null;
  readonly summary: string;
}

export interface State {
  readonly name: string;
  readonly tone: 'secondary' | 'info' | 'warn' | 'success' | 'danger';
  readonly group: 'open' | 'busy' | 'live' | 'off';
}
export const STATES: Readonly<Record<StateId, State>> = {
  new: { name: 'Waits for a go', tone: 'secondary', group: 'open' },
  waiting: { name: 'Waits for its turn', tone: 'info', group: 'busy' },
  building: { name: 'Being made', tone: 'info', group: 'busy' },
  question: { name: 'Has a question', tone: 'warn', group: 'busy' },
  checking: { name: 'Being checked', tone: 'info', group: 'busy' },
  ready: { name: 'Ready to try', tone: 'success', group: 'busy' },
  agreed: { name: 'Waits for a last look', tone: 'warn', group: 'busy' },
  publishing: { name: 'Going live', tone: 'info', group: 'busy' },
  live: { name: 'Live', tone: 'success', group: 'live' },
  failed: { name: 'Needs a developer', tone: 'danger', group: 'busy' },
  stopped: { name: 'Not for now', tone: 'secondary', group: 'off' },
};
/** Something happens by itself now. */
export const isBusy = ({ state }: Issue): boolean => ['waiting', 'building', 'checking', 'publishing'].includes(state);
/** It passed its checks, and its copy is up to try. */
export const isTried = ({ state }: Issue): boolean => state === 'ready' || state === 'agreed';
/** Everybody who wants it: who asked for it counts too. */
export const wanted = ({ by, votes }: Issue): number => new Set([by, ...votes]).size;
