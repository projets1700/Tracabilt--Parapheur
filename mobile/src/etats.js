// États du circuit d'un parapheur (mêmes codes que le serveur, voir backend/src/circuit/circuit.js).
export const ETATS = {
  en_circulation:       'En cours de circulation',
  recu:                 'Reçu',
  en_attente:           'En attente',
  en_traitement:        'En cours de traitement',
  traite:               'Traité',
  en_attente_signature: 'En attente de signature',
  signe:                'Signé',
  en_anomalie:          'En anomalie',
};

export function libelleEtat(etat) {
  return ETATS[etat] || 'État non renseigné';
}

/** Texte affiché après un scan, d'après la réponse du serveur (type_scan, etat, service_nom). */
export function messageScan(reponse) {
  if (!reponse || !reponse.type_scan) return 'Scan enregistré avec succès !';
  if (reponse.type_scan === 'arrivee') {
    return reponse.service_nom ? `Reçu par ${reponse.service_nom}` : 'Reçu — en attente de prise en charge';
  }
  if (reponse.type_scan === 'sans_effet') {
    return `Scan enregistré — parapheur pas encore traité par le service (${libelleEtat(reponse.etat)})`;
  }
  return libelleEtat(reponse.etat);
}
