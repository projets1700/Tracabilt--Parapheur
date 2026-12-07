/** Rayon en dessous duquel deux positions désignent le même lieu (V2-ADM-02). */
const RAYON_MEME_LIEU_M = 100;

/** Distance en mètres entre deux positions GPS (formule de Haversine). */
function distanceMetres(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const rad = d => (Number(d) * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/**
 * Renvoie le lieu enregistré le plus proche à 100 m ou moins de la position donnée,
 * avec sa distance arrondie ({ id, nom_lieu, distance }), ou null.
 * `exclureId` permet d'ignorer le lieu en cours de modification.
 */
async function lieuProche(executeur, latitude, longitude, exclureId = null) {
  if (latitude == null || longitude == null) return null;
  const r = await executeur.query(
    'SELECT id, nom_lieu, latitude, longitude FROM lieux WHERE latitude IS NOT NULL AND longitude IS NOT NULL'
  );
  let meilleur = null;
  for (const l of r.rows) {
    if (exclureId != null && Number(l.id) === Number(exclureId)) continue;
    const d = distanceMetres(latitude, longitude, l.latitude, l.longitude);
    if (d <= RAYON_MEME_LIEU_M && (!meilleur || d < meilleur.distance)) {
      meilleur = { id: l.id, nom_lieu: l.nom_lieu, distance: Math.round(d) };
    }
  }
  return meilleur;
}

module.exports = { RAYON_MEME_LIEU_M, distanceMetres, lieuProche };
