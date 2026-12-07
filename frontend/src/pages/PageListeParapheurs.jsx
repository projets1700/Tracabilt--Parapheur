import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import clientSuperviseur from '../api/superviseur';
import EnTeteSuperviseur from '../composants/EnTeteSuperviseur';
import FiltresParapheurs from '../composants/FiltresParapheurs';
import useFiltresUrl from '../composants/useFiltresUrl';
import { classeEtat, formaterDate, libelleEtat } from '../etats';

const DEFAUTS = { service: '', objet: '', etat: '', tri: 'desc' };

const enTeteCellule = { padding: '11px 16px', textAlign: 'left', fontWeight: 600, color: '#5A6472', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, whiteSpace: 'nowrap' };
const cellule = { padding: '12px 16px', verticalAlign: 'top' };

/** Cellule « Direction » : une case par service, avec le détail des parapheurs détenus. */
function Direction({ direction, serviceFiltre, onChoisir }) {
  if (!direction) return null;
  const mien = direction.mon_service_id;
  const services = [...direction.services].sort((a, b) => (b.id === mien) - (a.id === mien));
  const caseStyle = (active, miennne) => ({
    textAlign: 'left', cursor: 'pointer', borderRadius: 10, padding: '12px 14px', minWidth: 170, flex: '1 1 170px',
    background: miennne ? 'var(--vert-clair)' : 'white',
    border: `${active ? 2 : 1}px solid ${active ? 'var(--bleu)' : miennne ? 'var(--vert)' : 'var(--bordure)'}`,
  });
  const detail = s => [
    s.en_attente && `${s.en_attente} en attente`,
    s.en_traitement && `${s.en_traitement} en traitement`,
    s.traite && `${s.traite} traité${s.traite > 1 ? 's' : ''}`,
    s.en_anomalie && `${s.en_anomalie} en anomalie`,
  ].filter(Boolean).join(' · ') || 'Aucun parapheur';

  return (
    <section className="carte" style={{ marginBottom: 20 }}>
      <h2 style={{ fontSize: 14, fontWeight: 700, color: 'var(--bleu)', marginBottom: 12 }}>Direction</h2>
      {services.length === 0 ? (
        <p style={{ fontSize: 13, color: 'var(--texte3)' }}>Aucun service n’a encore été créé par l’administrateur.</p>
      ) : (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {services.map(s => (
            <button key={s.id} type="button" style={caseStyle(serviceFiltre === String(s.id), s.id === mien)}
              onClick={() => onChoisir(serviceFiltre === String(s.id) ? '' : String(s.id))}>
              <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--bleu)' }}>
                {s.nom}{s.id === mien && <span style={{ fontWeight: 500, color: 'var(--vert-fonce)' }}> · mon service</span>}
              </p>
              <p style={{ fontSize: 22, fontWeight: 700, color: 'var(--bleu)', margin: '4px 0' }}>{s.total}</p>
              <p style={{ fontSize: 11, color: 'var(--texte2)' }}>{detail(s)}</p>
            </button>
          ))}
          <div style={{ ...caseStyle(false, false), cursor: 'default', background: 'var(--fond2)' }}>
            <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--bleu)' }}>En circulation</p>
            <p style={{ fontSize: 22, fontWeight: 700, color: 'var(--bleu)', margin: '4px 0' }}>{direction.en_circulation}</p>
            <p style={{ fontSize: 11, color: 'var(--texte2)' }}>en route entre deux services</p>
          </div>
          {direction.sans_service > 0 && (
            <button type="button" style={caseStyle(serviceFiltre === 'aucun', false)}
              onClick={() => onChoisir(serviceFiltre === 'aucun' ? '' : 'aucun')}>
              <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--bleu)' }}>Sans service</p>
              <p style={{ fontSize: 22, fontWeight: 700, color: 'var(--bleu)', margin: '4px 0' }}>{direction.sans_service}</p>
              <p style={{ fontSize: 11, color: 'var(--texte2)' }}>à prendre en charge</p>
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export default function PageListeParapheurs() {
  const [filtres, setFiltres, reinitialiser, requete] = useFiltresUrl(DEFAUTS);
  const [services, setServices] = useState([]);
  const [direction, setDirection] = useState(null);
  const [donnees, setDonnees] = useState({ parapheurs: [], total: 0 });
  // Requête dont les résultats sont affichés : tant qu'elle diffère des filtres, on charge.
  const [requeteChargee, setRequeteChargee] = useState(null);
  const chargement = requeteChargee !== requete;
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    clientSuperviseur.get('/services').then(({ data }) => setServices(data.services)).catch(() => {});
    clientSuperviseur.get('/parapheurs/direction').then(({ data }) => setDirection(data)).catch(() => {});
  }, []);

  useEffect(() => {
    let annule = false;
    clientSuperviseur.get(`/parapheurs?limite=500&${requete}`)
      .then(({ data }) => { if (!annule) { setDonnees(data); setErreur(''); } })
      .catch(() => { if (!annule) setErreur('Impossible de charger les parapheurs.'); })
      .finally(() => { if (!annule) setRequeteChargee(requete); });
    return () => { annule = true; };
  }, [requete]);

  const { parapheurs, total } = donnees;

  return (
    <div style={{ minHeight: '100vh', background: '#F4F7FA' }}>
      <EnTeteSuperviseur />

      <main style={{ padding: '24px 32px' }}>
        <Direction direction={direction} serviceFiltre={filtres.service}
          onChoisir={service => setFiltres({ ...filtres, service })} />

        <section className="carte" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
            <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--bleu)' }}>Parapheurs</h1>
            <span style={{ fontSize: 12, color: 'var(--texte3)' }}>
              {chargement ? '…' : `${total} parapheur${total > 1 ? 's' : ''}`}
            </span>
          </div>
          <FiltresParapheurs filtres={filtres} services={services} onChange={setFiltres} onReinitialiser={reinitialiser} />
        </section>

        {erreur && <div className="message-erreur">{erreur}</div>}

        {!erreur && !chargement && parapheurs.length === 0 && (
          <div className="carte" style={{ textAlign: 'center', padding: 60, color: '#9AA3AE' }}>
            <p style={{ fontSize: 15 }}>Aucun parapheur ne correspond à ces filtres.</p>
          </div>
        )}

        {parapheurs.length > 0 && (
          <div className="carte" style={{ padding: 0, overflowX: 'auto', opacity: chargement ? 0.6 : 1 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#F4F7FA', borderBottom: '1px solid #E2E6EA' }}>
                  {['Numéro', 'Objet', 'Personne à l’origine', 'État', 'Service actuel', 'Service suivant', 'Localisation', 'Dernier événement'].map(h => (
                    <th key={h} style={enTeteCellule}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {parapheurs.map((p, i) => (
                  <tr key={p.id} style={{ borderBottom: i < parapheurs.length - 1 ? '1px solid #E2E6EA' : 'none' }}>
                    <td style={cellule}>
                      <Link to={`/parapheurs/${p.numero}`} style={{ fontWeight: 700, color: 'var(--bleu)' }}>{p.numero}</Link>
                    </td>
                    <td style={{ ...cellule, color: '#3A4148', maxWidth: 260 }}>{p.objet || '—'}</td>
                    <td style={{ ...cellule, color: '#5A6472' }}>{p.personne_origine || '—'}</td>
                    <td style={cellule}><span className={`badge ${classeEtat(p.etat)}`}>{libelleEtat(p.etat)}</span></td>
                    <td style={{ ...cellule, color: '#3A4148' }}>{p.service_actuel_nom || '—'}</td>
                    <td style={{ ...cellule, color: '#5A6472' }}>{p.service_suivant_nom || '—'}</td>
                    <td style={{ ...cellule, color: '#5A6472' }}>{p.dernier_lieu ? `📍 ${p.dernier_lieu}` : '—'}</td>
                    <td style={{ ...cellule, color: 'var(--bleu)', whiteSpace: 'nowrap' }}>{formaterDate(p.derniere_activite)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}
