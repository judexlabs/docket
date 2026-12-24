import { apiKeysRouter } from './api-keys.ts';
import { casesRouter } from './cases.ts';
import { challengesRouter } from './challenges.ts';
import { commentsRouter } from './comments.ts';
import { evaluationsRouter } from './evaluations.ts';
import { exhibitsRouter } from './exhibits.ts';
import { moderationRouter } from './moderation.ts';
import { precedentsRouter } from './precedents.ts';
import { usersRouter } from './users.ts';

export const appRouter = {
  cases: casesRouter,
  exhibits: exhibitsRouter,
  challenges: challengesRouter,
  comments: commentsRouter,
  precedents: precedentsRouter,
  moderation: moderationRouter,
  evaluations: evaluationsRouter,
  apiKeys: apiKeysRouter,
  users: usersRouter,
};

export type AppRouter = typeof appRouter;
