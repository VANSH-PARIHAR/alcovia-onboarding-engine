// Who a message goes to, and which channels can actually reach them right now.
export type Channel = "whatsapp" | "sms" | "email";
export type RecipientType = "parent" | "student" | "cro";

export type Contact = {
  name: string; phone: string | null; email: string | null;
  phoneStatus: string; emailStatus: string;
  channelOrder: Channel[] | null;                 // a parent's own override ("WhatsApp-first"), else null
  window: { tz: string; start: string; end: string } | null; // a parent's own quiet hours, else null
};

export async function getContact(tx: any, type: RecipientType, id: string): Promise<Contact | null> {
  if (type === "parent") {
    const [p] = await tx`SELECT * FROM parents WHERE id = ${id}`;
    if (!p) return null;
    return {
      name: p.name, phone: p.phone, email: p.email, phoneStatus: p.phone_status, emailStatus: p.email_status,
      channelOrder: p.channel_order ?? null,
      window: p.quiet_tz && p.window_start && p.window_end ? { tz: p.quiet_tz, start: p.window_start, end: p.window_end } : null,
    };
  }
  const [r] = type === "student"
    ? await tx`SELECT name, phone, email FROM students WHERE id = ${id}`
    : await tx`SELECT name, phone, email FROM staff WHERE id = ${id}`;
  if (!r) return null;
  return { name: r.name, phone: r.phone, email: r.email, phoneStatus: "ok", emailStatus: "ok", channelOrder: null, window: null };
}

/** Can this channel reach this contact? (A number marked invalid, or an email that bounced, can't.) */
export function usable(ch: Channel, c: Contact): boolean {
  if (ch === "whatsapp") return !!c.phone && c.phoneStatus === "ok";
  if (ch === "sms") return !!c.phone && c.phoneStatus !== "invalid"; // "not on WhatsApp" can still get SMS
  return !!c.email && c.emailStatus === "ok";
}

export function addressFor(ch: Channel, c: Contact): string | null {
  return ch === "email" ? c.email : c.phone;
}
