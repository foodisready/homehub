import { Router, Request, Response } from 'express';
import {
  listUsers,
  createUser,
  findUserById,
  updatePassword,
  deleteUser,
  NicknameError,
  setUserNicknames,
  setUserUiLang,
  UI_LANGS,
  type Role,
  type UiLang,
} from '../auth/auth.service';
import { requireAdmin } from '../middleware/auth';
import { logger } from '../logger';
import { setHomeOnly } from '../auth/home-only';
import { disconnectAway } from '../socket';
import { PersonalSceneError, setPersonalScenes } from '../nlp/personal-scenes';
import { nicknameProblem } from '../family/page';

export const usersRouter = Router();

// GET /api/users — admin only
usersRouter.get('/', requireAdmin, (_req: Request, res: Response) => {
  res.json(listUsers());
});

// POST /api/users — admin only
usersRouter.post('/', requireAdmin, async (req: Request, res: Response) => {
  const { name, password, role = 'member' } = req.body as {
    name?: string; password?: string; role?: Role;
  };

  if (!name || !password) {
    return res.status(400).json({ error: 'name and password are required', code: 'VALIDATION_ERROR' });
  }
  if (!['admin', 'member'].includes(role)) {
    return res.status(400).json({ error: 'role must be admin or member', code: 'VALIDATION_ERROR' });
  }

  try {
    const user = await createUser(name, password, role);
    logger.info({ createdBy: req.user?.name, newUser: name, role }, 'User created');
    res.status(201).json({ id: user.id, name: user.name, role: user.role, createdAt: user.created_at });
  } catch (err: any) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'Username already exists', code: 'CONFLICT' });
    }
    throw err;
  }
});

// PATCH /api/users/:id/password — own account or admin
usersRouter.patch('/:id/password', async (req: Request, res: Response) => {
  const targetId  = Number(req.params.id);
  const requestor = req.user!;

  // Members can only change their own password
  if (requestor.role !== 'admin' && requestor.sub !== targetId) {
    return res.status(403).json({ error: 'Cannot change another user\'s password', code: 'FORBIDDEN' });
  }

  const target = findUserById(targetId);
  if (!target) return res.status(404).json({ error: 'User not found', code: 'NOT_FOUND' });

  // Settings sent it as `password` until v0.3.34; both are taken, so an open page that hasn't reloaded still works.
  const body = req.body as { newPassword?: unknown; password?: unknown };
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : typeof body.password === 'string' ? body.password : '';
  if (newPassword.length < 8) {
    return res.status(400).json({ error: 'The password must be at least 8 characters.', code: 'VALIDATION_ERROR' });
  }

  await updatePassword(targetId, newPassword);
  logger.info({ changedBy: requestor.name, targetUser: target.name }, 'Password updated');
  res.status(204).send();
});

// PATCH /api/users/:id/home-only { homeOnly } — admin only: a family member's HomeHub only on the home Wi-Fi.
// Never an admin's, so HomeHub's admins can't be locked out.
usersRouter.patch('/:id/home-only', requireAdmin, (req: Request, res: Response) => {
  const target = findUserById(Number(req.params.id));
  if (!target) return res.status(404).json({ error: 'User not found', code: 'NOT_FOUND' });
  const on = (req.body as { homeOnly?: unknown })?.homeOnly;
  if (typeof on !== 'boolean') return res.status(400).json({ error: 'homeOnly must be true or false', code: 'VALIDATION_ERROR' });
  if (target.role === 'admin' && on) {
    return res.status(400).json({ error: 'An admin can always use HomeHub away from home.', code: 'VALIDATION_ERROR' });
  }
  setHomeOnly(target.id, on);
  const closed = on ? disconnectAway(target.id) : 0;
  logger.info({ changedBy: req.user?.name, targetUser: target.name, homeOnly: on, closed }, 'Home Wi-Fi only changed');
  res.json({ id: target.id, homeOnly: on });
});

// PUT /api/users/:id/personal-scenes { personalScenes: [{ sceneId, runSceneId }] } — admin only: when this person
// asks for a scene through their Siri or Chat, the other scene runs (Brenden's "good night" turns off his lamps only).
usersRouter.put('/:id/personal-scenes', (req: Request, res: Response) => {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Only an admin can change this.', code: 'FORBIDDEN' });
  const target = findUserById(Number(req.params.id));
  if (!target) return res.status(404).json({ error: 'User not found', code: 'NOT_FOUND' });
  try {
    const personalScenes = setPersonalScenes(target.id, (req.body as { personalScenes?: unknown })?.personalScenes);
    logger.info({ changedBy: req.user?.name, targetUser: target.id, swaps: personalScenes }, 'Personal scenes changed');
    res.json({ id: target.id, personalScenes });
  } catch (err) {
    if (err instanceof PersonalSceneError) return res.status(400).json({ error: err.message, code: 'VALIDATION_ERROR' });
    throw err;
  }
});

// PUT /api/users/:id/nicknames { nicknames: string[] } — own account or admin: what the family calls them
// (卓羲, Grandma), so 叫卓羲落嚟食飯 pages them, on the speakers and their phone.
usersRouter.put('/:id/nicknames', (req: Request, res: Response) => {
  const targetId = Number(req.params.id);
  const requestor = req.user!;
  if (requestor.role !== 'admin' && requestor.sub !== targetId) {
    return res.status(403).json({ error: 'Only an admin can change someone else’s nicknames.', code: 'FORBIDDEN' });
  }
  const target = findUserById(targetId);
  if (!target) return res.status(404).json({ error: 'User not found', code: 'NOT_FOUND' });
  try {
    const nicknames = setUserNicknames(target.id, (req.body as { nicknames?: unknown })?.nicknames, (n) => nicknameProblem(n, target.id));
    logger.info({ changedBy: requestor.name, targetUser: target.name, count: nicknames.length }, 'Nicknames changed');
    res.json({ id: target.id, nicknames });
  } catch (err) {
    if (err instanceof NicknameError) return res.status(400).json({ error: err.message, code: 'VALIDATION_ERROR' });
    throw err;
  }
});

// PUT /api/users/:id/ui-lang { lang: 'en' | 'yue' | 'zh' | 'vi' } — own account or admin: the language of their
// Shopping page and Shop mode (Settings → Preferences, or People for someone else). The app reloads to use it.
usersRouter.put('/:id/ui-lang', (req: Request, res: Response) => {
  const targetId = Number(req.params.id);
  const requestor = req.user!;
  if (requestor.role !== 'admin' && requestor.sub !== targetId) {
    return res.status(403).json({ error: 'Only an admin can change someone else’s language.', code: 'FORBIDDEN' });
  }
  const target = findUserById(targetId);
  if (!target) return res.status(404).json({ error: 'User not found', code: 'NOT_FOUND' });
  const lang = (req.body as { lang?: unknown })?.lang;
  if (!(UI_LANGS as readonly unknown[]).includes(lang)) {
    return res.status(400).json({ error: `lang must be one of ${UI_LANGS.join(', ')}`, code: 'VALIDATION_ERROR' });
  }
  setUserUiLang(target.id, lang as UiLang);
  logger.info({ changedBy: requestor.name, targetUser: target.name, lang }, 'Shopping language changed');
  res.json({ id: target.id, uiLang: lang });
});

// DELETE /api/users/:id — admin only, cannot delete own account
usersRouter.delete('/:id', requireAdmin, (req: Request, res: Response) => {
  const targetId = Number(req.params.id);

  if (targetId === req.user!.sub) {
    return res.status(400).json({ error: 'Cannot delete your own account', code: 'VALIDATION_ERROR' });
  }

  const deleted = deleteUser(targetId);
  if (!deleted) return res.status(404).json({ error: 'User not found', code: 'NOT_FOUND' });

  logger.info({ deletedBy: req.user?.name, targetId }, 'User deleted');
  res.status(204).send();
});
