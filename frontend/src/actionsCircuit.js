/** Boutons proposés selon l'état du parapheur et le service du superviseur (spécification V2, 4.2). */
export function actionsPossibles(p, monService, admin = false) {
  if (!admin && !monService) return [];
  const detient = admin || (p.service_actuel_id != null && p.service_actuel_id === monService);
  const liste = [];
  if (p.etat === 'en_attente' && (detient || p.service_actuel_id == null)) {
    // L'administrateur qui prend en charge un parapheur sans service choisit le service.
    liste.push({ code: 'prise_en_charge', libelle: 'Prendre en charge', principal: true, avecService: admin && p.service_actuel_id == null });
  }
  if (detient && p.etat === 'en_traitement') liste.push({ code: 'fin_traitement', libelle: 'Terminer le traitement', principal: true });
  if (detient && p.etat === 'en_attente_signature') liste.push({ code: 'signature', libelle: 'Marquer comme signé', principal: true });
  if (detient && ['traite', 'signe'].includes(p.etat)) liste.push({ code: 'service_suivant', libelle: 'Changer le service suivant' });
  if (detient && p.etat && p.etat !== 'en_anomalie') liste.push({ code: 'anomalie', libelle: 'Signaler une anomalie', danger: true });
  if (detient && p.etat === 'en_anomalie') liste.push({ code: 'levee_anomalie', libelle: 'Lever l’anomalie', principal: true });
  liste.push({ code: 'changement_service', libelle: 'Modifier le service actuel' });
  return liste;
}

