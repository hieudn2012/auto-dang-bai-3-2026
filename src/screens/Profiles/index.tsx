import Button from "@/components/Button";
import Dialog from "@/components/Dialog";
import Layout from "@/components/Layout";
import Select from "@/components/Select";
import TextArea from "@/components/TextArea";
import {
  useCloseProfile,
  useDeleteProfile,
  useGetNativeClientProfileOpenedList,
  useGetProfiles,
  useOpenProfile
} from "@/services/profiles";
import { windowInstance } from "@/services/window";
import { find, map, split } from "lodash";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "@/components/ToastContainer";
import Input from "@/components/Input";
import Mode from "@/components/Mode";
import LoadingWraper from "@/components/LoadingWraper";
import { Group } from "@/components/Group";
import ProxyModal from "./ProxyModal";
import ProfileSettings from "./ProfileSettings";
import FbFolderModal from "./FbFolderModal";
import ScheduleFacebookModal, { FacebookScheduleConfig } from "./ScheduleFacebookModal";
import AddProfileModal from "./AddProfileModal";
import { ReportType } from "electron/features/report";
import { DeletePostOptions } from "electron/features/threads-delete";
import Switch from "@/components/Switch";
import { ProfileResult } from "electron/features/profile";
import { Lang } from "../Schedule";

const shortName = (name: string) => {
  const maxLength = 10;
  if (name.length <= maxLength) {
    return name;
  }
  return `${name.substring(0, maxLength / 2)}...${name.substring(name.length - maxLength / 2)}`;
}

const folderBaseName = (folderPath: string) => {
  const parts = folderPath.split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] || folderPath;
}

const EMPTY_PROFILES: { profile_id: number; name?: string }[] = [];

const PLATFORM_MODE_STORAGE_KEY = 'profilePlatformMode';

type PlatformMode = 'threads' | 'facebook';

const isPlatformMode = (value: unknown): value is PlatformMode => {
  return value === 'threads' || value === 'facebook';
};

const readStoredPlatformMode = (): PlatformMode => {
  try {
    const stored = localStorage.getItem(PLATFORM_MODE_STORAGE_KEY);
    if (isPlatformMode(stored)) return stored;
  } catch {
    // ignore storage errors
  }
  return 'threads';
};

type FacebookScheduleHistoryItem = {
  profileId: number;
  scheduledAt: string;
  status: "success" | "failed";
  finishedAt: string;
  note: string;
};

type FacebookScheduleRemain = {
  remaining: number;
  successCount: number;
  lastScheduledAt: string;
};

const DUE_SOON_MS = 24 * 60 * 60 * 1000;

const buildFacebookScheduleRemainMap = (
  history: FacebookScheduleHistoryItem[],
  now: number,
): Record<string, FacebookScheduleRemain> => {
  const futureSlots = new Map<string, Set<string>>();
  const successSlots = new Map<string, Set<string>>();

  for (const item of history) {
    if (item.status !== "success") continue;
    const key = String(item.profileId);
    const scheduledAt = new Date(item.scheduledAt).getTime();
    if (Number.isNaN(scheduledAt)) continue;

    if (!successSlots.has(key)) successSlots.set(key, new Set());
    successSlots.get(key)!.add(item.scheduledAt);

    if (scheduledAt > now) {
      if (!futureSlots.has(key)) futureSlots.set(key, new Set());
      futureSlots.get(key)!.add(item.scheduledAt);
    }
  }

  const result: Record<string, FacebookScheduleRemain> = {};
  for (const [key, slots] of successSlots) {
    const future = [...(futureSlots.get(key) || [])].sort();
    result[key] = {
      remaining: future.length,
      successCount: slots.size,
      lastScheduledAt: future[future.length - 1] || "",
    };
  }
  return result;
};

type UserMap = {
  [key: string]: {
    profile_id: number;
    name: string;
    path: string;
    link: string;
    cap: string;
    username: string;
    quotePath: string;
    quoteName: string;
  };
}

const waitFor = (timer: number) => {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve('');
    }, timer * 1000);
  })
}

async function runWithDelay(promises: (() => Promise<any>)[], delaySeconds: number) {
  const running: Promise<any>[] = [];
  for (let i = 0; i < promises.length; i++) {
    if (i > 0) await waitFor(delaySeconds);
    running.push(promises[i]());
  }
  return Promise.all(running);
}

const Profiles = () => {
  const [group_id, setGroupId] = useState(-1);
  const [{ data, isPending, refetch: refetchProfiles }] = useGetProfiles(group_id);
  const [{ data: openedList, refetch: refetchOpenedList }] = useGetNativeClientProfileOpenedList();
  const { mutate: openProfile } = useOpenProfile();
  const { mutate: closeProfile } = useCloseProfile();
  const { mutateAsync: deleteIxProfile } = useDeleteProfile();
  const [userMap, setUserMap] = useState<UserMap>({});
  const [open, setOpen] = useState(false);
  const [currentFolder, setCurrentFolder] = useState<{ cap: string, link: string, path: string, profile_id: number }>({ cap: '', link: '', path: '', profile_id: 0 });
  const [totalBrowsers, setTotalBrowsers] = useState(0);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [batchSize, setBatchSize] = useState(20);
  const [reportName, setReportName] = useState('');
  const [mode, setMode] = useState<'default' | 'affiliate'>('affiliate');
  const [platformMode, setPlatformMode] = useState<PlatformMode>(readStoredPlatformMode);
  const [lang, setLang] = useState<Lang>('en');
  const isThreadsMode = platformMode === 'threads';
  const isFacebookMode = platformMode === 'facebook';
  const [showProxyModal, setShowProxyModal] = useState(false);
  const [showAddProfileModal, setShowAddProfileModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showRangeModal, setShowRangeModal] = useState(false);
  const [rangeStart, setRangeStart] = useState('');
  const [rangeEnd, setRangeEnd] = useState('');
  const [isAuto, setIsAuto] = useState(false);
  const [profileResult, setProfileResult] = useState<ProfileResult>({});
  const [sex, setSex] = useState<'male' | 'female'>('male');
  const [isIncludeQuote, setIsIncludeQuote] = useState(false);
  const [isTag, setIsTag] = useState(true);
  const [enableQuoteLink, setEnableQuoteLink] = useState(false);
  const [fbFolders, setFbFolders] = useState<Record<string, string>>({});
  const [showFbFolderModal, setShowFbFolderModal] = useState(false);
  const [fbFolderProfileIds, setFbFolderProfileIds] = useState<number[]>([]);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [scheduleTargets, setScheduleTargets] = useState<{ profileId: number; ws: string }[]>([]);
  const [fbScheduleHistory, setFbScheduleHistory] = useState<FacebookScheduleHistoryItem[]>([]);
  const [scheduleNow, setScheduleNow] = useState(() => Date.now());
  const profiles = data?.data?.data?.data || EMPTY_PROFILES;
  const fbScheduleRemainMap = useMemo(
    () => buildFacebookScheduleRemainMap(fbScheduleHistory, scheduleNow),
    [fbScheduleHistory, scheduleNow],
  );

  const loadFbScheduleHistory = useCallback(async () => {
    if (!windowInstance.api?.loadFacebookScheduleHistory) return;
    try {
      const items = await windowInstance.api.loadFacebookScheduleHistory();
      setFbScheduleHistory(items || []);
      setScheduleNow(Date.now());
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không tải được lịch sử đặt lịch Facebook');
    }
  }, []);

  const handleRandomFolder = async (profile_id: number) => {
    const profile = profiles.find((p: any) => p.profile_id === profile_id);
    const currentPaths = map(userMap, (item) => item.path);
    const quoteCurrentPaths = map(userMap, (item) => item.quotePath);
    const { name, path } = await windowInstance.api.randomFolderNotUsed(currentPaths);
    const quoteFolder = await windowInstance.api.randomQuoteFolderNotUsed(quoteCurrentPaths);
    const newData = ({
      ...userMap, [profile_id]:
      {
        profile_id,
        name,
        path,
        username: profile.name,
        quotePath: quoteFolder.path,
        quoteName: quoteFolder.name
      }
    });
    setUserMap(newData);
    return newData;
  }

  const handleOpenFolder = async (path: string) => {
    await windowInstance.api.openFolder(path);
  }

  const handleRangeSelect = () => {
    const start = parseInt(rangeStart);
    const end = parseInt(rangeEnd);
    const allProfiles = data?.data?.data?.data || [];

    if (isNaN(start) || isNaN(end) || start < 1 || end > allProfiles.length || start > end) {
      toast.error('Invalid range. Please enter valid numbers.');
      return;
    }

    const rangeProfiles = allProfiles.slice(start - 1, end);
    const rangeIds = rangeProfiles.map((profile: any) => profile.profile_id);
    setSelectedIds(prev => [...new Set([...prev, ...rangeIds])]);
    setShowRangeModal(false);
    setRangeStart('');
    setRangeEnd('');
    toast.success(`Selected ${rangeIds.length} profiles from range ${start}-${end}`);
  }

  const handleShowInfo = async (path: string, profile_id: number) => {
    const { cap, link } = await windowInstance.api.getFolderInfo(path);
    setCurrentFolder({ cap, link, path, profile_id });
    setOpen(true);
  }

  const clickPostButton = async (id: number, type: ReportType, openList: any, usMap: UserMap) => {
    try {
      const data = {
        ws: openList?.[id]?.ws,
        username: usMap[id]?.username,
        folder: type === 'quote' ? usMap?.[id]?.quotePath : usMap?.[id]?.path,
        type,
        mode,
        id,
        isAuto,
        reportName,
        captionData: '',
        enableQuoteLink,
      }
      await windowInstance.api.clickPostButton(data);
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Post failed');
      return false;
    }
  }

  const clickEditLatestPostButton = async (id: number, opList: any, usMap: UserMap, type: ReportType) => {
    try {
      const data = {
        ws: opList?.[id]?.ws,
        username: usMap[id]?.username,
        folder: type === 'quote' ? usMap?.[id]?.quotePath : usMap?.[id]?.path,
        type: 'edit' as ReportType,
        id,
        reportName,
        mode,
        isAuto,
        captionData: '',
        lang,
        isTag,
      }
      await windowInstance.api.clickEditLatestPostButton(data);
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Edit failed');
      return false;
    }
  }

  const saveHistoryTxt = async ({ profile_id, folder }: { profile_id: number, folder: string }) => {
    await windowInstance.api.saveHistoryTxt({ profile_id, folder });
    toast.success('Đã đánh dấu lịch sử');
    setOpen(false);
  }

  const handleCopyLink = async (link: string) => {
    // list link split line
    const list = split(link, '\n');
    const threadsLink = find(list, (item) => item.includes(`https://threads-store`));
    if (threadsLink) {
      await navigator.clipboard.writeText(`✅ Link here: ${threadsLink}`);
      toast.success('Đã copy threads-store link');
    } else {
      toast.error('Không tìm thấy link threads-store');
      return;
    }
  }

  const setupNewAccount = async ({ id, ws, username }: { id: number, ws: string, username: string }) => {
    await windowInstance.api.setupNewAccount({ id, ws, username, reportName, isAuto: false });
  }

  const setupNewAccountMobile = async ({ id, ws, username }: { id: number, ws: string, username: string }) => {
    await windowInstance.api.setupNewAccountMobile({ id, ws, username, reportName, isAuto: false });
  }

  const handleCopyWs = async (ws: string) => {
    await navigator.clipboard.writeText(ws);
    await windowInstance.api.saveMainConfig({ wsUrl: ws });
    toast.success('Đã copy WebSocket URL');
  }

  const handleGenerateProfile = async (sex: 'male' | 'female', id: number) => {
    await windowInstance.api.generateProfile({ sex, id });
    toast.success('Đã tạo profile mới');
  }

  const handleBulkOpenProfile = async (ids: number[]) => {
    for (const id of ids) {
      openProfile({ id, index: 0 });
      await waitFor(3);
    }
  }

  const handleDeleteProfiles = async (ids: number[]) => {
    if (!ids.length) {
      toast.error('Chọn ít nhất 1 profile');
      return;
    }
    if (!window.confirm(`Xóa ${ids.length} profile?`)) return;

    let success = 0;
    let failed = 0;
    for (const profileId of ids) {
      try {
        await deleteIxProfile({ profile_id: profileId });
        success += 1;
      } catch (error) {
        failed += 1;
        toast.error(error instanceof Error ? error.message : `Xóa profile ${profileId} thất bại`);
      }
    }

    setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    refetchProfiles();
    if (success) toast.success(`Đã xóa ${success} profile`);
  }

  const handleBulkClose = async (ids: number[], openedList: any) => {
    for (const id of ids) {
      if (openedList?.[id]) {
        closeProfile({ profile_id: id });
        await waitFor(1);
      }
    }
  }

  const handleBulkPost = async (ids: number[], openedList: any) => {
    for (const id of ids) {
      if (openedList?.[id]?.ws) {
        clickPostButton(id, 'post', openedList, userMap);
        await waitFor(3)
      }
    }
  }

  const handleBulkQuote = async (ids: number[], openedList: any) => {
    for (const id of ids) {
      if (openedList?.[id]?.ws) {
        clickPostButton(id, 'quote', openedList, userMap);
        await waitFor(3)
      }
    }
  }

  const handleBulkEdit = async (ids: number[], openedList: any, type: ReportType) => {
    for (const id of ids) {
      if (openedList?.[id]?.ws) {
        clickEditLatestPostButton(id, openedList, userMap, type);
        await waitFor(0.5);
      }
    }
  }

  const handleBulkRandom = async (ids: number[], openedList: any) => {
    for (const id of ids) {
      if (openedList?.[id]?.ws) {
        const randomBtn = document.getElementById(`random-folder-${id}`);
        randomBtn?.click();
        await waitFor(0.1);
      }
    }
  }

  const handleBulkSetupNewAccount = async (ids: number[], openedList: any) => {
    for (const id of ids) {
      if (openedList?.[id]?.ws) {
        document.getElementById(`setup-new-account-${id}`)?.click();
        await waitFor(3);
      }
    }
  }

  const handleBulkSetupNewAccountMobile = async (ids: number[], openedList: any) => {
    for (const id of ids) {
      if (openedList?.[id]?.ws) {
        document.getElementById(`setup-new-account-mobile-${id}`)?.click();
        await waitFor(3);
      }
    }
  }

  const handleBulkToggleDismissButton = async (ids: number[], openedList: any) => {
    const wss = ids.map(id => openedList?.[id]?.ws).filter(ws => !!ws) || [];
    if (wss.length > 0) {
      await windowInstance.api.bulkToggleDismissButton({ wss: wss.map(ws => ({ ws })) });
      toast.success('Đã xử lý dismiss button cho các profile được chọn.');
    } else {
      toast.error('Không có profile nào đang mở để xử lý.');
    }
  }

  const handleDeletePost = (params: DeletePostOptions) => {
    windowInstance.api.deletePost(params);
  }

  const handleAutoPost = async (ids: number[]) => {
    const errorIds: number[] = [];
    await handleBulkOpenProfile(ids);
    await waitFor(2);
    toast.success('Đã mở profile.');

    const { data: openList } = await refetchOpenedList();
    await waitFor(10);
    toast.success('Đã refetch.');

    await handleBulkRandom(ids, openList);
    const usMap = {} as any;
    for (const id of ids) {
      const content = document.getElementById(`profile-info-${id}`)?.textContent || '';
      const [username, path, quotePath] = split(content, '||');
      usMap[id] = {
        path,
        username,
        quotePath
      }
    }

    await waitFor(5);
    toast.success('Đã random folder.');

    const postPromiseFactories = ids.map(id => () => clickPostButton(id, 'post', openList, usMap));
    const postResults = await runWithDelay(postPromiseFactories, 3);
    postResults.forEach((result, index) => {
      if (!result) errorIds.push(ids[index]);
    });
    toast.success(`Đã hoàn thành post.`);

    const editPostPromiseFactories = ids.filter(id => !errorIds.includes(id)).map(id => () => clickEditLatestPostButton(id, openList, usMap, 'post'));
    const editPostResults = await runWithDelay(editPostPromiseFactories, 0.5);
    editPostResults.forEach((result, index) => {
      if (!result) errorIds.push(ids[index]);
    });
    toast.success('Đã hoàn thành edit post.');

    if (!isIncludeQuote) {
      await handleBulkClose(ids.filter(id => !errorIds.includes(id)), openList);
      toast.success('Đã đóng all profile.');
      return;
    }

    const quotePromiseFactories = ids.map(id => () => clickPostButton(id, 'quote', openList, usMap));
    const quoteResults = await runWithDelay(quotePromiseFactories, 3);
    quoteResults.forEach((result, index) => {
      if (!result) errorIds.push(ids[index]);
    });
    toast.success('Đã hoàn thành quote.');

    const editLatestQuotePromiseFactories = ids.map(id => () => clickEditLatestPostButton(id, openList, usMap, 'quote'));
    const editLatestQuoteResults = await runWithDelay(editLatestQuotePromiseFactories, 0.5);
    editLatestQuoteResults.forEach((result, index) => {
      if (!result) errorIds.push(ids[index]);
    });
    toast.success('Đã hoàn thành edit quote.');

    await handleBulkClose(ids.filter(id => !errorIds.includes(id)), openList);
    toast.success('Đã đóng all profile.');
  }

  const handleBatch = async () => {
    if (!reportName) {
      toast.error('Vui lòng điền report name trước khi batch.');
      return;
    }
    const allSelectedIds = [...selectedIds];
    const batches: number[][] = [];

    // Split into batches
    for (let i = 0; i < allSelectedIds.length; i += batchSize) {
      batches.push(allSelectedIds.slice(i, i + batchSize));
    }

    // Process each batch
    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i];

      // Set current batch
      await handleAutoPost(batch);

      // Wait between batches (optional cooldown)
      if (i < batches.length - 1) {
        await waitFor(10);
      }
    }

    toast.success(`Đã hoàn thành tất cả ${batches.length} batches với ${allSelectedIds.length} users`);
  }

  const handleLoadProfilesInfo = async () => {
    const profiles = await windowInstance.api.getProfiles();
    setProfileResult(profiles);
    toast.success('Đã tải thông tin profile');
  }

  const handleChangeProfileInfo = async (id: number) => {
    await windowInstance.api.changeProfileInfo({
      ws: openedList?.[id]?.ws,
      id,
      username: userMap[id]?.username,
    });
    toast.success('Đã thay đổi thông tin profile');
  }

  const updateIsIncludeQuote = (isIncludeQuote: boolean) => {
    setIsIncludeQuote(isIncludeQuote);
  }

  const handlePlatformModeChange = (nextMode: PlatformMode) => {
    setPlatformMode(nextMode);
    try {
      localStorage.setItem(PLATFORM_MODE_STORAGE_KEY, nextMode);
    } catch {
      // ignore storage errors
    }
    windowInstance.api?.saveMainConfig?.({ platformMode: nextMode });
  }

  const openFbFolderModal = (ids: number[]) => {
    if (!ids.length) {
      toast.error('Chọn ít nhất 1 profile');
      return;
    }
    setFbFolderProfileIds(ids);
    setShowFbFolderModal(true);
  }

  const closeFbFolderModal = useCallback(() => {
    setShowFbFolderModal(false);
  }, []);

  const handleFbFoldersSaved = useCallback((map: Record<string, string>) => {
    setFbFolders(map);
  }, []);

  const openScheduleModal = (ids: number[]) => {
    const targets = ids
      .map((id) => ({ profileId: id, ws: openedList?.[id]?.ws as string }))
      .filter((item) => !!item.ws);
    if (!targets.length) {
      toast.error('Profile chưa mở, chưa có ws url');
      return;
    }
    setScheduleTargets(targets);
    setShowScheduleModal(true);
  }

  const handleConfirmSchedule = async (config: FacebookScheduleConfig) => {
    setShowScheduleModal(false);
    for (const target of scheduleTargets) {
      try {
        const result = await windowInstance.api.prepareFacebookSchedulePost({
          ws: target.ws,
          profileId: target.profileId,
          baseTime: config.baseTime,
          count: config.count,
          intervalHours: config.intervalHours,
          layout: config.layout,
        });
        console.log('[facebook-schedule]', result);
        const successCount = result.slots.filter((slot) => slot.status === 'success').length;
        const failedCount = result.slots.length - successCount;
        toast.success(`Profile ${target.profileId}: ${successCount} thành công, ${failedCount} thất bại`);
      } catch (error) {
        console.error('[facebook-schedule]', error);
        toast.error(error instanceof Error ? error.message : 'Đặt lịch đăng bài thất bại');
        break;
      } finally {
        await loadFbScheduleHistory();
      }
    }
  }

  useEffect(() => {
    const ipc = (window as Window & { ipcRenderer?: { on: Function; off: Function } }).ipcRenderer;
    if (!ipc?.on) return;

    const handleToast = (_event: any, arg: any) => {
      const { message, id } = arg as { type: 'success' | 'error' | 'info', message: string, id?: number };
      const el = document.getElementById(`message-${id}`);
      el && (el.textContent = message);
    }

    ipc.on('show-toast', handleToast)

    return () => {
      ipc.off?.('show-toast', handleToast)
    }
  }, [])

  useEffect(() => {
    const loadMainConfig = async () => {
      if (!windowInstance.api?.loadMainConfig) return;
      const mainConfig = await windowInstance.api.loadMainConfig();
      if (mainConfig?.profile?.groupId) {
        setGroupId(mainConfig.profile.groupId);
      }
      if (isPlatformMode(mainConfig?.platformMode)) {
        setPlatformMode(mainConfig.platformMode);
        try {
          localStorage.setItem(PLATFORM_MODE_STORAGE_KEY, mainConfig.platformMode);
        } catch {
          // ignore storage errors
        }
      }
    };
    loadMainConfig();
  }, []);

  useEffect(() => {
    const loadFbFolders = async () => {
      if (!windowInstance.api?.loadFacebookPostFolders) return;
      try {
        const map = await windowInstance.api.loadFacebookPostFolders();
        setFbFolders(map || {});
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Không tải được folder Facebook');
      }
    };
    loadFbFolders();
  }, []);

  useEffect(() => {
    loadFbScheduleHistory();
    const timer = window.setInterval(() => setScheduleNow(Date.now()), 60 * 1000);
    return () => window.clearInterval(timer);
  }, [loadFbScheduleHistory]);

  return (
    <Layout>
      <div className="flex flex-col h-[calc(100vh-4rem)] overflow-hidden p-6 text-gray-900 dark:text-gray-100">
        {/* Header — giữ vị trí */}
        <div className="shrink-0 bg-gradient-to-br from-gray-50 to-white dark:from-gray-900 dark:to-gray-800/95 backdrop-blur-sm pb-4">
          <div>
            <div className="flex justify-between items-center px-2 py-4">
              <div>
                <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2 flex items-center">
                  <i className="fas fa-users text-blue-500 dark:text-blue-400 mr-3"></i>
                  Profile Management
                </h1>
                <p className="text-gray-600 dark:text-gray-400">
                  Quản lý và điều khiển các profile tài khoản mạng xã hội
                </p>
              </div>
              {isThreadsMode && (
                <Button
                  onClick={() => setShowSettings(true)}
                  tooltip="Settings"
                  className="px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-200"
                >
                  <i className="fas fa-cog"></i>
                </Button>
              )}
            </div>
          </div>

          {/* Control Panel */}
          <div className="rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 bg-white/90 dark:bg-gray-800/90 p-6">
            <div className="flex flex-col lg:flex-row justify-between gap-6">
              {/* Left Controls */}
              <div className="space-y-4">
                <div className="flex flex-wrap gap-3">
                  <Button onClick={() => refetchOpenedList()} className="px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white">
                    <i className="fa-solid fa-arrows-rotate mr-2"></i>
                    Refresh
                  </Button>
                  <div className="flex rounded-lg overflow-hidden border border-gray-300 dark:border-gray-600">
                    <button
                      type="button"
                      onClick={() => handlePlatformModeChange('threads')}
                      className={`px-3 py-2 text-sm font-medium ${isThreadsMode ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900' : 'bg-white text-gray-700 hover:bg-gray-100 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'}`}
                    >
                      Threads
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePlatformModeChange('facebook')}
                      className={`px-3 py-2 text-sm font-medium ${isFacebookMode ? 'bg-blue-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-100 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'}`}
                    >
                      Facebook
                    </button>
                  </div>
                  <div className="flex-1 min-w-[200px]">
                    <Group
                      value={group_id}
                      onChange={(value) => {
                        setGroupId(value);
                        windowInstance.api.saveMainConfig({ profile: { groupId: value } });
                      }}
                    />
                  </div>
                  {isThreadsMode && (
                    <>
                      <div className="flex-1 min-w-[200px]">
                        <Mode
                          value={mode}
                          onChange={setMode}
                        />
                      </div>
                      <div className="flex-1 min-w-[200px]">
                        <Select
                          value={lang}
                          onChange={(e) => setLang(e.target.value as Lang)}
                          options={[
                            { value: 'vi', label: 'Vietnamese' },
                            { value: 'en', label: 'English' },
                            { value: 'it', label: 'Italy' },
                            { value: 'es', label: 'Tây Ban Nha' },
                          ]}
                        />
                      </div>
                      <div>
                        <label className="flex items-center gap-2 cursor-pointer text-gray-700 dark:text-gray-300">
                          <span>Auto</span>
                        </label>
                        <Switch enabled={isAuto} onChange={(enabled) => setIsAuto(enabled)} />
                      </div>

                      <div>
                        <label className="flex items-center gap-2 cursor-pointer text-gray-700 dark:text-gray-300">
                          <span>Quote</span>
                        </label>
                        <Switch enabled={isIncludeQuote} onChange={(enabled) => updateIsIncludeQuote(enabled)} />
                      </div>

                      <div>
                        <label className="flex items-center gap-2 cursor-pointer text-gray-700 dark:text-gray-300">
                          <span>Tag</span>
                        </label>
                        <Switch enabled={isTag} onChange={setIsTag} />
                      </div>

                      <div>
                        <label className="flex items-center gap-2 cursor-pointer text-gray-700 dark:text-gray-300">
                          <span>Quote Link</span>
                        </label>
                        <Switch enabled={enableQuoteLink} onChange={setEnableQuoteLink} />
                      </div>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    onClick={() => {
                      if (group_id < 1) {
                        toast.error('Chọn group trước khi thêm profile');
                        return;
                      }
                      setShowAddProfileModal(true);
                    }}
                    tooltip="Thêm profile"
                    className="px-2 py-1 bg-blue-500 hover:bg-blue-600 text-white text-sm"
                  >
                    <i className="fa-solid fa-user-plus mr-1"></i>
                    Thêm profile
                  </Button>
                  <Button onClick={() => handleBulkOpenProfile(selectedIds)} tooltip="Open profile" className="px-2 py-1 bg-green-500 hover:bg-green-600 text-white text-sm">
                    <i className="fa-solid fa-folder-open mr-1"></i>
                    Open
                  </Button>
                  {isThreadsMode && (
                    <>
                      <Button onClick={() => handleBulkRandom(selectedIds, openedList)} tooltip="Random" className="px-2 py-1 bg-purple-500 hover:bg-purple-600 text-white text-sm">
                        <i className="fa-solid fa-random mr-1"></i>
                        Random
                      </Button>
                      <Button onClick={() => handleBulkPost(selectedIds, openedList)} tooltip="Post" className="px-2 py-1 bg-indigo-500 hover:bg-indigo-600 text-white text-sm" disabled={!reportName}>
                        <i className="fa-solid fa-paper-plane mr-1"></i>
                        Post
                      </Button>
                      <Button onClick={() => handleBulkQuote(selectedIds, openedList)} tooltip="Quote" className="px-2 py-1 bg-pink-500 hover:bg-pink-600 text-white text-sm" disabled={!reportName}>
                        <i className="fa-solid fa-quote-right mr-1"></i>
                        Quote
                      </Button>
                      <Button onClick={() => handleBulkEdit(selectedIds, openedList, 'post')} tooltip="Edit" className="px-2 py-1 bg-yellow-500 hover:bg-yellow-600 text-white text-sm" disabled={!reportName}>
                        <i className="fa-solid fa-pen-to-square mr-1"></i>
                        Edit Post
                      </Button>
                      <Button onClick={() => handleBulkEdit(selectedIds, openedList, 'quote')} tooltip="Edit" className="px-2 py-1 bg-purple-500 hover:bg-purple-600 text-white text-sm" disabled={!reportName}>
                        <i className="fa-solid fa-pen-to-square mr-1"></i>
                        Edit Quote
                      </Button>
                      <Button onClick={() => handleBulkSetupNewAccount(selectedIds, openedList)} tooltip="Setup New Account" className="px-2 py-1 bg-orange-500 hover:bg-orange-600 text-white text-sm">
                        <i className="fa-solid fa-user-plus mr-1"></i>
                        Setup
                      </Button>
                      <Button onClick={() => handleBulkSetupNewAccountMobile(selectedIds, openedList)} tooltip="Setup New Account Mobile" className="px-2 py-1 bg-teal-500 hover:bg-teal-600 text-white text-sm">
                        <i className="fa-solid fa-mobile-screen mr-1"></i>
                        Setup Mobile
                      </Button>
                    </>
                  )}
                  <Button
                    onClick={() => setShowProxyModal(true)}
                    tooltip="Update Proxy"
                    className="px-2 py-1 bg-teal-500 hover:bg-teal-600 text-white text-sm"
                    disabled={selectedIds.length === 0}
                  >
                    <i className="fa-solid fa-shield-alt mr-1"></i>
                    Proxy
                  </Button>
                  <Button
                    onClick={() => handleDeleteProfiles(selectedIds)}
                    tooltip="Xóa profile"
                    className="px-2 py-1 bg-red-600 hover:bg-red-700 text-white text-sm"
                    disabled={selectedIds.length === 0}
                  >
                    <i className="fa-solid fa-user-minus mr-1"></i>
                    Xóa profile
                  </Button>
                  <Button onClick={() => handleBulkClose(selectedIds, openedList)} tooltip="Close" className="px-2 py-1 bg-red-500 hover:bg-red-600 text-white text-sm">
                    <i className="fa-solid fa-xmark mr-1"></i>
                    Close
                  </Button>
                  {isThreadsMode && (
                    <Button onClick={() => handleBulkToggleDismissButton(selectedIds, openedList)} tooltip="Toggle Dismiss Button" className="px-2 py-1 bg-pink-500 hover:bg-pink-600 text-white text-sm">
                      <i className="fa-solid fa-hand mr-1"></i>
                      Dismiss
                    </Button>
                  )}
                  {isFacebookMode && (
                    <>
                      <Button
                        onClick={() => openFbFolderModal(selectedIds)}
                        tooltip="Thiết lập folder Facebook"
                        className="px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white text-sm"
                        disabled={selectedIds.length === 0}
                      >
                        <i className="fa-brands fa-facebook mr-1"></i>
                        FB Folder
                      </Button>
                      <Button
                        onClick={() => openScheduleModal(selectedIds)}
                        tooltip="Đặt lịch đăng bài"
                        className="px-2 py-1 bg-indigo-600 hover:bg-indigo-700 text-white text-sm"
                        disabled={selectedIds.length === 0}
                      >
                        <i className="fa-solid fa-clock mr-1"></i>
                        Đặt lịch
                      </Button>
                    </>
                  )}
                </div>
              </div>

              {/* Right Controls */}
              {isThreadsMode && (
                <div className="flex flex-wrap items-end gap-3">
                  <div className="flex gap-2">
                    <Input
                      type="text"
                      value={reportName}
                      onChange={(e) => setReportName(e.target.value)}
                      placeholder="Report name"
                      className="w-40"
                    />
                    <Select
                      value={batchSize}
                      onChange={(e) => setBatchSize(Number(e.target.value))}
                      options={[
                        { value: 1, label: '1' },
                        { value: 2, label: '2' },
                        { value: 3, label: '3' },
                        { value: 5, label: '5' },
                        { value: 10, label: '10' },
                        { value: 20, label: '20' },
                        { value: 30, label: '30' },
                        { value: 50, label: '50' },
                        { value: 100, label: '100' },
                      ]}
                      className="w-20"
                    />
                  </div>
                  <Button
                    onClick={handleBatch} tooltip="Batch"
                    disabled={!reportName}
                    className="px-3 py-2 bg-gradient-to-r from-purple-500 to-purple-600 hover:from-purple-600 hover:to-purple-700 text-white font-medium shadow-lg hover:shadow-xl transform hover:scale-105 transition-all duration-200">
                    <i className="fa-solid fa-play mr-2"></i>
                    Batch
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Profile Cards — vùng scroll */}
        <div className="flex-1 min-h-0 flex flex-col rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
          {/* Table Header */}
          <div className="shrink-0 bg-gray-50 dark:bg-gray-900/50 border-b border-gray-200 dark:border-gray-700 px-6 py-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  className="w-4 h-4 text-blue-600 rounded border-gray-300 dark:border-gray-600 dark:bg-gray-700"
                  checked={selectedIds.length === (data?.data?.data?.data?.length || 0)}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedIds(map(data?.data?.data?.data || [], (profile) => profile.profile_id));
                    } else {
                      setSelectedIds([]);
                    }
                  }}
                />
                <span className="font-medium text-gray-700 dark:text-gray-300">
                  Select All ({selectedIds.length} selected)
                </span>
                <Button
                  onClick={() => setShowRangeModal(true)}
                  className="px-3 py-1 text-sm bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-200"
                >
                  <i className="fa-solid fa-list-ol mr-1"></i>
                  Select Range
                </Button>
                {isThreadsMode && (
                  <>
                    <Button
                      onClick={() => handleLoadProfilesInfo()}
                      className="px-3 py-1 text-sm bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-200"
                    >
                      <i className="fa-solid fa-download mr-1" />
                      Load Profiles Info
                    </Button>
                    <div>
                      <Select
                        value={sex}
                        onChange={(e) => setSex(e.target.value as 'male' | 'female')}
                        options={[
                          { value: 'male', label: 'Male' },
                          { value: 'female', label: 'Female' },
                        ]}
                      />
                    </div>
                  </>
                )}
              </div>
              <div className="text-sm text-gray-500 dark:text-gray-400">
                Total: {data?.data?.data?.data?.length || 0} profiles
              </div>
            </div>
          </div>

          {/* Profile Grid */}
          <div className="flex-1 min-h-0 overflow-y-auto">
            <LoadingWraper loading={isPending}>
              {(() => {
                const allProfiles = data?.data?.data?.data || [];

                return (
                  <>
                    <div className="divide-y divide-gray-200 dark:divide-gray-700 text-xs">
                      <div className={`hidden lg:grid gap-4 px-4 py-2 text-gray-500 dark:text-gray-400 font-medium ${isFacebookMode ? 'lg:grid-cols-[2fr_2fr_2fr_2fr_2fr_3fr]' : 'lg:grid-cols-[2fr_2fr_2fr_2fr_3fr]'}`}>
                        <div>Profile</div>
                        <div>Thông tin</div>
                        <div>Trạng thái</div>
                        {isFacebookMode && <div>Lịch Facebook</div>}
                        <div>Message</div>
                        <div>Thao tác</div>
                      </div>
                      {map(allProfiles, (profile, index) => (
                        <div key={profile.profile_id} className="px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors">
                          <div className={`grid grid-cols-1 gap-4 ${isFacebookMode ? 'lg:grid-cols-[2fr_2fr_2fr_2fr_2fr_3fr]' : 'lg:grid-cols-[2fr_2fr_2fr_2fr_3fr]'}`}>
                            {/* Selection & ID */}
                            <div className="flex items-center gap-3">
                              <input
                                type="checkbox"
                                checked={selectedIds.includes(profile.profile_id)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedIds(prev => [...prev, profile.profile_id]);
                                  } else {
                                    setSelectedIds(prev => prev.filter(id => id !== profile.profile_id));
                                  }
                                }}
                                className="rounded border-gray-300 dark:border-gray-600 dark:bg-gray-700 text-blue-600 focus:ring-blue-500"
                              />
                              <div>
                                <div className="font-semibold text-gray-900 dark:text-white">#{index + 1}</div>
                                <div className="text-gray-500 dark:text-gray-400">ID: {profile.profile_id}</div>
                              </div>
                            </div>

                            {/* Profile Info */}
                            <div>
                              <div className="font-medium text-gray-900 dark:text-white">{profile.name}</div>
                              <div className="text-gray-500 dark:text-gray-400">
                                {profile.proxy_ip}:{profile.proxy_port}
                              </div>
                              <div className="text-green-600 dark:text-green-400">
                                {profileResult?.[profile.profile_id]?.username}
                                {` - `}
                                {profileResult?.[profile.profile_id]?.sex}
                              </div>
                            </div>

                            {/* Status */}
                            <div>
                              <div className="flex items-center gap-2">
                                {openedList?.[profile.profile_id]?.open_time ? (
                                  <div className="flex items-center text-green-600 dark:text-green-400">
                                    <i className="fa-solid fa-check-circle mr-1"></i>
                                    <span className="text-sm">Active</span>
                                  </div>
                                ) : (
                                  <div className="flex items-center text-red-600 dark:text-red-400">
                                    <i className="fa-solid fa-times-circle mr-1"></i>
                                    <span>Inactive</span>
                                  </div>
                                )}
                              </div>
                              {isThreadsMode && (
                                <>
                                  <div className="text-gray-500 dark:text-gray-400 mt-1">
                                    {shortName(userMap?.[profile.profile_id]?.name || 'N/A')}
                                  </div>
                                  <div className="text-gray-500 dark:text-gray-400 mt-1">
                                    {shortName(userMap?.[profile.profile_id]?.quoteName || 'N/A')}
                                  </div>
                                </>
                              )}
                              {isFacebookMode && fbFolders[String(profile.profile_id)] && (
                                <div
                                  className="text-blue-600 dark:text-blue-400 mt-1 truncate"
                                  title={fbFolders[String(profile.profile_id)]}
                                >
                                  FB: {shortName(folderBaseName(fbFolders[String(profile.profile_id)]))}
                                </div>
                              )}
                            </div>

                            {/* Facebook schedule remaining */}
                            {isFacebookMode && (
                              <div>
                                {(() => {
                                  const remain = fbScheduleRemainMap[String(profile.profile_id)];
                                  const remaining = remain?.remaining || 0;
                                  const lastAt = remain?.lastScheduledAt ? new Date(remain.lastScheduledAt) : null;
                                  const dueSoon = remaining === 0 || (lastAt != null && lastAt.getTime() - scheduleNow <= DUE_SOON_MS);
                                  const title = remain
                                    ? `Đã đặt lịch thành công ${remain.successCount} bài. Còn ${remaining} lượt trong tương lai.${lastAt ? ` Lượt cuối: ${lastAt.toLocaleString()}` : ''}`
                                    : 'Chưa có lịch đăng Facebook';
                                  return (
                                    <div
                                      className={dueSoon ? 'text-amber-600 dark:text-amber-400' : 'text-indigo-600 dark:text-indigo-400'}
                                      title={title}
                                    >
                                      <div className="font-medium">Còn {remaining} lượt</div>
                                      {lastAt && (
                                        <div className="mt-1 text-gray-500 dark:text-gray-400">
                                          Đến {lastAt.toLocaleString()}
                                        </div>
                                      )}
                                      {dueSoon && <div className="mt-1">Sắp hết hạn</div>}
                                    </div>
                                  );
                                })()}
                              </div>
                            )}

                            {/* Message */}
                            <div>
                              <div id={`message-${profile.profile_id}`} className="text-sm text-gray-600 dark:text-gray-300 min-h-[20px]"></div>
                            </div>

                            {/* Manual Actions */}
                            <div>
                              <div className="flex flex-wrap gap-1">
                                <OpenProfle id={profile.profile_id} total={totalBrowsers} onOpen={() => setTotalBrowsers(prev => prev + 1)} />
                                {isThreadsMode && (
                                  <>
                                    <Button
                                      id={`random-folder-${profile.profile_id}`}
                                      onClick={() => handleRandomFolder(profile.profile_id)}
                                      tooltip="Random folder"
                                      className="px-2 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-200 text-xs"
                                    >
                                      <i className="fa-solid fa-arrow-rotate-right"></i>
                                    </Button>
                                    <Button
                                      onClick={() => handleShowInfo(userMap?.[profile.profile_id]?.path, profile.profile_id)}
                                      tooltip="Show info"
                                      className="px-2 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-200 text-xs"
                                    >
                                      <i className="fa-regular fa-eye"></i>
                                    </Button>
                                  </>
                                )}
                                <Button
                                  onClick={() => handleCopyWs(openedList?.[profile.profile_id]?.ws || '')}
                                  tooltip="Copy ws"
                                  className="px-2 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-200 text-xs"
                                >
                                  <i className="fa-solid fa-copy"></i>
                                </Button>
                                {isThreadsMode && (
                                  <>
                                    <Button
                                      id={`post-button-${profile.profile_id}`}
                                      tooltip="Post"
                                      onClick={() => clickPostButton(profile.profile_id, 'post', openedList, userMap)}
                                      className="px-2 py-1 bg-blue-100 hover:bg-blue-200 text-blue-700 dark:bg-blue-900/40 dark:hover:bg-blue-900/60 dark:text-blue-300 text-xs"
                                      disabled={!reportName || !openedList?.[profile.profile_id]?.ws}
                                    >
                                      <i className="fa-solid fa-circle-play"></i>
                                    </Button>
                                    <Button
                                      id={`quote-button-${profile.profile_id}`}
                                      onClick={() => clickPostButton(profile.profile_id, 'quote', openedList, userMap)}
                                      tooltip="Quote"
                                      className="px-2 py-1 bg-purple-100 hover:bg-purple-200 text-purple-700 dark:bg-purple-900/40 dark:hover:bg-purple-900/60 dark:text-purple-300 text-xs"
                                      disabled={!reportName || !openedList?.[profile.profile_id]?.ws}
                                    >
                                      <i className="fa-solid fa-retweet"></i>
                                    </Button>
                                    <Button
                                      onClick={() => setupNewAccount({ id: profile.profile_id, ws: openedList?.[profile.profile_id]?.ws, username: profile.name })}
                                      tooltip="Setup new account"
                                      id={`setup-new-account-${profile.profile_id}`}
                                      className="px-2 py-1 bg-green-100 hover:bg-green-200 text-green-700 dark:bg-green-900/40 dark:hover:bg-green-900/60 dark:text-green-300 text-xs"
                                    >
                                      <i className="fa-solid fa-user-plus"></i>
                                    </Button>
                                    <Button
                                      onClick={() => setupNewAccountMobile({ id: profile.profile_id, ws: openedList?.[profile.profile_id]?.ws, username: profile.name })}
                                      tooltip="Setup new account (mobile)"
                                      id={`setup-new-account-mobile-${profile.profile_id}`}
                                      className="px-2 py-1 bg-teal-100 hover:bg-teal-200 text-teal-700 dark:bg-teal-900/40 dark:hover:bg-teal-900/60 dark:text-teal-300 text-xs"
                                      disabled={!openedList?.[profile.profile_id]?.ws}
                                    >
                                      <i className="fa-solid fa-user-plus"></i>
                                    </Button>
                                    <Button
                                      id={`edit-folder-${profile.profile_id}`}
                                      tooltip="Edit folder for post"
                                      onClick={() => clickEditLatestPostButton(profile.profile_id, openedList, userMap, 'post')}
                                      className="px-2 py-1 bg-yellow-100 hover:bg-yellow-200 text-yellow-700 dark:bg-yellow-900/40 dark:hover:bg-yellow-900/60 dark:text-yellow-300 text-xs"
                                    >
                                      <i className="fa-solid fa-pen-to-square"></i>
                                    </Button>
                                    <Button
                                      id={`edit-folder-${profile.profile_id}`}
                                      tooltip="Edit folder for quote"
                                      onClick={() => clickEditLatestPostButton(profile.profile_id, openedList, userMap, 'quote')}
                                      className="px-2 py-1 bg-purple-100 hover:bg-purple-200 text-purple-700 dark:bg-purple-900/40 dark:hover:bg-purple-900/60 dark:text-purple-300 text-xs"
                                    >
                                      <i className="fa-solid fa-pen-to-square"></i>
                                    </Button>
                                    <Button
                                      tooltip="Open profile folder"
                                      className="px-2 py-1 bg-yellow-100 hover:bg-yellow-200 text-yellow-700 dark:bg-yellow-900/40 dark:hover:bg-yellow-900/60 dark:text-yellow-300 text-xs"
                                      onClick={() => windowInstance.api.openProfileFolder(profile.profile_id)}
                                    >
                                      <i className="fa-solid fa-folder-open"></i>
                                    </Button>
                                    <Button
                                      tooltip="Generate profile"
                                      className="px-2 py-1 bg-green-100 hover:bg-green-200 text-green-700 dark:bg-green-900/40 dark:hover:bg-green-900/60 dark:text-green-300 text-xs"
                                      onClick={() => handleGenerateProfile(sex, profile.profile_id)}
                                    >
                                      <i className="fa-brands fa-hubspot"></i>
                                    </Button>
                                    <Button
                                      tooltip="Change profile info"
                                      className="px-2 py-1 bg-blue-100 hover:bg-blue-200 text-blue-700 dark:bg-blue-900/40 dark:hover:bg-blue-900/60 dark:text-blue-300 text-xs"
                                      onClick={() => handleChangeProfileInfo(profile.profile_id)}
                                    >
                                      <i className="fa-regular fa-address-book"></i>
                                    </Button>
                                  </>
                                )}
                                <Button
                                  tooltip="Xóa profile"
                                  className="px-2 py-1 bg-red-600 hover:bg-red-700 text-white text-xs"
                                  onClick={() => handleDeleteProfiles([profile.profile_id])}
                                >
                                  <i className="fa-solid fa-user-minus"></i>
                                </Button>
                                {isThreadsMode && (
                                  <Button
                                    tooltip="Delete latest post"
                                    className="px-2 py-1 bg-red-100 hover:bg-red-200 text-red-700 dark:bg-red-900/40 dark:hover:bg-red-900/60 dark:text-red-300 text-xs"
                                    onClick={() => handleDeletePost({ user_id: profile.profile_id, ws: openedList?.[profile.profile_id]?.ws, username: profile.name })}
                                  >
                                    <i className="fa-solid fa-trash"></i>
                                  </Button>
                                )}
                                {isFacebookMode && (
                                  <>
                                    <Button
                                      tooltip="Thiết lập folder Facebook"
                                      className="px-2 py-1 bg-blue-100 hover:bg-blue-200 text-blue-700 dark:bg-blue-900/40 dark:hover:bg-blue-900/60 dark:text-blue-300 text-xs"
                                      onClick={() => openFbFolderModal([profile.profile_id])}
                                    >
                                      <i className="fa-brands fa-facebook"></i>
                                    </Button>
                                    <Button
                                      tooltip="Đặt lịch đăng bài"
                                      className="px-2 py-1 bg-indigo-100 hover:bg-indigo-200 text-indigo-700 dark:bg-indigo-900/40 dark:hover:bg-indigo-900/60 dark:text-indigo-300 text-xs"
                                      onClick={() => openScheduleModal([profile.profile_id])}
                                      disabled={!openedList?.[profile.profile_id]?.ws}
                                    >
                                      <i className="fa-solid fa-clock"></i>
                                    </Button>
                                  </>
                                )}
                                <Button
                                  tooltip="Copy 2FA code"
                                  className="px-2 py-1 shrink-0 bg-amber-100 hover:bg-amber-200 text-amber-800 dark:bg-amber-900/40 dark:hover:bg-amber-900/60 dark:text-amber-200 text-xs"
                                  onClick={async () => {
                                    try {
                                      const code = await windowInstance.api.fetchTwoFaToken(profile.tfa_secret);
                                      await navigator.clipboard.writeText(code);
                                      toast.success(`Đã copy code: ${code}`);
                                    } catch (e) {
                                      toast.error(e instanceof Error ? e.message : 'Lấy 2FA code thất bại');
                                    }
                                  }}
                                >
                                  <i className="fa-solid fa-copy"></i>
                                </Button>
                                <p className="hidden" id={`profile-info-${profile.profile_id}`}>
                                  {`${profile.name}||${userMap?.[profile.profile_id]?.path}||${userMap?.[profile.profile_id]?.quotePath}`}
                                </p>
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                );
              })()}
            </LoadingWraper>
          </div>
        </div>
      </div>
      <Dialog open={open} onClose={() => setOpen(false)}>
        <div className="p-4 flex flex-col gap-4">
          <div className="h-[400px]">
            <TextArea value={currentFolder.cap} />
          </div>
          <TextArea value={currentFolder.link} />
          <div className="flex gap-2">
            <Button onClick={() => handleOpenFolder(currentFolder.path)}>Mở folder</Button>
            <Button onClick={() => handleCopyLink(currentFolder.link)}>Copy link</Button>
            <Button onClick={() => saveHistoryTxt({ profile_id: currentFolder.profile_id, folder: currentFolder.path })}>Đánh dấu lịch sử</Button>
          </div>
        </div>
      </Dialog>

      {/* Range Selection Modal */}
      <Dialog open={showRangeModal} onClose={() => setShowRangeModal(false)} className="!max-w-md">
        <div className="p-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Select Profiles by Range</h3>
          <div className="space-y-4">
            <div className="flex gap-4">
              <div className="flex-1">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  From (profile number)
                </label>
                <Input
                  type="number"
                  value={rangeStart}
                  onChange={(e) => setRangeStart(e.target.value)}
                  placeholder="e.g., 1"
                  min="1"
                  max={data?.data?.data?.data?.length || 0}
                  className="w-full"
                />
              </div>
              <div className="flex-1">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  To (profile number)
                </label>
                <Input
                  type="number"
                  value={rangeEnd}
                  onChange={(e) => setRangeEnd(e.target.value)}
                  placeholder="e.g., 10"
                  min="1"
                  max={data?.data?.data?.data?.length || 0}
                  className="w-full"
                />
              </div>
            </div>
            <div className="text-sm text-gray-600 dark:text-gray-400">
              Total profiles available: {data?.data?.data?.data?.length || 0}
            </div>
            <div className="flex gap-3 pt-4">
              <Button
                onClick={handleRangeSelect}
                className="flex-1 px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white"
              >
                Select Range
              </Button>
              <Button
                onClick={() => {
                  setShowRangeModal(false);
                  setRangeStart('');
                  setRangeEnd('');
                }}
                className="flex-1 px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-200"
              >
                Cancel
              </Button>
            </div>
          </div>
        </div>
      </Dialog>

      {/* Proxy Modal */}
      <ProfileSettings
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
      />

      <ScheduleFacebookModal
        isOpen={showScheduleModal}
        profileIds={scheduleTargets.map((target) => target.profileId)}
        onClose={() => setShowScheduleModal(false)}
        onConfirm={handleConfirmSchedule}
        onHistoryChanged={loadFbScheduleHistory}
      />

      <FbFolderModal
        isOpen={showFbFolderModal}
        onClose={closeFbFolderModal}
        profileIds={fbFolderProfileIds}
        profiles={profiles}
        fbFolders={fbFolders}
        onSaved={handleFbFoldersSaved}
      />

      <AddProfileModal
        isOpen={showAddProfileModal}
        groupId={group_id}
        onClose={() => setShowAddProfileModal(false)}
        onSuccess={() => refetchProfiles()}
      />

      <ProxyModal
        isOpen={showProxyModal}
        onClose={() => setShowProxyModal(false)}
        selectedIds={selectedIds}
        selectedCount={selectedIds.length}
        onSuccess={() => {
          refetchProfiles();
        }}
      />
    </Layout>
  )
}

const OpenProfle = ({ id, total, onOpen }: { id: number, total: number, onOpen?: () => void }) => {
  const { mutate: openProfile, isPending: isOpenProfilePending } = useOpenProfile();
  return <Button
    onClick={() => { openProfile({ id, index: total }); onOpen?.() }}
    loading={isOpenProfilePending}
    className="px-2 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-200 text-xs"
    tooltip="Open profile"
  >
    <i className="fa-brands fa-chrome"></i>
  </Button>
}

export default Profiles;
