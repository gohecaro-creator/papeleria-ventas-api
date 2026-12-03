const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { getJwtSecret } = require('../middleware/auth');

function createAuthRouter(db, authenticateToken) {
  const router = express.Router();

  router.post('/login', async (req, res, next) => {
    try {
      const correo = String(req.body?.correo || req.body?.email || '')
        .trim()
        .toLowerCase();
      const password = String(req.body?.password || req.body?.contrasena || '');

      if (!correo || !password) {
        return res.status(400).json({
          error: 'Debes ingresar correo y contraseña.',
        });
      }

      const { rows } = await db.query(
        `SELECT u.id_usuario, u.nombre, u.correo, u.password_hash, u.activo, r.nombre_rol
           FROM usuarios u
           JOIN roles r ON r.id_rol = u.id_rol
          WHERE LOWER(u.correo) = $1
          LIMIT 1`,
        [correo]
      );

      if (rows.length === 0) {
        return res.status(401).json({ error: 'Credenciales incorrectas.' });
      }

      const user = rows[0];
      if (!user.activo) {
        return res.status(403).json({ error: 'Usuario inactivo.' });
      }

      const validPassword = await bcrypt.compare(password, user.password_hash);
      if (!validPassword) {
        return res.status(401).json({ error: 'Credenciales incorrectas.' });
      }

      const jti = crypto.randomUUID();
      const expiresIn = process.env.JWT_EXPIRES_IN || '8h';
      const tokenPayload = {
        id_usuario: user.id_usuario,
        nombre: user.nombre,
        correo: user.correo,
        rol: user.nombre_rol,
        jti,
      };

      const token = jwt.sign(tokenPayload, getJwtSecret(), { expiresIn });

      return res.json({
        mensaje: 'Inicio de sesión exitoso',
        token,
        usuario: {
          id_usuario: user.id_usuario,
          nombre: user.nombre,
          correo: user.correo,
          rol: user.nombre_rol,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/register', async (req, res, next) => {
    try {
      const nombre = String(req.body?.nombre || '').trim();
      const correo = String(req.body?.correo || req.body?.email || '')
        .trim()
        .toLowerCase();
      const password = String(req.body?.password || req.body?.contrasena || '');

      if (!nombre || !correo || password.length < 6) {
        return res.status(400).json({
          error: 'Nombre, correo válido y contraseña (mínimo 6 caracteres) son obligatorios.',
        });
      }

      const { rows: existing } = await db.query(
        'SELECT id_usuario FROM usuarios WHERE LOWER(correo) = $1',
        [correo]
      );
      if (existing.length > 0) {
        return res.status(409).json({ error: 'El correo ya está registrado.' });
      }

      const { rows: roles } = await db.query(
        "SELECT id_rol, nombre_rol FROM roles WHERE nombre_rol = 'Vendedor' LIMIT 1"
      );
      const roleId = roles[0]?.id_rol;
      if (!roleId) {
        return res.status(500).json({ error: 'No hay roles configurados en el sistema.' });
      }

      const hash = await bcrypt.hash(password, 10);
      const { rows: inserted } = await db.query(
        `INSERT INTO usuarios (nombre, correo, password_hash, id_rol, activo)
         VALUES ($1, $2, $3, $4, TRUE)
         RETURNING id_usuario, nombre, correo`,
        [nombre, correo, hash, roleId]
      );

      return res.status(201).json({
        mensaje: 'Usuario registrado correctamente',
        usuario: {
          ...inserted[0],
          rol: 'Vendedor',
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/logout', authenticateToken, async (req, res, next) => {
    try {
      const jti = req.user?.jti;
      const exp = req.user?.exp
        ? new Date(req.user.exp * 1000)
        : new Date(Date.now() + 8 * 60 * 60 * 1000);

      if (jti) {
        await db.query(
          `INSERT INTO sesiones_revocadas (jti, expira_en)
           VALUES ($1, $2)
           ON CONFLICT (jti) DO NOTHING`,
          [jti, exp]
        );
      }

      return res.json({ mensaje: 'Sesión cerrada correctamente' });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/me', authenticateToken, (req, res) => {
    return res.json({
      usuario: {
        id_usuario: req.user.id_usuario,
        nombre: req.user.nombre,
        correo: req.user.correo,
        rol: req.user.rol,
      },
    });
  });

  return router;
}

module.exports = { createAuthRouter };
