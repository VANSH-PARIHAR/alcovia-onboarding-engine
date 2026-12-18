// Secure link tokens: 32 random bytes, sent in the link. We store ONLY sha256(token).
// WHY: a lookup table of hashes can't be turned back into working links. (Honest caveat: the mock
// outbox and delivery bodies DO contain the full link text, like a real provider's message log would.)
import { createHash, randomBytes } from "node:crypto";

export type TokenPurpose = "form" | "apk" | "student_session";

export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL ?? "http://localhost:5173";

/** Mint a token for an enrollment. Returns the RAW token (to put in a link); only its hash is saved. */
export async function mintToken(tx: any, enrollmentId: string, purpose: TokenPurpose, expiryDays: number): Promise<string> {
  const token = newToken();
  await tx`
    INSERT INTO link_tokens (token_hash, enrollment_id, purpose, expires_at)
    VALUES (${hashToken(token)}, ${enrollmentId}, ${purpose}, app_now() + make_interval(days => ${expiryDays}))`;
  return token;
}

/** Look a token up. Returns the row (with business-time expiry already evaluated) or null. */
export async function findToken(tx: any, token: string, purpose: TokenPurpose) {
  const [row] = await tx`
    SELECT t.*, (t.expires_at < app_now()) AS expired
      FROM link_tokens t
     WHERE t.token_hash = ${hashToken(token)} AND t.purpose = ${purpose}`;
  return row ?? null;
}

export const formLink = (token: string) => `${PUBLIC_BASE_URL}/form/${token}`;
// The parent opens this on the phone; the page calls GET /api/apk/:token for the (mock) download.
export const apkLink = (token: string) => `${PUBLIC_BASE_URL}/student?t=${token}`;
