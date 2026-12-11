const woodLight = {
  backgroundColor: "#e7bd8f",
  backgroundImage: "repeating-linear-gradient(8deg, transparent 0 11px, rgba(115,68,39,.055) 12px, transparent 14px), linear-gradient(135deg,#f0d1a6,#dfad79)",
};
const woodDark = {
  backgroundColor: "#b86d40",
  backgroundImage: "repeating-linear-gradient(174deg, transparent 0 10px, rgba(72,37,20,.08) 11px, transparent 13px), linear-gradient(135deg,#c67c49,#aa5c32)",
};

export function getBoardTheme(theme = "wood") {
  return theme === "classic"
    ? { light: { backgroundColor: "#dce7d8" }, dark: { backgroundColor: "#54786c" }, frame: "#111a18" }
    : { light: woodLight, dark: woodDark, frame: "#211e1d" };
}
