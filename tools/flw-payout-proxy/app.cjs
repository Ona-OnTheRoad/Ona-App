// CommonJS startup file for cPanel "Setup Node.js App" (Phusion Passenger).
// Passenger may not accept an ES module (server.mjs) as the startup file, so
// this loads it instead. Use app.cjs as the startup file only if server.mjs
// fails to start; the proxy itself is unchanged. See CPANEL.md.
import("./server.mjs").catch((err) => {
  console.error("[payout-proxy] failed to start", err);
  process.exit(1);
});
