import { ETATS_FILTRE, libelleEtat } from '../etats';

/** Filtres communs à la liste et à l'historique global : service, objet, état, tri (et période en option). */
export default function FiltresParapheurs({ filtres, services, onChange, onReinitialiser, avecPeriode = false }) {
  const maj = (cle, valeur) => onChange({ ...filtres, [cle]: valeur });
  const style = { background: '#F4F7FA', width: 'auto', minWidth: 150 };

  return (
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
      <label className="filtre">
        <span>Service</span>
        <select className="champ" style={style} value={filtres.service} onChange={e => maj('service', e.target.value)}>
          <option value="">Tous les services</option>
          {services.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}
          <option value="aucun">Sans service</option>
        </select>
      </label>
      <label className="filtre">
        <span>Objet</span>
        <input className="champ" style={style} placeholder="Rechercher dans l’objet…"
          value={filtres.objet} onChange={e => maj('objet', e.target.value)} />
      </label>
      <label className="filtre">
        <span>État</span>
        <select className="champ" style={style} value={filtres.etat} onChange={e => maj('etat', e.target.value)}>
          <option value="">Tous les états</option>
          {ETATS_FILTRE.map(e => <option key={e} value={e}>{libelleEtat(e)}</option>)}
        </select>
      </label>
      {avecPeriode && (
        <>
          <label className="filtre">
            <span>Du</span>
            <input type="date" className="champ" style={style} value={filtres.du} onChange={e => maj('du', e.target.value)} />
          </label>
          <label className="filtre">
            <span>Au</span>
            <input type="date" className="champ" style={style} value={filtres.au} onChange={e => maj('au', e.target.value)} />
          </label>
        </>
      )}
      <label className="filtre">
        <span>Date</span>
        <select className="champ" style={style} value={filtres.tri} onChange={e => maj('tri', e.target.value)}>
          <option value="desc">Plus récent d’abord</option>
          <option value="asc">Plus ancien d’abord</option>
        </select>
      </label>
      <button type="button" className="btn" onClick={onReinitialiser} style={{ padding: '9px 14px', fontSize: 12 }}>
        Réinitialiser
      </button>
    </div>
  );
}
