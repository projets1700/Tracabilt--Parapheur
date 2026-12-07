import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import clientSuperviseur from '../api/superviseur';
import EnTeteSuperviseur from '../composants/EnTeteSuperviseur';
import { FenetreAction } from '../composants/ActionsParapheur';
import { actionsPossibles } from '../actionsCircuit';
import { classeEtat, formaterDate, libelleEtat, libelleEvenement } from '../etats';

const titreCase = { fontSize: 11, color: '#9AA3AE', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 };
const valeurCase = { fontSize: 14, fontWeight: 700, color: 'var(--bleu)', marginTop: 4 };

function Info({ titre, children }) {
  return (
    <div style={{ background: '#F4F7FA', borderRadius: 10, padding: '12px 16px' }}>
      <p style={titreCase}>{titre}</p>
      <div style={valeurCase}>{children}</div>
    </div>
  );
}

export default function PageDetailParapheur() {
  const { numero } = useParams();
  const [parapheur, setParapheur] = useState(null);
  const [services, setServices] = useState([]);
  const [monService, setMonService] = useState(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState('');
  const [action, setAction] = useState(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreurAction, setErreurAction] = useState('');

  const charger = useCallback(() => {
    return clientSuperviseur.get(`/parapheurs/${numero.toUpperCase()}`)
      .then(({ data }) => { setParapheur(data); setErreur(''); })
      .catch(err => setErreur(err.response?.status === 404 ? 'Parapheur introuvable.' : 'Erreur lors du chargement.'));
  }, [numero]);

  useEffect(() => {
    charger().finally(() => setChargement(false));
    clientSuperviseur.get('/services').then(({ data }) => setServices(data.services)).catch(() => {});
    clientSuperviseur.get('/parapheurs/direction').then(({ data }) => setMonService(data.mon_service_id)).catch(() => {});
  }, [charger]);

  async function executer(corps) {
    setEnvoi(true);
    setErreurAction('');
    try {
      const { data } = await clientSuperviseur.post(`/parapheurs/${parapheur.numero}/actions`, corps);
      setParapheur(data);
      setAction(null);
    } catch (err) {
      setErreurAction(err.response?.data?.message || 'L’action n’a pas pu être enregistrée.');
      if (err.response?.status === 409) charger();
    } finally {
      setEnvoi(false);
    }
  }

  const actions = parapheur ? actionsPossibles(parapheur, monService) : [];

  return (
    <div style={{ minHeight: '100vh', background: '#F4F7FA' }}>
      <EnTeteSuperviseur />

      <main style={{ padding: '24px 32px', maxWidth: 1040, margin: '0 auto' }}>
        <Link to="/parapheurs" style={{ fontSize: 12, color: 'var(--vert-fonce)', fontWeight: 600 }}>← Retour à la liste</Link>

        {chargement && <div className="chargement">Chargement…</div>}
        {erreur && <div className="message-erreur" style={{ marginTop: 12 }}>{erreur}</div>}

        {parapheur && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, marginTop: 12 }}>
            <section className="carte">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
                <div>
                  <p style={titreCase}>Parapheur</p>
                  <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--bleu)' }}>{parapheur.numero}</h1>
                  <p style={{ fontSize: 14, color: '#3A4148', marginTop: 4 }}>{parapheur.objet || parapheur.titre || '—'}</p>
                  <p style={{ fontSize: 12, color: '#9AA3AE', marginTop: 6 }}>
                    Personne à l’origine : {parapheur.personne_origine || '—'}
                  </p>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span className={`badge ${classeEtat(parapheur.etat)}`} style={{ fontSize: 13 }}>{libelleEtat(parapheur.etat)}</span>
                  {parapheur.etat_depuis && (
                    <p style={{ fontSize: 12, color: 'var(--texte2)', marginTop: 6 }}>depuis le {formaterDate(parapheur.etat_depuis)}</p>
                  )}
                </div>
              </div>

              <div className="sep" />
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
                <Info titre="Service actuel">{parapheur.service_actuel_nom || 'Non attribué'}</Info>
                <Info titre="Service suivant">{parapheur.service_suivant_nom || '—'}</Info>
                <Info titre="Dernier lieu">{parapheur.dernier_lieu ? `📍 ${parapheur.dernier_lieu}` : '—'}</Info>
              </div>

              {actions.length > 0 && (
                <>
                  <div className="sep" />
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {actions.map(a => (
                      <button key={a.code} type="button"
                        className={`btn ${a.principal ? 'btn-primaire' : ''}`}
                        style={a.danger ? { color: 'var(--rouge)', borderColor: 'var(--rouge)' } : undefined}
                        onClick={() => { setErreurAction(''); setAction(a); }}>
                        {a.libelle}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {!monService && (
                <p style={{ fontSize: 12, color: 'var(--texte3)', marginTop: 12 }}>
                  Votre compte n’est rattaché à aucun service : vous pouvez consulter ce parapheur mais pas agir dessus.
                </p>
              )}
            </section>

            <section className="carte" style={{ padding: 0, overflowX: 'auto' }}>
              <div style={{ padding: '16px 20px', borderBottom: '1px solid #E2E6EA', display: 'flex', justifyContent: 'space-between' }}>
                <h2 style={{ fontSize: 14, fontWeight: 700, color: 'var(--bleu)' }}>Historique</h2>
                <span style={{ fontSize: 12, color: '#9AA3AE' }}>{parapheur.historique.length} événement(s)</span>
              </div>
              {parapheur.historique.length === 0 ? (
                <div style={{ padding: 40, textAlign: 'center', color: '#9AA3AE', fontSize: 13 }}>Aucun événement enregistré.</div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: '#F4F7FA', borderBottom: '1px solid #E2E6EA' }}>
                      {['Date et heure', 'Événement', 'État après', 'Service', 'Lieu', 'Commentaire'].map(h => (
                        <th key={h} style={{ padding: '10px 16px', textAlign: 'left', fontWeight: 600, color: '#5A6472', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {parapheur.historique.map((h, i) => (
                      <tr key={h.id} style={{ borderBottom: i < parapheur.historique.length - 1 ? '1px solid #E2E6EA' : 'none', verticalAlign: 'top' }}>
                        <td style={{ padding: '12px 16px', color: 'var(--bleu)', whiteSpace: 'nowrap' }}>{formaterDate(h.date)}</td>
                        <td style={{ padding: '12px 16px', color: '#3A4148' }}>
                          {libelleEvenement(h.type)}
                          {h.motif && <p style={{ fontSize: 12, color: 'var(--texte2)', marginTop: 2 }}>{h.motif}</p>}
                          {h.type === 'fin_traitement' || h.type === 'signature' || h.type === 'service_suivant'
                            ? <p style={{ fontSize: 12, color: 'var(--texte2)', marginTop: 2 }}>vers {h.service_suivant_nom || '—'}</p>
                            : null}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          {h.etat_apres ? <span className={`badge ${classeEtat(h.etat_apres)}`}>{libelleEtat(h.etat_apres)}</span> : '—'}
                        </td>
                        <td style={{ padding: '12px 16px', color: '#5A6472' }}>{h.service_nom || '—'}</td>
                        <td style={{ padding: '12px 16px', color: '#5A6472' }}>{h.nom_lieu ? `📍 ${h.nom_lieu}` : '—'}</td>
                        <td style={{ padding: '12px 16px', color: '#3A4148', maxWidth: 280 }}>
                          {h.commentaire ? (
                            <>
                              {h.commentaire.texte}
                              {h.commentaire.expire && <span className="badge badge-gris" style={{ marginLeft: 6 }}>Expiré</span>}
                            </>
                          ) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        )}
      </main>

      {action && parapheur && (
        <FenetreAction action={action} parapheur={parapheur} services={services}
          onFermer={() => setAction(null)} onValider={executer} envoi={envoi} erreur={erreurAction} />
      )}
    </div>
  );
}
