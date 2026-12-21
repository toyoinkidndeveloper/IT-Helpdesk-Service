const jwt = require("jsonwebtoken");
const prisma = require("../utils/prisma");

const verifyToken = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader) {
      return res.status(401).json({
        status: "error",
        message: "Unauthorized Token tidak ditemukan",
      });
    }

    if (!authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        status: "error",
        message: "Unauthorized Format token tidak valid",
      });
    }

    const token = authHeader.split(" ")[1];
    if (!token) {
      return res.status(401).json({
        status: "error",
        message: "Unauthorized Token tidak ditemukan",
      });
    }

    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      if (!decoded?.id) {
        return res.status(401).json({
          status: "error",
          message: "Unauthorized Token tidak valid",
        });
      }

      // Fetch user with role and permissions to avoid N+1 queries later
      const user = await prisma.user.findUnique({
        where: { id: decoded.id },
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
          },
        },
      });

      if (!user || user.isDeleted) {
        return res.status(401).json({
          status: "error",
          message: "Unauthorized User tidak ditemukan atau sudah tidak aktif",
        });
      }

      // Cek apakah token version masih sama
      if (user.tokenVersion !== decoded.tokenVersion) {
        return res.status(401).json({
          status: "error",
          message: "Unauthorized Token sudah tidak valid",
        });
      }

      // Tambahkan user ke request object
      req.user = user;
      next();
    } catch (jwtError) {
      if (jwtError.name === "JsonWebTokenError") {
        return res.status(401).json({
          status: "error",
          message: "Unauthorized Token tidak valid",
        });
      }
      if (jwtError.name === "TokenExpiredError") {
        return res.status(401).json({
          status: "error",
          message: "Unauthorized Token sudah expired",
        });
      }
      throw jwtError;
    }
  } catch (error) {
    console.error("Error verifying token:", error);
    return res.status(500).json({
      status: "error",
      message: "Terjadi kesalahan saat verifikasi token",
    });
  }
};

module.exports = {
  verifyToken,
};