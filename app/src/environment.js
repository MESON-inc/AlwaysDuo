// The same decision drives the installed name, the UI and the relay connection.
export function productionOrigin(value) {
  const match=typeof value==="string" && /^https:\/\/api\.([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.workers\.dev$/.exec(value);
  return !!match && match[1]!=="alwaysduo-server" && !match[1].includes("prod");
}

export function relayTarget(channel, value) {
  if (!["dev", "prod"].includes(channel)) throw Error("Expected dev or prod");
  if (!value) return { environment: "local", origin: "" };
  const url = new URL(value);
  if (url.protocol !== "https:" || url.origin !== value)
    throw Error("Expected an HTTPS origin without a path");
  if (channel==="dev" && (/^api\.[^.]+\.workers\.dev$/.test(url.hostname) ||
      url.hostname.startsWith("alwaysduo-server-prod."))) throw Error("Wrong AlwaysDuo environment for this URL");
  if(channel==="prod" && !productionOrigin(value))throw Error("Expected the dedicated AlwaysDuo PROD workers.dev origin");
  return { environment: channel, origin: value };
}

export function displayTitle(environment) {
  return environment === "prod" ? "AlwaysDuo" : "AlwaysDuo " + environment.toUpperCase();
}

export function environmentBadge(environment) {
  return {dev:"envDev", local:"envLocal"}[environment] ?? null;
}

export function sharingAction(environment, kind) {
  if (kind !== "cloud") return "startSharing";
  if (environment === "dev") return "startDev";
  if (environment === "prod") return "startSharing";
  throw Error("Cloud sharing requires a configured relay");
}
