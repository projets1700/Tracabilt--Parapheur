const pool = require('../config/db');

function lireNom(nom) {
  const n = String(nom ?? '').trim().replace(/\s+/g, ' ');
  if (n.length < 2 || n.length > 100) return null;
  return n;
}

/** Liste simple, pour les formulaires (superviseurs et administrateurs). */
async function listerServices(req, res) {
  try {
    const r = await pool.query('SELECT id, nom, est_signature FROM services ORDER BY LOWER(nom)');
    res.json({ services: r.rows });
  } catch (err) {
    console.error('listerServices :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

/** Liste détaillée pour l'onglet Services de l'administration. */
async function listerServicesAdmin(req, res) {
  try {
    const r = await pool.query(`
      SELECT s.id, s.nom, s.est_signature, s.created_at,
             (SELECT COUNT(*)::int FROM superviseurs su WHERE su.service_id = s.id) AS nb_superviseurs,
             (SELECT COUNT(*)::int FROM parapheurs p
               WHERE p.service_actuel_id = s.id AND p.etat IS NOT NULL AND p.etat <> 'en_circulation') AS nb_parapheurs
      FROM services s ORDER BY LOWER(s.nom)`);
    res.json({ services: r.rows });
  } catch (err) {
    console.error('listerServicesAdmin :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function enregistrer(req, res, id) {
  const nom = lireNom(req.body?.nom);
  if (!nom) return res.status(400).json({ message: 'Le nom du service doit faire entre 2 et 100 caractères.' });
  const signature = req.body?.est_signature === true;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Un seul service de signature : cocher la case la retire de l'ancien.
    if (signature) await client.query('UPDATE services SET est_signature = FALSE WHERE est_signature AND id IS DISTINCT FROM $1', [id]);
    const r = id == null
      ? await client.query('INSERT INTO services (nom, est_signature) VALUES ($1, $2) RETURNING *', [nom, signature])
      : await client.query('UPDATE services SET nom = $1, est_signature = $2 WHERE id = $3 RETURNING *', [nom, signature, id]);
    if (!r.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Service introuvable.' });
    }
    await client.query('COMMIT');
    res.status(id == null ? 201 : 200).json({ service: r.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') return res.status(409).json({ message: 'Un service porte déjà ce nom.' });
    if (err.code === '22P02') return res.status(400).json({ message: 'Identifiant invalide.' });
    console.error('enregistrer service :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  } finally {
    client.release();
  }
}

const creerService = (req, res) => enregistrer(req, res, null);
const modifierService = (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ message: 'Identifiant invalide.' });
  return enregistrer(req, res, Number(req.params.id));
};

async function supprimerService(req, res) {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ message: 'Identifiant invalide.' });
  try {
    const utilises = await pool.query(
      'SELECT COUNT(*)::int AS n FROM parapheurs WHERE service_actuel_id = $1 OR service_suivant_id = $1',
      [req.params.id]
    );
    if (utilises.rows[0].n > 0) {
      const n = utilises.rows[0].n;
      return res.status(409).json({
        message: `Impossible de supprimer ce service : ${n} parapheur${n > 1 ? 's' : ''} y ${n > 1 ? 'sont rattachés' : 'est rattaché'}.`,
      });
    }
    // Les superviseurs rattachés perdent leur service (ON DELETE SET NULL) ;
    // l'historique garde le nom du service, recopié dans chaque événement.
    const r = await pool.query('DELETE FROM services WHERE id = $1 RETURNING id', [req.params.id]);
    if (!r.rows[0]) return res.status(404).json({ message: 'Service introuvable.' });
    res.json({ message: 'Service supprimé.' });
  } catch (err) {
    console.error('supprimerService :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

module.exports = { listerServices, listerServicesAdmin, creerService, modifierService, supprimerService };
