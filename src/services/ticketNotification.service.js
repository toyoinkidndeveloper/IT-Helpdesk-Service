const crypto = require("crypto");
const prisma = require("../utils/prisma");
const { sendNewTicketEmail } = require("../utils/email");

async function notifyITNewTicket(ticket) {
  if (!ticket?.id) return;

  const adminUsername = process.env.IT_AUTO_LOGIN_USERNAME || "admin";
  const ttlHours = Number(process.env.TICKET_ACTION_LINK_TTL_HOURS || 24);
  const frontendUrl = (
    process.env.APP_FRONTEND_URL ||
    process.env.FRONTEND_URL ||
    "http://localhost:5173"
  ).replace(/\/+$/, "");

  const adminUser = await prisma.user.findFirst({
    where: {
      username: adminUsername,
      isDeleted: false,
    },
    select: {
      id: true,
      tokenVersion: true,
    },
  });

  if (!adminUser) {
    console.error(
      `[TicketEmail] Akun auto-login "${adminUsername}" tidak ditemukan.`
    );
    return;
  }

  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

  await prisma.email_action_token.create({
    data: {
      tokenHash,
      userId: adminUser.id,
      ticketId: ticket.id,
      tokenVersion: adminUser.tokenVersion ?? 0,
      purpose: "TICKET_HANDLE",
      expiresAt,
    },
  });

  const actionUrl = `${frontendUrl}/auth/ticket-access?token=${encodeURIComponent(
    rawToken
  )}`;

  const submitter = ticket.requester || null;
  const submittedBy =
    submitter?.fullName || submitter?.username || "User";
  const submitterContact = [submitter?.username, submitter?.email]
    .filter(Boolean)
    .join(" - ");

  await sendNewTicketEmail({
    ticketCode: ticket.ticketNumber || `#${ticket.id}`,
    title: ticket.title || "(Tanpa Judul)",
    description: ticket.description || "-",
    category: ticket.category?.name || "-",
    priority: ticket.priority || "LOW",
    submittedBy,
    submitterContact,
    department: ticket.department?.name || null,
    createdAt: ticket.createdAt || new Date(),
    actionUrl,
    ttlHours,
  });
}

module.exports = {
  notifyITNewTicket,
};