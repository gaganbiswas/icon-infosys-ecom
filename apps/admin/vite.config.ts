import { BRAND } from "@icon/shared/brand";
import brand from "@icon/ui/tokens/brand.json" with { type: "json" };
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Values substituted into index.html (%VITE_…%). brand.json is the source of truth (§18.4).
process.env.VITE_THEME_COLOR = brand.themeColor;
process.env.VITE_ADMIN_TITLE = BRAND.adminTitle;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { sourcemap: false },
});
