import type { APIRoute } from 'astro';
export const prerender = false;
export const POST:APIRoute=()=>Response.json({message:'笔记 ID 从发布链接自动提取，请到排期管理更新发布链接。'},{status:410});
