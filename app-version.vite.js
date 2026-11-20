// Build id for picking up new deploys (see src/utils/appUpdate.js): written to dist/version.json and
// baked into the code as __APP_VERSION__. Each build gets a new id (APP_VERSION from the environment
// if set, otherwise the build time).
export default function appVersion() {
  const version = process.env.APP_VERSION || new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  return {
    name: "app-version",
    config: () => ({ define: { __APP_VERSION__: JSON.stringify(version) } }),
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ version }) });
    },
  };
}
