import { Hono } from "hono";
import { ADMIN_TOKEN, DEMO_ENABLED } from "./config";
import { publicRoutes } from "./routes/public";   // webhook, parent form, apk link, student login
import { adminRoutes } from "./routes/admin";     // everything under /api/admin
import { studentRoutes } from "./routes/student"; // Stage 5 onboarding + Stage 6 study log

export const app = new Hono();
app.get("/api/health", (c) => c.json({ ok: true }));

// Demo-only endpoints (time travel, simulated payments, reset, manual tick) are switched off in production.
const demoOnly = ["/api/admin/demo/*", "/api/admin/clock/advance", "/api/admin/clock/jump-next", "/api/admin/clock/jump-ist", "/api/internal/*"];
for (const path of demoOnly) {
  app.use(path, async (c, next) => (DEMO_ENABLED ? next() : c.json({ error: "demo endpoints are disabled in production" }, 404)));
}

// Admin API: a bearer token when ADMIN_TOKEN is set (always in production). SSO + roles would replace this in v2.
app.use("/api/admin/*", async (c, next) => {
  if (!ADMIN_TOKEN) return next();
  const given = c.req.header("authorization")?.replace(/^Bearer\s+/i, "");
  return given === ADMIN_TOKEN ? next() : c.json({ error: "unauthorized" }, 401);
});

app.route("/", publicRoutes);
app.route("/", adminRoutes);
app.route("/", studentRoutes);
