import type {APIRoute} from 'astro';
import {getDb} from '../../../../../db/client';
import {annualPlanOrderInput,saveAnnualOrder} from '../../../../../db/annual-plan-order';
import {unsafeSubmissionMessage} from '../../../../../db/business-messages';
import {workflowErrorResponse} from '../../../../../db/workflow-api';
export const prerender=false;
export const PATCH:APIRoute=async({params,request,url})=>{
 if(request.headers.get('origin')!==url.origin)return Response.json({message:unsafeSubmissionMessage},{status:403});
 const year=Number(params.year);if(!Number.isInteger(year)||year<2000||year>9999)return Response.json({message:'请选择有效的规划年度。'},{status:422});
 let payload:unknown;try{payload=await request.json();}catch{return Response.json({message:'提交内容不完整，请重新打开总周期规划后再调整。'},{status:422});}
 const parsed=annualPlanOrderInput.safeParse(payload);if(!parsed.success)return Response.json({message:'规划顺序信息不完整，请重新打开总周期规划后再调整。'},{status:422});
 try{return Response.json(await saveAnnualOrder(getDb(),year,parsed.data));}catch(error){return workflowErrorResponse(error);}
};
