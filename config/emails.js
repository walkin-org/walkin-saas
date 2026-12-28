// The emails Walkin sends. Each template returns a subject, an HTML version and a plain text
// version with the same content. Mail apps ignore stylesheets, scripts and often images, so the
// layout is tables with inline styles and needs nothing from the network.
const escape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const font = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
const ink = '#1f2a24', muted = '#5f6b64', accent = '#294c3e', line = '#e2e7e3';

const paragraph = text => `<p style="margin:0 0 18px;${font}font-size:16px;line-height:25px;color:${ink};">${escape(text)}</p>`;
const small = text => `<p style="margin:0 0 10px;${font}font-size:14px;line-height:21px;color:${muted};">${escape(text)}</p>`;
const button = (label, url) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 26px;"><tr>
<td bgcolor="${accent}" style="border-radius:7px;"><a href="${escape(url)}" style="display:inline-block;padding:13px 24px;${font}font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:7px;">${escape(label)}</a></td></tr></table>`;
// Values people copy: large enough to read, and wrapped instead of widening the message.
const details = rows => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;background:#f5f8f5;border:1px solid ${line};border-radius:8px;"><tr><td style="padding:18px 20px 6px;">${rows.map(([label, value, code]) =>
  `<p style="margin:0 0 2px;${font}font-size:13px;line-height:19px;color:${muted};">${escape(label)}</p><p style="margin:0 0 14px;${code ? "font-family:Consolas,Menlo,'Courier New',monospace;" : font}font-size:16px;line-height:23px;font-weight:600;color:${ink};word-break:break-all;">${escape(value)}</p>`).join('')}</td></tr></table>`;
const plainLink = url => `<p style="margin:0 0 18px;${font}font-size:13px;line-height:20px;color:${muted};">Button not working? Copy this address into your browser:<br><a href="${escape(url)}" style="color:${accent};word-break:break-all;">${escape(url)}</a></p>`;

function layout({ subject, preview, heading, body, footer }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escape(subject)}</title></head>
<body style="margin:0;padding:0;background:#eef2ee;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escape(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef2ee"><tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td style="padding:0 8px 18px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="32" height="32" align="center" bgcolor="#f3cb55" style="border-radius:7px;${font}font-size:18px;line-height:32px;font-weight:700;color:${ink};">w</td>
<td style="padding-left:10px;${font}font-size:21px;line-height:32px;font-weight:700;color:${ink};">walkin</td></tr></table></td></tr>
<tr><td bgcolor="#ffffff" style="border:1px solid ${line};border-radius:12px;padding:32px 28px 20px;">
<h1 style="margin:0 0 16px;${font}font-size:24px;line-height:31px;font-weight:650;color:${ink};">${escape(heading)}</h1>
${body}
</td></tr>
<tr><td style="padding:18px 8px 0;">${small(footer)}</td></tr>
</table></td></tr></table></body></html>`;
}
const message = ({ subject, preview, heading, footer, html, text }) => ({
  subject,
  html: layout({ subject, preview, heading, footer, body: html.join('\n') }),
  text: [heading, '', ...text, '', footer].join('\n'),
});

export function collectorInvitation({ name, email, password, url }) {
  const hello = name ? 'Hello ' + name + ',' : 'Hello,';
  const intro = 'You have been invited to photograph shops for Walkin. Sign in with these details:';
  const next = 'You choose your own password the first time you sign in.';
  const expires = 'The temporary password works for 24 hours. If it has ended, ask the person who invited you to send it again.';
  return message({
    subject: 'You are invited to collect shops for Walkin',
    preview: 'Your sign-in details are inside. They work for 24 hours.',
    heading: 'Welcome to Walkin',
    footer: 'Not expecting this? You can ignore this email, and please do not share the password.',
    html: [paragraph(hello), paragraph(intro), details([['Email', email], ['Temporary password', password, true]]), button('Sign in to Walkin', url), paragraph(next), small(expires), plainLink(url)],
    text: [hello, '', intro, '', 'Login ID: ' + email, 'Temporary password: ' + password, '', 'Sign in: ' + url, '', next, expires],
  });
}
export function confirmEmail({ url }) {
  const intro = 'One more step: confirm that this is your email address. Then go back to the Walkin app and sign in.';
  return message({
    subject: 'Confirm your email for Walkin',
    preview: 'One tap and your Walkin account is ready.',
    heading: 'Confirm your email',
    footer: 'Did not create a Walkin account? Ignore this email and nothing will happen.',
    html: [paragraph(intro), button('Confirm my email', url), small('This link works for 24 hours.'), plainLink(url)],
    text: [intro, '', 'Confirm: ' + url, '', 'This link works for 24 hours.'],
  });
}
export function passwordReset({ url, code }) {
  const intro = 'We received a request to change the password of your Walkin account. Choose a new one here:';
  const once = 'The link and code work once, for one hour.';
  return message({
    subject: 'Reset your Walkin password',
    preview: 'Choose a new password. The link works for one hour.',
    heading: 'Choose a new password',
    footer: 'Did not ask for this? Ignore this email. Your password stays the same.',
    html: [paragraph(intro), button('Choose a new password', url), small('If the app asks for a reset code, use this one:'), details([['Reset code', code, true]]), small(once), plainLink(url)],
    text: [intro, '', url, '', 'Reset code for the app: ' + code, '', once],
  });
}
export function alreadyRegistered({ url }) {
  const intro = 'Someone tried to create a Walkin account with this email address, but you already have one.';
  const you = 'If it was you, sign in to the app as usual. If you forgot your password, open the website and choose "Forgot password".';
  return message({
    subject: 'You already have a Walkin account',
    preview: 'Someone tried to sign up with your email address.',
    heading: 'You already have an account',
    footer: 'Was it not you? You do not need to do anything. Your account has not changed.',
    html: [paragraph(intro), paragraph(you), button('Open Walkin', url)],
    text: [intro, '', you, '', url],
  });
}
