# Deploy the platform and the alpha on Coolify

The whole Setpiece platform and the alpha front end run as one Coolify resource, from `compose.coolify.yaml`
(OP-465). `pnpm platform:generate` generates that file from `compose.base.yaml` and `compose.services.yaml`.
The `coolify` workflow runs it as Coolify does on every change: `scripts/coolify-up`, then `scripts/coolify-check`.

## Before the first deploy

- **Two domains** pointing at the server: one for sign-in through Kong (`auth.example.com` below) and one for the
  alpha (`alpha.example.com`).
- **Images:** every image is public on GHCR, so the server needs no registry login. By default the stack runs the
  signed platform images named in `deploy/coolify-images.env` and the newest alpha image.
- **Memory:** the stack uses about 4 GiB.

## Create the resource

1. In Coolify, go to **New resource**, choose **Docker Compose**, and pick the repository `Outer-Pale/set-piece-project`
   on branch `main`. Set **Docker Compose Location** to `/compose.coolify.yaml`.
2. In the resource's **General** settings, turn on **Preserve Repository During Deployment**. The stack mounts config
   files from the checkout, and `scripts/coolify-up` runs from it. Leave **Connect to Predefined Network** off: it
   would join every container to Coolify's shared network.
3. Set **Custom Start Command** to `bash scripts/coolify-up`. Compose reads secret files when it creates the
   containers, so the stack starts in steps: first the secrets, then the OpenFGA store, then everything else. A plain
   `docker compose up` can't do that. Coolify also adds its own network to every container so its proxy can reach
   them. The script then takes that network away from every container except Kong and the alpha helper, so the
   platform's separate networks hold.
4. Set the domains:
   - **kong:** `https://auth.example.com:8000`. Coolify's proxy ends HTTPS and forwards to Kong's plain listener.
   - **session:** `https://alpha.example.com:8080`.
5. Set the environment variables:

   | Variable | Value |
   | --- | --- |
   | `PUBLIC_URL` | `https://auth.example.com`: where browsers reach Keycloak, and every token's issuer |
   | `ALPHA_WEB_ORIGIN` | `https://alpha.example.com`: the alpha's origin and its sign-in redirect |
   | `IMAGE_EDGE_AUTH`, `IMAGE_PERMISSIONS`, `IMAGE_PEOPLE`, `IMAGE_SAMPLE`, `IMAGE_SAMPLE_SINK` | optional: the images to run. They default to `deploy/coolify-images.env`. To deploy a signed release, set them from its `release.json`. Don't set `IMAGE_PEOPLE` to an image built after 28 December 2026 while `compose.coolify.yaml` has no `people-migrate` service: `people` would never be ready, and the site would stay down |
   | `ALPHA_IMAGE_TAG` | optional: `main` by default, or `sha-<commit>` |
   | `SUPPORT_CONTACT` | optional: who people should ask for help, such as `Sam Lee (sam@example.com)`. It shows as typed on every sign-in page and in the alpha's error messages. Anyone who can open the sign-in page can read it, so give only a contact you are happy to make public. Without it, no contact shows |
   | `FIRST_ADMIN` | the username of the person who becomes the organisation's first admin. See [The first admin](#the-first-admin) |
   | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_FROM` | optional: the account the platform sends email from. See [Email](#email) |
   | `ALERT_EMAIL_TO` | optional: who hears about alerts. See [Alerts by email](#alerts-by-email) |
   | `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_REGION`, `BACKUP_AGE_RECIPIENT` | where the nightly backup goes: `docs/runbooks/backup-restore.md` |

6. In **Advanced**, turn **Auto Deploy** off. It is on by default, and if Coolify reaches the repository through a
   GitHub App, every merge to `main` then deploys by itself. Added as a public repository, it deploys only when you
   press Deploy.
7. Deploy. The first deploy takes about five minutes.

## Secrets you supply

Most secrets are generated on the first deploy. The ones only you can know, such as an email password, are marked
`supplied` in `platform/secrets.base.yaml`. Until you set one it is empty, and the stack runs without the feature that
needs it.

Don't put a secret in Coolify's environment variables: Coolify passes every variable to every container. Set it on the
server instead, after the first deploy:

1. Open a terminal on the server (Coolify's **Terminal** page works) and run this, with the resource's uuid, then paste
   the value when asked. It isn't shown.

   ```sh
   sudo bash /data/coolify/applications/<uuid>/scripts/secret-set <name>
   ```

   For a value of several lines, add `< <file>` to the command, then delete the file.
2. Redeploy from Coolify.

To change a secret, do the same again. To clear it, press Enter at the prompt. A wrong name lists the right ones. On a
plain Docker host, run `scripts/secret-set <name>` in the checkout, then `scripts/up`.

## Email

Keycloak sends email once it has an account with a mail provider. Until then the stack runs without it.

1. In Coolify, set these variables:

   | Variable | Value |
   | --- | --- |
   | `SMTP_HOST` | the provider's SMTP server. Without it, no email is sent |
   | `SMTP_PORT` | `465` by default, which is encrypted from the start. On any other port, such as 587, Keycloak encrypts with STARTTLS and refuses to send if the server doesn't offer it |
   | `SMTP_USER` | the account's user name. Leave it out if the server needs no sign-in |
   | `SMTP_FROM` | the sender's address and nothing else, such as `setpiece@example.com`, which the provider must allow. A deploy with `SMTP_HOST` and no `SMTP_FROM` stops with an error |

2. Set the password with `scripts/secret-set smtp_password`, as in [Secrets you supply](#secrets-you-supply).
3. Redeploy.

Keycloak reads the password from its file, so it is in no database or backup of one. To send, Keycloak has a network of
its own with a way out, `mail`, that no other container joins. On a plain Docker host, put the variables in `.env` and
run `scripts/up`.

### Forgotten passwords

With `SMTP_HOST` set, the sign-in page offers a link for a forgotten password. Keycloak emails the person a link that
works once, for 30 minutes.

- The answer never says whether an account exists. It comes 4 seconds after every request, because sending an email takes
  time and a faster answer would give away that there was no account. If the mail server takes longer than that to accept
  an email, the answer is late, and Kong logs `a password reset took …`.
- So a person whose account has no email address, or is turned off, is told that an email is on its way and gets none.
  Give everyone an email address.
- One address can ask 10 times a minute and 30 times an hour, then gets 429. Everyone in one office may share an address.
  Each of Kong's two workers takes 5 at once from everyone together, then answers 503. Someone with many addresses can still
  send one person many emails, or keep others from asking for a reset.
- If the mail server is down, people are told the same. Keycloak's log has `Failed to send` and the reason.
- Typing a turned-off account's username at sign-in still says that it is turned off, before any password.

## Alerts by email

Grafana emails its alerts from the account in [Email](#email), once that is set up.

1. In Coolify, set `ALERT_EMAIL_TO` to the address that should hear about alerts. For several, put `;` between them.
2. Redeploy.

Without `ALERT_EMAIL_TO`, `SMTP_HOST` and `SMTP_FROM`, Grafana still evaluates the alerts but emails none. The first
lines of the `otel-lgtm` container's log say which it is. An alert is emailed once it has fired for
3 minutes, so a normal deploy sends none. It is emailed again every 12 hours while it lasts, and another email says when it
clears. Each email links to what to do, in [alerts.md](process/alerts.md). Its links to
Grafana (`http://localhost:3000`) open only on the server, or through an SSH tunnel to its port 3000.

## The outside check

Grafana runs on the server, so it can't report that the server is down. A checker elsewhere does that (ADR 0029). It
asks for the alpha's sign-in address, which redirects to the sign-in page, so one request goes through DNS, the
certificate, Coolify's proxy, the alpha helper, Kong and Keycloak.

These steps use [UptimeRobot](https://uptimerobot.com/pricing/), whose free plan allows commercial use, has keyword
monitors and checks every 5 minutes (read on 26 Dec 2026). Any checker that follows redirects and looks for a word in
the page will do.

1. Make an account with the address that should hear about it. Use a mailbox that isn't on this server.
2. Add a monitor of type **Keyword**:

   | Setting | Value |
   | --- | --- |
   | URL | `https://alpha.example.com/auth/login`, with your alpha's domain |
   | Keyword | `kc-form-login`, the id of the sign-in form in the page's source |
   | Alert when | the keyword doesn't exist |
   | Interval | 5 minutes |
   | Follow redirections (advanced settings) | on |
   | Notify | your email |

3. Check that the monitor shows **Up**. If it shows **Down** straight away, open the URL in a private window: you should
   see the sign-in page.
4. Test the alert: change the keyword to a word that isn't on the page, wait for the email, then change it back.

A few minutes down during a deploy is normal, and the checker will report it. Pause the monitor first if you'd rather
not hear.

## People

A deployed realm has no people. Give everyone an email address: without one a person can't reset a forgotten password.
Paste each block below on its own.

In a terminal on the server (Coolify's **Terminal** page works), become root:

```sh
sudo -i
```

Go to the resource's directory, with its uuid, make two shell functions, and sign in as Keycloak's admin:

```sh
cd /data/coolify/applications/<uuid>
kc() { docker exec "$(docker ps -qf "label=com.docker.compose.project=${PWD##*/}" -f label=com.docker.compose.service=keycloak)" /opt/keycloak/bin/kcadm.sh "$@"; }
person() { kc get users -r setpiece -q username="$1" -q exact=true --fields id --format csv --noquotes; }
kc config credentials --server http://localhost:8080 --realm master --user admin --password "$(cat secrets/keycloak_admin_password)"
```

If a later command says that the session has expired, run the last line again.

**Add a person.** First type a temporary password of 12 or more characters, then Enter. It isn't shown:

```sh
read -rs PASSWORD
```

Then make the person, with their own names and address. They choose their own password the first time they sign in.
`Development` is the organisation in `deploy/tenants.yaml`:

```sh
NEW=alice
kc create users -r setpiece -s username="$NEW" -s enabled=true -s emailVerified=true \
  -s firstName=Alice -s lastName=Example -s email=alice@example.com
kc set-password -r setpiece --username "$NEW" --new-password "$PASSWORD" --temporary
ORG=$(kc get organizations -r setpiece -q search=Development -q exact=true --fields id --format csv --noquotes)
kc create "organizations/$ORG/members" -r setpiece -b "\"$(person "$NEW")\""
unset PASSWORD
```

Give everyone a first and a last name: without one, Keycloak asks for it at sign-in and lets them change their address there.

**Give someone an email address**, or change it:

```sh
kc update "users/$(person alice)" -r setpiece -s email=alice@example.com -s emailVerified=true
```

**Set a new temporary password** for someone who can't reset it by email. Type it after `read -rs PASSWORD`, as
above, then:

```sh
kc set-password -r setpiece --username alice --new-password "$PASSWORD" --temporary
unset PASSWORD
```

### The first admin

An admin manages the organisation's people in the app, and only an admin can make another one. The first comes from
here, once the stack runs release 3's `people` image:

1. Add the person, as above.
2. In Coolify, set `FIRST_ADMIN` to their username, not their email address. Case doesn't matter.
3. Redeploy. They are an admin within a couple of minutes. One `people.start_failed` line in the `people` log is normal:
   Keycloak was still starting, and `people` tries again a minute later.

This works once. After it has, another redeploy changes nothing: it doesn't restore an admin who was removed, and
another name does nothing. If nobody active in the organisation has that username yet, the next deploy looks again, and the
`people` log says `first_admin_missing` until then. Make the person before you set the variable, so nobody else can take
the name. On a plain Docker host, put the variable in `.env` and run `scripts/up`. If the person was made after that, restart
the container: `docker restart "$(docker ps -qf label=com.docker.compose.service=people)"`.

Admins need two-step sign-in. The app asks them to set it up when they first open Organisation settings: ask them to do that
straight away, because until then their password is enough to set it up. Once they have, make sure that nobody else did too:

1. Restart Keycloak, which closes a set-up page that someone else may still have open. Nobody can sign in until it is back, a
   minute or so:

   ```sh
   docker restart "$(docker ps -qf label=com.docker.compose.service=keycloak)"
   ```

2. List how they sign in, as under [A lost phone](#a-lost-phone). There must be one line that starts with `otp`.

If there are two, remove both, have them change their password, end their sessions and restart Keycloak again. Then they set it
up again. Do all of this for each admin made later in the app too, and after a lost phone.

### A lost phone

An admin who has lost their phone can't sign in, and nothing in the app or by email gets round that. Make sure that it is
really them asking. Then, with the shell functions from [People](#people), list how they sign in:

```sh
kc get "users/$(person alice)/credentials" -r setpiece --fields type,id,userLabel --format csv --noquotes
```

Remove the app, which is the line that starts with `otp`, using its id:

```sh
kc delete "users/$(person alice)/credentials/<id>" -r setpiece
```

End their sessions. Removing the app doesn't, so whoever has the phone could still be signed in as an admin:

```sh
kc create "users/$(person alice)/logout" -r setpiece
```

They sign in with their password, and the app asks them to set up their new phone when they open Organisation settings.

## What to know

- **Secrets:** generated ones are written once into `secrets/` in the resource's directory and kept across redeploys.
- **Backups:** there are none until you set them up. The steps, and how to restore, are in
  `docs/runbooks/backup-restore.md`.
- **What this deploy leaves out:** it doesn't run `scripts/deploy`'s cosign checks of a signed release. Platform images are
  pinned by digest, but Coolify doesn't verify signatures.
- **Rate limits:** Kong allows each browser address 600 requests a minute on each route. Coolify's proxy names the
  address in `X-Forwarded-For`, and the alpha helper passes it on to Kong. An address a browser puts there itself is
  ignored. People behind one office address share its limit. If you put another proxy, such as Cloudflare, in front of
  Coolify's, set Coolify's proxy to trust it; otherwise everyone behind it shares its address's limit.
- **What a redeploy changes:** it takes the newest `main` of this repository, the platform images that commit names, and
  the newest alpha image. An `IMAGE_` or `ALPHA_IMAGE_TAG` variable set in Coolify wins over those, so clear any you set
  for an older release. The site is down for a few minutes, and everyone has to sign in again.
- **Redeploy from Coolify only.** Don't run `docker compose up` or `run` against the project by hand: Compose then
  recreates containers on Coolify's network, undoing the isolation. `scripts/coolify-up` fails a deploy if that has
  happened. The script sets `KONG_TRUSTED_IPS` and `ALPHA_TRUSTED_PROXIES` from the stack's networks; a value set in Coolify is
  ignored.
- **Storages tab:** the `setup` service's mount of the resource's directory shows there. Don't delete it: Coolify would
  delete the directory, `secrets/` included.
- **Log drain:** Coolify's own log drain (Fluent Bit) also wants host port 24224, which the platform's Collector takes
  for container logs. Leave the drain off for this server, or set `FLUENT_PORT` to another port.
- **Status:** Coolify may show the resource as degraded, because the one-shot containers (migrations, realm import,
  connectors) exit once they finish.
