const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../src/app');

const SECRET = process.env.JWT_SECRET || 'secret_dev_a_changer';
const tokenScanner = () => jwt.sign({ id: '00000000-0000-0000-0000-000000000001', role: 'scanner' }, SECRET);
const tokenAdmin = () => jwt.sign({ id: '00000000-0000-0000-0000-000000000002', role: 'admin' }, SECRET);

describe('GET /api/parapheurs (réservé superviseurs et administrateurs)', () => {
  test('sans token → 401', async () => {
    const res = await request(app).get('/api/parapheurs');
    expect(res.status).toBe(401);
  });

  test('token scanner → 403', async () => {
    const res = await request(app).get('/api/parapheurs').set('Authorization', `Bearer ${tokenScanner()}`);
    expect(res.status).toBe(403);
  });

  test('administrateur → liste paginée', async () => {
    const res = await request(app).get('/api/parapheurs').set('Authorization', `Bearer ${tokenAdmin()}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.parapheurs)).toBe(true);
    expect(res.body).toHaveProperty('total');
    expect(res.body).toHaveProperty('page');
  });
});

describe('GET /api/parapheurs/:numero', () => {
  test('sans token → 401', async () => {
    const res = await request(app).get('/api/parapheurs/INEXISTANT-000');
    expect(res.status).toBe(401);
  });

  test('numéro inexistant → 404', async () => {
    const res = await request(app).get('/api/parapheurs/INEXISTANT-000').set('Authorization', `Bearer ${tokenAdmin()}`);
    expect(res.status).toBe(404);
  });
});

describe('GET /api/public/parapheurs/:numero (visionneur)', () => {
  test('numéro inexistant → 404, sans connexion', async () => {
    const res = await request(app).get('/api/public/parapheurs/INEXISTANT-000');
    expect(res.status).toBe(404);
  });
});

describe('Routes de modification retirées au scanner', () => {
  test('PUT /api/parapheurs/:id → 404', async () => {
    const res = await request(app).put('/api/parapheurs/x').set('Authorization', `Bearer ${tokenScanner()}`).send({});
    expect(res.status).toBe(404);
  });

  test('DELETE /api/parapheurs/:id → 404', async () => {
    const res = await request(app).delete('/api/parapheurs/x').set('Authorization', `Bearer ${tokenScanner()}`);
    expect(res.status).toBe(404);
  });
});
