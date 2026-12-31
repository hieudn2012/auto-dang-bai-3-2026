import { app } from "electron";
import { History, MainConfig } from "electron/types";
import { trim } from "lodash";
import fs from 'node:fs';
import path from "node:path";

// wait random from to ms
export const waitRandom = async (from: number, to: number) => {
  const ms = Math.floor(Math.random() * (to - from + 1) + from);
  await new Promise(resolve => setTimeout(resolve, ms));
}

/** Fetch current TOTP from 2fa.live — response: { token: '123456' } */
export const fetchTwoFaToken = async (twoFaSecret: string) => {
  const secret = twoFaSecret.trim().replace(/\s+/g, '');
  if (!secret) throw new Error('2FA secret is empty');
  const res = await fetch(`https://2fa.live/tok/${encodeURIComponent(secret)}`);
  if (!res.ok) throw new Error(`2fa.live HTTP ${res.status}`);
  const data = (await res.json()) as { token?: string };
  const token = String(data?.token || '').trim();
  if (!token) throw new Error('2fa.live returned empty token');
  return token;
};

// save main config
export const saveMainConfig = async (config: MainConfig) => {
  const currentConfig = await loadMainConfig() || {};
  // get app config in system
  const appConfig = app.getPath('userData');
  // save config to file config.json
  fs.writeFileSync(path.join(appConfig, 'config.json'), JSON.stringify({ ...currentConfig, ...config }));
  return true;
}

// get main config
export const loadMainConfig = async (): Promise<MainConfig | null> => {
  // get app config in system
  const appConfig = app.getPath('userData');
  // get config from file config.json
  const config = fs.readFileSync(path.join(appConfig, 'config.json'), 'utf8');

  // create history2.txt if not exists
  if (!fs.existsSync(path.join(appConfig, 'history2.txt'))) {
    fs.writeFileSync(path.join(appConfig, 'history2.txt'), '');
  }

  if (config) {
    return JSON.parse(config);
  }
  return null;
}

// get history txt
export const getHistoryTxt = async (): Promise<History[]> => {
  // get app config in system
  const appConfig = app.getPath('userData');
  // get history from file history.txt
  const history = fs.readFileSync(path.join(appConfig, 'history.txt'), 'utf8');
  if (!history) {
    return [];
  }
  // convert to History Array
  const historyArray = history.split('\n').map(item => {
    const [profile_id, folder] = item.split('||');
    return { profile_id: trim(profile_id), folder: trim(folder) };
  });

  // return ignore folder start .
  return historyArray.filter(item => !item.folder.startsWith('.'));
}

// init config file
export const initConfigFile = async () => {
  // get app config in system
  const appConfig = app.getPath('userData');
  // create config file if not exists
  if (!fs.existsSync(path.join(appConfig, 'config.json'))) {
    fs.writeFileSync(path.join(appConfig, 'config.json'), JSON.stringify({ workingDir: '' }));
  }

  // create history file if not exists
  if (!fs.existsSync(path.join(appConfig, 'history.txt'))) {
    fs.writeFileSync(path.join(appConfig, 'history.txt'), '');
  }

  if (!fs.existsSync(path.join(appConfig, 'history2.txt'))) {
    fs.writeFileSync(path.join(appConfig, 'history2.txt'), '');
  }

  // create sexy-caption file if not exists
  if (!fs.existsSync(path.join(appConfig, 'sexy-cap.txt'))) {
    fs.writeFileSync(path.join(appConfig, 'sexy-cap.txt'), '');
  }

  // create sexy-link file if not exists
  if (!fs.existsSync(path.join(appConfig, 'sexy-link.txt'))) {
    fs.writeFileSync(path.join(appConfig, 'sexy-link.txt'), '');
  }

  // create folder reports if not exists
  if (!fs.existsSync(path.join(appConfig, 'reports'))) {
    fs.mkdirSync(path.join(appConfig, 'reports'));
  }

  // create folder check-views if not exists
  if (!fs.existsSync(path.join(appConfig, 'check-views'))) {
    fs.mkdirSync(path.join(appConfig, 'check-views'));
  }

  if (!fs.existsSync(path.join(appConfig, FACEBOOK_POST_FOLDERS_FILE))) {
    fs.writeFileSync(path.join(appConfig, FACEBOOK_POST_FOLDERS_FILE), '');
  }
}

// save history txt, add 1 line new line
export const saveHistoryTxt = async ({ profile_id, folder }: { profile_id: number, folder: string }) => {
  // get app config in system
  const appConfig = app.getPath('userData');
  // get history from file history.txt
  const historyTxt = fs.readFileSync(path.join(appConfig, 'history.txt'), 'utf8');
  // add 1 line new line
  fs.writeFileSync(path.join(appConfig, 'history.txt'), `${historyTxt}\n${profile_id} || ${folder}`);
}

// save report txt
export const saveReportTxt = async ({ reportName, note, id, status, username }: { reportName: string, note: string, id: number, status: string, username: string }) => {
  // get app config in system
  const appConfig = app.getPath('userData');
  // create report file if not exists
  if (!fs.existsSync(path.join(appConfig, 'report.txt'))) {
    fs.writeFileSync(path.join(appConfig, 'report.txt'), '');
  }
  // get report from file report.txt
  const reportTxt = fs.readFileSync(path.join(appConfig, 'report.txt'), 'utf8');
  // add 1 line new line
  // id || username || create_at || status || note || reportName
  const date = new Date().toLocaleString();
  fs.writeFileSync(path.join(appConfig, 'report.txt'), `${reportTxt}\n${id} || ${username} || ${date} || ${status} || ${note} || ${reportName}`);
}

const ANDROID_NOTES_FILE = 'android-notes.txt';
const FACEBOOK_POST_FOLDERS_FILE = 'facebook-post-folders.txt';

/** Load Facebook post folder map from userData/facebook-post-folders.txt (lines: profile_id || folder) */
export const loadFacebookPostFolders = async (): Promise<Record<string, string>> => {
  const file = path.join(app.getPath('userData'), FACEBOOK_POST_FOLDERS_FILE);
  if (!fs.existsSync(file)) return {};

  const map: Record<string, string> = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const sep = trimmed.indexOf('||');
    if (sep < 0) continue;
    const profileId = trimmed.slice(0, sep).trim();
    const folder = trimmed.slice(sep + 2).trim();
    if (profileId && folder) map[profileId] = folder;
  }
  return map;
};

const normalizeFolderKey = (folder: string) => {
  return path.resolve(folder).replace(/[\\/]+$/, '').toLowerCase();
};

/** Upsert profile_id || folder lines and return the full map */
export const saveFacebookPostFolders = async (entries: { profileId: number; folder: string }[]) => {
  const map = await loadFacebookPostFolders();
  const savingIds = new Set<string>();

  for (const entry of entries) {
    const folder = (entry.folder || '').trim();
    const key = String(entry.profileId);
    if (!key || key === 'NaN') continue;
    if (folder) {
      map[key] = folder;
      savingIds.add(key);
    }
  }

  const usedBySaving = new Map<string, string>();
  for (const profileId of savingIds) {
    const folder = map[profileId];
    if (!folder) continue;
    const folderKey = normalizeFolderKey(folder);
    const ownerInSave = usedBySaving.get(folderKey);
    if (ownerInSave && ownerInSave !== profileId) {
      throw new Error(`Folder đã được dùng cho profile ${ownerInSave}: ${folder}`);
    }
    usedBySaving.set(folderKey, profileId);

    for (const [otherId, otherFolder] of Object.entries(map)) {
      if (otherId === profileId || savingIds.has(otherId) || !otherFolder) continue;
      if (normalizeFolderKey(otherFolder) === folderKey) {
        throw new Error(`Folder đã được dùng cho profile ${otherId}: ${folder}`);
      }
    }
  }

  const file = path.join(app.getPath('userData'), FACEBOOK_POST_FOLDERS_FILE);
  const lines = Object.entries(map)
    .sort(([a], [b]) => Number(a) - Number(b) || a.localeCompare(b))
    .map(([profileId, folder]) => `${profileId} || ${folder}`);

  fs.writeFileSync(file, lines.join('\n') + (lines.length ? '\n' : ''), 'utf8');
  return map;
};

/** Pick a random child folder under facebookFolderRoot that is not in exclude. */
export const randomFacebookPostFolder = async (exclude: string[] = [], profileId?: number) => {
  const config = await loadMainConfig();
  const root = (config?.facebookFolderRoot || '').trim();
  if (!root) {
    throw new Error('Chưa cấu hình Facebook folder root trong Cấu Hình');
  }
  if (!fs.existsSync(root)) {
    throw new Error(`Facebook folder root không tồn tại: ${root}`);
  }

  const excludeSet = new Set(exclude.filter(Boolean).map(normalizeFolderKey));
  const saved = await loadFacebookPostFolders();
  for (const [id, folder] of Object.entries(saved)) {
    if (profileId != null && String(profileId) === id) continue;
    if (folder) excludeSet.add(normalizeFolderKey(folder));
  }

  const candidates = fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => path.join(root, entry.name))
    .filter((folderPath) => !excludeSet.has(normalizeFolderKey(folderPath)));

  if (!candidates.length) {
    throw new Error('Không còn folder Facebook trống để random');
  }

  const folderPath = candidates[Math.floor(Math.random() * candidates.length)];
  return {
    name: path.basename(folderPath),
    path: folderPath,
  };
};

/** Load android notes from userData/android-notes.txt (lines: index||note) */
export const loadAndroidNotes = async (): Promise<Record<string, string>> => {
  const file = path.join(app.getPath('userData'), ANDROID_NOTES_FILE);
  if (!fs.existsSync(file)) return {};

  const map: Record<string, string> = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const sep = trimmed.indexOf('||');
    if (sep < 0) continue;
    const index = trimmed.slice(0, sep).trim();
    const note = trimmed.slice(sep + 2).replace(/\\n/g, '\n');
    if (index) map[index] = note;
  }
  return map;
};

/** Save android notes to userData/android-notes.txt */
export const saveAndroidNotes = async (notes: Record<string, string>) => {
  const file = path.join(app.getPath('userData'), ANDROID_NOTES_FILE);
  const lines = Object.entries(notes)
    .map(([index, note]) => [index, (note || '').trim()] as const)
    .filter(([, note]) => note.length > 0)
    .sort(([a], [b]) => Number(a) - Number(b) || a.localeCompare(b))
    .map(([index, note]) => `${index}||${note.replace(/\r?\n/g, '\\n')}`);

  fs.writeFileSync(file, lines.join('\n') + (lines.length ? '\n' : ''), 'utf8');
  return { path: file, count: lines.length };
};
