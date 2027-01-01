import { useMutation, useQueries } from "@tanstack/react-query"
import axios from "axios"
import { windowInstance } from "./window"

interface Pagination {
  page: number
  limit: number
}

const defaultPagination: Pagination = {
  page: 1,
  limit: 200
}

const getProfilesPage = (group_id: number, pagination: Pagination) => {
  return axios.post(`/api/v2/profile-list`, { group_id, ...pagination })
}

export const getProfiles = async (group_id: number, pagination: Pagination = defaultPagination) => {
  const limit = pagination.limit || defaultPagination.limit
  let page = pagination.page || defaultPagination.page
  const first = await getProfilesPage(group_id, { page, limit })
  const total: number = Number(first?.data?.data?.total) || 0
  const items: any[] = [...(first?.data?.data?.data || [])]
  let lastCount = items.length

  while (lastCount >= limit && items.length < total) {
    page += 1
    const res = await getProfilesPage(group_id, { page, limit })
    const rows: any[] = res?.data?.data?.data || []
    lastCount = rows.length
    if (!rows.length) break
    items.push(...rows)
  }

  return {
    ...first,
    data: {
      ...first.data,
      data: { ...first.data?.data, total, data: items }
    }
  }
}

const GROUP_PAGE_LIMIT = 10

const getGroupListPage = (page: number, limit = GROUP_PAGE_LIMIT) => {
  return axios.post(`/api/v2/group-list`, { page, limit })
}

/** Gọi /api/v2/group-list đến hết data, mỗi lần limit = 10 */
const getGroupList = async () => {
  let page = 1
  const first = await getGroupListPage(page)
  const total: number = Number(first?.data?.data?.total) || 0
  const items: any[] = [...(first?.data?.data?.data || [])]
  let lastCount = items.length

  while (lastCount >= GROUP_PAGE_LIMIT && items.length < total) {
    page += 1
    const res = await getGroupListPage(page)
    const rows: any[] = res?.data?.data?.data || []
    lastCount = rows.length
    if (!rows.length) break
    items.push(...rows)
  }

  return {
    ...first,
    data: {
      ...first.data,
      data: { ...first.data?.data, total, data: items }
    }
  }
}

const clearProfileCache = (profile_id: number) => {
  return axios.post(`/api/v2/profile-clear-cache`, { profile_id: [profile_id] });
}

const deleteProfile = async (profile_id: number) => {
  await clearProfileCache(profile_id);
  const response = await axios.post(`/api/v2/profile-delete`, { profile_id });
  const code = response.data?.error?.code;
  if (typeof code === "number" && code !== 0) {
    throw new Error(response.data?.error?.message || "Xóa profile thất bại");
  }
  return response;
}

const closeProfile = (profile_id: number) => {
  return axios.post(`api/v2/profile-close`, { profile_id });
}

const getNativeClientProfileOpenedList = async () => {
  const res = await axios.post(`/api/v2/native-client-profile-opened-list`, { group_id: 257818 })
  const data = res?.data?.data || [];
  // convert to map
  const openedMap = data.reduce((acc: any, item: any) => {
    acc[item.profile_id] = item;
    return acc;
  }, {} as Record<number, (typeof data)[0]>);

  return openedMap;
}

export const useCloseProfile = () => {
  return useMutation({
    mutationFn: ({ profile_id }: { profile_id: number }) => {
      return closeProfile(profile_id);
    }
  })
}

export const useGetProfiles = (group_id: number) => {
  return useQueries({
    queries: [
      { queryKey: ['profiles', group_id], queryFn: () => getProfiles(group_id, defaultPagination), enabled: group_id !== -1 }
    ]
  })
}

export const useGetNativeClientProfileOpenedList = () => {
  return useQueries({
    queries: [
      { queryKey: ['native-client-profile-opened-list'], queryFn: getNativeClientProfileOpenedList }
    ]
  })
}

export const useOpenProfile = () => {
  return useMutation({
    mutationFn: ({ id, index }: { id: number, index: number }) => {
      return windowInstance.api.threadsProfileOpen(id, index);
    }
  })
}

export const useGetGroupList = () => {
  return useQueries({
    queries: [
      { queryKey: ['group-list'], queryFn: getGroupList }
    ]
  })
}

export const useDeleteProfile = () => {
  return useMutation({
    mutationFn: ({ profile_id }: { profile_id: number }) => {
      return deleteProfile(profile_id);
    }
  })
}
