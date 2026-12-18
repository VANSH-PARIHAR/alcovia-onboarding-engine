// Loads the two interface faces once. System fallbacks in tokens.css keep it working offline.
const HREF =
  "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400..800&family=Instrument+Sans:wght@400..700&display=swap";
if (typeof document !== "undefined" && !document.querySelector(`link[data-alcovia-fonts]`)) {
  const pre = document.createElement("link");
  pre.rel = "preconnect";
  pre.href = "https://fonts.gstatic.com";
  pre.crossOrigin = "";
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = HREF;
  l.dataset.alcoviaFonts = "1";
  document.head.append(pre, l);
}
export {};
