const { PrismaClient, Prisma } = require("@prisma/client");
const prisma = new PrismaClient();
const { notifyITNewTicket } = require("../services/ticketNotification.service");

const userModelMeta = Prisma.dmmf?.datamodel?.models?.find(
  (m) => m.name === "User"
);
const userFieldNames = new Set(
  (userModelMeta?.fields || []).map((f) => f.name)
);

const userAvatarSelect = {};
for (const field of ["avatar", "photoUrl", "profilePhoto", "image", "picture"]) {
  if (userFieldNames.has(field)) {
    userAvatarSelect[field] = true;
  }
}

const baseUserSelect = {
  id: true,
  fullName: true,
  username: true,
  email: true,
  ...userAvatarSelect,
};

function attachUserProfileFields(userObj) {
  if (!userObj) return userObj;
  const resolvedAvatar =
    userObj.avatar ||
    userObj.photoUrl ||
    userObj.profilePhoto ||
    userObj.image ||
    userObj.picture ||
    null;

  return {
    ...userObj,
    name: userObj.fullName || userObj.username,
    avatar: resolvedAvatar,
    photoUrl: resolvedAvatar,
  };
}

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

function hasTakeConfirmationComment(comments) {
  if (!Array.isArray(comments)) return null;
  return (
    comments.find((c) =>
      /\[(?:Konfirmasi|Confirmation|確認)[^\]]*\]\s*(?:Tiket diambil|Ticket taken|チケットを担当)/i.test(
        String(c?.content || "")
      )
    ) || null
  );
}

function formatCommentForClient(comment, currentUserId) {
  const groupedReactions = {};
  for (const r of comment.reactions || []) {
    if (!groupedReactions[r.emoji]) {
      groupedReactions[r.emoji] = { emoji: r.emoji, userIds: [] };
    }
    groupedReactions[r.emoji].userIds.push(String(r.userId));
  }

  const enrichedUser = comment.user
    ? attachUserProfileFields(comment.user)
    : undefined;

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
    user: enrichedUser
      ? {
          id: enrichedUser.id,
          name: enrichedUser.name,
          fullName: enrichedUser.fullName,
          username: enrichedUser.username,
          email: enrichedUser.email,
          avatar: enrichedUser.avatar,
          photoUrl: enrichedUser.photoUrl,
          role: enrichedUser.role?.name || enrichedUser.role,
          is_me: Number(enrichedUser.id) === Number(currentUserId),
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
        requester: { select: baseUserSelect },
        assignee: { select: baseUserSelect },
        category: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    const formatted = tickets.map((t) => ({
      ...t,
      requester: attachUserProfileFields(t.requester),
      assignee: attachUserProfileFields(t.assignee),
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
        requester: { select: baseUserSelect },
        assignee: { select: baseUserSelect },
        category: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
        comments: {
          where: { isDeletedForEveryone: false },
          include: {
            user: {
              select: {
                ...baseUserSelect,
                role: { select: { name: true } },
              },
            },
            replyTo: {
              include: {
                user: { select: baseUserSelect },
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

    const takeComment = hasTakeConfirmationComment(ticket.comments);
    let effectiveAssigneeId = ticket.assigneeId;
    let effectiveTakenAt = ticket.takenAt;
    let effectiveAssignee = ticket.assignee;
    let effectiveStatus = ticket.status;

    if (!effectiveAssigneeId && !effectiveTakenAt && takeComment) {
      effectiveAssigneeId = takeComment.userId;
      effectiveTakenAt = takeComment.createdAt;
      if (takeComment.user) {
        effectiveAssignee = takeComment.user;
      }
      if (effectiveStatus === "OPEN") {
        effectiveStatus = "IN_PROGRESS";
      }

      prisma.ticket
        .update({
          where: { id: ticket.id },
          data: {
            assigneeId: effectiveAssigneeId,
            takenAt: effectiveTakenAt,
            status: effectiveStatus,
          },
        })
        .catch(() => {});
    }

    const visibleComments = ticket.comments
      .filter((c) => {
        const hiddenFor = parseDeletedUserIds(c.deletedForUserIds);
        return !hiddenFor.includes(currentUserId);
      })
      .map((c) => formatCommentForClient(c, currentUserId));

    return res.json({
      ...ticket,
      requester: attachUserProfileFields(ticket.requester),
      assigneeId: effectiveAssigneeId,
      takenAt: effectiveTakenAt,
      assignee: attachUserProfileFields(effectiveAssignee),
      status: String(effectiveStatus).replace(/_/g, " "),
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
    const { title, description, categoryId, departmentId, priority } =
      req.body;
    const now = new Date();
    const datePart = `${now.getFullYear()}${String(
      now.getMonth() + 1
    ).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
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
      requester: { select: baseUserSelect },
      category: { select: { id: true, name: true } },
      department: { select: { id: true, name: true } },
    },
  }); 

  notifyITNewTicket(created).catch((err) => {
    console.error("[TicketEmail] Gagal mengirim notifikasi email IT:", err);
  });

  return res.status(201).json({
    ...created,
    requester: attachUserProfileFields(created.requester),
    status: String(created.status).replace(/_/g, " "),
  });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Error creating ticket", error: error.message });
  }
};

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
        assignee: { select: baseUserSelect },
        comments: {
          where: { isDeletedForEveryone: false },
          include: {
            user: { select: baseUserSelect },
          },
        },
      },
    });

    if (!existing) {
      return res.status(404).json({ message: "Ticket not found" });
    }

    const takeComment = hasTakeConfirmationComment(existing.comments);

    if (existing.assigneeId || existing.takenAt || takeComment) {
      return res.status(409).json({
        message: `Ticket already taken by ${
          existing.assignee?.fullName ||
          existing.assignee?.username ||
          takeComment?.user?.fullName ||
          takeComment?.user?.username ||
          "Staff"
        }`,
        data: {
          ...existing,
          assignee: attachUserProfileFields(
            existing.assignee || takeComment?.user
          ),
          assigneeId: existing.assigneeId || takeComment?.userId || null,
          takenAt: existing.takenAt || takeComment?.createdAt || null,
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
        requester: { select: baseUserSelect },
        assignee: { select: baseUserSelect },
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
      requester: attachUserProfileFields(updated.requester),
      assignee: attachUserProfileFields(updated.assignee),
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
        requester: { select: baseUserSelect },
        assignee: { select: baseUserSelect },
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
      requester: attachUserProfileFields(updated.requester),
      assignee: attachUserProfileFields(updated.assignee),
      status: String(updated.status).replace(/_/g, " "),
    });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Error updating ticket", error: error.message });
  }
};

exports.delete = async (req, res) => {
  return res.status(403).json({
    message: "Deleting tickets is disabled to preserve audit history.",
  });
};

exports.addComment = async (req, res) => {
  try {
    const ticketId = Number(req.params.id);
    const ticket = await prisma.ticket.findUnique({
      where: { id: ticketId },
      include: {
        comments: {
          where: { isDeletedForEveryone: false },
          select: { id: true, userId: true, content: true, createdAt: true },
        },
      },
    });

    if (!ticket) {
      return res.status(404).json({ message: "Ticket not found" });
    }

    const takeComment = hasTakeConfirmationComment(ticket.comments);
    const alreadyTaken = Boolean(
      ticket.assigneeId || ticket.takenAt || takeComment
    );

    if (isStaffUser(req.user) && !alreadyTaken) {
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
            ...baseUserSelect,
            role: { select: { name: true } },
          },
        },
        replyTo: {
          include: {
            user: { select: baseUserSelect },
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
            ...baseUserSelect,
            role: { select: { name: true } },
          },
        },
        replyTo: {
          include: {
            user: { select: baseUserSelect },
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
    const mode = String(
      req.query.mode || req.body?.mode || "everyone"
    );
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

    const existing = await prisma.ticket_comment_reaction.findFirst({
      where: {
        commentId,
        userId,
        emoji,
      },
    });

    if (existing) {
      await prisma.ticket_comment_reaction.deleteMany({
        where: {
          commentId,
          userId,
          emoji,
        },
      });
    } else {
      await prisma.ticket_comment_reaction.create({
        data: {
          commentId,
          userId,
          emoji,
        },
      });
    }

    const updatedComment = await prisma.ticket_comment.findUnique({
      where: { id: commentId },
      include: {
        user: {
          select: {
            ...baseUserSelect,
            role: { select: { name: true } },
          },
        },
        replyTo: {
          include: {
            user: { select: baseUserSelect },
          },
        },
        reactions: true,
      },
    });

    return res.json(formatCommentForClient(updatedComment, userId));
  } catch (error) {
    console.error("Toggle reaction error:", error);
    return res
      .status(500)
      .json({ message: "Error toggling reaction", error: error.message });
  }
};