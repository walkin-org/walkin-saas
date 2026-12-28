import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alreadyRegistered, collectorInvitation, confirmEmail, passwordReset } from '../config/emails.js';

const origin='https://walkin.example.test';
const all={
  invitation:collectorInvitation({name:'Asha',email:'asha@example.test',password:'Temp_pass-123',url:origin}),
  confirm:confirmEmail({url:origin+'/api/verify-email?token=abc'}),
  reset:passwordReset({url:origin+'/#reset=abc',code:'abc'}),
  existing:alreadyRegistered({url:origin}),
};
test('every email has a subject, a text version and self-contained HTML',()=>{
  for(const [name,mail] of Object.entries(all)){
    assert.ok(mail.subject.length>5&&mail.subject.length<60,name);assert.ok(mail.text.includes(origin),name);
    assert.ok(mail.html.includes('href="'+origin),name);
    assert.doesNotMatch(mail.html,/<(script|link|img|style)\b|undefined|\[object/i,name);assert.doesNotMatch(mail.text,/undefined|<\w/,name);
  }
});
test('both versions carry the details people need',()=>{
  for(const part of ['html','text']){
    assert.ok(all.invitation[part].includes('Temp_pass-123')&&all.invitation[part].includes('asha@example.test')&&all.invitation[part].includes('Hello Asha,'));
    assert.ok(all.confirm[part].includes('/api/verify-email?token=abc'));assert.ok(all.reset[part].includes('/#reset=abc'));
  }
  assert.match(collectorInvitation({name:null,email:'a@b.test',password:'x',url:origin}).text,/Hello,/);
});
test('a name cannot add markup or links to an email',()=>{
  const {html}=collectorInvitation({name:'<a href="https://evil.test">Win</a>',email:'a@b.test',password:'x',url:origin});
  assert.ok(!html.includes('<a href="https://evil.test"'));assert.ok(html.includes('&lt;a href=&quot;'));
});
