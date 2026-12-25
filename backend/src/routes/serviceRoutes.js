const express = require('express');
const {
  createService,
  getServices,
  getServicesSummary,
  getServiceById,
  updateService,
  deleteService,
  checkServiceNow,
} = require('../controllers/serviceController');
const { protect } = require('../middleware/auth');

const router = express.Router();

router.use(protect);

router.get('/summary', getServicesSummary);
router.route('/').post(createService).get(getServices);
router.route('/:id').get(getServiceById).put(updateService).delete(deleteService);
router.post('/:id/check', checkServiceNow);

module.exports = router;
