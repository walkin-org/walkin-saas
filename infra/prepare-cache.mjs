// Local utility. Writes to a fresh directory and makes no network requests.
import {generateKeyPairSync} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const [origin,target]=process.argv.slice(2);
if(!/^https:\/\/[a-z0-9.-]+$/.test(origin||'')||!target)
  throw Error('Supply the HTTPS studio origin and a new private directory outside the checkout.');
const directory=resolve(target);
const root=fileURLToPath(new URL('../',import.meta.url));
if(directory.toLowerCase().startsWith(root.toLowerCase()))throw Error('Choose a folder outside this checkout.');
await mkdir(directory,{mode:0o700});
const {publicKey,privateKey}=generateKeyPairSync('rsa',{
  modulusLength:2048,
  publicKeyEncoding:{format:'pem',type:'spki'},
  privateKeyEncoding:{format:'pem',type:'pkcs8'}
});
await writeFile(join(directory,'signer.pem'),privateKey,{flag:'wx',mode:0o600});
await writeFile(join(directory,'parameters.json'),JSON.stringify([
  {ParameterKey:'StudioOrigin',ParameterValue:origin},
  {ParameterKey:'ViewerPublicKey',ParameterValue:publicKey}
],null,2),{flag:'wx',mode:0o600});
console.log('Created signer.pem and public parameters.json. Keep the PEM private.');
