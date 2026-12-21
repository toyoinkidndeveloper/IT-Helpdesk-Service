const bcrypt = require("bcryptjs");
const prisma = require("../../utils/prisma");
const { generateTokens } = require("../../utils/jwt");

const loginHandler = async (req, res) => {
  try {
    const { username, password } = req.body || {};
    const cleanUsername = typeof username === "string" ? username.trim() : "";

    if (!cleanUsername || !password) {
      return res.status(400).json({
        status: "error",
        message: "Username dan password harus diisi",
        data: null,
      });
    }

    const user = await prisma.user.findFirst({
      where: {
        username: cleanUsername,
        isDeleted: false,
      },
      include: {
        role: {
          include: {
            permissions: {
              include: {
                permission: true,
              },
            },
          },
        },
        departments: {
          where: { isDeleted: false },
          include: {
            department: true,
          },
        },
      },
    });

    if (!user) {
      return res.status(401).json({
        status: "error",
        message: "Username tidak ditemukan",
        data: null,
      });
    }

    if (user.isDeleted) {
      return res.status(401).json({
        status: "error",
        message: "Akun tidak aktif",
        data: null,
      });
    }

    const isValidPassword = await bcrypt.compare(String(password), user.password);
    if (!isValidPassword) {
      return res.status(401).json({
        status: "error",
        message: "Password salah",
        data: null,
      });
    }

    const { accessToken, refreshToken } = generateTokens(user);
    const activeDepartments = Array.isArray(user.departments)
      ? user.departments.filter(
          (ud) => !ud.isDeleted && ud.department && !ud.department.isDeleted
        )
      : [];
    const permissions = Array.isArray(user.role?.permissions)
      ? user.role.permissions
          .filter((rp) => rp?.permission && !rp.permission.isDeleted)
          .map((rp) => rp.permission.name)
      : [];

    return res.json({
      status: "success",
      message: "Login berhasil",
      data: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        email: user.email,
        role: user.role
          ? {
              id: user.role.id,
              name: user.role.name,
            }
          : null,
        permissions,
        departments: activeDepartments.map((ud) => ud.department.name),
        departmentIds: activeDepartments.map((ud) => ud.departmentId),
        accessToken,
        refreshToken,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({
      status: "error",
      message: "Terjadi kesalahan pada server",
      data: null,
    });
  }
};

module.exports = loginHandler;