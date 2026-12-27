# Deletion register: set it up once

A deleted account must stay deleted, even if the database is later restored from a backup. So before FitLog erases anything, it
writes one small entry to a store outside Supabase that nobody can change or remove early. Without that store, a deletion request
is accepted and then waits: nothing is erased. The design is in
[003 §3.3](../architecture/003-architecture-freeze.md).

An entry holds the internal account id, the time and the job id. It has no name, email address or health data.

## State on staging, 27 December 2026

| Part                                            | State                                                             |
| ----------------------------------------------- | ----------------------------------------------------------------- |
| Database wakes the worker (`wake`)              | Set. A hosted export finished on its first try, in under a minute |
| Register (`register`)                           | **Not set: it needs the store below.** No deletion finishes yet   |
| A hosted deletion, start to end (`erase-check`) | Not run: it needs the register                                    |

```bash
node scripts/staging/deletion-setup.mjs status --env-file .env.ops
```

## What the owner does

Use Amazon S3. Its documentation covers every request the worker makes. Cloudflare R2 does not support the lock headers, and
Backblaze B2 does not document the write-once header.

1. **Merge this change first**, so staging runs the worker that names its checksum algorithm. S3 refuses a locked write without it.
2. **Open an AWS account on the paid plan.** The free plan closes the account after six months, and the register would go with it.
   The register is a few bytes for each deleted account. Turn on two-step sign-in for the root user.
3. **Create the bucket:** S3, Create bucket, region Asia Pacific (Mumbai) `ap-south-1`.
   - Block all public access: on.
   - Bucket Versioning: Enable.
   - Advanced settings, Object Lock: **Enable**. Set no default retention.
4. **Create a user for the worker:** IAM, Users, Create user, with no console access. Give it only this policy, with your bucket's
   name in both places:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "AddALockedEntryOnce",
         "Effect": "Allow",
         "Action": "s3:PutObject",
         "Resource": "arn:aws:s3:::YOUR-BUCKET/*.json",
         "Condition": {
           "Null": { "s3:if-none-match": "false" },
           "StringEquals": { "s3:object-lock-mode": "COMPLIANCE" },
           "NumericLessThanEquals": { "s3:object-lock-remaining-retention-days": "130" }
         }
       },
       {
         "Sid": "LockItAndLengthenTheLock",
         "Effect": "Allow",
         "Action": "s3:PutObjectRetention",
         "Resource": "arn:aws:s3:::YOUR-BUCKET/*.json",
         "Condition": {
           "StringEquals": { "s3:object-lock-mode": "COMPLIANCE" },
           "NumericLessThanEquals": { "s3:object-lock-remaining-retention-days": "130" }
         }
       }
     ]
   }
   ```

   The policy follows the AWS documentation but has not been tried on a real bucket yet; `register` below is that test.

   The limits matter: a locked object cannot be deleted by anyone, you included, until its date passes. 130 days is the worker's 120
   and a margin. Also set a small AWS Budgets alert, since this key can add files.

5. **Create an access key** for that user and put these four lines in `.env.ops`. Never commit them or paste them in a chat.

   ```text
   TOMBSTONE_S3_URL=https://YOUR-BUCKET.s3.ap-south-1.amazonaws.com
   TOMBSTONE_S3_REGION=ap-south-1
   TOMBSTONE_S3_ACCESS_KEY_ID=
   TOMBSTONE_S3_SECRET_ACCESS_KEY=
   ```

## Then run

1. Check the store and switch it on. This tries the five things the key must not be able to do to an entry (shorten its lock, overwrite,
   read, list, delete), and sets nothing on staging unless all are refused. Each run leaves one test entry under `probe/`, locked for
   a day.

   ```bash
   node scripts/staging/deletion-setup.mjs register --env-file .env.ops
   ```

2. Delete a new test account for real.

   ```bash
   node scripts/staging/deletion-setup.mjs erase-check --env-file .env.ops
   ```

3. Two and a half hours later, ask for the request id it printed. It must say `completed`. The wait is by design: an upload address
   given out just before the request can stay valid for about two hours.

   ```bash
   node scripts/staging/deletion-setup.mjs status --env-file .env.ops --request <request id>
   ```

Only then is account deletion working, and the deletion page and the Data safety form true.

## Later

- **After the service-role key is rotated**, run `deletion-setup.mjs wake` again. Until then no export or deletion runs.
- **Longer backups:** the lock is 120 days, which covers backups kept for up to 90. Before keeping backups
  longer, set the Edge secret `TOMBSTONE_RETENTION_DAYS` higher in the Supabase dashboard; `register` does not set it. Raise the 130 in the policy with it.
- **Restoring a backup** needs a second key that can list and read the bucket. Create it only for the restore
  ([RUNBOOK.md](RUNBOOK.md#backup-restore)).
- **Old entries are not removed by themselves.** When a lock ends, S3 only allows the deletion. How long to keep the account ids is an
  open legal question (003, R-4 and DEC-04), so no clean-up is set. A clean-up rule needs care: S3 lifecycle rules can hide a locked
  entry behind a delete marker, and a restore that lists only current files would then miss it.
- **In a restore,** import only the files at the top level of the bucket, never those under `probe/`.
- **Production** needs its own bucket and its own key.

## Sources

[Object Lock](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html),
[create a bucket with it](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock-configure.html),
[retention limits](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock-managing.html),
[write-once policy](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes-enforce.html),
[PutObject headers](https://docs.aws.amazon.com/AmazonS3/latest/API/API_PutObject.html),
[AWS free plan](https://aws.amazon.com/free/),
[R2's S3 support](https://developers.cloudflare.com/r2/api/s3/api/),
[B2 PutObject](https://www.backblaze.com/apidocs/s3-put-object). Read on 27 December 2026.
