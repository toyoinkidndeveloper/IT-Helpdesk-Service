const prisma = require("../utils/prisma");
const { logUpdate, logDelete } = require("../utils/logger");
const {
  getUserByIdHandler,
  createUserHandler,
  resetPasswordHandler,
  getProfileHandler,
  getUsersByDepartmentHandler,
} = require("../handlers");

function getBcrypt() {
  try {
    return require("bcryptjs");
  } catch {
    try {
      return require("bcrypt");
    } catch {
      return null;
    }
  }
}

function isStaffRole(user) {
  const rawRole =
    typeof user?.role === "object" ? user?.role?.name : user?.role || "";
  const norm = String(rawRole).toLowerCase().replace(/[\s_-]/g, "");

  if (
    [
      "admin",
      "systemadmin",
      "administrator",
      "itadmin",
      "superadmin",
      "superadministrator",
    ].includes(norm)
  ) {
    return true;
  }

  const perms = Array.isArray(user?.role?.permissions)
    ? user.role.permissions
    : [];

  return perms.some(
    (rp) =>
      !rp?.permission?.isDeleted &&
      String(rp?.permission?.name || "").toUpperCase() === "MANAGE_USERS"
  );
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
    isActive: !user.isDeleted,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

async function getAllUsers(req, res) {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const search = String(req.query.search || "").trim();
    const skip = (page - 1) * limit;

    const where = {
      isDeleted: false,
      ...(search
        ? {
            OR: [
              { fullName: { contains: search } },
              { username: { contains: search } },
              { email: { contains: search } },
              { position: { contains: search } },
              { role: { name: { contains: search } } },
            ],
          }
        : {}),
    };

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          role: true,
          departments: {
            where: { isDeleted: false },
            include: { department: true },
          },
        },
      }),
      prisma.user.count({ where }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.json({
      status: "success",
      message: "Berhasil mengambil data pengguna",
      data: {
        users: users.map(formatUserResponse),
        pagination: {
          page,
          limit,
          total,
          totalPages,
        },
      },
    });
  } catch (error) {
    console.error("getAllUsers error:", error);
    return res.status(500).json({
      status: "error",
      message: "Gagal mengambil data pengguna",
      error: error.message,
    });
  }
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
      return res.status(404).json({ status: "error", message: "User not found" });
    }

    return res.json(formatUserResponse(user));
  } catch (error) {
    return getProfileHandler(req, res);
  }
}

async function getById(req, res) {
  try {
    const targetId = Number(req.params.id);
    const requesterId = Number(req.user?.id);
    const isSelf = Boolean(targetId && requesterId && targetId === requesterId);
    const staff = isStaffRole(req.user);

    if (!isSelf && !staff) {
      return res.status(403).json({
        status: "error",
        message: "Tidak memiliki izin untuk melihat data pengguna ini",
      });
    }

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
      return res.status(404).json({ status: "error", message: "User not found" });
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
      return res.status(403).json({
        status: "error",
        message: "Tidak memiliki izin untuk memperbarui pengguna ini",
      });
    }

    const existing = await prisma.user.findUnique({
      where: { id: targetId },
      include: {
        departments: {
          where: { isDeleted: false },
          select: { departmentId: true },
        },
      },
    });

    if (!existing || existing.isDeleted) {
      return res.status(404).json({
        status: "error",
        message: "User tidak ditemukan",
      });
    }

    const {
      fullName,
      name,
      username,
      email,
      password,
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

    // Jika nanti akun USER biasa ingin dilarang mengubah username sendiri,
    // ganti kondisi `(staff || isSelf)` menjadi `staff`.
    if ((staff || isSelf) && username !== undefined && String(username).trim()) {
      updateData.username = String(username).trim();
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

    // Field administratif tetap khusus Staff / Admin
    if (staff) {
      if (roleId !== undefined && roleId !== null && roleId !== "") {
        const parsedRoleId = Number(roleId);
        if (!Number.isNaN(parsedRoleId) && parsedRoleId > 0) {
          updateData.roleId = parsedRoleId;
        }
      }
      if (position !== undefined) {
        const cleanPos = typeof position === "string" ? position.trim() : "";
        updateData.position = cleanPos || null;
      }
    }

    const isPasswordChanged =
      typeof password === "string" && password.trim().length > 0;
    if (isPasswordChanged) {
      const bcrypt = getBcrypt();
      if (!bcrypt) {
        return res.status(500).json({
          status: "error",
          message: "Modul enkripsi password (bcrypt/bcryptjs) belum terpasang",
        });
      }
      updateData.password = await bcrypt.hash(password, 10);
      if (!isSelf) {
        updateData.tokenVersion = { increment: 1 };
      }
    }

    let resolvedDeptIds = null;
    if (Array.isArray(departmentIds)) {
      resolvedDeptIds = [
        ...new Set(
          departmentIds.map(Number).filter((n) => !Number.isNaN(n) && n > 0)
        ),
      ];
    } else if (typeof department === "string" && department.trim()) {
      const foundDept = await prisma.department.findFirst({
        where: { name: department.trim(), isDeleted: false },
        select: { id: true },
      });
      if (foundDept) {
        resolvedDeptIds = [foundDept.id];
      }
    }

    const updatedUser = await prisma.$transaction(async (tx) => {
      if (Object.keys(updateData).length > 0) {
        await tx.user.update({
          where: { id: targetId },
          data: updateData,
        });
      }

      if (resolvedDeptIds !== null) {
        if (resolvedDeptIds.length === 0) {
          await tx.user_department.updateMany({
            where: { userId: targetId, isDeleted: false },
            data: { isDeleted: true, deletedAt: new Date() },
          });
        } else {
          await tx.user_department.updateMany({
            where: {
              userId: targetId,
              departmentId: { notIn: resolvedDeptIds },
              isDeleted: false,
            },
            data: { isDeleted: true, deletedAt: new Date() },
          });

          for (const deptId of resolvedDeptIds) {
            await tx.user_department.upsert({
              where: {
                userId_departmentId: {
                  userId: targetId,
                  departmentId: deptId,
                },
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
      }

      return tx.user.findUnique({
        where: { id: targetId },
        include: {
          role: true,
          departments: {
            where: { isDeleted: false },
            include: { department: true },
          },
        },
      });
    });

    const oldDepartmentIds = Array.isArray(existing.departments)
      ? existing.departments.map((d) => d.departmentId)
      : [];
    const newDepartmentIds = Array.isArray(updatedUser?.departments)
      ? updatedUser.departments
          .map((ud) => ud.departmentId ?? ud.department?.id)
          .filter(Boolean)
      : [];

    try {
      if (req.user?.id) {
        await logUpdate(
          "users",
          req.user.id,
          targetId,
          {
            fullName: existing.fullName,
            username: existing.username,
            email: existing.email,
            position: existing.position,
            roleId: existing.roleId,
            departmentIds: oldDepartmentIds,
            ...(isPasswordChanged ? { password: "****" } : {}),
          },
          {
            fullName: updatedUser.fullName,
            username: updatedUser.username,
            email: updatedUser.email,
            position: updatedUser.position,
            roleId: updatedUser.roleId,
            departmentIds: newDepartmentIds,
            ...(isPasswordChanged ? { password: "*****" } : {}),
          },
          `User diupdate: ${updatedUser.fullName}`
        );
      }
    } catch (logError) {
      console.error("Update user audit log error:", logError);
    }

    return res.json({
      status: "success",
      message: "Data pengguna berhasil diperbarui",
      data: formatUserResponse(updatedUser),
    });
  } catch (error) {
    console.error("update user error:", error);

    if (error?.code === "P2002") {
      const target = Array.isArray(error?.meta?.target)
        ? error.meta.target.join(", ")
        : String(error?.meta?.target || "");
      const message = target.includes("username")
        ? "Username sudah digunakan"
        : target.includes("email")
        ? "Email sudah digunakan"
        : "Email atau username sudah digunakan";
      return res.status(409).json({ status: "error", message });
    }

    if (error?.code === "P2003") {
      return res.status(400).json({
        status: "error",
        message: "Role atau departemen yang dipilih tidak ditemukan",
      });
    }

    if (error?.code === "P2025") {
      return res.status(404).json({
        status: "error",
        message: "User tidak ditemukan",
      });
    }

    return res.status(500).json({
      status: "error",
      message: "Gagal memperbarui data pengguna",
      error: error.message,
    });
  }
}

async function deleteUser(req, res) {
  try {
    const targetId = Number(req.params.id);
    const requesterId = Number(req.user?.id);

    if (!targetId || Number.isNaN(targetId)) {
      return res.status(400).json({
        status: "error",
        message: "ID user tidak valid",
      });
    }

    if (requesterId && targetId === requesterId) {
      return res.status(400).json({
        status: "error",
        message: "Tidak bisa menghapus user sendiri",
      });
    }

    const existing = await prisma.user.findUnique({
      where: { id: targetId },
    });

    if (!existing || existing.isDeleted) {
      return res.status(404).json({
        status: "error",
        message: "User tidak ditemukan",
      });
    }

    const suffix = `_del_${targetId}_${Date.now()}`;
    const baseUsername = String(existing.username || "user");
    const nextUsername = baseUsername.slice(0, 191 - suffix.length) + suffix;
    const nextEmail = existing.email
      ? String(existing.email).slice(0, 191 - suffix.length) + suffix
      : null;

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: targetId },
        data: {
          isDeleted: true,
          username: nextUsername,
          email: nextEmail,
          tokenVersion: { increment: 1 },
        },
      });

      await tx.user_department.updateMany({
        where: { userId: targetId, isDeleted: false },
        data: { isDeleted: true, deletedAt: new Date() },
      });

      await tx.user_token.deleteMany({
        where: { userId: targetId },
      });
    });

    try {
      if (req.user?.id) {
        await logDelete(
          "users",
          req.user.id,
          targetId,
          {
            fullName: existing.fullName,
            username: existing.username,
            email: existing.email,
          },
          `User dihapus: ${existing.fullName}`
        );
      }
    } catch (logError) {
      console.error("Delete user audit log error:", logError);
    }

    return res.json({
      status: "success",
      message: "Pengguna berhasil dihapus",
      data: { id: targetId },
    });
  } catch (error) {
    console.error("deleteUser error:", error);
    return res.status(500).json({
      status: "error",
      message: "Terjadi kesalahan saat menghapus user",
      error: error.message,
    });
  }
}

const userController = {
  getAllUsers,
  getById,
  getByDepartment: getUsersByDepartmentHandler,
  create: createUserHandler,
  createUser: createUserHandler,
  update,
  delete: deleteUser,
  deleteUser,
  resetPassword: resetPasswordHandler,
  getOwnProfile,
};

module.exports = userController;