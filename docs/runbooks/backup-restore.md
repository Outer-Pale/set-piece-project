# Runbook: back up and restore the platform

On Coolify, the `backup` container copies the whole platform to a storage bucket every night after 02:00 UTC. A plain Docker host started with `scripts/up` has no backup.

## What is in a backup

| Kept | Not kept |
| --- | --- |
| Every database, copied at one moment: people and passwords (Keycloak), permissions (OpenFGA) and each service's data | Kafka |
| The `secrets/` folder | Metrics, logs and traces, and anything made by hand in Grafana |
| | The settings in Coolify's **Environment Variables**: keep your own copy |

**Kafka's undelivered events are not lost.** Every event is first a row in its service's outbox table, which is in the backup. After a restore Kafka is empty, so each connector publishes its whole outbox again, and the consumers' inboxes drop what they have already handled. This holds only while outbox rows are never pruned. Nothing prunes them today; if that changes, this answer has to change with it.

A restore loses whatever happened after the backup: up to a day.

Each backup is encrypted to a public key. The private key is never on the server, so neither the server nor the bucket can open a backup. **Without the private key, no backup can be opened by anyone.**

## Set it up

1. **Make a key pair** on your own computer with [age](https://github.com/FiloSottile/age): run `age-keygen`. Save the whole `AGE-SECRET-KEY-…` line in your password manager. The `age1…` line is the public key. From recent versions of age it is about 2,000 characters long, on one line: copy all of it.
2. **Make a bucket** with any provider that speaks S3, away from the server.
   - Give the server its own access key that can list, read and write in that bucket but **not delete**, if the provider allows it. Someone who takes over the server then can't erase the backups.
   - The platform never deletes a backup. Set a lifecycle rule on the bucket, for example delete after 30 days.
   - Save this access key in your password manager too: a new server needs it.
3. **In Coolify**, add these variables:

   | Variable | Value |
   | --- | --- |
   | `BACKUP_S3_ENDPOINT` | the provider's S3 address, such as `https://s3.eu-central-1.example.com` |
   | `BACKUP_S3_BUCKET` | the bucket, or `bucket/folder` |
   | `BACKUP_S3_REGION` | the region, if the provider needs one. `us-east-1` by default |
   | `BACKUP_AGE_RECIPIENT` | the public key, `age1…` |

4. **On the server**, set the access key (docs/coolify.md, "Secrets you supply"): `scripts/secret-set backup_s3_access_key_id`, then `scripts/secret-set backup_s3_secret_access_key`.
5. **Redeploy.** The first backup starts at once. Check that a `setpiece-….tar.age` file is in the bucket.
6. **Prove your key opens it.** Download that file to your own computer, save the key line in a file and run `age -d -i key.txt setpiece-….tar.age | tar -t`. It should list `pg/` and `secrets/` files. Then delete both files. Until you have done this, you don't know that you can restore.

Until all of it is set there are no backups. With none of the variables set, the container only says so in its log. With some of them set, the alert fires.

## Check it

- The alert **Backup failed or missing** fires when a backup failed or the newest one is over 26 hours old (docs/process/alerts.md).
- To make a backup now, on the server: `docker exec "$(docker ps -qf label=com.docker.compose.service=backup)" backup.sh now`.
- **Another platform's backups are safe.** A backup's name ends in the databases' own number, which a restore keeps. If the newest backup in the bucket is from other databases, the container adds none and the alert fires. So give each platform its own bucket or folder. A new server, or one that lost its data, can't put an empty platform in the bucket as the latest backup.
- **Disk space:** each night the server briefly holds two compressed copies of the databases. Keep that much free, or the backup could fill the disk Postgres uses.
- **Start again with an empty platform** (or after a Postgres major upgrade, which makes new databases): set `BACKUP_S3_BUCKET` to a new folder, such as `bucket/folder-2`, and redeploy.
- The `coolify` workflow runs a full restore drill on every change to the stack (`.github/backup-drill`).

## Restore

You need the private key.

1. **On a new server**, create the resource and set its variables as in docs/coolify.md, and deploy once. Then set the two `backup_s3_…` secrets as in step 4 above. On the old server, skip this step.
2. In Coolify, **stop** the resource.
3. On the server, with the resource's uuid:

   ```sh
   sudo bash /data/coolify/applications/<uuid>/scripts/backup-restore <uuid> latest
   ```

   It asks you to confirm, then for the private key. In place of `latest` you can give the name of a backup in the bucket, or a file on the server. It decrypts and checks the whole backup first. Only then does it replace the databases and `secrets/` and empty Kafka. If the backup has another admin password for Grafana, Grafana starts again with that one, and with only the dashboards and alerts that come from files. It needs free disk space of about twice the databases' size.
4. **Deploy** from Coolify, at the same release as the backup or a newer one.
5. Sign in, and open something you made before the backup.
6. If the old server still exists, keep it stopped, and take its access key to the bucket away. It has the same number as the new one, so its old data could become the latest backup.

**A known limit.** A message that a consumer had given up on (parked) is remembered by its place in Kafka. Kafka starts again from the beginning after a restore, so in rare cases a new parked message could take an old one's place and be lost. Clear the parked messages after a restore if there are any.

If it says nothing was changed, nothing was. If it stops after that point, run it again. If the second run says a `backup_s3_…` secret is not set, set it as in step 4 of the set-up. The restored `secrets/` holds the bucket's access key from the time of the backup: if you have changed it since, set it again.
