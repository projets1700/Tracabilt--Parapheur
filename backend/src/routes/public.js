const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { obtenirParapheurPublic } = require('../controllers/parapheursController');
const { listerServices } = require('../controllers/servicesController');
const { exigerSuperviseurOuAdmin } = require('../middleware/auth');

// Visionneur public : consultation sans connexion, limitée pour éviter l'énumération des numéros.
const limiterVisionneur = rateLimit({
  skip: () => process.env.NODE_ENV === 'test',
  windowMs: 15 * 60 * 1000,
  max: 300,
  message: { message: 'Trop de recherches. Réessayez dans quelques minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
});

router.get('/public/parapheurs/:numero', limiterVisionneur, obtenirParapheurPublic);
router.get('/services', exigerSuperviseurOuAdmin, listerServices);

module.exports = router;
