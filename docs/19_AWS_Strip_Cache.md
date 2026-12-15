# Private AWS cache and processing pipeline

The local pilot runs this pipeline with files and PostgreSQL jobs. The AWS templates supply a private S3 bucket, a signed CloudFront distribution, SQS, a dead-letter queue, CloudWatch alarms, IAM policies and a separate ECS Fargate worker. They reuse your staging API, cluster, database, image and network. They leave DNS and the existing API service under your control. Running the AWS commands below creates billable resources.

## Run locally

Use Node 24 and the local admin settings from the [pilot walkthrough](18_Road_Strip_Pilot.md). No AWS credentials are needed.

```powershell
npm ci
npm run build
npm run test
npm run test:strip
npm run test:loading
npm run dev:pilot
```

Open [Road surveys](http://127.0.0.1:3100/admin/surveys), publish a side, and open its road view. The response to `GET /api/v1/roads/{id}/strip` has `X-Strip-Source: snapshot` after processing. A value of `database` means the API served a live query, including during a rebuild. Local snapshots live under `data/strip-pilot/images/strips`. The browser test waits for a snapshot before testing a privacy report. Simulated queue and storage failures produce warnings in the Node tests.

## Adaptive image delivery

Collectors upload one JPEG or PNG. The API rotates it, removes metadata, applies the approved masks once and produces the following WebPs. The widths are upper limits. A narrow source is never enlarged. The encoder makes a second compression pass when a file exceeds its target. Detailed photos can still exceed it.

| API size | Width | Target maximum | Use |
| --- | ---: | ---: | --- |
| placeholder | 32 px | 2 KB | Blurred preview while a visible photo decodes |
| thumb | 160 px | 15 KB | Compact views, Data Saver and 2G |
| small | 360 px | 40 KB | Mobile cards and 3G |
| tile | 720 px | 95 KB | Larger cards or denser screens |
| full | 1440 px | 300 KB | Open the enlarged photo explicitly |

Every road item has `image` URLs and matching `imageBytes` lengths. The reader multiplies card width by device pixel ratio. It divides a 220 KB photo allowance among visible cards and chooses a smaller available size when needed. This leaves room in the 600 KB first-view target for the application, previews and metadata. The smallest size remains usable even if it exceeds the allowance. With no connection information the reader uses screen dimensions and recorded file sizes.

Only visible photos start on first load. After scrolling, up to two more photos are fetched at low priority in the direction of travel on fast connections. Slow connections and Data Saver skip prefetching and placeholder requests. The full image loads only when the photo dialog opens. Closing the dialog releases its image. The reader releases its temporary image URLs on page change or refresh.

Run `npm run test:loading` for a cold browser measurement at 390 × 810 CSS pixels and 2× density. The local server serves the real app bundle and 12 sample shopfronts made from demo artwork with synthetic texture. The test includes the HTML, JavaScript, CSS, manifest and requested images. It checks the initial transfer and prefetch behavior with and without Data Saver. The separate `npm run test:strip` test exercises authenticated image access, opening the full photo and withdrawal. Field photos and network conditions will affect results.

### Upgrading an existing pilot

Pause photo approvals and drain old API and worker processes before migrating. Apply `014_adaptive_images.sql` with the schema owner, then start the matching application and worker. The migration rotates cached road snapshots and preserves older three-size approvals. Older photos continue to advertise thumb, tile and full until replaced by a new approved capture. New approvals require all five variants. No extra S3 or CloudFront permissions are required. Reverting to a three-size writer after this migration would block new approvals.

## Processing and privacy

1. The collector registers metadata and uploads an immutable original under `captures/`. The API confirms its type, length and SHA-256. Submitting the complete walk creates verification jobs in the same database transaction.
2. The worker dispatches IDs and revisions to SQS. A three-minute lease prevents duplicate decisions. It reads the original, checks decode limits, resolution, sharpness, exposure, similarity, location and sequence, then records results and notifies the collector when a retake is needed. Failed dispatches retry in 15 seconds. SQS redrives unacknowledged messages after three receives. Database processing retries and dead jobs are independent of the SQS dead-letter queue.
3. Review remains mandatory. After the reviewer confirms placement and privacy, the API applies masks, strips metadata and writes five WebP sizes under `derivatives/`. Approval alone does not expose the image. Publishing switches the road version transactionally and schedules a new snapshot generation.
4. The worker writes up to 60 entries per side per file under `strips/<road>/<version>/<generation>/page-<n>`. The database records digests only after all pages are stored. Older generations cannot become current again. Shop renames, moves, visibility changes and market status changes also refresh snapshots. A page may span two files. Pages are verified against their recorded hashes.
5. The API checks the current database generation or visible capture, makes a server-side [signed CloudFront request](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-creating-signed-url-canned-policy.html) with a 30-second expiration and rechecks access to the data after the read. Reader URLs stay on the API. CloudFront caches eligible objects for up to 24 hours. The API sends `private, no-store` to clients. A cache timeout or invalid snapshot falls back to PostgreSQL or private S3. This reduces repeated object reads and query work. Every request still reaches the API and database. Measure actual latency and cost before increasing traffic.
6. A withdrawal or privacy report immediately revokes subsequent requests in SQL. The worker deletes all origin variants and requests a wildcard invalidation. It also deletes and invalidates obsolete snapshot prefixes. An accepted invalidation request may still be propagating. Previously downloaded copies cannot be recalled. Retention of originals, GPS data and backups is a separate operational policy.

CloudFront uses [origin access control](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html) restricted to the distribution and the two processed prefixes. The signing key must remain private. Never point a public cache at the API, login, preview, collector, report or original-image routes.

## Staging deployment

Use a staging installation in ap-south-1. Keep the original deployment available for rollback. Start with an empty staging survey catalog. If the copy already has survey objects, reconcile all referenced keys with the new bucket before directing the API there. The templates never copy legacy media.

### 1. Prepare the cache

Install AWS CLI v2. Replace the profile and studio origin below. The key helper requires a new directory outside the checkout, accessible only to the operator. Use a restricted, non-synced location. It generates a signing key and a parameter file containing only the public key and origin.

```powershell
$profile = '<staging-profile>'
$region = 'ap-south-1'
$cache = 'walkin-staging-strip-cache'
$worker = 'walkin-staging-strip-worker'
$origin = 'https://studio-staging.example.com'
$keys = Join-Path $env:LOCALAPPDATA 'walkin-staging-strip-keys'
$account = aws sts get-caller-identity --profile $profile --query Account --output text
if ($LASTEXITCODE -ne 0 -or $account -notmatch '^\d{8}9149$') { throw 'Check the AWS account' }
node infra/prepare-cache.mjs $origin $keys
if ($LASTEXITCODE -ne 0) { throw 'Key preparation failed' }
aws cloudformation create-stack --stack-name $cache --profile $profile --region $region --capabilities CAPABILITY_IAM --template-body file://infra/strip-cache.yaml --parameters "file://$keys/parameters.json"
if ($LASTEXITCODE -ne 0) { throw 'Cache creation failed' }
aws cloudformation wait stack-create-complete --stack-name $cache --profile $profile --region $region
if ($LASTEXITCODE -ne 0) { throw 'Check cache stack events' }
aws cloudformation describe-stacks --stack-name $cache --profile $profile --region $region --query 'Stacks[0].Outputs' --output table
aws secretsmanager create-secret --name walkin/staging/strip-signer --profile $profile --region $region --secret-string "file://$keys/signer.pem" --query ARN --output text
```

Retain the secret ARN for the API task. Protect or securely retire the local private file using your key management process. Use a new key group member and a gradual cutover for rotation. Regenerating a key without updating its paired public key breaks cache reads.

### 2. Prepare Aurora and the image

Build and push a fresh amd64 image as described in [the pilot deployment guide](18_Road_Strip_Pilot.md). Verify the digest. Snapshot the staging writer, run `node database/migrate.mjs` once as its schema owner in the staging VPC and confirm the ledger ends with `014_adaptive_images.sql`. Keep `DB_AUTO_MIGRATE=false` on all running services.

The API login needs the grants from 012 plus SELECT, INSERT, UPDATE and DELETE on `walkin.strip_cache_jobs`. The conditional development grants apply only to `walkin_saas_dev_app` on `walkin_saas_dev`. Ensure the separate worker login has database CONNECT and `rds_iam`. Apply [worker grants](../infra/strip-worker-grants.sql) as the owner using `psql -v worker=YOUR_WORKER_LOGIN -f infra/strip-worker-grants.sql` with the staging connection selected explicitly. No worker access to the migration ledger or staff accounts is required.

### 3. Start the worker

Supply the existing ECS execution role for ECR pulls and CloudWatch logging. Private subnets need outbound HTTPS to S3, SQS, CloudFront, ECR and logs, plus TCP 5432 to the Aurora writer. The database resource ID is the immutable cluster resource ID. The worker uses IAM database authentication with verified TLS. Replace all placeholders.

```powershell
aws cloudformation deploy --profile $profile --region $region --stack-name $worker --template-file infra/strip-worker.yaml --capabilities CAPABILITY_IAM --parameter-overrides "CacheStack=$cache" "Cluster=<cluster-name>" "ExecutionRoleArn=<role-arn>" "Image=<ecr-repository-uri>@sha256:<64-hex-digest>" "DatabaseEndpoint=<writer-host>" "DbResourceId=cluster-<resource-id>" "DbUser=<worker-login>" "DbName=<staging-database>" "Subnets=subnet-<one>,subnet-<two>" "SecurityGroup=sg-<worker-group>" DesiredCount=1
```

The worker imports the bucket, queue, distribution and task policy from the first stack. It needs no public IP, load balancer or CloudFront signing secret. Its command is `node platform/strip/run-worker.js`.

### 4. Connect the staging API

Attach the `ApiPolicyArn` output to the staging API **task role**. Grant its **execution role** `secretsmanager:GetSecretValue` for the signing secret and any required customer-key decrypt permission. Register a new API task revision using the same image digest and the following settings. Preserve existing database, SMTP, HTTPS origin, proxy and authentication configuration.

| ECS setting | Source |
| --- | --- |
| `STRIP_PRIVATE_KEY` | ECS secret injection from the signing secret ARN |
| `STRIP_KEY_ID` | `KeyId` output |
| `STRIP_DISTRIBUTION_ID` | `DistributionId` output |
| `STRIP_CDN_DOMAIN` | `CdnDomain` output without scheme or path |
| `CAPTURE_BUCKET` | `CaptureBucket` output |
| `AWS_REGION` | `ap-south-1` |
| `STRIP_WORKER` | `external` |
| `STRIP_ACCESS` | `admin` for the pilot |
| `STRIP_ONLY` | `true` for the isolated staging pilot |

Leave `DATABASE_MODE` unset. The browser CORS origin and `APP_URL` must match. The legacy `STOREFRONT_PHOTO_BUCKET` stays separate. Deploy the API and worker from the same build after migration 014. An inline worker would need both IAM policies. Use the external service with these stacks.

### 5. Verify and recover

Run a canary using synthetic pictures. Confirm an unsigned CloudFront URL is denied, a signed reader request succeeds, the snapshot header appears, and old URLs return 404 through the API after withdrawal. Test changing a shop name and archiving a market. Inspect CloudFront request counts and cache hit rate, worker logs, queue age and the dead-letter alarm. Attach alert destinations to the two alarms. A snapshot header proves a snapshot was read, not an edge hit.

```sql
SELECT state, retired, last_error, count(*), min(available_at)
FROM walkin.strip_cache_jobs GROUP BY state, retired, last_error;
SELECT state, last_error, count(*), min(available_at)
FROM walkin.capture_jobs GROUP BY state, last_error;
SELECT count(*) AS pending_deletions
FROM walkin.image_variants v JOIN walkin.captures c ON c.id=v.capture_id
WHERE c.status='withdrawn' AND v.purged_at IS NULL;
```

Cache jobs retry exponentially up to eight attempts. Fix permissions or connectivity first, then reset only the affected dead job to `state='queued', tries=0, available_at=now(), last_error=NULL`. For a missing or corrupted live snapshot run `SELECT walkin.refresh_strip_cache('ROAD_UUID'::uuid)` on the correct writer. This rotates the generation and schedules cleanup. Inspect dead verification jobs separately before redrive.

For cache rollback, remove the four `STRIP_*` signing and distribution settings from the API task while preserving `STRIP_WORKER=external`, access settings, the worker and the bucket. Reads revert to SQL and private S3. For complete rollback, stop new submissions, roll back the service revision, scale the worker to zero and preserve data for reconciliation. Remove the worker stack before the cache stack because of export dependencies. Detach managed policies from external roles before removing the cache stack. The media bucket is retained and can continue incurring storage charges.
