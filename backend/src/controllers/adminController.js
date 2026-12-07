const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const fs = require('fs');
const pool = require('../config/db');

const APK_PATH = '/app/uploads/app-latest.apk';
const MAX_ADMINS = 2;

function signerToken(payload) {
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });
}

async function adminExiste(req, res) {
  try {
    const r = await pool.query('SELECT COUNT(*) FROM admins');
    const nombre = parseInt(r.rows[0].count, 10);
    res.json({ existe: nombre > 0, max_atteint: nombre >= MAX_ADMINS });
  } catch (err) {
    console.error('adminExiste :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function inscription(req, res) {
  try {
    const r = await pool.query('SELECT COUNT(*) FROM admins');
    if (parseInt(r.rows[0].count, 10) >= MAX_ADMINS) {
      return res.status(409).json({ message: `Le nombre maximum d'administrateurs (${MAX_ADMINS}) est atteint.` });
    }
    const { nom, identifiant, mot_de_passe } = req.body;
    if (!nom || !identifiant || !mot_de_passe) {
      return res.status(400).json({ message: 'Tous les champs sont obligatoires.' });
    }
    if (mot_de_passe.length < 6) {
      return res.status(400).json({ message: 'Le mot de passe doit contenir au moins 6 caractères.' });
    }
    const hash = await bcrypt.hash(mot_de_passe, 10);
    const ins = await pool.query(
      'INSERT INTO admins (nom, identifiant, password_hash) VALUES ($1, $2, $3) RETURNING id, nom, identifiant',
      [nom.trim(), identifiant.trim().toLowerCase(), hash]
    );
    const admin = ins.rows[0];
    const token = signerToken({ id: admin.id, nom: admin.nom, identifiant: admin.identifiant, role: 'admin' });
    res.status(201).json({ token, utilisateur: { ...admin, role: 'admin' } });
  } catch (err) {
    console.error('inscription admin :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function connexion(req, res) {
  try {
    const { identifiant, mot_de_passe } = req.body;
    if (!identifiant || !mot_de_passe) {
      return res.status(400).json({ message: 'Identifiant et mot de passe requis.' });
    }
    const r = await pool.query('SELECT * FROM admins WHERE identifiant = $1', [identifiant.trim().toLowerCase()]);
    const admin = r.rows[0];
    if (!admin || !(await bcrypt.compare(mot_de_passe, admin.password_hash))) {
      return res.status(401).json({ message: 'Identifiants incorrects.' });
    }
    const token = signerToken({ id: admin.id, nom: admin.nom, identifiant: admin.identifiant, role: 'admin' });
    res.json({ token, utilisateur: { id: admin.id, nom: admin.nom, identifiant: admin.identifiant, role: 'admin' } });
  } catch (err) {
    console.error('connexion admin :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function easWebhook(req, res) {
  try {
    const secret = process.env.EAS_WEBHOOK_SECRET;
    const signature = req.headers['expo-signature'];
    if (!secret || !signature || !req.rawBody) {
      return res.status(401).json({ message: 'Signature manquante.' });
    }
    const attendu = crypto.createHmac('sha1', secret).update(req.rawBody).digest('hex');
    const recu = Buffer.from(signature);
    const valide = recu.length === attendu.length && crypto.timingSafeEqual(recu, Buffer.from(attendu));
    if (!valide) {
      return res.status(401).json({ message: 'Signature invalide.' });
    }

    const payload = req.body;
    const plateforme = String(payload.platform || '').toLowerCase();
    const statut = String(payload.status || '').toLowerCase();
    if (plateforme !== 'android' || statut !== 'finished') {
      return res.status(200).json({ message: 'Ignoré (statut ou plateforme non concernée).' });
    }
    const url = payload.artifacts?.buildUrl;
    if (!url) {
      return res.status(200).json({ message: "Pas d'artefact à récupérer." });
    }

    // Répond immédiatement pour éviter tout délai d'attente côté EAS sur un
    // téléchargement volumineux (~80-100 Mo) — le téléchargement continue en arrière-plan.
    res.status(200).json({ message: 'Téléchargement en cours.' });

    telechargerEtEnregistrerApk(url, payload.id);
  } catch (err) {
    console.error('easWebhook :', err);
    if (!res.headersSent) res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function telechargerEtEnregistrerApk(url, buildId) {
  try {
    const dl = await fetch(url);
    if (!dl.ok) {
      throw new Error(`Téléchargement APK échoué : ${dl.status}`);
    }
    const buf = Buffer.from(await dl.arrayBuffer());
    fs.writeFileSync(APK_PATH, buf);
    console.log(`APK mis à jour automatiquement depuis le build EAS ${buildId} (${buf.length} octets)`);
  } catch (err) {
    console.error('telechargerEtEnregistrerApk :', err);
  }
}

async function creerAdmin(req, res) {
  try {
    const compte = await pool.query('SELECT COUNT(*) FROM admins');
    if (parseInt(compte.rows[0].count, 10) >= MAX_ADMINS) {
      return res.status(409).json({ message: `Le nombre maximum d'administrateurs (${MAX_ADMINS}) est atteint.` });
    }
    const { nom, identifiant, mot_de_passe } = req.body;
    if (!nom || !identifiant || !mot_de_passe) {
      return res.status(400).json({ message: 'Tous les champs sont obligatoires.' });
    }
    if (mot_de_passe.length < 6) {
      return res.status(400).json({ message: 'Le mot de passe doit contenir au moins 6 caractères.' });
    }
    const existe = await pool.query('SELECT id FROM admins WHERE identifiant = $1', [identifiant.trim().toLowerCase()]);
    if (existe.rows.length > 0) {
      return res.status(409).json({ message: 'Cet identifiant est déjà utilisé.' });
    }
    const hash = await bcrypt.hash(mot_de_passe, 10);
    const r = await pool.query(
      'INSERT INTO admins (nom, identifiant, password_hash) VALUES ($1, $2, $3) RETURNING id, nom, identifiant, created_at',
      [nom.trim(), identifiant.trim().toLowerCase(), hash]
    );
    res.status(201).json({ admin: r.rows[0] });
  } catch (err) {
    console.error('creerAdmin :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function listerAdmins(req, res) {
  try {
    const r = await pool.query(
      'SELECT id, nom, identifiant, created_at FROM admins ORDER BY created_at ASC'
    );
    res.json({ admins: r.rows });
  } catch (err) {
    console.error('listerAdmins :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function modifierAdmin(req, res) {
  try {
    const { id } = req.params;
    const { mot_de_passe } = req.body;
    if (!mot_de_passe) {
      return res.status(400).json({ message: 'Aucune modification fournie.' });
    }
    if (mot_de_passe.length < 6) {
      return res.status(400).json({ message: 'Le mot de passe doit contenir au moins 6 caractères.' });
    }
    const hash = await bcrypt.hash(mot_de_passe, 10);
    const r = await pool.query(
      'UPDATE admins SET password_hash = $1 WHERE id = $2 RETURNING id, nom, identifiant, created_at',
      [hash, id]
    );
    if (r.rows.length === 0) {
      return res.status(404).json({ message: 'Administrateur introuvable.' });
    }
    res.json({ admin: r.rows[0] });
  } catch (err) {
    console.error('modifierAdmin :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function supprimerAdmin(req, res) {
  try {
    const { id } = req.params;
    if (id === req.utilisateur.id) {
      return res.status(400).json({ message: 'Vous ne pouvez pas supprimer votre propre compte.' });
    }
    const compte = await pool.query('SELECT COUNT(*) FROM admins');
    if (parseInt(compte.rows[0].count, 10) <= 1) {
      return res.status(400).json({ message: 'Impossible de supprimer le dernier administrateur.' });
    }
    const r = await pool.query('DELETE FROM admins WHERE id = $1 RETURNING id', [id]);
    if (r.rows.length === 0) {
      return res.status(404).json({ message: 'Administrateur introuvable.' });
    }
    res.json({ message: 'Administrateur supprimé.' });
  } catch (err) {
    console.error('supprimerAdmin :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function listerScanners(req, res) {
  try {
    const r = await pool.query(
      'SELECT id, nom, identifiant, device_id, is_active, created_at FROM scanners ORDER BY created_at DESC'
    );
    res.json({ scanners: r.rows });
  } catch (err) {
    console.error('listerScanners :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function genererIdentifiantScanner() {
  const r = await pool.query("SELECT identifiant FROM scanners WHERE identifiant ~ '^Scan[0-9]+$'");
  let max = 0;
  for (const row of r.rows) {
    const n = parseInt(row.identifiant.slice(4), 10);
    if (n > max) max = n;
  }
  return `Scan${max + 1}`;
}

async function creerScanner(req, res) {
  try {
    const { mot_de_passe, device_id } = req.body;
    if (!mot_de_passe) {
      return res.status(400).json({ message: 'Mot de passe obligatoire.' });
    }
    if (!/^\d{4}$/.test(mot_de_passe)) {
      return res.status(400).json({ message: 'Le mot de passe doit être un code à 4 chiffres.' });
    }
    const hash = await bcrypt.hash(mot_de_passe, 10);
    for (let tentative = 0; tentative < 5; tentative++) {
      const identifiant = await genererIdentifiantScanner();
      try {
        const r = await pool.query(
          'INSERT INTO scanners (nom, identifiant, password_hash, device_id) VALUES ($1, $2, $3, $4) RETURNING id, nom, identifiant, device_id, is_active, created_at',
          [identifiant, identifiant, hash, device_id?.trim() || null]
        );
        return res.status(201).json({ scanner: r.rows[0] });
      } catch (err) {
        if (err.code === '23505') continue; // identifiant déjà pris entretemps, on réessaie avec le suivant
        if (err.code === '23503') return res.status(400).json({ message: 'Service inconnu.' });
        throw err;
      }
    }
    res.status(500).json({ message: "Impossible de générer un identifiant unique, réessayez." });
  } catch (err) {
    console.error('creerScanner :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function modifierScanner(req, res) {
  try {
    const { id } = req.params;
    const { mot_de_passe, is_active } = req.body;

    if (mot_de_passe !== undefined && !/^\d{4}$/.test(mot_de_passe)) {
      return res.status(400).json({ message: 'Le mot de passe doit être un code à 4 chiffres.' });
    }

    const champs = [];
    const valeurs = [];
    let i = 1;
    if (mot_de_passe !== undefined) {
      champs.push(`password_hash = $${i++}`);
      valeurs.push(await bcrypt.hash(mot_de_passe, 10));
    }
    if (is_active !== undefined) {
      champs.push(`is_active = $${i++}`);
      valeurs.push(!!is_active);
    }
    if (champs.length === 0) {
      return res.status(400).json({ message: 'Aucune modification fournie.' });
    }
    valeurs.push(id);
    const r = await pool.query(
      `UPDATE scanners SET ${champs.join(', ')} WHERE id = $${i} RETURNING id, nom, identifiant, device_id, is_active, created_at`,
      valeurs
    );
    if (r.rows.length === 0) {
      return res.status(404).json({ message: 'Scanner introuvable.' });
    }
    res.json({ scanner: r.rows[0] });
  } catch (err) {
    console.error('modifierScanner :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function supprimerScanner(req, res) {
  try {
    const { id } = req.params;
    const r = await pool.query('DELETE FROM scanners WHERE id = $1 RETURNING id', [id]);
    if (r.rows.length === 0) {
      return res.status(404).json({ message: 'Scanner introuvable.' });
    }
    res.json({ message: 'Scanner supprimé.' });
  } catch (err) {
    console.error('supprimerScanner :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function uploadApk(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'Aucun fichier reçu.' });
    }
    res.json({ message: 'APK mis en ligne avec succès.' });
  } catch (err) {
    console.error('uploadApk :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function infoApk(req, res) {
  try {
    if (!fs.existsSync(APK_PATH)) {
      return res.json({ disponible: false });
    }
    const stat = fs.statSync(APK_PATH);
    res.json({ disponible: true, taille: stat.size, modifie: stat.mtime });
  } catch (err) {
    console.error('infoApk :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function telechargerApk(req, res) {
  try {
    if (!fs.existsSync(APK_PATH)) {
      return res.status(404).json({ message: 'Aucun APK disponible.' });
    }
    res.download(APK_PATH, 'APK-CoeurTrace.apk');
  } catch (err) {
    console.error('telechargerApk :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function listerSuperviseurs(req, res) {
  try {
    const r = await pool.query(
      `SELECT su.id, su.nom, su.identifiant, su.created_at, su.service_id, s.nom AS service_nom
       FROM superviseurs su LEFT JOIN services s ON s.id = su.service_id
       ORDER BY su.created_at DESC`
    );
    res.json({ superviseurs: r.rows });
  } catch (err) {
    console.error('listerSuperviseurs :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function genererIdentifiantSuperviseur() {
  const r = await pool.query("SELECT identifiant FROM superviseurs WHERE identifiant ~ '^Sup[0-9]+$'");
  let max = 0;
  for (const row of r.rows) {
    const n = parseInt(row.identifiant.slice(3), 10);
    if (n > max) max = n;
  }
  return `Sup${max + 1}`;
}

async function creerSuperviseur(req, res) {
  try {
    const { nom, mot_de_passe } = req.body;
    if (!nom || !mot_de_passe) {
      return res.status(400).json({ message: 'Nom et mot de passe sont obligatoires.' });
    }
    const serviceId = lireServiceId(req.body.service_id);
    if (serviceId === false) return res.status(400).json({ message: 'Service invalide.' });
    if (!/^\d{4}$/.test(mot_de_passe)) {
      return res.status(400).json({ message: 'Le mot de passe doit être un code à 4 chiffres.' });
    }
    const hash = await bcrypt.hash(mot_de_passe, 10);
    for (let tentative = 0; tentative < 5; tentative++) {
      const identifiant = await genererIdentifiantSuperviseur();
      try {
        const r = await pool.query(
          'INSERT INTO superviseurs (nom, identifiant, password_hash, premiere_connexion, service_id) VALUES ($1, $2, $3, FALSE, $4) RETURNING id, nom, identifiant, created_at, service_id',
          [nom.trim(), identifiant, hash, serviceId]
        );
        return res.status(201).json({ superviseur: r.rows[0] });
      } catch (err) {
        if (err.code === '23505') continue; // identifiant déjà pris entretemps, on réessaie avec le suivant
        if (err.code === '23503') return res.status(400).json({ message: 'Service inconnu.' });
        throw err;
      }
    }
    res.status(500).json({ message: "Impossible de générer un identifiant unique, réessayez." });
  } catch (err) {
    console.error('creerSuperviseur :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

/** Service de rattachement : null (aucun), un identifiant, ou false si la valeur est invalide. */
function lireServiceId(valeur) {
  if (valeur === undefined || valeur === null || valeur === '') return null;
  return /^\d+$/.test(String(valeur)) ? Number(valeur) : false;
}

async function modifierSuperviseur(req, res) {
  try {
    const { id } = req.params;
    const { mot_de_passe } = req.body;
    const changeService = Object.prototype.hasOwnProperty.call(req.body, 'service_id');
    if (!mot_de_passe && !changeService) {
      return res.status(400).json({ message: 'Aucune modification fournie.' });
    }
    if (mot_de_passe && !/^\d{4}$/.test(mot_de_passe)) {
      return res.status(400).json({ message: 'Le mot de passe doit être un code à 4 chiffres.' });
    }
    const serviceId = changeService ? lireServiceId(req.body.service_id) : null;
    if (serviceId === false) return res.status(400).json({ message: 'Service invalide.' });

    const sets = [];
    const params = [];
    if (mot_de_passe) { params.push(await bcrypt.hash(mot_de_passe, 10)); sets.push(`password_hash = $${params.length}`); }
    if (changeService) { params.push(serviceId); sets.push(`service_id = $${params.length}`); }
    params.push(id);
    const r = await pool.query(
      `UPDATE superviseurs SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING id, nom, identifiant, created_at, service_id`,
      params
    );
    if (r.rows.length === 0) {
      return res.status(404).json({ message: 'Superviseur introuvable.' });
    }
    res.json({ superviseur: r.rows[0] });
  } catch (err) {
    if (err.code === '23503') return res.status(400).json({ message: 'Service inconnu.' });
    console.error('modifierSuperviseur :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function supprimerSuperviseur(req, res) {
  try {
    const { id } = req.params;
    const r = await pool.query('DELETE FROM superviseurs WHERE id = $1 RETURNING id', [id]);
    if (r.rows.length === 0) {
      return res.status(404).json({ message: 'Superviseur introuvable.' });
    }
    res.json({ message: 'Superviseur supprimé.' });
  } catch (err) {
    console.error('supprimerSuperviseur :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function supprimerScan(req, res) {
  try {
    const { id } = req.params;
    const r = await pool.query('DELETE FROM scans WHERE id = $1 RETURNING id', [id]);
    if (r.rows.length === 0) {
      return res.status(404).json({ message: 'Scan introuvable.' });
    }
    res.json({ message: 'Scan supprimé.' });
  } catch (err) {
    console.error('supprimerScan :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

module.exports = { adminExiste, inscription, connexion, easWebhook, listerAdmins, creerAdmin, modifierAdmin, supprimerAdmin, listerScanners, creerScanner, modifierScanner, supprimerScanner, uploadApk, infoApk, telechargerApk, listerSuperviseurs, creerSuperviseur, modifierSuperviseur, supprimerSuperviseur, supprimerScan };
