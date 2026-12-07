import { Link, NavLink, useNavigate } from 'react-router-dom';
import { deconnecterSuperviseur, superviseurConnecte } from '../api/superviseur';

const lien = ({ isActive }) => ({
  fontSize: 12, fontWeight: 600, textDecoration: 'none', padding: '6px 10px', borderRadius: 6,
  color: 'var(--vert-fonce)', background: isActive ? 'rgba(255,255,255,0.6)' : 'transparent',
});

export default function EnTeteSuperviseur() {
  const navigate = useNavigate();
  const superviseur = superviseurConnecte();

  function deconnecter() {
    deconnecterSuperviseur();
    navigate('/', { replace: true });
  }

  return (
    <header style={{
      background: 'var(--vert-bandeau)', borderBottom: '1px solid var(--bordure)', padding: '2px 24px',
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap',
    }}>
      <Link to="/"><img src="/Logo_Parapheur.png" alt="CoeurTrace" style={{ width: 150, height: 'auto', objectFit: 'contain' }} /></Link>
      <nav style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
        <NavLink to="/parapheurs" end style={lien}>Parapheurs</NavLink>
        <NavLink to="/historique" style={lien}>Historique global</NavLink>
        <NavLink to="/documents" style={lien}>Documents &amp; QR codes</NavLink>
      </nav>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ fontSize: 13, color: 'var(--texte2)', fontWeight: 500 }}>
          {superviseur?.nom || superviseur?.identifiant || 'Superviseur'}
          {' · '}
          {superviseur?.service_nom || 'aucun service'}
        </span>
        <button className="btn btn-primaire" onClick={deconnecter} style={{ padding: '6px 14px', fontSize: 12 }}>
          Déconnexion
        </button>
      </div>
    </header>
  );
}
