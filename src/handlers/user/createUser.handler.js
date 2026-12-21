const bcrypt = require("bcryptjs");
const { logCreate } = require("../../utils/logger");
const prisma = require("../../utils/prisma");

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const createUserHandler = async (req, res) => {
  try {
    const {
      username,
      fullName,
      email,
      password,
      roleId,
      departmentIds,
      position,
    } = req.body || {};

    const cleanUsername = typeof username === "string" ? username.trim() : "";
    const cleanFullName = typeof fullName === "string" ? fullName.trim() : "";
    const cleanEmail = typeof email === "string" ? email.trim() : "";
    const cleanPosition =
      typeof position === "string" && position.trim() ? position.trim() : null;
    const parsedRoleId = parseInt(roleId, 10);

    if (!cleanUsername || !cleanFullName || !cleanEmail || !password || !roleId) {
      return res.status(400).json({
        status: "error",
        message: "Username, nama lengkap, email, password, dan role wajib diisi",
        data: null,
      });
    }

    if (Number.isNaN(parsedRoleId) || parsedRoleId <= 0) {
      return res.status(400).json({
        status: "error",
        message: "Role ID tidak valid",
        data: null,
      });
    }

    if (!EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({
        status: "error",
        message: "Format email tidak valid",
        data: null,
      });
    }

    if (String(password).length < 6) {
      return res.status(400).json({
        status: "error",
        message: "Password minimal 6 karakter",
        data: null,
      });
    }

    // Departemen opsional agar akun Admin / Superadmin tanpa departemen tetap bisa dibuat
    if (
      departmentIds !== undefined &&
      departmentIds !== null &&
      !Array.isArray(departmentIds)
    ) {
      return res.status(400).json({
        status: "error",
        message: "Department harus berupa array",
        data: null,
      });
    }

    const parsedDeptIds = Array.isArray(departmentIds)
      ? [...new Set(departmentIds.map((deptId) => parseInt(deptId, 10)))]
      : [];

    if (parsedDeptIds.some((num) => Number.isNaN(num) || num <= 0)) {
      return res.status(400).json({
        status: "error",
        message: "Satu atau lebih ID department tidak valid",
        data: null,
      });
    }

    // Cek bentrok dengan user aktif
    const existingActiveUser = await prisma.user.findFirst({
      where: {
        OR: [{ username: cleanUsername }, { email: cleanEmail }],
        isDeleted: false,
      },
      select: { id: true, username: true, email: true },
    });

    if (existingActiveUser) {
      const msg =
        existingActiveUser.username === cleanUsername
          ? "Username sudah digunakan"
          : existingActiveUser.email === cleanEmail
          ? "Email sudah digunakan"
          : "Username atau email sudah digunakan";
      return res.status(409).json({
        status: "error",
        message: msg,
        data: null,
      });
    }

    const role = await prisma.role.findFirst({
      where: {
        id: parsedRoleId,
        isDeleted: false,
      },
      select: { id: true },
    });

    if (!role) {
      return res.status(400).json({
        status: "error",
        message: "Role tidak ditemukan",
        data: null,
      });
    }

    if (parsedDeptIds.length > 0) {
      const departmentsCount = await prisma.department.count({
        where: {
          id: { in: parsedDeptIds },
          isDeleted: false,
        },
      });

      if (departmentsCount !== parsedDeptIds.length) {
        return res.status(400).json({
          status: "error",
          message: "Satu atau lebih department tidak ditemukan",
          data: null,
        });
      }
    }

    const hashedPassword = await bcrypt.hash(String(password), 10);

    const user = await prisma.user.create({
      data: {
        username: cleanUsername,
        fullName: cleanFullName,
        email: cleanEmail,
        password: hashedPassword,
        roleId: parsedRoleId,
        position: cleanPosition,
        tokenVersion: 0,
        ...(parsedDeptIds.length > 0
          ? {
              departments: {
                create: parsedDeptIds.map((deptId) => ({
                  department: {
                    connect: { id: deptId },
                  },
                })),
              },
            }
          : {}),
      },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        position: true,
        roleId: true,
        createdAt: true,
        updatedAt: true,
        role: {
          select: {
            id: true,
            name: true,
            description: true,
          },
        },
        departments: {
          where: { isDeleted: false },
          select: {
            department: {
              select: {
                id: true,
                name: true,
                description: true,
              },
            },
          },
        },
      },
    });

    // Audit log tidak boleh menggagalkan respons jika pencatatan log bermasalah
    try {
      if (req.user?.id) {
        await logCreate(
          "users",
          req.user.id,
          user.id,
          {
            username: cleanUsername,
            fullName: cleanFullName,
            email: cleanEmail,
            roleId: parsedRoleId,
            departmentIds: parsedDeptIds,
            position: cleanPosition,
          },
          `User baru dibuat: ${cleanFullName}`
        );
      }
    } catch (logError) {
      console.error("Create user audit log error:", logError);
    }

    return res.status(201).json({
      status: "success",
      message: "User berhasil dibuat",
      data: {
        ...user,
        isActive: true,
      },
    });
  } catch (error) {
    console.error("Create user error:", error);

    if (error?.code === "P2002") {
      const target = Array.isArray(error?.meta?.target)
        ? error.meta.target.join(", ")
        : String(error?.meta?.target || "");
      const msg = target.includes("username")
        ? "Username sudah terdaftar (termasuk arsip akun terhapus)"
        : target.includes("email")
        ? "Email sudah terdaftar (termasuk arsip akun terhapus)"
        : "Username atau email sudah terdaftar";
      return res.status(409).json({
        status: "error",
        message: msg,
        data: null,
      });
    }

    if (error?.code === "P2003") {
      return res.status(400).json({
        status: "error",
        message: "Role atau department yang dipilih tidak ditemukan",
        data: null,
      });
    }

    return res.status(500).json({
      status: "error",
      message: "Terjadi kesalahan saat membuat user",
      data: null,
    });
  }
};

module.exports = createUserHandler;