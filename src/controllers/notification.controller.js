const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

exports.getAll = async (req, res) => {
  try {
    const notifications = await prisma.notification.findMany({
      where: { userId: Number(req.user.id) },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return res.json(notifications);
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Error fetching notifications", error: error.message });
  }
};

exports.createTicketActivity = async (req, res) => {
  try {
    const {
      ticketId,
      ticketNumber,
      ticketTitle,
      actorName,
      actorRole,
      detailText,
    } = req.body;

    const cleanTicketId = Number(ticketId);
    const ticket = !Number.isNaN(cleanTicketId)
      ? await prisma.ticket.findUnique({ where: { id: cleanTicketId } })
      : null;

    // Hanya kirim log konfirmasi ke akun Admin & Superadmin
    const staffUsers = await prisma.user.findMany({
      where: {
        isDeleted: false,
        role: {
          name: {
            in: [
              "Admin",
              "Superadmin",
              "System Admin",
              "Administrator",
              "IT Admin",
              "admin",
              "superadmin",
            ],
          },
        },
      },
      select: { id: true },
    });

    const recipientIds = new Set(staffUsers.map((u) => Number(u.id)));

    const numLabel =
      ticketNumber || ticket?.ticketNumber || `TKT-${cleanTicketId || ""}`;
    const title = `[${numLabel}] ${
      ticketTitle || ticket?.title || "Ticket Activity"
    }`;

    const safeActor = String(actorName || "Staff").trim();
    const escapedActor = safeActor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const cleanDetail = String(detailText || "Status tiket diperbarui")
      .replace(/^\[[^\]]+\]\s*/, "")
      .replace(new RegExp(`\\s+(?:oleh|by)\\s+${escapedActor}\\.?$`, "i"), "")
      .trim();

    const message = `${cleanDetail} oleh ${safeActor} (${actorRole || "Admin"})`;
    const link = `/tickets/detail/${cleanTicketId || ticketId}`;

    const rowsToCreate = Array.from(recipientIds).map((uid) => ({
      userId: uid,
      title,
      message,
      link,
      isRead: uid === Number(req.user?.id),
    }));

    if (rowsToCreate.length > 0) {
      await prisma.notification.createMany({ data: rowsToCreate });
    }

    return res.status(201).json({ message: "Activity notification synced" });
  } catch (error) {
    return res.status(500).json({
      message: "Error creating ticket activity notification",
      error: error.message,
    });
  }
};

exports.markAsRead = async (req, res) => {
  try {
    const notifId = Number(req.params.id);
    await prisma.notification.updateMany({
      where: {
        id: notifId,
        userId: Number(req.user.id),
      },
      data: { isRead: true },
    });
    return res.json({ message: "Notification marked as read" });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Error updating notification", error: error.message });
  }
};

exports.markAllAsRead = async (req, res) => {
  try {
    await prisma.notification.updateMany({
      where: {
        userId: Number(req.user.id),
        isRead: false,
      },
      data: { isRead: true },
    });
    return res.json({ message: "All notifications marked as read" });
  } catch (error) {
    return res.status(500).json({
      message: "Error marking all notifications as read",
      error: error.message,
    });
  }
};