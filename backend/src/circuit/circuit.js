/**
 * Circuit des états d'un parapheur (V2).
 *
 *   scan sur traite / signe / nouveau      → en_circulation (sortie)
 *   scan sur en_circulation                → recu puis en_attente (ou en_attente_signature
 *                                            si le service suivant est le service de signature)
 *   scan sur un autre état                 → aucun changement (trace du lieu)
 *   prise_en_charge   en_attente           → en_traitement
 *   fin_traitement    en_traitement        → traite          (service suivant obligatoire)
 *   signature         en_attente_signature → signe          (service suivant obligatoire)
 *   anomalie          tout état            → en_anomalie    (motif obligatoire)
 *   levee_anomalie    en_anomalie          → état choisi    (par défaut l'état précédent)
 *
 * Toutes les fonctions reçoivent un client PostgreSQL déjà en transaction.
 */

const ETATS = [
  'en_circulation', 'recu', 'en_attente', 'en_traitement', 'traite',
  'en_attente_signature', 'signe', 'en_anomalie',
];

const ACTIONS = [
  'prise_en_charge', 'fin_traitement', 'signature', 'service_suivant',
  'anomalie', 'levee_anomalie', 'changement_service',
];

const MOTIFS_ANOMALIE = ['Perte', 'Retard', 'Erreur de destinataire', 'Autre'];

class ErreurCircuit extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Verrouille la ligne du parapheur jusqu'à la fin de la transaction. */
async function verrouillerParapheur(client, parapheurId) {
  const r = await client.query('SELECT * FROM parapheurs WHERE id = $1 FOR UPDATE', [parapheurId]);
  return r.rows[0] || null;
}

async function obtenirService(client, id) {
  if (id == null) return null;
  const r = await client.query('SELECT * FROM services WHERE id = $1', [id]);
  return r.rows[0] || null;
}

async function ajouterEvenement(client, e) {
  await client.query(
    `INSERT INTO evenements_parapheur
       (parapheur_id, type, etat_avant, etat_apres, service_id, service_nom,
        service_suivant_id, service_suivant_nom, scan_id, motif, auteur_id, auteur_role, date_evenement)
     VALUES ($1, $2, $3, $4,
             $5, (SELECT nom FROM services WHERE id = $5),
             $6, (SELECT nom FROM services WHERE id = $6),
             $7, $8, $9, $10, $11)`,
    [
      e.parapheur_id, e.type, e.etat_avant ?? null, e.etat_apres ?? null,
      e.service_id ?? null, e.service_suivant_id ?? null, e.scan_id ?? null,
      e.motif ?? null, e.auteur_id ?? null, e.auteur_role ?? null, e.date_evenement || new Date(),
    ]
  );
}

async function mettreAJour(client, id, champs) {
  const cles = Object.keys(champs);
  const sets = cles.map((c, i) => `${c} = $${i + 1}`).join(', ');
  await client.query(`UPDATE parapheurs SET ${sets} WHERE id = $${cles.length + 1}`, [...cles.map(c => champs[c]), id]);
}

/**
 * Applique un scan au circuit. `p` est la ligne verrouillée du parapheur.
 * Renvoie { type_scan, etat, service_nom }.
 */
async function appliquerScan(client, p, { scanId, auteurId, date }) {
  const quand = date || new Date();
  const base = { parapheur_id: p.id, scan_id: scanId, auteur_id: auteurId, auteur_role: 'scanner', date_evenement: quand };
  let typeScan;
  let etat = p.etat;
  let serviceId = p.service_actuel_id;

  if (p.etat == null || p.etat === 'traite' || p.etat === 'signe') {
    typeScan = 'sortie';
    etat = 'en_circulation';
    await ajouterEvenement(client, {
      ...base, type: 'scan_sortie', etat_avant: p.etat, etat_apres: etat,
      service_id: serviceId, service_suivant_id: p.service_suivant_id,
    });
    await mettreAJour(client, p.id, { etat, etat_depuis: quand });
  } else if (p.etat === 'en_circulation') {
    typeScan = 'arrivee';
    const suivant = await obtenirService(client, p.service_suivant_id);
    serviceId = suivant ? suivant.id : null;
    etat = suivant && suivant.est_signature ? 'en_attente_signature' : 'en_attente';
    await ajouterEvenement(client, {
      ...base, type: 'scan_arrivee', etat_avant: p.etat, etat_apres: 'recu', service_id: serviceId,
    });
    await ajouterEvenement(client, {
      ...base, scan_id: null, type: 'mise_en_attente', etat_avant: 'recu', etat_apres: etat, service_id: serviceId,
    });
    await mettreAJour(client, p.id, {
      etat, etat_depuis: quand, service_actuel_id: serviceId, service_suivant_id: null, service_depuis: quand,
    });
  } else {
    typeScan = 'sans_effet';
    await ajouterEvenement(client, {
      ...base, type: 'scan_sans_effet', etat_avant: p.etat, etat_apres: p.etat, service_id: serviceId,
    });
  }

  if (scanId) await client.query('UPDATE scans SET type_scan = $1 WHERE id = $2', [typeScan, scanId]);
  const service = await obtenirService(client, serviceId);
  return { type_scan: typeScan, etat, service_nom: service ? service.nom : null };
}

/**
 * Exécute une action d'un superviseur ou d'un administrateur.
 * `utilisateur` : { id, role, service_id } (service_id relu en base pour un superviseur).
 * `donnees`     : { action, service_id, motif, etat_reprise, etat_attendu }.
 */
async function executerAction(client, p, utilisateur, donnees) {
  const { action, motif, etat_reprise, etat_attendu } = donnees;
  const serviceCible = donnees.service_id != null && donnees.service_id !== '' ? Number(donnees.service_id) : null;
  const admin = utilisateur.role === 'admin';
  const monService = admin ? null : utilisateur.service_id;

  if (!ACTIONS.includes(action)) throw new ErreurCircuit(400, 'Action inconnue.');
  if (!admin && !monService) {
    throw new ErreurCircuit(403, 'Votre compte n’est rattaché à aucun service : aucune action n’est possible.');
  }
  if (etat_attendu !== undefined && (etat_attendu || null) !== (p.etat || null)) {
    throw new ErreurCircuit(409, 'L’état du parapheur a changé, rechargez la page.');
  }

  const detient = admin || (p.service_actuel_id != null && p.service_actuel_id === monService);
  const exigerDetention = () => {
    if (!detient) throw new ErreurCircuit(403, 'Seul le service qui détient le parapheur peut faire cette action.');
  };
  const exigerEtat = (...etats) => {
    if (!etats.includes(p.etat)) throw new ErreurCircuit(409, 'Cette action n’est pas possible dans l’état actuel du parapheur.');
  };
  const exigerServiceCible = async () => {
    if (serviceCible == null) throw new ErreurCircuit(400, 'Choisissez un service.');
    const s = await obtenirService(client, serviceCible);
    if (!s) throw new ErreurCircuit(400, 'Service inconnu.');
    return s;
  };
  const exigerServiceSuivant = async () => {
    const s = await exigerServiceCible();
    if (s.id === p.service_actuel_id) throw new ErreurCircuit(400, 'Le service suivant doit être différent du service actuel.');
    return s;
  };

  const quand = new Date();
  const base = { parapheur_id: p.id, auteur_id: utilisateur.id, auteur_role: utilisateur.role, date_evenement: quand };
  const changerEtat = async (type, etat, autres = {}, evt = {}) => {
    await ajouterEvenement(client, {
      ...base, type, etat_avant: p.etat, etat_apres: etat,
      service_id: autres.service_actuel_id !== undefined ? autres.service_actuel_id : p.service_actuel_id,
      service_suivant_id: autres.service_suivant_id !== undefined ? autres.service_suivant_id : p.service_suivant_id,
      ...evt,
    });
    await mettreAJour(client, p.id, { etat, etat_depuis: quand, ...autres });
  };

  switch (action) {
    case 'prise_en_charge': {
      exigerEtat('en_attente');
      if (p.service_actuel_id == null) {
        // Premier transfert : le parapheur est rattaché au service qui le prend en charge.
        const service = admin ? (await exigerServiceCible()).id : monService;
        await changerEtat('prise_en_charge', 'en_traitement', { service_actuel_id: service, service_depuis: quand });
      } else {
        exigerDetention();
        await changerEtat('prise_en_charge', 'en_traitement');
      }
      break;
    }
    case 'fin_traitement': {
      exigerEtat('en_traitement');
      exigerDetention();
      const s = await exigerServiceSuivant();
      await changerEtat('fin_traitement', 'traite', { service_suivant_id: s.id });
      break;
    }
    case 'signature': {
      exigerEtat('en_attente_signature');
      exigerDetention();
      const s = await exigerServiceSuivant();
      await changerEtat('signature', 'signe', { service_suivant_id: s.id });
      break;
    }
    case 'service_suivant': {
      exigerEtat('traite', 'signe');
      exigerDetention();
      const s = await exigerServiceSuivant();
      await ajouterEvenement(client, {
        ...base, type: 'service_suivant', etat_avant: p.etat, etat_apres: p.etat,
        service_id: p.service_actuel_id, service_suivant_id: s.id,
      });
      await mettreAJour(client, p.id, { service_suivant_id: s.id });
      break;
    }
    case 'anomalie': {
      if (p.etat == null) throw new ErreurCircuit(409, 'Ce parapheur n’a pas encore d’état.');
      exigerEtat(...ETATS.filter(e => e !== 'en_anomalie'));
      exigerDetention();
      const texte = String(motif || '').trim();
      const categorie = MOTIFS_ANOMALIE.find(m => texte === m || texte.startsWith(`${m} :`));
      if (!categorie) throw new ErreurCircuit(400, 'Motif obligatoire : Perte, Retard, Erreur de destinataire ou Autre.');
      if (categorie === 'Autre' && texte.length <= 'Autre :'.length) throw new ErreurCircuit(400, 'Précisez le motif.');
      await changerEtat('anomalie', 'en_anomalie', { etat_avant_anomalie: p.etat }, { motif: texte.slice(0, 500) });
      break;
    }
    case 'levee_anomalie': {
      exigerEtat('en_anomalie');
      exigerDetention();
      const reprise = etat_reprise || p.etat_avant_anomalie;
      if (!reprise || !ETATS.includes(reprise) || reprise === 'en_anomalie' || reprise === 'recu') {
        throw new ErreurCircuit(400, 'État de reprise invalide.');
      }
      await changerEtat('levee_anomalie', reprise, { etat_avant_anomalie: null });
      break;
    }
    case 'changement_service': {
      const s = await exigerServiceCible();
      const texte = String(motif || '').trim().slice(0, 500) || null;
      await ajouterEvenement(client, {
        ...base, type: 'changement_service', etat_avant: p.etat, etat_apres: p.etat,
        service_id: s.id, service_suivant_id: p.service_suivant_id, motif: texte,
      });
      await mettreAJour(client, p.id, { service_actuel_id: s.id, service_depuis: quand });
      break;
    }
  }
}

module.exports = {
  ETATS, ACTIONS, MOTIFS_ANOMALIE, ErreurCircuit,
  verrouillerParapheur, ajouterEvenement, appliquerScan, executerAction,
};
