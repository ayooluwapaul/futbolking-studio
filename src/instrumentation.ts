export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { assertInstalledDependencies } = await import("./studio/deps");
    assertInstalledDependencies();
    const { startWorker } = await import("./studio/boot");
    startWorker();
  }
}
