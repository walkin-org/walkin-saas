# Road strip pilot

This implements a private, one-market pilot from the [capture plan](17_Road_Strip_Capture_and_Verification_Plan.pdf) and [design review](17_Road_Strip_Review.md). The default strip reader is an administrator. Use synthetic or consented test material. No infrastructure is provisioned by the local build.

## Try it on this computer

Use Node 24 or newer. Install dependencies with `npm ci` in a fresh checkout. For local use, keep `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` of at least 12 characters in your ignored `.env`. The bootstrap account is created only on first use. With a development environment, run `npm run dev:pilot`. This shortcut binds to loopback on port 3100, disables SMTP and uses the separate `data/strip-pilot` directory. Stop with Ctrl+C. For custom settings or member testing use the equivalent overrides below in a fresh PowerShell window, then close it after testing.

```powershell
$env:NODE_ENV = 'development'
$env:HOST = '127.0.0.1'
$env:PORT = '3100'
$env:APP_URL = 'http://127.0.0.1:3100'
$env:LOCAL_DATABASE_DIR = 'data/strip-pilot/postgres'
$env:CAPTURE_DIRECTORY = 'data/strip-pilot/images'
$env:STRIP_ACCESS = 'admin'
$env:STRIP_ONLY = 'true'
npm run dev:local
```

`dev:local` forces PGlite, applies migrations, runs the verifier in the server and ignores the shared database URL, capture bucket and SQS queue. Keep the image directory private and outside `public/`. Use one process per database directory. The regular `dev`, `start` and `db:migrate` commands can use your configured remote database. Avoid those for this exercise.

1. Open [Road surveys](http://127.0.0.1:3100/admin/surveys) as the local administrator. Under **Assign**, create a test market and a road. For a bend try the three lines below. Use landmarks such as Clock tower and Bus stand. Assign one side to the demo collector. Left and right always refer to travel from start to end.
2. Open [Field walks](http://127.0.0.1:3100/collector/walks) in a different browser profile. Local demo credentials are `collector@example.test` and `CollectorTest123!`. Load the assignment online. Allow location access on loopback or HTTPS. For the sample path, simulate a position near the anchors or deny geolocation and confirm manual placement. A precise fix far from the road can trigger a retake.
3. Photograph shopfronts in order. Save each JPEG or PNG on the device. Both dimensions must be at least 1080 pixels, with limits of 40 megapixels and 10 MiB. Include a gap or inaccessible doorway. Disconnect after opening the assignment to try offline capture. Reconnect and choose **Sync photos** if needed, then **Finish walk**. Keep the same browser profile and login. IndexedDB retains unconfirmed files after a reload. Initial page load and sign-in require network access. Reconnection retries the selected walk while the page is open. Do not clear site data or use a shared device with pending files.
4. As admin, refresh **Roads**. Correct the sequence before approving photos. Under **Review**, inspect each image. Drag rectangles over faces, plates, reflections and other private details. Match an existing shop in this market or deliberately create a published listing. Confirm the offset along the path and enter only measured widths. A new listing becomes discoverable on photo approval. Its picture stays private until the side is published. Use **Request retake** for unusable images. The collector can refresh and retake the original position.
5. Select **Review side and publish**. Check the entire side including gaps. For a resurvey, account for every retired frontage. A missing photo alone does not indicate closure. A rejected or incomplete survey leaves the last published version in place. **Return walk** closes a submission for reassignment.
6. Assign the second side and repeat in the same travel direction. **Open road view** shows both sides. **Withdraw** removes a photo from the current version. Old image URLs should immediately stop serving bytes on subsequent requests. A closed report never restores the original.
7. To test the member flow, use `npm run test:strip`. It runs a separate instance and creates a temporary member. For manual testing, set `STRIP_ACCESS=members` in the local shell, restart and use a registered test consumer at `/strip/<road UUID>`. Keep the same database and image paths across restarts.

```text
18,73
18,73.001
18.001,73.001
```

## Verification

```powershell
npm run build
npm run test
npm run test:ui
npm run test:strip
npm run test:loading
```

The browser tests use local fixtures, Playwright and headless Chrome or Edge. Set `WALKIN_BROWSER_PATH` if your Chromium executable is elsewhere. Test screenshots are in the ignored `.tmp/ui/` directory. The road test starts a temporary embedded database, simulates offline capture and GPS, redacts a synthetic image, publishes a road, signs in as a member, submits a privacy report and closes it as admin. It does not read `.env`. The Node tests also exercise S3 signing with fake credentials, stale jobs, cancellation, self-review, immutable retries, manifest mismatches, a corner shop and both sides of the strip. A separate restart test requires `WALKIN_TEST_DATABASE_URL` pointing to a disposable local PostgreSQL instance. Never point tests at Aurora.

## Integration contract

Use the administrator reference at `/api/docs` or `/api/openapi.json` for request schemas. These routes are under `/api/v1`. Browser mutations require the configured origin. Staff use existing session cookies. Members use the existing mobile bearer token, including on image requests. The reader keeps this token in memory.

| Operation | Behavior |
| --- | --- |
| `GET collector/roads` and `POST collector/sessions` | Use a stable client UUID, assignment ID and geometry version. One session per assignment. A cancellation or geometry conflict requires reconciliation. Unsynced files remain on the original device. |
| `POST collector/sessions/{id}/captures` | Supply a stable ID, sequence from 1, kind and optional note. A shopfront includes name, capture time, MIME type, byte count, hex SHA-256 and either a complete GPS fix or none. Gaps require no image. Retry identical metadata to renew an expired upload ticket. |
| `PUT` returned URL then `POST collector/captures/{id}/uploaded` | Send the File as a raw body with the returned headers. Never send API credentials to S3. Confirm with `{}` after success or a conditional-write 412. The API validates length, type and checksum. A different file requires a separate attempt. |
| `POST collector/sessions/{id}/finish` | Send `expectedSlots` and `manifest`, an array of `{id,kind}` in original sequence order. IDs are observation IDs. All photos must be uploaded. Maximum 600 slots. The session and queue entries commit together. |
| `GET collector/notifications` and `POST collector/captures/{id}/retake` | Use a fresh capture UUID for a flagged photo. The server preserves slot identity and history. The upload handshake is the same. |
| `PUT admin/staff-scopes` | A global admin gives an existing collector account a market duty of `reviewer` or `city_manager`, or passes `remove`. These API duties do not grant access to the global dashboard. Reviewers can decide other people's submissions and reports in scope. Managers can also assign and edit paths. Only global admins create listings. |
| `GET admin/captures` and `POST admin/captures/{id}/decision` | Filter by `status`, `sessionId` and UUID cursor `after`. Reviewers must enter a reason and confirm privacy. An approval includes revision, shop match, offset, masks and explicit clearance. Masks use normalized x, y, width `w` and height `h` on the rotated preview. |
| `POST admin/sessions/{id}/decision` | Acceptance checks the session revision and the previous road version. Supply `removedFrontages` as entries with `id` and `reason`. Versions and all placements are written in one database transaction. |
| `GET roads/{id}/strip` | The first page returns `version`, `left`, `right` and `nextPage`. Pass that version and the same limit on later pages, for example `?page=1&limit=12&version=2`. On 409 discard both sides and reload. The default is 12 entries per side, maximum 60. Use the returned derivative URLs. |
| `POST reports` | A signed-in consumer sends `captureId`, `kind` and an optional note. A privacy report immediately withdraws the capture from the live strip. Other reports go to the market review queue. |

The verifier uses a directed polyline, resolution, sharpness, exposure, perceptual hash similarity, position and sequence checks. Similar shutters and poor fixes require human judgment. Every publishable size comes from the same rotated, metadata-free, masked pixels. The pilot stores versioned placements in PostgreSQL and rechecks visibility at the origin for every image request. Responses use `private, no-store`. A device may retain an already displayed or downloaded image. Refresh the road view to see external changes.

## Deployment runbook for a separate staging environment

For the managed queue and signed CloudFront cache, use [the two AWS stacks](19_AWS_Strip_Cache.md) in place of manual bucket and worker creation. The baseline setup below also supports direct private reads.

These are future actions. The pilot does not require a DNS change. Stage on a separate HTTPS origin before changing `api.visiteksolutions.in`.

1. **Prepare a copy.** Confirm the intended AWS account ending in 9149 and the Mumbai region with the project profile. Preserve the default profile. Take a recoverable snapshot, restore a staging copy, isolate writes and email, and inventory existing users, owner IDs, markets, roads, storefronts and image keys. Check the migration ledger and identity conflicts. Migrations 007–014 add the survey schema and update the image approval rules. They preserve the existing user tables and checksums of 001–006. No extensions or automatic conversion of legacy photos are required.
2. **Prepare storage.** Use a private encrypted regional S3 bucket with a DNS-compatible name without dots, public access blocked, and TLS required. The existing storefront role policy covers only `storefronts/*`. Add API task permissions for `s3:GetObject` and `s3:PutObject` on `captures/*` and `derivatives/*`, and `s3:DeleteObject` only on `derivatives/*`. Restrict the external worker to reading originals and deleting derivatives. Keep originals outside every public distribution. Configure any required KMS permissions if using a customer key. Preserve existing CORS rules and add the following rule using the exact staging origin.

```json
[
  {
    "AllowedOrigins": ["https://REPLACE_WITH_STAGING_HOST"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["content-type", "if-none-match", "x-amz-checksum-sha256"],
    "MaxAgeSeconds": 300
  }
]
```

3. **Build a fresh image.** Use a new immutable release tag and a staging ECR repository. Run the tests first. The image includes the AWS SDK dependencies and the worker entry point. The following PowerShell example assumes a pre-created repository and a configured project profile. Substitute the values before running.

```powershell
$profile = '<project-profile>'
$region = 'ap-south-1'
$account = aws sts get-caller-identity --profile $profile --query Account --output text
if ($LASTEXITCODE -ne 0 -or $account -notmatch '^\d{8}9149$') { throw 'Check the AWS account' }
$registry = "$account.dkr.ecr.$region.amazonaws.com"
$tag = 'strip-' + (Get-Date -Format yyyyMMddHHmmss)
$image = "$registry/<staging-repository>:$tag"
aws ecr get-login-password --profile $profile --region $region | docker login --username AWS --password-stdin $registry
if ($LASTEXITCODE -ne 0) { throw 'ECR login failed' }
docker build --platform linux/amd64 -t $image .
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
docker push $image
```

4. **Migrate once.** Run a one-off ECS task from the new image with command `["node","database/migrate.mjs"]` using a schema owner and the staging writer in the database VPC. Leave `DATABASE_MODE` unset. Use Secrets Manager and verified TLS. Do not run this command against the checkout's default `.env`. Verify all 14 ledger entries and run it again to check replay. Migrations 012 and 013 include conditional grants only for the existing `walkin_saas_dev_app` on `walkin_saas_dev`. For other databases grant the equivalent access to the staging runtime role after checking existing permissions. Keep the migration ledger and schema ownership out of the task role. Do not rerun the one-time role bootstrap.
5. **Configure the API.** Create a staging task definition with the new image digest. Keep port 3000, `NODE_ENV=production`, `DB_AUTO_MIGRATE=false`, the staging `APP_URL`, verified writer connection, the applicable `DATABASE_IAM_AUTH`, trusted proxy count, SMTP and existing secrets. Use a task role scoped to this database login and bucket. Keep execution-role permissions for secret injection, logging and pulling the image separate. Configure `AWS_REGION=ap-south-1`, `CAPTURE_BUCKET`, `STRIP_ACCESS=admin` and `STRIP_ONLY=true`. Strict mode returns 410 for legacy mobile storefront and map reads. Confirm compatibility before switching existing clients.
6. **Start verification.** For the simplest staging pilot use `STRIP_WORKER=inline` and leave `STRIP_QUEUE_URL` empty. For independent scaling use `STRIP_WORKER=external` on both tasks and run a separate, always-on worker service with command `["node","platform/strip/run-worker.js"]` and no load balancer. An external worker needs PostgreSQL, the same bucket, region and access to the relevant survey tables. Optionally configure a standard SQS queue with a dead-letter queue and grant the worker SendMessage, ReceiveMessage and DeleteMessage on just that queue. Set `STRIP_QUEUE_URL` on the worker. Database jobs remain authoritative. Allow network egress or VPC endpoints for the services used.
7. **Canary and rollback.** Check `/api/health`, authenticated dashboards, browser PUT and checksum confirmation, expired tickets, repeat delivery, worker restart and failed publication. Test two physical devices, both sides of a bent road, a gap, a retake and a corner shop. Confirm no raw keys leak, and verify a withdrawn image returns 404 on each previously issued URL. Keep all API responses out of shared caches. If a canary fails, suspend new assignments, stop the worker, restore the previous API task definition and preserve the additive tables and objects for reconciliation. Keep legacy image routes blocked at ingress during rollback if strict mode is required.

## Operations and remaining release gates

Monitor queue age, worker failures, failed uploads, review time, retake rates, withdrawals and cleanup. The worker retries expired three-minute leases. A storage failure after ten attempts leaves a dead job for operator recovery. Failed decoding after three tries requires a human retake decision. Check these counts before redriving anything.

```sql
SELECT state, last_error, count(*), min(available_at)
FROM walkin.capture_jobs GROUP BY state, last_error;
SELECT count(*) AS pending_purges
FROM walkin.image_variants v JOIN walkin.captures c ON c.id=v.capture_id
WHERE c.status='withdrawn' AND v.purged_at IS NULL;
```

After restoring storage access, an operator can reset just the affected dead storage job to `state='ready', tries=0, available_at=now(), last_error=NULL` after confirming the same capture is pending on the same finished revision. The worker retries deletion of current withdrawn derivatives independently. Decide retention periods for GPS, originals, abandoned uploads, object versions and backups before real collection. S3 delete markers do not erase historical versions.

The local build does not validate AWS permissions, real S3 uploads, SQS delivery, Aurora failover, an offline cold start, or field accuracy. Automated face and plate detection, sign recognition, live validation of CloudFront invalidation, retention and account-erasure automation, large-scale search, load and recovery tests and automated staging promotion are still outstanding. Existing revocable staff and member sessions remain in use. User-table consolidation and any change to token revocation require a separate migration and regression tests. Keep access private until these release decisions and the privacy review are complete.
