// The same decision drives the installed name, the UI and the relay connection.
export function relayTarget(channel, value) {
  if (!["dev", "prod"].includes(channel)) throw Error("Expected dev or prod");
  if (!value) return { environment: "local", origin: "" };
  const url = new URL(value);
  if (url.protocol !== "https:" || url.origin !== value)
    throw Error("Expected an HTTPS origin without a path");
  const worker = url.hostname.match(/^alwaysduo-server-(dev|prod)\./);
  if (worker && worker[1] !== channel) throw Error("Wrong AlwaysDuo environment for this URL");
  return { environment: channel, origin: value };
}

export function sharingAction(environment, kind) {
  if (kind !== "cloud") return "startSharing";
  if (environment === "dev") return "startDev";
  if (environment === "prod") return "startProd";
  throw Error("Cloud sharing requires a configured relay");
}
