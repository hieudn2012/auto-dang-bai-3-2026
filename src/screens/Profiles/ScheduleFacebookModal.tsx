import { memo, useEffect, useMemo, useState } from "react";
import Button from "@/components/Button";
import Dialog from "@/components/Dialog";
import Input from "@/components/Input";
import Select from "@/components/Select";
import { toast } from "@/components/ToastContainer";
import { windowInstance } from "@/services/window";

type ScheduleHistoryItem = {
  profileId: number;
  scheduledAt: string;
  status: "success" | "failed";
  finishedAt: string;
  note: string;
};

export type FacebookScheduleConfig = {
  baseTime: string;
  count: number;
  intervalHours: 6 | 12 | 24;
  layout: 1 | 2;
};

type ScheduleFacebookModalProps = {
  isOpen: boolean;
  profileIds: number[];
  onClose: () => void;
  onConfirm: (config: FacebookScheduleConfig) => void;
  onHistoryChanged?: () => void;
};

const toDateTimeLocal = (date: Date) => {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const ScheduleFacebookModal = ({
  isOpen,
  profileIds,
  onClose,
  onConfirm,
  onHistoryChanged,
}: ScheduleFacebookModalProps) => {
  const [baseTime, setBaseTime] = useState(() => toDateTimeLocal(new Date()));
  const [count, setCount] = useState("1");
  const [intervalHours, setIntervalHours] = useState<6 | 12 | 24>(12);
  const [layout, setLayout] = useState<1 | 2>(1);
  const [history, setHistory] = useState<ScheduleHistoryItem[]>([]);
  const [activeTab, setActiveTab] = useState<"schedule" | "history">("schedule");
  const [deleting, setDeleting] = useState(false);
  const profileKey = profileIds.join(",");

  const applyHistory = (items: ScheduleHistoryItem[]) => {
    const selected = new Set(profileKey.split(",").filter(Boolean).map(Number));
    const relevant = (items || []).filter((item) => selected.has(item.profileId));
    setHistory([...relevant].reverse());
    return relevant;
  };

  useEffect(() => {
    if (!isOpen) {
      setActiveTab("schedule");
      return;
    }
    const load = async () => {
      if (!windowInstance.api?.loadFacebookScheduleHistory) return;
      const items = await windowInstance.api.loadFacebookScheduleHistory();
      const relevant = applyHistory(items || []);
      const latestSuccess = [...relevant]
        .filter((item) => item.status === "success")
        .sort((a, b) => new Date(b.finishedAt).getTime() - new Date(a.finishedAt).getTime())[0];
      setBaseTime(toDateTimeLocal(latestSuccess ? new Date(latestSuccess.scheduledAt) : new Date()));
    };
    load().catch(() => setHistory([]));
  }, [isOpen, profileKey]);

  useEffect(() => {
    if (!isOpen) return;
    const loadLayout = async () => {
      if (!windowInstance.api?.loadMainConfig) return;
      const config = await windowInstance.api.loadMainConfig();
      if (config?.facebookScheduleLayout === 1 || config?.facebookScheduleLayout === 2) {
        setLayout(config.facebookScheduleLayout);
      }
    };
    loadLayout().catch(() => {});
  }, [isOpen]);

  const handleLayoutChange = (nextLayout: 1 | 2) => {
    setLayout(nextLayout);
    windowInstance.api.saveMainConfig({ facebookScheduleLayout: nextLayout });
  };

  const preview = useMemo(() => {
    const base = new Date(baseTime);
    const times = Number(count);
    if (Number.isNaN(base.getTime()) || !Number.isInteger(times) || times < 1) return [];
    return Array.from({ length: Math.min(times, 8) }, (_, index) => {
      return new Date(base.getTime() + (index + 1) * intervalHours * 60 * 60 * 1000);
    });
  }, [baseTime, count, intervalHours]);

  const handleDeleteHistoryItem = async (item: ScheduleHistoryItem) => {
    if (!windowInstance.api?.deleteFacebookScheduleHistoryItem) return;
    setDeleting(true);
    try {
      const items = await windowInstance.api.deleteFacebookScheduleHistoryItem(item);
      applyHistory(items || []);
      onHistoryChanged?.();
      toast.success("Đã xóa lịch sử");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Xóa lịch sử thất bại");
    } finally {
      setDeleting(false);
    }
  };

  const handleClearHistory = async () => {
    if (!history.length) return;
    if (!window.confirm("Xóa tất cả lịch sử của các profile đang chọn?")) return;
    if (!windowInstance.api?.clearFacebookScheduleHistory) return;
    setDeleting(true);
    try {
      const items = await windowInstance.api.clearFacebookScheduleHistory(profileIds);
      applyHistory(items || []);
      onHistoryChanged?.();
      toast.success("Đã xóa tất cả lịch sử");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Xóa lịch sử thất bại");
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirm = () => {
    const times = Number(count);
    if (Number.isNaN(new Date(baseTime).getTime())) {
      toast.error("Chọn mốc thời gian");
      return;
    }
    if (!Number.isInteger(times) || times < 1) {
      toast.error("Số lần phải lớn hơn 0");
      return;
    }
    onConfirm({ baseTime, count: times, intervalHours, layout });
  };

  const tabClass = (tab: "schedule" | "history") =>
    `py-2 px-4 border-b-2 font-medium text-sm ${
      activeTab === tab
        ? "border-indigo-500 text-indigo-600 dark:text-indigo-400"
        : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300 dark:text-gray-400 dark:hover:text-gray-200 dark:hover:border-gray-600"
    }`;

  return (
    <Dialog open={isOpen} onClose={onClose} className="!max-w-lg">
      <div className="p-6">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">Đặt lịch đăng bài</h3>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
          Lần đầu cách mốc thời gian đúng bằng khoảng cách đã chọn. Mỗi lần sau cộng thêm khoảng cách đó.
          Áp dụng cho {profileIds.length} profile. Mốc mặc định là giờ đăng của lần thành công gần nhất.
        </p>
        <div className="border-b border-gray-200 dark:border-gray-700 mb-4">
          <nav className="flex -mb-px">
            <button type="button" onClick={() => setActiveTab("schedule")} className={tabClass("schedule")}>
              Đặt lịch
            </button>
            <button type="button" onClick={() => setActiveTab("history")} className={tabClass("history")}>
              Lịch sử
            </button>
          </nav>
        </div>
        {activeTab === "schedule" ? (
          <div className="space-y-4">
            <Input
              label="Mốc thời gian"
              type="datetime-local"
              value={baseTime}
              onChange={(event) => setBaseTime(event.target.value)}
            />
            <Input
              label="Số lần"
              type="number"
              min="1"
              value={count}
              onChange={(event) => setCount(event.target.value)}
            />
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Layout</label>
              <Select
                value={layout}
                onChange={(event) => handleLayoutChange(Number(event.target.value) as 1 | 2)}
                options={[
                  { value: 1, label: "Layout 1" },
                  { value: 2, label: "Layout 2" },
                ]}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Khoảng cách</label>
              <Select
                value={intervalHours}
                onChange={(event) => setIntervalHours(Number(event.target.value) as 6 | 12 | 24)}
                options={[
                  { value: 6, label: "6 giờ" },
                  { value: 12, label: "12 giờ" },
                  { value: 24, label: "24 giờ" },
                ]}
              />
            </div>
            {preview.length > 0 && (
              <div className="text-xs text-gray-600 dark:text-gray-300 space-y-1">
                {preview.map((date, index) => (
                  <div key={date.toISOString()}>
                    Lần {index + 1}: {date.toLocaleString()}
                  </div>
                ))}
                {Number(count) > preview.length && <div>...</div>}
              </div>
            )}
          </div>
        ) : (
          <div>
            <div className="flex justify-end mb-3">
              <Button
                onClick={handleClearHistory}
                disabled={deleting || history.length === 0}
                className="px-3 py-1.5 bg-red-500 hover:bg-red-600 text-white text-sm"
              >
                Xóa tất cả
              </Button>
            </div>
            <div className="max-h-80 overflow-y-auto space-y-2">
              {history.length === 0 && (
                <div className="text-xs text-gray-500 dark:text-gray-400">Chưa có lịch sử</div>
              )}
              {history.map((item, index) => (
                <div key={`${item.finishedAt}-${item.profileId}-${index}`} className="flex items-start justify-between gap-2 text-xs text-gray-600 dark:text-gray-300">
                  <div>
                    <span className={item.status === "success" ? "text-green-600 dark:text-green-400" : "text-red-600 dark:text-red-400"}>
                      {item.status === "success" ? "Thành công" : "Thất bại"}
                    </span>
                    {` · #${item.profileId} · ${new Date(item.scheduledAt).toLocaleString()}`}
                    {item.note ? ` · ${item.note}` : ""}
                  </div>
                  <Button
                    onClick={() => handleDeleteHistoryItem(item)}
                    tooltip="Xóa lịch sử này"
                    disabled={deleting}
                    className="shrink-0 px-2 py-1 bg-red-100 hover:bg-red-200 text-red-700 dark:bg-red-900/40 dark:hover:bg-red-900/60 dark:text-red-300"
                  >
                    <i className="fa-solid fa-trash"></i>
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="flex gap-3 pt-4">
          <Button onClick={handleConfirm} className="flex-1 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white">
            OK
          </Button>
          <Button
            onClick={onClose}
            className="flex-1 px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-200"
          >
            Hủy
          </Button>
        </div>
      </div>
    </Dialog>
  );
};

export default memo(ScheduleFacebookModal);
