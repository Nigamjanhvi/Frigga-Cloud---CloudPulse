const express = require('express');
const { getIncidents, resolveIncident } = require('../controllers/incidentController');
const { protect } = require('../middleware/auth');

const router = express.Router();

router.use(protect);

router.get('/', getIncidents);
router.patch('/:id/resolve', resolveIncident);

module.exports = router;
