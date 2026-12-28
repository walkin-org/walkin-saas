// The real API and dashboard on an in-memory database, with a mail server that keeps every
// message in memory. Nothing here reads .env or reaches a configured database or mailbox.
import net from 'node:net';
import { randomUUID, scryptSync } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { migratePostgres } from '../database/postgresql/migrate.mjs';
import { storefrontQueries } from '../models/catalog.js';
import { migrateUsers, migrateAccess } from '../models/users.js';
import { apiRoutes } from '../routes/api.js';
import { registerPages } from '../routes/page-loading.js';
import { monitor } from '../middlewares/monitor.js';
import { securityHeaders, handleError } from '../middlewares/http.js';

export const password='Collector-fixture-password-1';
export async function collectorsApp() {
  const engine=new PGlite(),inbox=[],mail={reject:false};
  const smtp=net.createServer(socket=>{
    let buffer='',body=null,to='';
    socket.on('error',()=>{});socket.write('220 test\r\n');
    socket.on('data',chunk=>{
      buffer+=chunk;let end;
      while((end=buffer.indexOf('\r\n'))>=0){
        const line=buffer.slice(0,end);buffer=buffer.slice(end+2);
        if(body!==null){
          if(line!=='.'){body+=line+'\n';continue;}
          const text=body.replace(/=\n/g,'').replace(/=([0-9A-F]{2})/g,(_,hex)=>String.fromCharCode(parseInt(hex,16)));
          inbox.push({to,password:/Temporary password: ([\w-]+)/.exec(text)?.[1]});body=null;socket.write('250 OK\r\n');
        }else if(line==='DATA'){body='';socket.write('354 go\r\n');}
        else if(line.startsWith('RCPT')){to=/<(.+)>/.exec(line)[1];socket.write(mail.reject?'550 no such mailbox\r\n':'250 OK\r\n');}
        else if(line==='QUIT')socket.end('221 bye\r\n');
        else socket.write('250 OK\r\n');
      }
    });
  });
  await new Promise(resolve=>smtp.listen(0,'127.0.0.1',resolve));
  Object.assign(process.env,{SMTP_HOST:'127.0.0.1',SMTP_PORT:String(smtp.address().port),SMTP_USER:'',MAIL_FROM:'walkin@example.test',APP_URL:'http://127.0.0.1',ADMIN_EMAIL:'admin@example.test',ADMIN_PASSWORD:password});
  await migratePostgres({query:async(sql,values)=>values?engine.query(sql,values):(await engine.exec(sql)).at(-1)});
  const run=async(sql,values=[])=>(await engine.query(sql,values)).rows;
  await engine.exec(`CREATE TABLE storefronts (id text PRIMARY KEY,owner text,archived integer DEFAULT 0,created text,
    name text,market text,landmark text,mime text,photo_bytes bytea,photo_key text,road_id text,road_side text,offset_m double precision,frontage_m double precision);
    CREATE TABLE market_roads (id text PRIMARY KEY,market text,area_type text,name text,start_label text,end_label text,length_m double precision);`);
  await migrateUsers(run);await migrateAccess(run);
  const hash='salt:'+scryptSync(password,'salt',64).toString('hex');
  const person=async(email,role,name=null)=>{const id=randomUUID();await run('INSERT INTO users (id,email,role,hash,email_verified,display_name,created_at) VALUES ($1,$2,$3,$4,1,$5,$6)',[id,email,role,hash,name,new Date().toISOString()]);return id;};
  await person('admin@example.test','admin');
  const db={run,transaction:work=>engine.transaction(tx=>work(async(sql,values=[])=>(await tx.query(sql,values)).rows)),...storefrontQueries(run)};
  const app=express();app.use(securityHeaders);app.use('/api',await apiRoutes(db,monitor(app)));
  await registerPages(app);app.use(express.static(fileURLToPath(new URL('../public',import.meta.url))));app.use(handleError);
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  return {origin:'http://127.0.0.1:'+server.address().port,run,inbox,mail,person,
    async close(){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));smtp.close();await new Promise(resolve=>setTimeout(resolve,200));await engine.close();}};
}
