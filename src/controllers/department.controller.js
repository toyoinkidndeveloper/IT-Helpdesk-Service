const prisma = require("../utils/prisma");
const {
  getDepartmentByIdHandler,
  createDepartmentHandler,
  updateDepartmentHandler,
  deleteDepartmentHandler,
} = require("../handlers");

async function getAll(req, res) {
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
              { name: { contains: search } },
              { departmentCode: { contains: search } },
              { description: { contains: search } },
            ],
          }
        : {}),
    };

    const [departments, total] = await Promise.all([
      prisma.department.findMany({
        where,
        skip,
        take: limit,
        orderBy: { name: "asc" },
        include: {
          _count: {
            select: {
              users: {
                where: {
                  isDeleted: false,
                  user: { isDeleted: false },
                },
              },
              tickets: {
                where: {
                  status: {
                    not: "CLOSED",
                  },
                },
              },
            },
          },
        },
      }),
      prisma.department.count({ where }),
    ]);

    const formatted = departments.map((dept) => {
      const usersCount = dept._count?.users || 0;
      const ticketsCount = dept._count?.tickets || 0;

      return {
        id: dept.id,
        name: dept.name,
        code: dept.departmentCode || null,
        departmentCode: dept.departmentCode || null,
        description: dept.description || null,
        status: dept.status,
        usersCount,
        _count: {
          users: usersCount,
          tickets: ticketsCount,
        },
        createdAt: dept.createdAt,
        updatedAt: dept.updatedAt,
      };
    });

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.json({
      status: "success",
      message: "Berhasil mengambil data departemen",
      data: {
        departments: formatted,
        pagination: {
          page,
          limit,
          total,
          totalPages,
        },
      },
    });
  } catch (error) {
    console.error("getAllDepartments error:", error);
    return res.status(500).json({
      status: "error",
      message: "Gagal mengambil data departemen",
      error: error.message,
    });
  }
}

const departmentController = {
  getAll,
  getById: getDepartmentByIdHandler,
  create: createDepartmentHandler,
  update: updateDepartmentHandler,
  delete: deleteDepartmentHandler,
};

module.exports = departmentController;