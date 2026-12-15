const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const {
  getAllUsersHandler,
  getUserByIdHandler,
  createUserHandler,
  updateUserHandler,
  deleteUserHandler,
  resetPasswordHandler,
  getProfileHandler,
  getUsersByDepartmentHandler,
} = require("../handlers");

function isStaffRole(user) {
  const rawRole =
    typeof user?.role === "object" ? user?.role?.name : user?.role || "";
  const norm = String(rawRole).toLowerCase().replace(/[\s_-]/g, "");
  return [
    "admin",
    "systemadmin",
    "administrator",
    "itadmin",
    "superadmin",
    "superadministrator",
  ].includes(norm);
}

function formatUserResponse(user) {
  if (!user) return null;
  const activeDepartments = Array.isArray(user.departments)
    ? user.departments
        .filter((ud) => !ud.isDeleted && ud.department)
        .map((ud) => ud.department)
    : [];

  return {
    id: user.id,
    fullName: user.fullName,
    name: user.fullName,
    username: user.username,
    email: user.email,
    avatar: user.avatar || null,
    photoUrl: user.avatar || null,
    roleId: user.roleId,
    role: user.role || null,
    position: user.position || null,
    department: activeDepartments[0] || null,
    departments: activeDepartments,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

async function getOwnProfile(req, res) {
  try {
    const userId = Number(req.user?.id);
    if (!userId) {
      return getProfileHandler(req, res);
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        role: true,
        departments: {
          where: { isDeleted: false },
          include: { department: true },
        },
      },
    });

    if (!user || user.isDeleted) {
      return res.status(404).json({ message: "User not found" });
    }

    return res.json(formatUserResponse(user));
  } catch (error) {
    return getProfileHandler(req, res);
  }
}

async function getById(req, res) {
  try {
    const targetId = Number(req.params.id);
    if (!targetId) {
      return getUserByIdHandler(req, res);
    }

    const user = await prisma.user.findUnique({
      where: { id: targetId },
      include: {
        role: true,
        departments: {
          where: { isDeleted: false },
          include: { department: true },
        },
      },
    });

    if (!user || user.isDeleted) {
      return res.status(404).json({ message: "User not found" });
    }

    return res.json(formatUserResponse(user));
  } catch (error) {
    return getUserByIdHandler(req, res);
  }
}

async function update(req, res) {
  try {
    const targetId = Number(req.params.id);
    const requesterId = Number(req.user?.id);
    const isSelf = Boolean(targetId && requesterId && targetId === requesterId);
    const staff = isStaffRole(req.user);

    if (!isSelf && !staff) {
      return res
        .status(403)
        .json({ message: "Not authorized to update this user profile" });
    }

    const existing = await prisma.user.findUnique({
      where: { id: targetId },
    });
    if (!existing || existing.isDeleted) {
      return res.status(404).json({ message: "User not found" });
    }

    const {
      fullName,
      name,
      username,
      email,
      avatar,
      photoUrl,
      roleId,
      position,
      departmentIds,
      department,
    } = req.body || {};

    const updateData = {};

    const nextFullName = fullName !== undefined ? fullName : name;
    if (nextFullName !== undefined && String(nextFullName).trim()) {
      updateData.fullName = String(nextFullName).trim();
    }

    if (email !== undefined) {
      const cleanEmail = String(email || "").trim();
      updateData.email = cleanEmail || null;
    }

    if (avatar !== undefined) {
      updateData.avatar = avatar || null;
    } else if (photoUrl !== undefined) {
      updateData.avatar = photoUrl || null;
    }

    // Field administratif khusus Staff / Admin
    if (staff) {
      if (username !== undefined && String(username).trim()) {
        updateData.username = String(username).trim();
      }
      if (roleId !== undefined && roleId !== null) {
        updateData.roleId = Number(roleId);
      }
      if (position !== undefined) {
        updateData.position = position || null;
      }
    }

    await prisma.user.update({
      where: { id: targetId },
      data: updateData,
    });

    // Sinkronisasi departemen jika dikirim dari form profil / manajemen user
    let resolvedDeptIds = Array.isArray(departmentIds)
      ? departmentIds.map(Number).filter(Boolean)
      : null;

    if (!resolvedDeptIds && typeof department === "string" && department.trim()) {
      const foundDept = await prisma.department.findFirst({
        where: { name: department.trim(), isDeleted: false },
        select: { id: true },
      });
      if (foundDept) {
        resolvedDeptIds = [foundDept.id];
      }
    }

    if (resolvedDeptIds && resolvedDeptIds.length > 0) {
      await prisma.user_department.updateMany({
        where: {
          userId: targetId,
          departmentId: { notIn: resolvedDeptIds },
        },
        data: { isDeleted: true, deletedAt: new Date() },
      });

      for (const deptId of resolvedDeptIds) {
        await prisma.user_department.upsert({
          where: {
            userId_departmentId: { userId: targetId, departmentId: deptId },
          },
          update: { isDeleted: false, deletedAt: null },
          create: {
            userId: targetId,
            departmentId: deptId,
            isDeleted: false,
          },
        });
      }
    }

    const updatedUser = await prisma.user.findUnique({
      where: { id: targetId },
      include: {
        role: true,
        departments: {
          where: { isDeleted: false },
          include: { department: true },
        },
      },
    });

    return res.json(formatUserResponse(updatedUser));
  } catch (error) {
    if (error?.code === "P2002") {
      return res
        .status(409)
        .json({ message: "Email or username is already in use" });
    }
    return res
      .status(500)
      .json({ message: "Error updating user profile", error: error.message });
  }
}

const userController = {
  getAllUsers: getAllUsersHandler,
  getById,
  getByDepartment: getUsersByDepartmentHandler,
  create: createUserHandler,
  createUser: createUserHandler,
  update,
  delete: deleteUserHandler,
  deleteUser: deleteUserHandler,
  resetPassword: resetPasswordHandler,
  getOwnProfile,
};

module.exports = userController;