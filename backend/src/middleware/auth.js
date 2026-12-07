const jwt = require('jsonwebtoken');

function verifierToken(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Token manquant.' });
  }
  const token = header.slice(7);
  try {
    req.utilisateur = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ message: 'Token invalide ou expiré.' });
  }
}

function exigerScanner(req, res, next) {
  verifierToken(req, res, () => {
    if (req.utilisateur.role !== 'scanner') {
      return res.status(403).json({ message: 'Accès réservé aux scanners.' });
    }
    next();
  });
}

/**
 * Superviseur ou administrateur. Pour un superviseur, le service de rattachement est relu
 * en base à chaque requête (req.utilisateur.service_id), pour tenir compte d'un changement.
 */
function exigerSuperviseurOuAdmin(req, res, next) {
  verifierToken(req, res, async () => {
    const { role, id } = req.utilisateur;
    if (role === 'admin') return next();
    if (role !== 'superviseur') {
      return res.status(403).json({ message: 'Accès réservé aux superviseurs et aux administrateurs.' });
    }
    try {
      const pool = require('../config/db');
      const r = await pool.query('SELECT service_id FROM superviseurs WHERE id = $1', [id]);
      if (!r.rows[0]) return res.status(401).json({ message: 'Compte superviseur introuvable.' });
      req.utilisateur.service_id = r.rows[0].service_id;
      next();
    } catch (err) {
      console.error('exigerSuperviseurOuAdmin :', err);
      res.status(500).json({ message: 'Erreur serveur.' });
    }
  });
}

module.exports = { verifierToken, exigerScanner, exigerSuperviseurOuAdmin };