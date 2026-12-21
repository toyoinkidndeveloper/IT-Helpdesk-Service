const express = require("express");
const router = express.Router();
const userController = require("../controllers/user.controller");
const { verifyToken } = require("../middleware/auth");
const checkPermission = require("../middleware/checkPermission");
const {
  createUserValidator,
  updateUserValidator,
  resetPasswordValidator,
  getUserByIdValidator,
  deleteUserValidator,
} = require("../validators/user.validator");

const manageUsersMiddleware = checkPermission("MANAGE_USERS");

const allowSelfOrManageUsers = (req, res, next) => {
  const targetId = parseInt(req.params.id, 10);
  const requesterId = Number(req.user?.id);

  if (requesterId && !Number.isNaN(targetId) && requesterId === targetId) {
    return next();
  }

  return manageUsersMiddleware(req, res, next);
};

router.use(verifyToken);

router.get("/", manageUsersMiddleware, userController.getAllUsers);
router.get("/me", userController.getOwnProfile);
router.get(
  "/department/:departmentId",
  manageUsersMiddleware,
  userController.getByDepartment
);
router.get(
  "/:id",
  allowSelfOrManageUsers,
  getUserByIdValidator,
  userController.getById
);
router.post(
  "/add",
  manageUsersMiddleware,
  createUserValidator,
  userController.create
);
router.put(
  "/:id",
  allowSelfOrManageUsers,
  updateUserValidator,
  userController.update
);
router.put(
  "/:id/reset-password",
  manageUsersMiddleware,
  resetPasswordValidator,
  userController.resetPassword
);
router.delete(
  "/:id",
  manageUsersMiddleware,
  deleteUserValidator,
  userController.delete
);

module.exports = router;