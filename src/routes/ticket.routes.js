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
  destination: (_req, _file, cb) => cb(null, commentUploadDir),
  filename: (_req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
    cb(null, `${Date.now()}-${safeName}`);
  },
});

const uploadCommentFile = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
});

router.use(verifyToken);

router.get("/", ticketController.getAll);
router.post("/", ticketController.create);
router.get("/:id", ticketController.getById);
router.put("/:id", ticketController.update);
router.delete("/:id", ticketController.delete);

// Comment routes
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
router.delete("/:id/comments/:commentId", ticketController.deleteComment);

module.exports = router;
