import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { getFirebaseClients } from '../config/firebase.js';
import { db } from '../services/db.js';

export function signAuthToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
    },
    env.jwtSecret,
    { expiresIn: '24h' }
  );
}

export async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required. Missing Bearer token.' });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({ error: 'Empty authentication token.' });
    }

    let decoded = null;
    const { firebaseEnabled, firebaseAuth } = getFirebaseClients();

    // First try local JWT (works for both local store and hybrid backend-issued sessions)
    try {
      decoded = jwt.verify(token, env.jwtSecret);
    } catch {
      decoded = null;
    }

    // If not a local JWT and Firebase Auth is active, verify Firebase ID token
    if (!decoded && firebaseEnabled && firebaseAuth) {
      try {
        const fbDecoded = await firebaseAuth.verifyIdToken(token);
        decoded = {
          sub: fbDecoded.uid,
          email: fbDecoded.email,
          role: fbDecoded.role,
        };
      } catch {
        decoded = null;
      }
    }

    if (!decoded?.sub) {
      return res.status(401).json({ error: 'Invalid or expired authentication token.' });
    }

    const user = await db.getById('users', decoded.sub);
    if (!user || user.active === false) {
      return res.status(401).json({ error: 'User account not found or deactivated.' });
    }

    const { passwordHash, ...safeUser } = user;
    req.user = safeUser;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Access denied. Required role: ${allowedRoles.join(' or ')}.`,
      });
    }
    next();
  };
}
