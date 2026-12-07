import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * Filtres conservés dans l'adresse de la page (un rafraîchissement les garde).
 * Renvoie [filtres, setFiltres, reinitialiser, requete] ; `requete` est la chaîne à envoyer
 * au serveur, mise à jour 300 ms après la dernière frappe.
 */
export default function useFiltresUrl(defauts) {
  const [params, setParams] = useSearchParams();
  const filtres = useMemo(() => {
    const f = {};
    for (const [cle, val] of Object.entries(defauts)) f[cle] = params.get(cle) ?? val;
    return f;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  function setFiltres(nouveaux) {
    const p = new URLSearchParams();
    for (const [cle, val] of Object.entries(nouveaux)) {
      if (val !== '' && val !== defauts[cle]) p.set(cle, val);
    }
    setParams(p, { replace: true });
  }

  const reinitialiser = () => setParams(new URLSearchParams(), { replace: true });

  const chaine = new URLSearchParams(
    Object.entries(filtres).filter(([, v]) => v !== '')
  ).toString();
  const [requete, setRequete] = useState(chaine);
  useEffect(() => {
    const t = setTimeout(() => setRequete(chaine), 300);
    return () => clearTimeout(t);
  }, [chaine]);

  return [filtres, setFiltres, reinitialiser, requete];
}
