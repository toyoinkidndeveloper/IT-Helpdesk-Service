const express = require("express");
const router = express.Router();
const notificationController = require("../controllers/notification.controller");
const { verifyToken } = require("../middleware/auth");

router.use(verifyToken);

router.get("/", notificationController.getAll);
router.post("/ticket-activity", notificationController.createTicketActivity);
router.put("/read-all", notificationController.markAllAsRead);
router.put("/:id/read", notificationController.markAsRead);

module.exports = router;