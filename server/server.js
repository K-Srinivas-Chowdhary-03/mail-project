require("dotenv").config();
const express = require("express");
const cors = require("cors");
const { google } = require("googleapis");

const app = express();

app.use(
  cors({
    origin: process.env.FRONTEND_URL,
    credentials: true,
  })
);

const {
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  GOOGLE_REDIRECT_URI,
  PORT = 5000,
} = process.env;

const oAuth2Client = new google.auth.OAuth2(
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  GOOGLE_REDIRECT_URI
);

// Parse domains env -> ["amazon.in", "vodafone.com", ...]
const COMPANY_DOMAINS = (process.env.COMPANY_DOMAINS || "")
  .split(",")
  .map((d) => d.trim())
  .filter(Boolean);

// Utility: Gmail base64url decode
function decodeB64Url(data) {
  if (!data) return "";
  const s = data.replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 ? 4 - (s.length % 4) : 0;
  return Buffer.from(s + "=".repeat(pad), "base64").toString("utf8");
}

function extractTextFromPayload(payload) {
  let text = "";

  function walk(part) {
    if (!part) return;
    if (part.mimeType === "text/plain" && part.body?.data) {
      text += decodeB64Url(part.body.data) + "\n";
    } else if (part.mimeType === "text/html" && part.body?.data) {
      // Fallback: strip HTML to text
      const html = decodeB64Url(part.body.data);
      const stripped = html.replace(/<[^>]*>/g, " ");
      text += stripped + "\n";
    }
    if (part.parts) part.parts.forEach(walk);
  }

  walk(payload);
  return text.trim();
}

// Regexes for bill parsing
const amountRegex =
  /(?:₹|Rs\.?|INR|\$)\s*([0-9]{1,3}(?:[, ]?[0-9]{2,3})*(?:\.[0-9]{1,2})?)/i;
const dateRegex =
  /\b(\d{1,2}[\/-]\d{1,2}[\/-]\d{4}|\d{4}[\/-]\d{1,2}[\/-]\d{1,2}|\d{1,2}\s(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s\d{4})\b/i;

// 1) Get Google OAuth URL
app.get("/auth", (req, res) => {
  const url = oAuth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: ["https://www.googleapis.com/auth/gmail.readonly"],
  });
  res.json({ url });
});

// 2) OAuth callback
app.get("/oauth2callback", async (req, res) => {
  try {
    const { code } = req.query;
    const { tokens } = await oAuth2Client.getToken(code);
    oAuth2Client.setCredentials(tokens);
    // Pass tokens to frontend (demo approach). For production, use a server session or DB.
    const redirect = `${process.env.FRONTEND_URL}/dashboard?token=${encodeURIComponent(
      JSON.stringify(tokens)
    )}`;
    res.redirect(redirect);
  } catch (e) {
    console.error(e);
    res.status(500).send("OAuth error");
  }
});

// 3) Dashboard data route (Bills, Jobs, Others)
app.get("/dashboard-data", async (req, res) => {
  try {
    const tokens = JSON.parse(req.query.token);
    oAuth2Client.setCredentials(tokens);
    const gmail = google.gmail({ version: "v1", auth: oAuth2Client });

    // Build queries
    const domainClause = COMPANY_DOMAINS.map((d) => `from:${d}`).join(" OR ");
    const billsQuery = `is:unread (${domainClause}) (bill OR invoice OR "payment due" OR "due date")`;
    const jobsQuery =
      'is:unread (subject:"job offer" OR subject:"congratulations" OR subject:"selected" OR subject:"opportunity" OR subject:"hired" OR subject:"interview" OR "we are pleased to")';
    const othersQuery = `is:unread (${domainClause}) -subject:bill -subject:invoice -subject:payment -subject:"payment due"`;

    // Fetch lists
    const [billsList, jobsList, othersList] = await Promise.all([
      gmail.users.messages.list({ userId: "me", q: billsQuery, maxResults: 50 }),
      gmail.users.messages.list({ userId: "me", q: jobsQuery, maxResults: 50 }),
      gmail.users.messages.list({ userId: "me", q: othersQuery, maxResults: 50 }),
    ]);

    // Extract details
    const bills = await extractMessages(gmail, billsList.data.messages || [], true);
    const jobs = await extractMessages(gmail, jobsList.data.messages || [], false);
    const others = await extractMessages(gmail, othersList.data.messages || [], false);

    // Deduplicate by id across categories (if any overlap)
    const seen = new Set();
    const uniq = (arr) =>
      arr.filter((m) => (seen.has(m.id) ? false : seen.add(m.id)));

    res.json({
      bills: uniq(bills),
      jobs: uniq(jobs),
      others: uniq(others),
      counts: {
        bills: bills.length,
        jobs: jobs.length,
        others: others.length,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch dashboard data" });
  }
});

async function extractMessages(gmail, list, parseBills) {
  const results = [];
  for (const item of list) {
    const m = await gmail.users.messages.get({
      userId: "me",
      id: item.id,
      format: "full",
    });

    const headers = m.data.payload?.headers || [];
    const subject = headers.find((h) => h.name === "Subject")?.value || "No Subject";
    const from = headers.find((h) => h.name === "From")?.value || "Unknown Sender";
    const bodyText = extractTextFromPayload(m.data.payload);
    const date = new Date(Number(m.data.internalDate));

    let amountDue, dueDate;
    if (parseBills) {
      amountDue = (bodyText.match(amountRegex) || [])[0] || "Not Found";
      dueDate = (bodyText.match(dateRegex) || [])[0] || "Not Found";
    }

    results.push({
      id: m.data.id,
      subject,
      from,
      snippet: m.data.snippet,
      date,
      ...(parseBills ? { amountDue, dueDate } : {}),
    });
  }
  return results;
}

app.listen(PORT, () => {
  console.log(`Backend running on http://localhost:${PORT}`);
});
