import {createApp} from '../server.mjs';

// Vercel serves public/ directly. Reuse one application and PostgreSQL pool per warm instance.
let application;
export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  const url=new URL(req.url,'https://localhost');
  const path=url.searchParams.get('path');
  if(url.pathname==='/api/index' && path && /^(api\/[a-zA-Z]+|auth\/google(\/callback)?|file\/[a-f0-9]+|healthz)$/.test(path)){
    url.searchParams.delete('path');
    req.url='/'+path+url.search;
  }
  try {
    if(!application){
      const db=process.env.DATABASE_URL || process.env.POSTGRES_URL;
      const host=process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
      const origin=process.env.PUBLIC_URL || (host && 'https://'+host);
      if(!origin || !/^postgres(ql)?:\/\//i.test(db||''))throw new Error('Missing hosting configuration');
      application=createApp(db,process.env.LOKAVAAZ_OFFICER_KEY,{
        clientId:process.env.GOOGLE_CLIENT_ID,
        clientSecret:process.env.GOOGLE_CLIENT_SECRET
      },origin);
    }
    await application.ready;
  } catch (error) {
    application=undefined;
    console.error('Database startup failed',error.code||error.name);
    res.writeHead(503,{'Content-Type':'application/json'});
    res.end(JSON.stringify({error:'Lokavaaz is temporarily unavailable. Please try again.'}));
    return;
  }
  return application.listeners('request')[0](req,res);
}
