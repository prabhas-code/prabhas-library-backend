const BREVO_EMAIL_URL = "https://api.brevo.com/v3/smtp/email";
const EMAIL_TIMEOUT_MS = 10000;

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });

const formatDate = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error("Invalid date supplied for email notification");
  }
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
};

const formatAmount = (amount, currency) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: currency || "INR",
  }).format(amount);

const detailsTable = (rows) => `
  <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:24px 0;">
    <tbody>
      ${rows
        .map(
          ([label, value]) => `
            <tr>
              <td style="padding:12px 0;border-bottom:1px solid #e5e7eb;color:#64748b;font-size:14px;">${escapeHtml(label)}</td>
              <td style="padding:12px 0;border-bottom:1px solid #e5e7eb;color:#0f172a;font-size:14px;font-weight:600;text-align:right;">${escapeHtml(value)}</td>
            </tr>
          `,
        )
        .join("")}
    </tbody>
  </table>
`;

const emailTemplate = ({ name, heading, message, rows, closing }) => `
  <!doctype html>
  <html lang="en">
    <body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#1e293b;">
      <div style="max-width:600px;margin:0 auto;padding:32px 16px;">
        <div style="background:#1d4ed8;padding:22px 28px;border-radius:12px 12px 0 0;color:#ffffff;">
          <div style="font-size:13px;letter-spacing:1px;text-transform:uppercase;opacity:.9;">Library Management</div>
          <h1 style="font-size:23px;margin:10px 0 0;">${escapeHtml(heading)}</h1>
        </div>
        <div style="background:#ffffff;padding:28px;border-radius:0 0 12px 12px;">
          <p style="font-size:16px;margin:0 0 16px;">Hello ${escapeHtml(name)},</p>
          <p style="font-size:15px;line-height:1.6;margin:0;">${escapeHtml(message)}</p>
          ${detailsTable(rows)}
          <p style="font-size:14px;line-height:1.6;color:#475569;margin:0;">${escapeHtml(closing)}</p>
          <p style="font-size:14px;color:#0f172a;margin:24px 0 0;">— The Library Management Team</p>
        </div>
      </div>
    </body>
  </html>
`;

const sendBrevoEmail = async ({ to, toName, subject, htmlContent }) => {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.BREVO_SENDER_EMAIL;
  const senderName = process.env.BREVO_SENDER_NAME;

  if (!apiKey || !senderEmail || !senderName) {
    throw new Error(
      "Brevo email configuration is incomplete; set BREVO_API_KEY, BREVO_SENDER_EMAIL, and BREVO_SENDER_NAME",
    );
  }
  if (!to) {
    throw new Error("Email recipient address is required");
  }

  const response = await fetch(BREVO_EMAIL_URL, {
    method: "POST",
    headers: {
      accept: "application/json",
      "api-key": apiKey,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      sender: { email: senderEmail, name: senderName },
      to: [{ email: to, name: toName }],
      subject: subject.replace(/[\r\n]+/g, " ").trim(),
      htmlContent,
    }),
    signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
  });

  const responseText = await response.text();
  let responseBody;
  try {
    responseBody = responseText ? JSON.parse(responseText) : null;
  } catch {
    responseBody = null;
  }

  if (!response.ok) {
    const details = [responseBody?.code, responseBody?.message]
      .filter(Boolean)
      .join(": ")
      .replace(
        /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
        "[redacted email]",
      )
      .slice(0, 300);
    throw new Error(
      `Brevo email request failed with HTTP ${response.status}${
        details ? `: ${details}` : ""
      }`,
    );
  }

  return { status: response.status, messageId: responseBody?.messageId };
};

const sendNotification = async (event, createMessage) => {
  try {
    const result = await sendBrevoEmail(createMessage());
    console.info(`[Brevo] ${event} notification accepted`, result);
    return { accepted: true, status: result.status };
  } catch (error) {
    console.error(`[Brevo] ${event} notification failed:`, error);
    return {
      accepted: false,
      reason:
        error instanceof Error ? error.message : "Unknown notification error",
    };
  }
};

export const sendBorrowedBookEmail = ({
  to,
  name,
  bookTitle,
  borrowedAt,
  returnAt,
}) =>
  sendNotification("book borrowed", () => ({
    to,
    toName: name,
    subject: `Borrowing confirmed: ${bookTitle}`,
    htmlContent: emailTemplate({
      name,
      heading: "Your borrowing is confirmed",
      message: `You have successfully borrowed "${bookTitle}". We hope you enjoy reading it.`,
      rows: [
        ["Book", bookTitle],
        ["Borrowed on", formatDate(borrowedAt)],
        ["Return by", formatDate(returnAt)],
      ],
      closing: "Please return the book by the deadline shown above.",
    }),
  }));

export const sendReturnedBookEmail = ({
  to,
  name,
  bookTitle,
  returnedAt,
}) =>
  sendNotification("book returned", () => ({
    to,
    toName: name,
    subject: `Return confirmed: ${bookTitle}`,
    htmlContent: emailTemplate({
      name,
      heading: "Your book has been returned",
      message: `"${bookTitle}" has been returned successfully. Thank you.`,
      rows: [
        ["Book", bookTitle],
        ["Returned on", formatDate(returnedAt)],
      ],
      closing: "You are welcome to borrow another book anytime.",
    }),
  }));

export const sendPurchasedBookEmail = ({
  to,
  name,
  bookTitle,
  purchasedAt,
  amount,
  currency,
  orderId,
  paymentId,
}) => {
  return sendNotification("book purchased", () => {
    const rows = [
      ["Book", bookTitle],
      ["Purchased on", formatDate(purchasedAt)],
      ["Amount paid", formatAmount(amount, currency)],
    ];
    if (orderId) rows.push(["Order ID", orderId]);
    if (paymentId) rows.push(["Payment ID", paymentId]);

    return {
      to,
      toName: name,
      subject: `Purchase confirmed: ${bookTitle}`,
      htmlContent: emailTemplate({
        name,
        heading: "Your purchase is confirmed",
        message: `Your purchase of "${bookTitle}" was successful. Thank you for your order.`,
        rows,
        closing: "Your purchase details are included above for your records.",
      }),
    };
  });
};
