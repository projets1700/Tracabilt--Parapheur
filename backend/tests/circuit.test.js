/**
 * Circuit des états V2 — test d'intégration (base PostgreSQL requise).
 * Reprend les scénarios de recette de la spécification V2 (section 13.1).
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const pool = require('../src/config/db');

const SECRET = process.env.JWT_SECRET || 'secret_dev_a_changer';
const NUMERO = 'TSTV2-CIRCUIT-0001';
const NUMERO_LIEU = 'TSTV2-CIRCUIT-0002';
const signer = (id, role) => jwt.sign({ id, role }, SECRET);

let ids = {};
let heure = Date.now() - 20 * 3600 * 1000;
// Chaque scan est daté une heure après le précédent : le délai d'une minute ne bloque pas le test.
const prochaineHeure = () => new Date((heure += 3600 * 1000)).toISOString();

const scanner = () => signer(ids.scanner, 'scanner');
const admin = () => signer(ids.admin, 'admin');
const sup = cle => signer(ids[cle], 'superviseur');

async function scanner_(numero = NUMERO, extra = {}) {
  return request(app).post('/api/scans').set('Authorization', `Bearer ${scanner()}`)
    .send({ parapheur_numero: numero, scanned_at: prochaineHeure(), ...extra });
}

async function agir(token, corps, numero = NUMERO) {
  return request(app).post(`/api/parapheurs/${numero}/actions`).set('Authorization', `Bearer ${token}`).send(corps);
}

async function nettoyer() {
  await pool.query('DELETE FROM parapheurs WHERE numero LIKE $1', ['TSTV2-%']);
  await pool.query('DELETE FROM noms_qr WHERE numero LIKE $1', ['TSTV2-%']);
  await pool.query("DELETE FROM superviseurs WHERE identifiant LIKE 'tstv2-%'");
  await pool.query("DELETE FROM scanners WHERE identifiant LIKE 'tstv2-%'");
  await pool.query("DELETE FROM lieux WHERE nom_lieu LIKE 'TSTV2 %'");
  await pool.query("DELETE FROM services WHERE nom LIKE 'TSTV2 %'");
}

beforeAll(async () => {
  await nettoyer();
  // Le test crée son propre service de signature : on garde l'éventuel service existant de côté.
  const signatureExistante = await pool.query('SELECT id FROM services WHERE est_signature');
  ids.signatureExistante = signatureExistante.rows[0]?.id || null;
  if (ids.signatureExistante) await pool.query('UPDATE services SET est_signature = FALSE WHERE id = $1', [ids.signatureExistante]);

  const s = async (nom, signature = false) =>
    (await pool.query('INSERT INTO services (nom, est_signature) VALUES ($1, $2) RETURNING id', [nom, signature])).rows[0].id;
  ids.finances = await s('TSTV2 Finances');
  ids.cabinet = await s('TSTV2 Cabinet du Président', true);
  ids.compta = await s('TSTV2 Comptabilité');

  const su = async (identifiant, serviceId) =>
    (await pool.query(
      "INSERT INTO superviseurs (nom, identifiant, password_hash, service_id) VALUES ($1, $1, 'x', $2) RETURNING id",
      [identifiant, serviceId]
    )).rows[0].id;
  ids.supFinances = await su('tstv2-finances', ids.finances);
  ids.supCabinet = await su('tstv2-cabinet', ids.cabinet);
  ids.supSans = await su('tstv2-sans', null);
  ids.scanner = (await pool.query(
    "INSERT INTO scanners (nom, identifiant, password_hash) VALUES ('tstv2-scan', 'tstv2-scan', 'x') RETURNING id"
  )).rows[0].id;
  ids.admin = '00000000-0000-0000-0000-0000000000ad';

  await pool.query(
    "INSERT INTO noms_qr (numero, objet, personne_origine) VALUES ($1, 'Achat matériel', 'M. Durand')",
    [NUMERO]
  );
});

afterAll(async () => {
  await nettoyer();
  if (ids.signatureExistante) await pool.query('UPDATE services SET est_signature = TRUE WHERE id = $1', [ids.signatureExistante]);
  await pool.end();
});

describe('Circuit complet d’un parapheur', () => {
  test('premier scan : sortie, En cours de circulation, objet et personne recopiés', async () => {
    const res = await scanner_();
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ type_scan: 'sortie', etat: 'en_circulation', service_nom: null });
    const p = await pool.query('SELECT objet, personne_origine FROM parapheurs WHERE numero = $1', [NUMERO]);
    expect(p.rows[0]).toEqual({ objet: 'Achat matériel', personne_origine: 'M. Durand' });
  });

  test('second scan : arrivée, Reçu puis En attente, sans service', async () => {
    const res = await scanner_();
    expect(res.body).toMatchObject({ type_scan: 'arrivee', etat: 'en_attente', service_nom: null });
  });

  test('un superviseur sans service ne peut rien faire', async () => {
    const res = await agir(sup('supSans'), { action: 'prise_en_charge' });
    expect(res.status).toBe(403);
  });

  test('prise en charge : le parapheur est rattaché au service Finances', async () => {
    const res = await agir(sup('supFinances'), { action: 'prise_en_charge', etat_attendu: 'en_attente' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ etat: 'en_traitement', service_actuel_nom: 'TSTV2 Finances' });
  });

  test('fin du traitement : service suivant obligatoire et différent du service actuel', async () => {
    expect((await agir(sup('supFinances'), { action: 'fin_traitement' })).status).toBe(400);
    expect((await agir(sup('supFinances'), { action: 'fin_traitement', service_id: ids.finances })).status).toBe(400);
    const res = await agir(sup('supFinances'), { action: 'fin_traitement', service_id: ids.cabinet });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ etat: 'traite', service_suivant_nom: 'TSTV2 Cabinet du Président' });
  });

  test('un autre service ne peut pas agir sur ce parapheur', async () => {
    const res = await agir(sup('supCabinet'), { action: 'service_suivant', service_id: ids.compta });
    expect(res.status).toBe(403);
  });

  test('sortie puis arrivée au service de signature : En attente de signature', async () => {
    expect((await scanner_()).body).toMatchObject({ type_scan: 'sortie', etat: 'en_circulation' });
    const res = await scanner_();
    expect(res.body).toMatchObject({
      type_scan: 'arrivee', etat: 'en_attente_signature', service_nom: 'TSTV2 Cabinet du Président',
    });
  });

  test('un scan sur un parapheur non traité ne change pas l’état', async () => {
    expect((await scanner_()).body).toMatchObject({ type_scan: 'sans_effet', etat: 'en_attente_signature' });
  });

  test('signature : réservée au service qui détient le parapheur', async () => {
    expect((await agir(sup('supFinances'), { action: 'signature', service_id: ids.compta })).status).toBe(403);
    const res = await agir(sup('supCabinet'), { action: 'signature', service_id: ids.compta });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ etat: 'signe', service_suivant_nom: 'TSTV2 Comptabilité' });
  });

  test('anomalie : motif obligatoire, puis levée vers l’état précédent', async () => {
    expect((await agir(sup('supCabinet'), { action: 'anomalie' })).status).toBe(400);
    expect((await agir(sup('supCabinet'), { action: 'anomalie', motif: 'Autre :' })).status).toBe(400);
    const a = await agir(sup('supCabinet'), { action: 'anomalie', motif: 'Perte' });
    expect(a.body).toMatchObject({ etat: 'en_anomalie', etat_avant_anomalie: 'signe' });
    const l = await agir(sup('supCabinet'), { action: 'levee_anomalie' });
    expect(l.body).toMatchObject({ etat: 'signe', etat_avant_anomalie: null });
  });

  test('action sur un état qui a changé entre-temps : 409', async () => {
    const res = await agir(sup('supCabinet'), { action: 'prise_en_charge', etat_attendu: 'en_attente' });
    expect(res.status).toBe(409);
  });

  test('changement du service actuel par l’administrateur', async () => {
    const res = await agir(admin(), { action: 'changement_service', service_id: ids.compta, motif: 'Correction' });
    expect(res.status).toBe(200);
    expect(res.body.service_actuel_nom).toBe('TSTV2 Comptabilité');
  });
});

describe('Consultation', () => {
  test('la fiche n’expose ni opérateur ni coordonnées GPS', async () => {
    const res = await request(app).get(`/api/parapheurs/${NUMERO}`).set('Authorization', `Bearer ${sup('supFinances')}`);
    expect(res.status).toBe(200);
    const types = res.body.historique.map(h => h.type);
    expect(types).toEqual(expect.arrayContaining(['scan_sortie', 'scan_arrivee', 'mise_en_attente', 'prise_en_charge', 'signature']));
    const texte = JSON.stringify(res.body);
    expect(texte).not.toMatch(/latitude|longitude|scanner_id|operateur|auteur/);
  });

  test('le visionneur public ne montre que numéro, état, service, lieu et commentaires', async () => {
    const res = await request(app).get(`/api/public/parapheurs/${NUMERO.toLowerCase()}`);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(
      ['commentaires', 'etat', 'etat_depuis', 'lieu', 'numero', 'service_actuel', 'service_depuis', 'service_suivant'].sort()
    );
    expect(res.body).toMatchObject({ numero: NUMERO, etat: 'signe', service_actuel: 'TSTV2 Comptabilité' });
    expect(JSON.stringify(res.body)).not.toMatch(/Achat|Durand|latitude|operateur/);
  });

  test('cellule Direction : comptes par service', async () => {
    const res = await request(app).get('/api/parapheurs/direction').set('Authorization', `Bearer ${sup('supFinances')}`);
    expect(res.status).toBe(200);
    expect(res.body.mon_service_id).toBe(ids.finances);
    const compta = res.body.services.find(s => s.id === ids.compta);
    expect(compta).toMatchObject({ total: 1, traite: 1 });
  });

  test('liste filtrée par service, objet (sans accent) et état', async () => {
    const res = await request(app)
      .get(`/api/parapheurs?service=${ids.compta}&objet=materiel&etat=signe`)
      .set('Authorization', `Bearer ${admin()}`);
    expect(res.status).toBe(200);
    expect(res.body.parapheurs.map(p => p.numero)).toEqual([NUMERO]);
  });

  test('historique global filtré par état', async () => {
    const res = await request(app)
      .get('/api/parapheurs/evenements?etat=en_anomalie&objet=achat')
      .set('Authorization', `Bearer ${admin()}`);
    expect(res.status).toBe(200);
    expect(res.body.evenements).toHaveLength(1);
    expect(res.body.evenements[0]).toMatchObject({ type: 'anomalie', motif: 'Perte', numero: NUMERO });
  });
});

describe('Services', () => {
  test('un service utilisé par un parapheur ne peut pas être supprimé', async () => {
    const res = await request(app).delete(`/api/admin/services/${ids.compta}`).set('Authorization', `Bearer ${admin()}`);
    expect(res.status).toBe(409);
  });

  test('nom déjà utilisé, sans tenir compte des majuscules : 409', async () => {
    const res = await request(app).post('/api/admin/services').set('Authorization', `Bearer ${admin()}`)
      .send({ nom: 'tstv2 finances' });
    expect(res.status).toBe(409);
  });

  test('un seul service de signature', async () => {
    const res = await request(app).put(`/api/admin/services/${ids.finances}`).set('Authorization', `Bearer ${admin()}`)
      .send({ nom: 'TSTV2 Finances', est_signature: true });
    expect(res.status).toBe(200);
    const r = await pool.query("SELECT nom FROM services WHERE est_signature AND nom LIKE 'TSTV2 %'");
    expect(r.rows.map(x => x.nom)).toEqual(['TSTV2 Finances']);
  });

  test('rattacher un superviseur à un service', async () => {
    const res = await request(app).put(`/api/admin/superviseurs/${ids.supSans}`).set('Authorization', `Bearer ${admin()}`)
      .send({ service_id: ids.compta });
    expect(res.status).toBe(200);
    expect(res.body.superviseur.service_id).toBe(ids.compta);
  });
});

describe('Lieux : rayon de 100 mètres', () => {
  test('un scan à 50 m d’un lieu existant reprend ce lieu', async () => {
    await scanner_(NUMERO_LIEU, { latitude: 10.6000000, longitude: 10.3000000, lieu: { nom_lieu: 'TSTV2 Mairie' } });
    // 0,00045° de latitude ≈ 50 m
    await scanner_(NUMERO_LIEU, { latitude: 10.6004500, longitude: 10.3000000, lieu: { nom_lieu: 'TSTV2 Autre nom' } });
    // 0,0018° de latitude ≈ 200 m : nouveau lieu
    await scanner_(NUMERO_LIEU, { latitude: 10.6018000, longitude: 10.3000000, lieu: { nom_lieu: 'TSTV2 Annexe' } });
    const r = await pool.query(`
      SELECT l.nom_lieu FROM scans sc JOIN parapheurs p ON p.id = sc.parapheur_id
      LEFT JOIN lieux l ON l.id = sc.lieu_id WHERE p.numero = $1 ORDER BY sc.scanned_at`, [NUMERO_LIEU]);
    expect(r.rows.map(x => x.nom_lieu)).toEqual(['TSTV2 Mairie', 'TSTV2 Mairie', 'TSTV2 Annexe']);
  });
});
