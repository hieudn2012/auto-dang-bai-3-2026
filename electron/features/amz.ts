import puppeteer from "puppeteer";
import { clipboard } from "electron";
import { waitRandom } from "./common";
import path from "path";
import fs from "fs";

export type AffLinkType = 'full' | 'short';

const FULL_LINK_PARAMS = ['th', 'linkCode', 'tag', 'linkId', 'language', 'gaOptInStatus', 'ref_'] as const;

const toFullLink = (raw: string) => {
  const url = new URL(raw.trim());
  const next = new URL(`${url.origin}${url.pathname}`);
  for (const key of FULL_LINK_PARAMS) {
    if (key === 'linkCode') {
      next.searchParams.set('linkCode', 'll2');
      continue;
    }
    const value = url.searchParams.get(key);
    if (value) next.searchParams.set(key, value);
  }
  return next.toString();
};

interface GetAffAmzLinkParams {
  ws: string;
  links: string[];
  numberToGet: number;
  isGlobal: boolean;
  linkType?: AffLinkType;
}

export const getAffAmzLink = async ({ ws, links, numberToGet = 20, isGlobal = false, linkType = 'short' }: GetAffAmzLinkParams) => {
  const browser = await puppeteer.connect({
    browserWSEndpoint: ws,
    defaultViewport: null,
  });

  try {
    // open new tab
    const call = async (link: string) => {
      const data: string[] = [];
      const page = await browser.newPage();
      await page.goto(link);
      const button = await page.$("#amzn-ss-get-link-button");
      await button?.click();
      if (!button) {
        throw Error('Button get link not found')
      }
      await waitRandom(2000, 3000);

      // #amzn-ss-ga-switch.a-active means the page is currently on global
      const buttonGaSwitch = await page.$("#amzn-ss-ga-switch");
      const classValue = await buttonGaSwitch?.evaluate(el => el.getAttribute('class') || '');
      const isCurrentlyGlobal = !!classValue?.includes('a-active');
      if (buttonGaSwitch && isCurrentlyGlobal !== isGlobal) {
        const divSwitch = await buttonGaSwitch.$('div.a-switch.a-declarative');
        if (divSwitch) {
          await divSwitch.scrollIntoView();
          await divSwitch.click();
          await waitRandom(1000, 2000);
        }
      }

      page.on("response", async (response: any) => {
        const url = response.url();
        if (!url.includes("getShortUrl")) return;
        try {
          const res = JSON.parse(await response.text());
          const raw = linkType === 'full'
            ? (res.longUrl || res.fullUrl || res.shortUrl)
            : (res.shortUrl || res.longUrl);
          const value = linkType === 'full' && raw ? toFullLink(raw) : raw;
          if (value) data.push(value);
        } catch (error) {
          console.error('getShortUrl parse failed', error);
        }
      });

      for (let i = 0; i < numberToGet; i++) {
        const btnCopyAffLink = await page.$("#amzn-ss-copy-affiliate-link-btn-announce");
        await btnCopyAffLink?.click();
        await waitRandom(3000, 4000);
      }
      const resultString = data.join("\n").trim();
      page?.close();
      return resultString;
    }
    let allLinks = '';
    for (const link of links) {
      const list = await call(link);
      allLinks += list + '\n\n';
    }
    const resultString = allLinks.trim();
    clipboard.writeText(resultString);
    return resultString;
  } catch (error) {
    console.error(error);
    return "";
  }
}

const toOriginalProductLink = (loadedUrl: string) => {
  const match = loadedUrl.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})/i);
  if (!match) return '';
  return `https://www.amazon.com/dp/${match[1].toUpperCase()}`;
};

const replaceFirstLinkLine = (folder: string, original: string) => {
  const linkPath = path.join(folder, 'link.txt');
  const raw = fs.readFileSync(linkPath, 'utf-8');
  const newline = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(/\r?\n/);
  const index = lines.findIndex(line => line.trim());
  if (index < 0) {
    throw new Error('link.txt không có link');
  }
  lines[index] = original;
  fs.writeFileSync(linkPath, lines.join(newline));
};

export interface GetOriginalLinkParams {
  ws: string;
  folders: string[];
}

export interface GetOriginalLinkResult {
  folder: string;
  link: string;
  error?: string;
}

export const getOriginalLink = async ({ ws, folders }: GetOriginalLinkParams): Promise<GetOriginalLinkResult[]> => {
  const browser = await puppeteer.connect({
    browserWSEndpoint: ws,
    defaultViewport: null,
  });
  const results: GetOriginalLinkResult[] = [];

  try {
    for (const folder of folders) {
      const linkPath = path.join(folder, 'link.txt');
      if (!fs.existsSync(linkPath)) {
        results.push({ folder, link: '', error: 'Không có link.txt' });
        continue;
      }

      const raw = fs.readFileSync(linkPath, 'utf-8');
      const firstLink = raw.split(/\r?\n/).map(line => line.trim()).find(Boolean);
      if (!firstLink) {
        results.push({ folder, link: '', error: 'link.txt không có link' });
        continue;
      }

      const page = await browser.newPage();
      try {
        await page.goto(firstLink, { waitUntil: 'load', timeout: 60000 });
        await page.waitForFunction(
          () => /\/(?:dp|gp\/product|gp\/aw\/d)\/[A-Z0-9]{10}/i.test(location.href),
          { timeout: 15000 },
        ).catch(() => undefined);
        const original = toOriginalProductLink(page.url());
        if (!original) {
          results.push({ folder, link: '', error: `Không thấy dp trong ${page.url()}` });
          continue;
        }
        replaceFirstLinkLine(folder, original);
        results.push({ folder, link: original });
      } catch (error) {
        results.push({ folder, link: '', error: error instanceof Error ? error.message : String(error) });
      } finally {
        await page.close().catch(() => undefined);
      }
    }
    return results;
  } finally {
    browser.disconnect();
  }
};

export interface CaptureProductImageParams {
  ws: string;
  items: {
    url: string;
    folderPath: string;
  }[];
}

export const captureProductImage = async ({ ws, items }: CaptureProductImageParams) => {
  const browser = await puppeteer.connect({
    browserWSEndpoint: ws,
    defaultViewport: null,
  });

  try {
    const call = async (item: { url: string; folderPath: string }) => {
      const page = await browser.newPage();
      await page.goto(item.url);
      await page.waitForSelector("#imageBlock");

      // data-csa-c-content-id = mediaBlock-primaryView-desktop
      const element = await page.$('[data-csa-c-content-id="mediaBlock-primaryView-desktop"]');
      // productTitle
      const title = await page.$('#productTitle');
      const titleText = await title?.evaluate(el => el.textContent?.trim());

      if (element) {
        // save file in folder/real_product/img.png
        const folderPath = path.join(item.folderPath, 'real_product');
        fs.mkdirSync(folderPath, { recursive: true });
        const filePath = `${path.join(folderPath, 'img')}.png` as const;
        await element.screenshot({ path: filePath });
      }

      if (titleText) {
        const titlePath = path.join(item.folderPath, 'real_product', 'title.txt');
        fs.writeFileSync(titlePath, titleText);
      }
      page.close();
    }

    // chia mỗi batch 10 item chạy 1 lúc, mỗi item khởi chạy cách nhau 3s (không chờ từng item xong)
    const batchSize = 10;
    const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
    for (let i = 0; i < items.length; i += batchSize) {
      const batch = items.slice(i, i + batchSize);
      const promises = batch.map((item, idx) => (async () => {
        await sleep(idx * 3000);
        return call(item);
      })());
      await Promise.all(promises);
    }
  } catch (error) {
    console.error(error);
  }
}