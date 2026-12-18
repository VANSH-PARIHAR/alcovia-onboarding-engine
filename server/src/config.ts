// Runtime config. Development keeps the demo friction-free; production fails closed.
export const IS_PROD = process.env.NODE_ENV === "production";

function required(name: string, devDefault: string): string {
  const v = process.env[name];
  if (v) return v;
  if (IS_PROD) throw new Error(`${name} must be set in production`); // never run prod on a guessable secret
  return devDefault;
}

export const WEBHOOK_SECRET = required("RAZORPAY_WEBHOOK_SECRET", "dev_webhook_secret");
// Admin API token. Optional in development (admin sign-in is mocked for the demo), required in production.
export const ADMIN_TOKEN = IS_PROD ? required("ADMIN_TOKEN", "") : process.env.ADMIN_TOKEN;
// Demo controls (fast-forward clock, simulated payments, reset, manual tick) exist only outside production.
export const DEMO_ENABLED = !IS_PROD || process.env.ALLOW_DEMO === "1";
