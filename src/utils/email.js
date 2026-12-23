const fs = require("fs");
const path = require("path");
const nodemailer = require("nodemailer");

const smtpPort = process.env.SMTP_PORT
  ? parseInt(process.env.SMTP_PORT, 10)
  : 587;
const smtpSecure =
  process.env.SMTP_SECURE !== undefined
    ? String(process.env.SMTP_SECURE).toLowerCase() === "true"
    : smtpPort === 465;

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || "smtp.gmail.com",
  port: smtpPort,
  secure: smtpSecure,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

// Fungsi lama tetap dipertahankan agar fitur lain tidak terganggu
async function sendMail(to, subject, html) {
  const mailOptions = {
    from: `COA Creator System <${process.env.SMTP_FROM || process.env.SMTP_USER}>`,
    to,
    subject,
    html,
  };
  return transporter.sendMail(mailOptions);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stripHeaderNewlines(value) {
  return String(value ?? "").replace(/[\r\n]+/g, " ").trim();
}

function getGreetingByWib(date = new Date()) {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Jakarta",
      hour: "2-digit",
      hour12: false,
    }).format(date)
  );
  if (hour >= 4 && hour < 12) return "Good Morning,";
  if (hour >= 12 && hour < 18) return "Good Afternoon,";
  return "Good Evening,";
}

function formatDateWib(date = new Date()) {
  return (
    new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      dateStyle: "long",
      timeStyle: "short",
    }).format(new Date(date)) + " WIB"
  );
}

function resolveArtienceLogoPath() {
  const configured =
    process.env.ARTIENCE_LOGO_PATH || "assets/logo/artience.png";
  const fromCwd = path.isAbsolute(configured)
    ? configured
    : path.resolve(process.cwd(), configured);
  const fallback = path.resolve(__dirname, "../../assets/logo/artience.png");

  if (fs.existsSync(fromCwd)) return fromCwd;
  if (fs.existsSync(fallback)) return fallback;
  return null;
}

function buildNewTicketEmailHtml({
  ticketCode,
  title,
  description,
  category,
  priority,
  submittedBy,
  submitterContact,
  department,
  createdAt,
  actionUrl,
  ttlHours,
  hasLogoAttachment,
}) {
  const currentYear = new Date().getFullYear();
  const greeting = getGreetingByWib(createdAt ? new Date(createdAt) : new Date());
  const formattedDate = formatDateWib(createdAt || new Date());

  const logoBlock = hasLogoAttachment
    ? `<img src="cid:artience-logo" alt="artience" style="height:36px;max-width:200px;width:auto;display:block;border:0;" />`
    : `<span style="font-family:Arial,Helvetica,sans-serif;font-size:24px;font-weight:700;color:#057a55;letter-spacing:-0.5px;">artience</span>`;

  const submitterDisplay = submitterContact
    ? `${escapeHtml(submittedBy)} <span style="color:#6b7280;font-weight:400;">(${escapeHtml(submitterContact)})</span>`
    : escapeHtml(submittedBy);

  const deptText = department ? escapeHtml(department) : "-";
  const introDept = department
    ? ` from <strong>${escapeHtml(department)}</strong>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>New Support Ticket - ${escapeHtml(ticketCode)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;padding:28px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:680px;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
          <!-- HEADER: LOGO ARTIENCE -->
          <tr>
            <td style="padding:22px 32px;border-bottom:1px solid #e5e7eb;background-color:#ffffff;">
              ${logoBlock}
            </td>
          </tr>

          <!-- BODY -->
          <tr>
            <td style="padding:28px 32px 24px 32px;">
              <p style="margin:0 0 18px 0;font-size:15px;color:#111827;">
                Dear <strong>IT Support Team</strong>,
              </p>

              <p style="margin:0 0 16px 0;font-size:15px;">
                <span style="color:#057a55;font-weight:600;text-decoration:underline;">${greeting}</span>
              </p>

              <p style="margin:0 0 22px 0;font-size:14px;line-height:1.6;color:#374151;">
                A new support ticket <strong>${escapeHtml(ticketCode)}</strong> requires your
                <strong>handling and follow-up</strong>${introDept}.
              </p>

              <!-- DETAIL BOX -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e5e7eb;border-radius:10px;border-collapse:separate;margin-bottom:22px;">
                <tr>
                  <td style="padding:18px 22px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:13.5px;line-height:1.55;">
                      <tr>
                        <td style="width:155px;padding:5px 12px 5px 0;color:#6b7280;vertical-align:top;">Ticket Number</td>
                        <td style="padding:5px 0;color:#111827;font-weight:700;vertical-align:top;">${escapeHtml(ticketCode)}</td>
                      </tr>
                      <tr>
                        <td style="padding:5px 12px 5px 0;color:#6b7280;vertical-align:top;">Issue / Subject</td>
                        <td style="padding:5px 0;color:#111827;font-weight:700;vertical-align:top;">${escapeHtml(title)}</td>
                      </tr>
                      <tr>
                        <td style="padding:5px 12px 5px 0;color:#6b7280;vertical-align:top;">Description</td>
                        <td style="padding:5px 0;color:#1f2937;vertical-align:top;white-space:pre-line;">${escapeHtml(description)}</td>
                      </tr>
                      <tr>
                        <td style="padding:5px 12px 5px 0;color:#6b7280;vertical-align:top;">Category</td>
                        <td style="padding:5px 0;color:#111827;font-weight:600;vertical-align:top;">${escapeHtml(category)}</td>
                      </tr>
                      <tr>
                        <td style="padding:5px 12px 5px 0;color:#6b7280;vertical-align:top;">Priority</td>
                        <td style="padding:5px 0;color:#111827;font-weight:600;vertical-align:top;">${escapeHtml(priority)}</td>
                      </tr>
                      <tr>
                        <td style="padding:5px 12px 5px 0;color:#6b7280;vertical-align:top;">Submitted By</td>
                        <td style="padding:5px 0;color:#111827;font-weight:700;vertical-align:top;">${submitterDisplay}</td>
                      </tr>
                      <tr>
                        <td style="padding:5px 12px 5px 0;color:#6b7280;vertical-align:top;">Department</td>
                        <td style="padding:5px 0;color:#111827;font-weight:600;vertical-align:top;">${deptText}</td>
                      </tr>
                      <tr>
                        <td style="padding:5px 12px 5px 0;color:#6b7280;vertical-align:top;">Submitted At</td>
                        <td style="padding:5px 0;color:#374151;vertical-align:top;">${escapeHtml(formattedDate)}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <p style="margin:0 0 26px 0;font-size:14px;line-height:1.6;color:#374151;">
                Please review the issue details above and proceed to handle this ticket promptly.
              </p>

              <!-- ACTION BUTTON -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="center" style="padding:0 0 12px 0;">
                    <a href="${escapeHtml(actionUrl)}"
                       target="_blank"
                       style="display:inline-block;background-color:#057a55;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;padding:13px 34px;border-radius:6px;">
                      Handle Ticket
                    </a>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding:0 0 6px 0;">
                    <p style="margin:0;font-size:12px;color:#9ca3af;line-height:1.5;">
                      Click the button above to automatically sign in as admin and open this ticket.<br />
                      This link is single-use, expires in ${escapeHtml(ttlHours)} hours, and should not be forwarded.
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- FOOTER: COPYRIGHT -->
          <tr>
            <td style="padding:18px 32px;border-top:1px solid #e5e7eb;background-color:#f9fafb;text-align:center;">
              <p style="margin:0;font-size:12px;color:#6b7280;">
                &copy; ${currentYear} PT Toyo Ink Indonesia. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendNewTicketEmail(payload) {
  const toEmail = process.env.IT_NOTIFICATION_EMAIL || "it@toyoink.co.id";
  const fromEmail =
    process.env.EMAIL_FROM ||
    `"IT Helpdesk - artience" <${process.env.SMTP_USER || toEmail}>`;

  const logoPath = resolveArtienceLogoPath();
  const hasLogoAttachment = Boolean(logoPath);

  const html = buildNewTicketEmailHtml({ ...payload, hasLogoAttachment });
  const subject = stripHeaderNewlines(
    `[IT Helpdesk] Tiket Baru ${payload.ticketCode} - ${payload.title}`
  );

  const mailOptions = {
    from: fromEmail,
    to: toEmail,
    subject,
    html,
    ...(hasLogoAttachment
      ? {
          attachments: [
            {
              filename: "artience.png",
              path: logoPath,
              cid: "artience-logo",
            },
          ],
        }
      : {}),
  };

  return transporter.sendMail(mailOptions);
}

module.exports = {
  sendMail,
  sendNewTicketEmail,
};