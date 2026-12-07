import { useEffect, useState } from 'react';
import { FenetreAction } from '../ActionsParapheur';
import { actionsPossibles } from '../../actionsCircuit';
import { classeEtat, formaterDate, libelleEtat, libelleEvenement } from '../../etats';

/**
 * Fiche d'un parapheur pour l'administrateur : objet et personne à l'origine modifiables,
 * actions du circuit (l'administrateur peut tout faire sauf scanner) et historique.
 */
export default function FicheParapheurAdmin({ numero, services, clientAdmin, onFermer, onModifie }) {
  const [fiche, setFiche] = useState(null);
  const [erreur, setErreur] = useState('');
  const [form, setForm] = useState({ objet: '', personne_origine: '' });
  const [enregistrement, setEnregistrement] = useState(false);
  const [message, setMessage] = useState('');
  const [action, setAction] = useState(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreurAction, setErreurAction] = useState('');

  function appliquer(data) {
    setFiche(data);
    setForm({ objet: data.objet || '', personne_origine: data.personne_origine || '' });
  }

  useEffect(() => {
    let annule = false;
    clientAdmin().get(`/parapheurs/${numero}`)
      .then(({ data }) => { if (!annule) appliquer(data); })
      .catch(() => { if (!annule) setErreur('Impossible de charger ce parapheur.'); });
    return () => { annule = true; };
  }, [numero, clientAdmin]);

  async function enregistrerInfos(e) {
    e.preventDefault();
    setEnregistrement(true);
    setMessage('');
    setErreur('');
    try {
      await clientAdmin().put(`/admin/parapheurs/${fiche.id}`, form);
      setFiche(f => ({ ...f, ...form }));
      setMessage('Informations enregistrées.');
      onModifie();
    } catch (err) {
      setErreur(err.response?.data?.message || 'Erreur lors de l’enregistrement.');
    } finally {
      setEnregistrement(false);
    }
  }

  async function executer(corps) {
    setEnvoi(true);
    setErreurAction('');
    try {
      const { data } = await clientAdmin().post(`/parapheurs/${fiche.numero}/actions`, corps);
      appliquer(data);
      setAction(null);
      onModifie();
    } catch (err) {
      setErreurAction(err.response?.data?.message || 'L’action n’a pas pu être enregistrée.');
    } finally {
      setEnvoi(false);
    }
  }

  const actions = fiche ? actionsPossibles(fiche, null, true) : [];

  return (
    <div onClick={onFermer} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', zIndex: 1000, padding: 24, overflowY: 'auto' }}>
      <div onClick={e => e.stopPropagation()} className="carte" style={{ width: '100%', maxWidth: 760, padding: 28, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 700 }}>Parapheur {numero}</h2>
            {fiche && (
              <p style={{ fontSize: 13, color: 'var(--texte2)', marginTop: 4 }}>
                <span className={`badge ${classeEtat(fiche.etat)}`}>{libelleEtat(fiche.etat)}</span>
                {fiche.etat_depuis && ` depuis le ${formaterDate(fiche.etat_depuis)}`}
              </p>
            )}
          </div>
          <button onClick={onFermer} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: 'var(--texte3)', lineHeight: 1 }}>✕</button>
        </div>

        {erreur && <div className="message-erreur">{erreur}</div>}
        {!fiche && !erreur && <div className="chargement">Chargement…</div>}

        {fiche && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, fontSize: 13 }}>
              <div><span style={{ color: 'var(--texte2)' }}>Service actuel</span><br /><strong>{fiche.service_actuel_nom || 'Non attribué'}</strong></div>
              <div><span style={{ color: 'var(--texte2)' }}>Service suivant</span><br /><strong>{fiche.service_suivant_nom || '—'}</strong></div>
              <div><span style={{ color: 'var(--texte2)' }}>Dernier lieu</span><br /><strong>{fiche.dernier_lieu || '—'}</strong></div>
            </div>

            <form onSubmit={enregistrerInfos} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label className="label-champ">Objet</label>
                <input className="champ" maxLength={255} value={form.objet} onChange={e => setForm(f => ({ ...f, objet: e.target.value }))} />
              </div>
              <div>
                <label className="label-champ">Personne à l’origine</label>
                <input className="champ" maxLength={150} value={form.personne_origine} onChange={e => setForm(f => ({ ...f, personne_origine: e.target.value }))} />
              </div>
              <div style={{ gridColumn: '1/-1', display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 12 }}>
                {message && <span style={{ fontSize: 12, color: 'var(--vert-fonce)' }}>{message}</span>}
                <button type="submit" className="btn btn-primaire" disabled={enregistrement}>
                  {enregistrement ? 'Enregistrement…' : 'Enregistrer'}
                </button>
              </div>
            </form>

            <div className="sep" style={{ margin: 0 }} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {actions.map(a => (
                <button key={a.code} type="button" className={`btn ${a.principal ? 'btn-primaire' : ''}`}
                  style={a.danger ? { color: 'var(--rouge)', borderColor: 'var(--rouge)' } : undefined}
                  onClick={() => { setErreurAction(''); setAction(a); }}>
                  {a.libelle}
                </button>
              ))}
            </div>

            <div className="sep" style={{ margin: 0 }} />
            <h3 style={{ fontSize: 14, fontWeight: 600 }}>Historique</h3>
            {fiche.historique.length === 0 ? (
              <p style={{ fontSize: 13, color: 'var(--texte3)' }}>Aucun événement enregistré.</p>
            ) : (
              <div style={{ maxHeight: 320, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {fiche.historique.map(h => (
                  <div key={h.id} style={{ fontSize: 13, borderLeft: '3px solid var(--bordure)', paddingLeft: 10 }}>
                    <strong>{libelleEvenement(h.type)}</strong>
                    {h.etat_apres && <> → {libelleEtat(h.etat_apres)}</>}
                    {h.service_nom && <> · {h.service_nom}</>}
                    {h.nom_lieu && <> · 📍 {h.nom_lieu}</>}
                    {h.motif && <> · {h.motif}</>}
                    <div style={{ fontSize: 12, color: 'var(--texte3)' }}>{formaterDate(h.date)}</div>
                    {h.commentaire && (
                      <div style={{ fontSize: 12, color: 'var(--texte2)', marginTop: 2 }}>
                        « {h.commentaire.texte} »{h.commentaire.expire && ' (expiré)'}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {action && fiche && (
        <div onClick={e => e.stopPropagation()}>
          <FenetreAction action={action} parapheur={fiche} services={services}
            onFermer={() => setAction(null)} onValider={executer} envoi={envoi} erreur={erreurAction} />
        </div>
      )}
    </div>
  );
}
