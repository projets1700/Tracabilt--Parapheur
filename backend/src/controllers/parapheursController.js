const pool = require('../config/db');
const { ETATS, ErreurCircuit, verrouillerParapheur, executerAction } = require('../circuit/circuit');

// Comparaison sans accents ni majuscules (sans dépendre de l'extension unaccent).
const sansAccents = expr =>
  `translate(lower(${expr}), 'àâäáãåéèêëíìîïóòôöõúùûüçñÿ', 'aaaaaaeeeeiiiiooooouuuucny')`;

// Date du dernier événement : dernier événement du circuit, sinon dernier scan, sinon création.
const DERNIERE_ACTIVITE = `COALESCE(
  (SELECT MAX(e.date_evenement) FROM evenements_parapheur e WHERE e.parapheur_id = p.id),
  (SELECT MAX(sc.scanned_at) FROM scans sc WHERE sc.parapheur_id = p.id),
  p.created_at)`;

/** Filtres communs : service (id ou « aucun »), objet (texte), etat. */
function construireFiltres(query, params, { colonneService, colonneEtat }) {
  const conditions = [];
  const { service, objet, etat, recherche } = query;
  if (service === 'aucun') {
    conditions.push(`${colonneService} IS NULL`);
  } else if (service && /^\d+$/.test(String(service))) {
    params.push(Number(service));
    conditions.push(`${colonneService} = $${params.length}`);
  }
  if (objet && String(objet).trim()) {
    params.push(`%${String(objet).trim()}%`);
    conditions.push(`${sansAccents("COALESCE(p.objet, p.titre, '')")} LIKE ${sansAccents(`$${params.length}`)}`);
  }
  if (etat === 'non_renseigne') {
    conditions.push(`${colonneEtat} IS NULL`);
  } else if (etat && ETATS.includes(etat)) {
    params.push(etat);
    conditions.push(`${colonneEtat} = $${params.length}`);
  }
  if (recherche && String(recherche).trim()) {
    params.push(`%${String(recherche).trim()}%`);
    conditions.push(`(p.numero ILIKE $${params.length} OR p.objet ILIKE $${params.length} OR p.titre ILIKE $${params.length})`);
  }
  return conditions;
}

async function listerParapheurs(req, res) {
  const page   = Math.max(1, parseInt(req.query.page,   10) || 1);
  const limite = Math.min(500, Math.max(1, parseInt(req.query.limite, 10) || 20));
  const ordre  = req.query.tri === 'asc' ? 'ASC' : 'DESC';
  const params = [];
  const conditions = construireFiltres(req.query, params, { colonneService: 'p.service_actuel_id', colonneEtat: 'p.etat' });
  if (req.query.statut) {
    params.push(req.query.statut);
    conditions.push(`p.statut = $${params.length}`);
  }
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const nbFiltres = params.length;
  params.push(limite, (page - 1) * limite);

  try {
    const result = await pool.query(`
      SELECT p.id, p.numero, p.titre, p.objet, p.personne_origine, p.statut, p.created_at,
             p.etat, p.etat_depuis, p.service_actuel_id, p.service_suivant_id,
             sa.nom AS service_actuel_nom, ss.nom AS service_suivant_nom,
             (SELECT scanned_at FROM scans WHERE parapheur_id = p.id ORDER BY scanned_at DESC LIMIT 1) AS dernier_scan,
             (SELECT l.nom_lieu FROM scans sc LEFT JOIN lieux l ON sc.lieu_id = l.id
               WHERE sc.parapheur_id = p.id ORDER BY sc.scanned_at DESC LIMIT 1) AS dernier_lieu,
             ${DERNIERE_ACTIVITE} AS derniere_activite
      FROM parapheurs p
      LEFT JOIN services sa ON sa.id = p.service_actuel_id
      LEFT JOIN services ss ON ss.id = p.service_suivant_id
      ${where}
      ORDER BY derniere_activite ${ordre}, p.numero
      LIMIT $${nbFiltres + 1} OFFSET $${nbFiltres + 2}
    `, params);

    const total = await pool.query(`SELECT COUNT(*) FROM parapheurs p ${where}`, params.slice(0, nbFiltres));
    res.json({ parapheurs: result.rows, total: parseInt(total.rows[0].count, 10), page, limite });
  } catch (err) {
    console.error('Erreur listing parapheurs :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

/** Fiche complète (superviseur / administrateur) : en-tête + frise d'historique, sans opérateur ni GPS. */
async function construireFiche(executeur, numero) {
  const r = await executeur.query(`
    SELECT p.id, p.numero, p.titre, p.objet, p.personne_origine, p.statut, p.created_at,
           p.etat, p.etat_depuis, p.etat_avant_anomalie, p.service_actuel_id, p.service_suivant_id, p.service_depuis,
           sa.nom AS service_actuel_nom, sa.est_signature AS service_actuel_signature, ss.nom AS service_suivant_nom,
           (SELECT l.nom_lieu FROM scans sc LEFT JOIN lieux l ON sc.lieu_id = l.id
             WHERE sc.parapheur_id = p.id ORDER BY sc.scanned_at DESC LIMIT 1) AS dernier_lieu,
           (SELECT MAX(scanned_at) FROM scans WHERE parapheur_id = p.id) AS dernier_scan
    FROM parapheurs p
    LEFT JOIN services sa ON sa.id = p.service_actuel_id
    LEFT JOIN services ss ON ss.id = p.service_suivant_id
    WHERE p.numero = $1`, [numero.toUpperCase()]);
  const parapheur = r.rows[0];
  if (!parapheur) return null;

  // Requêtes successives : `executeur` peut être un client unique en transaction.
  const evenements = await executeur.query(`
      SELECT e.id, e.type, e.etat_avant, e.etat_apres, e.service_nom, e.service_suivant_nom,
             e.scan_id, e.motif, e.date_evenement AS date, l.nom_lieu
      FROM evenements_parapheur e
      LEFT JOIN scans sc ON sc.id = e.scan_id
      LEFT JOIN lieux l ON l.id = sc.lieu_id
      WHERE e.parapheur_id = $1`, [parapheur.id]);
  // Scans antérieurs à la V2 : ils n'ont pas d'événement de circuit.
  const scansSansEvenement = await executeur.query(`
      SELECT sc.id AS scan_id, sc.scanned_at AS date, l.nom_lieu
      FROM scans sc LEFT JOIN lieux l ON l.id = sc.lieu_id
      WHERE sc.parapheur_id = $1
        AND NOT EXISTS (SELECT 1 FROM evenements_parapheur e WHERE e.scan_id = sc.id)`, [parapheur.id]);
  const commentaires = await executeur.query(`
      SELECT id, scan_id, texte, visible_jusqu_au, created_at, updated_at,
             visible_jusqu_au < NOW() AS expire
      FROM commentaires WHERE parapheur_id = $1`, [parapheur.id]);

  const parScan = new Map(commentaires.rows.map(c => [c.scan_id, c]));
  const historique = [
    ...evenements.rows.map(e => ({ ...e, commentaire: e.scan_id ? parScan.get(e.scan_id) || null : null })),
    ...scansSansEvenement.rows.map(s => ({
      id: `scan-${s.scan_id}`, type: 'scan', scan_id: s.scan_id, date: s.date, nom_lieu: s.nom_lieu,
      etat_apres: null, service_nom: null, commentaire: parScan.get(s.scan_id) || null,
    })),
  ].sort((a, b) => new Date(b.date) - new Date(a.date)
    // À date égale, l'événement le plus avancé dans le circuit d'abord (« En attente » avant « Reçu »).
    || (a.type === 'mise_en_attente' ? -1 : b.type === 'mise_en_attente' ? 1 : 0));

  return { ...parapheur, historique };
}

async function obtenirParapheur(req, res) {
  try {
    const fiche = await construireFiche(pool, req.params.numero);
    if (!fiche) return res.status(404).json({ message: 'Parapheur introuvable.' });
    res.json(fiche);
  } catch (err) {
    console.error('Erreur obtention parapheur :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

/** Visionneur public : numéro, état, service, lieu et commentaires en cours de validité, chacun daté. */
async function obtenirParapheurPublic(req, res) {
  try {
    const r = await pool.query(`
      SELECT p.id, p.numero, p.etat, p.etat_depuis, p.service_depuis,
             sa.nom AS service_actuel_nom, ss.nom AS service_suivant_nom,
             (SELECT json_build_object('nom', l.nom_lieu, 'date', sc.scanned_at)
                FROM scans sc LEFT JOIN lieux l ON sc.lieu_id = l.id
               WHERE sc.parapheur_id = p.id ORDER BY sc.scanned_at DESC LIMIT 1) AS dernier_scan
      FROM parapheurs p
      LEFT JOIN services sa ON sa.id = p.service_actuel_id
      LEFT JOIN services ss ON ss.id = p.service_suivant_id
      WHERE p.numero = $1`, [String(req.params.numero || '').toUpperCase().trim()]);
    const p = r.rows[0];
    if (!p) return res.status(404).json({ message: 'Parapheur introuvable.' });

    const commentaires = await pool.query(`
      SELECT texte, created_at FROM commentaires
      WHERE parapheur_id = $1 AND visible_jusqu_au > NOW()
      ORDER BY created_at DESC`, [p.id]);

    res.json({
      numero: p.numero,
      etat: p.etat,
      etat_depuis: p.etat_depuis,
      service_actuel: p.service_actuel_nom,
      service_suivant: p.service_suivant_nom,
      service_depuis: p.service_depuis,
      lieu: p.dernier_scan ? { nom: p.dernier_scan.nom, date: p.dernier_scan.date } : null,
      commentaires: commentaires.rows,
    });
  } catch (err) {
    console.error('Erreur visionneur public :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

/** Cellule « Direction » : parapheurs détenus par service, détaillés par état. */
async function obtenirDirection(req, res) {
  try {
    const services = await pool.query(`
      SELECT s.id, s.nom, s.est_signature,
             COUNT(p.id)::int AS total,
             COUNT(p.id) FILTER (WHERE p.etat IN ('en_attente', 'en_attente_signature'))::int AS en_attente,
             COUNT(p.id) FILTER (WHERE p.etat = 'en_traitement')::int AS en_traitement,
             COUNT(p.id) FILTER (WHERE p.etat IN ('traite', 'signe'))::int AS traite,
             COUNT(p.id) FILTER (WHERE p.etat = 'en_anomalie')::int AS en_anomalie
      FROM services s
      LEFT JOIN parapheurs p ON p.service_actuel_id = s.id AND p.etat IS NOT NULL AND p.etat <> 'en_circulation'
      GROUP BY s.id
      ORDER BY LOWER(s.nom)`);
    const autres = await pool.query(`
      SELECT COUNT(*) FILTER (WHERE etat = 'en_circulation')::int AS en_circulation,
             COUNT(*) FILTER (WHERE etat IS NOT NULL AND etat <> 'en_circulation' AND service_actuel_id IS NULL)::int AS sans_service
      FROM parapheurs`);
    res.json({
      services: services.rows,
      en_circulation: autres.rows[0].en_circulation,
      sans_service: autres.rows[0].sans_service,
      mon_service_id: req.utilisateur.role === 'superviseur' ? req.utilisateur.service_id : null,
    });
  } catch (err) {
    console.error('Erreur direction :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

/** Historique global : tous les événements de tous les parapheurs, paginés par 50. */
async function listerEvenements(req, res) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limite = 50;
  const ordre = req.query.tri === 'asc' ? 'ASC' : 'DESC';
  const params = [];
  const conditions = construireFiltres(req.query, params, { colonneService: 'e.service_id', colonneEtat: 'e.etat_apres' });
  const jour = /^\d{4}-\d{2}-\d{2}$/;
  if (jour.test(req.query.du || '')) {
    params.push(req.query.du);
    conditions.push(`e.date_evenement >= ($${params.length}::date AT TIME ZONE 'Europe/Paris')`);
  }
  if (jour.test(req.query.au || '')) {
    params.push(req.query.au);
    conditions.push(`e.date_evenement < (($${params.length}::date + 1) AT TIME ZONE 'Europe/Paris')`);
  }
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const nbFiltres = params.length;
  params.push(limite, (page - 1) * limite);

  try {
    const r = await pool.query(`
      SELECT e.id, e.type, e.etat_avant, e.etat_apres, e.service_nom, e.service_suivant_nom,
             e.motif, e.date_evenement AS date, p.numero, COALESCE(p.objet, p.titre) AS objet, l.nom_lieu,
             c.texte AS commentaire
      FROM evenements_parapheur e
      JOIN parapheurs p ON p.id = e.parapheur_id
      LEFT JOIN scans sc ON sc.id = e.scan_id
      LEFT JOIN lieux l ON l.id = sc.lieu_id
      LEFT JOIN commentaires c ON c.scan_id = e.scan_id
      ${where}
      -- À heure égale, « Reçu » précède « En attente » dans l'ordre chronologique.
      ORDER BY e.date_evenement ${ordre}, (e.type = 'mise_en_attente') ${ordre}
      LIMIT $${nbFiltres + 1} OFFSET $${nbFiltres + 2}`, params);
    const total = await pool.query(`
      SELECT COUNT(*) FROM evenements_parapheur e JOIN parapheurs p ON p.id = e.parapheur_id ${where}`,
      params.slice(0, nbFiltres));
    res.json({ evenements: r.rows, total: parseInt(total.rows[0].count, 10), page, limite });
  } catch (err) {
    console.error('Erreur historique global :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

/** Action du circuit (prise en charge, fin de traitement, signature, anomalie…). */
async function agirSurParapheur(req, res) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = await client.query('SELECT id FROM parapheurs WHERE numero = $1', [req.params.numero.toUpperCase()]);
    if (!id.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Parapheur introuvable.' });
    }
    const p = await verrouillerParapheur(client, id.rows[0].id);
    await executerAction(client, p, req.utilisateur, req.body || {});
    const fiche = await construireFiche(client, p.numero);
    await client.query('COMMIT');
    res.json(fiche);
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof ErreurCircuit) return res.status(err.status).json({ message: err.message });
    console.error('Erreur action parapheur :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  } finally {
    client.release();
  }
}

/** Administrateur : modifier l'objet et la personne à l'origine. */
async function modifierInfosParapheur(req, res) {
  const nettoyer = (v, max) => (v == null ? null : String(v).trim().slice(0, max) || null);
  const { objet, personne_origine } = req.body || {};
  try {
    const r = await pool.query(
      'UPDATE parapheurs SET objet = $1, personne_origine = $2 WHERE id = $3 RETURNING id, numero, objet, personne_origine',
      [nettoyer(objet, 255), nettoyer(personne_origine, 150), req.params.id]
    );
    if (!r.rows[0]) return res.status(404).json({ message: 'Parapheur introuvable.' });
    res.json({ parapheur: r.rows[0] });
  } catch (err) {
    if (err.code === '22P02') return res.status(400).json({ message: 'Identifiant invalide.' });
    console.error('Erreur modification parapheur :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

async function supprimerParapheur(req, res) {
  const { id } = req.params;
  try {
    const result = await pool.query('DELETE FROM parapheurs WHERE id = $1 RETURNING id', [id]);
    if (!result.rows[0]) {
      return res.status(404).json({ message: 'Parapheur introuvable.' });
    }
    res.json({ message: 'Parapheur supprimé.' });
  } catch (err) {
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

module.exports = {
  listerParapheurs, obtenirParapheur, obtenirParapheurPublic, obtenirDirection, listerEvenements,
  agirSurParapheur, modifierInfosParapheur, supprimerParapheur,
};
