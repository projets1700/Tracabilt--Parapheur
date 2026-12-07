import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import clientSuperviseur from '../api/superviseur';
import EnTeteSuperviseur from '../composants/EnTeteSuperviseur';
import FiltresParapheurs from '../composants/FiltresParapheurs';
import useFiltresUrl from '../composants/useFiltresUrl';
import { classeEtat, formaterDate, libelleEtat, libelleEvenement } from '../etats';

const DEFAUTS = { service: '', objet: '', etat: '', du: '', au: '', tri: 'desc', page: '1' };
const th = { padding: '10px 16px', textAlign: 'left', fontWeight: 600, color: '#5A6472', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, whiteSpace: 'nowrap' };
const td = { padding: '12px 16px', verticalAlign: 'top' };

export default function PageHistoriqueGlobal() {
  const [filtres, setFiltres, reinitialiser, requete] = useFiltresUrl(DEFAUTS);
  const [services, setServices] = useState([]);
  const [donnees, setDonnees] = useState({ evenements: [], total: 0, limite: 50 });
  // Requête dont les résultats sont affichés : tant qu'elle diffère des filtres, on charge.
  const [requeteChargee, setRequeteChargee] = useState(null);
  const chargement = requeteChargee !== requete;
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    clientSuperviseur.get('/services').then(({ data }) => setServices(data.services)).catch(() => {});
  }, []);

  useEffect(() => {
    let annule = false;
    clientSuperviseur.get(`/parapheurs/evenements?${requete}`)
      .then(({ data }) => { if (!annule) { setDonnees(data); setErreur(''); } })
      .catch(() => { if (!annule) setErreur('Impossible de charger l’historique.'); })
      .finally(() => { if (!annule) setRequeteChargee(requete); });
    return () => { annule = true; };
  }, [requete]);

  const page = Number(filtres.page) || 1;
  const pages = Math.max(1, Math.ceil(donnees.total / donnees.limite));
  // Changer un filtre ramène à la première page.
  const changerFiltres = f => setFiltres({ ...f, page: '1' });
  const allerPage = n => setFiltres({ ...filtres, page: String(n) });

  return (
    <div style={{ minHeight: '100vh', background: '#F4F7FA' }}>
      <EnTeteSuperviseur />
      <main style={{ padding: '24px 32px' }}>
        <section className="carte" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
            <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--bleu)' }}>Historique global</h1>
            <span style={{ fontSize: 12, color: 'var(--texte3)' }}>
              {chargement ? '…' : `${donnees.total} événement${donnees.total > 1 ? 's' : ''}`}
            </span>
          </div>
          <FiltresParapheurs avecPeriode filtres={filtres} services={services}
            onChange={changerFiltres} onReinitialiser={reinitialiser} />
        </section>

        {erreur && <div className="message-erreur">{erreur}</div>}

        {!erreur && !chargement && donnees.evenements.length === 0 && (
          <div className="carte" style={{ textAlign: 'center', padding: 60, color: '#9AA3AE' }}>
            Aucun événement ne correspond à ces filtres.
          </div>
        )}

        {donnees.evenements.length > 0 && (
          <div className="carte" style={{ padding: 0, overflowX: 'auto', opacity: chargement ? 0.6 : 1 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#F4F7FA', borderBottom: '1px solid #E2E6EA' }}>
                  {['Date et heure', 'Parapheur', 'Événement', 'État après', 'Service', 'Lieu', 'Commentaire'].map(h => <th key={h} style={th}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {donnees.evenements.map((e, i) => (
                  <tr key={e.id} style={{ borderBottom: i < donnees.evenements.length - 1 ? '1px solid #E2E6EA' : 'none' }}>
                    <td style={{ ...td, color: 'var(--bleu)', whiteSpace: 'nowrap' }}>{formaterDate(e.date)}</td>
                    <td style={td}>
                      <Link to={`/parapheurs/${e.numero}`} style={{ fontWeight: 700, color: 'var(--bleu)' }}>{e.numero}</Link>
                      {e.objet && e.objet !== e.numero && <p style={{ fontSize: 12, color: 'var(--texte2)', marginTop: 2 }}>{e.objet}</p>}
                    </td>
                    <td style={{ ...td, color: '#3A4148' }}>
                      {libelleEvenement(e.type)}
                      {e.motif && <p style={{ fontSize: 12, color: 'var(--texte2)', marginTop: 2 }}>{e.motif}</p>}
                    </td>
                    <td style={td}>{e.etat_apres ? <span className={`badge ${classeEtat(e.etat_apres)}`}>{libelleEtat(e.etat_apres)}</span> : '—'}</td>
                    <td style={{ ...td, color: '#5A6472' }}>{e.service_nom || '—'}</td>
                    <td style={{ ...td, color: '#5A6472' }}>{e.nom_lieu ? `📍 ${e.nom_lieu}` : '—'}</td>
                    <td style={{ ...td, color: '#3A4148', maxWidth: 260 }}>{e.commentaire || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 && (
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, marginTop: 16 }}>
            <button className="btn" disabled={page <= 1} onClick={() => allerPage(page - 1)}>← Précédent</button>
            <span style={{ fontSize: 13, color: 'var(--texte2)' }}>Page {page} sur {pages}</span>
            <button className="btn" disabled={page >= pages} onClick={() => allerPage(page + 1)}>Suivant →</button>
          </div>
        )}
      </main>
    </div>
  );
}
