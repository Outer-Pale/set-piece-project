# ADR 0026 · File storage: a platform service owns files, bytes on a host volume

## Status

- **Status:** Accepted, 20 Nov 2026. Raised by the review of this folder and ruled by the owner on 20 Nov 2026.
- **Level:** Architecture
- **Serves:** S-1, S-2, S-3, S-12, S-18 · **Within:** C-2, C-3, C-6
- **Reversal cost:** Medium. Where bytes live is hidden behind one service, so the store can change in one place. That a platform service, not an application, owns a file is a data-ownership choice and is expensive to change.
- **Chassis records affected:** none. No chassis record covers file storage.

## Context

The first journey is an upload (S-1): a report goes in through the library application, appears in the platform's file browser, and is still there with the library stopped. The stated scale assumes tens of gigabytes of files. No record so far says where the bytes live or what owns an uploaded file.

Three things have to be true together. The file must belong to the platform, not to the application that uploaded it. Every read of it must pass the same permission check as any other request (S-2, S-3), which rules out handing a browser a direct link into a store. And something must be allowed to say who can see a new file, when only the users service writes to OpenFGA and a service may ask it only about its own kinds of thing (ADR 0022, R-22.6).

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| **A platform service that writes bytes to a named volume on the host** | No extra container. One writer. Backed up as a directory | One host's disk is the limit. No built-in replication or lifecycle rules |
| An S3-compatible store in a container, behind that service | Standard interface, lifecycle rules, a path to more than one host | Another container to run and back up. Garage asks for 1 GB of memory ([Garage](https://garagehq.deuxfleurs.fr/documentation/cookbook/real-world/)); MinIO's community repository was archived in April 2026 ([MinIO](https://github.com/minio/minio)); SeaweedFS is the remaining permissive choice |
| Bytes in Postgres | One store to back up, one transaction for bytes and record | Tens of gigabytes pass through the change log that Debezium's slots hold (ADR 0010), and through every backup of the database |
| Each application stores its own files | Simplest for an application | Fails S-1: the file goes when the application goes |
| Whichever store: downloads served from a host name of their own | A file that is really a page or a script cannot run with the session's origin, and the gateway need not rewrite response types | A second host name and certificate, a session that has to reach it, and a plain download link stops working as it does on one origin. Set aside for the first release; the first thing to revisit if R-26.11 or ADR 0006, R-06.10 proves hard to keep |

## Decision

- **One platform service, never an application, owns every stored file:** its bytes, its record, and who can see it. Which domain that service belongs to is set with the domain boundaries, not here.
- **Bytes live on a named volume on the host, mounted by that service alone.**

### Rules

| ID | Rule |
|---|---|
| R-26.1 | An application holds a file's id, never its bytes or its path. An application attaches its own data to a file by that id, after the file exists |
| R-26.2 | Only the owning service reads or writes the file volume. No other long-running container mounts it; a backup mounts it read-only for as long as it runs |
| R-26.3 | Uploads and downloads go from the browser through the gateway to the owning service, streamed. No link that reaches the bytes without passing the gateway and a permission check leaves the host |
| R-26.4 | Every download is checked against OpenFGA for the caller at the time of the request (ADR 0022). Nothing caches a decision to allow a download |
| R-26.5 | An upload is given an id and a pending record, committed first. Then its bytes are written to a path named by its tenant and that id, and made durable. Then one database transaction turns the pending record into the file's record, with its event (ADR 0010), and it commits only if the record is still pending. That commit is the file's version 1: a pending record is not a version and publishes nothing, and one the sweep clears leaves no record of a deletion. A record never points at bytes that are missing. A sweep clears what was never finished: it deletes a record only if it is still pending and older than the longest upload, and removes bytes only for a record it did delete, so an upload that finishes at the same moment either wins or is refused. Bytes left by a crash between those two steps are found by a scan, tenant by tenant, for paths with no record, older than the same limit. A deleted file keeps a record of its deletion for good, with the time (ADR 0011, R-11.8), and its bytes are removed only when no backup that is still kept was taken before the deletion, so that no restored database names bytes that are gone (R-26.9). That guards a restore of the database from any kept backup; a backup design that always restores the database and the volume as a pair can narrow it. Until a backup design exists, a deleted file's bytes stay |
| R-26.6 | **Where a file is placed is held by the owning service and is the only source of who can see it.** A file has a home, a floor or a project, and may be published to further floors; a file whose home is a project is seen only by that project's members until it is published. Work made in a project has the project as its home, whichever floor the project sits on; the floor it was made on is kept beside it as a fact about the file, and decides nothing about who sees it. A folder or any other place inside a home is a fact about the file too, and carries no permission of its own. At upload the caller names the home; the service checks that the caller may add to it, and asks the users service to relate the file to it. Moving a file, publishing it, and sharing it with one person are operations of the owning service, and of no other, and each checks two things: that the caller manages the file's home, as a person does their own personal floor, and that the caller may add to the place the file is going. Seeing a file gives neither right, and a file shared with one person is theirs to view only. In the first release, work homed in a project is neither shared with one person, nor copied or moved out of its project, nor published to a personal floor: whoever should see it is invited to the project, so the project decides who sees its work and S-2 and S-3 hold with no exception. Anything an application hangs on a file is seen by whoever sees the file (ADR 0015, R-15.6), so a comment made inside a project goes with the file when it is published |
| R-26.7 | An upload is one service's operation, not a saga (ADR 0009). An application attaching its own data to the file afterwards is a second, separate operation of that application |
| R-26.8 | The gateway does not buffer a whole upload, and it limits upload size per route (ADR 0006) |
| R-26.9 | A backup takes the database before the file volume, so every record in a restored database has its bytes |
| R-26.10 | The store sits behind one module inside the owning service, so an S3-compatible store can replace the volume without changing the service's API |
| R-26.11 | A stored file is never served as a page, a script or a style sheet. Downloads are sent as attachments, with a content type chosen by the service from a short list and never taken from the uploader, and with headers that stop the browser guessing a type or running the content. A file whose type a page could load as script, style or WebAssembly is sent as plain bytes, because downloads share the front end's origin, which its own policy trusts for scripts (ADR 0024, R-24.8) |
| R-26.12 | An upload is refused when free space on the volume is under a stated floor, so files cannot fill the disk that Postgres and Kafka share |

## Consequences

- **Positive:**
  - S-1 holds by construction: the library holds references, so stopping it removes nothing.
  - One enforcement point for every read of a file's bytes, and one writer of who may read them, by rule and lint (ADR 0029, R-29.10).
  - No new container and no new product.
- **Negative:**
  - The owning service is on the path of every upload and download, and proxies every byte.
  - File capacity is the host's disk, shared with Postgres, Kafka and telemetry (ADR 0003).
  - R-26.5 needs a sweep job, costs one more commit per upload, and leaves unfinished uploads after a crash until the sweep runs. A scan alone, with no pending record, would be less to build. It leaves a moment in which a very slow upload's bytes are removed just before its record commits, which R-26.5's promise does not allow.
  - R-26.6 means S-18 is one service's operation and not a saga, as long as what is published is a file. If artifacts later become more than files, held by another service, publishing one changes two services. That is a reason to keep artifacts and files in one service at first; the boundary is set in the next step.
  - A file is visible to its uploader only once its relationship is in place. The upload answers when it is, or says the file is still being made visible (ADR 0022, R-22.8).
  - Without R-26.11, an uploaded page would run as whoever opened it, with their session.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-26.1 | R-26.2: one service mounts the file volume for writing, and any other mount of it is read-only, by a listed short-lived container | `scripts/compose-policy.mjs` on the platform's Compose files, on every pull request | Block |
| FF-26.2 | R-26.5: with the service killed between writing bytes and committing, no record exists; no record ever names missing bytes; the sweep leaves alone an upload younger than its limit; when the sweep and an upload's last step run at once, either the file is complete or the upload is refused; and bytes left by a sweep that crashed are removed by the scan | Fault-injection test in the owning service, on every pull request | Block |
| FF-26.3 | S-1, R-26.1: with every service of the library application stopped, the uploaded file is listed in the file browser and downloads | Browser test on the Compose stack (FF-24.3), on every release | Block the release |
| FF-26.4 | S-2, S-3, S-18, R-26.3, R-26.4, R-26.6: a download with no session is refused; a download of a project's work is refused to a person outside the project, including one who sits on the floor the project is on; a download after a revoke is refused within the bound in S-3; an upload into a floor the caller may not add to is refused, and so is publishing to one; moving, publishing or sharing a file is refused to a person who can only see it, including one it was shared with; a project member who does not manage the project cannot publish its work, project work can be neither shared with one person, nor copied or moved out of its project, nor published to a personal floor, and a member removed from the project is refused its work; a file published from a personal floor to a team floor is listed and downloadable for that team and for nobody on a neighbouring floor, and one published to the floor above is seen from the floors beneath it | Integration test on the owning service with real OpenFGA, on every pull request | Block |
| FF-26.5 | R-26.11: an uploaded HTML file and an uploaded SVG file come back as attachments, with the service's content type and the protective headers, and do not run when opened; an uploaded script and style sheet, named from a page of the shell, are not run or applied | Browser test, on every pull request to the owning service | Block |
| FF-26.6 | R-26.8, R-26.12: an upload over the route's limit is refused by the gateway; a large upload does not raise the gateway's memory by its size; an upload is refused when free space is under the floor | Gateway test and a test with a small volume, on every release | Block the release |
| FF-26.7 | R-26.1, R-26.7, R-26.10: no application or other service stores file bytes or builds a path into the volume; an upload is one service's operation and no saga is declared for it | Review checklist | Review |
| FF-26.8 | R-26.9: a restore from a backup pair leaves no record without bytes | Restore test, once a backup design exists (ADR 0003) | Block the release |

### Open questions

- How a project releases its work, and whether a copy sent to a personal floor outlives membership. Both are the product's to design. R-26.6 is the narrow default until then.
- Whether a stored file can change, or a new version is always a new file. This waits on the product question of whether the library and artifacts are the same thing.
- The maximum file size, and whether uploads can resume.
- Virus scanning and previews.
- Whether the file browser's listing is served by the owning service itself or from a read model (ADR 0011). It is the first list that is both paged and filtered by permission (ADR 0022, R-22.14).

### Revisit when

- The host's disk cannot hold the files, or the platform runs on more than one host. Put an S3-compatible store behind R-26.10.
