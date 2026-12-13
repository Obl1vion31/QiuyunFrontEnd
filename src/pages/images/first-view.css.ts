import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { homeContent } from '../../data/home';

export const prerender = true;

// 只在构建时生成小图。高分辨率原图独立下载，迟到时仍能在相同尺寸看到实际作品。
async function preview(path: string, width: number) {
  const bytes = await sharp('public' + path)
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: 56 })
    .toBuffer();
  return `url("data:image/webp;base64,${bytes.toString('base64')}")`;
}

export async function GET() {
  const mark = await readFile('public/images/brand/qiuyun-mark.svg');
  const cloud = await preview('/images/brand/qiuyun-glass-cloud.png', 560);
  const covers = await Promise.all(
    homeContent.covers.map(async ({ image }, index) => {
      if (!image) return '';
      return `[data-card="${index}"]{background-image:${await preview(image, 192)};background-position:center;background-size:contain;background-repeat:no-repeat}`;
    }),
  );
  return new Response(
    `
    body [data-qiuyun-mark]{
      background-image:url("data:image/svg+xml;base64,${mark.toString('base64')}");
      background-origin:content-box;background-position:center;background-repeat:no-repeat;background-size:contain
    }
    .sculpture{background:${cloud} center/cover no-repeat}
    ${covers.join('\n')}
  `,
    { headers: { 'Content-Type': 'text/css; charset=utf-8' } },
  );
}
