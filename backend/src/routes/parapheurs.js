const router = require('express').Router();
const ctrl = require('../controllers/parapheursController');
const { exigerSuperviseurOuAdmin } = require('../middleware/auth');

// Les routes fixes sont déclarées avant /:numero.
router.get('/',                  exigerSuperviseurOuAdmin, ctrl.listerParapheurs);
router.get('/direction',         exigerSuperviseurOuAdmin, ctrl.obtenirDirection);
router.get('/evenements',        exigerSuperviseurOuAdmin, ctrl.listerEvenements);
router.get('/:numero',           exigerSuperviseurOuAdmin, ctrl.obtenirParapheur);
router.post('/:numero/actions',  exigerSuperviseurOuAdmin, ctrl.agirSurParapheur);

module.exports = router;
