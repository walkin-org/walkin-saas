import { createHash, randomUUID } from 'node:crypto';
import { mkdir, link, readFile, writeFile, unlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { S3Client, HeadObjectCommand, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { reject } from '../validation.js';

export const sha = data => createHash('sha256').update(data).digest('hex');
export const maxBytes = 10 * 1024 * 1024;
export function confirm(c, bytes) {
  if (bytes.length !== c.byte_size || sha(bytes) !== c.sha256)
    reject(422,'checksum_mismatch','This file does not match the registered capture.');
}

export function captureStore(env=process.env, client) {
  const Bucket = env.DATABASE_MODE==='local' ? null : env.CAPTURE_BUCKET;
  if (env.DATABASE_MODE !== 'local' && env.NODE_ENV === 'production' &&
      (!Bucket || !/^[a-z0-9-]{3,63}$/.test(Bucket) || !env.AWS_REGION || !['inline','external'].includes(env.STRIP_WORKER))) {
    throw Error('Configure CAPTURE_BUCKET, AWS_REGION and STRIP_WORKER before running surveys in production.');
  }
  if (!Bucket) {
    const root=resolve(env.CAPTURE_DIRECTORY || join(env.DATA_DIR || 'data','private-captures'));
    const path=key=>{
      if(!/^(captures|derivatives|strips)\/[a-z0-9/-]+$/.test(key)) throw Error('Invalid capture key');
      return join(root,key);
    };
    return {
      async ticket(c) {
        return {url:'/api/v1/collector/captures/'+c.id+'/file',headers:{'Content-Type':c.mime}};
      },
      async put(key,bytes) {
        const dest=path(key), tmp=dest+'.'+randomUUID();
        await mkdir(dirname(dest),{recursive:true});
        await writeFile(tmp,bytes,{flag:'wx',mode:0o600});
        try { await link(tmp,dest); }
        catch(e) {
          if(e.code!=='EEXIST') throw e;
          if(!(await readFile(dest)).equals(bytes)) reject(409,'immutable','Object already exists.');
        } finally {await unlink(tmp);}
      },
      async read(key) {
        try{return await readFile(path(key));}
        catch(e){if(e.code==='ENOENT')reject(409,'upload_missing','Upload the photo first.');throw e;}
      },
      async remove(key) { await unlink(path(key)).catch(e=>{if(e.code!=='ENOENT')throw e;}); }
    };
  }
  client ??= new S3Client({region:env.AWS_REGION});
  return {
    direct:true,
    async ticket(c) {
      const checksum=Buffer.from(c.sha256,'hex').toString('base64');
      const command=new PutObjectCommand({Bucket,Key:c.original_key,ContentType:c.mime,
        ContentLength:c.byte_size,ChecksumSHA256:checksum,IfNoneMatch:'*'});
      const url=await getSignedUrl(client,command,{expiresIn:300,
        signableHeaders:new Set(['content-type','content-length','if-none-match']),
        unhoistableHeaders:new Set(['x-amz-checksum-sha256'])});
      return {url,headers:{'Content-Type':c.mime,'If-None-Match':'*','x-amz-checksum-sha256':checksum}};
    },
    async check(c) {
      const head=await client.send(new HeadObjectCommand({Bucket,Key:c.original_key,ChecksumMode:'ENABLED'}));
      if(head.ContentLength!==c.byte_size || head.ContentType!==c.mime ||
        head.ChecksumSHA256!==Buffer.from(c.sha256,'hex').toString('base64'))
        reject(422,'checksum_mismatch','Stored photo does not match the registered upload.');
    },
    async put(Key,Body,ContentType='image/webp') {
      const ChecksumSHA256=Buffer.from(sha(Body),'hex').toString('base64');
      try{
        await client.send(new PutObjectCommand({Bucket,Key,Body,ContentType,IfNoneMatch:'*',ChecksumSHA256,
          CacheControl:'max-age=0, s-maxage=86400, must-revalidate'}));
      }catch(error){
        if(error.$metadata?.httpStatusCode!==412||!Key.startsWith('strips/'))throw error;
        // Retry after a lost acknowledgement. A different body must never reuse this URL.
        const item=await client.send(new HeadObjectCommand({Bucket,Key,ChecksumMode:'ENABLED'}));
        if(item.ChecksumSHA256!==ChecksumSHA256||item.ContentType!==ContentType)throw error;
      }
    },
    async read(Key) {
      const {Body,ContentLength}=await client.send(new GetObjectCommand({Bucket,Key}));
      if(ContentLength>maxBytes){Body.destroy();reject(413,'too_large','Object is too large.');}
      return Buffer.from(await Body.transformToByteArray());
    },
    async remove(Key) {await client.send(new DeleteObjectCommand({Bucket,Key}));}
  };
}
