import {SendMessageCommand,ReceiveMessageCommand,DeleteMessageCommand} from '@aws-sdk/client-sqs';
import {uuidPattern} from '../validation.js';

// Publish a small batch from the database outbox. Lost acknowledgements may produce duplicates.
// The lease in verifyNext is authoritative and prevents duplicate decisions.
export async function processQueue(db,queue,QueueUrl,verify,wait=5){
  const jobs=await db.run(`UPDATE walkin.capture_jobs SET state='ready',available_at=now(),lease=NULL,last_error='dispatched'
    WHERE (capture_id,revision) IN (SELECT capture_id,revision FROM walkin.capture_jobs
    WHERE state IN ('ready','working') AND available_at<=now() AND (last_error IS DISTINCT FROM 'dispatched' OR available_at<now()-interval '2 minutes')
    ORDER BY available_at LIMIT 10 FOR UPDATE SKIP LOCKED) RETURNING capture_id,revision`);
  for(const job of jobs){
    try{
      await queue.send(new SendMessageCommand({QueueUrl,MessageBody:JSON.stringify(job)}));
    }catch(error){
      await db.run(`UPDATE walkin.capture_jobs SET last_error='send_failed',available_at=now()+interval '15 seconds'
        WHERE capture_id=$1 AND revision=$2 AND state='ready' AND last_error='dispatched'`,[job.capture_id,job.revision]);
      console.warn('Survey queue send failed',job.capture_id,error.name);
    }
  }
  const {Messages=[]}=await queue.send(new ReceiveMessageCommand({QueueUrl,WaitTimeSeconds:wait,VisibilityTimeout:180}));
  for(const message of Messages){
    try{
      const job=JSON.parse(message.Body);
      if(typeof job?.capture_id!=='string'||!uuidPattern.test(job.capture_id)||!Number.isInteger(job.revision)||job.revision<1)
        throw Error('Invalid verification job');
      await verify(job);
      await queue.send(new DeleteMessageCommand({QueueUrl,ReceiptHandle:message.ReceiptHandle}));
    }catch(error){
      // No acknowledgement. SQS redrives repeatedly malformed or failing messages to the DLQ.
      console.warn('Survey message not acknowledged',message.MessageId,error.name);
    }
  }
  return Messages.length>0;
}
