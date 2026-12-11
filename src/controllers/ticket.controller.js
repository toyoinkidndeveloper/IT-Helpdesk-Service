const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

function normalizeStatusEnum(status) {
  if (!status) return undefined;
  const clean = String(status).toUpperCase().trim().replace(/\s+/g, "_");
  if (clean === "CANCELED") return "CANCELLED";
  if (clean === "PENDING") return "IN_PROGRESS";
  const allowed = [
    "OPEN",
    "IN_PROGRESS",
    "WAITING_FOR_USER",
    "RESOLVED",
    "CLOSED",
    "CANCELLED",
  ];
  return allowed.includes(clean) ? clean : undefined;
}

function normalizePriorityEnum(priority) {
  if (!priority) return undefined;
  const clean = String(priority).toUpperCase().trim();
  const allowed = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
  return allowed.includes(clean) ? clean : undefined;
}

function isStaffUser(user) {
  const rawRole =
    typeof user?.role === "object" ? user.role?.name : user?.role || "";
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

function parseDeletedUserIds(raw) {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.map(Number) : [];
  } catch {
    return [];
  }
}

function formatCommentForClient(comment, currentUserId) {
  const groupedReactions = {};
  for (const r of comment.reactions || []) {
    if (!groupedReactions[r.emoji]) {
      groupedReactions[r.emoji] = { emoji: r.emoji, userIds: [] };
    }
    groupedReactions[r.emoji].userIds.push(String(r.userId));
  }

  return {
    id: comment.id,
    ticketId: comment.ticketId,
    userId: comment.userId,
    user_id: comment.userId,
    content: comment.content,
    fileUrl: comment.fileUrl,
    file_url: comment.fileUrl,
    fileName: comment.fileName,
    file_name: comment.fileName,
    fileType: comment.fileType,
    file_type: comment.fileType,
    isEdited: Boolean(comment.isEdited),
    is_edited: Boolean(comment.isEdited),
    is_me: Number(comment.userId) === Number(currentUserId),
    createdAt: comment.createdAt,
    created_at: comment.createdAt,
    user: comment.user
      ? {
          id: comment.user.id,
          fullName: comment.user.fullName,
          username: comment.user.username,
          role: comment.user.role?.name || comment.user.role,
          is_me: Number(comment.user.id) === Number(currentUserId),
        }
      : undefined,
    replyTo: comment.replyTo
      ? {
          id: comment.replyTo.id,
          senderName:
            comment.replyTo.user?.fullName ||
            comment.replyTo.user?.username ||
            "User",
          content: comment.replyTo.isDeletedForEveryone
            ? ""
            : comment.replyTo.content || "",
          fileName: comment.replyTo.isDeletedForEveryone
            ? undefined
            : comment.replyTo.fileName || undefined,
          isVoiceNote: Boolean(
            comment.replyTo.fileName &&
              /^voice-note-/i.test(comment.replyTo.fileName)
          ),
        }
      : null,
    reactions: Object.values(groupedReactions),
  };
}

async function notifyTicketStakeholders(ticket, actorId, title, message) {
  try {
    const staffUsers = await prisma.user.findMany({
      where: {
        isDeleted: false,
        role: {
          name: {
            in: [
              "Admin",
              "ADMIN",
              "admin",
              "Superadmin",
              "SUPERADMIN",
              "superadmin",
              "Super Admin",
            ],
          },
        },
      },
      select: { id: true },
    });

    const recipientIds = new Set(staffUsers.map((u) => u.id));
    if (ticket.requesterId) recipientIds.add(ticket.requesterId);

    const payloads = Array.from(recipientIds)
      .filter((uid) => Number(uid) !== Number(actorId))
      .map((uid) => ({
        userId: uid,
        title,
        message,
        link: `/tickets/detail/${ticket.id}`,
      }));

    if (payloads.length > 0) {
      await prisma.notification.createMany({ data: payloads });
    }
  } catch (err) {
    console.warn("Gagal membuat notifikasi tiket:", err.message);
  }
}

exports.getAll = async (req, res) => {
  try {
    const currentUser = req.user;
    const whereClause = isStaffUser(currentUser)
      ? {}
      : { requesterId: Number(currentUser.id) };

    const tickets = await prisma.ticket.findMany({
      where: whereClause,
      include: {
        requester: {
          select: { id: true, fullName: true, username: true, email: true },
        },
        assignee: {
          select: { id: true, fullName: true, username: true },
        },
        category: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    const formatted = tickets.map((t) => ({
      ...t,
      status: String(t.status).replace(/_/g, " "),
    }));

    return res.json(formatted);
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Error fetching tickets", error: error.message });
  }
};

exports.getById = async (req, res) => {
  try {
    const rawId = String(req.params.id).trim();
    const whereClause = /^\d+$/.test(rawId)
      ? { id: Number(rawId) }
      : { ticketNumber: rawId };

    const ticket = await prisma.ticket.findUnique({
      where: whereClause,
      include: {
        requester: {
          select: { id: true, fullName: true, username: true, email: true },
        },
        assignee: {
          select: { id: true, fullName: true, username: true },
        },
        category: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
        comments: {
          where: { isDeletedForEveryone: false },
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
                username: true,
                role: { select: { name: true } },
              },
            },
            replyTo: {
              include: {
                user: {
                  select: { id: true, fullName: true, username: true },
                },
              },
            },
            reactions: true,
          },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!ticket) {
      return res.status(404).json({ message: "Ticket not found" });
    }

    const currentUserId = Number(req.user.id);
    if (!isStaffUser(req.user) && ticket.requesterId !== currentUserId) {
      return res.status(403).json({ message: "Access denied" });
    }

    const visibleComments = ticket.comments
      .filter((c) => {
        const hiddenFor = parseDeletedUserIds(c.deletedForUserIds);
        return !hiddenFor.includes(currentUserId);
      })
      .map((c) => formatCommentForClient(c, currentUserId));

    return res.json({
      ...ticket,
      status: String(ticket.status).replace(/_/g, " "),
      comments: visibleComments,
    });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Error fetching ticket detail", error: error.message });
  }
};

exports.create = async (req, res) => {
  try {
    const { title, description, categoryId, departmentId, priority } = req.body;
    const now = new Date();
    const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(
      2,
      "0"
    )}${String(now.getDate()).padStart(2, "0")}`;
    const randomPart = Math.floor(1000 + Math.random() * 9000);
    const ticketNumber = `TKT-${datePart}-${randomPart}`;

    const created = await prisma.ticket.create({
      data: {
        title,
        description,
        ticketNumber,
        status: "OPEN",
        priority: normalizePriorityEnum(priority) || "LOW",
        requesterId: Number(req.user.id),
        categoryId: Number(categoryId),
        departmentId: departmentId ? Number(departmentId) : null,
      },
      include: {
        requester: {
          select: { id: true, fullName: true, username: true, email: true },
        },
        category: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
      },
    });

    return res.status(201).json({
      ...created,
      status: String(created.status).replace(/_/g, " "),
    });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Error creating ticket", error: error.message });
  }
};

// PENGUNCIAN PERMANEN TAKE TICKET DI DATABASE
exports.takeTicket = async (req, res) => {
  try {
    if (!isStaffUser(req.user)) {
      return res
        .status(403)
        .json({ message: "Only Admin or Superadmin can take tickets" });
    }

    const ticketId = Number(req.params.id);
    const existing = await prisma.ticket.findUnique({
      where: { id: ticketId },
      include: {
        assignee: { select: { id: true, fullName: true, username: true } },
      },
    });

    if (!existing) {
      return res.status(404).json({ message: "Ticket not found" });
    }

    // Jika sudah pernah di-Take sebelumnya, kunci permanen dan kembalikan info PIC
    if (existing.assigneeId || existing.takenAt) {
      return res.status(409).json({
        message: `Ticket already taken by ${
          existing.assignee?.fullName || existing.assignee?.username || "Staff"
        }`,
        data: {
          ...existing,
          status: String(existing.status).replace(/_/g, " "),
        },
      });
    }

    const actor = await prisma.user.findUnique({
      where: { id: Number(req.user.id) },
      include: { role: true },
    });
    const actorName = actor?.fullName || actor?.username || "Admin";
    const actorRole = actor?.role?.name || "Admin";

    const updated = await prisma.ticket.update({
      where: { id: ticketId },
      data: {
        assigneeId: Number(req.user.id),
        takenAt: new Date(),
        status: existing.status === "OPEN" ? "IN_PROGRESS" : existing.status,
      },
      include: {
        requester: {
          select: { id: true, fullName: true, username: true, email: true },
        },
        assignee: {
          select: { id: true, fullName: true, username: true },
        },
        category: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
      },
    });

    await prisma.ticket_comment.create({
      data: {
        ticketId,
        userId: Number(req.user.id),
        content: `[Confirmation ${actorRole}] Ticket taken and handling started by ${actorName} (${actorRole})`,
      },
    });

    await notifyTicketStakeholders(
      updated,
      req.user.id,
      `[${updated.ticketNumber}] Ticket Taken`,
      `Tiket diambil (Take) oleh ${actorName} (${actorRole})`
    );

    return res.json({
      ...updated,
      status: String(updated.status).replace(/_/g, " "),
    });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Error taking ticket", error: error.message });
  }
};

exports.update = async (req, res) => {
  try {
    const ticketId = Number(req.params.id);
    const existing = await prisma.ticket.findUnique({
      where: { id: ticketId },
    });

    if (!existing) {
      return res.status(404).json({ message: "Ticket not found" });
    }

    const staff = isStaffUser(req.user);
    const normalizedStatus = normalizeStatusEnum(req.body.status);

    // User biasa hanya diizinkan membatalkan (CANCELLED) tiket miliknya sendiri
    if (!staff) {
      if (
        existing.requesterId !== Number(req.user.id) ||
        normalizedStatus !== "CANCELLED"
      ) {
        return res
          .status(403)
          .json({ message: "User can only cancel their own ticket" });
      }
    }

    const updateData = {};
    if (normalizedStatus) updateData.status = normalizedStatus;
    if (staff && req.body.priority) {
      const p = normalizePriorityEnum(req.body.priority);
      if (p) updateData.priority = p;
    }

    // Jika status berubah menjadi RESOLVED / CLOSED, pastikan assigneeId terkunci permanen
    if (
      staff &&
      (normalizedStatus === "RESOLVED" || normalizedStatus === "CLOSED") &&
      !existing.assigneeId
    ) {
      updateData.assigneeId = Number(req.user.id);
      updateData.takenAt = existing.takenAt || new Date();
    }

    if (normalizedStatus === "RESOLVED") {
      updateData.resolvedAt = req.body.resolvedAt
        ? new Date(req.body.resolvedAt)
        : new Date();
    }
    if (normalizedStatus === "CLOSED") {
      updateData.closedAt = req.body.closedAt
        ? new Date(req.body.closedAt)
        : new Date();
    }

    const updated = await prisma.ticket.update({
      where: { id: ticketId },
      data: updateData,
      include: {
        requester: {
          select: { id: true, fullName: true, username: true, email: true },
        },
        assignee: {
          select: { id: true, fullName: true, username: true },
        },
        category: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
      },
    });

    if (normalizedStatus && normalizedStatus !== existing.status) {
      const actor = await prisma.user.findUnique({
        where: { id: Number(req.user.id) },
        include: { role: true },
      });
      const actorName = actor?.fullName || actor?.username || "User";
      const actorRole = actor?.role?.name || "User";
      await notifyTicketStakeholders(
        updated,
        req.user.id,
        `[${updated.ticketNumber}] Status: ${normalizedStatus.replace(
          /_/g,
          " "
        )}`,
        `Status tiket diperbarui menjadi ${normalizedStatus.replace(
          /_/g,
          " "
        )} oleh ${actorName} (${actorRole})`
      );
    }

    return res.json({
      ...updated,
      status: String(updated.status).replace(/_/g, " "),
    });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Error updating ticket", error: error.message });
  }
};

exports.delete = async (_req, res) => {
  return res.status(403).json({
    message: "Deleting tickets is disabled to preserve audit history.",
  });
};

exports.addComment = async (req, res) => {
  try {
    const ticketId = Number(req.params.id);
    const ticket = await prisma.ticket.findUnique({ where: { id: ticketId } });
    if (!ticket) {
      return res.status(404).json({ message: "Ticket not found" });
    }

    // Staf wajib menekan tombol Take terlebih dahulu sebelum mengirim pesan
    if (isStaffUser(req.user) && !ticket.assigneeId && !ticket.takenAt) {
      return res.status(403).json({
        message: "You must take this ticket before sending messages.",
      });
    }

    const rawContent = String(req.body.content || "").trim();
    const replyToId = req.body.replyToId ? Number(req.body.replyToId) : null;
    const uploadedFile = req.file;

    if (!rawContent && !uploadedFile) {
      return res
        .status(400)
        .json({ message: "Message content or file is required" });
    }

    const fileUrl = uploadedFile
      ? `/uploads/comments/${uploadedFile.filename}`
      : null;
    const fileName = uploadedFile ? uploadedFile.originalname : null;
    const fileType = uploadedFile ? uploadedFile.mimetype : null;

    const created = await prisma.ticket_comment.create({
      data: {
        ticketId,
        userId: Number(req.user.id),
        content: rawContent,
        fileUrl,
        fileName,
        fileType,
        replyToId,
      },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            username: true,
            role: { select: { name: true } },
          },
        },
        replyTo: {
          include: {
            user: { select: { id: true, fullName: true, username: true } },
          },
        },
        reactions: true,
      },
    });

    return res
      .status(201)
      .json(formatCommentForClient(created, Number(req.user.id)));
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Error adding comment", error: error.message });
  }
};

exports.editComment = async (req, res) => {
  try {
    const commentId = Number(req.params.commentId);
    const existing = await prisma.ticket_comment.findUnique({
      where: { id: commentId },
    });

    if (!existing) {
      return res.status(404).json({ message: "Comment not found" });
    }

    if (Number(existing.userId) !== Number(req.user.id)) {
      return res
        .status(403)
        .json({ message: "You can only edit your own messages" });
    }

    const diffMinutes =
      (Date.now() - new Date(existing.createdAt).getTime()) / 60000;
    if (diffMinutes >= 20) {
      return res
        .status(400)
        .json({ message: "Messages older than 20 minutes cannot be edited" });
    }

    const updated = await prisma.ticket_comment.update({
      where: { id: commentId },
      data: {
        content: String(req.body.content || "").trim(),
        isEdited: true,
      },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            username: true,
            role: { select: { name: true } },
          },
        },
        replyTo: {
          include: {
            user: { select: { id: true, fullName: true, username: true } },
          },
        },
        reactions: true,
      },
    });

    return res.json(formatCommentForClient(updated, Number(req.user.id)));
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Error editing comment", error: error.message });
  }
};

// HAPUS PESAN UNTUK SEMUA (?mode=everyone) ATAU UNTUK SAYA (?mode=me)
exports.deleteComment = async (req, res) => {
  try {
    const commentId = Number(req.params.commentId);
    const mode = String(req.query.mode || req.body?.mode || "everyone");
    const currentUserId = Number(req.user.id);

    const existing = await prisma.ticket_comment.findUnique({
      where: { id: commentId },
    });

    if (!existing) {
      return res.status(404).json({ message: "Comment not found" });
    }

    if (mode === "me") {
      const hiddenList = parseDeletedUserIds(existing.deletedForUserIds);
      if (!hiddenList.includes(currentUserId)) {
        hiddenList.push(currentUserId);
      }
      await prisma.ticket_comment.update({
        where: { id: commentId },
        data: { deletedForUserIds: JSON.stringify(hiddenList) },
      });
      return res.json({ message: "Deleted for me", mode: "me" });
    }

    // Mode "everyone": hanya pengirim pesan (atau Superadmin) yang dapat menghapus untuk semua
    if (Number(existing.userId) !== currentUserId && !isStaffUser(req.user)) {
      return res
        .status(403)
        .json({ message: "Not authorized to delete for everyone" });
    }

    await prisma.ticket_comment.update({
      where: { id: commentId },
      data: { isDeletedForEveryone: true },
    });

    return res.json({ message: "Deleted for everyone", mode: "everyone" });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Error deleting comment", error: error.message });
  }
};

// TOGGLE EMOTICON REACTION DI DATABASE
exports.toggleReaction = async (req, res) => {
  try {
    const commentId = Number(req.params.commentId);
    const userId = Number(req.user.id);
    const emoji = String(req.body.emoji || "").trim();

    if (!emoji) {
      return res.status(400).json({ message: "Emoji is required" });
    }

    const existing = await prisma.ticket_comment_reaction.findUnique({
      where: {
        commentId_userId_emoji: {
          commentId,
          userId,
          emoji,
        },
      },
    });

    if (existing) {
      await prisma.ticket_comment_reaction.delete({
        where: { id: existing.id },
      });
    } else {
      await prisma.ticket_comment_reaction.create({
        data: { commentId, userId, emoji },
      });
    }

    const updatedComment = await prisma.ticket_comment.findUnique({
      where: { id: commentId },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            username: true,
            role: { select: { name: true } },
          },
        },
        replyTo: {
          include: {
            user: { select: { id: true, fullName: true, username: true } },
          },
        },
        reactions: true,
      },
    });

    return res.json(formatCommentForClient(updatedComment, userId));
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Error toggling reaction", error: error.message });
  }
};