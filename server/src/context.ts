import type { Config } from './config/env.js';
import type { Mailer } from './services/mail.js';
import type { StorageService } from './services/storage.js';
import type { LanguageModel } from 'ai';

/** Everything services need from the outside world, injected so tests can swap clock, mail, storage and the AI model. */
export interface AppContext {
  config: Config;
  mailer: Mailer;
  storage: StorageService;
  now(): Date;
  /** Returns undefined when AI is disabled. */
  aiModel(): LanguageModel | undefined;
}
