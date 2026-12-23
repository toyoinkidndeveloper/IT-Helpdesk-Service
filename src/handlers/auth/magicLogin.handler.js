const crypto = require("crypto");
const prisma = require("../../utils/prisma");
const { generateTokens } = require("../../utils/jwt");

const magicLoginHandler = async (req, res) => {
  try {
    const rawToken =
      typeof req.body?.token === "string" ? req.body.token.trim() : "";

    if (!rawToken) {
      return res.status(400).json({
        status: "error",
        message: "Token tautan tidak ditemukan",
        data: null,
      });
    }

    const tokenHash = crypto
      .createHash("sha256")
      .update(rawToken)
      .digest("hex");

    const record = await prisma.email_action_token.findUnique({
      where: { tokenHash },
      include: {
        user: {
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
        },
      },
    });

    if (
      !record ||
      record.purpose !== "TICKET_HANDLE" ||
      record.usedAt !== null ||
      record.expiresAt <= new Date()
    ) {
      return res.status(401).json({
        status: "error",
        message: "Tautan tiket sudah tidak valid, terpakai, atau kedaluwarsa",
        data: null,
      });
    }

    const user = record.user;
    if (
      !user ||
      user.isDeleted ||
      (user.tokenVersion ?? 0) !== record.tokenVersion
    ) {
      return res.status(401).json({
        status: "error",
        message: "Tautan sudah tidak berlaku untuk akun ini",
        data: null,
      });
    }

    // Tandai token terpakai secara atomik (cegah dipakai 2x saat klik ganda)
    const consumed = await prisma.email_action_token.updateMany({
      where: {
        id: record.id,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: {
        usedAt: new Date(),
      },
    });

    if (consumed.count !== 1) {
      return res.status(401).json({
        status: "error",
        message: "Tautan tiket sudah digunakan",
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
      message: "Login otomatis berhasil",
      data: {
        ticketId: record.ticketId,
        redirectTo: `/tickets/detail/${record.ticketId}`,
        user: {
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
      },
    });
  } catch (error) {
    console.error("Magic login error:", error);
    return res.status(500).json({
      status: "error",
      message: "Terjadi kesalahan saat memverifikasi tautan tiket",
      data: null,
    });
  }
};

module.exports = magicLoginHandler;