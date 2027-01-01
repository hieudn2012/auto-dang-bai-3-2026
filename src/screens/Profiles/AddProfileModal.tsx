import { memo, useState } from "react";
import Button from "@/components/Button";
import Dialog from "@/components/Dialog";
import TextArea from "@/components/TextArea";
import { toast } from "@/components/ToastContainer";
import { windowInstance } from "@/services/window";

type AddProfileModalProps = {
  isOpen: boolean;
  groupId: number;
  onClose: () => void;
  onSuccess: () => void;
};

const AddProfileModal = ({
  isOpen,
  groupId,
  onClose,
  onSuccess,
}: AddProfileModalProps) => {
  const [accountsText, setAccountsText] = useState("");
  const [creating, setCreating] = useState(false);
  const [summary, setSummary] = useState("");

  const accountCount = accountsText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean).length;

  const handleClose = () => {
    if (creating) return;
    setAccountsText("");
    setSummary("");
    onClose();
  };

  const handleCreate = async () => {
    if (groupId < 1) {
      toast.error("Chọn group trước khi thêm profile");
      return;
    }
    if (!accountsText.trim()) {
      toast.error("Nhập danh sách account");
      return;
    }

    setCreating(true);
    setSummary("");
    try {
      const result = await windowInstance.api.createProfilesFromAccounts({
        accountsText,
        groupId,
      });
      const failedLines = (result.results || [])
        .filter((item) => !item.ok)
        .map((item) => `${item.username}: ${item.error || "thất bại"}`);
      setSummary(
        `Thành công ${result.success}/${result.total}` +
        (failedLines.length ? `\n${failedLines.join("\n")}` : ""),
      );
      if (result.success) {
        toast.success(`Đã thêm ${result.success} profile`);
        onSuccess();
      }
      if (result.failed) {
        toast.error(`${result.failed} account tạo thất bại`);
      }
      if (result.success && !result.failed) {
        setAccountsText("");
        onClose();
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Thêm profile thất bại");
    } finally {
      setCreating(false);
    }
  };

  return (
    <Dialog open={isOpen} onClose={handleClose} className="!max-w-2xl">
      <div className="p-6">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">Thêm profile</h3>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
          Mỗi dòng một account theo format user|pass|2fa|cookie. Cookie sẽ được convert sang JSON.
          Proxy lấy random từ Cấu Hình. Ngôn ngữ cố định tiếng Anh. Profile được thêm vào group đang chọn.
        </p>
        <TextArea
          value={accountsText}
          onChange={(event) => setAccountsText(event.target.value)}
          placeholder={"61596844472813|password|2FASECRET|datr=...;c_user=...;xs=...\nuser2|pass2|2fa2|cookie2"}
          className="h-64 font-mono text-sm"
          disabled={creating}
        />
        <div className="mt-2 text-xs text-gray-500 dark:text-gray-400">
          {accountCount} account
        </div>
        {summary && (
          <pre className="mt-3 max-h-32 overflow-y-auto whitespace-pre-wrap text-xs text-gray-600 dark:text-gray-300">
            {summary}
          </pre>
        )}
        <div className="flex gap-3 pt-4">
          <Button
            onClick={handleCreate}
            loading={creating}
            disabled={!accountsText.trim()}
            className="flex-1 px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white"
          >
            Thêm profile
          </Button>
          <Button
            onClick={handleClose}
            disabled={creating}
            className="flex-1 px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-200"
          >
            Hủy
          </Button>
        </div>
      </div>
    </Dialog>
  );
};

export default memo(AddProfileModal);
