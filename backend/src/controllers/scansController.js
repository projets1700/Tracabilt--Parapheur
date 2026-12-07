const pool = require('../config/db');
const { MOTIF_JETON } = require('../documents/qr');
const { verrouillerParapheur, appliquerScan } = require('../circuit/circuit');
const { lieuProche } = require('../circuit/lieux');

/**
 * Un QR code de document peut contenir un jeton (TQ-XXXXXXXXXXXXXXXX) au lieu du
 * numéro du parapheur : on le résout vers le numéro du parapheur associé.
 * Renvoie null si le jeton est inconnu (on ne crée pas de parapheur fantôme).
 */
async function resoudreNumero(client, brut) {
  const valeur = String(brut || '').toUpperCase().trim();
  if (!MOTIF_JETON.test(valeur)) return valeur;
  // Numéro DEP propre au QR code, à défaut le parapheur associé au document.
  const r = await client.query(
    `SELECT COALESCE(pq.numero, q.numero, pd.numero) AS numero
     FROM qr_codes q
     JOIN documents d ON d.id = q.document_id
     LEFT JOIN parapheurs pq ON pq.id = q.parapheur_id
     LEFT JOIN parapheurs pd ON pd.id = d.parapheur_id
     WHERE q.reference = $1`,
    [valeur]
  );
  return r.rows[0]?.numero || null;
}

async function obtenirOuCreerLieu(client, latitude, longitude, lieu) {
  const nomLieu = lieu?.nom_lieu?.trim();
  if (!nomLieu) return null;

  const hasGps = latitude != null && longitude != null;

  // Dédoublonnage : un lieu enregistré à 100 m ou moins est le même lieu ; sans GPS, par nom.
  if (hasGps) {
    const proche = await lieuProche(client, latitude, longitude);
    if (proche) return proche.id;
  } else {
    const existant = await client.query(
      'SELECT id FROM lieux WHERE nom_lieu = $1 AND latitude IS NULL LIMIT 1',
      [nomLieu]
    );
    if (existant.rows[0]) return existant.rows[0].id;
  }

  const r = await client.query(
    `INSERT INTO lieux (latitude, longitude, nom_lieu, adresse, ville, code_postal, pays)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [
      hasGps ? latitude : null,
      hasGps ? longitude : null,
      nomLieu,
      lieu.adresse || null,
      lieu.ville || null,
      lieu.code_postal || null,
      lieu.pays || null,
    ]
  );
  return r.rows[0].id;
}

const UNE_MINUTE = 60 * 1000;

/**
 * Crée le parapheur au premier scan (objet et personne à l'origine repris du nom de QR code
 * réservé dans la page Documents), puis verrouille sa ligne.
 */
async function obtenirParapheurVerrouille(client, numero) {
  await client.query(
    `INSERT INTO parapheurs (numero, titre, objet, personne_origine)
     SELECT $1::varchar, $1::varchar, n.objet, n.personne_origine
     FROM (SELECT 1) AS x LEFT JOIN noms_qr n ON n.numero = $1::varchar
     ON CONFLICT (numero) DO NOTHING`,
    [numero]
  );
  const r = await client.query('SELECT id FROM parapheurs WHERE numero = $1', [numero]);
  return verrouillerParapheur(client, r.rows[0].id);
}

/** Enregistre un scan et l'applique au circuit des états. Le client est en transaction. */
async function traiterScan(client, scan, scannerId, { delai }) {
  const numero = await resoudreNumero(client, scan.parapheur_numero);
  if (!numero) return { erreur: 404, message: 'QR code inconnu : aucun parapheur associé.' };

  const parapheur = await obtenirParapheurVerrouille(client, numero);
  const quand = scan.scanned_at ? new Date(scan.scanned_at) : new Date();

  if (delai) {
    const dernier = await client.query(
      'SELECT scanned_at FROM scans WHERE parapheur_id = $1 ORDER BY scanned_at DESC LIMIT 1',
      [parapheur.id]
    );
    if (dernier.rows[0]) {
      const ecouleMs = Date.now() - new Date(dernier.rows[0].scanned_at).getTime();
      if (ecouleMs < UNE_MINUTE) {
        const reste = Math.ceil((UNE_MINUTE - ecouleMs) / 1000);
        return { erreur: 429, message: `Ce parapheur a déjà été scanné. Réessayez dans ${Math.floor(reste / 60)}m ${reste % 60}s.` };
      }
    }
  }

  const lieuId = await obtenirOuCreerLieu(client, scan.latitude, scan.longitude, scan.lieu);
  const insere = await client.query(
    `INSERT INTO scans (parapheur_id, scanner_id, lieu_id, latitude, longitude, precision_gps, scanned_at, sync_status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'synchronise') RETURNING id, parapheur_id, lieu_id, scanned_at`,
    [parapheur.id, scannerId, lieuId, scan.latitude ?? null, scan.longitude ?? null, scan.precision_gps ?? null, quand]
  );
  const circuit = await appliquerScan(client, parapheur, { scanId: insere.rows[0].id, auteurId: scannerId, date: quand });
  return { scan: { ...insere.rows[0], parapheur_numero: numero, ...circuit } };
}

async function enregistrerScan(req, res) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await traiterScan(client, req.body, req.utilisateur.id, { delai: true });
    if (r.erreur) {
      await client.query('ROLLBACK');
      return res.status(r.erreur).json({ message: r.message });
    }
    await client.query('COMMIT');
    res.status(201).json(r.scan);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Erreur enregistrement scan :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  } finally {
    client.release();
  }
}

async function synchroniserScans(req, res) {
  const { scans } = req.body;
  if (!Array.isArray(scans) || scans.length === 0) {
    return res.status(400).json({ message: 'Aucun scan à synchroniser.' });
  }

  // Les scans hors connexion sont appliqués au circuit dans l'ordre où ils ont été faits.
  const ordonnes = scans
    .map((scan, index) => ({ scan, index }))
    .sort((a, b) => new Date(a.scan.scanned_at || 0) - new Date(b.scan.scanned_at || 0));

  const resultats = new Array(scans.length);
  for (const { scan, index } of ordonnes) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const r = await traiterScan(client, scan, req.utilisateur.id, { delai: false });
      if (r.erreur) {
        await client.query('ROLLBACK');
        resultats[index] = { numero: scan.parapheur_numero, succes: false, message: r.erreur === 404 ? 'QR code inconnu.' : r.message };
        continue;
      }
      await client.query('COMMIT');
      resultats[index] = {
        numero: scan.parapheur_numero, succes: true, scan_id: r.scan.id,
        type_scan: r.scan.type_scan, etat: r.scan.etat, service_nom: r.scan.service_nom,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('Erreur synchronisation scan :', err);
      resultats[index] = { numero: scan.parapheur_numero, succes: false, message: 'Erreur insertion.' };
    } finally {
      client.release();
    }
  }

  const ok = resultats.filter(r => r.succes).length;
  res.json({ synchronises: ok, total: scans.length, resultats });
}

/** Scans du scanner connecté (sans coordonnées GPS ni identité d'opérateur). */
async function listerScans(req, res) {
  const page   = Math.max(1, parseInt(req.query.page,   10) || 1);
  const limite = Math.min(200, Math.max(1, parseInt(req.query.limite, 10) || 50));
  const offset = (page - 1) * limite;
  try {
    const result = await pool.query(`
      SELECT sc.id, sc.scanned_at, sc.type_scan, p.numero AS parapheur_numero,
             COALESCE(p.objet, p.titre) AS parapheur_objet, l.nom_lieu
      FROM scans sc
      JOIN parapheurs p ON sc.parapheur_id = p.id
      LEFT JOIN lieux l ON sc.lieu_id = l.id
      WHERE sc.scanner_id = $1
      ORDER BY sc.scanned_at DESC
      LIMIT $2 OFFSET $3
    `, [req.utilisateur.id, limite, offset]);
    const total = await pool.query('SELECT COUNT(*) FROM scans WHERE scanner_id = $1', [req.utilisateur.id]);
    res.json({ scans: result.rows, total: parseInt(total.rows[0].count, 10), page, limite });
  } catch (err) {
    console.error('Erreur listing scans :', err);
    res.status(500).json({ message: 'Erreur serveur.' });
  }
}

module.exports = { enregistrerScan, synchroniserScans, listerScans };