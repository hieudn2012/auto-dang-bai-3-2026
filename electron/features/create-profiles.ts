import { loadMainConfig } from "./common";
import { createProfile } from "./ixbrowser-api";

export type CreateProfilesFromAccountsParams = {
  accountsText: string;
  groupId: number;
};

export type CreateProfilesFromAccountsResult = {
  total: number;
  success: number;
  failed: number;
  results: {
    username: string;
    ok: boolean;
    profileId?: number;
    proxy?: string;
    error?: string;
  }[];
};

type ParsedAccount = {
  username: string;
  password: string;
  twoFa: string;
  cookie: string;
};

const parseAccountLine = (line: string): ParsedAccount | null => {
  const trimmed = line.trim();
  if (!trimmed) return null;
  const parts = trimmed.split("|");
  if (parts.length < 4) return null;
  const username = parts[0].trim();
  const password = parts[1].trim();
  const twoFa = parts[2].trim();
  const cookie = parts.slice(3).join("|").trim();
  if (!username || !password || !cookie) return null;
  return { username, password, twoFa, cookie };
};

const cookieRawToIxJson = (cookieStr: string) => {
  const now = Math.floor(Date.now() / 1000);
  const expiration = now + 365 * 24 * 3600;
  const cookies = cookieStr
    .split(";")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const eq = item.indexOf("=");
      const name = (eq >= 0 ? item.slice(0, eq) : item).trim();
      const value = (eq >= 0 ? item.slice(eq + 1) : "").trim();
      return {
        creation_time: String(now),
        domain: ".facebook.com",
        name,
        value,
        path: "/",
        expiration_time: String(expiration),
        last_access_time: "0",
        secure: true,
        http_only: false,
        same_site: "0",
        priority: "1",
        source_scheme: "2",
        source_port: "443",
        is_host_cookie: false,
      };
    })
    .filter((item) => item.name);

  return JSON.stringify(cookies);
};

const parseProxy = (proxyString: string) => {
  const parts = proxyString.trim().split(":");
  if (parts.length < 2) {
    throw new Error(`Proxy không hợp lệ: ${proxyString}`);
  }
  return {
    proxy_mode: 2,
    proxy_check_line: "global_line",
    proxy_type: "http",
    proxy_ip: parts[0],
    proxy_port: parts[1],
    proxy_user: parts[2] || "",
    proxy_password: parts[3] || "",
  };
};

const pickRandomProxy = (proxies: string[]) => {
  return proxies[Math.floor(Math.random() * proxies.length)];
};

export const createProfilesFromAccounts = async (
  params: CreateProfilesFromAccountsParams,
): Promise<CreateProfilesFromAccountsResult> => {
  const groupId = Number(params.groupId);
  if (!Number.isInteger(groupId) || groupId < 1) {
    throw new Error("Chọn group trước khi thêm profile");
  }

  const accounts = (params.accountsText || "")
    .split(/\r?\n/)
    .map(parseAccountLine)
    .filter((item): item is ParsedAccount => !!item);

  if (!accounts.length) {
    throw new Error("Không có account hợp lệ. Format: user|pass|2fa|cookie");
  }

  const config = await loadMainConfig();
  const proxies = (config?.proxy || "")
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);

  if (!proxies.length) {
    throw new Error("Chưa có proxy trong Cấu Hình / Proxy config");
  }

  const results: CreateProfilesFromAccountsResult["results"] = [];

  for (const account of accounts) {
    const proxyString = pickRandomProxy(proxies);
    try {
      const profileId = await createProfile({
        site_id: 21,
        site_url: "https://www.facebook.com/",
        name: account.username,
        group_id: groupId,
        username: account.username,
        password: account.password,
        tfa_secret: account.twoFa,
        cookie: cookieRawToIxJson(account.cookie),
        proxy_config: parseProxy(proxyString),
        fingerprint_config: {
          language_type: "2",
          language: "us",
        },
      });
      results.push({
        username: account.username,
        ok: true,
        profileId,
        proxy: proxyString,
      });
    } catch (error) {
      results.push({
        username: account.username,
        ok: false,
        proxy: proxyString,
        error: error instanceof Error ? error.message : "Tạo profile thất bại",
      });
    }
  }

  return {
    total: results.length,
    success: results.filter((item) => item.ok).length,
    failed: results.filter((item) => !item.ok).length,
    results,
  };
};
