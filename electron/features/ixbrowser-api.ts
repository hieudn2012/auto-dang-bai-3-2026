import axios from "axios";
import { get } from "lodash";

const BASE_URL = 'http://127.0.0.1:53200';

const PAGINATIONS = {
  page: 1,
  limit: 200
}

interface OpenedProfile {
  debugging_address: string;
  debugging_port: number;
  profile_id: number;
  pid: number;
  open_time: string;
  ws: string;
  webdriver: string;
}

interface Group {
  title: string;
  id: number;
}

interface OpenedProfileData {
  debugging_address: string;
  debugging_port: number;
  profile_id: number;
  pid: number;
  ws: string;
  gateway: string;
  webdriver: string;
}

interface ProfileData {
  profile_id: number;
  site_url: string;
  name: string;
  note: string;
  color: string;
  username: string;
  password: string;
  tfa_secret: string;
  last_open_time: number;
  group_id: number;
  group_name: string;
  tag_id: string;
  tag_name: string;
  proxy_mode: number;
  proxy_id: number;
  proxy_type: string;
  proxy_ip: string;
  proxy_port: string;
  real_ip: string;
  cache_path: string;
}

export interface ProxyInfo {
  proxy_mode: number;
  proxy_check_line: string;
  proxy_type: string;
  proxy_ip: string;
  proxy_port: string;
  proxy_user: string;
  proxy_password: string;
}

// get group list — gom đủ trang, mỗi lần limit = 10
export const getGroupList = async (): Promise<Group[]> => {
  const limit = 10;
  let page = 1;
  const first = await axios.post(`${BASE_URL}/api/v2/group-list`, { page, limit });
  const total = Number(get(first, 'data.data.total', 0)) || 0;
  const items: Group[] = [...(get(first, 'data.data.data', []) as Group[])];
  let lastCount = items.length;

  while (lastCount >= limit && items.length < total) {
    page += 1;
    const res = await axios.post(`${BASE_URL}/api/v2/group-list`, { page, limit });
    const rows = get(res, 'data.data.data', []) as Group[];
    lastCount = rows.length;
    if (!rows.length) break;
    items.push(...rows);
  }

  return items;
};

// /api/v2/profile-open
export const openProfile = async (profileId: number): Promise<OpenedProfileData> => {
  const response = await axios.post(`${BASE_URL}/api/v2/profile-open`, {
    profile_id: profileId
  });
  if (response.data.error.code === 1003) {
    throw new Error('Proxy detection failed');
  }
  return response.data;
};

// /api/v2/profile-close
export const closeProfile = async (profileId: number) => {
  const response = await axios.post(`${BASE_URL}/api/v2/profile-close`, {
    profile_id: profileId
  });
  return response.data;
};

// /api/v2/profile-clear-cache
export const clearProfileCache = async (profileId: number | number[]) => {
  const response = await axios.post(`${BASE_URL}/api/v2/profile-clear-cache`, {
    profile_id: Array.isArray(profileId) ? profileId : [profileId]
  });
  return response.data;
};

// /api/v2/profile-delete
export const deleteProfile = async (profileId: number) => {
  await clearProfileCache(profileId);
  const response = await axios.post(`${BASE_URL}/api/v2/profile-delete`, {
    profile_id: profileId
  });
  const code = response.data?.error?.code;
  if (typeof code === "number" && code !== 0) {
    throw new Error(response.data?.error?.message || "Xóa profile thất bại");
  }
  return response.data;
};

// /api/v2/profile-list — gom đủ trang (API limit tối đa theo page)
export const getProfileList = async (groupId: number): Promise<ProfileData[]> => {
  const limit = PAGINATIONS.limit;
  let page = PAGINATIONS.page;
  const first = await axios.post(`${BASE_URL}/api/v2/profile-list`, {
    group_id: groupId,
    page,
    limit,
  });
  const total = Number(get(first, 'data.data.total', 0)) || 0;
  const items: ProfileData[] = [...(get(first, 'data.data.data', []) as ProfileData[])];
  let lastCount = items.length;

  while (lastCount >= limit && items.length < total) {
    page += 1;
    const res = await axios.post(`${BASE_URL}/api/v2/profile-list`, {
      group_id: groupId,
      page,
      limit,
    });
    const rows = get(res, 'data.data.data', []) as ProfileData[];
    lastCount = rows.length;
    if (!rows.length) break;
    items.push(...rows);
  }

  return items;
};

// /api/v2/native-client-profile-opened-list
export const getOpenedProfileList = async (): Promise<OpenedProfile[]> => {
  const response = await axios.post(`${BASE_URL}/api/v2/native-client-profile-opened-list`);
  return response.data.data;
};

// chang group for profile
// /api/v2/profile-update
export const updateProfileGroup = async (profileId: number, groupId: number) => {
  const response = await axios.post(`${BASE_URL}/api/v2/profile-update`, {
    profile_id: profileId,
    group_id: groupId
  });
  return response.data;
};

// /api/v2/profile-update-proxy-for-custom-proxy
export const updateProfileProxyForCustomProxy = async (profileId: number, proxyInfo: ProxyInfo) => {
  const response = await axios.post(`${BASE_URL}/api/v2/profile-update-proxy-for-custom-proxy`, {
    profile_id: profileId,
    proxy_info: proxyInfo
  });
  return response.data;
};

export type CreateProfilePayload = {
  site_id?: number;
  site_url?: string;
  name: string;
  note?: string;
  group_id?: number;
  username?: string;
  password?: string;
  tfa_secret?: string;
  cookie?: string;
  proxy_config?: {
    proxy_mode: number;
    proxy_check_line?: string;
    proxy_type: string;
    proxy_ip: string;
    proxy_port: string;
    proxy_user?: string;
    proxy_password?: string;
  };
  fingerprint_config?: {
    language_type?: string;
    language?: string;
  };
};

// /api/v2/profile-create
export const createProfile = async (payload: CreateProfilePayload) => {
  const response = await axios.post(`${BASE_URL}/api/v2/profile-create`, payload);
  const code = response.data?.error?.code;
  if (code !== 0) {
    throw new Error(response.data?.error?.message || 'Tạo profile thất bại');
  }
  return response.data?.data as number;
};
