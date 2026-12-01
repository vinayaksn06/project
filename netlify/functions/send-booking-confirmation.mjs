import nodemailer from "nodemailer";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400"
};

function jsonResponse(status, value) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" }
  });
}

function supabaseError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function supabaseRequest(baseUrl, anonKey, accessToken, path, options = {}) {
  const headers = {
    apikey: anonKey,
    Authorization: `Bearer ${accessToken}`,
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.prefer ? { Prefer: options.prefer } : {})
  };
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method || "GET",
    headers,
    ...(options.body ? { body: JSON.stringify(options.body) } : {})
  });
  const responseText = await response.text();
  let payload = null;
  if (responseText) {
    try {
      payload = JSON.parse(responseText);
    } catch {
      throw supabaseError("Supabase returned an unreadable response.", response.status);
    }
  }
  if (!response.ok) {
    throw supabaseError("Supabase rejected the email notification request.", response.status);
  }
  return payload;
}

function bookingQuery(bookingId) {
  const query = new URLSearchParams({
    id: `eq.${bookingId}`,
    select: "id,status,event_name,contact_name,contact_email,guest_count,booking_date,starts_at,ends_at,confirmation_email_status,confirmation_email_attempted_at,halls(name)"
  });
  return `/rest/v1/bookings?${query}`;
}

async function getBooking(baseUrl, anonKey, accessToken, bookingId) {
  const rows = await supabaseRequest(baseUrl, anonKey, accessToken, bookingQuery(bookingId));
  return Array.isArray(rows) ? rows[0] || null : null;
}

async function updateEmailStatus(baseUrl, anonKey, accessToken, bookingId, status, extra = {}) {
  const query = new URLSearchParams({
    id: `eq.${bookingId}`,
    confirmation_email_status: "eq.sending",
    select: "id"
  });
  const rows = await supabaseRequest(
    baseUrl,
    anonKey,
    accessToken,
    `/rest/v1/bookings?${query}`,
    {
      method: "PATCH",
      prefer: "return=representation",
      body: {
        confirmation_email_status: status,
        confirmation_email_attempted_at: new Date().toISOString(),
        ...extra
      }
    }
  );
  if (!Array.isArray(rows) || rows.length !== 1) {
    throw new Error("Could not save the booking email notification status.");
  }
}

function confirmationText(booking) {
  const eventDate = new Date(`${booking.booking_date}T12:00:00+05:30`);
  const date = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "full",
    timeZone: "Asia/Kolkata"
  }).format(eventDate);
  const hall = Array.isArray(booking.halls) ? booking.halls[0]?.name : booking.halls?.name;
  const start = String(booking.starts_at).slice(0, 5);
  const end = String(booking.ends_at).slice(0, 5);
  return [
    `Hello ${booking.contact_name || "there"},`,
    "",
    "Your Gatherwell booking request has been confirmed.",
    "",
    `Event: ${booking.event_name}`,
    `Hall: ${hall || "Community hall"}`,
    `Date: ${date}`,
    `Time: ${start}–${end} (India Standard Time)`,
    `Guests: ${booking.guest_count}`,
    "",
    "We look forward to welcoming you. Please reply to this email if you have any questions.",
    "",
    "Gatherwell Community Spaces"
  ].join("\n");
}

export default async function handler(request) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse(405, { error: "Use POST to request a booking confirmation email." });
  }

  const authorization = request.headers.get("authorization") || "";
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return jsonResponse(401, { error: "Sign in as an administrator to send booking emails." });

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(400, { error: "Request body must be valid JSON." });
  }
  if (!body || typeof body.bookingId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.bookingId)) {
    return jsonResponse(400, { error: "A valid booking ID is required." });
  }

  const { SUPABASE_URL, SUPABASE_ANON_KEY, GMAIL_USER, GMAIL_APP_PASSWORD } = process.env;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !GMAIL_USER || !GMAIL_APP_PASSWORD) {
    return jsonResponse(503, { error: "Email service is not configured. Contact the site administrator." });
  }
  let baseUrl;
  try {
    const parsedUrl = new URL(SUPABASE_URL);
    if (parsedUrl.protocol !== "https:") throw new Error("HTTPS is required.");
    baseUrl = parsedUrl.origin;
  } catch {
    return jsonResponse(503, { error: "Supabase email service configuration is invalid." });
  }

  let user;
  try {
    user = await supabaseRequest(baseUrl, SUPABASE_ANON_KEY, accessToken, "/auth/v1/user");
  } catch (error) {
    if (error.status === 401) return jsonResponse(401, { error: "Your session expired. Sign in again." });
    console.error("Booking email authentication lookup failed", error.status || "unknown");
    return jsonResponse(503, { error: "Could not verify your administrator session. Try again shortly." });
  }
  if (!user?.id) return jsonResponse(401, { error: "Your session is invalid. Sign in again." });

  let profileRows;
  let booking;
  try {
    const profileQuery = new URLSearchParams({ id: `eq.${user.id}`, select: "role" });
    [profileRows, booking] = await Promise.all([
      supabaseRequest(baseUrl, SUPABASE_ANON_KEY, accessToken, `/rest/v1/profiles?${profileQuery}`),
      getBooking(baseUrl, SUPABASE_ANON_KEY, accessToken, body.bookingId)
    ]);
  } catch (error) {
    console.error("Booking email authorization or lookup failed", error.status || "unknown");
    return jsonResponse(error.status === 401 ? 401 : 503, {
      error: "Could not verify booking access. Try again shortly."
    });
  }
  if (!Array.isArray(profileRows) || profileRows[0]?.role !== "admin") {
    return jsonResponse(403, { error: "Only an administrator can send booking confirmation emails." });
  }
  if (!booking) return jsonResponse(404, { error: "Booking not found or you do not have permission to view it." });
  if (booking.status !== "confirmed") {
    return jsonResponse(409, { error: "Only confirmed bookings can receive a confirmation email." });
  }
  if (booking.confirmation_email_status === "sent") {
    return jsonResponse(200, { status: "already_sent" });
  }
  let staleAttempt = null;
  if (booking.confirmation_email_status === "sending") {
    const attemptedAt = Date.parse(booking.confirmation_email_attempted_at || "");
    if (Number.isFinite(attemptedAt) && Date.now() - attemptedAt < 5 * 60 * 1000) {
      return jsonResponse(202, { status: "sending" });
    }
    staleAttempt = booking.confirmation_email_attempted_at || null;
  }

  const claimFilters = [
    "confirmation_email_status.eq.not_sent",
    "confirmation_email_status.eq.failed"
  ];
  if (booking.confirmation_email_status === "sending") {
    claimFilters.push(staleAttempt
      ? `and(confirmation_email_status.eq.sending,confirmation_email_attempted_at.eq.${staleAttempt})`
      : "and(confirmation_email_status.eq.sending,confirmation_email_attempted_at.is.null)");
  }

  if (booking.confirmation_email_status !== "sending" &&
      !["not_sent", "failed"].includes(booking.confirmation_email_status)) {
    return jsonResponse(409, { error: "The confirmation email is not ready to send. Try again shortly." });
  }

  const claimQuery = new URLSearchParams({
    id: `eq.${body.bookingId}`,
    status: "eq.confirmed",
    or: `(${claimFilters.join(",")})`,
    select: "id"
  });
  let claimed;
  try {
    claimed = await supabaseRequest(
      baseUrl,
      SUPABASE_ANON_KEY,
      accessToken,
      `/rest/v1/bookings?${claimQuery}`,
      {
        method: "PATCH",
        prefer: "return=representation",
        body: {
          confirmation_email_status: "sending",
          confirmation_email_attempted_at: new Date().toISOString()
        }
      }
    );
  } catch (error) {
    console.error("Booking email claim failed", error.status || "unknown");
    return jsonResponse(503, { error: "Could not queue the confirmation email. Try again shortly." });
  }
  if (!Array.isArray(claimed) || claimed.length !== 1) {
    try {
      const latestStatus = await getBooking(baseUrl, SUPABASE_ANON_KEY, accessToken, body.bookingId);
      if (latestStatus?.confirmation_email_status === "sent") {
        return jsonResponse(200, { status: "already_sent" });
      }
      if (latestStatus?.confirmation_email_status === "sending") {
        return jsonResponse(202, { status: "sending" });
      }
      if (latestStatus?.status !== "confirmed") {
        return jsonResponse(409, { error: "The booking is no longer confirmed." });
      }
    } catch (error) {
      console.error("Booking email claim verification failed", error.status || "unknown");
      return jsonResponse(503, { error: "Could not verify the email queue status. Try again shortly." });
    }
    return jsonResponse(409, { error: "The email notification is not ready to send. Try again shortly." });
  }

  let latestBooking;
  try {
    latestBooking = await getBooking(baseUrl, SUPABASE_ANON_KEY, accessToken, body.bookingId);
    if (!latestBooking || latestBooking.status !== "confirmed") {
      await updateEmailStatus(baseUrl, SUPABASE_ANON_KEY, accessToken, body.bookingId, "not_sent");
      return jsonResponse(409, { error: "The booking is no longer confirmed." });
    }
  } catch (error) {
    console.error("Booking email pre-send check failed", error.status || "unknown");
    return jsonResponse(503, { error: "Could not verify the booking before sending. Try again shortly." });
  }

  const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: {
      user: GMAIL_USER,
      pass: GMAIL_APP_PASSWORD.replace(/\s+/g, "")
    }
  });
  const subjectEvent = String(latestBooking.event_name).replace(/[\r\n]+/g, " ").trim();
  try {
    await transporter.sendMail({
      from: { name: "Gatherwell", address: GMAIL_USER },
      to: latestBooking.contact_email,
      replyTo: GMAIL_USER,
      subject: `Booking confirmed: ${subjectEvent}`,
      text: confirmationText(latestBooking)
    });
  } catch (error) {
    console.error("Gmail booking confirmation send failed", error.code || "SMTP_ERROR");
    try {
      await updateEmailStatus(baseUrl, SUPABASE_ANON_KEY, accessToken, body.bookingId, "failed");
    } catch (statusError) {
      console.error("Could not record the failed Gmail notification", statusError.status || "unknown");
      return jsonResponse(503, { error: "Email delivery failed and the retry status could not be saved." });
    }
    return jsonResponse(502, { error: "Gmail could not send the confirmation email. Check the Gmail app password and retry." });
  }

  try {
    await updateEmailStatus(baseUrl, SUPABASE_ANON_KEY, accessToken, body.bookingId, "sent", {
      confirmation_email_sent_at: new Date().toISOString()
    });
  } catch (error) {
    console.error("Gmail sent, but the booking email status could not be saved", error.status || "unknown");
    return jsonResponse(503, { error: "The email was sent, but its status could not be recorded. Contact support before retrying." });
  }
  return jsonResponse(200, { status: "sent" });
}
