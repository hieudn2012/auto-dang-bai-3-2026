import { memo, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Button from "@/components/Button";
import Dialog from "@/components/Dialog";
import { toast } from "@/components/ToastContainer";
import { windowInstance } from "@/services/window";

const folderBaseName = (folderPath: string) => {
  const parts = folderPath.split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] || folderPath;
};

const shortFolderLabel = (folderPath: string) => {
  const name = folderBaseName(folderPath);
  const maxLength = 28;
  if (name.length <= maxLength) return name;
  return `${name.slice(0, 12)}...${name.slice(-12)}`;
};

const FolderPath = ({ path }: { path: string }) => {
  const [showTooltip, setShowTooltip] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const pathRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showTooltip || !pathRef.current) return;
    const update = () => {
      const rect = pathRef.current!.getBoundingClientRect();
      setPos({
        top: rect.top - 8,
        left: rect.left + rect.width / 2,
      });
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [showTooltip]);

  if (!path) {
    return (
      <div className="text-xs text-gray-600 dark:text-gray-300 mt-1">
        Chưa chọn folder
      </div>
    );
  }

  return (
    <>
      <div
        ref={pathRef}
        className="text-xs text-gray-600 dark:text-gray-300 mt-1 truncate max-w-[280px] cursor-default"
        onMouseEnter={() => setShowTooltip(true)}
        onMouseLeave={() => setShowTooltip(false)}
      >
        {shortFolderLabel(path)}
      </div>
      {showTooltip && createPortal(
        <div
          className="fixed z-[9999] max-w-md px-2 py-1 bg-gray-800 text-white text-xs rounded break-all pointer-events-none -translate-x-1/2 -translate-y-full"
          style={{ top: pos.top, left: pos.left }}
        >
          {path}
          <div className="absolute top-full left-1/2 -translate-x-1/2 -mt-px w-0 h-0 border-l-4 border-r-4 border-t-4 border-transparent border-t-gray-800"></div>
        </div>,
        document.body
      )}
    </>
  );
};

type ProfileOption = {
  profile_id: number;
  name?: string;
};

type FbFolderDraft = {
  profileId: number;
  name: string;
  folder: string;
};

type FbFolderModalProps = {
  isOpen: boolean;
  onClose: () => void;
  profileIds: number[];
  profiles: ProfileOption[];
  fbFolders: Record<string, string>;
  onSaved: (map: Record<string, string>) => void;
};

const FbFolderModal = ({
  isOpen,
  onClose,
  profileIds,
  profiles,
  fbFolders,
  onSaved,
}: FbFolderModalProps) => {
  const [drafts, setDrafts] = useState<FbFolderDraft[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setDrafts([]);
      return;
    }
    setDrafts(profileIds.map((id) => {
      const profile = profiles.find((item) => item.profile_id === id);
      return {
        profileId: id,
        name: profile?.name || String(id),
        folder: fbFolders[String(id)] || "",
      };
    }));
  }, [isOpen, profileIds, profiles, fbFolders]);

  const handleClose = () => {
    if (saving) return;
    onClose();
  };

  const handlePickFolder = async (profileId: number) => {
    const folder = await windowInstance.api.openDialogFolder("directory");
    if (!folder) return;
    setDrafts((prev) => prev.map((item) => (
      item.profileId === profileId ? { ...item, folder } : item
    )));
  };

  const handleCopyFolder = async (folder: string) => {
    if (!folder) {
      toast.error("Chưa có folder để copy");
      return;
    }
    await navigator.clipboard.writeText(folder);
    toast.success("Đã copy path folder");
  };

  const handleSave = async () => {
    const missing = drafts.filter((item) => !item.folder.trim());
    if (missing.length) {
      toast.error("Chọn folder cho tất cả profile trong danh sách");
      return;
    }
    setSaving(true);
    try {
      const map = await windowInstance.api.saveFacebookPostFolders(
        drafts.map(({ profileId, folder }) => ({ profileId, folder }))
      );
      onSaved(map || {});
      onClose();
      toast.success("Đã lưu folder Facebook");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Lưu folder Facebook thất bại");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={isOpen} onClose={handleClose} className="!max-w-2xl">
      <div className="p-6">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">Thiết lập folder Facebook</h3>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
          Mỗi profile gắn với một folder. Mapping được lưu vào file và vẫn còn sau khi mở lại app.
        </p>
        <div className="max-h-[420px] overflow-y-auto space-y-3">
          {drafts.map((item) => (
            <div key={item.profileId} className="rounded-lg border border-gray-200 dark:border-gray-700 p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium text-gray-900 dark:text-white">
                    {item.name}
                    <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">ID {item.profileId}</span>
                  </div>
                  <FolderPath path={item.folder} />
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    onClick={() => handleCopyFolder(item.folder)}
                    tooltip="Copy path folder"
                    className="px-3 py-2 bg-gray-200 hover:bg-gray-300 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-200 text-sm"
                    disabled={saving || !item.folder}
                  >
                    <i className="fa-solid fa-copy"></i>
                  </Button>
                  <Button
                    onClick={() => handlePickFolder(item.profileId)}
                    className="px-3 py-2 bg-blue-500 hover:bg-blue-600 text-white text-sm"
                    disabled={saving}
                  >
                    Chọn folder
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="flex gap-3 pt-4">
          <Button
            onClick={handleSave}
            loading={saving}
            className="flex-1 px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white"
          >
            OK
          </Button>
          <Button
            onClick={handleClose}
            disabled={saving}
            className="flex-1 px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-200"
          >
            Hủy
          </Button>
        </div>
      </div>
    </Dialog>
  );
};

export default memo(FbFolderModal);
