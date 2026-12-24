const express = require("express");
const ownerController = require("../controllers/ownerController");

const router = express.Router();

router.get("/:ownerId", ownerController.getOwnerProfile);
router.put("/:ownerId", ownerController.updateOwnerProfile);
router.get("/:ownerId/properties", ownerController.getOwnerProperties);
router.get("/:ownerId/dashboard", ownerController.getOwnerDashboard);

module.exports = router;
