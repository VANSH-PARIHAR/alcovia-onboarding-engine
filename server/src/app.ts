import { Hono } from "hono";
import { publicRoutes } from "./routes/public";   // webhook, parent form, apk link, student login
import { adminRoutes } from "./routes/admin";     // everything under /api/admin
import { studentRoutes } from "./routes/student"; // Stage 5 onboarding + Stage 6 study log

export const app = new Hono();
app.get("/api/health", (c) => c.json({ ok: true }));
app.route("/", publicRoutes);
app.route("/", adminRoutes);
app.route("/", studentRoutes);
