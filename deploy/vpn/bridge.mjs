import { chmod, unlink } from "node:fs/promises";
import { createServer } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { config } from "/app/src/config.js";
import { Agent } from "undici";

const socketPath = process.env.VL_VPN_BRIDGE_SOCKET || "/run/vl-vpn/bridge.sock";
const inboundId = Number(process.env.VL_VPN_INBOUND_ID || "3");
const leaseMs = 36 * 60 * 60 * 1000;
const marker = "vlapi-free-vpn:v1";
const panelRoot = (() => {
  const base = String(config.xui.panelBaseUrl || "").replace(/\/$/, "");
  const webPath = String(config.xui.webBasePath || "").trim().replace(/\/$/, "");
  return `${base}${webPath.startsWith("/") ? webPath : `/${webPath}`}`.replace(/\/$/, "");
})();
const dispatcher = config.xui.insecureTls ? new Agent({ connect: { rejectUnauthorized: false } }) : undefined;

async function xuiApiRequest(path, options = {}) {
  if (!path.startsWith("/panel/api/") || path.includes("..")) throw new Error("xui_api_path_not_allowed");
  const response = await fetch(`${panelRoot}${path}`, {
    method: options.method || "GET",
    headers: {
      Accept: "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Authorization: `Bearer ${config.xui.apiToken}`,
      ...(options.json !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: options.json === undefined ? undefined : JSON.stringify(options.json),
    signal: AbortSignal.timeout(15000),
    ...(dispatcher ? { dispatcher } : {}),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.success === false) throw new Error(String(data?.msg || data?.message || `xui_http_${response.status}`));
  return data;
}

function assertUserId(value) {
  const userId = Number(value);
  if (!Number.isSafeInteger(userId) || userId <= 0 || userId > 2_000_000_000) {
    throw new Error("invalid_user_id");
  }
  return userId;
}

function clientEmail(userId) {
  return `vlapi-${userId}`;
}

function clientFromResponse(data) {
  const candidate = data?.obj?.client || data?.obj || data?.client || null;
  if (!candidate || typeof candidate !== "object") return null;
  return candidate;
}

async function findClient(email) {
  const encoded = encodeURIComponent(email);
  let data;
  try {
    data = await xuiApiRequest(`/panel/api/clients/get/${encoded}`);
  } catch (error) {
    // 3X-UI returns HTTP 404 with "record not found" for an email that has
    // not been provisioned yet. Treat that response as an inactive client.
    const message = String(error?.message || error).toLowerCase();
    if (message.includes("record not found") || message.includes("404")) return null;
    throw error;
  }
  const client = clientFromResponse(data);
  if (!client || String(client.email || "") !== email) return null;
  if (String(client.comment || client.remark || "") !== marker) {
    throw new Error("client_ownership_mismatch");
  }
  return client;
}

function writePayload(client, patch = {}) {
  return {
    ...client,
    ...patch,
    id: String(client.uuid || client.id || ""),
    email: client.email,
    allowedIPs: Array.isArray(client.allowedIPs) ? client.allowedIPs : [],
    comment: marker,
    remark: marker,
  };
}

async function updateClient(client, patch) {
  const email = encodeURIComponent(String(client.email));
  return await xuiApiRequest(`/panel/api/clients/update/${email}`, {
    method: "POST",
    json: writePayload(client, patch),
  });
}

async function addClient(userId) {
  if (!Number.isInteger(inboundId) || inboundId <= 0) throw new Error("invalid_vpn_inbound");
  const email = clientEmail(userId);
  const now = Date.now();
  const client = {
    id: randomUUID(),
    email,
    enable: true,
    limitIp: 0,
    totalGB: 0,
    expiryTime: now + leaseMs,
    tgId: 0,
    subId: randomBytes(16).toString("hex"),
    auth: randomBytes(16).toString("hex"),
    security: "auto",
    flow: "",
    reset: 0,
    comment: marker,
    remark: marker,
  };
  const data = await xuiApiRequest("/panel/api/clients/add", {
    method: "POST",
    json: { client, inboundIds: [inboundId] },
  });
  if (data?.success === false) throw new Error(String(data.msg || data.message || "xui_add_rejected"));
  return clientFromResponse(data) || client;
}

async function subscriptionFor(client) {
  const base = String(config.xui.baseUrl || "").replace(/\/$/, "");
  const path = String(config.xui.subPath || "/sub").replace(/\/$/, "");
  const subId = String(client.subId || "").trim();
  if (!base || !subId) throw new Error("subscription_not_configured");
  const response = await fetch(`${base}${path}/${encodeURIComponent(subId)}`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`subscription_http_${response.status}`);
  const body = await response.text();
  const decoded = Buffer.from(body.trim(), "base64").toString("utf8");
  const text = decoded.includes("vless://") ? decoded : body;
  const vless = text.split(/\r?\n/).find((line) => line.startsWith("vless://"));
  if (!vless) throw new Error("subscription_has_no_vless");
  return vless.trim();
}

async function operate(operation, userId) {
  const email = clientEmail(userId);
  let client = await findClient(email);
  if (operation === "status") {
    if (!client) return { ok: true, state: "inactive" };
    const active = client.enable === true && Number(client.expiryTime || 0) > Date.now();
    return { ok: true, state: active ? "active" : "inactive", client: active ? { expires_at: Number(client.expiryTime) } : undefined };
  }
  if (operation === "config") {
    if (!client) return { ok: false, state: "inactive", message: "VPN ещё не активирован" };
    const active = client.enable === true && Number(client.expiryTime || 0) > Date.now();
    if (!active) return { ok: false, state: "inactive", message: "VPN ещё не активирован" };
    const vless = await subscriptionFor(client);
    return {
      ok: true,
      state: "active",
      client: { expires_at: Number(client.expiryTime), vless, subscription: vless },
    };
  }
  if (operation === "deactivate") {
    if (client) {
      await xuiApiRequest(`/panel/api/clients/del/${encodeURIComponent(email)}`, { method: "POST" });
    }
    return { ok: true, state: "inactive" };
  }
  if (operation !== "activate") throw new Error("operation_not_allowed");
  if (!client) client = await addClient(userId);
  const expiryTime = Date.now() + leaseMs;
  await updateClient(client, { enable: true, expiryTime });
  const fresh = (await findClient(email)) || { ...client, expiryTime, enable: true };
  const vless = await subscriptionFor(fresh);
  return {
    ok: true,
    state: "active",
    client: { expires_at: Number(fresh.expiryTime || expiryTime), vless, subscription: vless },
  };
}

const server = createServer(async (request, response) => {
  response.setHeader("Cache-Control", "no-store");
  if (request.method !== "POST" || request.url !== "/v1/vpn") {
    response.writeHead(404).end();
    return;
  }
  try {
    let body = "";
    for await (const chunk of request) {
      body += chunk;
      if (body.length > 16 * 1024) throw new Error("request_too_large");
    }
    const input = JSON.parse(body);
    const result = await operate(String(input.operation || ""), assertUserId(input.user_id));
    response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
  } catch (error) {
    response.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ ok: false, message: String(error?.message || "vpn_bridge_error") }));
  }
});

await unlink(socketPath).catch(() => {});
server.listen(socketPath, async () => {
  await chmod(socketPath, 0o600);
});
process.on("SIGTERM", () => server.close(() => process.exit(0)));
process.on("SIGINT", () => server.close(() => process.exit(0)));
