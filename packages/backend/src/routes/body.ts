import { Router, Request, Response } from 'express';
import {
  BodyError, addPerson, assignWeighIn, bodyOverview, personFor, readings, removePerson, removeWeighIn, updatePerson, type Who,
} from '../body/body';
import { answerWellbeing, fillDay, fillDayAnswer, unskipWellbeing, updateWellbeing, wellbeingFor } from '../body/wellbeing';

/** The Body page (body/body.ts): who steps on the bathroom scale, their weigh-ins and measures. Signed in. */
export const bodyRouter = Router();

const who = (req: Request): Who => ({ userId: Number(req.user!.sub), admin: req.user!.role === 'admin' });
const STATUS = { VALIDATION_ERROR: 400, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409 } as const;

function send(res: Response, run: () => unknown, ok = 200) {
  try {
    const out = run();
    if (out === undefined) res.status(204).end();
    else res.status(ok).json(out);
  } catch (err) {
    if (err instanceof BodyError) res.status(STATUS[err.code]).json({ error: err.message, code: err.code });
    else throw err;
  }
}

const idOf = (req: Request) => Number(req.params.id);

// GET /api/body
bodyRouter.get('/', (req, res) => send(res, () => bodyOverview(who(req))));

// GET /api/body/people/:id
bodyRouter.get('/people/:id', (req, res) => send(res, () => personFor(idOf(req), who(req))));

// GET /api/body/people/:id/readings?days=365 (0: all)
bodyRouter.get('/people/:id/readings', (req, res) => {
  const raw = req.query.days === undefined ? 365 : Number(req.query.days);
  if (!Number.isInteger(raw) || raw < 0 || raw > 3650) {
    return res.status(400).json({ error: 'days must be a whole number from 0 to 3650', code: 'VALIDATION_ERROR' });
  }
  send(res, () => ({ readings: readings(idOf(req), raw, who(req)) }));
});

// POST /api/body/people — { name, userId?, sex, birthDate, heightCm, athlete?, unit? }
bodyRouter.post('/people', (req, res) => send(res, () => addPerson(req.body ?? {}, who(req)), 201));

// PATCH /api/body/people/:id
bodyRouter.patch('/people/:id', (req, res) => send(res, () => updatePerson(idOf(req), req.body ?? {}, who(req))));

// DELETE /api/body/people/:id
bodyRouter.delete('/people/:id', (req, res) => send(res, () => { removePerson(idOf(req), who(req)); }));

// GET /api/body/people/:id/wellbeing — their goal and targets (theirs, or shared with admins)
bodyRouter.get('/people/:id/wellbeing', (req, res) => send(res, () => wellbeingFor(idOf(req), who(req))));

// PATCH /api/body/people/:id/wellbeing — { goal?, limits?: { protein, fluids }, overrides?, sharedWithAdmins? }
bodyRouter.patch('/people/:id/wellbeing', (req, res) => send(res, () => updateWellbeing(idOf(req), req.body ?? {}, who(req))));

// POST /api/body/people/:id/wellbeing/answers — { questionId, answer, via? }: today's question answered
// (or { answer: { skipped: true } } for "Skip today"). Answers the well-being again, with the next question.
bodyRouter.post('/people/:id/wellbeing/answers', (req, res) => send(res, () => {
  const b = req.body ?? {};
  return answerWellbeing(idOf(req), b.questionId, b.answer, b.via === 'push' ? 'push' : 'app', who(req));
}));

// DELETE /api/body/people/:id/wellbeing/skip — "Ask me after all": takes back today's "Skip today". Answers the well-being again.
bodyRouter.delete('/people/:id/wellbeing/skip', (req, res) => send(res, () => unskipWellbeing(idOf(req), who(req))));

// GET /api/body/people/:id/wellbeing/days/:day — a day to fill in by hand (today or the two before): its questions and answers
bodyRouter.get('/people/:id/wellbeing/days/:day', (req, res) => send(res, () => fillDay(idOf(req), req.params.day, who(req))));

// PUT /api/body/people/:id/wellbeing/days/:day/:questionId — { answer } (null clears it). Gives { day, wellbeing } back.
bodyRouter.put('/people/:id/wellbeing/days/:day/:questionId', (req, res) => send(res, () => {
  const b = req.body ?? {};
  if (!('answer' in b)) throw new BodyError('answer is required (null clears it)');
  return fillDayAnswer(idOf(req), req.params.day, req.params.questionId, b.answer, who(req));
}));

// PATCH /api/body/weigh-ins/:id — { personId: number | null }
bodyRouter.patch('/weigh-ins/:id', (req, res) => {
  const body = (req.body ?? {}) as { personId?: unknown };
  if (!('personId' in body)) return res.status(400).json({ error: 'personId is required (null for nobody)', code: 'VALIDATION_ERROR' });
  send(res, () => assignWeighIn(idOf(req), body.personId, who(req)));
});

// DELETE /api/body/weigh-ins/:id
bodyRouter.delete('/weigh-ins/:id', (req, res) => send(res, () => { removeWeighIn(idOf(req), who(req)); }));
