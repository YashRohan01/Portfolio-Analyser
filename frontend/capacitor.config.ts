import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "app.kosh.wealth",
  appName: "Kosh",
  webDir: "dist",
  backgroundColor: "#000000",
  android: { minWebViewVersion: 120 }, // older ones can't show the menus. Phones update it through the Play Store
  plugins: { SystemBars: { style: "DARK", initialViewportFitValueHint: "cover" } },
};

export default config;
