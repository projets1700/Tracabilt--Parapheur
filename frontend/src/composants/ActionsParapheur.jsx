import { useState } from 'react';
import { ETATS_FILTRE, MOTIFS_ANOMALIE, libelleEtat } from '../etats';

/** Fenêtre de confirmation d'une action, avec ses champs éventuels. */
export function FenetreAction({ action, parapheur, services, onFermer, onValider, envoi, erreur }) {
  const [serviceId, setServiceId] = useState('');
  const [motif, setMotif] = useState('');
  const [precision, setPrecision] = useState('');
  const [reprise, setReprise] = useState(parapheur.etat_avant_anomalie || '');

  const autresServices = services.filter(s => s.id !== parapheur.service_actuel_id);
  const demandeServiceSuivant = ['fin_traitement', 'signature', 'service_suivant'].includes(action.code);
  const demandeService = action.code === 'changement_service' || !!action.avecService;

  function valider(e) {
    e.preventDefault();
    const corps = { action: action.code, etat_attendu: parapheur.etat };
    if (demandeServiceSuivant || demandeService) corps.service_id = serviceId;
    if (action.code === 'anomalie') corps.motif = motif === 'Autre' ? `Autre : ${precision.trim()}` : motif;
    if (action.code === 'changement_service') corps.motif = precision.trim();
    if (action.code === 'levee_anomalie') corps.etat_reprise = reprise;
    onValider(corps);
  }

  const incomplet =
    ((demandeServiceSuivant || demandeService) && !serviceId)
    || (action.code === 'anomalie' && (!motif || (motif === 'Autre' && !precision.trim())))
    || (action.code === 'levee_anomalie' && !reprise);

  return (
    <div role="dialog" aria-modal="true" style={{
      position: 'fixed', inset: 0, background: 'rgba(4,27,51,0.45)', display: 'flex',
      alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 1100,
    }}>
      <form className="carte" onSubmit={valider} style={{ width: '100%', maxWidth: 440, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--bleu)' }}>{action.libelle}</h2>
        <p style={{ fontSize: 13, color: 'var(--texte2)' }}>Parapheur {parapheur.numero} — {libelleEtat(parapheur.etat)}</p>

        {(demandeServiceSuivant || demandeService) && (
          <label className="filtre">
            <span>{demandeService ? 'Service' : 'Service suivant'}</span>
            <select className="champ" value={serviceId} onChange={e => setServiceId(e.target.value)} autoFocus>
              <option value="">Choisir un service…</option>
              {(demandeServiceSuivant ? autresServices : services).map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}
            </select>
          </label>
        )}

        {action.code === 'anomalie' && (
          <>
            <label className="filtre">
              <span>Motif</span>
              <select className="champ" value={motif} onChange={e => setMotif(e.target.value)} autoFocus>
                <option value="">Choisir un motif…</option>
                {MOTIFS_ANOMALIE.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>
            {motif === 'Autre' && (
              <label className="filtre">
                <span>Précision</span>
                <input className="champ" maxLength={400} value={precision} onChange={e => setPrecision(e.target.value)} />
              </label>
            )}
          </>
        )}

        {action.code === 'levee_anomalie' && (
          <label className="filtre">
            <span>Reprendre à l’état</span>
            <select className="champ" value={reprise} onChange={e => setReprise(e.target.value)}>
              <option value="">Choisir un état…</option>
              {ETATS_FILTRE.filter(e => e !== 'en_anomalie').map(e => (
                <option key={e} value={e}>{libelleEtat(e)}{e === parapheur.etat_avant_anomalie ? ' (état précédent)' : ''}</option>
              ))}
            </select>
          </label>
        )}

        {action.code === 'changement_service' && (
          <label className="filtre">
            <span>Motif (facultatif)</span>
            <input className="champ" maxLength={400} value={precision} onChange={e => setPrecision(e.target.value)} />
          </label>
        )}

        {erreur && <div className="message-erreur">{erreur}</div>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={onFermer} disabled={envoi}>Annuler</button>
          <button type="submit" className="btn btn-primaire" disabled={envoi || incomplet}>
            {envoi ? 'Enregistrement…' : 'Confirmer'}
          </button>
        </div>
      </form>
    </div>
  );
}
