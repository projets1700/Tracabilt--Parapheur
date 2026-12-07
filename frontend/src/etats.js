// États du circuit d'un parapheur (mêmes codes que le serveur, voir backend/src/circuit/circuit.js).
export const ETATS = {
  en_circulation:       { libelle: 'En cours de circulation', classe: 'badge-bleu' },
  recu:                 { libelle: 'Reçu',                    classe: 'badge-bleu' },
  en_attente:           { libelle: 'En attente',              classe: 'badge-orange' },
  en_traitement:        { libelle: 'En cours de traitement',  classe: 'badge-jaune' },
  traite:               { libelle: 'Traité',                  classe: 'badge-vert' },
  en_attente_signature: { libelle: 'En attente de signature', classe: 'badge-orange' },
  signe:                { libelle: 'Signé',                   classe: 'badge-vert' },
  en_anomalie:          { libelle: 'En anomalie',             classe: 'badge-rouge' },
};

// États proposés dans les filtres (« Reçu » est un état de passage).
export const ETATS_FILTRE = Object.keys(ETATS).filter(e => e !== 'recu');

export function libelleEtat(etat) {
  if (!etat) return 'État non renseigné';
  return ETATS[etat]?.libelle || etat;
}

export function classeEtat(etat) {
  return ETATS[etat]?.classe || 'badge-gris';
}

export const MOTIFS_ANOMALIE = ['Perte', 'Retard', 'Erreur de destinataire', 'Autre'];

const EVENEMENTS = {
  scan:               'Scan',
  scan_sortie:        'Scan de sortie',
  scan_arrivee:       'Scan d’arrivée',
  mise_en_attente:    'Arrivée enregistrée',
  scan_sans_effet:    'Scan (état inchangé)',
  prise_en_charge:    'Prise en charge',
  fin_traitement:     'Fin du traitement',
  signature:          'Signature',
  service_suivant:    'Service suivant modifié',
  anomalie:           'Anomalie signalée',
  levee_anomalie:     'Anomalie levée',
  changement_service: 'Service actuel modifié',
};

export function libelleEvenement(type) {
  return EVENEMENTS[type] || type;
}

/** Date au format « 26/11/2026 à 14 h 05 », en heure de Paris. */
export function formaterDate(d) {
  if (!d) return '—';
  const date = new Date(d);
  const jour = date.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' });
  const [h, m] = date.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).split(':');
  return `${jour} à ${h} h ${m}`;
}
