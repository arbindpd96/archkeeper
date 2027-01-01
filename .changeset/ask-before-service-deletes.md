---
'archkeeper': minor
---

Claude now has to ask you before it deletes a database, cloud resources or a container's data: for example `terraform destroy`, `docker compose down -v`, `prisma migrate reset` or a `drop table`. Commands that only look, such as `terraform plan`, pass as before. [The whole list](https://github.com/arbindpd96/archkeeper/blob/main/docs/guards.md#databases-cloud-and-containers).
