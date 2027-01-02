import {z} from 'zod';
import type {APIRoute} from 'astro';
import {readJuguangDailyPreview,residualPreview} from '../../../integrations/juguang-daily';
import {failure} from '../../../integrations/juguang-token';
import {JuguangError} from '../../../integrations/xiaohongshu-juguang';
import {WorkflowError} from '../../../db/schedule-workflow';
export const prerender=false;
export const GET:APIRoute=async({url,locals})=>{
  if(!locals.user || !locals.session)return Response.json({message:'请先登录。'},{status:401});
  if([...url.searchParams.keys()].some(k=>k==='noteId'||k.startsWith('noteId:')))
    return Response.json({message:'请在排期管理登记发布链接，笔记 ID 自动提取。'},{status:422});
  const campaigns=z.array(z.uuid()).max(200).safeParse(url.searchParams.getAll('campaignId'));
  if(!campaigns.success)return Response.json({message:'推广活动参数无效。'},{status:422});
  const date=url.searchParams.get('date')??'';
  try{return Response.json(url.searchParams.has('residual')?await residualPreview(date,locals.session.id):await readJuguangDailyPreview(date,locals.session.id,campaigns.data),{headers:{'Cache-Control':'private, no-store'}});}
  catch(error){
    if(error instanceof WorkflowError || error instanceof JuguangError){const authorization=error instanceof JuguangError?failure(error.code.replace(/^JUGUANG_/,''),locals.user.role):null;return Response.json({message:authorization?.status==='reauthorize'?authorization.message+'已有复盘数据保留。':error.message,...(error instanceof JuguangError?{code:error.code}:{})},{status:error.status});}
    console.error('Juguang daily preview unavailable');
    return Response.json({message:'聚光报表暂时不可用，原数据已保留，请稍后重试。'},{status:503});
  }
};
