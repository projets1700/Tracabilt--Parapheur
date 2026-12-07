import axios from 'axios';

/** Client de l'espace Superviseur : envoie le jeton et renvoie vers la connexion s'il a expiré. */
const clientSuperviseur = axios.create({ baseURL: '/api', timeout: 15000 });

clientSuperviseur.interceptors.request.use(config => {
  const token = localStorage.getItem('superviseur_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

clientSuperviseur.interceptors.response.use(
  reponse => reponse,
  erreur => {
    if (erreur.response?.status === 401) {
      localStorage.removeItem('superviseur_token');
      localStorage.removeItem('superviseur_user');
      window.location.assign('/connexion');
    }
    return Promise.reject(erreur);
  }
);

export function superviseurConnecte() {
  return JSON.parse(localStorage.getItem('superviseur_user') || 'null');
}

export function deconnecterSuperviseur() {
  localStorage.removeItem('superviseur_token');
  localStorage.removeItem('superviseur_user');
}

export default clientSuperviseur;
