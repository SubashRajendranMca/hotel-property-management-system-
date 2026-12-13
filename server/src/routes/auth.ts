import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { pmsRepo, toSafeUser } from '../lib/repository.ts';
import { authenticate, signAuthToken, type AuthenticatedRequest } from '../middleware/auth.ts';

const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const registerSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email().max(120),
  password: z.string().min(8).max(128),
});

const demoLoginSchema = z.object({
  role: z.enum(['MANAGER', 'FRONT_DESK', 'HOUSEKEEPING']),
});

authRouter.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid email and password.' });
    return;
  }

  try {
    const user = await pmsRepo.findUserByEmail(parsed.data.email);
    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = signAuthToken({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    res.json({ token, user: toSafeUser(user) });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Authentication failed.' });
  }
});

authRouter.post('/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Provide name (min 2 chars), valid email, and password (min 8 chars).',
    });
    return;
  }

  try {
    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    // Public self-registration defaults to FRONT_DESK to prevent privilege escalation
    const user = await pmsRepo.createUser({
      name: parsed.data.name,
      email: parsed.data.email,
      passwordHash,
      role: 'FRONT_DESK',
    });

    const token = signAuthToken({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    res.status(201).json({ token, user: toSafeUser(user) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Registration failed.';
    res.status(400).json({ error: message });
  }
});

// One-click demo authentication for Manager, Front Desk, and Housekeeping roles
authRouter.post('/demo-login', async (req, res) => {
  const parsed = demoLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid demo role.' });
    return;
  }

  try {
    const user = await pmsRepo.findDemoUserByRole(parsed.data.role);
    if (!user) {
      res.status(404).json({ error: 'Demo account not available.' });
      return;
    }

    const token = signAuthToken({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    res.json({ token, user: toSafeUser(user) });
  } catch (err) {
    console.error('Demo login error:', err);
    res.status(500).json({ error: 'Demo login failed.' });
  }
});

authRouter.get('/me', authenticate, async (req: AuthenticatedRequest, res) => {
  try {
    const user = await pmsRepo.findUserById(req.user!.sub);
    if (!user) {
      res.status(404).json({ error: 'User no longer exists.' });
      return;
    }
    res.json({ user: toSafeUser(user) });
  } catch (err) {
    console.error('Profile fetch error:', err);
    res.status(500).json({ error: 'Failed to load profile.' });
  }
});

export { authRouter };
