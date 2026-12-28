// Collectors page checks in a real browser against the real API (in-memory database and mail).
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { buildClient } from '../client-build.js';
import { collectorsApp, password } from './collectors-app.mjs';

await buildClient();
const output=fileURLToPath(new URL('../.tmp/ui',import.meta.url));await mkdir(output,{recursive:true});
const {origin,run,inbox,mail,person,close}=await collectorsApp();
const busy=await person('ravi@example.test','collector','Ravi Patil');
await run("INSERT INTO storefronts (id,name,market,owner,owner_user_id) VALUES ('s1','Shop','M','ravi@example.test',$1)",[busy]);
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser=await chromium.launch({headless:true,...(existsSync(chrome)&&{executablePath:chrome})});
try{
  const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage(),errors=[];
  page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
  assert.equal((await context.request.post(origin+'/api/login',{data:{email:'admin@example.test',password}})).status(),200);
  await page.goto(origin+'/admin/collectors');
  const row=email=>page.locator('.team-list li').filter({hasText:email});
  const says=text=>page.locator('.notice').filter({hasText:text}).waitFor();
  const dialog=page.getByRole('dialog');
  await row('ravi@example.test').getByText('1 shop added').waitFor();
  await page.getByRole('button',{name:'Invite collector',exact:true}).click();
  await dialog.getByLabel('Name (optional)').fill('Asha Kulkarni');await dialog.getByLabel('Email address').fill('wrong@example.test');
  await page.screenshot({path:join(output,'collectors-invite.png')});
  await dialog.getByRole('button',{name:'Send invitation'}).click();await says('Invitation sent to wrong@example.test.');
  await row('wrong@example.test').getByText('Invited',{exact:true}).waitFor();
  await row('wrong@example.test').getByRole('button',{name:'Send again'}).click();await says('New invitation sent');assert.equal(inbox.length,2);
  await row('wrong@example.test').getByRole('button',{name:'Edit'}).click();
  await dialog.getByLabel('Email address').fill('ravi@example.test');await dialog.getByRole('button',{name:'Save and send'}).click();
  await dialog.getByRole('alert').filter({hasText:'already has an account'}).waitFor();
  await dialog.getByLabel('Email address').fill('asha@example.test');await dialog.getByRole('button',{name:'Save and send'}).click();
  await says('Invitation sent to asha@example.test.');assert.equal(inbox.at(-1).to,'asha@example.test');assert.equal(await row('wrong@example.test').count(),0);
  // An email that cannot be delivered stays listed so it can be corrected.
  mail.reject=true;await page.getByRole('button',{name:'Invite collector',exact:true}).click();
  await dialog.getByLabel('Email address').fill('typo@example.test');await dialog.getByRole('button',{name:'Send invitation'}).click();
  await dialog.getByRole('alert').filter({hasText:'could not be delivered'}).or(dialog.getByRole('alert').filter({hasText:'Email delivery failed'})).waitFor();
  await dialog.getByRole('button',{name:'Cancel'}).click();await row('typo@example.test').getByText('Email failed',{exact:true}).waitFor();mail.reject=false;
  await run("UPDATE users SET expires='2026-01-01T00:00:00.000Z' WHERE email='asha@example.test'");await page.reload();
  await row('asha@example.test').getByText('Expired',{exact:true}).waitFor();
  await page.screenshot({path:join(output,'collectors-desktop.png'),fullPage:true});
  await page.getByRole('button',{name:/^Invitations/}).click();assert.equal(await page.locator('.team-list li').count(),2);
  await page.getByRole('searchbox').fill('typo');assert.equal(await page.locator('.team-list li').count(),1);
  await row('typo@example.test').getByRole('button',{name:'Remove'}).click();await dialog.getByRole('button',{name:'Cancel'}).click();assert.equal(await row('typo@example.test').count(),1);
  await row('typo@example.test').getByRole('button',{name:'Remove'}).click();await page.screenshot({path:join(output,'collectors-remove.png')});
  await dialog.getByRole('button',{name:'Remove',exact:true}).click();await says('typo@example.test was removed.');await page.getByText('No one to show').waitFor();
  await page.getByRole('searchbox').fill('');await page.getByRole('button',{name:/^All/}).click();
  // A collector with shops is kept, and turning off access is offered instead.
  await row('ravi@example.test').getByRole('button',{name:'Remove'}).click();await dialog.getByText('cannot be removed').waitFor();
  assert.equal(await dialog.getByRole('button',{name:'Remove',exact:true}).count(),0);
  await dialog.getByRole('button',{name:'Turn off access'}).click();await says('can no longer sign in');
  await row('ravi@example.test').getByRole('button',{name:'Turn on access'}).click();await says('can sign in again');
  await row('ravi@example.test').getByRole('button',{name:'Edit'}).click();assert.equal(await dialog.getByLabel('Email address').isDisabled(),true);
  await dialog.getByLabel('Name (optional)').fill('Ravi P');await dialog.getByRole('button',{name:'Save',exact:true}).click();await says('Changes saved.');await row('Ravi P').waitFor();
  for(const width of [768,390,320]){await page.setViewportSize({width,height:800});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'overflow at '+width);if(width===390){await page.locator('.notice .icon-button').click();await page.screenshot({path:join(output,'collectors-mobile.png'),fullPage:true});}}
  assert.deepEqual(errors,[]);console.log('Collectors page passed: invite, send again, change address, failed and expired invitations, filters, remove, access and mobile.');
}finally{await browser.close();await close();}
