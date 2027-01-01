import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import puppeteer, { ElementHandle, HTTPRequest, Page } from "puppeteer";
import { loadFacebookPostFolders, waitRandom } from "./common";

export type FacebookScheduleInterval = 6 | 12 | 24;
export type FacebookScheduleLayout = 1 | 2;

export type FacebookSchedulePostParams = {
  ws: string;
  profileId: number;
  baseTime: string;
  count: number;
  intervalHours: FacebookScheduleInterval;
  layout: FacebookScheduleLayout;
};

export type FacebookScheduleSlot = {
  caption: string;
  videoPath: string;
  scheduledAt: string;
  dateLabel: string;
  timeLabel: string;
  status: "success" | "failed";
  note: string;
};

export type FacebookScheduleHistoryItem = {
  profileId: number;
  scheduledAt: string;
  status: "success" | "failed";
  finishedAt: string;
  note: string;
};

export type FacebookSchedulePostPick = {
  ws: string;
  profileId: number;
  folder: string;
  captionCount: number;
  videoCount: number;
  uploadSuccess: boolean;
  slots: FacebookScheduleSlot[];
};

type VideoUploadRequest = {
  url: string;
  done: boolean;
  failed: boolean;
  status?: number;
};

const VIDEO_EXT_RE = /\.mp4$/i;
const FACEBOOK_CREATE_POST_URL = "https://www.facebook.com/post/create";
const FACEBOOK_PROFILE_URL = "https://www.facebook.com/profile.php";
const FACEBOOK_REEL_CAPTION_SELECTOR = 'div[role="textbox"][contenteditable="true"][aria-label="Describe your reel..."]';
const FACEBOOK_NEXT_BUTTON_SELECTOR = 'div[role="button"][aria-label="Next" i]';
const FACEBOOK_VIDEO_INPUT_SELECTOR = 'input[type="file"][accept*="video/mp4"]';
const FACEBOOK_OPTION_SWITCH_SELECTOR = 'input[type="checkbox"][role="switch"][dir="ltr"][aria-hidden="true"][tabindex="-1"][aria-checked="false"]:not([data-auto-logging-id])';
const FACEBOOK_DATE_SELECTOR = 'input[role="combobox"][aria-autocomplete="none"]:not([aria-haspopup="listbox"])';
const FACEBOOK_TIME_SELECTOR = 'input[role="combobox"][aria-autocomplete="none"][aria-haspopup="listbox"][autocomplete="off"]';
const UPLOAD_CHECK_INTERVAL_MS = 3000;
const UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;
const GRAPHQL_TIMEOUT_MS = 3 * 60 * 1000;
const SCHEDULE_HISTORY_FILE = "facebook-schedule-history.txt";
const SCHEDULE_POST_SELECTOR = 'xpath///span[translate(normalize-space(), "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz")="schedule post"]';
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const stepDelay = () => waitRandom(2000, 4000);

const historyFilePath = () => path.join(app.getPath("userData"), SCHEDULE_HISTORY_FILE);

export const loadFacebookScheduleHistory = async (): Promise<FacebookScheduleHistoryItem[]> => {
  const file = historyFilePath();
  if (!fs.existsSync(file)) return [];

  const items: FacebookScheduleHistoryItem[] = [];
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const [profileId, scheduledAt, status, finishedAt, ...noteParts] = trimmed.split(" || ");
    if (!profileId || !scheduledAt || (status !== "success" && status !== "failed")) continue;
    items.push({
      profileId: Number(profileId),
      scheduledAt,
      status,
      finishedAt: finishedAt || "",
      note: noteParts.join(" || "),
    });
  }
  return items;
};

const historyLine = (item: FacebookScheduleHistoryItem) => {
  const note = item.note.replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim();
  return `${item.profileId} || ${item.scheduledAt} || ${item.status} || ${item.finishedAt} || ${note}`;
};

const writeFacebookScheduleHistory = (items: FacebookScheduleHistoryItem[]) => {
  const file = historyFilePath();
  const content = items.map(historyLine).join("\n");
  fs.writeFileSync(file, content ? `${content}\n` : "", "utf8");
};

const sameHistoryItem = (left: FacebookScheduleHistoryItem, right: FacebookScheduleHistoryItem) => {
  return left.profileId === right.profileId
    && left.scheduledAt === right.scheduledAt
    && left.status === right.status
    && left.finishedAt === right.finishedAt
    && (left.note || "") === (right.note || "");
};

const appendFacebookScheduleHistory = async (item: FacebookScheduleHistoryItem) => {
  const file = historyFilePath();
  fs.appendFileSync(file, `${historyLine(item)}\n`, "utf8");
  console.log("[facebook-schedule] history", item);
};

export const deleteFacebookScheduleHistoryItem = async (item: FacebookScheduleHistoryItem) => {
  const items = await loadFacebookScheduleHistory();
  const index = items.findIndex((current) => sameHistoryItem(current, item));
  if (index < 0) return items;
  items.splice(index, 1);
  writeFacebookScheduleHistory(items);
  return items;
};

export const clearFacebookScheduleHistory = async (profileIds: number[] = []) => {
  const items = await loadFacebookScheduleHistory();
  const selected = new Set(profileIds.map(Number));
  const next = selected.size ? items.filter((item) => !selected.has(item.profileId)) : [];
  writeFacebookScheduleHistory(next);
  return next;
};

const isFacebookGraphqlUrl = (url: string) => {
  try {
    const parsed = new URL(url);
    return parsed.origin === "https://www.facebook.com" && parsed.pathname.startsWith("/api/graphql");
  } catch {
    return url.startsWith("https://www.facebook.com/api/graphql");
  }
};

const waitForGraphqlSuccess = async (requests: Map<HTTPRequest, VideoUploadRequest>) => {
  const start = Date.now();
  let stableSuccessCount = -1;

  while (Date.now() - start < GRAPHQL_TIMEOUT_MS) {
    await new Promise((resolve) => setTimeout(resolve, UPLOAD_CHECK_INTERVAL_MS));
    const items = [...requests.values()];
    const pending = items.filter((item) => !item.done);
    const failed = items.filter((item) => item.failed || (item.done && !isSuccessStatus(item.status)));
    const success = items.filter((item) => item.done && isSuccessStatus(item.status));

    console.log("[facebook-schedule] graphql check", {
      total: items.length,
      pending: pending.length,
      success: success.length,
      failed: failed.length,
    });

    if (failed.length) {
      throw new Error(`Schedule Post thất bại: ${failed.length}/${items.length} graphql request không success`);
    }
    if (items.length > 0 && pending.length === 0 && success.length === items.length) {
      if (stableSuccessCount === items.length) {
        console.log("[facebook-schedule] graphql thành công", { total: items.length });
        return;
      }
      stableSuccessCount = items.length;
      continue;
    }
    stableSuccessCount = -1;
  }

  throw new Error("Timeout: chưa xác nhận graphql của Schedule Post");
};

const formatScheduleDate = (date: Date) => {
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
};

const formatScheduleDateLayout2 = (date: Date) => {
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
};

const caseInsensitiveSpan = (text: string) => {
  const lower = text.toLowerCase();
  return `xpath///span[translate(normalize-space(.), "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz")="${lower}"]`;
};

const formatScheduleTime = (date: Date) => {
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
};

const splitCaptions = (raw: string) => {
  return raw
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((caption) => caption.trim())
    .filter((caption) => caption.length > 0);
};

const pickRandom = <T,>(items: T[]) => {
  return items[Math.floor(Math.random() * items.length)];
};

const isFacebookVideoUploadUrl = (url: string) => {
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname.includes("rupload") &&
      parsed.hostname.endsWith("up.facebook.com") &&
      parsed.pathname.includes("/fb_video")
    );
  } catch {
    return url.includes("rupload") && url.includes("up.facebook.com") && url.includes("/fb_video");
  }
};

const isSuccessStatus = (status?: number) => {
  return typeof status === "number" && status >= 200 && status < 300;
};

const waitForVideoUploadSuccess = async (uploads: Map<HTTPRequest, VideoUploadRequest>) => {
  const start = Date.now();
  let stableSuccessCount = -1;

  while (Date.now() - start < UPLOAD_TIMEOUT_MS) {
    await new Promise((resolve) => setTimeout(resolve, UPLOAD_CHECK_INTERVAL_MS));

    const items = [...uploads.values()];
    const pending = items.filter((item) => !item.done);
    const failed = items.filter((item) => item.failed || (item.done && !isSuccessStatus(item.status)));
    const success = items.filter((item) => item.done && isSuccessStatus(item.status));

    console.log("[facebook-schedule] upload check", {
      total: items.length,
      pending: pending.length,
      success: success.length,
      failed: failed.length,
      requests: items.map((item) => ({
        url: item.url,
        status: item.status,
        done: item.done,
        failed: item.failed,
      })),
    });

    if (failed.length) {
      throw new Error(`Upload video thất bại: ${failed.length}/${items.length} request không success`);
    }

    if (items.length > 0 && pending.length === 0 && success.length === items.length) {
      if (stableSuccessCount === items.length) {
        console.log("[facebook-schedule] upload video thành công", {
          total: items.length,
          urls: items.map((item) => item.url),
        });
        return;
      }
      stableSuccessCount = items.length;
      continue;
    }

    stableSuccessCount = -1;
  }

  throw new Error("Timeout: chưa xác nhận upload video thành công");
};

const uploadFacebookVideo = async (page: Page, videoPath: string, beforeWait?: () => Promise<void>) => {
  const uploads = new Map<HTTPRequest, VideoUploadRequest>();

  const onRequest = (request: HTTPRequest) => {
    const url = request.url();
    if (!isFacebookVideoUploadUrl(url)) return;
    uploads.set(request, { url, done: false, failed: false });
    console.log("[facebook-schedule] upload request", url);
  };

  const onResponse = (response: { url: () => string; status: () => number; request: () => HTTPRequest }) => {
    const request = response.request();
    const current = uploads.get(request);
    if (!current) return;
    current.done = true;
    current.status = response.status();
    current.failed = !isSuccessStatus(current.status);
    console.log("[facebook-schedule] upload response", {
      url: current.url,
      status: current.status,
    });
  };

  const onRequestFailed = (request: HTTPRequest) => {
    const current = uploads.get(request);
    if (!current) return;
    current.done = true;
    current.failed = true;
    console.log("[facebook-schedule] upload request failed", current.url);
  };

  page.on("request", onRequest);
  page.on("response", onResponse);
  page.on("requestfailed", onRequestFailed);

  try {
    const input = await page.waitForSelector(FACEBOOK_VIDEO_INPUT_SELECTOR, { timeout: 30000 });
    if (!input) {
      throw new Error("Không tìm thấy input upload video trên Facebook");
    }

    console.log("[facebook-schedule] upload video", videoPath);
    await input.uploadFile(videoPath);
    if (beforeWait) await beforeWait();
    await waitForVideoUploadSuccess(uploads);
  } finally {
    page.off("request", onRequest);
    page.off("response", onResponse);
    page.off("requestfailed", onRequestFailed);
  }
};

const clickLast = async (page: Page, selector: string, label: string) => {
  const handles = await page.$$(selector);
  const handle = handles[handles.length - 1];
  if (!handle) {
    throw new Error(`Không tìm thấy ${label}`);
  }
  await handle.click();
  return handle;
};

const typeCaptionLikeUser = async (page: Page, caption: string) => {
  for (const char of caption) {
    if (char === "\n") {
      await page.keyboard.down("Shift");
      await page.keyboard.press("Enter");
      await page.keyboard.up("Shift");
    } else {
      await page.keyboard.type(char);
    }
    await waitRandom(8, 20);
  }
};

const fillCombobox = async (input: ElementHandle<Element>, page: Page, value: string) => {
  await input.click({ clickCount: 3 });
  await page.keyboard.down("Control");
  await page.keyboard.press("KeyA");
  await page.keyboard.up("Control");
  await page.keyboard.type(value, { delay: 80 });
  await page.keyboard.press("Enter");
};

const scheduleFacebookPost = async (page: Page, caption: string, scheduledAt: Date) => {
  const dateLabel = formatScheduleDate(scheduledAt);
  const timeLabel = formatScheduleTime(scheduledAt);
  console.log("[facebook-schedule] schedule", { caption, dateLabel, timeLabel });

  await stepDelay();
  console.log("[facebook-schedule] focus caption");
  await clickLast(
    page,
    'p[dir="auto"]:has(br[data-lexical-managed-linebreak="true"])',
    "ô caption",
  );

  await stepDelay();
  console.log("[facebook-schedule] type caption");
  await typeCaptionLikeUser(page, caption);

  await stepDelay();
  console.log("[facebook-schedule] enable option");
  const optionSwitch = await page.evaluateHandle((selector) => {
    const caption = document.querySelector('p[dir="auto"] br[data-lexical-managed-linebreak="true"]');
    const root = caption?.closest('[role="dialog"]') || document;
    const matches = [...root.querySelectorAll(selector)].filter((node) => !node.hasAttribute("data-auto-logging-id"));
    return matches[0] || null;
  }, FACEBOOK_OPTION_SWITCH_SELECTOR);
  const switchElement = optionSwitch.asElement();
  if (!switchElement) {
    throw new Error("Không tìm thấy switch bật option trong khung đăng bài");
  }
  const switchInfo = await switchElement.evaluate((node) => ({
    labelledBy: (node as HTMLInputElement).getAttribute("aria-labelledby"),
    checked: (node as HTMLInputElement).getAttribute("aria-checked"),
    loggingId: (node as HTMLInputElement).getAttribute("data-auto-logging-id"),
  }));
  console.log("[facebook-schedule] option switch", switchInfo);
  await switchElement.click();

  await stepDelay();
  console.log("[facebook-schedule] click Schedule");
  await clickLast(page, 'xpath///span[normalize-space()="Schedule"]', "Schedule");

  await stepDelay();
  const dateInput = await page.waitForSelector(FACEBOOK_DATE_SELECTOR, { timeout: 15000 });
  const timeInput = await page.waitForSelector(FACEBOOK_TIME_SELECTOR, { timeout: 15000 });
  if (!dateInput || !timeInput) {
    throw new Error("Không tìm thấy ô ngày hoặc giờ");
  }
  const timeValue = await timeInput.evaluate((node) => (node as HTMLInputElement).value || "");
  console.log("[facebook-schedule] time field", timeValue);

  console.log("[facebook-schedule] set date", dateLabel);
  await fillCombobox(dateInput, page, dateLabel);

  await stepDelay();
  console.log("[facebook-schedule] set time", timeLabel);
  await fillCombobox(timeInput, page, timeLabel);

  await stepDelay();
  console.log("[facebook-schedule] click Done");
  await clickLast(page, 'xpath///span[normalize-space()="Done"]', "Done");

  await confirmScheduleByGraphql(page, async () => {
    await stepDelay();
    console.log("[facebook-schedule] click Schedule post");
    await clickLast(page, SCHEDULE_POST_SELECTOR, "Schedule post");
  });
  console.log("[facebook-schedule] scheduled", { dateLabel, timeLabel });
};

const confirmScheduleByGraphql = async (page: Page, clickSchedule: () => Promise<void>) => {
  const graphqlRequests = new Map<HTTPRequest, VideoUploadRequest>();
  const onRequest = (request: HTTPRequest) => {
    const url = request.url();
    if (!isFacebookGraphqlUrl(url)) return;
    graphqlRequests.set(request, { url, done: false, failed: false });
  };
  const onResponse = (response: { status: () => number; request: () => HTTPRequest }) => {
    const current = graphqlRequests.get(response.request());
    if (!current) return;
    current.done = true;
    current.status = response.status();
    current.failed = !isSuccessStatus(current.status);
  };
  const onRequestFailed = (request: HTTPRequest) => {
    const current = graphqlRequests.get(request);
    if (!current) return;
    current.done = true;
    current.failed = true;
  };

  page.on("request", onRequest);
  page.on("response", onResponse);
  page.on("requestfailed", onRequestFailed);
  try {
    await clickSchedule();
    await waitForGraphqlSuccess(graphqlRequests);
  } finally {
    page.off("request", onRequest);
    page.off("response", onResponse);
    page.off("requestfailed", onRequestFailed);
  }
};

const clickLayout2Switch = async (page: Page) => {
  const optionSwitch = await page.evaluateHandle((selector) => {
    const caption = document.querySelector('div[role="textbox"][aria-label="Describe your reel..."]');
    const root = caption?.closest('[role="dialog"]') || document;
    const matches = [...root.querySelectorAll(selector)].filter((node) => !node.hasAttribute("data-auto-logging-id"));
    return matches[0] || null;
  }, FACEBOOK_OPTION_SWITCH_SELECTOR);
  const switchElement = optionSwitch.asElement();
  if (!switchElement) {
    throw new Error("Không tìm thấy switch bật option trong khung reel");
  }
  await switchElement.click();
};

const scheduleFacebookPostLayout2 = async (page: Page, caption: string, videoPath: string, scheduledAt: Date) => {
  const dateLabel = formatScheduleDateLayout2(scheduledAt);
  const timeLabel = formatScheduleTime(scheduledAt);
  console.log("[facebook-schedule] layout 2", { caption, videoPath, dateLabel, timeLabel });

  await stepDelay();
  console.log("[facebook-schedule] click What's on your mind?");
  await clickLast(page, caseInsensitiveSpan("What's on your mind?"), "What's on your mind?");

  await stepDelay();
  await uploadFacebookVideo(page, videoPath, async () => {
    await stepDelay();
    console.log("[facebook-schedule] click Next");
    await clickLast(page, caseInsensitiveSpan("Next"), "Next");
  });

  await stepDelay();
  console.log("[facebook-schedule] click Next button");
  await clickLast(page, FACEBOOK_NEXT_BUTTON_SELECTOR, "Next");

  await stepDelay();
  console.log("[facebook-schedule] click Next button again");
  await clickLast(page, FACEBOOK_NEXT_BUTTON_SELECTOR, "Next");

  await stepDelay();
  console.log("[facebook-schedule] focus reel caption");
  const captionInput = await page.waitForSelector(FACEBOOK_REEL_CAPTION_SELECTOR, { timeout: 15000 });
  if (!captionInput) {
    throw new Error("Không tìm thấy ô caption reel");
  }
  await captionInput.click();

  await stepDelay();
  console.log("[facebook-schedule] type caption");
  await typeCaptionLikeUser(page, caption);

  await stepDelay();
  console.log("[facebook-schedule] enable option");
  await clickLayout2Switch(page);

  await stepDelay();
  console.log("[facebook-schedule] click Scheduling options");
  await clickLast(page, caseInsensitiveSpan("Scheduling options"), "Scheduling options");

  await stepDelay();
  const dateInput = await page.waitForSelector(FACEBOOK_DATE_SELECTOR, { timeout: 15000 });
  const timeInput = await page.waitForSelector(FACEBOOK_TIME_SELECTOR, { timeout: 15000 });
  if (!dateInput || !timeInput) {
    throw new Error("Không tìm thấy ô ngày hoặc giờ");
  }

  console.log("[facebook-schedule] set date", dateLabel);
  await fillCombobox(dateInput, page, dateLabel);

  await stepDelay();
  console.log("[facebook-schedule] set time", timeLabel);
  await fillCombobox(timeInput, page, timeLabel);

  await stepDelay();
  console.log("[facebook-schedule] click Schedule for later");
  await clickLast(page, caseInsensitiveSpan("Schedule for later"), "Schedule for later");

  await confirmScheduleByGraphql(page, async () => {
    await stepDelay();
    console.log("[facebook-schedule] click Schedule");
    await clickLast(page, caseInsensitiveSpan("Schedule"), "Schedule");
  });
  console.log("[facebook-schedule] layout 2 scheduled", { dateLabel, timeLabel });
};

/** Map profile id to folder, upload video, then schedule the post. */
export const prepareFacebookSchedulePost = async ({
  ws,
  profileId,
  baseTime,
  count,
  intervalHours,
  layout,
}: FacebookSchedulePostParams): Promise<FacebookSchedulePostPick> => {
  console.log("[facebook-schedule] input", { ws, profileId, baseTime, count, intervalHours, layout });

  const base = new Date(baseTime);
  if (Number.isNaN(base.getTime())) {
    throw new Error("Mốc thời gian không hợp lệ");
  }
  if (!Number.isInteger(count) || count < 1) {
    throw new Error("Số lần phải là số nguyên lớn hơn 0");
  }
  if (![6, 12, 24].includes(intervalHours)) {
    throw new Error("Khoảng cách chỉ nhận 6h, 12h hoặc 24h");
  }
  if (layout !== 1 && layout !== 2) {
    throw new Error("Layout chỉ nhận 1 hoặc 2");
  }

  const folderMap = await loadFacebookPostFolders();
  const folder = folderMap[String(profileId)];
  if (!folder) {
    throw new Error(`Profile ${profileId} chưa được mapping folder Facebook`);
  }
  if (!fs.existsSync(folder)) {
    throw new Error(`Folder không tồn tại: ${folder}`);
  }

  const capPath = path.join(folder, "cap.txt");
  if (!fs.existsSync(capPath)) {
    throw new Error(`Không tìm thấy cap.txt trong ${folder}`);
  }

  const captions = splitCaptions(fs.readFileSync(capPath, "utf8"));
  const videos = fs
    .readdirSync(folder)
    .filter((fileName) => VIDEO_EXT_RE.test(fileName))
    .map((fileName) => path.join(folder, fileName));

  console.log("[facebook-schedule] folder", {
    profileId,
    folder,
    captionCount: captions.length,
    videos,
  });

  if (!captions.length) {
    throw new Error(`cap.txt không có caption (tách bằng dòng trống): ${capPath}`);
  }
  if (!videos.length) {
    throw new Error(`Không tìm thấy file .mp4 trong ${folder}`);
  }

  const browser = await puppeteer.connect({
    browserWSEndpoint: ws,
    defaultViewport: null,
  });
  const slots: FacebookScheduleSlot[] = [];

  try {
    for (let index = 0; index < count; index++) {
      const scheduledAt = new Date(base.getTime() + (index + 1) * intervalHours * 60 * 60 * 1000);
      const caption = pickRandom(captions);
      const videoPath = pickRandom(videos);
      console.log("[facebook-schedule] picked", {
        index: index + 1,
        count,
        caption,
        videoPath,
        scheduledAt: scheduledAt.toISOString(),
      });

      const scheduledAtIso = scheduledAt.toISOString();
      const dateLabel = layout === 2 ? formatScheduleDateLayout2(scheduledAt) : formatScheduleDate(scheduledAt);
      const page = await browser.newPage();
      try {
        if (layout === 2) {
          console.log("[facebook-schedule] open page", FACEBOOK_PROFILE_URL);
          await page.goto(FACEBOOK_PROFILE_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
          await scheduleFacebookPostLayout2(page, caption, videoPath, scheduledAt);
        } else {
          console.log("[facebook-schedule] open page", FACEBOOK_CREATE_POST_URL);
          await page.goto(FACEBOOK_CREATE_POST_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
          await uploadFacebookVideo(page, videoPath);
          await scheduleFacebookPost(page, caption, scheduledAt);
        }
        await appendFacebookScheduleHistory({
          profileId,
          scheduledAt: scheduledAtIso,
          status: "success",
          finishedAt: new Date().toISOString(),
          note: "",
        });
        slots.push({
          caption,
          videoPath,
          scheduledAt: scheduledAtIso,
          dateLabel,
          timeLabel: formatScheduleTime(scheduledAt),
          status: "success",
          note: "",
        });
      } catch (error) {
        const note = error instanceof Error ? error.message : "Đặt lịch thất bại";
        console.error("[facebook-schedule] cycle failed", { index: index + 1, note });
        await appendFacebookScheduleHistory({
          profileId,
          scheduledAt: scheduledAtIso,
          status: "failed",
          finishedAt: new Date().toISOString(),
          note,
        });
        slots.push({
          caption,
          videoPath,
          scheduledAt: scheduledAtIso,
          dateLabel,
          timeLabel: formatScheduleTime(scheduledAt),
          status: "failed",
          note,
        });
        throw error instanceof Error ? error : new Error(note);
      } finally {
        await page.close().catch(() => {});
        console.log("[facebook-schedule] closed tab", { index: index + 1 });
      }
    }

    const result: FacebookSchedulePostPick = {
      ws,
      profileId,
      folder,
      captionCount: captions.length,
      videoCount: videos.length,
      uploadSuccess: slots.every((slot) => slot.status === "success"),
      slots,
    };
    console.log("[facebook-schedule] done", result);
    return result;
  } finally {
    await browser.disconnect().catch(() => {});
  }
};
