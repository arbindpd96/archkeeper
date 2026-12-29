---
'archkeeper': minor
---

New skill `/resolve`, in every preset, for the conflicts `update` leaves. It finds each marked conflict and each `.rej` file, says in plain words what you and the kit changed, proposes one result, and lists every line of yours that the result leaves out. It works on one file at a time and writes only after your yes. Only you can start it, so it adds nothing to the context Claude loads in every session.
