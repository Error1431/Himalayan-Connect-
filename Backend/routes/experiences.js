const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const upload = require('../middleware/upload');
const {
  getExperiences,
  getExperienceById,
  getMyExperiences,
  createExperience,
  updateExperience,
  deleteExperience,
  requestBooking,
  getReceivedInquiries,
  getMyInquiries,
  updateInquiryStatus
} = require('../controllers/experienceController');

const router = express.Router();

router.get('/mine', protect, getMyExperiences);
router.get('/inquiries/received', protect, getReceivedInquiries);
router.get('/inquiries/mine', protect, getMyInquiries);
router.patch('/:id/inquiries/:inquiryId', protect, updateInquiryStatus);
router.get('/', getExperiences);
router.get('/:id', getExperienceById);
router.post('/', protect, authorize('tourism_guide'), upload.imagesOnly.array('images', 6), createExperience);
router.post('/:id/inquire', protect, requestBooking);
router.put('/:id', protect, updateExperience);
router.delete('/:id', protect, deleteExperience);

module.exports = router;
