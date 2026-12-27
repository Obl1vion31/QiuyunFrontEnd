import type { APIRoute } from 'astro';
import {authorizedCron} from '../../../db/cron-authorization';
import {finalizeDueWeekly} from '../../../db/weekly-post-job';
import {getDb} from '../../../db/client';
export const prerender = false;
const headers = {'Cache-Control':'private, no-store'};
export const GET: APIRoute = async ({request}) => {
  if(!authorizedCron(request))return Response.json({code:'UNAUTHORIZED'},{status:401,headers});
  try {
    const result = await finalizeDueWeekly(getDb());
    console.info('weekly-post',JSON.stringify(result));
    return Response.json(result,{status:result.errors ? 503 : 200,headers});
  } catch {
    console.error('weekly-post','WEEKLY_POST_FAILED');
    return Response.json({code:'WEEKLY_POST_FAILED'},{status:503,headers});
  }
};
export const ALL: APIRoute = () => new Response(null,{status:405,headers:{...headers,Allow:'GET'}});

export const HEAD = ALL;
