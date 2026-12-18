// Loads the two typefaces once (a <link>, so it works whatever order the CSS bundles in).
import "./family.css";

const HREF =
  "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400..800&family=Instrument+Sans:wght@400..700&display=swap";

if (typeof document !== "undefined" && !document.querySelector(`link[href="${HREF}"]`)) {
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = HREF;
  document.head.appendChild(l);
}
