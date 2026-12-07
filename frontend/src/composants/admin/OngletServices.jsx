import { useState } from 'react';

/** Onglet « Services » de l'administration : créer, renommer, marquer le service de signature, supprimer. */
export default function OngletServices({ services, clientAdmin, onChange, onSucces, onErreur }) {
  const [edition, setEdition] = useState(null); // null, { id: null } (création) ou un service
  const [form, setForm] = useState({ nom: '', est_signature: false });
  const [soumission, setSoumission] = useState(false);
  const signatureActuelle = services.find(s => s.est_signature);

  function ouvrir(service) {
    onErreur('');
    setEdition(service || { id: null });
    setForm({ nom: service?.nom || '', est_signature: !!service?.est_signature });
  }

  async function enregistrer(e) {
    e.preventDefault();
    if (form.est_signature && signatureActuelle && signatureActuelle.id !== edition.id
      && !confirm(`« ${signatureActuelle.nom} » ne sera plus le service de signature. Continuer ?`)) return;
    setSoumission(true);
    onErreur('');
    try {
      if (edition.id == null) await clientAdmin().post('/admin/services', form);
      else await clientAdmin().put(`/admin/services/${edition.id}`, form);
      onSucces(edition.id == null ? `Service « ${form.nom.trim()} » créé.` : 'Service modifié.');
      setEdition(null);
      onChange();
    } catch (err) {
      onErreur(err.response?.data?.message || 'Erreur lors de l’enregistrement du service.');
    } finally {
      setSoumission(false);
    }
  }

  async function supprimer(s) {
    const msg = s.nb_superviseurs > 0
      ? `Supprimer le service « ${s.nom} » ? ${s.nb_superviseurs} superviseur(s) n’auront plus de service.`
      : `Supprimer le service « ${s.nom} » ?`;
    if (!confirm(msg)) return;
    onErreur('');
    try {
      await clientAdmin().delete(`/admin/services/${s.id}`);
      onSucces('Service supprimé.');
      onChange();
    } catch (err) {
      onErreur(err.response?.data?.message || 'Erreur lors de la suppression.');
    }
  }

  const th = { padding: '10px 16px', textAlign: 'left', fontWeight: 600, color: 'var(--texte2)', fontSize: 12 };
  const td = { padding: '12px 16px' };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <p style={{ color: 'var(--texte2)', fontSize: 13 }}>{services.length} service(s)</p>
        {!edition && <button className="btn btn-primaire" onClick={() => ouvrir(null)}>+ Nouveau service</button>}
      </div>

      {edition && (
        <div className="carte">
          <h3 style={{ fontWeight: 600, marginBottom: 16 }}>{edition.id == null ? 'Nouveau service' : `Modifier « ${edition.nom} »`}</h3>
          <form onSubmit={enregistrer} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label className="label-champ">Nom du service *</label>
              <input className="champ" value={form.nom} minLength={2} maxLength={100} required autoFocus
                onChange={e => setForm(f => ({ ...f, nom: e.target.value }))} placeholder="Ex. : Finances" />
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={form.est_signature}
                onChange={e => setForm(f => ({ ...f, est_signature: e.target.checked }))} />
              Service de signature (Président)
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn" onClick={() => setEdition(null)}>Annuler</button>
              <button type="submit" className="btn btn-primaire" disabled={soumission}>
                {soumission ? 'Enregistrement…' : 'Enregistrer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {services.length === 0 ? (
        <div className="carte" style={{ textAlign: 'center', padding: 40, color: 'var(--texte3)' }}>
          Aucun service. Créez les services de la collectivité, puis rattachez-y les superviseurs.
        </div>
      ) : (
        <div className="carte" style={{ padding: 0, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: 'var(--fond2)', borderBottom: '1px solid var(--bordure)' }}>
                {['Nom', 'Service de signature', 'Superviseurs', 'Parapheurs détenus', ''].map(h => <th key={h} style={th}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {services.map((s, i) => (
                <tr key={s.id} style={{ borderBottom: i < services.length - 1 ? '1px solid var(--bordure)' : 'none' }}>
                  <td style={{ ...td, fontWeight: 600 }}>{s.nom}</td>
                  <td style={td}>{s.est_signature ? <span className="badge badge-vert">Oui</span> : <span style={{ color: 'var(--texte3)' }}>Non</span>}</td>
                  <td style={{ ...td, color: 'var(--texte2)' }}>{s.nb_superviseurs}</td>
                  <td style={{ ...td, color: 'var(--texte2)' }}>{s.nb_parapheurs}</td>
                  <td style={td}>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn" style={{ padding: '5px 12px', fontSize: 12 }} onClick={() => ouvrir(s)}>Modifier</button>
                      <button className="btn btn-danger" style={{ padding: '5px 12px', fontSize: 12 }} onClick={() => supprimer(s)}>Supprimer</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
