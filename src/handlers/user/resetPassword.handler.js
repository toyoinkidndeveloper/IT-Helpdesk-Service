const bcrypt = require("bcryptjs");
const prisma = require("../../utils/prisma");
const { logUpdate } = require("../../utils/logger");

const resetPasswordHandler = async (req, res) => {
  try {
    const parsedId = parseInt(req.params.id, 10);
    const { newPassword } = req.body || {};

    if (Number.isNaN(parsedId) || parsedId <= 0) {
      return res.status(400).json({
        status: "error",
        message: "ID user tidak valid",
        data: null,
      });
    }

    if (!newPassword) {
      return res.status(400).json({
        status: "error",
        message: "Password baru wajib diisi",
        data: null,
      });
    }

    if (String(newPassword).length < 6) {
      return res.status(400).json({
        status: "error",
        message: "Password baru minimal 6 karakter",
        data: null,
      });
    }

    const user = await prisma.user.findUnique({
      where: { id: parsedId },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        isDeleted: true,
      },
    });

    if (!user || user.isDeleted) {
      return res.status(404).json({
        status: "error",
        message: "User tidak ditemukan",
        data: null,
      });
    }

    const hashedPassword = await bcrypt.hash(String(newPassword), 10);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: parsedId },
        data: {
          password: hashedPassword,
          tokenVersion: { increment: 1 },
        },
      });

      await tx.user_token.deleteMany({
        where: { userId: parsedId },
      });
    });

    try {
      if (req.user?.id) {
        await logUpdate(
          "users",
          req.user.id,
          parsedId,
          { password: "****" },
          { password: "*****" },
          `Password user direset: ${user.fullName}`
        );
      }
    } catch (logError) {
      console.error("Reset password audit log error:", logError);
    }

    return res.json({
      status: "success",
      message: "Password user berhasil direset. User harus login ulang.",
      data: null,
    });
  } catch (error) {
    console.error("Reset password error:", error);
    return res.status(500).json({
      status: "error",
      message: "Gagal mereset password user",
      data: null,
    });
  }
};

module.exports = resetPasswordHandler;