const express = require("express");
const path = require("path");
const fs = require("fs");
const multer = require("multer");
const router = express.Router();
const ticketController = require("../controllers/ticket.controller");
const { verifyToken } = require("../middleware/auth");

const commentUploadDir = path.join(__dirname, "../../uploads/comments");
if (!fs.existsSync(commentUploadDir)) {
  fs.mkdirSync(commentUploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, commentUploadDir),
  filename: (req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
    cb(null, `${Date.now()}-${safeName}`);
  },
});

const uploadCommentFile = multer({
  storage,
  limits: {
    fileSize: Infinity, // Tidak ada batas ukuran file
  },
});

router.use(verifyToken);

router.get("/", ticketController.getAll);
router.post("/", ticketController.create);
router.get("/:id", ticketController.getById);
router.put("/:id", ticketController.update);
router.patch("/:id", ticketController.update);
router.post("/:id/take", ticketController.takeTicket);
router.delete("/:id", ticketController.delete);

// Comment & Media routes
router.post(
  "/:id/comments",
  (req, res, next) => {
    if (!fs.existsSync(commentUploadDir)) {
      fs.mkdirSync(commentUploadDir, { recursive: true });
    }
    uploadCommentFile.single("file")(req, res, (err) => {
      if (err) {
        console.error("Comment file upload error:", err);
        return res.status(400).json({
          message: err.message || "File upload failed",
          code: err.code,
        });
      }
      next();
    });
  },
  ticketController.addComment
);

router.put("/:id/comments/:commentId", ticketController.editComment);
router.patch("/:id/comments/:commentId", ticketController.editComment);
router.delete("/:id/comments/:commentId", ticketController.deleteComment);
router.post(
  "/:id/comments/:commentId/reactions",
  ticketController.toggleReaction
);

module.exports = router;