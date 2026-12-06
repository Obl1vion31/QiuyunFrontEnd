import {unsafeSubmissionMessage} from '../../db/business-messages';
import type {APIRoute} from 'astro';
import {getDb} from '../../db/client';
import {savePrivate,privateInput,readPrivateSourceMonth} from '../../db/monthly-private';
import {workflowErrorResponse} from '../../db/workflow-api';
export const prerender=false;
export const GET:APIRoute=async({url})=>{try{return Response.json(await readPrivateSourceMonth(getDb(),url.searchParams.get('month')??'',url.searchParams.get('sourceMonth')??''),{headers:{'Cache-Control':'no-store'}});}catch(error){return workflowErrorResponse(error);}};
export const PATCH:APIRoute=async({request,url,locals})=>{if(request.headers.get('origin')!==url.origin)return new Response(unsafeSubmissionMessage,{status:403});try{const body=await request.json();if(![2,3].includes(body?.data?.schemaVersion))return Response.json({code:'PRIVATE_DATA_FORMAT_CHANGED',message:'来源录入已更新，请先保留输入，再重新打开此月份。'},{status:409});const parsed=privateInput.safeParse(body);if(!parsed.success)return Response.json({message:'请核对来源月份、学科和人数；人数请填 0 或正整数，未知留空，往月后续不填写私域增加。'},{status:422});return Response.json({ok:true,...await savePrivate(getDb(),parsed.data,locals.user!.username)});}catch(error){return workflowErrorResponse(error);}};
