const content = document.querySelector("#content");
const modal = document.querySelector("#modal-backdrop");
const passwordModal = document.querySelector("#password-modal-backdrop");
const bookingForm = document.querySelector("#booking-form");
const passwordForm = document.querySelector("#password-form");
const bookingFormMarkup = bookingForm.innerHTML;
const loginScreen = document.querySelector("#login-screen");
const appShell = document.querySelector("#app-shell");
const backendConfig = window.GATHERWELL_SUPABASE || {};
const authRedirectUrl = "https://project-l79q.netlify.app/";
const bookingConfirmationUrl = new URL(".netlify/functions/send-booking-confirmation", authRedirectUrl).toString();
const configuredKey = typeof backendConfig.anonKey === "string" ? backendConfig.anonKey : "";
const keyClaimsServiceRole = (() => {
  if (configuredKey.startsWith("sb_secret_")) return true;
  try {
    const payload = configuredKey.split(".")[1];
    return payload ? JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))).role === "service_role" : false;
  } catch {
    return false;
  }
})();
const hasPublicSupabaseKey = typeof backendConfig.anonKey === "string" &&
  backendConfig.anonKey.length > 20 &&
  !backendConfig.anonKey.includes("YOUR_") &&
  !keyClaimsServiceRole;
const hasSupabaseUrl = typeof backendConfig.url === "string" &&
  backendConfig.url.startsWith("https://") &&
  !backendConfig.url.includes("YOUR_PROJECT_ID");
const supabaseClient = hasSupabaseUrl && hasPublicSupabaseKey && window.supabase
  ? window.supabase.createClient(backendConfig.url, backendConfig.anonKey, {
    auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true }
  })
  : null;
const pageTitles = {
  overview: "Overview",
  bookings: "Bookings",
  "my-bookings": "My bookings",
  availability: "Availability",
  maintenance: "Maintenance",
  records: "Booking records"
};
const venueDateParts = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
}).formatToParts(new Date());
const venueDatePart = (type) => venueDateParts.find((part) => part.type === type).value;
const today = new Date(
  Number(venueDatePart("year")),
  Number(venueDatePart("month")) - 1,
  Number(venueDatePart("day"))
);
today.setHours(0, 0, 0, 0);
const dateOffset = (days) => {
  const date = new Date(today);
  date.setDate(date.getDate() + days);
  return toISO(date);
};
const toISO = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const formatDate = (value, options = {}) =>
  new Date(`${value}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", ...options });
let activePage = "overview";
let weekShift = 0;
let currentUser = null;
let loginRole = "user";
let state = { bookings: [], maintenance: [], availability: [] };
let halls = [];
const hallPhotoFiles = {
  "00000000-0000-4000-8000-000000000001": [
    "photos/shubham meadow/sm1.jpeg",
    "photos/shubham meadow/sm2.jpeg",
    "photos/shubham meadow/sm3.jpeg",
    "photos/shubham meadow/sm4.jpeg",
    "photos/shubham meadow/sm5.jpeg"
  ],
  "00000000-0000-4000-8000-000000000002": [
    "photos/The Finer Side/reference1.jpeg",
    "photos/The Finer Side/reference2.jpeg",
    "photos/The Finer Side/reference3.jpeg",
    "photos/The Finer Side/reference4.jpeg",
    "photos/The Finer Side/reference5.jpeg"
  ],
  "00000000-0000-4000-8000-000000000003": [
    "photos/Shankeraa foundation/sf1.jpeg",
    "photos/Shankeraa foundation/sf2.jpeg",
    "photos/Shankeraa foundation/sf3.jpeg",
    "photos/Shankeraa foundation/sf4.jpeg",
    "photos/Shankeraa foundation/sf5.jpeg"
  ]
};
const esc = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[character]);
function externalUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}
const toast = (message) => {
  const node = document.createElement("div");
  node.className = "toast";
  node.textContent = message;
  document.querySelector("#toast-region").append(node);
  window.setTimeout(() => node.remove(), 3300);
};
const statusTag = (status) => `<span class="status ${esc(status.toLowerCase())}">${esc(status)}</span>`;
const pendingBookings = () => state.bookings.filter((booking) => booking.status === "pending");
const dateHeading = () => today.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

function pageHeading(title, subtitle, action = "") {
  return `<div class="page-heading"><div><p class="eyebrow">${esc(dateHeading()).toUpperCase()}</p><h1>${title}</h1><p>${subtitle}</p></div>${action}</div>`;
}
function statCard(label, value, note, icon) {
  return `<article class="stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon">${icon}</span></div><div class="stat-value">${value}</div><div class="stat-note">${note}</div></article>`;
}
function weekStart() {
  const start = new Date(today);
  start.setDate(start.getDate() - start.getDay() + weekShift * 7);
  return start;
}
function timeParts(value) {
  const parts = value.match(/\d{2}:\d{2}/g);
  if (!parts || parts.length < 2) throw new Error("Choose a valid booking time.");
  return parts;
}
function displayTime(start, end) {
  return `${String(start).slice(0, 5)} – ${String(end).slice(0, 5)}`;
}
function normalizeBooking(row) {
  const hall = row.halls && !Array.isArray(row.halls) ? row.halls.name : "";
  const profile = row.profiles && !Array.isArray(row.profiles) ? row.profiles.full_name : "";
  return {
    id: row.id,
    userId: row.user_id,
    hallId: row.hall_id,
    event: row.event_name,
    contact: row.contact_name || profile || "Community member",
    email: row.contact_email || "",
    hall: hall || halls.find((item) => item.id === row.hall_id)?.name || "Community hall",
    guests: row.guest_count,
    date: row.booking_date,
    time: displayTime(row.starts_at, row.ends_at),
    status: row.status,
    confirmationEmailStatus: row.confirmation_email_status || "not_sent",
    notes: row.notes || ""
  };
}
function normalizeMaintenance(row) {
  return {
    id: row.id,
    hallId: row.hall_id,
    task: row.task_name,
    hall: row.halls?.name || halls.find((item) => item.id === row.hall_id)?.name || "Community hall",
    date: row.booking_date,
    time: displayTime(row.starts_at, row.ends_at),
    status: "Scheduled",
    details: row.details || ""
  };
}
function backendErrorMessage(error) {
  if (error?.code === "23P01") return "That time overlaps another booking or maintenance. Choose a different slot.";
  if (error?.code === "23514") return error.message || "This booking does not meet the hall’s booking rules.";
  if (error?.code === "42501") return "You don’t have permission to make that change.";
  if (error?.code === "email_not_confirmed" || error?.message?.toLowerCase().includes("email not confirmed")) {
    return "Please confirm your email address using the link sent to your inbox before signing in.";
  }
  if (error?.code === "over_email_send_rate_limit") {
    return "The confirmation email was sent too recently. Wait a few minutes, then use it or request it again.";
  }
  if (error?.code === "email_address_invalid") {
    return "Enter a valid email address so Gatherwell can send the confirmation link.";
  }
  if (error?.code === "unexpected_failure" && error?.message?.toLowerCase().includes("confirmation")) {
    return "Gatherwell could not send the confirmation email. Please try again, and check the Supabase email settings if the problem continues.";
  }
  return error?.message || "The request could not be completed. Please try again.";
}
async function refreshData() {
  const start = weekStart();
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  const bookingSelect = "*, halls(name), profiles!bookings_user_id_fkey(full_name)";
  const bookingsQuery = supabaseClient.from("bookings").select(bookingSelect).order("booking_date", { ascending: true });
  if (currentUser.role !== "admin") bookingsQuery.eq("user_id", currentUser.id);

  const queries = [
    supabaseClient.from("halls").select("id,name,capacity,details,location_url,photo_links").eq("is_active", true).order("name"),
    bookingsQuery,
    supabaseClient.rpc("get_public_availability", { p_start_date: toISO(start), p_end_date: toISO(end) }),
    currentUser.role === "admin"
      ? supabaseClient.from("maintenance").select("*, halls(name)").order("booking_date", { ascending: true })
      : Promise.resolve({ data: [], error: null })
  ];
  const [hallResult, bookingResult, availabilityResult, maintenanceResult] = await Promise.all(queries);
  const failed = [hallResult, bookingResult, availabilityResult, maintenanceResult].find((result) => result.error);
  if (failed) throw failed.error;

  halls = hallResult.data;
  state.bookings = bookingResult.data.map(normalizeBooking);
  state.availability = availabilityResult.data;
  state.maintenance = maintenanceResult.data.map(normalizeMaintenance);
}
async function sendBookingConfirmation(bookingId) {
  const { data, error } = await supabaseClient.auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error("Your session expired. Sign in again and retry the notification.");

  const response = await fetch(bookingConfirmationUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${data.session.access_token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ bookingId })
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The email service returned an unreadable response. Check the Netlify function deployment.");
  }
  if (!result || typeof result !== "object") {
    throw new Error("The email service returned an invalid response.");
  }
  if (!response.ok) throw new Error(result.error || "The confirmation email could not be sent.");
  if (!["sent", "already_sent", "sending"].includes(result.status)) {
    throw new Error("The email service did not confirm the notification status.");
  }
  return result.status;
}
async function loadAuthenticatedUser(authUser) {
  const { data: profile, error } = await supabaseClient
    .from("profiles")
    .select("id,full_name,role")
    .eq("id", authUser.id)
    .single();
  if (error) throw error;
  if (!profile || !["admin", "member"].includes(profile.role)) {
    throw new Error("This account does not have a valid Gatherwell role.");
  }
  currentUser = {
    id: profile.id,
    email: authUser.email,
    name: profile.full_name,
    role: profile.role === "admin" ? "admin" : "user",
    label: profile.role === "admin" ? "Hall administrator" : "Community member"
  };
  await refreshData();
}
function showAuthError(message, signup = false) {
  const target = document.querySelector(signup ? "#signup-error" : "#login-error");
  target.textContent = message;
}
function closePasswordModal() {
  passwordModal.hidden = true;
  passwordForm.reset();
  const error = document.querySelector("#password-error");
  error.textContent = "";
  error.hidden = true;
}
function scheduleMarkup(title = "This week at a glance", subtitle = "A little look at what’s happening around the hall.") {
  const start = weekStart();
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return date;
  });
  const range = `${formatDate(toISO(days[0]))} – ${formatDate(toISO(days[6]), { day: "numeric", year: "numeric" })}`;
  const timeLabels = ["9 AM", "12 PM", "3 PM", "6 PM"];
  const columns = days.map((date) => {
    const iso = toISO(date);
    const entries = currentUser?.role === "admin"
      ? state.bookings.filter((booking) => booking.date === iso && ["pending", "confirmed"].includes(booking.status))
      : state.availability.filter((slot) => slot.booking_date === iso && ["pending", "confirmed"].includes(slot.status))
        .map((slot) => ({ ...slot, time: displayTime(slot.starts_at, slot.ends_at) }));
    const maintenance = currentUser?.role === "admin"
      ? state.maintenance.filter((task) => task.date === iso)
      : state.availability.filter((slot) => slot.booking_date === iso && slot.status === "maintenance").map((slot) => ({
        task: "Maintenance",
        time: displayTime(slot.starts_at, slot.ends_at)
      }));
    const rowForTime = (time) => time.startsWith("17") ? 3 : time.startsWith("13") ? 1 : 0;
    const pillsByRow = timeLabels.map(() => []);
    entries.forEach((item) => {
      const row = rowForTime(item.time);
      const eventHall = currentUser?.role === "admin" ? item.hall : halls.find((hall) => hall.id === item.hall_id)?.name;
      const eventLabel = currentUser?.role === "admin" ? item.event : "Reserved";
      const eventTitle = currentUser?.role === "admin" ? `${item.event} · ${item.hall} · ${item.time}` : `Reserved · ${eventHall || "Community hall"}`;
      pillsByRow[row].push(`<div class="event-pill ${currentUser?.role === "admin" && item.status === "pending" ? "orange" : ""}" title="${esc(eventTitle)}">${esc(eventLabel)}</div>`);
    });
    maintenance.forEach((item) => {
      const row = rowForTime(item.time);
      pillsByRow[row].push(`<div class="event-pill blue" title="Maintenance: ${esc(item.task)} · ${esc(item.time)}">${esc(item.task)}</div>`);
    });
    return `<div class="day-column ${iso === dateOffset(0) ? "today" : ""}">${pillsByRow.map((pills) => `<div class="day-cell">${pills.join("")}</div>`).join("")}</div>`;
  }).join("");
  return `<div class="panel"><div class="panel-header"><div><h2 class="panel-title">${title}</h2><p class="panel-subtitle">${subtitle}</p></div><div class="week-controls"><span class="week-label">${range}</span><button class="tiny-button" data-week="-1" aria-label="Previous week">‹</button><button class="tiny-button" data-week="1" aria-label="Next week">›</button></div></div><div class="schedule"><div class="schedule-grid"><div></div>${days.map((date) => `<div class="schedule-head ${date.toDateString() === today.toDateString() ? "today" : ""}">${date.toLocaleDateString("en-US", { weekday: "short" })}<b>${date.getDate()}</b></div>`).join("")}<div class="schedule-times">${timeLabels.map((time) => `<span>${time}</span>`).join("")}</div>${columns}</div><div class="schedule-legend"><span class="legend-item"><i class="legend-dot confirmed"></i> Confirmed</span><span class="legend-item"><i class="legend-dot pending"></i> Awaiting review</span><span class="legend-item"><i class="legend-dot maintenance"></i> Maintenance</span></div></div></div>`;
}
function requestRows(bookings, showActions = true) {
  if (!bookings.length) return `<div class="empty-state"><strong>All caught up!</strong>No booking requests to review right now.</div>`;
  return bookings.map((booking) => `<div class="request-row"><div class="request-date"><small>${new Date(`${booking.date}T12:00:00`).toLocaleDateString("en-US", { month: "short" })}</small><b>${formatDate(booking.date, { day: "numeric" })}</b></div><div class="request-info"><strong>${esc(booking.event)}</strong><span>${esc(booking.contact)} · ${esc(booking.hall)}</span></div>${showActions ? `<div class="request-actions"><button class="mini-action approve" data-action="approve" data-id="${booking.id}" title="Approve request" aria-label="Approve ${esc(booking.event)}">✓</button><button class="mini-action reject" data-action="reject" data-id="${booking.id}" title="Decline request" aria-label="Decline ${esc(booking.event)}">×</button></div>` : statusTag(booking.status)}</div>`).join("");
}
function hallRows() {
  return halls.map((hall, index) => {
    const symbols = ["⌂", "❋", "▧"];
    const occupancy = Math.min(100, state.availability.filter((slot) => slot.hall_id === hall.id && ["pending", "confirmed"].includes(slot.status)).length * 14);
    return `<article class="hall-row"><div class="hall-visual">${symbols[index % symbols.length]}</div><div class="hall-details"><strong>${esc(hall.name)}</strong><span>Community hall · Capacity ${hall.capacity} · ${esc(hall.details)}</span>${hallReferences(hall)}</div><div class="occupancy"><b>${occupancy}%</b><div class="progress-track"><div class="progress-fill" style="width:${occupancy}%"></div></div></article>`;
  }).join("");
}
function hallReferences(hall) {
  const locationUrl = externalUrl(hall.location_url);
  const photoLinks = Array.isArray(hall.photo_links) ? hall.photo_links : [];
  const photoFiles = hallPhotoFiles[hall.id] || [];
  const gallery = photoFiles.length
    ? `<div class="hall-photo-gallery" role="group" aria-label="${esc(hall.name)} venue photos">${photoFiles.map((file, index) => {
      const imageUrl = encodeURI(file);
      return `<a class="hall-photo-link" href="${esc(imageUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Open ${esc(hall.name)} photo ${index + 1} at full size"><img src="${esc(imageUrl)}" alt="${esc(hall.name)} venue photo ${index + 1}" loading="lazy" decoding="async"></a>`;
    }).join("")}</div>`
    : "";
  return `<div class="hall-references">${locationUrl ? `<a class="hall-map-link" href="${esc(locationUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Open ${esc(hall.name)} in Google Maps">Open in Google Maps ↗</a>` : ""}${photoLinks.map((link, index) => {
    const url = externalUrl(link);
    return url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Photo reference ${index + 1} on Maps ↗</a>` : "";
  }).join("")}</div>${gallery}`;
}
function maintenanceRows(items) {
  return items.length ? items.map((item) => `<div class="maintenance-row"><div class="maintenance-marker">⌁</div><div class="maintenance-copy"><strong>${esc(item.task)}</strong><span>${formatDate(item.date)} · ${esc(item.hall)}</span></div>${statusTag(item.status)}</div>`).join("") : `<div class="empty-state"><strong>No upcoming maintenance</strong>Everything is looking good.</div>`;
}
function bookingTable(bookings) {
  if (!bookings.length) return `<div class="empty-state"><strong>No bookings found</strong>Try changing your search or filters.</div>`;
  const isAdmin = currentUser?.role === "admin";
  return `<div class="table-wrap"><table class="data-table"><thead><tr><th>EVENT</th><th>DATE &amp; TIME</th><th>HALL</th>${isAdmin ? "<th>CONTACT</th>" : ""}<th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>${bookings.map((booking) => `<tr><td><strong>${esc(booking.event)}</strong><br><span style="color:#929a94">${booking.guests} guests</span></td><td>${formatDate(booking.date)}<br><span style="color:#929a94">${esc(booking.time)}</span></td><td>${esc(booking.hall)}</td>${isAdmin ? `<td>${esc(booking.contact)}<br><span style="color:#929a94">${esc(booking.email)}</span></td>` : ""}<td>${statusTag(booking.status)}</td><td><div class="table-actions">${isAdmin ? `${booking.status === "pending" ? `<button class="mini-action approve" data-action="approve" data-id="${booking.id}" aria-label="Approve ${esc(booking.event)}">✓</button><button class="mini-action reject" data-action="reject" data-id="${booking.id}" aria-label="Decline ${esc(booking.event)}">×</button>` : ""}${booking.status === "confirmed" && booking.confirmationEmailStatus !== "sent" ? `<button class="mini-action" data-action="send-confirmation-email" data-id="${booking.id}" aria-label="Send confirmation email for ${esc(booking.event)}" title="Send or retry confirmation email">✉</button>` : ""}<button class="mini-action" data-action="edit-booking" data-id="${booking.id}" aria-label="Edit ${esc(booking.event)}" title="Edit booking">✎</button><button class="mini-action reject" data-action="delete-booking" data-id="${booking.id}" aria-label="Delete ${esc(booking.event)}" title="Delete booking">×</button>` : (["pending", "confirmed"].includes(booking.status) && bookingCanCancel(booking) ? `<button class="mini-action reject" data-action="cancel" data-id="${booking.id}" aria-label="Cancel ${esc(booking.event)}" title="Cancel booking">×</button>` : "")}</div></td></tr>`).join("")}</tbody></table></div>`;
}
function bookingCanCancel(booking) {
  const startTime = timeParts(booking.time)[0];
  const nowParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date());
  const venueNow = Object.fromEntries(nowParts.map((part) => [part.type, part.value]));
  const eventStart = `${booking.date}T${startTime}:00`;
  const venueCurrentTime = `${venueNow.year}-${venueNow.month}-${venueNow.day}T${venueNow.hour}:${venueNow.minute}:${venueNow.second}`;
  return eventStart > venueCurrentTime;
}
function renderOverview() {
  const pending = pendingBookings();
  const confirmed = state.bookings.filter((booking) => booking.status === "confirmed").length;
  const thisMonth = state.bookings.filter((booking) => new Date(`${booking.date}T12:00:00`).getMonth() === today.getMonth()).length;
  content.innerHTML = `${pageHeading("A good day to bring people together.", "Here’s what’s happening at your community centre today.", `<button class="button button-primary" data-open-booking><span>＋</span> New booking</button>`)}
    <section class="stats-grid">${statCard("Bookings this month", thisMonth, `<span class="positive">↗ &nbsp;12%</span> from last month`, "▤")}${statCard("Awaiting your review", pending.length, pending.length ? "A quick review keeps things moving" : "You're all caught up", "◷")}${statCard("Confirmed bookings", confirmed, "Across all community spaces", "✓")}${statCard("Spaces in good shape", "3 / 3", "All halls ready to welcome guests", "⌂")}</section>
    <section class="dashboard-grid"><div class="left-column">${scheduleMarkup()}<div class="panel"><div class="panel-header"><div><h2 class="panel-title">Booking requests</h2><p class="panel-subtitle">A few friendly requests waiting for a look.</p></div><button class="text-button" data-go="bookings">View all →</button></div><div class="request-list">${requestRows(pending.slice(0, 4))}</div></div></div>
    <div class="right-column"><div class="panel"><div class="panel-header"><div><h2 class="panel-title">Your community spaces</h2><p class="panel-subtitle">A quick pulse check on each hall.</p></div><button class="text-button" data-go="availability">Details →</button></div><div class="hall-list">${hallRows()}</div></div><div class="panel"><div class="panel-header"><div><h2 class="panel-title">Coming up</h2><p class="panel-subtitle">A little care keeps things running smoothly.</p></div><button class="text-button" data-go="maintenance">All tasks →</button></div><div class="maintenance-list">${maintenanceRows(state.maintenance.filter((item) => item.date >= dateOffset(0)).slice(0, 3))}</div></div></div></section>`;
}
function renderUserOverview() {
  const myBookings = state.bookings;
  const waiting = myBookings.filter((booking) => booking.status === "pending").length;
  const confirmed = myBookings.filter((booking) => booking.status === "confirmed").length;
  content.innerHTML = `${pageHeading(`Welcome, ${esc(currentUser.name.split(" ")[0])}.`, "Ready to bring your community together? Find a space or check your requests.", `<button class="button button-primary" data-open-booking><span>＋</span> Request a booking</button>`)}
    <section class="stats-grid">${statCard("Your bookings", myBookings.length, "Your requests and reservations", "▤")}${statCard("Awaiting a reply", waiting, waiting ? "The hall team will be in touch" : "No requests waiting for review", "◷")}${statCard("Confirmed events", confirmed, "Looking forward to seeing you", "✓")}${statCard("Community spaces", halls.length, "Find the right room for your gathering", "⌂")}</section>
    <section class="dashboard-grid"><div class="left-column"><div class="panel"><div class="panel-header"><div><h2 class="panel-title">Your latest bookings</h2><p class="panel-subtitle">Updates on the gatherings you’ve requested.</p></div><button class="text-button" data-go="my-bookings">View all →</button></div><div class="request-list">${requestRows([...myBookings].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4), false)}</div></div>
    <div class="panel"><div class="panel-header"><div><h2 class="panel-title">Find a space</h2><p class="panel-subtitle">Check which halls may suit your plans.</p></div><button class="text-button" data-go="availability">See availability →</button></div><div class="hall-list">${hallRows()}</div></div></div>
    <div class="right-column"><div class="panel"><div class="panel-header"><div><h2 class="panel-title">A space for every gathering</h2><p class="panel-subtitle">A few of the ways to get together.</p></div></div><div class="maintenance-list">${halls.map((hall, index) => `<div class="maintenance-row"><div class="maintenance-marker">${["⌂", "❋", "▧"][index % 3]}</div><div class="maintenance-copy"><strong>${esc(hall.name)}</strong><span>Capacity ${hall.capacity} · ${esc(hall.details)}</span></div></div>`).join("")}</div></div></div></section>`;
}
function renderBookings() {
  const isUser = currentUser.role === "user";
  const bookings = [...state.bookings].sort((a, b) => b.date.localeCompare(a.date));
  if (isUser) {
    content.innerHTML = `${pageHeading("My bookings", "Your requests and reservations, all in one place.", `<button class="button button-primary" data-open-booking><span>＋</span> Request a booking</button>`)}
      <section class="panel"><div class="panel-header"><div><h2 class="panel-title">Your booking history</h2><p class="panel-subtitle">${bookings.length} requests made with ${esc(currentUser.email)}</p></div></div><div id="booking-table">${bookingTable(bookings)}</div></section>`;
    return;
  }
  content.innerHTML = `${pageHeading("Bookings", "Review requests and keep every gathering on track.", `<button class="button button-primary" data-open-booking><span>＋</span> New booking</button>`)}
    <section class="panel"><div class="panel-header"><div><h2 class="panel-title">All bookings</h2><p class="panel-subtitle">${state.bookings.length} bookings on the calendar</p></div><div class="toolbar"><label class="search-field"><span>⌕</span><input id="booking-search" type="search" placeholder="Search bookings…" aria-label="Search bookings"></label><select class="select-filter" id="booking-filter" aria-label="Filter by status"><option value="all">All statuses</option><option value="pending">Awaiting review</option><option value="confirmed">Confirmed</option><option value="declined">Declined</option><option value="cancelled">Cancelled</option></select></div></div><div id="booking-table">${bookingTable(bookings)}</div></section>`;
}
function renderAvailability() {
  const start = weekStart();
  const dateLabel = `${formatDate(toISO(start))} – ${formatDate(toISO(new Date(start.getTime() + 6 * 86400000)), { day: "numeric", year: "numeric" })}`;
  content.innerHTML = `${pageHeading("Availability", "Find the right space and time for your next community event.", `<div class="date-toolbar"><button class="tiny-button" data-week="-1" aria-label="Previous week">‹</button><span class="week-label">${dateLabel}</span><button class="tiny-button" data-week="1" aria-label="Next week">›</button><button class="button button-quiet" data-week="today">Today</button></div>`)}
    <section class="availability-grid">${halls.map((hall) => {
      const availableDays = Array.from({ length: 7 }, (_, index) => {
        const date = new Date(start);
        date.setDate(start.getDate() + index);
        const iso = toISO(date);
        const bookings = state.availability.filter((slot) => slot.hall_id === hall.id && slot.booking_date === iso && ["pending", "confirmed"].includes(slot.status));
        const maintenance = state.availability.some((slot) => slot.hall_id === hall.id && slot.booking_date === iso && slot.status === "maintenance");
        const fullDay = bookings.some((booking) => booking.starts_at.startsWith("09:00") && booking.ends_at.startsWith("16:00"));
        const status = maintenance ? "Maintenance" : fullDay ? "Booked" : bookings.length ? "Partially booked" : "Available";
        const slotClass = maintenance ? "blocked" : fullDay ? "busy" : bookings.length ? "partial" : "free";
        const detail = currentUser?.role === "admin" ? state.bookings.filter((booking) => booking.hallId === hall.id && booking.date === iso && ["pending", "confirmed"].includes(booking.status)).map((booking) => `${booking.time}: ${booking.event}`).join("; ") : "";
        return `<div class="availability-slot ${slotClass}" title="${esc(detail || (maintenance ? "Scheduled maintenance" : status))}"><span>${date.toLocaleDateString("en-US", { weekday: "short" })}, ${formatDate(iso)}</span><b>${status}</b></div>`;
      }).join("");
      return `<article class="panel availability-card"><div class="availability-top"><strong>${esc(hall.name)}</strong><span class="status confirmed">Capacity ${hall.capacity}</span></div>${hallReferences(hall)}<div class="availability-slots">${availableDays}</div></article>`;
    }).join("")}</section><div style="margin-top:16px">${scheduleMarkup("Weekly schedule", "Confirmed bookings, requests, and maintenance in one view.")}</div>`;
}
function renderMaintenance() {
  const ordered = [...state.maintenance].sort((a, b) => a.date.localeCompare(b.date));
  content.innerHTML = `${pageHeading("Maintenance", "Plan the little fixes and regular care that make a big difference.", `<button class="button button-primary" data-open-maintenance><span>＋</span> Schedule maintenance</button>`)}
    <section class="maintenance-cards">${ordered.map((item) => `<article class="panel task-card"><span class="status ${item.date < dateOffset(0) ? "declined" : "confirmed"}">${item.date < dateOffset(0) ? "Completed" : esc(item.status)}</span><h3>${esc(item.task)}</h3><p>${esc(item.details || "Scheduled hall maintenance.")}</p><div class="task-meta">${esc(item.hall)} &nbsp;·&nbsp; ${formatDate(item.date, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}<br>${esc(item.time)}</div><div class="task-actions"><button class="button button-quiet" data-action="edit-maintenance" data-id="${item.id}">Edit</button><button class="button button-quiet" data-action="delete-maintenance" data-id="${item.id}">Delete</button></div></article>`).join("") || `<div class="panel empty-state"><strong>No maintenance scheduled</strong>Schedule maintenance to keep your halls ready.</div>`}</section>
    <section class="panel"><div class="panel-header"><div><h2 class="panel-title">Upcoming schedule</h2><p class="panel-subtitle">Upcoming work that may affect hall availability.</p></div></div><div class="maintenance-list">${maintenanceRows(ordered.filter((item) => item.date >= dateOffset(0)))}</div></section>`;
}
function renderRecords() {
  const sorted = [...state.bookings].sort((a, b) => b.date.localeCompare(a.date));
  content.innerHTML = `${pageHeading("Booking records", "A searchable history of every request and reservation.", `<div class="toolbar"><label class="search-field"><span>⌕</span><input id="record-search" type="search" placeholder="Search records…" aria-label="Search records"></label><button class="button button-quiet" id="export-records">↓ Export CSV</button></div>`)}
    <section class="panel"><div class="panel-header"><div><h2 class="panel-title">All booking records</h2><p class="panel-subtitle">${sorted.length} records · Includes pending, confirmed, declined, and cancelled bookings</p></div><select class="select-filter" id="record-filter" aria-label="Filter by status"><option value="all">All statuses</option><option value="pending">Awaiting review</option><option value="confirmed">Confirmed</option><option value="declined">Declined</option><option value="cancelled">Cancelled</option></select></div><div id="records-table">${bookingTable(sorted)}</div></section>`;
}
function render() {
  if (!currentUser) {
    loginScreen.hidden = false;
    appShell.hidden = true;
    return;
  }
  loginScreen.hidden = true;
  appShell.hidden = false;
  const isAdmin = currentUser.role === "admin";
  const navItems = isAdmin
    ? [["overview", "◫", "Overview"], ["bookings", "▤", "Bookings"], ["availability", "▦", "Availability"], ["maintenance", "⌁", "Maintenance"], ["records", "☷", "Booking records"]]
    : [["overview", "◫", "Overview"], ["availability", "▦", "Find availability"], ["my-bookings", "▤", "My bookings"]];
  document.querySelector("#workspace-label").textContent = isAdmin ? "ADMIN WORKSPACE" : "COMMUNITY PORTAL";
  document.querySelector("#main-nav").innerHTML = navItems.map(([page, icon, label]) => `<button class="nav-link" data-page="${page}"><span class="nav-icon">${icon}</span> ${label}${page === "bookings" ? `<span class="nav-count" id="nav-pending">${pendingBookings().length}</span>` : ""}</button>`).join("");
  document.querySelector("#profile-name").textContent = currentUser.name;
  document.querySelector("#profile-role").textContent = currentUser.label;
  document.querySelector("#profile-avatar").textContent = currentUser.name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  document.querySelector("#notification-button").hidden = !isAdmin;
  if (!navItems.some(([page]) => page === activePage)) activePage = "overview";
  document.querySelector("#breadcrumb-current").textContent = pageTitles[activePage];
  document.querySelectorAll(".nav-link").forEach((link) => link.classList.toggle("active", link.dataset.page === activePage));
  if (activePage === "overview" && !isAdmin) renderUserOverview();
  else ({ overview: renderOverview, bookings: renderBookings, "my-bookings": renderBookings, availability: renderAvailability, maintenance: renderMaintenance, records: renderRecords })[activePage]();
}
async function changeBookingStatus(id, status) {
  if (!currentUser || (currentUser.role !== "admin" && status !== "cancelled")) return;
  if (status === "cancelled" && !window.confirm("Cancel this booking request?")) return;
  const previousBooking = state.bookings.find((booking) => booking.id === id);
  const { error } = await supabaseClient.from("bookings").update({ status }).eq("id", id);
  if (error) throw error;
  let emailStatus = null;
  let emailError = null;
  if (status === "confirmed" && previousBooking?.status !== "confirmed") {
    try {
      emailStatus = await sendBookingConfirmation(id);
    } catch (error) {
      emailError = error;
    }
  }
  await refreshData();
  render();
  if (emailError) {
    toast(`Booking approved, but its confirmation email was not sent: ${emailError.message}`);
  } else if (emailStatus === "sent") {
    toast("Booking approved and confirmation email sent to the requester.");
  } else if (emailStatus === "already_sent") {
    toast("Booking approved. Its confirmation email was already sent.");
  } else if (emailStatus === "sending") {
    toast("Booking approved. Its confirmation email is already being sent.");
  } else {
    toast(status === "cancelled" ? "Your booking was cancelled." : `Booking ${status === "confirmed" ? "approved" : "declined"}.`);
  }
}
function openBooking() {
  bookingForm.innerHTML = bookingFormMarkup;
  bookingForm.reset();
  bookingForm.dataset.mode = "booking";
  delete bookingForm.dataset.id;
  bookingForm.elements.hall.innerHTML = halls.map((hall) => `<option value="${esc(hall.id)}">${esc(hall.name)}</option>`).join("");
  bookingForm.elements.date.value = dateOffset(1);
  if (currentUser?.role === "user") {
    bookingForm.elements.contact.value = currentUser.name;
    bookingForm.elements.contact.readOnly = true;
    bookingForm.elements.email.value = currentUser.email;
    bookingForm.elements.email.readOnly = true;
  } else {
    bookingForm.elements.contact.readOnly = false;
    bookingForm.elements.email.readOnly = false;
  }
  document.querySelector("#modal-eyebrow").textContent = "NEW REQUEST";
  document.querySelector("#modal-title").textContent = "Create a booking";
  document.querySelector("#submit-label").textContent = "Send booking request";
  modal.hidden = false;
  bookingForm.elements.event.focus();
}
function openBookingEdit(booking) {
  if (currentUser?.role !== "admin") return;
  const [startsAt, endsAt] = timeParts(booking.time);
  bookingForm.dataset.mode = "edit-booking";
  bookingForm.dataset.id = booking.id;
  bookingForm.innerHTML = `<div class="form-grid"><label class="form-field full">Event name<input name="event" required maxlength="160" value="${esc(booking.event)}"></label><label class="form-field">Contact person<input name="contact" required maxlength="120" value="${esc(booking.contact)}"></label><label class="form-field">Email address<input name="email" type="email" required value="${esc(booking.email)}"></label><label class="form-field">Hall<select name="hall">${halls.map((hall) => `<option value="${esc(hall.id)}" ${hall.id === booking.hallId ? "selected" : ""}>${esc(hall.name)}</option>`).join("")}</select></label><label class="form-field">Guest count<input name="guests" type="number" min="1" required value="${booking.guests}"></label><label class="form-field">Date<input name="date" type="date" required value="${esc(booking.date)}"></label><label class="form-field">Start time<input name="startsAt" type="time" required value="${esc(startsAt)}"></label><label class="form-field">End time<input name="endsAt" type="time" required value="${esc(endsAt)}"></label><label class="form-field">Status<select name="status"><option value="pending" ${booking.status === "pending" ? "selected" : ""}>Pending</option><option value="confirmed" ${booking.status === "confirmed" ? "selected" : ""}>Confirmed</option><option value="declined" ${booking.status === "declined" ? "selected" : ""}>Declined</option><option value="cancelled" ${booking.status === "cancelled" ? "selected" : ""}>Cancelled</option></select></label><label class="form-field full">Notes<textarea name="notes" rows="3">${esc(booking.notes)}</textarea></label></div><div class="modal-actions"><button type="button" class="button button-quiet close-modal">Cancel</button><button type="submit" class="button button-primary"><span id="submit-label">Save booking</span><span>→</span></button></div>`;
  document.querySelector("#modal-eyebrow").textContent = "BOOKING MANAGEMENT";
  document.querySelector("#modal-title").textContent = "Edit booking";
  modal.hidden = false;
  bookingForm.elements.event.focus();
}
function openMaintenance(item = null) {
  if (currentUser?.role !== "admin") return;
  bookingForm.reset();
  bookingForm.dataset.mode = item ? "edit-maintenance" : "maintenance";
  if (item) bookingForm.dataset.id = item.id;
  else delete bookingForm.dataset.id;
  document.querySelector("#modal-eyebrow").textContent = "HALL CARE";
  document.querySelector("#modal-title").textContent = item ? "Edit maintenance" : "Schedule maintenance";
  bookingForm.innerHTML = `<div class="form-grid"><label class="form-field full">Task name<input name="event" required maxlength="160" placeholder="e.g. Annual fire alarm check" value="${esc(item?.task || "")}"></label><label class="form-field">Hall<select name="hall">${halls.map((hall) => `<option value="${esc(hall.id)}" ${hall.id === item?.hallId ? "selected" : ""}>${esc(hall.name)}</option>`).join("")}</select></label><label class="form-field">Date<input name="date" type="date" required value="${esc(item?.date || dateOffset(1))}"></label><label class="form-field">Start time<input name="startsAt" type="time" required value="${esc(item ? timeParts(item.time)[0] : "09:00")}"></label><label class="form-field">End time<input name="endsAt" type="time" required value="${esc(item ? timeParts(item.time)[1] : "12:00")}"></label><label class="form-field full">Details<textarea name="notes" rows="3" placeholder="Optional details">${esc(item?.details || "")}</textarea></label></div><div class="modal-actions"><button type="button" class="button button-quiet close-modal">Cancel</button><button type="submit" class="button button-primary"><span>${item ? "Save changes" : "Add maintenance task"}</span><span>→</span></button></div>`;
  modal.hidden = false;
  bookingForm.elements.event.focus();
}
function filterBookings(searchId, filterId, outputId, records = false) {
  const query = document.querySelector(`#${searchId}`)?.value.toLowerCase().trim() || "";
  const status = document.querySelector(`#${filterId}`)?.value || "all";
  const matches = state.bookings.filter((booking) => {
    const haystack = `${booking.event} ${booking.contact} ${booking.email} ${booking.hall}`.toLowerCase();
    return haystack.includes(query) && (status === "all" || booking.status === status);
  });
  if (records) matches.sort((a, b) => b.date.localeCompare(a.date));
  document.querySelector(`#${outputId}`).innerHTML = bookingTable(matches);
}
function exportCsv() {
  const rows = [["Event", "Date", "Time", "Hall", "Contact", "Email", "Guests", "Status"], ...state.bookings.map((booking) => [booking.event, booking.date, booking.time, booking.hall, booking.contact, booking.email, booking.guests, booking.status])];
  const csv = rows.map((row) => row.map((field) => `"${String(field ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  link.download = "gatherwell-booking-records.csv";
  link.click();
  URL.revokeObjectURL(link.href);
  toast("Your booking records are ready to download.");
}
function showSignup(show) {
  document.querySelector("#login-form").hidden = show;
  document.querySelector("#signup-form").hidden = !show;
  document.querySelector("#role-options").hidden = show;
  document.querySelector("#signup-switch").hidden = show;
  document.querySelector("#login-switch").hidden = !show;
  document.querySelector(".login-form-wrap > .eyebrow").textContent = show ? "JOIN YOUR COMMUNITY" : "WELCOME TO GATHERWELL";
  document.querySelector(".login-form-wrap h2").textContent = show
    ? "Create your account"
    : loginRole === "admin" ? "Admin sign in" : "Sign in to your space";
  document.querySelector(".login-intro").textContent = show
    ? "Create an account to request and manage your hall bookings."
    : loginRole === "admin"
      ? "Use an administrator account to manage the community spaces."
      : "Sign in to manage your hall bookings.";
  document.querySelector("#login-error").textContent = "";
  document.querySelector("#signup-error").textContent = "";
  if (show) document.querySelector("#signup-name").focus();
  else document.querySelector("#login-email").focus();
}

document.addEventListener("click", async (event) => {
  const target = event.target.closest("button");
  if (!target) return;
  if (target.matches("[data-login-role]")) {
    loginRole = target.dataset.loginRole;
    document.querySelectorAll("[data-login-role]").forEach((option) => {
      const selected = option === target;
      option.classList.toggle("selected", selected);
      option.setAttribute("aria-pressed", selected ? "true" : "false");
    });
    document.querySelector(".login-form-wrap h2").textContent =
      loginRole === "admin" ? "Admin sign in" : "Sign in to your space";
    document.querySelector(".login-intro").textContent =
      loginRole === "admin"
        ? "Use an administrator account to manage the community spaces."
        : "Sign in to manage your hall bookings.";
    showAuthError("");
  } else if (target.matches(".nav-link")) {
    activePage = target.dataset.page;
    document.querySelector("#sidebar").classList.remove("open");
    render();
  } else if (target.dataset.go) {
    activePage = target.dataset.go;
    render();
  } else if (target.hasAttribute("data-open-booking")) {
    openBooking();
  } else if (target.hasAttribute("data-open-maintenance")) {
    openMaintenance();
  } else if (target.dataset.action === "edit-booking") {
    const booking = state.bookings.find((item) => item.id === target.dataset.id);
    if (booking) openBookingEdit(booking);
  } else if (target.dataset.action === "delete-booking") {
    if (currentUser?.role !== "admin" || !window.confirm("Permanently delete this booking?")) return;
    try {
      const { error } = await supabaseClient.from("bookings").delete().eq("id", target.dataset.id);
      if (error) throw error;
      await refreshData();
      render();
      toast("Booking deleted.");
    } catch (error) {
      toast(backendErrorMessage(error));
    }
  } else if (target.dataset.action === "send-confirmation-email") {
    if (currentUser?.role !== "admin") return;
    target.disabled = true;
    let emailStatus;
    try {
      emailStatus = await sendBookingConfirmation(target.dataset.id);
    } catch (error) {
      toast(`Confirmation email was not sent: ${error.message}`);
      target.disabled = false;
      return;
    }
    try {
      await refreshData();
      render();
    } catch (error) {
      toast(`The email status could not be refreshed: ${backendErrorMessage(error)}`);
      return;
    }
    toast(emailStatus === "sent"
      ? "Confirmation email sent to the requester."
      : emailStatus === "already_sent"
        ? "This booking's confirmation email was already sent."
        : "The confirmation email is already being sent.");
  } else if (target.dataset.action === "edit-maintenance") {
    const item = state.maintenance.find((task) => task.id === target.dataset.id);
    if (item) openMaintenance(item);
  } else if (target.dataset.action === "delete-maintenance") {
    if (currentUser?.role !== "admin" || !window.confirm("Permanently delete this maintenance task?")) return;
    try {
      const { error } = await supabaseClient.from("maintenance").delete().eq("id", target.dataset.id);
      if (error) throw error;
      await refreshData();
      render();
      toast("Maintenance task deleted.");
    } catch (error) {
      toast(backendErrorMessage(error));
    }
  } else if (target.dataset.action === "approve" || target.dataset.action === "reject" || target.dataset.action === "cancel") {
    const status = target.dataset.action === "approve" ? "confirmed" : target.dataset.action === "reject" ? "declined" : "cancelled";
    try {
      await changeBookingStatus(target.dataset.id, status);
    } catch (error) {
      toast(backendErrorMessage(error));
    }
  } else if (target.dataset.action === "details") {
    const booking = state.bookings.find((item) => item.id === target.dataset.id);
    if (booking) toast(`${booking.event} · ${booking.contact} · ${booking.guests} guests`);
  } else if (target.dataset.week === "today" || target.dataset.week) {
    weekShift = target.dataset.week === "today" ? 0 : weekShift + Number(target.dataset.week);
    try {
      await refreshData();
      render();
    } catch (error) {
      toast(backendErrorMessage(error));
    }
  } else if (target.id === "export-records") {
    if (currentUser?.role === "admin") exportCsv();
  } else if (target.id === "change-password-button") {
    passwordForm.reset();
    document.querySelector("#password-error").textContent = "";
    document.querySelector("#password-error").hidden = true;
    passwordModal.hidden = false;
    passwordForm.elements.currentPassword.focus();
  } else if (target.matches(".close-password-modal")) {
    closePasswordModal();
  } else if (target.matches(".close-modal")) {
    modal.hidden = true;
  } else if (target.id === "notification-button") {
    if (currentUser?.role === "admin") {
      toast(`${pendingBookings().length} booking request${pendingBookings().length === 1 ? "" : "s"} awaiting review.`);
    }
  } else if (target.id === "profile-button") {
    target.disabled = true;
    const { error } = await supabaseClient.auth.signOut();
    target.disabled = false;
    if (error) {
      toast(backendErrorMessage(error));
      return;
    }
    currentUser = null;
    state = { bookings: [], maintenance: [], availability: [] };
    halls = [];
    activePage = "overview";
    document.querySelector("#login-form").reset();
    document.querySelector("#signup-form").reset();
    showSignup(false);
    render();
  }
});
document.addEventListener("input", (event) => {
  if (event.target.id === "booking-search") filterBookings("booking-search", "booking-filter", "booking-table");
  if (event.target.id === "record-search") filterBookings("record-search", "record-filter", "records-table", true);
});
document.addEventListener("change", (event) => {
  if (event.target.id === "booking-filter") filterBookings("booking-search", "booking-filter", "booking-table");
  if (event.target.id === "record-filter") filterBookings("record-search", "record-filter", "records-table", true);
});
bookingForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentUser || !supabaseClient) return;
  const data = Object.fromEntries(new FormData(bookingForm));
  const [startsAt, endsAt] = data.startsAt && data.endsAt
    ? [data.startsAt, data.endsAt]
    : timeParts(data.time);
  const submitButton = bookingForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  const mode = bookingForm.dataset.mode;
  if (mode === "maintenance" || mode === "edit-maintenance") {
    if (currentUser.role !== "admin") {
      submitButton.disabled = false;
      return;
    }
    try {
      const maintenanceEntry = {
        hall_id: data.hall,
        task_name: data.event.trim(),
        details: data.notes.trim(),
        booking_date: data.date,
        starts_at: startsAt,
        ends_at: endsAt
      };
      const { error } = mode === "edit-maintenance"
        ? await supabaseClient.from("maintenance").update(maintenanceEntry).eq("id", bookingForm.dataset.id)
        : await supabaseClient.from("maintenance").insert({ ...maintenanceEntry, created_by: currentUser.id });
      if (error) throw error;
      await refreshData();
      modal.hidden = true;
      activePage = "maintenance";
      render();
      toast(mode === "edit-maintenance" ? "Maintenance task updated." : "Maintenance has been added to the shared schedule.");
    } catch (error) {
      toast(backendErrorMessage(error));
    } finally {
      submitButton.disabled = false;
    }
  } else {
    if (mode === "edit-booking" && currentUser.role !== "admin") {
      submitButton.disabled = false;
      return;
    }
    try {
      const bookingEntry = {
        hall_id: data.hall,
        event_name: data.event.trim(),
        contact_name: mode === "edit-booking" || currentUser.role === "admin" ? data.contact.trim() : currentUser.name,
        contact_email: mode === "edit-booking" || currentUser.role === "admin" ? data.email.trim() : currentUser.email,
        guest_count: Number(data.guests),
        booking_date: data.date,
        starts_at: startsAt,
        ends_at: endsAt,
        status: mode === "edit-booking" ? data.status : "pending",
        notes: data.notes.trim()
      };
      const previousBooking = mode === "edit-booking"
        ? state.bookings.find((booking) => booking.id === bookingForm.dataset.id)
        : null;
      const { error } = mode === "edit-booking"
        ? await supabaseClient.from("bookings").update(bookingEntry).eq("id", bookingForm.dataset.id)
        : await supabaseClient.from("bookings").insert({ ...bookingEntry, user_id: currentUser.id });
      if (error) throw error;
      let emailStatus = null;
      let emailError = null;
      if (mode === "edit-booking" && data.status === "confirmed" && previousBooking?.status !== "confirmed") {
        try {
          emailStatus = await sendBookingConfirmation(bookingForm.dataset.id);
        } catch (error) {
          emailError = error;
        }
      }
      await refreshData();
      modal.hidden = true;
      render();
      if (emailError) {
        toast(`Booking saved as confirmed, but its confirmation email was not sent: ${emailError.message}`);
      } else if (emailStatus === "sent") {
        toast("Booking confirmed and email sent to the requester.");
      } else if (emailStatus === "already_sent") {
        toast("Booking updated. Its confirmation email was already sent.");
      } else if (emailStatus === "sending") {
        toast("Booking confirmed. Its confirmation email is already being sent.");
      } else {
        toast(mode === "edit-booking" ? "Booking updated." : "Booking request sent. It’s waiting for the hall administrator’s approval.");
      }
    } catch (error) {
      toast(backendErrorMessage(error));
    } finally {
      submitButton.disabled = false;
    }
  }
});
document.querySelector("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabaseClient) return;
  const email = document.querySelector("#login-email").value.trim().toLowerCase();
  const password = document.querySelector("#login-password").value;
  const submitButton = event.currentTarget.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  showAuthError("");
  try {
    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) throw error;
    await loadAuthenticatedUser(data.user);
    if ((loginRole === "admin" && currentUser.role !== "admin") ||
        (loginRole === "user" && currentUser.role !== "user")) {
      const message = loginRole === "admin"
        ? "This account is not authorized for administrator access."
        : "Use the Administrator option to sign in with an administrator account.";
      await supabaseClient.auth.signOut();
      currentUser = null;
      showAuthError(message);
      return;
    }
    render();
  } catch (error) {
    currentUser = null;
    showAuthError(backendErrorMessage(error));
  } finally {
    submitButton.disabled = false;
  }
});
passwordForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentUser || !supabaseClient) return;
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form));
  const errorMessage = document.querySelector("#password-error");
  errorMessage.textContent = "";
  errorMessage.hidden = true;
  if (data.newPassword !== data.confirmPassword) {
    errorMessage.textContent = "Your new passwords don’t match. Please try again.";
    errorMessage.hidden = false;
    passwordForm.elements.confirmPassword.focus();
    return;
  }
  if (data.currentPassword === data.newPassword) {
    errorMessage.textContent = "Choose a new password that is different from your current password.";
    errorMessage.hidden = false;
    passwordForm.elements.newPassword.focus();
    return;
  }

  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    const { error: verificationError } = await supabaseClient.auth.signInWithPassword({
      email: currentUser.email,
      password: data.currentPassword
    });
    if (verificationError) throw new Error("The current password is incorrect. Please try again.");
    const { error } = await supabaseClient.auth.updateUser({ password: data.newPassword });
    if (error) throw error;
    closePasswordModal();
    toast("Your password has been updated.");
  } catch (error) {
    errorMessage.textContent = backendErrorMessage(error);
    errorMessage.hidden = false;
  } finally {
    submitButton.disabled = false;
  }
});
document.querySelector("#show-signup").addEventListener("click", () => showSignup(true));
document.querySelector("#show-login").addEventListener("click", () => showSignup(false));
document.querySelector("#signup-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabaseClient) return;
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form));
  const email = data.email.trim().toLowerCase();
  const name = data.name.trim();
  if (data.password !== data.confirmPassword) {
    showAuthError("Your passwords don’t match. Please try again.", true);
    document.querySelector("#signup-confirm-password").focus();
    return;
  }
  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  showAuthError("", true);
  try {
    const { data: result, error } = await supabaseClient.auth.signUp({
      email,
      password: data.password,
      options: {
        data: { full_name: name },
        emailRedirectTo: authRedirectUrl
      }
    });
    if (error) throw error;
    form.reset();
    if (result.session && result.user) {
      await loadAuthenticatedUser(result.user);
      render();
      toast("Your Gatherwell account is ready.");
    } else {
      showAuthError("Check your email for the confirmation link, then return here to sign in.", true);
    }
  } catch (error) {
    showAuthError(backendErrorMessage(error), true);
  } finally {
    submitButton.disabled = false;
  }
});
document.querySelector("#mobile-menu").addEventListener("click", () => document.querySelector("#sidebar").classList.toggle("open"));
modal.addEventListener("click", (event) => {
  if (event.target === modal) modal.hidden = true;
});
passwordModal.addEventListener("click", (event) => {
  if (event.target === passwordModal) closePasswordModal();
});

async function startApp() {
  if (!supabaseClient) {
    const notice = document.querySelector("#backend-notice");
    notice.hidden = false;
    notice.textContent = window.supabase
      ? "Add your Supabase project URL and public anon key to supabase-config.js to enable sign-in and bookings."
      : "Could not load the Supabase client. Connect to the internet, reload, and check the CDN connection.";
    document.querySelectorAll("#login-form button, #signup-form button, #show-signup, #show-login").forEach((button) => {
      button.disabled = true;
    });
    render();
    return;
  }

  const { data, error } = await supabaseClient.auth.getSession();
  if (error) {
    showAuthError(backendErrorMessage(error));
    render();
    return;
  }
  if (data.session) {
    try {
      await loadAuthenticatedUser(data.session.user);
    } catch (profileError) {
      await supabaseClient.auth.signOut();
      currentUser = null;
      showAuthError(backendErrorMessage(profileError));
    }
  }
  render();
}

startApp().catch((error) => {
  console.error("Gatherwell could not start.", error);
  showAuthError(backendErrorMessage(error));
  render();
});
